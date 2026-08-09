import type { MessageDocument } from '@n0va/shared';

export interface StorageAdapter {
  storeMessage(message: MessageDocument): Promise<string>;
  getMessage(id: string): Promise<MessageDocument | null>;
  updateMessage(id: string, updates: Partial<MessageDocument>): Promise<void>;
  deleteMessage(id: string): Promise<void>;
  searchMessages(query: StorageQuery): Promise<MessageDocument[]>;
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

export interface ObjectStorageAdapter {
  storeAttachment(attachmentId: string, data: Buffer): Promise<string>;
  getAttachment(storageKey: string): Promise<Buffer>;
  deleteAttachment(storageKey: string): Promise<void>;
}

export class MongoDBStorage implements StorageAdapter {
  constructor(private mongoUri: string) {}

  async storeMessage(message: MessageDocument): Promise<string> {
    // MongoDB insert with sharding key {tenant_id, _id}
    return message._id;
  }

  async getMessage(id: string): Promise<MessageDocument | null> {
    return null;
  }

  async updateMessage(id: string, updates: Partial<MessageDocument>): Promise<void> {}

  async deleteMessage(id: string): Promise<void> {}

  async searchMessages(query: StorageQuery): Promise<MessageDocument[]> {
    return [];
  }
}

export class S3ObjectStorage implements ObjectStorageAdapter {
  constructor(private bucket: string) {}

  async storeAttachment(attachmentId: string, data: Buffer): Promise<string> {
    return `s3://${this.bucket}/attachments/${attachmentId}`;
  }

  async getAttachment(storageKey: string): Promise<Buffer> {
    return Buffer.alloc(0);
  }

  async deleteAttachment(storageKey: string): Promise<void> {}
}
