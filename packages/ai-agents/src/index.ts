import type {
  AgentConfig,
  AgentPersona,
  AutonomyLevel,
  AgentPermissions,
  MailMessage,
  WSEvent,
} from '@n0va/shared';

export interface ToolCall {
  tool: string;
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  tool: string;
  success: boolean;
  data?: unknown;
  error?: string;
}

export interface AgentContext {
  sessionId: string;
  tenantId: string;
  mailboxId?: string;
  threadId?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentStep {
  type: 'tool_call' | 'reasoning' | 'observation' | 'decision';
  content: string;
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
}

export abstract class BaseAgent {
  protected config: AgentConfig;
  protected context?: AgentContext;
  protected history: AgentStep[] = [];

  constructor(config: AgentConfig) {
    this.config = config;
  }

  get persona(): AgentPersona {
    return this.config.persona;
  }

  get autonomyLevel(): AutonomyLevel {
    return this.config.autonomy_level;
  }

  setContext(context: AgentContext): void {
    this.context = context;
  }

  abstract process(message: MailMessage): Promise<AgentStep[]>;

  protected addStep(step: AgentStep): void {
    this.history.push(step);
  }

  protected clearHistory(): void {
    this.history = [];
  }

  canPerform(action: string): boolean {
    return this.config.permissions.mail.includes(action as keyof AgentPermissions['mail']);
  }
}

export class MailConciergeAgent extends BaseAgent {
  async process(message: MailMessage): Promise<AgentStep[]> {
    this.clearHistory();

    this.addStep({
      type: 'reasoning',
      content: `Analyzing message: "${message.subject.raw}" from ${message.envelope.from.email}`,
    });

    this.addStep({
      type: 'observation',
      content: `Folder: ${message.folder}, Labels: ${message.labels.join(', ')}, Priority: ${message.ai_analysis?.priority ?? 'unknown'}`,
    });

    this.addStep({
      type: 'decision',
      content: 'Auto-labeling and prioritizing based on content analysis',
      toolCalls: [
        { tool: 'mail.apply_label', parameters: { labels: ['processed'] } },
      ],
    });

    return this.history;
  }
}

export class ReplyAssistantAgent extends BaseAgent {
  async process(message: MailMessage): Promise<AgentStep[]> {
    this.clearHistory();

    this.addStep({
      type: 'reasoning',
      content: 'Generating contextual reply suggestions',
      toolCalls: [
        { tool: 'mail.suggest_reply', parameters: { thread_id: message.thread_id } },
      ],
    });

    return this.history;
  }
}

export class MeetingAgent extends BaseAgent {
  async process(message: MailMessage): Promise<AgentStep[]> {
    this.clearHistory();

    this.addStep({
      type: 'reasoning',
      content: 'Detecting meeting intent from message',
    });

    this.addStep({
      type: 'tool_call',
      content: 'Checking calendar availability',
      toolCalls: [
        { tool: 'calendar.check_availability', parameters: { attendees: message.envelope.to.map(r => r.email) } },
      ],
    });

    return this.history;
  }
}

export class TaskExtractorAgent extends BaseAgent {
  async process(message: MailMessage): Promise<AgentStep[]> {
    this.clearHistory();

    this.addStep({
      type: 'reasoning',
      content: 'Extracting action items from email content',
      toolCalls: [
        { tool: 'mail.extract_action_items', parameters: { message_id: message._id } },
      ],
    });

    return this.history;
  }
}

export class ComplianceAgent extends BaseAgent {
  async process(message: MailMessage): Promise<AgentStep[]> {
    this.clearHistory();

    this.addStep({
      type: 'reasoning',
      content: 'Running compliance and DLP checks',
      toolCalls: [
        { tool: 'dlp.scan', parameters: { message_id: message._id } },
        { tool: 'retention.apply_policy', parameters: { message_id: message._id } },
      ],
    });

    return this.history;
  }
}

export class AgentRegistry {
  private agents = new Map<string, BaseAgent>();

  register(agent: BaseAgent): void {
    this.agents.set(agent.config.agent_id, agent);
  }

  get(agentId: string): BaseAgent | undefined {
    return this.agents.get(agentId);
  }

  getByPersona(persona: AgentPersona): BaseAgent[] {
    return Array.from(this.agents.values()).filter(a => a.persona === persona);
  }

  async route(message: MailMessage, personas: AgentPersona[]): Promise<Map<AgentPersona, AgentStep[]>> {
    const results = new Map<AgentPersona, AgentStep[]>();

    for (const persona of personas) {
      const agents = this.getByPersona(persona);
      for (const agent of agents) {
        const steps = await agent.process(message);
        results.set(persona, steps);
      }
    }

    return results;
  }
}
