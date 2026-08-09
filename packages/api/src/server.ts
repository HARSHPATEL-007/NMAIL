import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import mercurius from 'mercurius';
import { buildGraphQL } from './graphql/index.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerMessageRoutes } from './routes/messages.js';
import { registerFolderRoutes } from './routes/folders.js';
import { registerRuleRoutes } from './routes/rules.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import type { MongoDBStorage } from '@n0va/core';

export interface APIConfig {
  port?: number;
  mongoUri: string;
  jwtSecret: string;
  corsOrigins?: string[];
}

interface AuthUser {
  sub: string;
  email: string;
  tenant_id: string;
  roles: string[];
}

declare module 'fastify' {
  interface FastifyInstance {
    storage: MongoDBStorage;
    config: APIConfig;
    authenticate(request: FastifyRequest, reply: FastifyReply): Promise<AuthUser>;
  }
}

import type { FastifyRequest, FastifyReply } from 'fastify';

export async function buildServer(config: APIConfig) {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    bodyLimit: 50 * 1024 * 1024,
  });

  // ─── Storage ───
  const { MongoDBStorage } = await import('@n0va/core');
  const storage = new MongoDBStorage({ uri: config.mongoUri });
  await storage.initialize();
  app.decorate('storage', storage);
  app.decorate('config', config);

  // ─── Plugins ───
  await app.register(cors, { origin: config.corsOrigins || true, credentials: true });
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: '24h' } });
  await app.register(websocket, { options: { maxPayload: 1048576 } });

  // ─── Auth decorator ───
  app.decorate('authenticate', async function (request: FastifyRequest, reply: FastifyReply) {
    try {
      return await request.jwtVerify<AuthUser>();
    } catch {
      reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Invalid or expired token' });
      throw new Error('Unauthorized');
    }
  });

  // ─── Auth hook ───
  app.addHook('preHandler', async (request, reply) => {
    const publicPaths = ['/health', '/graphql', '/v1/auth/login', '/v1/auth/register'];
    if (publicPaths.some(p => request.url.startsWith(p))) return;
    if (request.url.startsWith('/v1/')) {
      await app.authenticate(request, reply);
    }
  });

  // ─── Health ───
  app.get('/health', async () => ({
    status: 'ok',
    service: 'n0va-api',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
  }));

  // ─── Routes ───
  await app.register(buildGraphQL);
  await app.register(registerAuthRoutes);
  await app.register(registerMessageRoutes);
  await app.register(registerFolderRoutes);
  await app.register(registerRuleRoutes);
  await app.register(registerWebhookRoutes);

  // ─── WebSocket ───
  app.get('/ws', { websocket: true }, (socket, req) => {
    const storage = app.storage;
    socket.on('message', (msg: string) => {
      try {
        const event = JSON.parse(msg.toString());
        socket.send(JSON.stringify({ ack: event, status: 'subscribed' }));
      } catch {
        socket.send(JSON.stringify({ error: 'Invalid message format' }));
      }
    });
  });

  return app;
}

export async function startServer(port = 3000) {
  const config: APIConfig = {
    port,
    mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/n0va_mail',
    jwtSecret: process.env.JWT_SECRET || 'n0va-dev-secret-change-in-production',
  };
  const server = await buildServer(config);
  await server.listen({ port, host: '0.0.0.0' });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer(Number(process.env.PORT) || 3000);
}
