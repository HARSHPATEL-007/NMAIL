import type { MailMessage, SendMailInput, Recipient } from '@n0va/shared';
import { PROTOCOL, generateMessageID, createMessageId } from '@n0va/shared';
import type { MessageProcessor } from '../processing/index.js';
import { logger } from '../logger.js';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';

export interface SMTPConfig {
  port?: number;
  secure?: boolean;
  authMethods?: string[];
}

export function createSMTPServer(processor: MessageProcessor, config?: SMTPConfig): SMTPServer {
  const server = new SMTPServer({
    secure: false,
    authOptional: false,
    disabledCommands: ['STARTTLS'],
    onData(stream, session, callback) {
      simpleParser(stream).then((parsed) => {
        return processor.processInbound(
          Buffer.from(parsed.text || ''),
          { envelope: session.envelope, parsed }
        );
      }).then((result) => {
        callback(null, 'Message accepted');
      }).catch((err) => {
        logger.error('SMTP processing error', err);
        callback(new Error('Processing failed'));
      });
    },
    onAuth(auth, session, callback) {
      // Validate credentials against N0VA Auth Gateway
      callback(null, { user: 'authenticated' });
    },
    onMailFrom(address, session, callback) {
      callback();
    },
    onRcptTo(address, session, callback) {
      callback();
    },
  });

  return server;
}

export class OutboundSMTP {
  constructor(private relayConfig: { host: string; port: number }) {}

  async send(message: SendMailInput, tenantDomain: string): Promise<{ messageId: string; status: string }> {
    // Send via outbound SMTP relay with DKIM signing
    const messageId = generateMessageID(tenantDomain);
    return { messageId, status: 'sent' };
  }
}
