import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const VALID_STATUSES = new Set(['OPEN', 'IN_PROGRESS', 'OVERDUE', 'COMPLETED', 'CANCELLED', 'EXPIRED']);

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task updates');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const data: Record<string, unknown> = {};
    const changeNotes: string[] = [];

    if (typeof body?.title === 'string' && body.title.trim()) {
      data.title = body.title.trim();
    }
    if (typeof body?.description === 'string') {
      data.description = body.description.trim() || null;
    }
    if (typeof body?.status === 'string' && VALID_STATUSES.has(body.status.toUpperCase())) {
      const nextStatus = body.status.toUpperCase();
      data.status = nextStatus;
      data.completedAt = nextStatus === 'COMPLETED' ? new Date() : null;
      changeNotes.push(`Status -> ${nextStatus}`);
    }
    if (typeof body?.priority === 'string' && VALID_PRIORITIES.has(body.priority.toUpperCase() as TaskPriority)) {
      const nextPriority = body.priority.toUpperCase() as TaskPriority;
      data.priority = nextPriority;
      changeNotes.push(`Priority -> ${nextPriority}`);
    }
    if (body?.dueAt !== undefined) {
      data.dueAt = body.dueAt ? new Date(String(body.dueAt)) : null;
    }
    if (body?.expiresAt !== undefined) {
      data.expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    }
    if (typeof body?.assignedToName === 'string') {
      data.assignedToName = body.assignedToName.trim() || null;
    }

    const updated = await prisma.task.update({
      where: { id: params.id },
      data: {
        ...data,
        activities: {
          create: {
            action: data.status === 'COMPLETED' ? 'COMPLETED' : 'UPDATED',
            actorName: auth.user.name,
            details: changeNotes.join(', ') || 'Updated task details',
          },
        },
      },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 5 },
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });

    return NextResponse.json({ success: true, task: updated });
  } catch (err) {
    console.error('[PATCH /api/tasks/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to update task' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task deletion');
    if (demoBlocked) return demoBlocked;

    await prisma.task.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/tasks/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete task' }, { status: 500 });
  }
}
