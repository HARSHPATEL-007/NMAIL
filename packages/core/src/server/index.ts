import { PROTOCOL } from '@n0va/shared';
import { createSMTPServer, OutboundSMTP, type SMTPConfig } from './smtp/index.js';
import { MessageProcessor } from './processing/index.js';
import { SearchEngine } from './search/index.js';
import { SecurityEngine } from './security/index.js';
import { logger } from './logger.js';

export interface MailServerConfig {
  smtp: SMTPConfig;
  mongoUri: string;
  redisUri: string;
  outbound?: {
    host: string;
    port: number;
    tls?: boolean;
    dkimPrivateKey?: string;
    dkimSelector?: string;
  };
}

export class MailServer {
  private smtpServer;
  private processor: MessageProcessor;
  private searchEngine: SearchEngine;
  private securityEngine: SecurityEngine;
  private outbound?: OutboundSMTP;
  private started = false;

  constructor(private config: MailServerConfig) {
    this.processor = new MessageProcessor({
      mongoUri: config.mongoUri,
      redisUri: config.redisUri,
    });
    this.searchEngine = new SearchEngine(config.mongoUri);
    this.securityEngine = new SecurityEngine();
    this.smtpServer = createSMTPServer(this.processor, config.smtp);

    if (config.outbound) {
      this.outbound = new OutboundSMTP(config.outbound);
    }
  }

  async start(): Promise<void> {
    if (this.started) return;

    await this.processor.initialize();

    const port = this.config.smtp.port ?? PROTOCOL.SMTP.PORT;
    this.smtpServer.listen(port, () => {
      logger.info(`SMTP server listening on port ${port}`);
      logger.info(`N0VA MAIL core server started`);
    });

    this.started = true;
  }

  async stop(): Promise<void> {
    this.smtpServer.close();
    await this.processor.shutdown();
    this.started = false;
    logger.info('N0VA MAIL core server stopped');
  }

  getProcessor(): MessageProcessor {
    return this.processor;
  }

  getSearchEngine(): SearchEngine {
    return this.searchEngine;
  }

  getSecurityEngine(): SecurityEngine {
    return this.securityEngine;
  }

  getOutbound(): OutboundSMTP | undefined {
    return this.outbound;
  }
}
