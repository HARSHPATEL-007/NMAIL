import { MongoClient, Db, Collection, IndexDescription } from 'mongodb';
import type { MailMessage, PaginatedResult, MailSearchFilters, FolderName } from '@n0va/shared';
import { logger } from '../logger.js';

export interface MongoDBConfig {
  uri: string;
  database?: string;
}

export interface StorageAdapter {
  storeMessage(message: MailMessage): Promise<string>;
  getMessage(id: string): Promise<MailMessage | null>;
  updateMessage(id: string, updates: Partial<MailMessage>): Promise<void>;
  deleteMessage(id: string): Promise<void>;
  searchMessages(query: StorageQuery): Promise<MailMessage[]>;
  initialize(): Promise<void>;
  close(): Promise<void>;
}

export interface StorageQuery {
  tenant_id?: string;
  mailbox_id?: string;
  folder?: string;
  thread_id?: string;
  limit?: number;
  offset?: number;
  sort?: { field: string; direction: 'asc' | 'desc' }[];
}

export class MongoDBStorage implements StorageAdapter {
  private client: MongoClient;
  private db!: Db;
  private messages!: Collection<MailMessage>;
  private initialized = false;

  constructor(private config: MongoDBConfig) {
    this.client = new MongoClient(config.uri, {
      maxPoolSize: 50,
      minPoolSize: 10,
      retryWrites: true,
      w: 'majority',
      readPreference: 'secondaryPreferred',
    });
  }

  async initialize(): Promise<void> {
    await this.client.connect();
    this.db = this.client.db(this.config.database || 'n0va_mail');
    this.messages = this.db.collection<MailMessage>('messages');
    await this.createIndexes();
    this.initialized = true;
    logger.info('MongoDB storage initialized');
  }

  private async createIndexes(): Promise<void> {
    const indexes: IndexDescription[] = [
      { key: { tenant_id: 1, _id: 1 }, name: 'tenant_message' },
      { key: { tenant_id: 1, 'envelope.from.email': 1, created_at: -1 }, name: 'from_date' },
      { key: { tenant_id: 1, folder: 1, created_at: -1 }, name: 'folder_date' },
      { key: { tenant_id: 1, thread_id: 1, created_at: 1 }, name: 'thread' },
      { key: { tenant_id: 1, mailbox_id: 1, folder: 1, created_at: -1 }, name: 'mailbox_folder_date' },
      { key: { tenant_id: 1, 'subject.normalized': 'text', 'body.text_plain': 'text' }, name: 'text_search' },
      { key: { tenant_id: 1, labels: 1 }, name: 'labels' },
      { key: { tenant_id: 1, 'ai_analysis.priority': 1 }, name: 'priority' },
      { key: { tenant_id: 1, 'flags.read': 1 }, name: 'read_status' },
      { key: { created_at: 1 }, name: 'created_at' },
      { key: { tenant_id: 1, message_id: 1 }, name: 'unique_message_id', unique: true },
    ];

    for (const index of indexes) {
      try {
        await this.messages.createIndex(index.key, {
          name: index.name,
          unique: index.unique || false,
          background: true,
        });
      } catch (err: any) {
        if (err.code !== 86) {
          logger.warn(`Failed to create index ${index.name}`, { error: err.message });
        }
      }
    }
  }

  async storeMessage(message: MailMessage): Promise<string> {
    const result = await this.messages.insertOne(message);
    return result.insertedId.toString();
  }

  async getMessage(id: string): Promise<MailMessage | null> {
    return this.messages.findOne({ _id: id } as any);
  }

  async getMessageByMessageId(tenantId: string, messageId: string): Promise<MailMessage | null> {
    return this.messages.findOne({ tenant_id: tenantId, message_id: messageId } as any);
  }

  async updateMessage(id: string, updates: Partial<MailMessage>): Promise<boolean> {
    const result = await this.messages.updateOne(
      { _id: id } as any,
      {
        $set: { ...updates, updated_at: new Date() },
        $push: {
          audit_chain: {
            action: 'UPDATED',
            actor: 'system',
            timestamp: new Date(),
            hash: this.computeHash(JSON.stringify(updates)),
          },
        },
      }
    );
    return result.modifiedCount > 0;
  }

  async deleteMessage(id: string, soft = true): Promise<boolean> {
    if (soft) {
      const result = await this.messages.updateOne(
        { _id: id } as any,
        { $set: { deleted_at: new Date(), 'flags.deleted': true } }
      );
      return result.modifiedCount > 0;
    }
    const result = await this.messages.deleteOne({ _id: id } as any);
    return result.deletedCount > 0;
  }

