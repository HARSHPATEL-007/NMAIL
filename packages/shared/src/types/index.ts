/**
 * @n0va/shared/types
 * Core domain types for N0VA MAIL platform
 */

// ─── Identity ───

export interface TenantIdBrand {
  readonly __brand: 'TenantId';
}
export type TenantId = string & TenantIdBrand;

export interface MessageIdBrand {
  readonly __brand: 'MessageId';
}
export type MessageId = string & MessageIdBrand;

export interface ThreadIdBrand {
  readonly __brand: 'ThreadId';
}
export type ThreadId = string & ThreadIdBrand;

export interface MailboxIdBrand {
  readonly __brand: 'MailboxId';
}
export type MailboxId = string & MailboxIdBrand;

// ─── Envelope ───

export interface MailAddress {
  name?: string;
  email: string;
  verified?: boolean;
}

export type RecipientType = 'to' | 'cc' | 'bcc';

export interface Recipient extends MailAddress {
  type: RecipientType;
}

export interface ReceivedHop {
  from: string;
  by: string;
  date: Date;
  tls_version: string;
  cipher: string;
  pq_enabled: boolean;
}

export interface MailEnvelope {
  from: MailAddress;
  to: Recipient[];
  cc?: Recipient[];
  bcc?: Recipient[];
  reply_to?: MailAddress[];
  return_path?: string;
  received: ReceivedHop[];
}

// ─── Content ───

export interface SubjectData {
  raw: string;
  normalized: string;
  language: string;
  charset: string;
}

export interface MailBody {
  text_plain: string;
  text_html?: string;
  preview: string;
  preview_length: number;
  word_count: number;
  reading_time_seconds: number;
}

// ─── Attachments ───

export type VirusScanStatus = 'pending' | 'clean' | 'infected' | 'error';
export type DLPScanStatus = 'pending' | 'passed' | 'blocked' | 'flagged';

export interface VirusScanResult {
  status: VirusScanStatus;
  engine: string;
  scanned_at: Date;
  sandbox_result?: string;
}

export interface DLPScanResult {
  status: DLPScanStatus;
  policies_triggered: string[];
  pii_detected: boolean;
}

export interface Attachment {
  attachment_id: string;
  filename: string;
  display_name?: string;
  size_bytes: number;
  content_type: string;
  storage_key: string;
  checksum: string;
  virus_scan: VirusScanResult;
  dlp_scan: DLPScanResult;
  ocr_text?: string;
  extracted_entities?: ExtractedEntity[];
}

export interface ExtractedEntity {
  type: string;
  value: string;
  context?: string;
}

// ─── Organization ───

export type FolderName = 'INBOX' | 'Sent' | 'Drafts' | 'Trash' | 'Spam' | 'Archive' | string;

export interface MailFlags {
  read: boolean;
  starred: boolean;
  answered: boolean;
  forwarded: boolean;
  flagged: boolean;
  draft: boolean;
  deleted: boolean;
  spam: boolean;
  virus: boolean;
}

// ─── AI Enrichment ───

export type SentimentLabel = 'positive' | 'negative' | 'neutral' | 'mixed';
export type UrgencyLevel = 'low' | 'medium' | 'high' | 'critical';
export type PriorityLevel = 'low' | 'normal' | 'important' | 'critical';

export interface AIAnalysis {
  sentiment: SentimentLabel;
  sentiment_score: number;
  urgency: UrgencyLevel;
  urgency_score: number;
  priority: PriorityLevel;
  priority_score: number;
  category: string;
  category_confidence: number;
  language: string;
  language_confidence: number;
  topics: string[];
  entities: ExtractedEntity[];
  action_items: ActionItem[];
  summary: string;
  suggested_reply?: string;
}

export interface ActionItem {
  text: string;
  assignee?: string;
  due_date?: Date;
}

// ─── Compliance ───

export interface RetentionPolicy {
  policy_id: string;
  retain_until: Date;
  legal_hold: boolean;
  hold_expires_at?: Date;
  auto_delete_after?: Date;
}

export interface AuditEvent {
  action: string;
  actor: string;
  timestamp: Date;
  hash: string;
  merkle_root?: string;
  details?: Record<string, unknown>;
}

// ─── Message Document ───

export interface MailMessage {
  _id: string;
  tenant_id: TenantId;
  message_id: MessageId;
  thread_id: ThreadId;
  mailbox_id: MailboxId;
  envelope: MailEnvelope;
  subject: SubjectData;
  body: MailBody;
  attachments: Attachment[];
  folder: FolderName;
  folder_path: string;
  labels: string[];
  flags: MailFlags;
  ai_analysis?: AIAnalysis;
  retention: RetentionPolicy;
  audit_chain: AuditEvent[];
  created_at: Date;
  updated_at: Date;
  received_at: Date;
  read_at?: Date;
  answered_at?: Date;
  deleted_at?: Date;
}

// ─── API Types ───

export interface PaginationInput {
  limit: number;
  offset?: number;
  cursor?: string;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  has_more: boolean;
  next_cursor?: string;
}

export interface MailSearchFilters {
  folder?: FolderName;
  labels?: string[];
  has_attachments?: boolean;
  date_from?: Date;
  date_to?: Date;
  from?: string;
  to?: string;
  sentiment?: SentimentLabel;
  priority?: PriorityLevel;
  is_read?: boolean;
}

export interface SendMailInput {
  to: Recipient[];
  cc?: Recipient[];
  bcc?: Recipient[];
  subject: string;
  body: {
    text: string;
    html?: string;
  };
  attachments?: string[];
  options?: SendMailOptions;
}

export interface SendMailOptions {
  track_opens?: boolean;
  track_clicks?: boolean;
  schedule_send?: Date;
  priority?: PriorityLevel;
  reply_to?: string;
}

// ─── WebSocket Events ───

export type WSEventType =
  | 'mail.received'
  | 'mail.sent'
  | 'mail.read'
  | 'mail.thread_update'
  | 'mail.label_change'
  | 'mail.folder_change'
  | 'mail.spam_detected'
  | 'mail.ai_suggestion';

export interface WSEvent<T = unknown> {
  event: WSEventType;
  tenant_id: TenantId;
  timestamp: Date;
  data: T;
}

// ─── Agent Types ───

export type AgentPersona =
  | 'mail_concierge'
  | 'reply_assistant'
  | 'meeting_agent'
  | 'task_extractor'
  | 'crm_sync'
  | 'compliance_agent'
  | 'threat_hunter'
  | 'executive_brief'
  | 'cross_module'
  | 'custom';

export type AutonomyLevel = 'low' | 'medium' | 'high' | 'consciousness';

export interface AgentConfig {
  agent_id: string;
  name: string;
  persona: AgentPersona;
  autonomy_level: AutonomyLevel;
  permissions: AgentPermissions;
  max_daily_actions: number;
  sandbox_enabled: boolean;
}

export interface AgentPermissions {
  mail: ('read' | 'write' | 'delete' | 'search' | 'send')[];
  tasks?: ('create' | 'read' | 'update')[];
  calendar?: ('read' | 'create' | 'update')[];
  crm?: ('read' | 'create' | 'update')[];
}
