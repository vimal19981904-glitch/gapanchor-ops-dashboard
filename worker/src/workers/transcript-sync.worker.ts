import pino from 'pino';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

let pollTimer: NodeJS.Timeout | null = null;
let running = false;

async function triggerTranscriptSync(): Promise<void> {
  if (running) return;
  running = true;

  const baseUrl = (
    process.env.CRM_API_URL ||
    process.env.APP_BASE_URL ||
    'https://gapanchor-ops-dashboard-two.vercel.app'
  ).replace(/\/$/, '');

  const secret =
    process.env.WORKER_SECRET ||
    process.env.WACRM_WORKER_SECRET ||
    process.env.CRON_SECRET ||
    '';

  try {
    const res = await fetch(`${baseUrl}/api/teams/sync-transcripts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { 'x-worker-secret': secret, Authorization: `Bearer ${secret}` } : {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      logger.warn({ status: res.status, data }, '[TranscriptSyncWorker] Poll cycle reported issue');
    } else {
      logger.info({ summary: data.summary }, '[TranscriptSyncWorker] Poll cycle completed');
    }
  } catch (err) {
    logger.error({ err }, '[TranscriptSyncWorker] Failed to reach CRM sync endpoint');
  } finally {
    running = false;
  }
}

export function startTranscriptSyncProcessor(): void {
  const intervalMs = Math.max(
    60_000,
    Number(process.env.TRANSCRIPT_SYNC_INTERVAL_MS || 5 * 60 * 1000),
  );

  // Initial delayed run 20s after boot, then every 5 minutes
  setTimeout(() => {
    void triggerTranscriptSync();
  }, 20_000);

  pollTimer = setInterval(() => {
    void triggerTranscriptSync();
  }, intervalMs);

  logger.info({ intervalMs }, '[TranscriptSyncWorker] Started 5-minute Microsoft Graph transcript poller');
}

export function stopTranscriptSyncProcessor(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
