import { extractActionItems, ActionItem } from '@/lib/action-items-parser';

export type NotesMatchMode = 'any' | 'all';
export type NotesPresence = 'any' | 'has' | 'none';
export type DatePreset = 'all' | 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'custom';
export type NotContactedDays = null | 3 | 7 | 14 | 30;
export type FollowUpFilter = 'all' | 'today' | 'overdue' | 'thisWeek' | 'none';

export type FilterLogic = 'AND' | 'OR';
export type TeamsSearchScope = 'both' | 'transcript' | 'ai_summary';
export type ActionItemsToggleScope = 'all' | 'open_only' | 'completed_only' | 'open_and_completed';

export type FilterFieldKey =
  | 'leadName'
  | 'leadPhone'
  | 'leadEmail'
  | 'leadCode'
  | 'createdAt'
  | 'assignmentStatus'
  | 'assignedToId'
  | 'contactStatus'
  | 'leadQuality'
  | 'internalNotes'
  | 'teamsContent'
  | 'actionItemAvailability'
  | 'actionItemStatus'
  | 'actionItemKeyword'
  | 'actionItemCreatedDate'
  | 'actionItemDueDate'
  | 'actionItemOverdue'
  | 'openActionItemCount'
  | 'completedActionItemCount'
  | 'callScore'
  | 'source';

export type FilterOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'is_empty'
  | 'is_not_empty'
  | 'is'
  | 'is_not'
  | 'before'
  | 'after'
  | 'between'
  | 'on'
  | 'gt'
  | 'lt';

export type FilterFieldValueType =
  | 'text'
  | 'date'
  | 'status'
  | 'boolean'
  | 'number'
  | 'teams_content'
  | 'action_availability'
  | 'action_status';

export interface FilterCondition {
  id: string;
  type: 'condition';
  field: FilterFieldKey;
  operator: FilterOperator;
  value: string;
  valueEnd?: string;
  scope?: TeamsSearchScope;
}

export interface FilterGroup {
  id: string;
  type: 'group';
  logic: FilterLogic;
  items: Array<FilterCondition | FilterGroup>;
}

