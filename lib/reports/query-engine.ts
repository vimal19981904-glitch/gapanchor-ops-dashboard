import { prisma } from '@/lib/prisma';
import { maskEnquiriesForDemo, DEMO_CALENDAR_EVENTS } from '@/lib/demoDataMasker';
import {
  fetchGapAnchorCalendarEvents,
  filterCalendarEventsForUser,
} from '@/lib/gapanchor-calendar';
import { getReportModuleConfig, REPORT_MODULES } from './registry';
import {
  ReportChartPoint,
  ReportCondition,
  ReportDatePreset,
  ReportKpiCard,
  ReportModuleId,
  ReportQueryPayload,
  ReportQueryResult,
} from './types';

export interface SessionUser {
  id: string;
  email?: string;
  name?: string;
  role?: string;
  isDemo?: boolean;
  allowedUIs?: string[];
}

export function canAccessReportModule(user: SessionUser, moduleId: ReportModuleId): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.email?.toLowerCase() === 'admin@gapanchor.com') return true;
  if (user.role === 'DEMO' || user.isDemo || user.email?.toLowerCase() === 'demo@gapanchor.com') {
    return true;
  }
  if (user.role === 'employee') {
    const cfg = getReportModuleConfig(moduleId);
    const allowed = Array.isArray(user.allowedUIs) ? user.allowedUIs : ['enquiries'];
    if (allowed.includes('*')) return true;
    return allowed.includes(cfg.permissionModuleId);
  }
  return true;
}

export function resolveReportDateBounds(
  preset: ReportDatePreset = 'all',
  customFrom?: string,
  customTo?: string,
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
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { from: startOfDay(s), to: endOfDay(now) };
  }
  if (preset === 'last30') {
    const s = new Date(now);
    s.setDate(s.getDate() - 29);
    return { from: startOfDay(s), to: endOfDay(now) };
  }
  if (preset === 'this_month') {
    return {
      from: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
      to: endOfDay(now),
    };
  }
  if (preset === 'previous_month') {
    const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const lastPrev = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { from: firstPrev, to: lastPrev };
  }
  if (preset === 'custom') {
    const from = customFrom ? startOfDay(new Date(`${customFrom}T00:00:00`)) : null;
    const to = customTo ? endOfDay(new Date(`${customTo}T00:00:00`)) : null;
    return { from, to };
  }
  return { from: null, to: null };
}

function matchCondition(row: Record<string, any>, c: ReportCondition): boolean {
  const val = c.value.trim();
  if (!val) return true;
  const raw = row[c.field];
  if (c.operator === 'gt' || c.operator === 'lt') {
    const numRow = Number(raw);
    const numTarget = Number(val);
    if (Number.isNaN(numRow) || Number.isNaN(numTarget)) return false;
    return c.operator === 'gt' ? numRow > numTarget : numRow < numTarget;
  }
  const strRow = raw === null || raw === undefined ? '' : String(raw).toLowerCase();
  const strTarget = val.toLowerCase();
  if (c.operator === 'equals') return strRow === strTarget;
  if (c.operator === 'not_equals') return strRow !== strTarget;
  return strRow.includes(strTarget);
}

function applyPostFiltersAndSort(
  rows: Record<string, any>[],
  payload: ReportQueryPayload,
  defaultSortBy: string
): Record<string, any>[] {
  let result = rows;

  const conditions = (payload.conditions || []).filter((c) => c.value && c.value.trim());
  if (conditions.length > 0) {
    const logic = payload.logic === 'OR' ? 'OR' : 'AND';
    result = result.filter((row) =>
      logic === 'OR'
        ? conditions.some((c) => matchCondition(row, c))
        : conditions.every((c) => matchCondition(row, c))
    );
  }

  const sortBy = payload.sortBy || defaultSortBy;
  const dir = payload.sortDir === 'asc' ? 1 : -1;

  result = [...result].sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];
    if (va === vb) return 0;
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    const da = Date.parse(String(va));
    const db = Date.parse(String(vb));
    if (!Number.isNaN(da) && !Number.isNaN(db) && (sortBy.toLowerCase().includes('date') || sortBy.toLowerCase().includes('at') || sortBy === 'start' || sortBy === 'end' || sortBy === 'messageTimestamp')) {
      return (da - db) * dir;
    }
    return String(va).localeCompare(String(vb)) * dir;
  });

  return result;
}

