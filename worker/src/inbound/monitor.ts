import type { BaileysEventMap, WASocket } from '@whiskeysockets/baileys';
import pino from 'pino';
import { prisma } from '../db';
import { publishInboundMessage } from '../events/redis-pubsub';
import { jidToPhone } from '../shared';
import { recordInboundActivity } from '../session/activity';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

function extractMessageText(message: NonNullable<BaileysEventMap['messages.upsert']['messages'][number]['message']>): string {
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.buttonsResponseMessage?.selectedDisplayText ||
    message.listResponseMessage?.title ||
    ''
  ).trim();
}

export class InboundMonitor {
  private readonly sock: WASocket;
  private readonly accountId: string;
  private onUpsert?: (payload: BaileysEventMap['messages.upsert']) => void;
  private onUpdate?: () => void;

  constructor(sock: WASocket, accountId: string) {
    this.sock = sock;
    this.accountId = accountId;
  }

  async init(): Promise<void> {
    recordInboundActivity(this.accountId);
  }

  start(): void {
    this.onUpsert = (payload) => {
      recordInboundActivity(this.accountId);
      void this.handleMessagesUpsert(payload).catch((err) => {
        logger.warn({ accountId: this.accountId, err }, 'Inbound message handler error');
      });
    };

    this.onUpdate = () => {
      recordInboundActivity(this.accountId);
    };

    this.sock.ev.on('messages.upsert', this.onUpsert);
    this.sock.ev.on('messages.update', this.onUpdate);
  }

  private async handleMessagesUpsert(payload: BaileysEventMap['messages.upsert']): Promise<void> {
    if (payload.type !== 'notify' && payload.type !== 'append') return;

    for (const msg of payload.messages) {
      const remoteJid = msg.key.remoteJid ?? '';
      if (!remoteJid || remoteJid === 'status@broadcast') continue;
      if (!msg.message) continue;

      const body = extractMessageText(msg.message);
      if (!body) continue;

      const phone = jidToPhone(remoteJid);
      const direction = msg.key.fromMe ? 'OUTBOUND' : 'INBOUND';

      await prisma.whatsAppMessageLog.create({
        data: {
          accountId: this.accountId,
          direction,
          remoteJid,
          phone: phone || remoteJid,
          pushName: msg.pushName ?? null,
          body,
          whatsappMsgId: msg.key.id ?? null,
          status: direction === 'OUTBOUND' ? 'SENT' : 'RECEIVED',
        },
      });

      if (direction === 'INBOUND') {
        await publishInboundMessage({
          accountId: this.accountId,
          phone: phone || remoteJid,
          pushName: msg.pushName ?? null,
          body,
          whatsappMsgId: msg.key.id ?? null,
        });
      }
    }
  }

  async close(): Promise<void> {
    if (this.onUpsert) {
      this.sock.ev.off('messages.upsert', this.onUpsert);
      this.onUpsert = undefined;
    }
    if (this.onUpdate) {
      this.sock.ev.off('messages.update', this.onUpdate);
      this.onUpdate = undefined;
    }
  }
}
