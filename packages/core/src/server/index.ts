import { PROTOCOL } from '@n0va/shared';
import { createSMTPServer } from './smtp/index.js';
import { createIMAPServer } from './imap/index.js';
import { MessageProcessor } from './processing/index.js';
import { logger } from './logger.js';

export interface MailServerConfig {
  smtpPort?: number;
  imapsPort?: number;
  imapPort?: number;
  mongoUri: string;
  redisUri: string;
}

export class MailServer {
  private smtpServer;
  private imapsServer;
  private imapServer;
  private processor: MessageProcessor;

  constructor(private config: MailServerConfig) {
    this.processor = new MessageProcessor(config);
    this.smtpServer = createSMTPServer(this.processor);
    this.imapsServer = createIMAPServer();
    this.imapServer = null; // Plain IMAP disabled by default
  }

  async start(): Promise<void> {
    const smtpPort = this.config.smtpPort ?? PROTOCOL.SMTP.PORT;

    await this.processor.initialize();

    this.smtpServer.listen(smtpPort, () => {
      logger.info(`SMTP server listening on port ${smtpPort}`);
    });

    logger.info('N0VA MAIL core server started');
  }

  async stop(): Promise<void> {
    this.smtpServer.close();
    await this.processor.shutdown();
    logger.info('N0VA MAIL core server stopped');
  }
}
