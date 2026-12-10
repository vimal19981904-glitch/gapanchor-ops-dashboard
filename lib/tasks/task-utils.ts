export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  order: number;
}

export type AiExecutionStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'RUNNING'
  | 'DONE'
  | 'FAILED'
  | 'REJECTED';

export interface AiTaskOption {
  id: string;
  label: string;
  description?: string;
}

export interface AiTaskMeta {
  createdByAiAgent?: boolean;
  executionStatus?: AiExecutionStatus;
  planSteps?: string[];
  options?: AiTaskOption[];
  selectedOption?: string | null;
  threadId?: string | null;
  messageId?: string | null;
  actionId?: string | null;
  actionType?: string | null;
  approvedBy?: string | null;
  approvedFrom?: 'Chat' | 'Tasks Screen' | null;
  approvedAt?: string | null;
  rejectedBy?: string | null;
  rejectedFrom?: 'Chat' | 'Tasks Screen' | null;
  rejectedAt?: string | null;
  resultMessage?: string | null;
  webhookStatus?: number | null;
}

export interface ParsedTaskMeta {
  isStructured: boolean;
  kind: string | null;
  customerName: string | null;
  email: string | null;
  phone: string | null;
  course: string | null;
  department: string | null;
  category: string | null;
  source: string | null;
  emailSubject: string | null;
  details: string | null;
  plainDescription: string | null;
}

const SENSITIVE_KEYS = new Set([
  'callbackurl',
  'callback_url',
  'sig',
  'signature',
  'token',
  'secret',
  'apikey',
  'api_key',
  'sas',
  'sp',
  'sv',
]);

export function isValidPhone(val?: string | null): boolean {
  if (!val) return false;
  const trimmed = String(val).trim();
  if (!trimmed || trimmed.includes('@')) return false;
  // Must contain at least 6 digits
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 6;
}

export function cleanPhone(val?: string | null): string | null {
  if (!isValidPhone(val)) return null;
  return String(val).trim();
}

export function stripSensitiveKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = stripSensitiveKeys(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Extracts raw JSON object from task.description if valid JSON, or returns null.
 * NEVER call this on the client for sensitive fields — server uses this before stripping.
 */
export function tryParseJsonObject(raw?: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts callbackUrl from server-only description or aiMetaJson without exposing it to the client.
 */
export function extractServerCallbackUrl(description?: string | null, aiMetaJson?: string | null): string | null {
  const descObj = tryParseJsonObject(description);
  if (descObj && typeof descObj.callbackUrl === 'string' && descObj.callbackUrl.trim()) {
    return descObj.callbackUrl.trim();
  }
  const aiObj = tryParseJsonObject(aiMetaJson);
  if (aiObj && typeof aiObj.callbackUrl === 'string' && aiObj.callbackUrl.trim()) {
    return aiObj.callbackUrl.trim();
  }
  return null;
}

/**
 * Parses task.description + relatedPhone + aiMeta into clean displayable fields.
 * Never returns callbackUrl, signatures, or tokens.
 */
export function parseTaskDescription(
  description?: string | null,
  relatedPhone?: string | null,
  aiMeta?: AiTaskMeta | null,
): ParsedTaskMeta {
  const obj = tryParseJsonObject(description);
  if (!obj) {
    return {
      isStructured: false,
      kind: null,
      customerName: null,
      email: null,
      phone: cleanPhone(relatedPhone),
      course: null,
      department: null,
      category: aiMeta?.createdByAiAgent ? 'AI TASK' : null,
      source: aiMeta?.createdByAiAgent ? 'Created by AI Agent' : null,
      emailSubject: null,
      details: null,
      plainDescription: description ? description.trim() : null,
    };
  }

  const emailRaw =
    typeof obj.customerEmail === 'string'
      ? obj.customerEmail.trim()
      : typeof obj.email === 'string'
      ? obj.email.trim()
      : null;

  const phoneCandidate =
    cleanPhone(typeof obj.phone === 'string' ? obj.phone : null) ||
    cleanPhone(typeof obj.customerPhone === 'string' ? obj.customerPhone : null) ||
    cleanPhone(relatedPhone);

  const leadNameRaw =
    typeof obj.leadName === 'string'
      ? obj.leadName.trim()
      : typeof obj.customerName === 'string'
      ? obj.customerName.trim()
      : null;

  const customerName =
    leadNameRaw && (!emailRaw || leadNameRaw.toLowerCase() !== emailRaw.toLowerCase())
      ? leadNameRaw
      : null;

  const rawSource =
    typeof obj.source === 'string' && obj.source.trim()
      ? obj.source.trim()
      : aiMeta?.createdByAiAgent
      ? 'Created by AI Agent'
      : null;

  const rawCategory =
    typeof obj.category === 'string' && obj.category.trim()
      ? obj.category.trim().toUpperCase()
      : aiMeta?.createdByAiAgent
      ? 'AI TASK'
      : null;

  const rawDetails =
    typeof obj.details === 'string' && obj.details.trim()
      ? obj.details.trim().replace(/\r\n/g, '\n')
      : null;

  return {
    isStructured: true,
    kind: typeof obj.kind === 'string' ? obj.kind.trim().toUpperCase() : null,
    customerName,
    email: emailRaw || null,
    phone: phoneCandidate,
    course: typeof obj.course === 'string' && obj.course.trim() ? obj.course.trim() : null,
    department: typeof obj.department === 'string' && obj.department.trim() ? obj.department.trim() : null,
    category: rawCategory,
    source: rawSource,
    emailSubject: typeof obj.emailSubject === 'string' && obj.emailSubject.trim() ? obj.emailSubject.trim() : null,
    details: rawDetails,
    plainDescription: null,
  };
}

export function sanitizeDescriptionForClient(description?: string | null): string | null {
  if (!description) return null;
  const obj = tryParseJsonObject(description);
  if (!obj) return description;
  return JSON.stringify(stripSensitiveKeys(obj));
}

export function parseChecklist(raw?: string | null): ChecklistItem[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item, idx) => ({
        id: String(item?.id || `chk-${idx + 1}`),
        text: String(item?.text || '').trim(),
        done: Boolean(item?.done),
        order: typeof item?.order === 'number' ? item.order : idx,
      }))
      .filter((item) => item.text.length > 0)
      .sort((a, b) => a.order - b.order)
      .map((item, idx) => ({ ...item, order: idx }));
  } catch {
    return [];
  }
}

