import type { SessionUser } from '@/lib/auth/types';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import { prisma } from '@/lib/prisma';
import {
  DEMO_ENQUIRIES,
  DEMO_FINANCE_ANALYTICS,
  DEMO_SESSIONS,
} from '@/lib/mockData';
import type { AgentMode } from './types';

function isAdminUser(user: SessionUser): boolean {
  const role = (user.role || '').toLowerCase();
  return (
    role === 'admin' ||
    role === 'administrator' ||
    isMasterAdminProtected(user.email || '')
  );
}

function isDemoUser(user: SessionUser): boolean {
  return Boolean(user.isDemo || user.role === 'DEMO');
}

function employeeLeadScope(user: SessionUser) {
  if (isAdminUser(user)) return {};
  return {
    OR: [{ assignedToId: user.id }, { assignedToName: user.name }],
  };
}

function employeeTaskScope(user: SessionUser) {
  if (isAdminUser(user)) return {};
  return {
    OR: [{ assignedToId: user.id }, { assignedToName: user.name }],
  };
}

function mapStage(lead: {
  contactStatus?: string | null;
  status?: string | null;
  callScore?: number | null;
  email?: string | null;
  lastMessage?: string | null;
}): string {
  const cStatus = (lead.contactStatus || '').trim().toLowerCase();
  const sStatus = (lead.status || '').trim().toLowerCase();
  if (cStatus === 'lost' || sStatus === 'lost' || cStatus === 'not interested') return 'lost';
  if (
    cStatus === 'converted' ||
    sStatus === 'committed' ||
    (sStatus === 'resolved' && cStatus === 'converted')
  ) {
    return 'committed';
  }
  if (sStatus === 'negotiating') return 'negotiating';
  if (sStatus === 'evaluating') return 'evaluating';
  if (cStatus === 'talked') {
    return lead.callScore && lead.callScore >= 7 ? 'negotiating' : 'evaluating';
  }
  if (cStatus === 'in touch') return 'aware';
  if (cStatus === 'future') return 'evaluating';
  if (cStatus === 'pending' || !cStatus) {
    if (sStatus === 'no_plan') return 'no_plan';
    return lead.email || lead.lastMessage ? 'uncontacted' : 'no_plan';
  }
  return 'no_plan';
}

export interface ReadOnlyToolResult {
  name: string;
  label: string;
  count: number;
  data: unknown;
}

const briefingCache = new Map<string, { expiresAt: number; result: ReadOnlyToolResult }>();

