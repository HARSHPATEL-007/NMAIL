import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import mercurius from 'mercurius';
import type { SendMailInput, MailSearchFilters, PaginatedResult, MailMessage } from '@n0va/shared';

const app = Fastify({ logger: true });

// ─── GraphQL Schema ───

const typeDefs = `
  type Query {
    hello: String!
    messages(folder: String, limit: Int): [Message!]!
    message(id: ID!): Message
    search(query: String!, filters: SearchFilters): SearchResult!
  }

  type Mutation {
    sendMail(input: SendMailInput!): Message!
    moveMail(messageIds: [ID!]!, destination: String!): Boolean!
    applyLabel(messageIds: [ID!]!, labelIds: [ID!]!): Boolean!
  }

  type Subscription {
    mailReceived(tenantId: ID!): Message!
  }

  type Message {
    id: ID!
    messageId: String!
    from: Address!
    to: [Address!]!
    subject: String!
    date: String!
    body: MailBody!
    preview: String!
    flags: MailFlags!
    folder: String!
    labels: [String!]!
  }

  type Address {
    name: String
    email: String!
  }

  type MailBody {
    text: String!
    html: String
  }

  type MailFlags {
    read: Boolean!
    starred: Boolean!
    flagged: Boolean!
    draft: Boolean!
  }

  type SearchResult {
    messages: [Message!]!
    total: Int!
  }

  input SendMailInput {
    to: [AddressInput!]!
    subject: String!
    body: MailBodyInput!
  }

  input AddressInput {
    email: String!
    name: String
  }

  input MailBodyInput {
    text: String!
    html: String
  }

  input SearchFilters {
    folder: String
    labels: [String!]
    hasAttachments: Boolean
  }
`;

const resolvers = {
  Query: {
    hello: () => 'N0VA MAIL API v1',
    messages: async (_: unknown, args: { folder?: string; limit?: number }) => {
      return [];
    },
    message: async (_: unknown, args: { id: string }) => {
      return null;
    },
    search: async (_: unknown, args: { query: string; filters?: MailSearchFilters }) => {
      return { messages: [], total: 0 };
    },
  },
  Mutation: {
    sendMail: async (_: unknown, args: { input: SendMailInput }) => {
      throw new Error('Not implemented');
    },
    moveMail: async (_: unknown, args: { messageIds: string[]; destination: string }) => {
      return true;
    },
    applyLabel: async (_: unknown, args: { messageIds: string[]; labelIds: string[] }) => {
      return true;
    },
  },
  Subscription: {
    mailReceived: {
      subscribe: async function* (_: unknown, args: { tenantId: string }) {
        // WebSocket subscription for real-time mail events
      },
    },
  },
};

// ─── Server Setup ───

export async function buildServer(): Promise<ReturnType<typeof Fastify>> {
  await app.register(cors, { origin: true, credentials: true });
  await app.register(websocket);
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(jwt, { secret: process.env.JWT_SECRET || 'n0va-dev-secret' });
  await app.register(mercurius, {
    schema: typeDefs,
    resolvers,
    subscription: true,
    graphiql: true,
    path: '/graphql',
  });

  // ─── REST Routes ───

  app.get('/v1/mail/messages', async (req) => {
    const { folder, limit, offset, sort, filter } = req.query as Record<string, string>;
    return { messages: [], total: 0, has_more: false };
  });

  app.get('/v1/mail/messages/:id', async (req) => {
    const { id } = req.params as { id: string };
    return null;
  });

  app.post('/v1/mail/messages', async (req) => {
    const body = req.body as SendMailInput;
    return { message_id: '', status: 'accepted' };
  });

  app.post('/v1/mail/search', async (req) => {
    const { query, filters, limit } = req.body as { query: string; filters?: MailSearchFilters; limit?: number };
    return { messages: [], total: 0 };
  });

  app.post('/v1/mail/messages/batch', async (req) => {
    const { operation, message_ids, destination } = req.body as { operation: string; message_ids: string[]; destination: string };
    return { operation, affected: message_ids.length };
  });

  // ─── Folders & Labels ───

  app.get('/v1/mail/folders', async () => {
    return { folders: [] };
  });

  app.post('/v1/mail/folders', async (req) => {
    const { name, parent, color } = req.body as { name: string; parent?: string; color?: string };
    return { folder_id: '', name };
  });

  app.post('/v1/mail/labels', async (req) => {
    const { name, color } = req.body as { name: string; color?: string };
    return { label_id: '', name };
  });

  // ─── Rules ───

  app.post('/v1/mail/rules', async (req) => {
    const body = req.body as Record<string, unknown>;
    return { rule_id: '', name: body.name };
  });

  app.get('/v1/mail/rules/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { rule_id: id };
  });

  app.post('/v1/mail/rules/:id/test', async (req) => {
    const { id } = req.params as { id: string };
    return { rule_id: id, matches: 0 };
  });

  // ─── WebSocket ───

  app.register(async (instance) => {
    instance.get('/ws', { websocket: true }, (connection) => {
      connection.socket.on('message', (message: string) => {
        const event = JSON.parse(message.toString());
        connection.socket.send(JSON.stringify({ ack: event }));
      });
    });
  });

  // ─── Health ───

  app.get('/health', async () => ({ status: 'ok', service: 'n0va-api' }));

  return app;
}

export async function startServer(port = 3000): Promise<void> {
  const server = await buildServer();
  await server.listen({ port, host: '0.0.0.0' });
  server.log.info(`N0VA MAIL API listening on port ${port}`);
}

// Direct invocation
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer(Number(process.env.PORT) || 3000);
}
