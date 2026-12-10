import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import { prisma } from '@/lib/prisma';
import {
  cleanPhone,
  parseAiMeta,
  parseChecklist,
  parseTaskDescription,
  sanitizeDescriptionForClient,
  serializeChecklist,
  tryParseJsonObject,
} from '@/lib/tasks/task-utils';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';
import { runTaskHousekeepingNow } from '@/lib/wacrm/task-housekeeping';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export async function GET(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const isAdmin =
      auth.user.role === 'admin' ||
      auth.user.role === 'administrator' ||
      isMasterAdminProtected(auth.user.email);
    const isDemo = Boolean(auth.user.isDemo || auth.user.role === 'DEMO');
    const canViewAllOwners = isAdmin || isDemo;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const priority = searchParams.get('priority');
    const ownerId = searchParams.get('ownerId')?.trim();
    const ownerName = searchParams.get('ownerName')?.trim();
    const q = searchParams.get('q')?.trim();

    const baseScopeWhere: Record<string, unknown> = {};
    const andClauses: Record<string, unknown>[] = [];

    if (!canViewAllOwners) {
      andClauses.push({
        OR: [{ assignedToId: auth.user.id }, { assignedToName: auth.user.name }],
      });
    } else if (ownerId && ownerId !== 'ALL') {
      andClauses.push({
        OR: ownerName
          ? [{ assignedToId: ownerId }, { assignedToName: ownerName }]
          : [{ assignedToId: ownerId }],
      });
    }

    if (andClauses.length > 0) {
      baseScopeWhere.AND = andClauses;
    }

    const listAndClauses = [...andClauses];
    if (status && status !== 'ALL') {
      listAndClauses.push({ status });
    }
    if (priority && priority !== 'ALL' && VALID_PRIORITIES.has(priority as TaskPriority)) {
      listAndClauses.push({ priority: priority as TaskPriority });
    }
    if (q) {
      listAndClauses.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
          { assignedToName: { contains: q, mode: 'insensitive' } },
          { relatedPhone: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Record<string, unknown> =
      listAndClauses.length > 0 ? { AND: listAndClauses } : {};

    const [tasks, allCounts] = await Promise.all([
      prisma.task.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { dueAt: 'asc' }],
        include: {
          recurrence: { select: { id: true, title: true, frequency: true } },
          activities: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
        take: 100,
      }),
      prisma.task.groupBy({
        by: ['status'],
        where: baseScopeWhere,
        _count: { _all: true },
      }),
    ]);

    // Enrich missing customerName / real phone from Enquiry when task has customerEmail
    const emailsToLookup = Array.from(
      new Set(
        tasks
          .map((t) => {
            const obj = tryParseJsonObject(t.description);
            const email =
              (typeof obj?.customerEmail === 'string' && obj.customerEmail.trim()) ||
              (typeof obj?.email === 'string' && obj.email.trim()) ||
              (t.relatedPhone && t.relatedPhone.includes('@') ? t.relatedPhone.trim() : '');
            return email;
          })
          .filter(Boolean),
      ),
    );

    const enquiryMap = new Map<
      string,
      { participantName: string; phone: string; serviceType: string | null }
    >();
    if (emailsToLookup.length > 0) {
      const matchedEnquiries = await prisma.enquiry.findMany({
        where: { email: { in: emailsToLookup } },
        select: { email: true, participantName: true, phone: true, serviceType: true },
        orderBy: { messageTimestamp: 'desc' },
      });
      for (const e of matchedEnquiries) {
        if (e.email && !enquiryMap.has(e.email.toLowerCase())) {
          enquiryMap.set(e.email.toLowerCase(), {
            participantName: e.participantName,
            phone: e.phone,
            serviceType: e.serviceType,
          });
        }
      }
    }

    const sanitizedTasks = tasks.map((t) => {
      const aiMeta = parseAiMeta(t.aiMetaJson);
      const parsedMeta = parseTaskDescription(t.description, t.relatedPhone, aiMeta);
      const enq = parsedMeta.email ? enquiryMap.get(parsedMeta.email.toLowerCase()) : undefined;

      if (enq) {
        if (!parsedMeta.customerName && enq.participantName) {
          parsedMeta.customerName = enq.participantName;
        }
        if (!parsedMeta.phone && enq.phone) {
          parsedMeta.phone = cleanPhone(enq.phone);
        }
        if (!parsedMeta.department && enq.serviceType) {
          parsedMeta.department = enq.serviceType;
        }
      }

      return {
        ...t,
        description: sanitizeDescriptionForClient(t.description),
        relatedPhone: parsedMeta.phone || cleanPhone(t.relatedPhone),
        checklistJson: undefined,
        aiMetaJson: undefined,
        checklist: parseChecklist(t.checklistJson),
        aiMeta,
        parsedMeta,
      };
    });

    const summary = {
      OPEN: 0,
      IN_PROGRESS: 0,
      REVIEW: 0,
      OVERDUE: 0,
      COMPLETED: 0,
      EXPIRED: 0,
    };
    for (const row of allCounts) {
      if (row.status in summary) {
        summary[row.status as keyof typeof summary] = row._count._all;
      }
    }

    return NextResponse.json({
      success: true,
      tasks: sanitizedTasks,
      summary,
      viewerRole: auth.user.role,
      canReview: isAdmin,
      canFilterOwners: canViewAllOwners,
      isDemo,
    });
  } catch (err) {
    console.error('[GET /api/tasks]', err);
    return NextResponse.json({ success: false, error: 'Failed to load tasks' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task creation');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));

    if (body?.action === 'run_housekeeping') {
      const result = await runTaskHousekeepingNow();
      return NextResponse.json({ success: true, housekeeping: result });
    }

    const title = String(body?.title || '').trim();
    if (!title) {
      return NextResponse.json({ success: false, error: 'Task title is required' }, { status: 400 });
    }

    const priorityRaw = String(body?.priority || 'MEDIUM').toUpperCase() as TaskPriority;
    const priority: TaskPriority = VALID_PRIORITIES.has(priorityRaw) ? priorityRaw : 'MEDIUM';

    const dueAt = body?.dueAt ? new Date(String(body.dueAt)) : null;
    const expiresAt = body?.expiresAt ? new Date(String(body.expiresAt)) : null;

    let assignedToId = body?.assignedToId ? String(body.assignedToId).trim() : null;
    let assignedToName = body?.assignedToName ? String(body.assignedToName).trim() : null;

    if (assignedToId) {
      const ownerRecord = await prisma.user.findUnique({
        where: { id: assignedToId },
        select: { id: true, name: true },
      });
      if (ownerRecord) {
        assignedToId = ownerRecord.id;
        assignedToName = ownerRecord.name;
      }
    }

    if (!assignedToId && !assignedToName) {
      assignedToId = auth.user.id;
      assignedToName = auth.user.name;
    }

    const checklistJson = Array.isArray(body?.checklist)
      ? serializeChecklist(body.checklist)
      : null;

    const created = await prisma.task.create({
      data: {
        title,
        description: body?.description ? String(body.description).trim() : null,
        checklistJson,
        status: 'OPEN',
        priority,
        dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
        expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        assignedToName,
        assignedToId,
        relatedPhone: cleanPhone(body?.relatedPhone),
        relatedEnquiryId: body?.relatedEnquiryId ? String(body.relatedEnquiryId).trim() : null,
        activities: {
          create: {
            action: 'CREATED',
            actorName: auth.user.name,
            details: `Created task (${priority}) -> Owner: ${assignedToName || 'Unassigned'}`,
          },
        },
      },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });

    const aiMeta = parseAiMeta(created.aiMetaJson);
    return NextResponse.json({
      success: true,
      task: {
        ...created,
        description: sanitizeDescriptionForClient(created.description),
        checklistJson: undefined,
        aiMetaJson: undefined,
        checklist: parseChecklist(created.checklistJson),
        aiMeta,
        parsedMeta: parseTaskDescription(created.description, created.relatedPhone, aiMeta),
      },
    });
  } catch (err) {
    console.error('[POST /api/tasks]', err);
    return NextResponse.json({ success: false, error: 'Failed to create task' }, { status: 500 });
  }
}
