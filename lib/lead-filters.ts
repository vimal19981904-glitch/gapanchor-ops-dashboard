export type NotesMatchMode = 'any' | 'all';
export type NotesPresence = 'any' | 'has' | 'none';
export type DatePreset = 'all' | 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'custom';
export type NotContactedDays = null | 3 | 7 | 14 | 30;
export type FollowUpFilter = 'all' | 'today' | 'overdue' | 'thisWeek' | 'none';

export interface LeadFiltersState {
  // A) Notes
  notesContain: string[];
  notesMatch: NotesMatchMode;
  notesExclude: string[];
  notesPresence: NotesPresence;
  // B) Dates
  datePreset: DatePreset;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string;   // YYYY-MM-DD
  notContactedDays: NotContactedDays;
  followUp: FollowUpFilter;
  // C) Lead
  scoreMin: number;
  scoreMax: number;
  includeUnrated: boolean;
  assignedTo: string[]; // 'UNASSIGNED' or userId/name
  sources: string[];
  missingPhone: boolean;
  missingEmail: boolean;
  duplicatesOnly: boolean;
  // D) Activity
  notPickedUp2Plus: boolean;
}

export interface SavedFilterPreset {
  id: string;
  name: string;
  isDefault?: boolean;
  filters: LeadFiltersState;
}

export const DEFAULT_LEAD_FILTERS: LeadFiltersState = {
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

export const DEFAULT_SAVED_FILTER_PRESETS: SavedFilterPreset[] = [
  {
    id: 'preset-hot-leads',
    name: 'Hot leads (score 8+)',
    isDefault: true,
    filters: { ...DEFAULT_LEAD_FILTERS, scoreMin: 8, scoreMax: 10, includeUnrated: false },
  },
  {
    id: 'preset-follow-up-today',
    name: 'Follow up today',
    isDefault: true,
    filters: { ...DEFAULT_LEAD_FILTERS, followUp: 'today' },
  },
  {
    id: 'preset-not-contacted-7d',
    name: 'Not contacted 7 days',
    isDefault: true,
    filters: { ...DEFAULT_LEAD_FILTERS, notContactedDays: 7 },
  },
];

export const NOTES_QUICK_CHIPS = [
  'Follow up',
  'Discount',
  'Evening batch',
  'Weekend',
  'Demo',
  'Not picked up',
] as const;

export function resolveDateBounds(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
  now = new Date()
): { from: Date | null; to: Date | null } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (preset === 'today') {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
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
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    return { from: start, to: endOfDay(now) };
  }
  if (preset === 'custom') {
    const from = customFrom ? startOfDay(new Date(`${customFrom}T00:00:00`)) : null;
    const to = customTo ? endOfDay(new Date(`${customTo}T00:00:00`)) : null;
    return { from, to };
  }
  return { from: null, to: null };
}

