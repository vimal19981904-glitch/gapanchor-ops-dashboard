import { Queue, Worker } from 'bullmq';
import type { TaskPriority, TaskRecurrenceFrequency } from '@prisma/client';
import pino from 'pino';
import { prisma } from '../db';
import { createRedisClient, QUEUES } from '../shared';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

let taskQueue: Queue | null = null;
let taskWorker: Worker | null = null;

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

export async function escalateOverdue(): Promise<number> {
  const now = new Date();
  const overdueTasks = await prisma.task.findMany({
    where: {
      status: { in: ['OPEN', 'IN_PROGRESS'] },
      dueAt: { lt: now },
    },
  });

  let count = 0;
  for (const task of overdueTasks) {
    const nextPriority = ESCALATION_ORDER[task.priority];
    await prisma.$transaction([
      prisma.task.update({
        where: { id: task.id },
        data: {
          status: 'OVERDUE',
          priority: nextPriority,
          escalatedAt: now,
        },
      }),
      prisma.taskActivity.create({
        data: {
          taskId: task.id,
          action: 'ESCALATED',
          actorName: 'Task Cycle Worker',
          details: `Task overdue (due ${task.dueAt?.toISOString()}). Priority ${task.priority} -> ${nextPriority}.`,
        },
      }),
    ]);
    count += 1;
  }

  if (count > 0) {
    logger.info({ count }, 'Escalated overdue tasks');
  }
  return count;
}

export async function cleanupExpired(): Promise<number> {
  const now = new Date();
  const expiredTasks = await prisma.task.findMany({
    where: {
      status: { in: ['OPEN', 'IN_PROGRESS', 'OVERDUE'] },
      expiresAt: { lt: now },
    },
    select: { id: true, expiresAt: true },
  });

  let count = 0;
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
          actorName: 'Task Cycle Worker',
          details: `Auto-expired past deadline ${task.expiresAt?.toISOString()}.`,
        },
      }),
    ]);
    count += 1;
  }

  if (count > 0) {
    logger.info({ count }, 'Cleaned up expired tasks');
  }
  return count;
}

export async function spawnRecurringInstances(): Promise<number> {
  const now = new Date();
  const dueRecurrences = await prisma.taskRecurrence.findMany({
    where: {
      isActive: true,
      nextRunAt: { lte: now },
    },
  });

  let spawned = 0;
  for (const recurrence of dueRecurrences) {
    let nextRun = computeNextRunAt(recurrence.nextRunAt, recurrence.frequency, recurrence.intervalDays);
    while (nextRun <= now) {
      nextRun = computeNextRunAt(nextRun, recurrence.frequency, recurrence.intervalDays);
    }

    await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          title: recurrence.title,
          description: recurrence.description,
          status: 'OPEN',
          priority: recurrence.priority,
          assignedToId: recurrence.assignedToId,
          assignedToName: recurrence.assignedToName,
          recurrenceId: recurrence.id,
          dueAt: nextRun,
        },
      });

      await tx.taskActivity.create({
        data: {
          taskId: task.id,
          action: 'SPAWNED_RECURRING',
          actorName: 'Task Cycle Worker',
          details: `Spawned from ${recurrence.frequency} recurrence rule "${recurrence.title}".`,
        },
      });

      await tx.taskRecurrence.update({
        where: { id: recurrence.id },
        data: {
          lastRunAt: now,
          nextRunAt: nextRun,
        },
      });
    });

    spawned += 1;
  }

  if (spawned > 0) {
    logger.info({ spawned }, 'Spawned recurring task instances');
  }
  return spawned;
}

export async function runTaskCycleTick(): Promise<void> {
  await escalateOverdue();
  await cleanupExpired();
  await spawnRecurringInstances();
}

export async function startTaskCycleProcessor(): Promise<Worker> {
  if (taskWorker) return taskWorker;

  if (!taskQueue) {
    taskQueue = new Queue(QUEUES.TASK_CYCLE, {
      connection: createRedisClient('task-cycle-queue'),
    });
  }

  await taskQueue.add(
    'task-cycle-housekeeping',
    {},
    {
      repeat: { every: 60_000 },
      jobId: 'task-cycle-housekeeping-repeatable',
      removeOnComplete: 20,
      removeOnFail: 50,
    },
  );

  taskWorker = new Worker(
    QUEUES.TASK_CYCLE,
    async () => {
      await runTaskCycleTick();
    },
    {
      connection: createRedisClient('task-cycle-worker'),
      concurrency: 1,
    },
  );

  taskWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Task cycle worker error');
  });

  // Immediate catch-up run on worker boot
  await runTaskCycleTick().catch((err) => logger.warn({ err }, 'Initial task cycle tick failed'));

  logger.info('Task cycle processor started');
  return taskWorker;
}

export async function stopTaskCycleProcessor(): Promise<void> {
  await Promise.allSettled([
    taskWorker ? taskWorker.close() : Promise.resolve(),
    taskQueue ? taskQueue.close() : Promise.resolve(),
  ]);
  taskWorker = null;
  taskQueue = null;
}
