/**
 * Session Manager — one BaileysSession per WhatsApp account.
 * OpenClaw-inspired: per-account isolation, watchdog reconnect loop,
 * Redis pub/sub for QR streaming to the API/dashboard.
 */
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import { prisma } from '../db';
import { usePostgresAuthState } from './session.store';
import { publishQr, publishConnected, publishDisconnected } from '../events/redis-pubsub';
import { InboundMonitor } from '../inbound/monitor';
import { jidToPhone, phoneToJid } from '../shared';
import { getLastInboundAt, setInboundBaseline, clearInboundActivity } from './activity';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

const activeSockets = new Map<string, WASocket>();
const activeMonitors = new Map<string, InboundMonitor>();
const reconnectingAccounts = new Set<string>();
const stoppingAccounts = new Set<string>();
let watchdogTimer: NodeJS.Timeout | null = null;

const WATCHDOG_CHECK_MS = 2 * 60 * 1000;
const STALE_TIMEOUT_MS = 5 * 60 * 1000;

export async function startSession(accountId: string): Promise<void> {
  if (activeSockets.has(accountId) || reconnectingAccounts.has(accountId)) {
    logger.info({ accountId }, 'Session already active or reconnecting, skipping');
    return;
  }

  logger.info({ accountId }, 'Starting WhatsApp session');
  await prisma.whatsAppAccount.update({
    where: { id: accountId },
    data: { status: 'QR_PENDING', lastErrorMessage: null, consecutiveErrors: 0 },
  });

  const connect = async () => {
    const { state, saveCreds } = await usePostgresAuthState(accountId);
    let versionInfo = await fetchLatestWaWebVersion({}).catch(() => null);
    if (!versionInfo?.isLatest) {
      versionInfo = await fetchLatestBaileysVersion();
    }
    const { version } = versionInfo;
    logger.info({ accountId, waVersion: version, isLatest: versionInfo.isLatest }, 'Resolved WA Web version');

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(
          state.keys,
          logger as unknown as Parameters<typeof makeCacheableSignalKeyStore>[1],
        ),
      },
      printQRInTerminal: false,
      logger: logger.child({ accountId }) as unknown as Parameters<typeof makeWASocket>[0]['logger'],
      browser: ['GapLinkCRM', 'Chrome', '124.0.0'],
      markOnlineOnConnect: false,
      keepAliveIntervalMs: 30_000,
      syncFullHistory: true,
      shouldSyncHistoryMessage: () => true,
    });

    activeSockets.set(accountId, sock);

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        logger.info({ accountId }, 'QR code received, publishing to Redis');
        await prisma.whatsAppAccount.update({
          where: { id: accountId },
          data: { qrCode: qr, status: 'QR_PENDING' },
        });
        await publishQr(accountId, qr);
      }

      if (connection === 'open') {
        reconnectingAccounts.delete(accountId);
        const phone = sock.user?.id ? jidToPhone(sock.user.id) : '';
        const displayName = sock.user?.name ?? '';
        logger.info({ accountId, phone }, 'WhatsApp connected');

        try {
          await sock.sendPresenceUpdate('available');
          logger.info({ accountId }, 'Sent presence "available" on connect');
        } catch (err) {
          logger.warn({ accountId, err }, 'Failed to send presence update');
        }

        setInboundBaseline(accountId);

        const existing = await prisma.whatsAppAccount.findUnique({
          where: { id: accountId },
          select: { allowedNumbers: true },
        });
        const shouldSeedAllowlist = !existing?.allowedNumbers?.length && Boolean(phone);

        await prisma.whatsAppAccount.update({
          where: { id: accountId },
          data: {
            status: 'CONNECTED',
            phoneNumber: phone,
            displayName,
            qrCode: null,
            consecutiveErrors: 0,
            lastConnectedAt: new Date(),
            lastErrorMessage: null,
            ...(shouldSeedAllowlist ? { allowedNumbers: [phone] } : {}),
          },
        });

        await publishConnected(accountId, phone, displayName);
      }

      if (connection === 'close') {
        activeSockets.delete(accountId);
        const oldMonitor = activeMonitors.get(accountId);
        if (oldMonitor) {
          await oldMonitor.close().catch(() => null);
          activeMonitors.delete(accountId);
        }
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const reason = (DisconnectReason as any)[statusCode] ?? 'unknown';

        logger.warn({ accountId, statusCode, reason }, 'WhatsApp disconnected');

        const intentionallyStopped = stoppingAccounts.has(accountId);
        const shouldReconnect =
          !intentionallyStopped &&
          statusCode !== DisconnectReason.loggedOut &&
          statusCode !== 440;

        if (!intentionallyStopped) {
          await prisma.whatsAppAccount.update({
            where: { id: accountId },
            data: {
              status: shouldReconnect ? 'CONNECTING' : 'DISCONNECTED',
              consecutiveErrors: { increment: 1 },
              lastErrorAt: new Date(),
              lastErrorMessage: String(reason),
              ...(statusCode === DisconnectReason.loggedOut ? { qrCode: null } : {}),
            },
          });
          await publishDisconnected(accountId, String(reason));
        }

        if (shouldReconnect) {
          const backoffMs = Math.min(5000 * 2 ** (await getConsecutiveErrors(accountId)), 60000);
          logger.info({ accountId, backoffMs }, 'Reconnecting after backoff');
          reconnectingAccounts.add(accountId);
          setTimeout(
            () => void connect().finally(() => reconnectingAccounts.delete(accountId)),
            backoffMs,
          );
        }
      }
    });

    const prevMonitor = activeMonitors.get(accountId);
    if (prevMonitor) {
      await prevMonitor.close().catch(() => null);
    }
    const monitor = new InboundMonitor(sock, accountId);
    activeMonitors.set(accountId, monitor);
    await monitor.init();
    monitor.start();
  };

  await connect();
}

