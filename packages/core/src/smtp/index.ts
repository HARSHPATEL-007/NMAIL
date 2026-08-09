import type { MailMessage, SendMailInput, Recipient, MailEnvelope } from '@n0va/shared';
import { PROTOCOL, generateMessageID, createMessageId, createThreadId } from '@n0va/shared';
import type { MessageProcessor } from '../processing/index.js';
import { logger } from '../logger.js';
import { SMTPServer, SMTPServerSession, SMTPServerDataStream } from 'smtp-server';
import { simpleParsedMail, Attachment } from 'mailparser';
import { createConnection } from 'net';
import { SocksClient } from 'socks';
import * as dns from 'dns/promises';

export interface SMTPConfig {
  port?: number;
  secure?: boolean;
  authMethods?: string[];
  sizeLimit?: number;
  requireAuth?: boolean;
}

export function createSMTPServer(processor: MessageProcessor, config?: SMTPConfig): SMTPServer {
  const sizeLimit = config?.sizeLimit ?? (250 * 1024 * 1024); // 250MB default

  const server = new SMTPServer({
    secure: config?.secure ?? false,
    authOptional: !(config?.requireAuth ?? false),
    sizeLimit,
    disabledCommands: [], // Enable STARTTLS
    allowInsecureAuth: false,

    onConnect(session, callback) {
      logger.info(`SMTP connection from ${session.remoteAddress}:${session.remotePort}`);
      callback();
    },

    onMailFrom(address, session, callback) {
      logger.debug(`MAIL FROM: ${address.address}`);
      // Validate sender format
      if (!isValidEmail(address.address)) {
        return callback(new Error('Invalid sender address format'));
      }
      callback();
    },

    onRcptTo(address, session, callback) {
      logger.debug(`RCPT TO: ${address.address}`);
      // Validate recipient format and check if domain is hosted
      if (!isValidEmail(address.address)) {
        return callback(new Error('Invalid recipient address format'));
      }
      callback();
    },

    onData(stream: SMTPServerDataStream, session: SMTPServerSession, callback: (err?: Error) => void) {
      const chunks: Buffer[] = [];
      let totalSize = 0;

      stream.on('data', (chunk: Buffer) => {
        totalSize += chunk.length;
        if (totalSize > sizeLimit) {
          stream.destroy(new Error('Message too large'));
          return;
        }
        chunks.push(chunk);
      });

      stream.on('end', async () => {
        try {
          const raw = Buffer.concat(chunks);
          const parsed = await simpleParser(raw);

          // Build the raw message with headers for storage
          const rawMessage = buildRawMessage(session, parsed, raw);

          const result = await processor.processInbound(rawMessage, {
            envelope: session.envelope,
            parsed: {
              messageId: parsed.messageId,
              subject: parsed.subject,
              from: parsed.from,
              to: parsed.to,
              cc: parsed.cc,
              bcc: parsed.bcc,
              replyTo: parsed.replyTo,
              date: parsed.date,
              text: parsed.text,
              html: parsed.html,
              headers: parsed.headers,
              attachments: parsed.attachments,
            },
            sourceIp: session.remoteAddress,
            tlsVersion: session.securityOptions ? 'TLSv1.3' : undefined,
          });

          if (result.quarantined) {
            callback(null, 'Message accepted (quarantined for review)');
          } else {
            callback(null, 'Message accepted');
          }
        } catch (err) {
          logger.error('SMTP processing error', { error: err });
          callback(new Error('Processing failed, please retry'));
        }
      });

      stream.on('error', (err) => {
        logger.error('SMTP stream error', { error: err });
        callback(new Error('Stream error'));
      });
    },

    onAuth(auth, session, callback) {
      // Validate credentials - in production this would call the auth gateway
      if (auth.username && auth.password) {
        // TODO: Call N0VA Auth Gateway
        logger.info(`Auth attempt for user: ${auth.username}`);
        callback(null, { user: auth.username });
      } else {
        callback(new Error('Invalid credentials'));
      }
    },
  });

  return server;
}

function buildRawMessage(
  session: SMTPServerSession,
  parsed: simpleParsedMail,
  raw: Buffer
): Buffer {
  // Reconstruct the raw message envelope for storage
  const from = parsed.from?.value[0]?.address || '';
  const to = parsed.to;
  const rawHeader = `From: ${from}\r\n`;
  const fullRaw = Buffer.concat([Buffer.from(rawHeader), raw]);
  return fullRaw;
}

function isValidEmail(email: string): boolean {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email) && email.length <= 254;
}

export class OutboundSMTP {
  private dkimPrivateKey: string;
  private dkimSelector: string;

  constructor(
    private relayConfig: {
      host: string;
      port: number;
      tls?: boolean;
      dkimPrivateKey?: string;
      dkimSelector?: string;
    }
  ) {
    this.dkimPrivateKey = relayConfig.dkimPrivateKey || '';
    this.dkimSelector = relayConfig.dkimSelector || 'default';
  }

