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

export type ActionApprovalStatus =
  | 'PREVIEW_ONLY'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED';

export interface ProposedTaskDraft {
  title: string;
  description?: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dueAt?: string | null;
  assignedToId?: string | null;
  assignedToName?: string | null;
  relatedPhone?: string | null;
  relatedEnquiryId?: string | null;
  matchedLeadName?: string | null;
  planSteps?: string[];
  checklist?: Array<{ id: string; text: string; done: boolean; order: number }>;
  options?: Array<{ id: string; label: string; description?: string }>;
  selectedOption?: string | null;
}

export interface ExecutedTaskResult {
  id: string;
  title: string;
  status: string;
  priority: string;
  assignedToName?: string | null;
  dueAt?: string | null;
}

export interface ProposedActionItem {
  id: string;
  actionType: string;
  target: string;
  summary: string;
  payloadPreview: Record<string, unknown>;
  status: ActionApprovalStatus;
  executedTask?: ExecutedTaskResult;
  decidedAt?: string;
  decidedBy?: string;
}

export interface InterruptPreviewPayload {
  gateName: 'human_approval_gate';
  betaMode: 'READ_ONLY_ADVISOR' | 'HUMAN_APPROVAL_GATE';
  autoExecutionEnabled: boolean;
  requiresApproval?: boolean;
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
