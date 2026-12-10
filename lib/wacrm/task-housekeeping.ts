import type { TaskPriority, TaskRecurrenceFrequency } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resetChecklistForRecurrence } from '@/lib/tasks/task-utils';

const ESCALATION_ORDER: Record<TaskPriority, TaskPriority> = {
  LOW: 'MEDIUM',
  MEDIUM: 'HIGH',
  HIGH: 'URGENT',
  URGENT: 'URGENT',
};

export function computeNextRunAt(
  from: Date,
  frequency: TaskRecurrenceFrequency,
  intervalDays?: number | null,
): Date {
  const next = new Date(from.getTime());
  switch (frequency) {
    case 'DAILY':
      next.setDate(next.getDate() + 1);
      break;
    case 'WEEKLY':
      next.setDate(next.getDate() + 7);
      break;
    case 'MONTHLY':
      next.setMonth(next.getMonth() + 1);
      break;
    case 'QUARTERLY':
      next.setMonth(next.getMonth() + 3);
      break;
    case 'YEARLY':
      next.setFullYear(next.getFullYear() + 1);
      break;
    case 'CUSTOM_DAYS':
      next.setDate(next.getDate() + Math.max(1, intervalDays ?? 1));
      break;
  }
  return next;
}

export async function runTaskHousekeepingNow() {
  const now = new Date();
  let escalated = 0;
  let expired = 0;
  let spawned = 0;

  const overdueTasks = await prisma.task.findMany({
    where: {
      status: { in: ['OPEN', 'IN_PROGRESS'] },
      dueAt: { lt: now },
    },
  });

  for (const task of overdueTasks) {
    const nextPriority = ESCALATION_ORDER[task.priority];
    await prisma.$transaction([
      prisma.task.update({
        where: { id: task.id },
        data: { status: 'OVERDUE', priority: nextPriority, escalatedAt: now },
      }),
      prisma.taskActivity.create({
        data: {
          taskId: task.id,
          action: 'ESCALATED',
          actorName: 'System Escalation',
          details: `Overdue past ${task.dueAt?.toISOString()}. Priority ${task.priority} -> ${nextPriority}.`,
        },
      }),
    ]);
    escalated += 1;
  }

  const expiredTasks = await prisma.task.findMany({
    where: {
      status: { in: ['OPEN', 'IN_PROGRESS', 'OVERDUE'] },
      expiresAt: { lt: now },
    },
    select: { id: true, expiresAt: true },
  });

  for (const task of expiredTasks) {
    await prisma.$transaction([
      prisma.task.update({
        where: { id: task.id },
        data: { status: 'EXPIRED' },
      }),
      prisma.taskActivity.create({
        data: {
          taskId: task.id,
          action: 'EXPIRED',
          actorName: 'System Cleanup',
          details: `Expired past deadline ${task.expiresAt?.toISOString()}.`,
        },
      }),
    ]);
    expired += 1;
  }

  const dueRecurrences = await prisma.taskRecurrence.findMany({
    where: { isActive: true, nextRunAt: { lte: now } },
  });

  for (const rec of dueRecurrences) {
    let nextRun = computeNextRunAt(rec.nextRunAt, rec.frequency, rec.intervalDays);
    while (nextRun <= now) {
      nextRun = computeNextRunAt(nextRun, rec.frequency, rec.intervalDays);
    }

    await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          title: rec.title,
          description: rec.description,
          checklistJson: resetChecklistForRecurrence(rec.checklistJson),
          status: 'OPEN',
          priority: rec.priority,
          assignedToId: rec.assignedToId,
          assignedToName: rec.assignedToName,
          recurrenceId: rec.id,
          dueAt: nextRun,
        },
      });
      await tx.taskActivity.create({
        data: {
          taskId: task.id,
          action: 'SPAWNED_RECURRING',
          actorName: 'Recurrence Engine',
          details: `Spawned from ${rec.frequency} rule "${rec.title}".`,
        },
      });
      await tx.taskRecurrence.update({
        where: { id: rec.id },
        data: { lastRunAt: now, nextRunAt: nextRun },
      });
    });
    spawned += 1;
  }

  return { escalated, expired, spawned };
}
