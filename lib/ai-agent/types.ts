export type AgentMode =
  | 'briefing'
  | 'leads'
  | 'pipeline'
  | 'tasks'
  | 'drafts'
  | 'preview'
  | 'chat';

export interface SourceCheckItem {
  name: string;
  label: string;
  count: number;
  status: 'ok' | 'empty';
}

export interface RecommendationItem {
  module: 'Leads' | 'Pipeline' | 'Tasks' | 'WhatsApp' | 'Broadcasts' | 'Finance';
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  reason: string;
  suggestedNextStep: string;
  entityName?: string;
}

export interface DraftItem {
  id: string;
  kind: 'whatsapp' | 'broadcast' | 'email' | 'quote';
  title: string;
  target?: string;
  phone?: string;
  body: string;
}

export interface ProposedActionItem {
  id: string;
  actionType: string;
  target: string;
  summary: string;
  payloadPreview: Record<string, unknown>;
  status: 'PREVIEW_ONLY';
}

export interface InterruptPreviewPayload {
  gateName: 'human_approval_gate';
  betaMode: 'READ_ONLY_ADVISOR';
  autoExecutionEnabled: false;
  interrupted: boolean;
  note: string;
  actionsCount: number;
}

export interface AgentRunResult {
  threadId: string;
  mode: AgentMode;
  answer: string;
  sourcesChecked: SourceCheckItem[];
  recommendations: RecommendationItem[];
  drafts: DraftItem[];
  proposedActions: ProposedActionItem[];
  interruptPreview: InterruptPreviewPayload;
  modelUsed: string;
}