export function countActiveAdvancedFilters(f: LeadFiltersState): number {
  let count = 0;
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

  const ncdRaw = params.get('ncd');
  const ncdNum = ncdRaw ? Number(ncdRaw) : null;
  const validNcd: NotContactedDays =
    ncdNum === 3 || ncdNum === 7 || ncdNum === 14 || ncdNum === 30 ? ncdNum : null;

  const smin = Math.max(1, Math.min(10, Number(params.get('smin') || 1)));
  const smax = Math.max(smin, Math.min(10, Number(params.get('smax') || 10)));

  return {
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

export function buildPrismaWhereFromFilters(filters: LeadFiltersState, baseWhere: any = {}) {
  const andConditions: any[] = [];
  if (baseWhere && Object.keys(baseWhere).length > 0) {
    andConditions.push(baseWhere);
  }

  // A) Notes presence
  if (filters.notesPresence === 'has') {
    andConditions.push({
      AND: [{ processedNotes: { not: null } }, { processedNotes: { not: '' } }],
    });
  } else if (filters.notesPresence === 'none') {
    andConditions.push({
      OR: [{ processedNotes: null }, { processedNotes: '' }],
    });
  }

  // A) Notes contain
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

  // A) Notes exclude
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

  // B) Date range
  if (filters.datePreset !== 'all') {
    const { from, to } = resolveDateBounds(filters.datePreset, filters.dateFrom, filters.dateTo);
    const range: any = {};
    if (from) range.gte = from;
    if (to) range.lte = to;
    if (Object.keys(range).length > 0) {
      andConditions.push({ messageTimestamp: range });
    }
  }

  // B) Not contacted in N days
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

  // B) Follow-up date (uses real callFollowUpDate column)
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

  // C) Call score
  if (filters.scoreMin > 1 || filters.scoreMax < 10 || !filters.includeUnrated) {
    const scoreRange = { callScore: { gte: filters.scoreMin, lte: filters.scoreMax } };
    if (filters.includeUnrated) {
      andConditions.push({ OR: [scoreRange, { callScore: null }] });
    } else {
      andConditions.push(scoreRange);
    }
  }

  // C) Assigned to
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

  // C) Lead source
  if (filters.sources.length > 0) {
    andConditions.push({ source: { in: filters.sources } });
  }

  // C) Data quality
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

  // Precompute duplicates map (normalized email or digits-only phone)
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
    const notesRaw = lead.processedNotes || '';
    const notesLower = notesRaw.toLowerCase();

    // A) Notes presence
    if (filters.notesPresence === 'has' && !notesRaw.trim()) return false;
    if (filters.notesPresence === 'none' && notesRaw.trim().length > 0) return false;

    // A) Notes contain
    if (filters.notesContain.length > 0) {
      const matches =
        filters.notesMatch === 'all'
          ? filters.notesContain.every((kw) => notesLower.includes(kw.toLowerCase()))
          : filters.notesContain.some((kw) => notesLower.includes(kw.toLowerCase()));
      if (!matches) return false;
    }

    // A) Notes exclude
    if (filters.notesExclude.length > 0) {
      const hasExcluded = filters.notesExclude.some((ex) =>
        notesLower.includes(ex.toLowerCase())
      );
      if (hasExcluded) return false;
    }

    // B) Date range
    if (filters.datePreset !== 'all') {
      const ts = new Date(lead.messageTimestamp);
      if (dateFromBound && ts < dateFromBound) return false;
      if (dateToBound && ts > dateToBound) return false;
    }

    // B) Not contacted in N days
    if (filters.notContactedDays !== null) {
      const cutoff = new Date(now);
      cutoff.setDate(cutoff.getDate() - filters.notContactedDays);
      const ts = new Date(lead.messageTimestamp);
      const isPending = lead.contactStatus === 'Pending' || lead.contactStatus === 'Uncontacted';
      if (!isPending || ts > cutoff) return false;
    }

    // B) Follow-up date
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

    // C) Call score
    if (filters.scoreMin > 1 || filters.scoreMax < 10 || !filters.includeUnrated) {
      const score = typeof lead.callScore === 'number' ? lead.callScore : null;
      if (score === null) {
        if (!filters.includeUnrated) return false;
      } else if (score < filters.scoreMin || score > filters.scoreMax) {
        return false;
      }
    }

    // C) Assigned to
    if (filters.assignedTo.length > 0) {
      const assignedId = lead.assignedToId || 'UNASSIGNED';
      if (!filters.assignedTo.includes(assignedId)) return false;
    }

    // C) Lead source
    if (filters.sources.length > 0) {
      const src = (lead.source || '').toLowerCase();
      if (!filters.sources.some((s) => s.toLowerCase() === src)) return false;
    }

    // C) Data quality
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

    // D) Activity: Not picked up 2+ times
    if (filters.notPickedUp2Plus) {
      const calls: any[] = Array.isArray(lead.callTimeline) ? lead.callTimeline : [];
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
