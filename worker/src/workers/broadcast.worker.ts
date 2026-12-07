import { Queue, Worker } from 'bullmq';
import pino from 'pino';
import { prisma } from '../db';
import { getSocket } from '../session/manager';
import { createRedisClient, phoneToJid, QUEUES, sleep } from '../shared';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

let broadcastQueue: Queue | null = null;
let broadcastWorker: Worker | null = null;

function getBroadcastQueue(): Queue {
  if (!broadcastQueue) {
    broadcastQueue = new Queue(QUEUES.BROADCAST, {
      connection: createRedisClient('broadcast-queue'),
    });
  }
  return broadcastQueue;
}

function renderTemplate(template: string, name?: string | null, phone?: string | null): string {
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, name?.trim() || 'there')
    .replace(/\{\{\s*phone\s*\}\}/gi, phone?.trim() || '');
}

function randomBetween(minMs: number, maxMs: number): number {
  const low = Math.ceil(minMs);
  const high = Math.floor(maxMs);
  return Math.floor(low + Math.random() * Math.max(1, high - low + 1));
}

/**
 * Anti-ban rotating delay algorithm:
 * - Guarantees a strict 10s minimum floor for anti-ban safety profiles (>= 10000ms).
 * - Rotates across varied natural sub-windows inside 10s-60s so gaps never repeat identically
 *   and messages do not blindly stall 60s every single time.
 */
function computeHumanizedDelayMs(
  configuredDelayMs: number,
  stepIndex: number,
  prevDelayMs: number,
): number {
  let minMs = 10_000;
  let maxMs = 60_000;
  let floorMs = 10_000;

  if (configuredDelayMs >= 150_000) {
    // 30s-3m Ultra-Safe Rotating Anti-Ban
    floorMs = 30_000;
    const phase = (stepIndex + Math.floor(Math.random() * 2)) % 4;
    if (phase === 0 || phase === 1) {
      minMs = 30_000;
      maxMs = 75_000;
    } else if (phase === 2) {
      minMs = 75_000;
      maxMs = 130_000;
    } else {
      minMs = 130_000;
      maxMs = 178_000;
    }
  } else if (configuredDelayMs >= 55_000) {
    // 10s-60s Smart Rotating Anti-Ban
    const phase = (stepIndex + Math.floor(Math.random() * 2)) % 4;
    if (phase === 0 || phase === 1) {
      minMs = 10_000;
      maxMs = 24_000;
    } else if (phase === 2) {
      minMs = 24_000;
      maxMs = 42_000;
    } else {
      minMs = 40_000;
      maxMs = 59_000;
    }
  } else if (configuredDelayMs >= 25_000) {
    // 10s-30s Random
    const phase = stepIndex % 2;
    minMs = phase === 0 ? 10_000 : 18_000;
    maxMs = phase === 0 ? 22_000 : 30_000;
  } else if (configuredDelayMs >= 10_000) {
    // 10s-20s Floor Random
    minMs = 10_000;
    maxMs = 20_000;
  } else {
    // Fallback with +/- 30% jitter (floor 3s)
    floorMs = 3_000;
    const base = Math.max(3_000, configuredDelayMs || 10_000);
    minMs = Math.max(3_000, Math.round(base * 0.7));
    maxMs = Math.round(base * 1.3);
  }

  let delay = randomBetween(minMs, maxMs);
  const minDelta = floorMs >= 30_000 ? 6_000 : 2_500;
  if (Math.abs(delay - prevDelayMs) < minDelta && maxMs - minMs >= minDelta * 2) {
    delay = randomBetween(minMs, maxMs);
  }
  return Math.max(floorMs, delay);
}