export function serializeChecklist(items: ChecklistItem[]): string {
  const normalized = items
    .map((item, idx) => ({
      id: item.id || `chk-${Date.now()}-${idx}`,
      text: String(item.text || '').trim(),
      done: Boolean(item.done),
      order: idx,
    }))
    .filter((item) => item.text.length > 0);
  return JSON.stringify(normalized);
}

export function resetChecklistForRecurrence(raw?: string | null): string | null {
  const items = parseChecklist(raw);
  if (items.length === 0) return null;
  return serializeChecklist(
    items.map((item, idx) => ({
      ...item,
      id: `chk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      done: false,
      order: idx,
    })),
  );
}

export function computeChecklistStats(items: ChecklistItem[]): {
  total: number;
  done: number;
  percent: number;
} {
  const total = items.length;
  if (total === 0) return { total: 0, done: 0, percent: 0 };
  const done = items.filter((i) => i.done).length;
  const percent = Math.round((done / total) * 100);
  return { total, done, percent };
}

export function parseAiMeta(raw?: string | null): AiTaskMeta | null {
  const obj = tryParseJsonObject(raw);
  if (!obj) return null;
  return stripSensitiveKeys(obj) as unknown as AiTaskMeta;
}

/**
 * Computes automatic status transitions when checklist items are ticked/unticked.
 */
export function computeAutoStatusFromChecklist(
  currentStatus: string,
  prevItems: ChecklistItem[],
  nextItems: ChecklistItem[],
  autoCompleteOnAllDone = false,
): string | null {
  if (nextItems.length === 0) return null;
  const prevDone = prevItems.filter((i) => i.done).length;
  const nextDone = nextItems.filter((i) => i.done).length;
  const total = nextItems.length;

  // No tick change (e.g. only added/renamed/reordered)
  if (prevDone === nextDone && prevItems.length === nextItems.length) {
    return null;
  }

  // All items ticked
  if (nextDone === total) {
    const target = autoCompleteOnAllDone ? 'COMPLETED' : 'REVIEW';
    return currentStatus !== target ? target : null;
  }

  // Some items ticked (first tick moves OPEN -> IN_PROGRESS; unticking from REVIEW/COMPLETED moves back to IN_PROGRESS)
  if (nextDone > 0) {
    if (currentStatus === 'OPEN' || currentStatus === 'REVIEW' || currentStatus === 'COMPLETED') {
      return 'IN_PROGRESS';
    }
    return null;
  }

  // 0 items ticked: if unticked from REVIEW/COMPLETED/IN_PROGRESS -> move back to OPEN
  if (nextDone === 0 && (currentStatus === 'REVIEW' || currentStatus === 'COMPLETED')) {
    return 'OPEN';
  }

  return null;
}