  async listMessages(
    tenantId: string,
    folder?: FolderName,
    mailboxId?: string,
    filters?: MailSearchFilters,
    limit = 50,
    offset = 0
  ): Promise<PaginatedResult<MailMessage>> {
    const query: Record<string, unknown> = { tenant_id: tenantId };

    if (folder) query.folder = folder;
    if (mailboxId) query.mailbox_id = mailboxId;
    if (filters?.labels?.length) query.labels = { $in: filters.labels };
    if (filters?.has_attachments !== undefined) query['attachments.attachment_id'] = { $exists: filters.has_attachments };
    if (filters?.from) query['envelope.from.email'] = filters.from;
    if (filters?.is_read !== undefined) query['flags.read'] = filters.is_read;
    if (filters?.sentiment) query['ai_analysis.sentiment'] = filters.sentiment;
    if (filters?.priority) query['ai_analysis.priority'] = filters.priority;

    if (filters?.date_from || filters?.date_to) {
      query.created_at = {};
      if (filters.date_from) (query.created_at as Record<string, Date>).$gte = filters.date_from;
      if (filters.date_to) (query.created_at as Record<string, Date>).$lte = filters.date_to;
    }

    const [data, total] = await Promise.all([
      this.messages.find(query).sort({ created_at: -1 }).skip(offset).limit(limit).toArray(),
      this.messages.countDocuments(query),
    ]);

    return {
      data,
      total,
      has_more: offset + data.length < total,
      next_cursor: offset + data.length < total
        ? Buffer.from(JSON.stringify({ offset: offset + limit })).toString('base64')
        : undefined,
    };
  }

  async searchMessages(tenantId: string, query: string, limit = 50, offset = 0): Promise<PaginatedResult<MailMessage>> {
    const searchQuery = { tenant_id: tenantId, $text: { $search: query } };
    const [data, total] = await Promise.all([
      this.messages.find(searchQuery, { score: { $meta: 'textScore' } })
        .sort({ score: { $meta: 'textScore' } }).skip(offset).limit(limit).toArray(),
      this.messages.countDocuments(searchQuery),
    ]);

    return { data, total, has_more: offset + data.length < total, next_cursor: undefined };
  }

  async getThreadMessages(tenantId: string, threadId: string): Promise<MailMessage[]> {
    return this.messages.find({ tenant_id: tenantId, thread_id: threadId }).sort({ created_at: 1 }).toArray();
  }

  async getUnreadCount(tenantId: string, folder?: FolderName): Promise<number> {
    const query: Record<string, unknown> = { tenant_id: tenantId, 'flags.read': false, 'flags.deleted': false };
    if (folder) query.folder = folder;
    return this.messages.countDocuments(query);
  }

  async applyLabel(messageIds: string[], labels: string[]): Promise<number> {
    const result = await this.messages.updateMany(
      { _id: { $in: messageIds } } as any,
      { $addToSet: { labels: { $each: labels } } }
    );
    return result.modifiedCount;
  }

  async moveToFolder(messageIds: string[], folder: FolderName): Promise<number> {
    const result = await this.messages.updateMany(
      { _id: { $in: messageIds } } as any,
      { $set: { folder, folder_path: `/${folder}` } }
    );
    return result.modifiedCount;
  }

  async markRead(messageIds: string[], read = true): Promise<number> {
    const result = await this.messages.updateMany(
      { _id: { $in: messageIds } } as any,
      { $set: { 'flags.read': read, read_at: read ? new Date() : null } }
    );
    return result.modifiedCount;
  }

  async getStats(tenantId: string): Promise<{ total: number; unread: number; starred: number; sizeBytes: number }> {
    const pipeline = this.messages.aggregate([
      { $match: { tenant_id: tenantId, 'flags.deleted': false } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        unread: { $sum: { $cond: ['$flags.read', 0, 1] } },
        starred: { $sum: { $cond: ['$flags.starred', 1, 0] } },
        sizeBytes: { $sum: { $sum: '$attachments.size_bytes' } },
      } },
    ]);
    const [stats] = await pipeline.toArray();
    return stats || { total: 0, unread: 0, starred: 0, sizeBytes: 0 };
  }

  async close(): Promise<void> {
    await this.client.close();
    logger.info('MongoDB connection closed');
  }

  private computeHash(data: string): string {
    return require('crypto').createHash('sha256').update(data).digest('hex');
  }
}
