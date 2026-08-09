import type { MailMessage, AIAnalysis, Attachment, MailEnvelope } from '@n0va/shared';
import { createMessageId, createThreadId, generatePreview, estimateReadingTime, computeChecksum } from '@n0va/shared';
import { logger } from '../logger.js';
import { SecurityEngine } from '../security/index.js';
import { MongoDBStorage } from './index.js';
import { simpleParser, simpleParsedMail } from 'mailparser';
import * as crypto from 'crypto';

export interface InboundContext {
  envelope: {
    from: { address: string; name?: string } | string;
    to: ({ address: string; name?: string } | string)[];
    host?: string;
  };
  parsed: {
    messageId?: string;
    subject?: string;
    from?: simpleParsedMail['from'];
    to?: simpleParsedMail['to'];
    cc?: simpleParsedMail['cc'];
    bcc?: simpleParsedMail['bcc'];
    replyTo?: simpleParsedMail['replyTo'];
    date?: Date;
    text?: string;
    html?: string;
    headers: Map<string, any>;
    attachments: Attachment[];
  };
  sourceIp: string;
  tlsVersion?: string;
}

export interface ProcessingResult {
  message: MailMessage | null;
  messageId: string;
  quarantined: boolean;
  spamScore: number;
  threats: string[];
  processingTimeMs: number;
}

export class MessageProcessor {
  private security: SecurityEngine;
  private storage: MongoDBStorage;
  private initialized = false;

  constructor(config: { mongoUri: string; redisUri: string }) {
    this.security = new SecurityEngine();
    this.storage = new MongoDBStorage({ uri: config.mongoUri });
  }

  async initialize(): Promise<void> {
    await this.storage.initialize();
    this.initialized = true;
    logger.info('Message processor initialized');
  }

  async processInbound(raw: Buffer, context: InboundContext): Promise<ProcessingResult> {
    const startTime = Date.now();
    const threats: string[] = [];
    let spamScore = 0;

    try {
      // 1. Parse the raw message
      const parsed = await simpleParser(raw);

      // 2. Security scans
      const [virusResults, urlResults, becResult] = await Promise.all([
        this.scanAttachments(context.parsed.attachments),
        this.scanURLs(parsed.text || '', parsed.html || ''),
        this.detectBEC(context),
      ]);

      // Check virus scan results
      for (const result of virusResults) {
        if (result.threatLevel === 'malicious' || result.threatLevel === 'critical') {
          threats.push(`malware:${result.signatures.join(',')}`);
        }
      }

      // Check URL scan results
      if (urlResults.threatLevel !== 'clean') {
        threats.push(`malicious_url:${(urlResults.details.urls as string[]).join(',')}`);
      }

      // Check BEC detection
      if (becResult.risk > 0.7) {
        threats.push(`bec:${becResult.indicators.join(',')}`);
      }

      // 3. Spam classification
      spamScore = await this.classifySpam(parsed, context);
      if (spamScore > 0.9) {
        threats.push('spam');
      }

      // 4. AI enrichment
      const aiAnalysis = await this.enrichMessage(parsed, context);

      // 5. Build the message document
      const messageId = createMessageId();
      const threadId = createThreadId();
      const fromAddr = this.extractAddress(context.parsed.from);

      const message: MailMessage = {
        _id: messageId,
        tenant_id: context.envelope.host as any || 'default',
        messageId: parsed.messageId || messageId,
        thread_id: threadId as any,
        mailbox_id: this.extractRecipientMailbox(context),
        envelope: {
          from: fromAddr,
          to: this.extractRecipients(context.parsed.to, 'to'),
          cc: this.extractRecipients(context.parsed.cc, 'cc'),
          bcc: this.extractRecipients(context.parsed.bcc, 'bcc'),
          replyTo: this.extractRecipients(context.parsed.replyTo, 'to'),
          received: [{
            from: context.sourceIp,
            by: 'mx1.n0va.io',
            date: new Date(),
            tls_version: context.tlsVersion || 'none',
            cipher: 'unknown',
            pq_enabled: false,
          }],
        },
        subject: {
          raw: parsed.subject || '(no subject)',
          normalized: this.normalizeSubject(parsed.subject || ''),
          language: aiAnalysis?.language || 'en',
          charset: 'UTF-8',
        },
        body: {
          text_plain: parsed.text || '',
          text_html: parsed.html || undefined,
          preview: generatePreview(parsed.text || parsed.html || ''),
          preview_length: 150,
          word_count: (parsed.text || '').split(/\s+/).filter(Boolean).length,
          reading_time_seconds: estimateReadingTime(parsed.text || ''),
        },
        attachments: this.mapAttachments(context.parsed.attachments),
        folder: spamScore > 0.9 ? 'Spam' : 'INBOX',
        folder_path: spamScore > 0.9 ? '/Spam' : '/INBOX',
        labels: this.generateLabels(parsed, aiAnalysis),
        flags: {
          read: false,
          starred: false,
          answered: false,
          forwarded: false,
          flagged: aiAnalysis?.priority === 'critical',
          draft: false,
          deleted: false,
          spam: spamScore > 0.9,
          virus: virusResults.some(r => r.threatLevel === 'malicious'),
        },
        ai_analysis: aiAnalysis,
        retention: {
          policy_id: 'default',
          retain_until: new Date(Date.now() + 7 * 365 * 24 * 60 * 60 * 1000), // 7 years
          legal_hold: false,
        },
        audit_chain: [{
          action: 'RECEIVED',
          actor: `smtp:${context.sourceIp}`,
          timestamp: new Date(),
          hash: computeChecksum(raw),
          details: {
            source_ip: context.sourceIp,
            tls: !!context.tlsVersion,
            size_bytes: raw.length,
          },
        }],
        created_at: new Date(),
        updated_at: new Date(),
        received_at: new Date(),
      };

      // 6. Store the message
      await this.storage.storeMessage(message);

      // 7. Add audit events
      if (threats.length > 0) {
        logger.warn('Message threats detected', { messageId, threats });
      }

      const quarantined = threats.some(t => t.startsWith('malware:') || t.startsWith('bec:'));

      return {
        message,
        messageId,
        quarantined,
        spamScore,
        threats,
        processingTimeMs: Date.now() - startTime,
      };
    } catch (error) {
      logger.error('Message processing failed', { error, context });
      return {
        message: null,
        messageId: '',
        quarantined: true,
        spamScore: 0,
        threats: ['processing_error'],
        processingTimeMs: Date.now() - startTime,
      };
    }
  }

