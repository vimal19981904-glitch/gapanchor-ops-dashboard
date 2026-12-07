import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const VALID_STATUSES = new Set([
  'OPEN',
  'IN_PROGRESS',
  'REVIEW',
  'OVERDUE',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
]);

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task updates');
    if (demoBlocked) return demoBlocked;

    const isAdmin =
      auth.user.role === 'admin' ||
      auth.user.role === 'administrator' ||
      isMasterAdminProtected(auth.user.email);

    const existing = await prisma.task.findUnique({ where: { id: params.id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
    }

    // Employees may only modify tasks assigned to them
    if (
      !isAdmin &&
      existing.assignedToId !== auth.user.id &&
      existing.assignedToName !== auth.user.name
    ) {
      return NextResponse.json(
        { success: false, error: 'You can only update tasks assigned to you' },
        { status: 403 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === 'string' ? body.note.trim() : '';
    const data: Record<string, unknown> = {};
    const activityCreates: Array<{ action: string; actorName: string; details: string }> = [];

    if (typeof body?.title === 'string' && body.title.trim()) {
      data.title = body.title.trim();
    }
    if (typeof body?.description === 'string') {
      data.description = body.description.trim() || null;
    }

    if (typeof body?.assignedToId === 'string' && isAdmin) {
      const nextOwnerId = body.assignedToId.trim();
      if (nextOwnerId) {
        const ownerUser = await prisma.user.findUnique({
          where: { id: nextOwnerId },
          select: { id: true, name: true },
        });
        if (ownerUser) {
          data.assignedToId = ownerUser.id;
          data.assignedToName = ownerUser.name;
          activityCreates.push({
            action: 'REASSIGNED',
            actorName: auth.user.name,
            details: `Reassigned owner to ${ownerUser.name}`,
          });
        }
      }
    } else if (typeof body?.assignedToName === 'string' && isAdmin) {
      data.assignedToName = body.assignedToName.trim() || null;
    }

    if (typeof body?.priority === 'string' && VALID_PRIORITIES.has(body.priority.toUpperCase() as TaskPriority)) {
      const nextPriority = body.priority.toUpperCase() as TaskPriority;
      data.priority = nextPriority;
      activityCreates.push({
        action: 'UPDATED',
        actorName: auth.user.name,
        details: `Priority -> ${nextPriority}`,
      });
    }

    if (body?.dueAt !== undefined) {
      data.dueAt = body.dueAt ? new Date(String(body.dueAt)) : null;
    }
    if (body?.expiresAt !== undefined) {
      data.expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    }

    if (typeof body?.status === 'string' && VALID_STATUSES.has(body.status.toUpperCase())) {
      let nextStatus = body.status.toUpperCase();

      // Employees completing a task enter REVIEW rather than bypassing admin approval
      if (!isAdmin && nextStatus === 'COMPLETED') {
        nextStatus = 'REVIEW';
      }

      data.status = nextStatus;
      data.completedAt = nextStatus === 'COMPLETED' ? new Date() : null;

      if (nextStatus === 'REVIEW') {
        activityCreates.push({
          action: 'SUBMITTED_FOR_REVIEW',
          actorName: auth.user.name,
          details: note || 'Submitted task for Master Admin review',
        });
      } else if (nextStatus === 'COMPLETED') {
        activityCreates.push({
          action: existing.status === 'REVIEW' ? 'APPROVED_COMPLETED' : 'COMPLETED',
          actorName: auth.user.name,
          details:
            note ||
            (existing.status === 'REVIEW'
              ? 'Approved review and marked completed'
              : 'Marked task completed'),
        });
      } else if (existing.status === 'REVIEW' && nextStatus === 'IN_PROGRESS') {
        activityCreates.push({
          action: 'RETURNED_FOR_REWORK',
          actorName: auth.user.name,
          details: note || 'Returned from review to In Progress',
        });
      } else {
        activityCreates.push({
          action: 'UPDATED',
          actorName: auth.user.name,
          details: note ? `Status -> ${nextStatus}: ${note}` : `Status -> ${nextStatus}`,
        });
      }
    } else if (note) {
      activityCreates.push({
        action: 'NOTE',
        actorName: auth.user.name,
        details: note,
      });
    }

    if (activityCreates.length === 0) {
      activityCreates.push({
        action: 'UPDATED',
        actorName: auth.user.name,
        details: 'Updated task details',
      });
    }

    const updated = await prisma.task.update({
      where: { id: params.id },
      data: {
        ...data,
        activities: {
          create: activityCreates,
        },
      },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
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
