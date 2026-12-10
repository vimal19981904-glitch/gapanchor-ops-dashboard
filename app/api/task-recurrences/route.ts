import { NextResponse } from 'next/server';
import type { TaskPriority, TaskRecurrenceFrequency } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseChecklist, serializeChecklist } from '@/lib/tasks/task-utils';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

const VALID_FREQUENCIES = new Set<TaskRecurrenceFrequency>([
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'CUSTOM_DAYS',
]);
const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export async function GET(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const recurrences = await prisma.taskRecurrence.findMany({
      orderBy: [{ isActive: 'desc' }, { nextRunAt: 'asc' }],
      include: {
        _count: { select: { tasks: true } },
      },
    });

    return NextResponse.json({
      success: true,
      recurrences: recurrences.map((r) => ({
        ...r,
        checklist: parseChecklist(r.checklistJson),
      })),
    });
  } catch (err) {
    console.error('[GET /api/task-recurrences]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load task recurrences' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'recurrence rule creation');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const title = String(body?.title || '').trim();
    if (!title) {
      return NextResponse.json({ success: false, error: 'Recurrence title is required' }, { status: 400 });
    }

    const frequencyRaw = String(body?.frequency || 'WEEKLY').toUpperCase() as TaskRecurrenceFrequency;
    const frequency: TaskRecurrenceFrequency = VALID_FREQUENCIES.has(frequencyRaw) ? frequencyRaw : 'WEEKLY';

    const priorityRaw = String(body?.priority || 'MEDIUM').toUpperCase() as TaskPriority;
    const priority: TaskPriority = VALID_PRIORITIES.has(priorityRaw) ? priorityRaw : 'MEDIUM';

    const nextRunAt = body?.nextRunAt ? new Date(String(body.nextRunAt)) : new Date();
    const intervalDays =
      frequency === 'CUSTOM_DAYS' ? Math.max(1, Number(body?.intervalDays || 1)) : null;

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

    const checklistJson = Array.isArray(body?.checklist)
      ? serializeChecklist(body.checklist)
      : null;

    const created = await prisma.taskRecurrence.create({
      data: {
        title,
        description: body?.description ? String(body.description).trim() : null,
        checklistJson,
        frequency,
        intervalDays,
        priority,
        assignedToName: assignedToName || auth.user.name,
        assignedToId: assignedToId || auth.user.id,
        nextRunAt: Number.isNaN(nextRunAt.getTime()) ? new Date() : nextRunAt,
        isActive: body?.isActive !== false,
      },
      include: { _count: { select: { tasks: true } } },
    });

    return NextResponse.json({
      success: true,
      recurrence: { ...created, checklist: parseChecklist(created.checklistJson) },
    });
  } catch (err) {
    console.error('[POST /api/task-recurrences]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create recurrence rule' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'recurrence updates');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Recurrence id is required' }, { status: 400 });
    }

    const data: Record<string, unknown> = {};
    if (typeof body?.isActive === 'boolean') data.isActive = body.isActive;
    if (typeof body?.title === 'string' && body.title.trim()) data.title = body.title.trim();
    if (Array.isArray(body?.checklist)) data.checklistJson = serializeChecklist(body.checklist);

    const updated = await prisma.taskRecurrence.update({
      where: { id },
      data,
      include: { _count: { select: { tasks: true } } },
    });

    return NextResponse.json({
      success: true,
      recurrence: { ...updated, checklist: parseChecklist(updated.checklistJson) },
    });
  } catch (err) {
    console.error('[PATCH /api/task-recurrences]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update recurrence rule' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'recurrence deletion');
    if (demoBlocked) return demoBlocked;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, error: 'Recurrence id required' }, { status: 400 });
    }

    await prisma.taskRecurrence.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/task-recurrences]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete recurrence rule' },
      { status: 500 },
    );
  }
}