export async function runReadOnlyTool(
  toolName: string,
  user: SessionUser,
  query?: string,
): Promise<ReadOnlyToolResult> {
  const demo = isDemoUser(user);
  const admin = isAdminUser(user);
  const q = (query || '').trim();

  if (demo) {
    return runDemoReadOnlyTool(toolName, q);
  }

  switch (toolName) {
    case 'get_daily_briefing': {
      const cacheKey = admin ? 'admin' : `emp:${user.id}`;
      const cached = briefingCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
      }

      const leadWhere = employeeLeadScope(user);
      const taskWhere = employeeTaskScope(user);

      // Run sequential lightweight queries so Vercel's connection_limit=1 pool never contends
      const leadStatsRows = await prisma.enquiry.findMany({
        where: leadWhere,
        select: {
          contactStatus: true,
          leadQuality: true,
          callScore: true,
          hasRedFlag: true,
          redFlagDismissed: true,
        },
      });
      const totalLeads = leadStatsRows.length;
      const pendingLeads = leadStatsRows.filter((r) => r.contactStatus === 'Pending').length;
      const hotLeads = leadStatsRows.filter(
        (r) => r.leadQuality === 'High' || (r.callScore ?? 0) >= 7,
      ).length;
      const redFlagLeads = leadStatsRows.filter((r) => r.hasRedFlag && !r.redFlagDismissed).length;

      const taskGroups = await prisma.task.groupBy({
        by: ['status'],
        where: taskWhere,
        _count: { _all: true },
      });

      const unreadChats = admin
        ? await prisma.whatsAppChat.aggregate({ _sum: { unreadCount: true } })
        : { _sum: { unreadCount: 0 } };

      const activeBroadcasts = admin
        ? await prisma.broadcast.count({
            where: { status: { in: ['RUNNING', 'QUEUED', 'SCHEDULED'] } },
          })
        : 0;

      const pendingInvoicesCount = admin
        ? await prisma.sessionParticipant.count({
            where: { paymentStatus: { in: ['PENDING', 'PARTIAL'] } },
          })
        : 0;

      const tasksByStatus: Record<string, number> = {};
      for (const row of taskGroups) {
        tasksByStatus[row.status] = row._count._all;
      }

      const briefingResult: ReadOnlyToolResult = {
        name: 'get_daily_briefing',
        label: 'Daily CRM Briefing',
        count: totalLeads,
        data: {
          scope: admin ? 'Full Organization (Master Admin)' : `Assigned to ${user.name}`,
          totalLeads,
          pendingLeads,
          hotLeads,
          redFlagLeads,
          tasksByStatus,
          unreadWhatsAppMessages: unreadChats._sum.unreadCount ?? 0,
          activeOrScheduledBroadcasts: activeBroadcasts,
          pendingFeeBalancesCount: pendingInvoicesCount,
        },
      };
      briefingCache.set(cacheKey, { expiresAt: Date.now() + 20_000, result: briefingResult });
      return briefingResult;
    }

    case 'list_leads': {
      const leads = await prisma.enquiry.findMany({
        where: employeeLeadScope(user),
        orderBy: { messageTimestamp: 'desc' },
        take: 45,
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          email: true,
          topic: true,
          serviceType: true,
          contactStatus: true,
          status: true,
          leadQuality: true,
          callScore: true,
          hasRedFlag: true,
          redFlagReason: true,
          assignedToName: true,
          lastMessage: true,
          messageTimestamp: true,
          callFollowUpDate: true,
        },
      });

      // Detect potential duplicates by last 10 phone digits
      const seenPhones = new Map<string, string[]>();
      for (const l of leads) {
        const key = (l.phone || '').replace(/\D/g, '').slice(-10);
        if (key.length >= 8) {
          const list = seenPhones.get(key) || [];
          list.push(`${l.participantName} (${l.leadCode || l.id})`);
          seenPhones.set(key, list);
        }
      }
      const duplicatePhones = Array.from(seenPhones.entries())
        .filter(([, names]) => names.length > 1)
        .map(([phone, entries]) => ({ phone, entries }));

      return {
        name: 'list_leads',
        label: 'CRM Leads & Duplicates',
        count: leads.length,
        data: { leads, duplicatePhones },
      };
    }

    case 'search_contacts': {
      const stopwords = new Set([
        'create', 'make', 'add', 'new', 'assign', 'schedule', 'remind', 'task', 'tasks',
        'priority', 'high', 'low', 'medium', 'urgent', 'employee', 'master', 'admin',
        'follow', 'followup', 'with', 'for', 'the', 'and', 'today', 'tomorrow', 'please',
      ]);
      const rawWords = q
        .replace(/[^\w\s+]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !stopwords.has(w.toLowerCase()));
      const words = (rawWords.length > 0 ? rawWords : q.split(/\s+/).filter((w) => w.length >= 3)).slice(0, 6);

      const searchWhere =
        words.length > 0
          ? {
              AND: [
                employeeLeadScope(user),
                {
                  OR: words.flatMap((w) => [
                    { participantName: { contains: w, mode: 'insensitive' as const } },
                    { phone: { contains: w } },
                    { topic: { contains: w, mode: 'insensitive' as const } },
                    { processedNotes: { contains: w, mode: 'insensitive' as const } },
                    { lastMessage: { contains: w, mode: 'insensitive' as const } },
                  ]),
                },
              ],
            }
          : employeeLeadScope(user);

      const matches = await prisma.enquiry.findMany({
        where: searchWhere,
        orderBy: { messageTimestamp: 'desc' },
        take: 20,
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          email: true,
          topic: true,
          contactStatus: true,
          status: true,
          assignedToName: true,
          processedNotes: true,
          lastMessage: true,
        },
      });

      return {
        name: 'search_contacts',
        label: 'Contact Search',
        count: matches.length,
        data: matches,
      };
    }

    case 'get_contact_timeline': {
      const calls = await prisma.leadCall.findMany({
        where: admin
          ? {}
          : {
              enquiry: employeeLeadScope(user),
            },
        orderBy: { callDate: 'desc' },
        take: 15,
        select: {
          id: true,
          callDate: true,
          score: true,
          summary: true,
          objections: true,
          nextAction: true,
          whatsappDraft: true,
          enquiry: {
            select: {
              participantName: true,
              phone: true,
              topic: true,
              contactStatus: true,
            },
          },
        },
      });
      return {
        name: 'get_contact_timeline',
        label: 'Call & Contact Timelines',
        count: calls.length,
        data: calls,
      };
    }

    case 'list_deals': {
      const pipelineLeads = await prisma.enquiry.findMany({
        where: {
          ...employeeLeadScope(user),
          OR: [
            { status: { in: ['evaluating', 'negotiating', 'committed', 'Active', 'Open', 'no_plan'] } },
            { contactStatus: { in: ['In Touch', 'Talked', 'Pending'] } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 60,
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          topic: true,
          contactStatus: true,
          status: true,
          callScore: true,
          assignedToName: true,
          updatedAt: true,
          callFollowUpDate: true,
          lastMessage: true,
        },
      });

      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      const byStage: Record<string, typeof pipelineLeads> = {
        no_plan: [],
        uncontacted: [],
        aware: [],
        evaluating: [],
        negotiating: [],
        committed: [],
        lost: [],
      };
      const stalledDeals: Array<{
        participantName: string;
        phone: string;
        topic: string;
        stage: string;
        assignedToName: string | null;
        daysUntouched: number;
      }> = [];

      for (const lead of pipelineLeads) {
        const stage = mapStage(lead);
        byStage[stage]?.push(lead);
        if (
          ['uncontacted', 'aware', 'evaluating', 'negotiating'].includes(stage) &&
          lead.updatedAt < threeDaysAgo
        ) {
          stalledDeals.push({
            participantName: lead.participantName,
            phone: lead.phone,
            topic: lead.topic,
            stage,
            assignedToName: lead.assignedToName,
            daysUntouched: Math.floor(
              (Date.now() - new Date(lead.updatedAt).getTime()) / (24 * 60 * 60 * 1000),
            ),
          });
        }
      }

      return {
        name: 'list_deals',
        label: 'Pipeline & Stalled Deals',
        count: pipelineLeads.length,
        data: {
          stageCounts: Object.fromEntries(
            Object.entries(byStage).map(([k, v]) => [k, v.length]),
          ),
          stalledDeals: stalledDeals.slice(0, 15),
          negotiatingDeals: byStage.negotiating.slice(0, 12),
          evaluatingDeals: byStage.evaluating.slice(0, 12),
        },
      };
    }

    case 'get_deal_forecast': {
      const [groupedStatus, pendingFees] = await Promise.all([
        prisma.enquiry.groupBy({
          by: ['contactStatus', 'status'],
          where: employeeLeadScope(user),
          _count: { _all: true },
        }),
        admin
          ? prisma.sessionParticipant.aggregate({
              where: { paymentStatus: { in: ['PENDING', 'PARTIAL'] } },
              _sum: { amountDue: true, amountPaid: true },
              _count: { _all: true },
            })
          : Promise.resolve({
              _sum: { amountDue: 0, amountPaid: 0 },
              _count: { _all: 0 },
            }),
      ]);

      const outstandingBalance = Math.max(
        0,
        (pendingFees._sum.amountDue ?? 0) - (pendingFees._sum.amountPaid ?? 0),
      );

      return {
        name: 'get_deal_forecast',
        label: 'Deal Forecast',
        count: groupedStatus.length,
        data: {
          stageBreakdown: groupedStatus,
          pendingEnrollmentCount: pendingFees._count._all,
          outstandingReceivableINR: outstandingBalance,
        },
      };
    }

    case 'list_tasks': {
      const tasks = await prisma.task.findMany({
        where: employeeTaskScope(user),
        orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
        take: 40,
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueAt: true,
          expiresAt: true,
          assignedToName: true,
          relatedPhone: true,
          activities: {
            orderBy: { createdAt: 'desc' },
            take: 3,
            select: { action: true, actorName: true, details: true, createdAt: true },
          },
        },
      });
      return {
        name: 'list_tasks',
        label: 'Tasks & Escalations',
        count: tasks.length,
        data: tasks,
      };
    }

    case 'list_recurring_tasks': {
      const recurrences = await prisma.taskRecurrence.findMany({
        where: employeeTaskScope(user),
        orderBy: [{ isActive: 'desc' }, { nextRunAt: 'asc' }],
        take: 25,
        select: {
          id: true,
          title: true,
          frequency: true,
          priority: true,
          assignedToName: true,
          nextRunAt: true,
          isActive: true,
          _count: { select: { tasks: true } },
        },
      });
      return {
        name: 'list_recurring_tasks',
        label: 'Recurring Task Rules',
        count: recurrences.length,
        data: recurrences,
      };
    }

    case 'list_whatsapp_conversations': {
      if (!admin) {
        return {
          name: 'list_whatsapp_conversations',
          label: 'WhatsApp Chats',
          count: 0,
          data: { note: 'Admin-level WhatsApp inbox view restricted for employee role.' },
        };
      }
      const chats = await prisma.whatsAppChat.findMany({
        orderBy: { lastMessageAt: 'desc' },
        take: 25,
        select: {
          id: true,
          phone: true,
          name: true,
          lastMessage: true,
          lastMessageAt: true,
          unreadCount: true,
          account: { select: { label: true, phoneNumber: true, status: true } },
        },
      });
      return {
        name: 'list_whatsapp_conversations',
        label: 'WhatsApp Conversations',
        count: chats.length,
        data: chats,
      };
    }

    case 'list_broadcasts': {
      if (!admin) {
        return {
          name: 'list_broadcasts',
          label: 'WhatsApp Broadcasts',
          count: 0,
          data: [],
        };
      }
      const broadcasts = await prisma.broadcast.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: {
          id: true,
          name: true,
          status: true,
          totalCount: true,
          sentCount: true,
          failedCount: true,
          delayMs: true,
          scheduledAt: true,
          message: true,
        },
      });
      return {
        name: 'list_broadcasts',
        label: 'WhatsApp Broadcasts',
        count: broadcasts.length,
        data: broadcasts,
      };
    }

    case 'list_quotes': {
      const pendingQuotes = admin
        ? await prisma.sessionParticipant.findMany({
            where: { paymentStatus: { in: ['PENDING', 'PARTIAL'] } },
            orderBy: { updatedAt: 'desc' },
            take: 25,
            select: {
              id: true,
              participantName: true,
              amountDue: true,
              amountPaid: true,
              paymentStatus: true,
              notes: true,
              session: { select: { title: true, platform: true, date: true } },
            },
          })
        : [];
      const negotiatingLeads = await prisma.enquiry.findMany({
        where: {
          ...employeeLeadScope(user),
          OR: [{ status: 'negotiating' }, { status: 'evaluating' }],
        },
        orderBy: { updatedAt: 'desc' },
        take: 15,
        select: {
          participantName: true,
          phone: true,
          topic: true,
          status: true,
          assignedToName: true,
        },
      });
      return {
        name: 'list_quotes',
        label: 'Pending Quotes & Fee Follow-ups',
        count: pendingQuotes.length + negotiatingLeads.length,
        data: { pendingQuotes, negotiatingLeads },
      };
    }

    case 'list_invoices': {
      if (!admin) {
        return { name: 'list_invoices', label: 'Session Invoices', count: 0, data: [] };
      }
      const invoices = await prisma.sessionParticipant.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 30,
        select: {
          id: true,
          participantName: true,
          amountDue: true,
          amountPaid: true,
          paymentStatus: true,
          session: { select: { title: true, platform: true, date: true, status: true } },
        },
      });
      return {
        name: 'list_invoices',
        label: 'Session Fee Invoices',
        count: invoices.length,
        data: invoices,
      };
    }

    case 'list_payments': {
      if (!admin) {
        return { name: 'list_payments', label: 'Finance Payments', count: 0, data: [] };
      }
      const transactions = await prisma.transaction.findMany({
        orderBy: { date: 'desc' },
        take: 30,
        select: {
          id: true,
          date: true,
          type: true,
          sourceOrCategory: true,
          platform: true,
          amount: true,
          paymentMethod: true,
          quarter: true,
          year: true,
        },
      });
      return {
        name: 'list_payments',
        label: 'Recent Finance Payments',
        count: transactions.length,
        data: transactions,
      };
    }

    case 'list_employees': {
      const employees = await prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          assignedCourse: true,
        },
        orderBy: [{ role: 'desc' }, { name: 'asc' }],
      });
      return {
        name: 'list_employees',
        label: 'CRM Task Owners',
        count: employees.length,
        data: employees,
      };
    }

    default:
      return {
        name: toolName,
        label: toolName,
        count: 0,
        data: null,
      };
  }
}

