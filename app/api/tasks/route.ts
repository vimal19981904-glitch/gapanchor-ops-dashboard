import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';
import { runTaskHousekeepingNow } from '@/lib/wacrm/task-housekeeping';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export async function GET(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const priority = searchParams.get('priority');
    const q = searchParams.get('q')?.trim();

    const where: Record<string, unknown> = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    if (priority && priority !== 'ALL' && VALID_PRIORITIES.has(priority as TaskPriority)) {
      where.priority = priority as TaskPriority;
    }
    if (q) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { assignedToName: { contains: q, mode: 'insensitive' } },
        { relatedPhone: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [tasks, allCounts] = await Promise.all([
      prisma.task.findMany({
        where,
        orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
        include: {
          recurrence: { select: { id: true, title: true, frequency: true } },
          activities: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
        take: 150,
      }),
      prisma.task.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const summary = {
      OPEN: 0,
      IN_PROGRESS: 0,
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
      isDemo: Boolean(auth.user.isDemo || auth.user.role === 'DEMO'),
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

    const created = await prisma.task.create({
      data: {
        title,
        description: body?.description ? String(body.description).trim() : null,
        status: 'OPEN',
        priority,
        dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
        expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        assignedToName: body?.assignedToName ? String(body.assignedToName).trim() : auth.user.name,
        assignedToId: body?.assignedToId ? String(body.assignedToId).trim() : auth.user.id,
        relatedPhone: body?.relatedPhone ? String(body.relatedPhone).trim() : null,
        relatedEnquiryId: body?.relatedEnquiryId ? String(body.relatedEnquiryId).trim() : null,
        activities: {
          create: {
            action: 'CREATED',
            actorName: auth.user.name,
            details: `Created task (${priority})`,
          },
        },
      },
      include: {
        activities: true,
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });

    return NextResponse.json({ success: true, task: created });
  } catch (err) {
    console.error('[POST /api/tasks]', err);
    return NextResponse.json({ success: false, error: 'Failed to create task' }, { status: 500 });
  }
}