export async function processBroadcast(broadcastId: string): Promise<void> {
  const broadcast = await prisma.broadcast.findUnique({
    where: { id: broadcastId },
    include: {
      recipients: {
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!broadcast) {
    logger.warn({ broadcastId }, 'Broadcast not found');
    return;
  }

  if (broadcast.status === 'CANCELLED' || broadcast.status === 'COMPLETED') {
    logger.info({ broadcastId, status: broadcast.status }, 'Skipping finalized broadcast');
    return;
  }

  const sock = getSocket(broadcast.accountId);
  if (!sock) {
    logger.warn({ broadcastId, accountId: broadcast.accountId }, 'WhatsApp session offline for broadcast');
    await prisma.broadcast.update({
      where: { id: broadcastId },
      data: { status: 'FAILED' },
    });
    await prisma.broadcastActivity.create({
      data: {
        broadcastId,
        action: 'FAILED',
        details: 'WhatsApp account session is offline. Reconnect WhatsApp session and retry.',
      },
    });
    return;
  }

  await prisma.broadcast.update({
    where: { id: broadcastId },
    data: {
      status: 'RUNNING',
      startedAt: broadcast.startedAt ?? new Date(),
    },
  });

  await prisma.broadcastActivity.create({
    data: {
      broadcastId,
      action: 'STARTED',
      details: `Sending campaign to ${broadcast.recipients.length} pending recipient(s).`,
    },
  });

  let prevDelayMs = 0;
  for (let idx = 0; idx < broadcast.recipients.length; idx += 1) {
    const recipient = broadcast.recipients[idx];
    const fresh = await prisma.broadcast.findUnique({
      where: { id: broadcastId },
      select: { status: true, delayMs: true },
    });

    if (!fresh || fresh.status === 'PAUSED' || fresh.status === 'CANCELLED') {
      logger.info({ broadcastId, status: fresh?.status }, 'Broadcast interrupted mid-batch');
      await prisma.broadcastActivity.create({
        data: {
          broadcastId,
          action: fresh?.status ?? 'STOPPED',
          details: 'Stopped mid-batch by operator status change.',
        },
      });
      return;
    }

    const personalized = renderTemplate(broadcast.message, recipient.name, recipient.phone);
    const jid = phoneToJid(recipient.phone);

    try {
      const result = await sock.sendMessage(jid, { text: personalized });
      await prisma.broadcastRecipient.update({
        where: { id: recipient.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          whatsappMsgId: result?.key?.id ?? null,
          errorMessage: null,
        },
      });
      await prisma.broadcast.update({
        where: { id: broadcastId },
        data: { sentCount: { increment: 1 } },
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown send failure';
      logger.warn({ broadcastId, phone: recipient.phone, errorMessage }, 'Broadcast recipient send failed');
      await prisma.broadcastRecipient.update({
        where: { id: recipient.id },
        data: {
          status: 'FAILED',
          errorMessage,
        },
      });
      await prisma.broadcast.update({
        where: { id: broadcastId },
        data: { failedCount: { increment: 1 } },
      });
    }

    if (idx < broadcast.recipients.length - 1) {
      const configuredMs = fresh.delayMs || broadcast.delayMs || 60_000;
      const throttleMs = computeHumanizedDelayMs(configuredMs, idx, prevDelayMs);
      prevDelayMs = throttleMs;

      // Sleep in 2s slices so Pause/Cancel responds within 2s during 10-60s anti-ban delays
      let elapsed = 0;
      while (elapsed < throttleMs) {
        const chunk = Math.min(2_000, throttleMs - elapsed);
        await sleep(chunk);
        elapsed += chunk;
        const check = await prisma.broadcast.findUnique({
          where: { id: broadcastId },
          select: { status: true },
        });
        if (!check || check.status === 'PAUSED' || check.status === 'CANCELLED') {
          break;
        }
      }
    }
  }

  const remaining = await prisma.broadcastRecipient.count({
    where: { broadcastId, status: 'PENDING' },
  });

  if (remaining === 0) {
    await prisma.broadcast.update({
      where: { id: broadcastId },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    await prisma.broadcastActivity.create({
      data: {
        broadcastId,
        action: 'COMPLETED',
        details: 'All broadcast recipients processed.',
      },
    });
  }
}

export async function dispatchDueScheduledBroadcasts(): Promise<number> {
  const now = new Date();
  const candidates = await prisma.broadcast.findMany({
    where: {
      OR: [
        { status: 'QUEUED' },
        { status: 'SCHEDULED', scheduledAt: { lte: now } },
      ],
    },
    select: { id: true, name: true, status: true },
  });

  if (!candidates.length) return 0;

  const queue = getBroadcastQueue();
  let queuedCount = 0;

  for (const candidate of candidates) {
    const claimed = await prisma.broadcast.updateMany({
      where: { id: candidate.id, status: { in: ['QUEUED', 'SCHEDULED'] } },
      data: { status: 'DISPATCHING' },
    });
    if (claimed.count === 0) continue;

    await queue.add(
      'send-broadcast',
      { broadcastId: candidate.id },
      {
        jobId: `broadcast-${candidate.id}-${Date.now()}`,
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    );

    queuedCount += 1;
    logger.info({ broadcastId: candidate.id, name: candidate.name }, 'Dispatched due broadcast to queue');
  }

  return queuedCount;
}

export function startBroadcastWorker(): Worker {
  if (broadcastWorker) return broadcastWorker;

  broadcastWorker = new Worker(
    QUEUES.BROADCAST,
    async (job) => {
      const { broadcastId } = job.data as { broadcastId: string };
      if (!broadcastId) return;
      await processBroadcast(broadcastId);
    },
    {
      connection: createRedisClient('broadcast-worker'),
      concurrency: 2,
    },
  );

  broadcastWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Broadcast worker job failed');
  });

  logger.info('Broadcast worker started');
  return broadcastWorker;
}

export async function stopBroadcastWorker(): Promise<void> {
  await Promise.allSettled([
    broadcastWorker ? broadcastWorker.close() : Promise.resolve(),
    broadcastQueue ? broadcastQueue.close() : Promise.resolve(),
  ]);
  broadcastWorker = null;
  broadcastQueue = null;
}