function runDemoReadOnlyTool(toolName: string, _query: string): ReadOnlyToolResult {
  switch (toolName) {
    case 'get_daily_briefing':
      return {
        name: 'get_daily_briefing',
        label: 'Daily CRM Briefing (Demo)',
        count: DEMO_ENQUIRIES.length,
        data: {
          scope: 'Demo Showcase Mode',
          totalLeads: DEMO_ENQUIRIES.length,
          pendingLeads: DEMO_ENQUIRIES.filter((e) => e.stage === 'Pending').length,
          hotLeads: DEMO_ENQUIRIES.filter((e) => e.stage === 'Qualified' || e.stage === 'Negotiating')
            .length,
          redFlagLeads: 0,
          tasksByStatus: { OPEN: 2, IN_PROGRESS: 1, REVIEW: 1, OVERDUE: 1 },
          unreadWhatsAppMessages: 2,
          activeOrScheduledBroadcasts: 1,
          pendingFeeBalancesCount: 2,
        },
      };
    case 'list_leads':
    case 'search_contacts':
      return {
        name: toolName,
        label: 'Demo CRM Leads',
        count: DEMO_ENQUIRIES.length,
        data: {
          leads: DEMO_ENQUIRIES.slice(0, 15).map((e) => ({
            id: e.id,
            participantName: e.participantName,
            phone: e.phone,
            email: e.email,
            topic: e.courseInterest,
            contactStatus: e.stage,
            status: e.stage,
            lastMessage: e.notes,
          })),
          duplicatePhones: [],
        },
      };
    case 'list_deals':
    case 'get_deal_forecast':
      return {
        name: toolName,
        label: 'Demo Pipeline & Forecast',
        count: DEMO_ENQUIRIES.length,
        data: {
          stageCounts: { evaluating: 2, negotiating: 2, committed: 1, uncontacted: 2 },
          stalledDeals: DEMO_ENQUIRIES.slice(0, 2).map((e) => ({
            participantName: e.participantName,
            phone: e.phone,
            topic: e.courseInterest,
            stage: e.stage || 'evaluating',
            assignedToName: 'Demo Advisor',
            daysUntouched: 4,
          })),
        },
      };
    case 'list_quotes':
    case 'list_invoices':
      return {
        name: toolName,
        label: 'Demo Sessions & Quotes',
        count: DEMO_SESSIONS.length,
        data: {
          pendingQuotes: DEMO_SESSIONS.flatMap((s) =>
            s.participants.map((p) => ({
              participantName: p.participantName,
              amountDue: p.amountDue,
              amountPaid: p.amountPaid,
              paymentStatus: p.paymentStatus,
              session: { title: s.title, platform: s.platform },
            })),
          ),
        },
      };
    case 'list_payments':
      return {
        name: 'list_payments',
        label: 'Demo Finance Payments',
        count: 1,
        data: DEMO_FINANCE_ANALYTICS,
      };
    case 'list_employees':
      return {
        name: 'list_employees',
        label: 'CRM Task Owners (Demo)',
        count: 4,
        data: [
          { id: 'demo-emp-a', name: 'Employee A', email: 'employee.a@gapanchor.com', role: 'employee', assignedCourse: 'Manhattan WMS' },
          { id: 'demo-emp-b', name: 'Employee B', email: 'employee.b@gapanchor.com', role: 'employee', assignedCourse: 'Blue Yonder' },
          { id: 'demo-emp-c', name: 'Employee C', email: 'employee.c@gapanchor.com', role: 'employee', assignedCourse: 'SAP S/4HANA' },
          { id: 'demo-admin', name: 'Master Admin', email: 'admin@gapanchor.com', role: 'admin', assignedCourse: 'All Platforms' },
        ],
      };
    default:
      return {
        name: toolName,
        label: `${toolName} (Demo)`,
        count: 0,
        data: [],
      };
  }
}

