import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import { prisma } from '@/lib/prisma';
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
          activities: { orderBy: { createdAt: 'desc' }, take: 20 },
        },
        take: 300,
      }),
      prisma.task.groupBy({
        by: ['status'],
        where: baseScopeWhere,
        _count: { _all: true },
      }),
    ]);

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
      tasks,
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

    const created = await prisma.task.create({
      data: {
        title,
        description: body?.description ? String(body.description).trim() : null,
        status: 'OPEN',
        priority,
        dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
        expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        assignedToName,
        assignedToId,
        relatedPhone: body?.relatedPhone ? String(body.relatedPhone).trim() : null,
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

    return NextResponse.json({ success: true, task: created });
  } catch (err) {
    console.error('[POST /api/tasks]', err);
    return NextResponse.json({ success: false, error: 'Failed to create task' }, { status: 500 });
  }
}
