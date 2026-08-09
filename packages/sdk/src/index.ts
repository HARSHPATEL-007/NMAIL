import type {
  MailMessage,
  SendMailInput,
  MailSearchFilters,
  PaginatedResult,
  AgentConfig,
  WSEvent,
  WSEventType,
} from '@n0va/shared';

export interface SDKConfig {
  baseURL: string;
  apiKey: string;
  wsURL?: string;
  timeout?: number;
}

export class N0VAMailSDK {
  private config: SDKConfig;
  private ws?: WebSocket;

  constructor(config: SDKConfig) {
    this.config = config;
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.config.apiKey}`,
    };
  }

  // ─── Messages ───

  async listMessages(folder?: string, limit?: number): Promise<PaginatedResult<MailMessage>> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/messages?folder=${folder}&limit=${limit}`, {
      headers: this.headers(),
    });
    return res.json();
  }

  async getMessage(id: string): Promise<MailMessage | null> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/messages/${id}`, {
      headers: this.headers(),
    });
    return res.json();
  }

  async sendMail(input: SendMailInput): Promise<{ messageId: string; status: string }> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/messages`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(input),
    });
    return res.json();
  }

  async search(query: string, filters?: MailSearchFilters): Promise<PaginatedResult<MailMessage>> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/search`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ query, filters }),
    });
    return res.json();
  }

  async batchOperation(operation: string, messageIds: string[], destination?: string): Promise<unknown> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/messages/batch`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ operation, message_ids: messageIds, destination }),
    });
    return res.json();
  }

  // ─── Folders ───

  async listFolders(): Promise<unknown> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/folders`, {
      headers: this.headers(),
    });
    return res.json();
  }

  async createFolder(name: string, parent?: string, color?: string): Promise<unknown> {
    const res = await fetch(`${this.config.baseURL}/v1/mail/folders`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ name, parent, color }),
    });
    return res.json();
  }

  // ─── Agents ───

  async registerAgent(config: Omit<AgentConfig, 'agent_id'>): Promise<{ agentId: string; apiKey: string }> {
    const res = await fetch(`${this.config.baseURL}/v1/ai/agents/register`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(config),
    });
    return res.json();
  }

  // ─── WebSocket ───

  connect(onEvent: (event: WSEvent) => void): void {
    if (!this.config.wsURL) return;
    this.ws = new WebSocket(this.config.wsURL, [], {
      headers: { Authorization: `Bearer ${this.config.apiKey}` },
    });
    this.ws.onmessage = (msg) => {
      onEvent(JSON.parse(msg.data));
    };
  }

  disconnect(): void {
    this.ws?.close();
  }
}

export default N0VAMailSDK;