export interface FieldDefinition {
  key: FilterFieldKey;
  label: string;
  category:
    | 'Basic Lead Info'
    | 'Assignment & Status'
    | 'Internal Notes'
    | 'Teams Transcript & AI Summary'
    | 'CX Experience – Action Items';
  valueType: FilterFieldValueType;
  operators: Array<{ value: FilterOperator; label: string }>;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

export const FILTER_FIELD_DEFINITIONS: FieldDefinition[] = [
  // Basic Lead Info
  {
    key: 'leadName',
    label: 'Lead Name',
    category: 'Basic Lead Info',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
      { value: 'is_empty', label: 'Is empty' },
      { value: 'is_not_empty', label: 'Is not empty' },
    ],
    placeholder: 'e.g. Aarav',
  },
  {
    key: 'leadPhone',
    label: 'Lead Number',
    category: 'Basic Lead Info',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
      { value: 'is_empty', label: 'Is empty' },
      { value: 'is_not_empty', label: 'Is not empty' },
    ],
    placeholder: 'e.g. 98765',
  },
  {
    key: 'leadEmail',
    label: 'Lead Email Address',
    category: 'Basic Lead Info',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
      { value: 'is_empty', label: 'Is empty' },
      { value: 'is_not_empty', label: 'Is not empty' },
    ],
    placeholder: 'e.g. @gmail.com',
  },
  {
    key: 'leadCode',
    label: 'Lead ID',
    category: 'Basic Lead Info',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
    ],
    placeholder: 'e.g. GAMA-0012',
  },
  {
    key: 'createdAt',
    label: 'Lead Created Date',
    category: 'Basic Lead Info',
    valueType: 'date',
    operators: [
      { value: 'on', label: 'On' },
      { value: 'before', label: 'Before' },
      { value: 'after', label: 'After' },
      { value: 'between', label: 'Between' },
    ],
  },
  // Assignment & Status
  {
    key: 'assignmentStatus',
    label: 'Assignment Status',
    category: 'Assignment & Status',
    valueType: 'boolean',
    operators: [{ value: 'is', label: 'Is' }],
    options: [
      { value: 'assigned', label: 'Assigned' },
      { value: 'unassigned', label: 'Unassigned' },
    ],
  },
  {
    key: 'assignedToId',
    label: 'Lead Owner',
    category: 'Assignment & Status',
    valueType: 'status',
    operators: [
      { value: 'is', label: 'Is' },
      { value: 'is_not', label: 'Is not' },
    ],
  },
  {
    key: 'contactStatus',
    label: 'Contact Status',
    category: 'Assignment & Status',
    valueType: 'status',
    operators: [
      { value: 'is', label: 'Is' },
      { value: 'is_not', label: 'Is not' },
    ],
    options: [
      { value: 'Pending', label: 'Pending' },
      { value: 'In Touch', label: 'In Touch' },
      { value: 'Talked', label: 'Talked' },
      { value: 'Converted', label: 'Converted' },
      { value: 'Lost', label: 'Lost' },
      { value: 'Uncontacted', label: 'Uncontacted' },
    ],
  },
  {
    key: 'leadQuality',
    label: 'Lead Quality',
    category: 'Assignment & Status',
    valueType: 'status',
    operators: [
      { value: 'is', label: 'Is' },
      { value: 'is_not', label: 'Is not' },
    ],
    options: [
      { value: 'High', label: 'High Quality' },
      { value: 'Medium', label: 'Medium Quality' },
      { value: 'Low', label: 'Low Quality' },
      { value: 'Unrated', label: 'Unrated' },
    ],
  },
  {
    key: 'callScore',
    label: 'Call Score (1-10)',
    category: 'Assignment & Status',
    valueType: 'number',
    operators: [
      { value: 'equals', label: 'Equals' },
      { value: 'gt', label: 'Greater than' },
      { value: 'lt', label: 'Less than' },
      { value: 'between', label: 'Between' },
    ],
    placeholder: 'e.g. 8',
  },
  {
    key: 'source',
    label: 'Lead Source',
    category: 'Assignment & Status',
    valueType: 'status',
    operators: [
      { value: 'is', label: 'Is' },
      { value: 'is_not', label: 'Is not' },
    ],
    options: [
      { value: 'whatsapp', label: 'WhatsApp' },
      { value: 'outlook', label: 'Outlook' },
      { value: 'excel', label: 'Excel' },
      { value: 'manual', label: 'Manual' },
    ],
  },
  // Internal Notes
  {
    key: 'internalNotes',
    label: 'Internal Lead Notes',
    category: 'Internal Notes',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
      { value: 'is_empty', label: 'Is empty' },
      { value: 'is_not_empty', label: 'Is not empty' },
    ],
    placeholder: 'e.g. payment, callback, discount',
  },
  // Teams Transcript & AI Summary
  {
    key: 'teamsContent',
    label: 'Teams Transcript & AI Summary',
    category: 'Teams Transcript & AI Summary',
    valueType: 'teams_content',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
      { value: 'is_empty', label: 'Is empty' },
      { value: 'is_not_empty', label: 'Is not empty' },
    ],
    placeholder: 'e.g. Payment, Fee, Schedule, Refund',
  },
  // CX Experience – Action Items
  {
    key: 'actionItemAvailability',
    label: 'Action Item Availability',
    category: 'CX Experience – Action Items',
    valueType: 'action_availability',
    operators: [{ value: 'is', label: 'Is' }],
    options: [
      { value: 'has_items', label: 'Has Action Items' },
      { value: 'has_no_items', label: 'Has No Action Items' },
    ],
  },
  {
    key: 'actionItemStatus',
    label: 'Action Item Status',
    category: 'CX Experience – Action Items',
    valueType: 'action_status',
    operators: [{ value: 'is', label: 'Is' }],
    options: [
      { value: 'has_open', label: 'Has Open Action Items' },
      { value: 'all_completed', label: 'All Action Items Completed' },
      { value: 'has_completed', label: 'Has Completed Action Items' },
      { value: 'has_both_open_and_completed', label: 'Has Both Open & Completed' },
    ],
  },
  {
    key: 'actionItemKeyword',
    label: 'Action Item Keyword',
    category: 'CX Experience – Action Items',
    valueType: 'text',
    operators: [
      { value: 'contains', label: 'Contains' },
      { value: 'not_contains', label: 'Does not contain' },
      { value: 'equals', label: 'Equals' },
    ],
    placeholder: 'e.g. Send syllabus, Follow up',
  },
  {
    key: 'actionItemCreatedDate',
    label: 'Action Item Created Date',
    category: 'CX Experience – Action Items',
    valueType: 'date',
    operators: [
      { value: 'on', label: 'On' },
      { value: 'before', label: 'Before' },
      { value: 'after', label: 'After' },
      { value: 'between', label: 'Between' },
    ],
  },
  {
    key: 'actionItemDueDate',
    label: 'Action Item / Follow-up Due Date',
    category: 'CX Experience – Action Items',
    valueType: 'date',
    operators: [
      { value: 'on', label: 'On' },
      { value: 'before', label: 'Before' },
      { value: 'after', label: 'After' },
      { value: 'between', label: 'Between' },
    ],
  },
  {
    key: 'actionItemOverdue',
    label: 'Overdue Action Items',
    category: 'CX Experience – Action Items',
    valueType: 'boolean',
    operators: [{ value: 'is', label: 'Is' }],
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
    ],
  },
  {
    key: 'openActionItemCount',
    label: 'Number of Open Action Items',
    category: 'CX Experience – Action Items',
    valueType: 'number',
    operators: [
      { value: 'equals', label: 'Equals' },
      { value: 'gt', label: 'Greater than' },
      { value: 'lt', label: 'Less than' },
      { value: 'between', label: 'Between' },
    ],
    placeholder: 'e.g. 1',
  },
  {
    key: 'completedActionItemCount',
    label: 'Number of Completed Action Items',
    category: 'CX Experience – Action Items',
    valueType: 'number',
    operators: [
      { value: 'equals', label: 'Equals' },
      { value: 'gt', label: 'Greater than' },
      { value: 'lt', label: 'Less than' },
      { value: 'between', label: 'Between' },
    ],
    placeholder: 'e.g. 2',
  },
];

export function getFieldDefinition(key: FilterFieldKey): FieldDefinition {
  return (
    FILTER_FIELD_DEFINITIONS.find((d) => d.key === key) || FILTER_FIELD_DEFINITIONS[0]
  );
}

