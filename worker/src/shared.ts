import IORedis, { type RedisOptions } from 'ioredis';

export const QUEUES = {
  BROADCAST: 'wacrm-broadcast',
  TASK_CYCLE: 'wacrm-task-cycle',
} as const;

export const REDIS_CHANNELS = {
  QR: 'wacrm:qr',
  CONNECTED: 'wacrm:connected',
  DISCONNECTED: 'wacrm:disconnected',
  INBOUND_MESSAGE: 'wacrm:inbound',
  SESSION_CMD: 'wacrm:session-cmd',
} as const;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function jidToPhone(jid: string): string {
  if (!jid) return '';
  const clean = jid.split('@')[0]?.split(':')[0] ?? '';
  return clean.replace(/\D/g, '');
}

export function phoneToJid(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `${digits}@s.whatsapp.net`;
}

export function getRedisUrl(): string {
  return process.env.REDIS_URL || 'redis://127.0.0.1:6379';
}

export function createRedisClient(name = 'worker'): IORedis {
  const url = getRedisUrl();
  const options: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy(times) {
      return Math.min(times * 500, 10_000);
    },
  };

  if (url.startsWith('rediss://')) {
    options.tls = { rejectUnauthorized: false };
  }

  const client = new IORedis(url, options);
  client.on('error', (err) => {
    console.error(`[Redis:${name}] connection error:`, err.message);
  });
  return client;
}