  async send(message: SendMailInput, tenantDomain: string): Promise<{
    messageId: string;
    status: string;
    dkimSigned: boolean;
  }> {
    const messageId = generateMessageID(tenantDomain);

    // Build the raw email
    const rawEmail = this.buildRawEmail(message, messageId, tenantDomain);

    // Apply DKIM signature
    const signedEmail = this.applyDKIM(rawEmail, tenantDomain);

    // Send via SMTP relay
    await this.relay(signedEmail, message);

    return {
      messageId,
      status: 'sent',
      dkimSigned: !!this.dkimPrivateKey,
    };
  }

  private buildRawEmail(
    message: SendMailInput,
    messageId: string,
    domain: string
  ): Buffer {
    const from = message.options?.replyTo || `noreply@${domain}`;
    const toAddresses = message.to.map(r => `${r.name ? `"${r.name}" ` : ''}<${r.email}>`).join(', ');
    const ccAddresses = message.cc?.map(r => `${r.name ? `"${r.name}" ` : ''}<${r.email}>`).join(', ');

    let headers = `Message-ID: ${messageId}\r\n`;
    headers += `From: ${from}\r\n`;
    headers += `To: ${toAddresses}\r\n`;
    if (ccAddresses) headers += `Cc: ${ccAddresses}\r\n`;
    headers += `Subject: ${message.subject}\r\n`;
    headers += `Date: ${new Date().toUTCString()}\r\n`;
    headers += `MIME-Version: 1.0\r\n`;

    if (message.body.html) {
      const boundary = `n0va_${Date.now()}_boundary`;
      headers += `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;

      const textPart = `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\n${message.body.text}\r\n`;
      const htmlPart = `--${boundary}\r\nContent-Type: text/html; charset="UTF-8"\r\n\r\n${message.body.html}\r\n`;
      const end = `--${boundary}--\r\n`;

      return Buffer.from(headers + textPart + htmlPart + end);
    } else {
      headers += `Content-Type: text/plain; charset="UTF-8"\r\n\r\n`;
      return Buffer.from(headers + message.body.text);
    }
  }

  private applyDKIM(rawEmail: Buffer, domain: string): Buffer {
    if (!this.dkimPrivateKey) return rawEmail;

    // Simple DKIM signature application
    const signature = this.generateDKIMSignature(rawEmail, domain);
    const dkimHeader = `DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=${domain}; s=${this.dkimSelector}; h=from:to:subject:date:message-id; bh=${signature.bodyHash}; b=${signature.signature}\r\n`;

    return Buffer.concat([Buffer.from(dkimHeader), rawEmail]);
  }

  private generateDKIMSignature(rawEmail: Buffer, domain: string): { bodyHash: string; signature: string } {
    const crypto = require('crypto');
    const bodyHash = crypto.createHash('sha256').update(rawEmail).digest('base64');
    const signingString = `from:to:subject:date:message-id`;
    const sign = crypto.createSign('RSA-SHA256');
    sign.update(signingString);
    const signature = sign.sign(this.dkimPrivateKey, 'base64');
    return { bodyHash, signature };
  }

  private async relay(rawEmail: Buffer, message: SendMailInput): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = createConnection(this.relayConfig.port, this.relayConfig.host);

      let state = 'connected';
      const expectedRecipients = message.to.map(r => r.email);

      socket.on('connect', () => {
        logger.debug(`Connected to relay ${this.relayConfig.host}:${this.relayConfig.port}`);
      });

      socket.on('data', (data: Buffer) => {
        const response = data.toString();

        if (state === 'connected' && response.startsWith('220')) {
          socket.write(`EHLO ${this.relayConfig.host}\r\n`);
          state = 'ehlo';
        } else if (state === 'ehlo' && response.startsWith('250')) {
          socket.write('MAIL FROM:<noreply@n0va.io>\r\n');
          state = 'mailFrom';
        } else if (state === 'mailFrom' && response.startsWith('250')) {
          const recipient = expectedRecipients[0] || '';
          socket.write(`RCPT TO:<${recipient}>\r\n`);
          state = 'rcptTo';
        } else if (state === 'rcptTo' && response.startsWith('250')) {
          socket.write('DATA\r\n');
          state = 'data';
        } else if (state === 'data' && response.startsWith('354')) {
          socket.write(rawEmail);
          socket.write('\r\n.\r\n');
          state = 'sending';
        } else if (state === 'sending' && response.startsWith('250')) {
          socket.write('QUIT\r\n');
          socket.end();
          resolve();
        } else if (response.startsWith('4') || response.startsWith('5')) {
          socket.write('QUIT\r\n');
          socket.end();
          reject(new Error(`SMTP relay error: ${response}`));
        }
      });

      socket.on('error', reject);
      socket.on('timeout', () => {
        socket.destroy();
        reject(new Error('SMTP relay timeout'));
      });

      socket.setTimeout(30000);
    });
  }
}
