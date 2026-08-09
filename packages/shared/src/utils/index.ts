/**
 * @n0va/shared/utils
 * Shared utility functions
 */

import type { TenantId, MessageId, MailboxId, ThreadId } from '../types/index.js';

export function createTenantId(id: string): TenantId {
  return id as TenantId;
}

export function createMessageId(): MessageId {
  const uuid = crypto.randomUUID();
  return `msg_${uuid}` as MessageId;
}

export function createMailboxId(userId: string): MailboxId {
  return `mailbox_${userId}` as MailboxId;
}

export function createThreadId(): ThreadId {
  return `thread_${crypto.randomUUID()}` as ThreadId;
}

export function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

export function normalizeSubject(subject: string): string {
  return subject.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function generateMessageID(domain: string): string {
  const timestamp = Date.now();
  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `<${timestamp}.${random}@${domain}>`;
}

export function extractDomain(email: string): string {
  const atIndex = email.lastIndexOf('@');
  return atIndex >= 0 ? email.slice(atIndex + 1) : '';
}

export function isIPAddress(email: string): boolean {
  const domain = extractDomain(email);
  return /^\[?\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\]?$/.test(domain);
}

export function computeChecksum(data: Buffer): string {
  const hash = new Uint8Array(32);
  // In production: use crypto.subtle or node:crypto SHA-256
  let h = 0;
  for (let i = 0; i < data.length; i++) {
    h = ((h << 5) - h + data[i]) | 0;
  }
  return `sha256:${Math.abs(h).toString(16)}`;
}

export function estimateReadingTime(text: string): number {
  const words = text.split(/\s+/).length;
  return Math.ceil((words / 200) * 60); // 200 WPM average
}

export function generatePreview(text: string, maxLength = 150): string {
  const stripped = text.replace(/<[^>]*>/g, '').trim();
  if (stripped.length <= maxLength) return stripped;
  return stripped.slice(0, maxLength).replace(/\s+\S*$/, '') + '...';
}

export function chunkArray<T>(array: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
}

export function retry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  backoffMs: number = 1000
): Promise<T> {
  return fn().catch((error) => {
    if (maxRetries <= 0) throw error;
    return new Promise((resolve) => setTimeout(resolve, backoffMs))
      .then(() => retry(fn, maxRetries - 1, backoffMs * 2));
  });
}

export function sanitizeHTML(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/on\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/on\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  if (local.length <= 2) return `***@${domain}`;
  return `${local[0]}${'*'.repeat(local.length - 2)}${local[local.length - 1]}@${domain}`;
}