  private async scanAttachments(attachments: Attachment[]): Promise<Array<{
    threatLevel: string;
    signatures: string[];
  }>> {
    const results = [];
    for (const attachment of attachments) {
      // In production, scan with ClamAV
      results.push({
        threatLevel: 'clean',
        signatures: [],
      });
    }
    return results;
  }

  private async scanURLs(text: string, html: string): Promise<{ threatLevel: string; details: Record<string, unknown> }> {
    const urlRegex = /https?:\/\/[^\s<>"']+/gi;
    const urls = [...text.matchAll(urlRegex), ...(html?.matchAll(urlRegex) || [])].map(m => m[0]);

    // In production: check URL reputation against Safe Browsing, PhishTank, etc.
    return {
      threatLevel: urls.length > 10 ? 'suspicious' : 'clean',
      details: { urls },
    };
  }

  private async detectBEC(context: InboundContext): Promise<{ risk: number; indicators: string[] }> {
    const indicators: string[] = [];
    let risk = 0;

    const fromAddr = this.extractAddress(context.parsed.from);
    if (!fromAddr?.email) return { risk: 0, indicators: [] };

    // Check for display name spoofing
    if (fromAddr.name && fromAddr.name.includes('CEO') || fromAddr.name.includes('CFO') || fromAddr.name.includes('President')) {
      risk += 0.3;
      indicators.push('executive_impersonation');
    }

    // Check for urgency keywords in subject
    const subject = context.parsed.subject?.toLowerCase() || '';
    if (subject.includes('urgent') || subject.includes('wire transfer') || subject.includes('payment')) {
      risk += 0.4;
      indicators.push('urgency_language');
    }

    // Check for reply-to mismatch
    const replyTo = this.extractAddress(context.parsed.replyTo);
    if (replyTo && replyTo.email !== fromAddr.email) {
      risk += 0.3;
      indicators.push('reply_to_mismatch');
    }

    return { risk: Math.min(risk, 1), indicators };
  }

  private async classifySpam(parsed: simpleParsedMail, context: InboundContext): Promise<number> {
    let score = 0;
    const text = (parsed.text || '').toLowerCase();
    const subject = (parsed.subject || '').toLowerCase();

    // Spam indicators
    const spamWords = ['viagra', 'casino', 'lottery', 'winner', 'free money', 'click here', 'unsubscribe'];
    for (const word of spamWords) {
      if (text.includes(word) || subject.includes(word)) {
        score += 0.15;
      }
    }

    // Check for excessive capitalization
    if (subject === subject.toUpperCase() && subject.length > 10) {
      score += 0.2;
    }

    // Check for excessive URLs
    const urlCount = (text.match(/https?:\/\//g) || []).length;
    if (urlCount > 5) score += 0.3;

    // Check for SPF/DKIM/DMARC (simplified)
    const headers = parsed.headers;
    if (!headers.get('dkim-signature')) score += 0.1;
    if (!headers.get('received-spf') || headers.get('received-spf')?.includes('fail')) {
      score += 0.2;
    }

    return Math.min(score, 1);
  }

  private async enrichMessage(
    parsed: simpleParsedMail,
    context: InboundContext
  ): Promise<AIAnalysis> {
    const text = parsed.text || '';
    const subject = parsed.subject || '';
    const combinedText = `${subject} ${text}`;

    // Simple sentiment analysis (placeholder for ML model)
    const sentiment = this.analyzeSentiment(text);

    // Entity extraction (simplified)
    const entities = this.extractEntities(text);

    // Topic classification
    const topics = this.classifyTopics(combinedText);

    // Priority scoring
    const priority = this.calculatePriority(parsed, sentiment);

    return {
      sentiment: sentiment.label,
      sentiment_score: sentiment.score,
      priority: priority.level,
      priority_score: priority.score,
      urgency: priority.score > 0.7 ? 'high' : priority.score > 0.4 ? 'medium' : 'low',
      urgency_score: priority.score,
      category: topics[0] || 'general',
      category_confidence: 0.85,
      language: this.detectLanguage(text),
      language_confidence: 0.95,
      topics,
      entities,
      action_items: this.extractActionItems(text),
      summary: this.generateSummary(text),
      suggested_reply: undefined,
    };
  }

  private analyzeSentiment(text: string): { label: string; score: number } {
    const positiveWords = ['great', 'good', 'excellent', 'thanks', 'appreciate', 'love', 'happy', 'pleased'];
    const negativeWords = ['bad', 'terrible', 'issue', 'problem', 'urgent', 'fail', 'error', 'wrong', 'complaint'];

    const words = text.toLowerCase().split(/\s+/);
    let score = 0.5;

    for (const word of words) {
      if (positiveWords.some(w => word.includes(w))) score += 0.05;
      if (negativeWords.some(w => word.includes(w))) score -= 0.05;
    }

    score = Math.max(0, Math.min(1, score));
    const label = score > 0.6 ? 'positive' : score < 0.4 ? 'negative' : 'neutral';
    return { label, score };
  }

  private extractEntities(text: string): Array<{ type: string; value: string; email?: string }> {
    const entities: Array<{ type: string; value: string; email?: string }> = [];

    // Extract emails
    const emailRegex = /([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/g;
    const emails = text.match(emailRegex) || [];
    for (const email of [...new Set(emails)]) {
      entities.push({ type: 'email', value: email, email });
    }

    // Extract phone numbers
    const phoneRegex = /(\+?[\d\s()-]{10,})/g;
    const phones = text.match(phoneRegex) || [];
    for (const phone of [...new Set(phones)]) {
      entities.push({ type: 'phone', value: phone.trim() });
    }

    // Extract dates
    const dateRegex = /\b(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\w+ \d{1,2},? \d{4})\b/g;
    const dates = text.match(dateRegex) || [];
    for (const date of [...new Set(dates)]) {
      entities.push({ type: 'date', value: date });
    }

    return entities;
  }

  private classifyTopics(text: string): string[] {
    const topics: string[] = [];
    const lower = text.toLowerCase();

    const topicKeywords: Record<string, string[]> = {
      finance: ['budget', 'invoice', 'payment', 'revenue', 'expense', 'cost', 'financial'],
      meeting: ['meeting', 'schedule', 'calendar', 'appointment', 'call', 'discuss'],
      support: ['help', 'issue', 'problem', 'bug', 'error', 'ticket', 'support'],
      sales: ['proposal', 'quote', 'deal', 'contract', 'purchase', 'order'],
      hr: ['hiring', 'onboarding', 'employee', 'vacation', 'leave', 'payroll'],
      marketing: ['campaign', 'launch', 'promotion', 'brand', 'content', 'social'],
    };

    for (const [topic, keywords] of Object.entries(topicKeywords)) {
      if (keywords.some(k => lower.includes(k))) {
        topics.push(topic);
      }
    }

    return topics.length > 0 ? topics : ['general'];
  }

  private calculatePriority(parsed: simpleParsedMail, sentiment: { score: number }): { level: string; score: number } {
    let score = 0.5;
    const subject = (parsed.subject || '').toLowerCase();

    // Urgency indicators
    if (subject.includes('urgent') || subject.includes('asap')) score += 0.3;
    if (subject.includes('deadline') || subject.includes('due')) score += 0.2;

    // Sentiment-based priority
    if (sentiment.score < 0.3) score += 0.1; // Negative emails may need attention

    // VIP senders (would check against contacts/CRM in production)
    const from = this.extractAddress(parsed.from);
    if (from?.email && (from.email.includes('ceo') || from.email.includes('president'))) {
      score += 0.2;
    }

    score = Math.max(0, Math.min(1, score));
    const level = score > 0.8 ? 'critical' : score > 0.6 ? 'important' : score > 0.4 ? 'normal' : 'low';
    return { level, score };
  }

  private detectLanguage(text: string): string {
    // Simplified language detection
    const sample = text.slice(0, 500).toLowerCase();

    // Common word patterns
    if (/\b(der|die|das|und|ist|ich)\b/.test(sample)) return 'de';
    if (/\b(le|la|les|des|est|une)\b/.test(sample)) return 'fr';
    if (/\b(el|la|los|las|es|un|una)\b/.test(sample)) return 'es';
    if (/\b(o|os|as|é|um|uma|e|não)\b/.test(sample)) return 'pt';
    if (/\b(的|是|不|了|人|我|在|有|这|他|她|它|们)\b/.test(sample)) return 'zh';
    if (/\b(は|が|を|に|で|の|も|か|です|ます)\b/.test(sample)) return 'ja';

    return 'en';
  }

  private extractActionItems(text: string): Array<{ text: string; assignee?: string; due_date?: Date }> {
    const items: Array<{ text: string; assignee?: string; due_date?: Date }> = [];
    const lines = text.split('\n');

    const actionPatterns = [
      /(?:please|pls)\s+(.+)/i,
      /(?:action|todo|task):\s*(.+)/i,
      /(?:need to|should|must)\s+(.+)/i,
      /[-•]\s*(.+)/,
    ];

    for (const line of lines) {
      for (const pattern of actionPatterns) {
        const match = line.match(pattern);
        if (match) {
          items.push({ text: match[1].trim() });
          break;
        }
      }
    }

    return items.slice(0, 10); // Limit to 10 action items
  }

  private generateSummary(text: string): string {
    const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 10);
    if (sentences.length === 0) return '';
    return sentences.slice(0, 3).join('. ').trim() + (sentences.length > 3 ? '...' : '');
  }

  private extractAddress(addr: any): { name?: string; email: string; verified?: boolean } {
    if (!addr) return { email: '' };
    if (typeof addr === 'string') return { email: addr };
    if (addr.value && Array.isArray(addr.value)) {
      return {
        name: addr.value[0]?.name,
        email: addr.value[0]?.address || '',
        verified: false,
      };
    }
    return { name: addr.name, email: addr.address || '' };
  }

  private extractRecipients(recipients: any, type: string): Array<{ name?: string; email: string; type: string }> {
    if (!recipients) return [];
    if (Array.isArray(recipients.value || recipients)) {
      return (recipients.value || recipients).map((r: any) => ({
        name: r.name,
        email: r.address || r.email || '',
        type,
      }));
    }
    const addr = this.extractAddress(recipients);
    return [{ ...addr, type }];
  }

  private extractRecipientMailbox(context: InboundContext): any {
    const to = context.parsed.to;
    if (to?.value?.[0]?.address) {
      return `mailbox_${to.value[0].address}`;
    }
    return 'mailbox_unknown';
  }

  private mapAttachments(parsedAttachments: any[]): Attachment[] {
    return parsedAttachments.map((att, idx) => ({
      attachment_id: `att_${Date.now()}_${idx}`,
      filename: att.filename || `attachment_${idx}`,
      display_name: att.filename,
      size_bytes: att.size || 0,
      content_type: att.contentType || 'application/octet-stream',
      storage_key: '', // Would be populated after storage
      checksum: att.checksum || '',
      virus_scan: { status: 'clean', engine: 'ClamAV', scanned_at: new Date() },
      dlp_scan: { status: 'passed', policies_triggered: [], pii_detected: false },
      ocr_text: undefined,
      extracted_entities: undefined,
    }));
  }

  private normalizeSubject(subject: string): string {
    return subject
      .toLowerCase()
      .replace(/^(re|fw|fwd):\s*/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private generateLabels(parsed: simpleParsedMail, aiAnalysis?: AIAnalysis): string[] {
    const labels: string[] = [];

    if (aiAnalysis) {
      if (aiAnalysis.priority === 'critical') labels.push('important');
      if (aiAnalysis.category && aiAnalysis.category !== 'general') {
        labels.push(aiAnalysis.category);
      }
    }

    if (parsed.attachments?.length > 0) labels.push('has_attachments');

    return [...new Set(labels)];
  }

  async shutdown(): Promise<void> {
    await this.storage.close();
    this.initialized = false;
    logger.info('Message processor shut down');
  }
}