function groupCountSeries(rows: Record<string, any>[], key: string, limit = 8): ReportChartPoint[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const label = String(r[key] || 'Unassigned').trim() || 'Unassigned';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, primary]) => ({ name, primary }));
}

export async function executeReportQuery(
  payload: ReportQueryPayload,
  user: SessionUser,
  options: { exportAll?: boolean } = {}
): Promise<ReportQueryResult> {
  if (!canAccessReportModule(user, payload.moduleId)) {
    throw new Error('You do not have permission to access this report module.');
  }

  const cfg = getReportModuleConfig(payload.moduleId);
  const { from, to } = resolveReportDateBounds(payload.datePreset, payload.dateFrom, payload.dateTo);
  const search = (payload.search || '').trim();
  const status = (payload.status || '').trim();
  const assignedTo = (payload.assignedTo || '').trim();
  const modFilters = payload.moduleFilters || {};
  const isDemo = Boolean(user.isDemo || user.email?.toLowerCase() === 'demo@gapanchor.com');
  const isEmployee = user.role === 'employee';

  const dateRange = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : null;

  let rows: Record<string, any>[] = [];
  let kpis: ReportKpiCard[] = [];
  let chartTitle = `${cfg.title} Breakdown`;
  let chartPrimaryLabel = 'Records';
  let chartSecondaryLabel: string | undefined;
  let chartSeries: ReportChartPoint[] = [];

  switch (payload.moduleId) {
    case 'inquiry_intelligence':
    case 'job_support': {
      const andClauses: any[] = [];
      if (payload.moduleId === 'job_support') {
        andClauses.push({
          OR: [
            { serviceType: { equals: 'Job Support', mode: 'insensitive' } },
            { trainingType: { equals: 'Job Support', mode: 'insensitive' } },
          ],
        });
      }
      if (isEmployee) {
        andClauses.push({ assignedToId: user.id });
      } else if (assignedTo && assignedTo !== 'ALL') {
        if (assignedTo === 'UNASSIGNED') {
          andClauses.push({ OR: [{ assignedToId: null }, { assignedToId: '' }] });
        } else {
          andClauses.push({ assignedToId: assignedTo });
        }
      }
      if (dateRange) andClauses.push({ messageTimestamp: dateRange });
      if (status && status !== 'ALL') andClauses.push({ contactStatus: status });
      if (modFilters.leadQuality && modFilters.leadQuality !== 'ALL') {
        andClauses.push({ leadQuality: modFilters.leadQuality });
      }
      if (modFilters.source && modFilters.source !== 'ALL') {
        andClauses.push({ source: { equals: modFilters.source, mode: 'insensitive' } });
      }
      if (search) {
        andClauses.push({
          OR: [
            { participantName: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { leadCode: { contains: search, mode: 'insensitive' } },
            { topic: { contains: search, mode: 'insensitive' } },
            { processedNotes: { contains: search, mode: 'insensitive' } },
          ],
        });
      }

      const raw = await prisma.enquiry.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { messageTimestamp: 'desc' },
        take: isDemo ? 100 : undefined,
      });

      const normalized = isDemo ? maskEnquiriesForDemo(raw) : raw;
      rows = normalized.map((e: any) => ({
        id: e.id,
        leadCode: e.leadCode || '',
        participantName: e.participantName,
        phone: e.phone,
        email: e.email || '',
        country: e.country || '',
        topic: e.trainingType || e.topic || '',
        leadQuality: e.leadQuality || 'Unrated',
        contactStatus: e.contactStatus || 'Pending',
        assignedToName: e.assignedToName || 'Unassigned',
        callScore: e.callScore ?? null,
        source: e.source || '',
        processedNotes: e.processedNotes || '',
        messageTimestamp: e.messageTimestamp,
      }));
      break;
    }

    case 'opspeak_analytics': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ date: dateRange });
      if (status && status !== 'ALL') andClauses.push({ status });
      if (modFilters.quarter && modFilters.quarter !== 'ALL') {
        andClauses.push({ quarter: modFilters.quarter });
      }
      if (modFilters.platform) {
        andClauses.push({ platform: { contains: modFilters.platform, mode: 'insensitive' } });
      }
      if (search) {
        andClauses.push({
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { platform: { contains: search, mode: 'insensitive' } },
            { trainer: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const sessions = await prisma.session.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { date: 'desc' },
      });
      rows = sessions.map((s) => ({
        id: s.id,
        title: s.title,
        platform: s.platform,
        trainer: s.trainer,
        quarter: s.quarter,
        status: s.status,
        participantsCount: s.participantsCount,
        currentlyParticipating: s.currentlyParticipating,
        trainerTotalCost: s.trainerTotalCost,
        trainerAmountPaid: s.trainerAmountPaid,
        trainerAmountDue: s.trainerAmountDue,
        date: s.date,
      }));
      break;
    }

    case 'finance_intelligence': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ date: dateRange });
      if (modFilters.type && modFilters.type !== 'ALL') andClauses.push({ type: modFilters.type });
      if (modFilters.quarter && modFilters.quarter !== 'ALL') {
        andClauses.push({ quarter: modFilters.quarter });
      }
      if (search) {
        andClauses.push({
          OR: [
            { sourceOrCategory: { contains: search, mode: 'insensitive' } },
            { platform: { contains: search, mode: 'insensitive' } },
            { paymentMethod: { contains: search, mode: 'insensitive' } },
            { notes: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const txns = await prisma.transaction.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { date: 'desc' },
      });
      rows = txns.map((t) => ({
        id: t.id,
        date: t.date,
        type: t.type,
        sourceOrCategory: t.sourceOrCategory,
        platform: t.platform || '',
        amount: t.amount,
        paymentMethod: t.paymentMethod,
        quarter: t.quarter,
        year: t.year,
        origin: t.origin,
        notes: t.notes || '',
      }));
      break;
    }

    case 'whatsapp_sessions': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ lastMessageAt: dateRange });
      if (status && status !== 'ALL') {
        andClauses.push({ account: { status } });
      }
      if (search) {
        andClauses.push({
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { lastMessage: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const chats = await prisma.whatsAppChat.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        include: { account: { select: { label: true, phoneNumber: true, status: true } } },
        orderBy: { lastMessageAt: 'desc' },
      });
      rows = chats.map((c) => ({
        id: c.id,
        accountLabel: c.account?.label || c.account?.phoneNumber || 'WhatsApp',
        accountStatus: c.account?.status || 'DISCONNECTED',
        name: c.name || c.phone,
        phone: c.phone,
        isGroup: c.isGroup ? 'Yes' : 'No',
        unreadCount: c.unreadCount,
        lastMessage: c.lastMessage || '',
        lastMessageAt: c.lastMessageAt,
      }));
      break;
    }

    case 'whatsapp_broadcast': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ createdAt: dateRange });
      if (status && status !== 'ALL') andClauses.push({ status });
      if (search) {
        andClauses.push({
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { message: { contains: search, mode: 'insensitive' } },
            { createdByName: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const broadcasts = await prisma.broadcast.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { createdAt: 'desc' },
      });
      rows = broadcasts.map((b) => ({
        id: b.id,
        name: b.name,
        status: b.status,
        totalCount: b.totalCount,
        sentCount: b.sentCount,
        failedCount: b.failedCount,
        delayMs: b.delayMs,
        createdByName: b.createdByName || '',
        scheduledAt: b.scheduledAt,
        createdAt: b.createdAt,
      }));
      break;
    }

    case 'task_recurrence': {
      const andClauses: any[] = [];
      if (isEmployee) {
        andClauses.push({ assignedToId: user.id });
      } else if (assignedTo && assignedTo !== 'ALL') {
        if (assignedTo === 'UNASSIGNED') {
          andClauses.push({ OR: [{ assignedToId: null }, { assignedToId: '' }] });
        } else {
          andClauses.push({ assignedToId: assignedTo });
        }
      }
      if (dateRange) andClauses.push({ createdAt: dateRange });
      if (status && status !== 'ALL') andClauses.push({ status });
      if (modFilters.priority && modFilters.priority !== 'ALL') {
        andClauses.push({ priority: modFilters.priority });
      }
      if (search) {
        andClauses.push({
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { assignedToName: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const tasks = await prisma.task.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        include: { recurrence: { select: { title: true, frequency: true } } },
        orderBy: { createdAt: 'desc' },
      });
      rows = tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        assignedToName: t.assignedToName || 'Unassigned',
        recurrenceTitle: t.recurrence ? `${t.recurrence.title} (${t.recurrence.frequency})` : 'One-time',
        dueAt: t.dueAt,
        completedAt: t.completedAt,
        createdAt: t.createdAt,
      }));
      break;
    }

    case 'operations': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ date: dateRange });
      if (status && status !== 'ALL') andClauses.push({ type: status });
      if (modFilters.quarter && modFilters.quarter !== 'ALL') {
        andClauses.push({ quarter: modFilters.quarter });
      }
      if (search) {
        andClauses.push({
          OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { shippedBy: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const logs = await prisma.devLog.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { date: 'desc' },
      });
      rows = logs.map((d) => ({
        id: d.id,
        title: d.title,
        type: d.type,
        quarter: d.quarter,
        shippedBy: d.shippedBy,
        description: d.description,
        commitSha: d.commitSha || '',
        date: d.date,
      }));
      break;
    }

    case 'training_operations': {
      const andClauses: any[] = [];
      if (dateRange) andClauses.push({ createdAt: dateRange });
      if (status && status !== 'ALL') andClauses.push({ status });
      if (modFilters.role && modFilters.role !== 'ALL') {
        andClauses.push({ role: modFilters.role });
      }
      if (search) {
        andClauses.push({
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { primaryCourse: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { notes: { contains: search, mode: 'insensitive' } },
          ],
        });
      }
      const trainers = await prisma.trainerRegistration.findMany({
        where: andClauses.length > 0 ? { AND: andClauses } : {},
        orderBy: { createdAt: 'desc' },
      });
      rows = trainers.map((tr) => ({
        id: tr.id,
        name: tr.name,
        role: tr.role,
        primaryCourse: tr.primaryCourse,
        status: tr.status,
        totalBatches: tr.totalBatches,
        jobSupportLeads: tr.jobSupportLeads,
        experienceYears: tr.experienceYears,
        email: tr.email || '',
        phone: tr.phone || '',
        createdAt: tr.createdAt,
      }));
      break;
    }

    case 'calendar': {
      let events: any[] = [];
      if (isDemo) {
        events = DEMO_CALENDAR_EVENTS;
      } else {
        const res = await fetchGapAnchorCalendarEvents({
          timeMin: from ? from.toISOString() : undefined,
          timeMax: to ? to.toISOString() : undefined,
        });
        events = filterCalendarEventsForUser(res.events || [], user as any);
      }
      rows = events.map((ev: any, idx: number) => ({
        id: ev.id || `cal-${idx}`,
        summary: ev.summary || ev.title || 'Untitled Event',
        start: ev.start?.dateTime || ev.start?.date || ev.start || '',
        end: ev.end?.dateTime || ev.end?.date || ev.end || '',
        location: ev.location || '',
        organizer: ev.organizer?.email || ev.organizer?.displayName || 'contact@gapanchor.com',
        status: ev.isCancelled ? 'cancelled' : ev.status || 'confirmed',
      }));
      if (search) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (r) =>
            r.summary.toLowerCase().includes(q) ||
            r.location.toLowerCase().includes(q) ||
            r.organizer.toLowerCase().includes(q)
        );
      }
      break;
    }
  }

  const filteredSorted = applyPostFiltersAndSort(rows, payload, cfg.defaultSortBy);

  // Build real KPIs & Recharts data from filteredSorted
  if (payload.moduleId === 'finance_intelligence') {
    const income = filteredSorted
      .filter((r) => String(r.type).toLowerCase() === 'income')
      .reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const expense = filteredSorted
      .filter((r) => String(r.type).toLowerCase() === 'expense')
      .reduce((acc, r) => acc + Number(r.amount || 0), 0);
    kpis = [
      { label: 'Matching Records', value: filteredSorted.length },
      { label: 'Total Income', value: `₹${income.toLocaleString('en-IN')}` },
      { label: 'Total Expense', value: `₹${expense.toLocaleString('en-IN')}` },
      { label: 'Net Balance', value: `₹${(income - expense).toLocaleString('en-IN')}` },
    ];
    const byPlatform = new Map<string, { income: number; expense: number }>();
    for (const r of filteredSorted) {
      const p = r.platform || r.quarter || 'General';
      const cur = byPlatform.get(p) || { income: 0, expense: 0 };
      if (String(r.type).toLowerCase() === 'income') cur.income += Number(r.amount || 0);
      else cur.expense += Number(r.amount || 0);
      byPlatform.set(p, cur);
    }
    chartTitle = 'Income vs Expense by Platform';
    chartPrimaryLabel = 'Income';
    chartSecondaryLabel = 'Expense';
    chartSeries = Array.from(byPlatform.entries())
      .slice(0, 8)
      .map(([name, v]) => ({ name, primary: v.income, secondary: v.expense }));
  } else if (payload.moduleId === 'whatsapp_broadcast') {
    const sent = filteredSorted.reduce((s, r) => s + Number(r.sentCount || 0), 0);
    const failed = filteredSorted.reduce((s, r) => s + Number(r.failedCount || 0), 0);
    kpis = [
      { label: 'Campaigns', value: filteredSorted.length },
      { label: 'Messages Sent', value: sent },
      { label: 'Failed', value: failed },
    ];
    chartTitle = 'Sent vs Failed by Campaign';
    chartPrimaryLabel = 'Sent';
    chartSecondaryLabel = 'Failed';
    chartSeries = filteredSorted.slice(0, 8).map((r) => ({
      name: String(r.name).slice(0, 18),
      primary: Number(r.sentCount || 0),
      secondary: Number(r.failedCount || 0),
    }));
  } else {
    kpis = [{ label: 'Matching Records', value: filteredSorted.length }];
    const groupKey =
      payload.moduleId === 'inquiry_intelligence' || payload.moduleId === 'job_support'
        ? 'contactStatus'
        : payload.moduleId === 'task_recurrence'
        ? 'status'
        : payload.moduleId === 'opspeak_analytics'
        ? 'platform'
        : payload.moduleId === 'training_operations'
        ? 'primaryCourse'
        : payload.moduleId === 'whatsapp_sessions'
        ? 'accountStatus'
        : payload.moduleId === 'operations'
        ? 'type'
        : 'status';
    chartSeries = groupCountSeries(filteredSorted, groupKey);
  }

  const pageSize = Math.max(1, Math.min(100, payload.pageSize || 20));
  const totalCount = filteredSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.max(1, Math.min(totalPages, payload.page || 1));
  const pagedRows = options.exportAll
    ? filteredSorted
    : filteredSorted.slice((page - 1) * pageSize, page * pageSize);

  return {
    moduleId: payload.moduleId,
    rows: pagedRows,
    totalCount,
    page,
    pageSize,
    kpis,
    chartTitle,
    chartPrimaryLabel,
    chartSecondaryLabel,
    chartSeries,
  };
}