export function selectToolsForQuery(mode: AgentMode, userMessage: string): string[] {
  const lower = userMessage.toLowerCase();
  const tools = new Set<string>();

  if (mode === 'briefing') {
    tools.add('get_daily_briefing');
    tools.add('list_leads');
    tools.add('list_deals');
    tools.add('list_tasks');
    tools.add('list_whatsapp_conversations');
    tools.add('list_quotes');
  } else if (mode === 'leads') {
    tools.add('get_daily_briefing');
    tools.add('list_leads');
    tools.add('search_contacts');
  } else if (mode === 'pipeline') {
    tools.add('get_daily_briefing');
    tools.add('list_deals');
    tools.add('get_deal_forecast');
  } else if (mode === 'tasks') {
    tools.add('list_tasks');
    tools.add('list_recurring_tasks');
    tools.add('list_employees');
    tools.add('search_contacts');
  } else if (mode === 'drafts') {
    tools.add('list_leads');
    tools.add('list_deals');
    tools.add('list_whatsapp_conversations');
    tools.add('list_quotes');
    tools.add('list_broadcasts');
  } else if (mode === 'preview') {
    tools.add('get_daily_briefing');
    tools.add('list_leads');
    tools.add('list_deals');
    tools.add('list_tasks');
    tools.add('list_quotes');
  } else {
    // Targeted free-form chat routing (skip heavy briefing query unless broad overview is requested)
    if (/\b(?:brief|overview|focus|today|status|dashboard|everything)\b/i.test(lower)) {
      tools.add('get_daily_briefing');
    }
    if (/lead|contact|duplicate|hot|uncontacted|phone|search/i.test(lower)) {
      tools.add('list_leads');
      tools.add('search_contacts');
    }
    if (/call|transcript|timeline|notes/i.test(lower)) {
      tools.add('get_contact_timeline');
      tools.add('search_contacts');
    }
    if (/deal|pipeline|stage|stalled|forecast|close|negotiating|evaluating/i.test(lower)) {
      tools.add('list_deals');
      tools.add('get_deal_forecast');
    }
    if (/task|overdue|escalat|recurr|review|follow.?up|assign|remind|create|schedule|make\s+a/i.test(lower)) {
      tools.add('list_tasks');
      tools.add('list_recurring_tasks');
      tools.add('list_employees');
      tools.add('search_contacts');
    }
    if (/whatsapp|chat|message|inbox|broadcast|campaign/i.test(lower)) {
      tools.add('list_whatsapp_conversations');
      tools.add('list_broadcasts');
    }
    if (/quote|invoice|payment|fee|due|finance|revenue|income/i.test(lower)) {
      tools.add('list_quotes');
      tools.add('list_invoices');
      tools.add('list_payments');
    }
    if (tools.size === 0) {
      tools.add('get_daily_briefing');
      tools.add('search_contacts');
      tools.add('list_leads');
      tools.add('list_tasks');
    }
  }

  return Array.from(tools);
}
