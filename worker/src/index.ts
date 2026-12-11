import 'dotenv/config';
import http from 'http';
import pino from 'pino';
import { prisma } from './db';
import { closePubSub, subscribeSessionCommands } from './events/redis-pubsub';
import {
  getSocket,
  isSessionManaged,
  resumeAllSessions,
  sendTextMessage,
  shutdownAllSessions,
  startSession,
  stopSession,
} from './session/manager';
import {
  dispatchDueScheduledBroadcasts,
  startBroadcastWorker,
  stopBroadcastWorker,
} from './workers/broadcast.worker';
import { startTaskCycleProcessor, stopTaskCycleProcessor } from './workers/task-cycle.worker';
import {
  startTranscriptSyncProcessor,
  stopTranscriptSyncProcessor,
} from './workers/transcript-sync.worker';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

let bridgeTimer: NodeJS.Timeout | null = null;
let broadcastDispatchTimer: NodeJS.Timeout | null = null;
let healthServer: http.Server | null = null;

/**
 * Fallback PostgreSQL bridge so actions clicked in the Next.js UI on Vercel
 * still work reliably even when Redis is local-only inside the Oracle VM.
 */
async function syncPendingPostgresIntents(): Promise<void> {
  // 1. Start sessions requested from Dashboard ("QR_PENDING" or "CONNECTING" without active socket)
  const pendingAccounts = await prisma.whatsAppAccount.findMany({
    where: {
      status: { in: ['QR_PENDING', 'CONNECTING'] },
    },
    select: { id: true },
  });

  for (const acc of pendingAccounts) {
    if (!isSessionManaged(acc.id)) {
      await startSession(acc.id).catch((err) => {
        logger.error({ accountId: acc.id, err }, 'Postgres bridge startSession failed');
      });
    }
  }

  // 2. Stop active sockets if operator switched account to DISCONNECTED from Dashboard
  const disconnectedAccounts = await prisma.whatsAppAccount.findMany({
    where: { status: 'DISCONNECTED' },
    select: { id: true },
  });
  for (const acc of disconnectedAccounts) {
    if (getSocket(acc.id)) {
      await stopSession(acc.id, false).catch(() => null);
    }
  }

  // 3. Process outbound test/single messages queued via Dashboard DB fallback
  const queuedMessages = await prisma.whatsAppMessageLog.findMany({
    where: {
      direction: 'OUTBOUND',
      status: 'QUEUED',
    },
    take: 10,
    orderBy: { createdAt: 'asc' },
  });

  for (const msg of queuedMessages) {
    const sock = getSocket(msg.accountId);
    if (!sock) continue;
    try {
      const sentAt = new Date();
      const res = await sock.sendMessage(msg.remoteJid, { text: msg.body });
      await prisma.whatsAppMessageLog.update({
        where: { id: msg.id },
        data: {
          status: 'SENT',
          whatsappMsgId: res?.key?.id ?? null,
          messageTimestamp: sentAt,
        },
      });
      await prisma.whatsAppChat.upsert({
        where: {
          accountId_remoteJid: {
            accountId: msg.accountId,
            remoteJid: msg.remoteJid,
          },
        },
        update: {
          lastMessage: msg.body.slice(0, 500),
          lastMessageAt: sentAt,
          unreadCount: 0,
        },
        create: {
          accountId: msg.accountId,
          remoteJid: msg.remoteJid,
          phone: msg.phone,
          name: msg.pushName || null,
          isGroup: msg.remoteJid.endsWith('@g.us'),
          lastMessage: msg.body.slice(0, 500),
          lastMessageAt: sentAt,
          unreadCount: 0,
        },
      });
    } catch (err) {
      await prisma.whatsAppMessageLog.update({
        where: { id: msg.id },
        data: { status: 'FAILED' },
      });
      logger.warn({ msgId: msg.id, err }, 'Queued outbound message failed');
    }
  }
}

async function main(): Promise<void> {
  await prisma.$connect();
  logger.info('Connected to PostgreSQL');

  await resumeAllSessions();

  await subscribeSessionCommands(async (cmd) => {
    if (cmd.action === 'start') {
      await startSession(cmd.accountId);
    } else if (cmd.action === 'stop') {
      await stopSession(cmd.accountId, false);
    } else if (cmd.action === 'logout') {
      await stopSession(cmd.accountId, true);
    } else if (cmd.action === 'send_test' && cmd.phone && cmd.text) {
      await sendTextMessage(cmd.accountId, cmd.phone, cmd.text);
    }
  }).catch((err) => {
    logger.warn({ err }, 'Redis command subscription unavailable; relying on Postgres bridge polling');
  });

  startBroadcastWorker();
  await startTaskCycleProcessor();
  startTranscriptSyncProcessor();

  // Scheduled broadcast & queued broadcast dispatcher every 3s for prompt pickup
  broadcastDispatchTimer = setInterval(() => {
    void dispatchDueScheduledBroadcasts().catch((err) => {
      logger.error({ err }, 'Broadcast dispatch tick failed');
    });
  }, 3_000);
  void dispatchDueScheduledBroadcasts().catch(() => null);

  // Postgres state bridge every 2s (fast local UX without requiring public Redis port)
  bridgeTimer = setInterval(() => {
    void syncPendingPostgresIntents().catch((err) => {
      logger.warn({ err }, 'Postgres state bridge tick error');
    });
  }, 2_000);

  const port = Number(process.env.PORT || 4001);
  healthServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'gaplink-wacrm-worker',
          uptimeSec: Math.round(process.uptime()),
          timestamp: new Date().toISOString(),
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  healthServer.listen(port, '0.0.0.0', () => {
    logger.info({ port }, 'Worker health server listening');
  });
}

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down GapLink CRM worker...');
  if (bridgeTimer) clearInterval(bridgeTimer);
  if (broadcastDispatchTimer) clearInterval(broadcastDispatchTimer);
  if (healthServer) {
    healthServer.close();
  }

  await Promise.allSettled([
    shutdownAllSessions(),
    stopBroadcastWorker(),
    stopTaskCycleProcessor(),
    Promise.resolve(stopTranscriptSyncProcessor()),
    closePubSub(),
    prisma.$disconnect(),
  ]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.warn({ reason }, 'Caught unhandled promise rejection in worker (keeping process alive)');
});
process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Caught uncaught exception in worker');
});

main().catch((err) => {
  logger.fatal({ err }, 'Fatal worker startup error');
  process.exit(1);
});