export async function getReportModuleCounts(
  user: SessionUser
): Promise<Record<ReportModuleId, { count: number; accessible: boolean }>> {
  const result = {} as Record<ReportModuleId, { count: number; accessible: boolean }>;
  const isEmployee = user.role === 'employee';

  for (const mod of REPORT_MODULES) {
    const accessible = canAccessReportModule(user, mod.id);
    if (!accessible) {
      result[mod.id] = { count: 0, accessible: false };
      continue;
    }
    let count = 0;
    try {
      switch (mod.id) {
        case 'inquiry_intelligence':
          count = await prisma.enquiry.count({
            where: isEmployee ? { assignedToId: user.id } : undefined,
          });
          break;
        case 'job_support':
          count = await prisma.enquiry.count({
            where: {
              ...(isEmployee ? { assignedToId: user.id } : {}),
              OR: [
                { serviceType: { equals: 'Job Support', mode: 'insensitive' } },
                { trainingType: { equals: 'Job Support', mode: 'insensitive' } },
              ],
            },
          });
          break;
        case 'opspeak_analytics':
          count = await prisma.session.count();
          break;
        case 'finance_intelligence':
          count = await prisma.transaction.count();
          break;
        case 'whatsapp_sessions':
          count = await prisma.whatsAppChat.count();
          break;
        case 'whatsapp_broadcast':
          count = await prisma.broadcast.count();
          break;
        case 'task_recurrence':
          count = await prisma.task.count({
            where: isEmployee ? { assignedToId: user.id } : undefined,
          });
          break;
        case 'operations':
          count = await prisma.devLog.count();
          break;
        case 'training_operations':
          count = await prisma.trainerRegistration.count();
          break;
        case 'calendar':
          count = 0; // Loaded dynamically when opened
          break;
      }
    } catch {
      count = 0;
    }
    result[mod.id] = { count, accessible: true };
  }
  return result;
}