let uidCounter = 1;
export function makeFilterId(prefix = 'flt'): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}`;
}

export function createEmptyCondition(field: FilterFieldKey = 'teamsContent'): FilterCondition {
  const def = getFieldDefinition(field);
  return {
    id: makeFilterId('cond'),
    type: 'condition',
    field,
    operator: def.operators[0].value,
    value: def.options?.[0]?.value || '',
    valueEnd: '',
    scope: field === 'teamsContent' ? 'both' : undefined,
  };
}

export function createEmptyGroup(logic: FilterLogic = 'AND'): FilterGroup {
  return {
    id: makeFilterId('grp'),
    type: 'group',
    logic,
    items: [],
  };
}

export interface LeadFiltersState {
  // Structured Query Builder AST
  filterTree: FilterGroup;
  // Independent Indicator Toggles
  hasTeamsTranscript: boolean;
  hasActionItems: boolean;
  actionItemsScope: ActionItemsToggleScope;

  // Legacy / Direct Fields (kept for compatibility with existing URL/API callers)
  notesContain: string[];
  notesMatch: NotesMatchMode;
  notesExclude: string[];
  notesPresence: NotesPresence;
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
  notContactedDays: NotContactedDays;
  followUp: FollowUpFilter;
  scoreMin: number;
  scoreMax: number;
  includeUnrated: boolean;
  assignedTo: string[];
  sources: string[];
  missingPhone: boolean;
  missingEmail: boolean;
  duplicatesOnly: boolean;
  notPickedUp2Plus: boolean;
}

export interface SavedFilterPreset {
  id: string;
  name: string;
  isDefault?: boolean;
  filters: LeadFiltersState;
  updatedAt?: string;
}

export const DEFAULT_LEAD_FILTERS: LeadFiltersState = {
  filterTree: {
    id: 'root-group',
    type: 'group',
    logic: 'AND',
    items: [],
  },
  hasTeamsTranscript: false,
  hasActionItems: false,
  actionItemsScope: 'all',
  notesContain: [],
  notesMatch: 'any',
  notesExclude: [],
  notesPresence: 'any',
  datePreset: 'all',
  dateFrom: '',
  dateTo: '',
  notContactedDays: null,
  followUp: 'all',
  scoreMin: 1,
  scoreMax: 10,
  includeUnrated: true,
  assignedTo: [],
  sources: [],
  missingPhone: false,
  missingEmail: false,
  duplicatesOnly: false,
  notPickedUp2Plus: false,
};

// No predetermined quick-filter shortcuts in UI
export const DEFAULT_SAVED_FILTER_PRESETS: SavedFilterPreset[] = [];

export function countConditionsInGroup(group: FilterGroup): number {
  let total = 0;
  for (const item of group.items) {
    if (item.type === 'condition') {
      total += 1;
    } else {
      total += countConditionsInGroup(item);
    }
  }
  return total;
}

export function isConditionConfigured(c: FilterCondition): boolean {
  if (c.operator === 'is_empty' || c.operator === 'is_not_empty') return true;
  if (c.operator === 'between') {
    return Boolean(c.value.trim() || (c.valueEnd && c.valueEnd.trim()));
  }
  return Boolean(c.value.trim());
}

export function countActiveConditionsInGroup(group: FilterGroup): number {
  let total = 0;
  for (const item of group.items) {
    if (item.type === 'condition') {
      if (isConditionConfigured(item)) total += 1;
    } else {
      total += countActiveConditionsInGroup(item);
    }
  }
  return total;
}

export function resolveDateBounds(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
  now = new Date()
): { from: Date | null; to: Date | null } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (preset === 'today') return { from: startOfDay(now), to: endOfDay(now) };
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { from: startOfDay(y), to: endOfDay(y) };
  }
  if (preset === 'last7') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: startOfDay(start), to: endOfDay(now) };
  }
  if (preset === 'thisMonth') {
    return { from: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0), to: endOfDay(now) };
  }
  if (preset === 'custom') {
    const from = customFrom ? startOfDay(new Date(`${customFrom}T00:00:00`)) : null;
    const to = customTo ? endOfDay(new Date(`${customTo}T00:00:00`)) : null;
    return { from, to };
  }
  return { from: null, to: null };
}

export function countActiveAdvancedFilters(f: LeadFiltersState): number {
  let count = countActiveConditionsInGroup(f.filterTree);
  if (f.hasTeamsTranscript) count += 1;
  if (f.hasActionItems) count += 1;
  if (f.notesContain.length > 0) count += f.notesContain.length;
  if (f.notesExclude.length > 0) count += f.notesExclude.length;
  if (f.notesPresence !== 'any') count += 1;
  if (f.datePreset !== 'all') count += 1;
  if (f.notContactedDays !== null) count += 1;
  if (f.followUp !== 'all') count += 1;
  if (f.scoreMin > 1 || f.scoreMax < 10 || !f.includeUnrated) count += 1;
  if (f.assignedTo.length > 0) count += f.assignedTo.length;
  if (f.sources.length > 0) count += f.sources.length;
  if (f.missingPhone) count += 1;
  if (f.missingEmail) count += 1;
  if (f.duplicatesOnly) count += 1;
  if (f.notPickedUp2Plus) count += 1;
  return count;
}

export function serializeLeadFiltersToParams(f: LeadFiltersState): URLSearchParams {
  const params = new URLSearchParams();
  if (countActiveConditionsInGroup(f.filterTree) > 0) {
    params.set('tree', JSON.stringify(f.filterTree));
  }
  if (f.hasTeamsTranscript) params.set('htt', '1');
  if (f.hasActionItems) params.set('hai', '1');
  if (f.hasActionItems && f.actionItemsScope !== 'all') params.set('ais', f.actionItemsScope);
  if (f.notesContain.length > 0) params.set('nc', f.notesContain.join(','));
  if (f.notesMatch !== 'any') params.set('nm', f.notesMatch);
  if (f.notesExclude.length > 0) params.set('ne', f.notesExclude.join(','));
  if (f.notesPresence !== 'any') params.set('np', f.notesPresence);
  if (f.datePreset !== 'all') params.set('dp', f.datePreset);
  if (f.dateFrom) params.set('df', f.dateFrom);
  if (f.dateTo) params.set('dt', f.dateTo);
  if (f.notContactedDays !== null) params.set('ncd', String(f.notContactedDays));
  if (f.followUp !== 'all') params.set('fu', f.followUp);
  if (f.scoreMin > 1) params.set('smin', String(f.scoreMin));
  if (f.scoreMax < 10) params.set('smax', String(f.scoreMax));
  if (!f.includeUnrated) params.set('unrated', '0');
  if (f.assignedTo.length > 0) params.set('asg', f.assignedTo.join(','));
  if (f.sources.length > 0) params.set('src', f.sources.join(','));
  if (f.missingPhone) params.set('mp', '1');
  if (f.missingEmail) params.set('me', '1');
  if (f.duplicatesOnly) params.set('dup', '1');
  if (f.notPickedUp2Plus) params.set('npu', '1');
  return params;
}

export function parseLeadFiltersFromParams(params: URLSearchParams): LeadFiltersState {
  const splitList = (val: string | null) =>
    val ? val.split(',').map((s) => s.trim()).filter(Boolean) : [];

  let parsedTree: FilterGroup = { ...DEFAULT_LEAD_FILTERS.filterTree, items: [] };
  const rawTree = params.get('tree');
  if (rawTree) {
    try {
      const candidate = JSON.parse(rawTree);
      if (candidate && candidate.type === 'group' && Array.isArray(candidate.items)) {
        parsedTree = candidate;
      }
    } catch {
      // Ignore malformed tree param
    }
  }

  const ncdRaw = params.get('ncd');
  const ncdNum = ncdRaw ? Number(ncdRaw) : null;
  const validNcd: NotContactedDays =
    ncdNum === 3 || ncdNum === 7 || ncdNum === 14 || ncdNum === 30 ? ncdNum : null;

  const smin = Math.max(1, Math.min(10, Number(params.get('smin') || 1)));
  const smax = Math.max(smin, Math.min(10, Number(params.get('smax') || 10)));

  const aisRaw = params.get('ais');
  const actionItemsScope: ActionItemsToggleScope =
    aisRaw === 'open_only' || aisRaw === 'completed_only' || aisRaw === 'open_and_completed'
      ? aisRaw
      : 'all';

  return {
    filterTree: parsedTree,
    hasTeamsTranscript: params.get('htt') === '1',
    hasActionItems: params.get('hai') === '1',
    actionItemsScope,
    notesContain: splitList(params.get('nc')),
    notesMatch: params.get('nm') === 'all' ? 'all' : 'any',
    notesExclude: splitList(params.get('ne')),
    notesPresence:
      params.get('np') === 'has' || params.get('np') === 'none'
        ? (params.get('np') as NotesPresence)
        : 'any',
    datePreset: (['today', 'yesterday', 'last7', 'thisMonth', 'custom'].includes(
      params.get('dp') || ''
    )
      ? params.get('dp')
      : 'all') as DatePreset,
    dateFrom: params.get('df') || '',
    dateTo: params.get('dt') || '',
    notContactedDays: validNcd,
    followUp: (['today', 'overdue', 'thisWeek', 'none'].includes(params.get('fu') || '')
      ? params.get('fu')
      : 'all') as FollowUpFilter,
    scoreMin: smin,
    scoreMax: smax,
    includeUnrated: params.get('unrated') !== '0',
    assignedTo: splitList(params.get('asg')),
    sources: splitList(params.get('src')),
    missingPhone: params.get('mp') === '1',
    missingEmail: params.get('me') === '1',
    duplicatesOnly: params.get('dup') === '1',
    notPickedUp2Plus: params.get('npu') === '1',
  };
}

// ─── Prisma Where Compiler (Server-Side Pushdown) ───────────────────────────────

function buildDatePrismaRange(op: FilterOperator, val: string, valEnd?: string) {
  const toStart = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const toEnd = (s: string) => new Date(`${s}T23:59:59.999Z`);
  if (op === 'on' && val) {
    return { gte: toStart(val), lte: toEnd(val) };
  }
  if (op === 'before' && val) {
    return { lt: toStart(val) };
  }
  if (op === 'after' && val) {
    return { gt: toEnd(val) };
  }
  if (op === 'between') {
    const r: any = {};
    if (val) r.gte = toStart(val);
    if (valEnd) r.lte = toEnd(valEnd);
    return Object.keys(r).length > 0 ? r : null;
  }
  return null;
}

function buildTextConditionPrisma(column: string, op: FilterOperator, val: string): any | null {
  const v = val.trim();
  if (op === 'is_empty') {
    return { OR: [{ [column]: null }, { [column]: '' }] };
  }
  if (op === 'is_not_empty') {
    return { AND: [{ [column]: { not: null } }, { [column]: { not: '' } }] };
  }
  if (!v) return null;
  if (op === 'contains') return { [column]: { contains: v, mode: 'insensitive' } };
  if (op === 'equals') return { [column]: { equals: v, mode: 'insensitive' } };
  if (op === 'not_contains') {
    return {
      OR: [{ [column]: null }, { NOT: { [column]: { contains: v, mode: 'insensitive' } } }],
    };
  }
  return null;
}

function buildTeamsContentPrisma(c: FilterCondition): any | null {
  const scope: TeamsSearchScope = c.scope || 'both';
  const v = c.value.trim();

  const cols =
    scope === 'transcript'
      ? ['summary', 'verbatimQuotes']
      : scope === 'ai_summary'
      ? ['customerExperience']
      : ['summary', 'verbatimQuotes', 'customerExperience'];

  if (c.operator === 'is_empty') {
    return {
      OR: [
        { callTimeline: { none: {} } },
        {
          callTimeline: {
            every: {
              AND: cols.map((col) => ({ OR: [{ [col]: null }, { [col]: '' }] })),
            },
          },
        },
      ],
    };
  }

  if (c.operator === 'is_not_empty') {
    return {
      callTimeline: {
        some: {
          OR: cols.map((col) => ({
            AND: [{ [col]: { not: null } }, { [col]: { not: '' } }],
          })),
        },
      },
    };
  }

  if (!v) return null;

  if (c.operator === 'contains') {
    return {
      callTimeline: {
        some: {
          OR: cols.map((col) => ({ [col]: { contains: v, mode: 'insensitive' } })),
        },
      },
    };
  }

  if (c.operator === 'equals') {
    return {
      callTimeline: {
        some: {
          OR: cols.map((col) => ({ [col]: { equals: v, mode: 'insensitive' } })),
        },
      },
    };
  }

  if (c.operator === 'not_contains') {
    // None of the LeadCalls contain the keyword in the selected scope
    return {
      NOT: {
        callTimeline: {
          some: {
            OR: cols.map((col) => ({ [col]: { contains: v, mode: 'insensitive' } })),
          },
        },
      },
    };
  }

  return null;
}

function compileConditionToPrisma(c: FilterCondition): any | null {
  if (!isConditionConfigured(c)) return null;

  switch (c.field) {
    case 'leadName':
      return buildTextConditionPrisma('participantName', c.operator, c.value);
    case 'leadPhone':
      return buildTextConditionPrisma('phone', c.operator, c.value);
    case 'leadEmail':
      return buildTextConditionPrisma('email', c.operator, c.value);
    case 'leadCode':
      return buildTextConditionPrisma('leadCode', c.operator, c.value);
    case 'internalNotes':
      return buildTextConditionPrisma('processedNotes', c.operator, c.value);
    case 'createdAt': {
      const range = buildDatePrismaRange(c.operator, c.value, c.valueEnd);
      return range ? { messageTimestamp: range } : null;
    }
    case 'assignmentStatus': {
      if (c.value === 'assigned') {
        return { AND: [{ assignedToId: { not: null } }, { assignedToId: { not: '' } }] };
      }
      if (c.value === 'unassigned') {
        return { OR: [{ assignedToId: null }, { assignedToId: '' }] };
      }
      return null;
    }
    case 'assignedToId': {
      if (!c.value) return null;
      return c.operator === 'is_not'
        ? { OR: [{ assignedToId: null }, { assignedToId: { not: c.value } }] }
        : { assignedToId: c.value };
    }
    case 'contactStatus': {
      if (!c.value) return null;
      return c.operator === 'is_not'
        ? { contactStatus: { not: c.value } }
        : { contactStatus: c.value };
    }
    case 'leadQuality': {
      if (!c.value) return null;
      return c.operator === 'is_not'
        ? { leadQuality: { not: c.value } }
        : { leadQuality: c.value };
    }
    case 'source': {
      if (!c.value) return null;
      return c.operator === 'is_not'
        ? { NOT: { source: { equals: c.value, mode: 'insensitive' } } }
        : { source: { equals: c.value, mode: 'insensitive' } };
    }
    case 'callScore': {
      const n1 = Number(c.value);
      const n2 = c.valueEnd ? Number(c.valueEnd) : NaN;
      if (c.operator === 'equals' && !Number.isNaN(n1)) return { callScore: n1 };
      if (c.operator === 'gt' && !Number.isNaN(n1)) return { callScore: { gt: n1 } };
      if (c.operator === 'lt' && !Number.isNaN(n1)) return { callScore: { lt: n1 } };
      if (c.operator === 'between') {
        const r: any = {};
        if (!Number.isNaN(n1)) r.gte = n1;
        if (!Number.isNaN(n2)) r.lte = n2;
        return Object.keys(r).length > 0 ? { callScore: r } : null;
      }
      return null;
    }
    case 'teamsContent':
      return buildTeamsContentPrisma(c);
    case 'actionItemAvailability':
      // Narrow candidate set when requiring action items; exact parsing runs in post-evaluator
      if (c.value === 'has_items') return { callTimeline: { some: {} } };
      return null;
    case 'actionItemStatus':
    case 'actionItemKeyword':
    case 'actionItemCreatedDate':
    case 'openActionItemCount':
    case 'completedActionItemCount':
      // Pre-narrow positive checks to leads that actually have at least one call
      if (
        c.field === 'actionItemStatus' ||
        (c.field === 'actionItemKeyword' && c.operator !== 'not_contains') ||
        c.field === 'actionItemCreatedDate'
      ) {
        return { callTimeline: { some: {} } };
      }
      return null;
    case 'actionItemDueDate': {
      const range = buildDatePrismaRange(c.operator, c.value, c.valueEnd);
      return range ? { callFollowUpDate: range } : null;
    }
    default:
      return null;
  }
}

function compileGroupToPrisma(group: FilterGroup): any | null {
  const compiledItems: any[] = [];
  for (const item of group.items) {
    if (item.type === 'condition') {
      const cWhere = compileConditionToPrisma(item);
      if (cWhere) compiledItems.push(cWhere);
    } else {
      const gWhere = compileGroupToPrisma(item);
      if (gWhere) compiledItems.push(gWhere);
    }
  }
  if (compiledItems.length === 0) return null;
  // Note: For OR groups, if ANY child couldn't be compiled to SQL (e.g. computed action-item count),
  // we must NOT restrict SQL with partial OR branches, so we fall back to in-memory AST evaluation for that OR group.
  if (group.logic === 'OR' && compiledItems.length !== group.items.filter((i) => i.type === 'group' || isConditionConfigured(i)).length) {
    return null;
  }
  return group.logic === 'OR' ? { OR: compiledItems } : { AND: compiledItems };
}

export function treeRequiresCallTimeline(group: FilterGroup): boolean {
  return group.items.some((item) => {
    if (item.type === 'group') return treeRequiresCallTimeline(item);
    return (
      item.field === 'teamsContent' ||
      item.field.startsWith('actionItem') ||
      item.field === 'openActionItemCount' ||
      item.field === 'completedActionItemCount'
    );
  });
}

export function buildPrismaWhereFromFilters(filters: LeadFiltersState, baseWhere: any = {}) {
  const andConditions: any[] = [];
  if (baseWhere && Object.keys(baseWhere).length > 0) {
    andConditions.push(baseWhere);
  }

  // Top-level toggles
  if (filters.hasTeamsTranscript) {
    andConditions.push({ callTimeline: { some: {} } });
  }
  if (filters.hasActionItems) {
    andConditions.push({ callTimeline: { some: {} } });
  }

  // Recursive Filter Tree
  const treeWhere = compileGroupToPrisma(filters.filterTree);
  if (treeWhere) {
    andConditions.push(treeWhere);
  }

  // Legacy / Direct Fields
  if (filters.notesPresence === 'has') {
    andConditions.push({
      AND: [{ processedNotes: { not: null } }, { processedNotes: { not: '' } }],
    });
  } else if (filters.notesPresence === 'none') {
    andConditions.push({
      OR: [{ processedNotes: null }, { processedNotes: '' }],
    });
  }

  if (filters.notesContain.length > 0) {
    const kwConditions = filters.notesContain.map((kw) => ({
      processedNotes: { contains: kw, mode: 'insensitive' },
    }));
    if (filters.notesMatch === 'all') {
      andConditions.push(...kwConditions);
    } else {
      andConditions.push({ OR: kwConditions });
    }
  }

  if (filters.notesExclude.length > 0) {
    for (const ex of filters.notesExclude) {
      andConditions.push({
        OR: [
          { processedNotes: null },
          { NOT: { processedNotes: { contains: ex, mode: 'insensitive' } } },
        ],
      });
    }
  }

  if (filters.datePreset !== 'all') {
    const { from, to } = resolveDateBounds(filters.datePreset, filters.dateFrom, filters.dateTo);
    const range: any = {};
    if (from) range.gte = from;
    if (to) range.lte = to;
    if (Object.keys(range).length > 0) {
      andConditions.push({ messageTimestamp: range });
    }
  }

  if (filters.notContactedDays !== null) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - filters.notContactedDays);
    andConditions.push({
      AND: [
        { messageTimestamp: { lte: cutoff } },
        { contactStatus: { in: ['Pending', 'Uncontacted'] } },
      ],
    });
  }

  if (filters.followUp !== 'all') {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (filters.followUp === 'today') {
      andConditions.push({ callFollowUpDate: { gte: startOfToday, lte: endOfToday } });
    } else if (filters.followUp === 'overdue') {
      andConditions.push({ callFollowUpDate: { lt: startOfToday } });
    } else if (filters.followUp === 'thisWeek') {
      const endOfWeek = new Date(startOfToday);
      endOfWeek.setDate(endOfWeek.getDate() + 7);
      endOfWeek.setHours(23, 59, 59, 999);
      andConditions.push({ callFollowUpDate: { gte: startOfToday, lte: endOfWeek } });
    } else if (filters.followUp === 'none') {
      andConditions.push({ callFollowUpDate: null });
    }
  }

  if (filters.scoreMin > 1 || filters.scoreMax < 10 || !filters.includeUnrated) {
    const scoreRange = { callScore: { gte: filters.scoreMin, lte: filters.scoreMax } };
    if (filters.includeUnrated) {
      andConditions.push({ OR: [scoreRange, { callScore: null }] });
    } else {
      andConditions.push(scoreRange);
    }
  }

  if (filters.assignedTo.length > 0) {
    const includeUnassigned = filters.assignedTo.includes('UNASSIGNED');
    const assignedIds = filters.assignedTo.filter((a) => a !== 'UNASSIGNED');
    const assignOr: any[] = [];
    if (includeUnassigned) {
      assignOr.push({ assignedToId: null }, { assignedToId: '' });
    }
    if (assignedIds.length > 0) {
      assignOr.push({ assignedToId: { in: assignedIds } });
    }
    if (assignOr.length > 0) {
      andConditions.push({ OR: assignOr });
    }
  }

  if (filters.sources.length > 0) {
    andConditions.push({ source: { in: filters.sources } });
  }

  if (filters.missingPhone) {
    andConditions.push({
      OR: [{ phone: '' }, { phone: 'Not Provided' }, { phone: '-' }],
    });
  }
  if (filters.missingEmail) {
    andConditions.push({
      OR: [{ email: null }, { email: '' }],
    });
  }

  return andConditions.length > 0 ? { AND: andConditions } : {};
}

// ─── Action Item & AST In-Memory Evaluator ────────────────────────────────────

interface ComputedLeadActionMeta {
  items: ActionItem[];
  total: number;
  openCount: number;
  completedCount: number;
  callDatesWithItems: Date[];
  isOverdue: boolean;
}

function computeLeadActionMeta(lead: Record<string, any>, now = new Date()): ComputedLeadActionMeta {
  const calls: any[] = Array.isArray(lead.callTimeline) ? [...lead.callTimeline] : [];
  // Sort newest first so latest call action items take precedence while deduping text
  calls.sort((a, b) => new Date(b.callDate || 0).getTime() - new Date(a.callDate || 0).getTime());

  const merged: ActionItem[] = [];
  const seen = new Set<string>();
  const callDatesWithItems: Date[] = [];

  for (const call of calls) {
    const parsed = extractActionItems(call.customerExperience, call.nextAction);
    if (parsed.length > 0 && call.callDate) {
      callDatesWithItems.push(new Date(call.callDate));
    }
    for (const item of parsed) {
      const key = item.text.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }

  const openCount = merged.filter((i) => i.status === 'pending').length;
  const completedCount = merged.filter((i) => i.status === 'completed').length;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const due = lead.callFollowUpDate ? new Date(lead.callFollowUpDate) : null;
  const isOverdue = Boolean(openCount > 0 && due && due < startOfToday);

  return {
    items: merged,
    total: merged.length,
    openCount,
    completedCount,
    callDatesWithItems,
    isOverdue,
  };
}

function matchTextOp(haystack: string, op: FilterOperator, needle: string): boolean {
  const h = (haystack || '').trim();
  const n = needle.trim().toLowerCase();
  if (op === 'is_empty') return h.length === 0;
  if (op === 'is_not_empty') return h.length > 0;
  if (!n) return true;
  if (op === 'contains') return h.toLowerCase().includes(n);
  if (op === 'not_contains') return !h.toLowerCase().includes(n);
  if (op === 'equals') return h.toLowerCase() === n;
  return true;
}

function matchDateOp(dateVal: Date | string | null | undefined, op: FilterOperator, val: string, valEnd?: string): boolean {
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  const dayStart = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const dayEnd = (s: string) => new Date(`${s}T23:59:59.999Z`);

  if (op === 'on' && val) return d >= dayStart(val) && d <= dayEnd(val);
  if (op === 'before' && val) return d < dayStart(val);
  if (op === 'after' && val) return d > dayEnd(val);
  if (op === 'between') {
    if (val && d < dayStart(val)) return false;
    if (valEnd && d > dayEnd(valEnd)) return false;
    return Boolean(val || valEnd);
  }
  return true;
}

function matchNumberOp(num: number | null | undefined, op: FilterOperator, val: string, valEnd?: string): boolean {
  if (num === null || num === undefined || Number.isNaN(num)) return false;
  const n1 = Number(val);
  const n2 = valEnd ? Number(valEnd) : NaN;
  if (op === 'equals' && !Number.isNaN(n1)) return num === n1;
  if (op === 'gt' && !Number.isNaN(n1)) return num > n1;
  if (op === 'lt' && !Number.isNaN(n1)) return num < n1;
  if (op === 'between') {
    if (!Number.isNaN(n1) && num < n1) return false;
    if (!Number.isNaN(n2) && num > n2) return false;
    return !Number.isNaN(n1) || !Number.isNaN(n2);
  }
  return true;
}

function evaluateConditionInMemory(
  lead: Record<string, any>,
  c: FilterCondition,
  actionMeta: ComputedLeadActionMeta
): boolean {
  if (!isConditionConfigured(c)) return true;

  switch (c.field) {
    case 'leadName':
      return matchTextOp(lead.participantName || '', c.operator, c.value);
    case 'leadPhone':
      return matchTextOp(lead.phone || '', c.operator, c.value);
    case 'leadEmail':
      return matchTextOp(lead.email || '', c.operator, c.value);
    case 'leadCode':
      return matchTextOp(lead.leadCode || '', c.operator, c.value);
    case 'internalNotes':
      return matchTextOp(lead.processedNotes || '', c.operator, c.value);
    case 'createdAt':
      return matchDateOp(lead.messageTimestamp || lead.createdAt, c.operator, c.value, c.valueEnd);
    case 'assignmentStatus': {
      const isAssigned = Boolean(lead.assignedToId && String(lead.assignedToId).trim());
      return c.value === 'assigned' ? isAssigned : !isAssigned;
    }
    case 'assignedToId': {
      const actual = lead.assignedToId || '';
      return c.operator === 'is_not' ? actual !== c.value : actual === c.value;
    }
    case 'contactStatus': {
      const actual = (lead.contactStatus || 'Pending').toLowerCase();
      const target = c.value.toLowerCase();
      return c.operator === 'is_not' ? actual !== target : actual === target;
    }
    case 'leadQuality': {
      const actual = (lead.leadQuality || 'Unrated').toLowerCase();
      const target = c.value.toLowerCase();
      return c.operator === 'is_not' ? actual !== target : actual === target;
    }
    case 'source': {
      const actual = (lead.source || '').toLowerCase();
      const target = c.value.toLowerCase();
      return c.operator === 'is_not' ? actual !== target : actual === target;
    }
    case 'callScore':
      return matchNumberOp(lead.callScore, c.operator, c.value, c.valueEnd);
    case 'teamsContent': {
      const calls: any[] = Array.isArray(lead.callTimeline) ? lead.callTimeline : [];
      const scope: TeamsSearchScope = c.scope || 'both';
      const getCallText = (call: any) => {
        if (scope === 'transcript') return `${call.summary || ''} ${call.verbatimQuotes || ''}`;
        if (scope === 'ai_summary') return `${call.customerExperience || ''}`;
        return `${call.summary || ''} ${call.verbatimQuotes || ''} ${call.customerExperience || ''}`;
      };
      if (c.operator === 'is_empty') {
        return calls.length === 0 || calls.every((call) => getCallText(call).trim().length === 0);
      }
      if (c.operator === 'is_not_empty') {
        return calls.some((call) => getCallText(call).trim().length > 0);
      }
      if (c.operator === 'not_contains') {
        return calls.every((call) => matchTextOp(getCallText(call), 'not_contains', c.value));
      }
      return calls.some((call) => matchTextOp(getCallText(call), c.operator, c.value));
    }
    case 'actionItemAvailability':
      return c.value === 'has_items' ? actionMeta.total > 0 : actionMeta.total === 0;
    case 'actionItemStatus': {
      if (c.value === 'has_open') return actionMeta.openCount > 0;
      if (c.value === 'all_completed') return actionMeta.total > 0 && actionMeta.openCount === 0;
      if (c.value === 'has_completed') return actionMeta.completedCount > 0;
      if (c.value === 'has_both_open_and_completed') {
        return actionMeta.openCount > 0 && actionMeta.completedCount > 0;
      }
      return true;
    }
    case 'actionItemKeyword': {
      if (c.operator === 'not_contains') {
        return actionMeta.items.every((item) => matchTextOp(item.text, 'not_contains', c.value));
      }
      return actionMeta.items.some((item) => matchTextOp(item.text, c.operator, c.value));
    }
    case 'actionItemCreatedDate':
      return actionMeta.callDatesWithItems.some((d) =>
        matchDateOp(d, c.operator, c.value, c.valueEnd)
      );
    case 'actionItemDueDate':
      return matchDateOp(lead.callFollowUpDate, c.operator, c.value, c.valueEnd);
    case 'actionItemOverdue':
      return c.value === 'yes' ? actionMeta.isOverdue : !actionMeta.isOverdue;
    case 'openActionItemCount':
      return matchNumberOp(actionMeta.openCount, c.operator, c.value, c.valueEnd);
    case 'completedActionItemCount':
      return matchNumberOp(actionMeta.completedCount, c.operator, c.value, c.valueEnd);
    default:
      return true;
  }
}

export function evaluateFilterTreeInMemory(
  lead: Record<string, any>,
  group: FilterGroup,
  actionMeta: ComputedLeadActionMeta
): boolean {
  const configuredItems = group.items.filter(
    (item) => item.type === 'group' || isConditionConfigured(item)
  );
  if (configuredItems.length === 0) return true;

  if (group.logic === 'OR') {
    return configuredItems.some((item) =>
      item.type === 'condition'
        ? evaluateConditionInMemory(lead, item, actionMeta)
        : evaluateFilterTreeInMemory(lead, item, actionMeta)
    );
  }
  return configuredItems.every((item) =>
    item.type === 'condition'
      ? evaluateConditionInMemory(lead, item, actionMeta)
      : evaluateFilterTreeInMemory(lead, item, actionMeta)
  );
}

export function applyLeadFilters<T extends Record<string, any>>(
  leads: T[],
  filters: LeadFiltersState
): T[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const { from: dateFromBound, to: dateToBound } = resolveDateBounds(
    filters.datePreset,
    filters.dateFrom,
    filters.dateTo,
    now
  );

  let duplicateIds: Set<string> | null = null;
  if (filters.duplicatesOnly) {
    const emailCounts = new Map<string, number>();
    const phoneCounts = new Map<string, number>();
    for (const l of leads) {
      const em = (l.email || '').trim().toLowerCase();
      if (em) emailCounts.set(em, (emailCounts.get(em) || 0) + 1);
      const ph = (l.phone || '').replace(/\D/g, '').slice(-10);
      if (ph && ph.length >= 7) phoneCounts.set(ph, (phoneCounts.get(ph) || 0) + 1);
    }
    duplicateIds = new Set<string>();
    for (const l of leads) {
      const em = (l.email || '').trim().toLowerCase();
      const ph = (l.phone || '').replace(/\D/g, '').slice(-10);
      if ((em && (emailCounts.get(em) || 0) > 1) || (ph && (phoneCounts.get(ph) || 0) > 1)) {
        duplicateIds.add(l.id);
      }
    }
  }

  return leads.filter((lead) => {
    const calls: any[] = Array.isArray(lead.callTimeline) ? lead.callTimeline : [];
    const actionMeta = computeLeadActionMeta(lead, now);

    // Top-level toggles
    if (filters.hasTeamsTranscript && calls.length === 0) return false;
    if (filters.hasActionItems) {
      if (actionMeta.total === 0) return false;
      if (filters.actionItemsScope === 'open_only' && actionMeta.openCount === 0) return false;
      if (filters.actionItemsScope === 'completed_only' && actionMeta.completedCount === 0) return false;
      if (
        filters.actionItemsScope === 'open_and_completed' &&
        (actionMeta.openCount === 0 || actionMeta.completedCount === 0)
      ) {
        return false;
      }
    }

    // Filter Tree AST
    if (!evaluateFilterTreeInMemory(lead, filters.filterTree, actionMeta)) {
      return false;
    }

    const notesRaw = lead.processedNotes || '';
    const notesLower = notesRaw.toLowerCase();

    if (filters.notesPresence === 'has' && !notesRaw.trim()) return false;
    if (filters.notesPresence === 'none' && notesRaw.trim().length > 0) return false;

    if (filters.notesContain.length > 0) {
      const matches =
        filters.notesMatch === 'all'
          ? filters.notesContain.every((kw) => notesLower.includes(kw.toLowerCase()))
          : filters.notesContain.some((kw) => notesLower.includes(kw.toLowerCase()));
      if (!matches) return false;
    }

    if (filters.notesExclude.length > 0) {
      const hasExcluded = filters.notesExclude.some((ex) =>
        notesLower.includes(ex.toLowerCase())
      );
      if (hasExcluded) return false;
    }

    if (filters.datePreset !== 'all') {
      const ts = new Date(lead.messageTimestamp);
      if (dateFromBound && ts < dateFromBound) return false;
      if (dateToBound && ts > dateToBound) return false;
    }

    if (filters.notContactedDays !== null) {
      const cutoff = new Date(now);
      cutoff.setDate(cutoff.getDate() - filters.notContactedDays);
      const ts = new Date(lead.messageTimestamp);
      const isPending = lead.contactStatus === 'Pending' || lead.contactStatus === 'Uncontacted';
      if (!isPending || ts > cutoff) return false;
    }

    if (filters.followUp !== 'all') {
      const fu = lead.callFollowUpDate ? new Date(lead.callFollowUpDate) : null;
      if (filters.followUp === 'none') {
        if (fu !== null) return false;
      } else {
        if (!fu) return false;
        if (filters.followUp === 'today' && (fu < startOfToday || fu > endOfToday)) return false;
        if (filters.followUp === 'overdue' && fu >= startOfToday) return false;
        if (filters.followUp === 'thisWeek') {
          const endOfWeek = new Date(startOfToday);
          endOfWeek.setDate(endOfWeek.getDate() + 7);
          endOfWeek.setHours(23, 59, 59, 999);
          if (fu < startOfToday || fu > endOfWeek) return false;
        }
      }
    }

    if (filters.scoreMin > 1 || filters.scoreMax < 10 || !filters.includeUnrated) {
      const score = typeof lead.callScore === 'number' ? lead.callScore : null;
      if (score === null) {
        if (!filters.includeUnrated) return false;
      } else if (score < filters.scoreMin || score > filters.scoreMax) {
        return false;
      }
    }

    if (filters.assignedTo.length > 0) {
      const assignedId = lead.assignedToId || 'UNASSIGNED';
      if (!filters.assignedTo.includes(assignedId)) return false;
    }

    if (filters.sources.length > 0) {
      const src = (lead.source || '').toLowerCase();
      if (!filters.sources.some((s) => s.toLowerCase() === src)) return false;
    }

    if (filters.missingPhone) {
      const ph = (lead.phone || '').trim();
      if (ph && ph !== 'Not Provided' && ph !== '-') return false;
    }
    if (filters.missingEmail) {
      const em = (lead.email || '').trim();
      if (em) return false;
    }
    if (duplicateIds && !duplicateIds.has(lead.id)) {
      return false;
    }

    if (filters.notPickedUp2Plus) {
      const missedCount = calls.filter((c) => {
        const txt = `${c.outcome || ''} ${c.summary || ''} ${c.notes || ''}`.toLowerCase();
        return txt.includes('not picked') || txt.includes('no answer') || txt.includes('missed') || txt.includes('unanswered');
      }).length;
      const noteMentionsMissed =
        (notesLower.match(/not picked up|no answer|didn't pick|did not pick/g) || []).length;
      if (missedCount < 2 && noteMentionsMissed < 2) return false;
    }

    return true;
  });
}

export function getNoteHighlightRegex(keywords: string[]): RegExp | null {
  const clean = keywords.map((k) => k.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  const escaped = clean.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(${escaped.join('|')})`, 'gi');
}