export async function stopSession(accountId: string, logout = false): Promise<void> {
  const sock = activeSockets.get(accountId);

  stoppingAccounts.add(accountId);
  activeSockets.delete(accountId);

  const monitor = activeMonitors.get(accountId);
  if (monitor) {
    await monitor.close().catch(() => null);
    activeMonitors.delete(accountId);
  }
  clearInboundActivity(accountId);

  if (sock) {
    if (logout) {
      await sock.logout().catch(() => null);
    } else {
      sock.end(undefined);
    }
  }

  if (logout) {
    await prisma.whatsAppSessionKey.deleteMany({ where: { accountId } });
  }

  await prisma.whatsAppAccount.update({
    where: { id: accountId },
    data: {
      status: 'DISCONNECTED',
      qrCode: null,
      ...(logout ? { sessionDataEnc: null } : {}),
    },
  });

  setTimeout(() => stoppingAccounts.delete(accountId), 5000);
  logger.info({ accountId, logout }, 'Session stopped');
}

export function getSocket(accountId: string): WASocket | undefined {
  return activeSockets.get(accountId);
}

export function isSessionManaged(accountId: string): boolean {
  return activeSockets.has(accountId) || reconnectingAccounts.has(accountId);
}

export async function sendTextMessage(
  accountId: string,
  phone: string,
  text: string,
): Promise<{ messageId: string | null }> {
  const sock = activeSockets.get(accountId);
  if (!sock) {
    throw new Error(`WhatsApp account ${accountId} is not currently connected`);
  }
  const jid = phone.includes('@') ? phone : phoneToJid(phone);
  const res = await sock.sendMessage(jid, { text });
  const messageId = res?.key?.id ?? null;

  await prisma.whatsAppMessageLog.create({
    data: {
      accountId,
      direction: 'OUTBOUND',
      remoteJid: jid,
      phone: jidToPhone(jid) || phone,
      body: text,
      whatsappMsgId: messageId,
      status: 'SENT',
    },
  });

  return { messageId };
}

async function getConsecutiveErrors(accountId: string): Promise<number> {
  const acc = await prisma.whatsAppAccount.findUnique({
    where: { id: accountId },
    select: { consecutiveErrors: true },
  });
  return acc?.consecutiveErrors ?? 0;
}

export async function resumeAllSessions(): Promise<void> {
  const accounts = await prisma.whatsAppAccount.findMany({
    where: { status: { in: ['CONNECTED', 'CONNECTING', 'QR_PENDING'] } },
    select: { id: true },
  });

  logger.info({ count: accounts.length }, 'Resuming WhatsApp sessions');
  for (const account of accounts) {
    await startSession(account.id).catch((err: unknown) => {
      logger.error({ accountId: account.id, err }, 'Failed to resume session');
    });
  }

  if (watchdogTimer) clearInterval(watchdogTimer);
  watchdogTimer = setInterval(async () => {
    try {
      const connected = await prisma.whatsAppAccount.findMany({
        where: { status: 'CONNECTED' },
        select: { id: true },
      });
      for (const acc of connected) {
        if (reconnectingAccounts.has(acc.id)) {
          logger.debug({ accountId: acc.id }, 'Watchdog: skipping — reconnect already in progress');
          continue;
        }

        const sock = activeSockets.get(acc.id);
        if (!sock) {
          logger.warn(
            { accountId: acc.id },
            'Watchdog: socket missing for CONNECTED account — reconnecting',
          );
          await startSession(acc.id).catch((err: unknown) =>
            logger.error({ accountId: acc.id, err }, 'Watchdog reconnect failed'),
          );
        } else {
          const wsClosed = Boolean(sock.ws?.isClosed || sock.ws?.isClosing);
          let heartbeatOk = !wsClosed;
          if (heartbeatOk) {
            try {
              await sock.sendPresenceUpdate('available');
            } catch {
              heartbeatOk = false;
            }
          }

          if (!heartbeatOk) {
            logger.warn(
              { accountId: acc.id, wsClosed },
              'Watchdog: unresponsive/closed socket for CONNECTED account — reconnecting',
            );
            activeSockets.delete(acc.id);
            clearInboundActivity(acc.id);
            const staleMonitor = activeMonitors.get(acc.id);
            if (staleMonitor) {
              await staleMonitor.close().catch(() => null);
              activeMonitors.delete(acc.id);
            }
            try {
              sock.end(undefined);
            } catch {
              /* ignore */
            }
            await new Promise((resolve) => setTimeout(resolve, 1500));
            await startSession(acc.id).catch((err: unknown) =>
              logger.error({ accountId: acc.id, err }, 'Watchdog socket reconnect failed'),
            );
          }
        }
      }
    } catch (err) {
      logger.error({ err }, 'Watchdog tick error');
    }
  }, WATCHDOG_CHECK_MS);
}

export async function shutdownAllSessions(): Promise<void> {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
  for (const [accountId, sock] of activeSockets.entries()) {
    stoppingAccounts.add(accountId);
    const monitor = activeMonitors.get(accountId);
    if (monitor) {
      await monitor.close().catch(() => null);
      activeMonitors.delete(accountId);
    }
    try {
      sock.end(undefined);
    } catch {
      /* ignore */
    }
  }
  activeSockets.clear();
}
