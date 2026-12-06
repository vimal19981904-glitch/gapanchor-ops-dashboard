import type IORedis from 'ioredis';
import pino from 'pino';
import { createRedisClient, REDIS_CHANNELS } from '../shared';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

let pubClient: IORedis | null = null;
let subClient: IORedis | null = null;

function getPub(): IORedis {
  if (!pubClient) {
    pubClient = createRedisClient('pub');
  }
  return pubClient;
}

export interface SessionCommandPayload {
  action: 'start' | 'stop' | 'logout' | 'send_test';
  accountId: string;
  phone?: string;
  text?: string;
  messageLogId?: string;
}

export async function publishQr(accountId: string, qr: string): Promise<void> {
  try {
    const pub = getPub();
    await pub.set(`wacrm:qr:${accountId}`, qr, 'EX', 120);
    await pub.publish(
      REDIS_CHANNELS.QR,
      JSON.stringify({ accountId, qr, ts: Date.now() }),
    );
  } catch (err) {
    logger.warn({ accountId, err }, 'Failed to publish QR to Redis');
  }
}

export async function publishConnected(
  accountId: string,
  phone: string,
  displayName: string,
): Promise<void> {
  try {
    const pub = getPub();
    await pub.del(`wacrm:qr:${accountId}`);
    await pub.publish(
      REDIS_CHANNELS.CONNECTED,
      JSON.stringify({ accountId, phone, displayName, ts: Date.now() }),
    );
  } catch (err) {
    logger.warn({ accountId, err }, 'Failed to publish connected event to Redis');
  }
}

export async function publishDisconnected(accountId: string, reason: string): Promise<void> {
  try {
    const pub = getPub();
    await pub.publish(
      REDIS_CHANNELS.DISCONNECTED,
      JSON.stringify({ accountId, reason, ts: Date.now() }),
    );
  } catch (err) {
    logger.warn({ accountId, err }, 'Failed to publish disconnected event to Redis');
  }
}

export async function publishInboundMessage(payload: {
  accountId: string;
  phone: string;
  pushName?: string | null;
  body: string;
  whatsappMsgId?: string | null;
}): Promise<void> {
  try {
    const pub = getPub();
    await pub.publish(
      REDIS_CHANNELS.INBOUND_MESSAGE,
      JSON.stringify({ ...payload, ts: Date.now() }),
    );
  } catch (err) {
    logger.warn({ accountId: payload.accountId, err }, 'Failed to publish inbound message to Redis');
  }
}

export async function subscribeSessionCommands(
  handler: (cmd: SessionCommandPayload) => Promise<void>,
): Promise<void> {
  if (!subClient) {
    subClient = createRedisClient('sub');
  }
  await subClient.subscribe(REDIS_CHANNELS.SESSION_CMD);
  subClient.on('message', (channel, message) => {
    if (channel !== REDIS_CHANNELS.SESSION_CMD) return;
    try {
      const parsed = JSON.parse(message) as SessionCommandPayload;
      if (parsed?.accountId && parsed?.action) {
        void handler(parsed).catch((err) =>
          logger.error({ parsed, err }, 'Session command handler error'),
        );
      }
    } catch (err) {
      logger.warn({ message, err }, 'Invalid session command payload');
    }
  });
}

export async function closePubSub(): Promise<void> {
  await Promise.allSettled([
    pubClient ? pubClient.quit() : Promise.resolve(),
    subClient ? subClient.quit() : Promise.resolve(),
  ]);
  pubClient = null;
  subClient = null;
}
