import { MailServer, type MailServerConfig } from './server/index.js';
import { logger } from './logger.js';

async function main() {
  const config: MailServerConfig = {
    smtp: {
      port: parseInt(process.env.SMTP_PORT || '2525'),
      sizeLimit: 250 * 1024 * 1024,
      requireAuth: false,
    },
    mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/n0va_mail',
    redisUri: process.env.REDIS_URI || 'redis://localhost:6379',
    outbound: process.env.OUTBOUND_SMTP_HOST ? {
      host: process.env.OUTBOUND_SMTP_HOST,
      port: parseInt(process.env.OUTBOUND_SMTP_PORT || '587'),
      dkimPrivateKey: process.env.DKIM_PRIVATE_KEY,
      dkimSelector: process.env.DKIM_SELECTOR || 'default',
    } : undefined,
  };

  const server = new MailServer(config);

  process.on('SIGINT', async () => {
    logger.info('Shutting down...');
    await server.stop();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.info('Shutting down...');
    await server.stop();
    process.exit(0);
  });

  await server.start();
  logger.info('N0VA MAIL server running');
}

main().catch((err) => {
  logger.error('Fatal error', err);
  process.exit(1);
});
