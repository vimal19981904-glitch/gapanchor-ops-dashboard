import { type Chat, type Contact, type WAMessage, type WASocket, proto } from '@whiskeysockets/baileys';
import pino from 'pino';
import { prisma } from '../db';
import { publishInboundMessage } from '../events/redis-pubsub';
import { recordInboundActivity } from '../session/activity';
import { jidToPhone } from '../shared';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });

type ExtractedContent = {
  body: string;
  mediaType: string | null;
};

function isIgnoredJid(jid: string | null | undefined): boolean {
  if (!jid) return true;
  if (jid === 'status@broadcast') return true;
  if (jid.endsWith('@broadcast')) return true;
  if (jid.endsWith('@newsletter')) return true;
  return false;
}

function unwrapMessagePayload(message?: proto.IMessage | null): proto.IMessage | null {
  if (!message) return null;
  let current: proto.IMessage = message;

  for (let depth = 0; depth < 4; depth += 1) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
      continue;
    }
    if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
      continue;
    }
    if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
      continue;
    }
    if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message;
      continue;
    }
    if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
      continue;
    }
    if (current.editedMessage?.message) {
      current = current.editedMessage.message;
      continue;
    }
    break;
  }

  return current;
}

function extractMessageContent(msg: WAMessage): ExtractedContent | null {
  const payload = unwrapMessagePayload(msg.message);
  if (!payload) {
    if (msg.messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_VOICE) {
      return { body: '[Missed Voice Call]', mediaType: 'call' };
    }
    if (msg.messageStubType === proto.WebMessageInfo.StubType.CALL_MISSED_VIDEO) {
      return { body: '[Missed Video Call]', mediaType: 'call' };
    }
    return null;
  }

  if (payload.conversation) {
    return { body: payload.conversation, mediaType: 'text' };
  }
  if (payload.extendedTextMessage?.text) {
    return { body: payload.extendedTextMessage.text, mediaType: 'text' };
  }
  if (payload.imageMessage) {
    const caption = payload.imageMessage.caption?.trim();
    return {
      body: caption ? `[Image] ${caption}` : '[Image]',
      mediaType: 'image',
    };
  }
  if (payload.videoMessage) {
    const caption = payload.videoMessage.caption?.trim();
    return {
      body: caption ? `[Video] ${caption}` : '[Video]',
      mediaType: 'video',
    };
  }
  if (payload.audioMessage) {
    return {
      body: payload.audioMessage.ptt ? '[Voice Note]' : '[Audio]',
      mediaType: 'audio',
    };
  }
  if (payload.documentMessage) {
    const fileName = payload.documentMessage.fileName?.trim() || 'Document';
    const caption = payload.documentMessage.caption?.trim();
    return {
      body: caption ? `[Document: ${fileName}] ${caption}` : `[Document: ${fileName}]`,
      mediaType: 'document',
    };
  }
  if (payload.stickerMessage) {
    return { body: '[Sticker]', mediaType: 'sticker' };
  }
  if (payload.contactMessage) {
    const name = payload.contactMessage.displayName?.trim();
    return {
      body: name ? `[Contact: ${name}]` : '[Contact Card]',
      mediaType: 'contact',
    };
  }
  if (payload.contactsArrayMessage) {
    return {
      body: `[${payload.contactsArrayMessage.contacts?.length ?? 2} Contacts]`,
      mediaType: 'contact',
    };
  }
  if (payload.locationMessage || payload.liveLocationMessage) {
    const name = payload.locationMessage?.name || payload.locationMessage?.address || '';
    return {
      body: name ? `[Location: ${name}]` : '[Location Shared]',
      mediaType: 'location',
    };
  }
  if (payload.pollCreationMessage || payload.pollCreationMessageV3) {
    const pollName =
      payload.pollCreationMessage?.name || payload.pollCreationMessageV3?.name || 'Poll';
    return { body: `[Poll: ${pollName}]`, mediaType: 'poll' };
  }
  if (payload.buttonsResponseMessage?.selectedDisplayText) {
    return { body: payload.buttonsResponseMessage.selectedDisplayText, mediaType: 'text' };
  }
  if (payload.listResponseMessage?.title) {
    return { body: payload.listResponseMessage.title, mediaType: 'text' };
  }
  if (payload.templateButtonReplyMessage?.selectedDisplayText) {
    return { body: payload.templateButtonReplyMessage.selectedDisplayText, mediaType: 'text' };
  }

  // Skip internal protocol/reaction/key distribution nodes so CRM stays clean
  return null;
}

function toMessageDate(rawTs: unknown): Date {
  if (rawTs == null) return new Date();
  let numeric = 0;

  if (typeof rawTs === 'number') {
    numeric = rawTs;
  } else if (typeof rawTs === 'bigint') {
    numeric = Number(rawTs);
  } else if (typeof rawTs === 'string') {
    numeric = Number(rawTs);
  } else if (typeof rawTs === 'object' && rawTs !== null) {
    const maybeLong = rawTs as { toNumber?: () => number; low?: number };
    if (typeof maybeLong.toNumber === 'function') {
      numeric = maybeLong.toNumber();
    } else if (typeof maybeLong.low === 'number') {
      numeric = maybeLong.low;
    }
  }

  if (!Number.isFinite(numeric) || numeric <= 0) {
    return new Date();
  }
  // WhatsApp protobuf timestamps are Unix seconds; convert to ms
  const ms = numeric < 1e12 ? numeric * 1000 : numeric;
  return new Date(ms);
}

export class InboundMonitor {
  private readonly sock: WASocket;
  private readonly accountId: string;
  private allowedNumbers: Set<string> = new Set();
  private readonly contactNames = new Map<string, string>();
  private started = false;

  constructor(sock: WASocket, accountId: string) {
    this.sock = sock;
    this.accountId = accountId;
  }

  async init(): Promise<void> {
    const account = await prisma.whatsAppAccount.findUnique({
      where: { id: this.accountId },
      select: { allowedNumbers: true },
    });

    if (account?.allowedNumbers?.length) {
      this.allowedNumbers = new Set(account.allowedNumbers.map((n) => n.replace(/\D/g, '')));
    }

    // Seed in-memory contact name cache from existing CRM chat records
    const existingChats = await prisma.whatsAppChat.findMany({
      where: { accountId: this.accountId, name: { not: null } },
      select: { remoteJid: true, name: true },
    });
    for (const chat of existingChats) {
      if (chat.name) {
        this.contactNames.set(chat.remoteJid, chat.name);
      }
    }
  }

  private rememberContacts(contacts: Partial<Contact>[]): void {
    for (const c of contacts) {
      const jid = c.id;
      if (!jid || isIgnoredJid(jid)) continue;
      const bestName = c.name?.trim() || c.notify?.trim() || c.verifiedName?.trim();
      if (bestName) {
        this.contactNames.set(jid, bestName);
      }
    }
  }

  private resolveChatName(jid: string, fallbackPushName?: string | null): string | null {
    return this.contactNames.get(jid) || fallbackPushName?.trim() || null;
  }

  private async upsertChatsBatch(
    chats: Array<{
      remoteJid: string;
      phone: string;
      name?: string | null;
      isGroup: boolean;
      lastMessage?: string | null;
      lastMessageAt?: Date;
      unreadCount?: number;
    }>,
  ): Promise<void> {
    const BATCH_SIZE = 15;
    for (let i = 0; i < chats.length; i += BATCH_SIZE) {
      const slice = chats.slice(i, i + BATCH_SIZE);
      await Promise.all(
        slice.map((chat) =>
          prisma.whatsAppChat
            .upsert({
              where: {
                accountId_remoteJid: {
                  accountId: this.accountId,
                  remoteJid: chat.remoteJid,
                },
              },
              update: {
                ...(chat.name ? { name: chat.name } : {}),
                ...(chat.lastMessage ? { lastMessage: chat.lastMessage.slice(0, 500) } : {}),
                ...(chat.lastMessageAt ? { lastMessageAt: chat.lastMessageAt } : {}),
                ...(typeof chat.unreadCount === 'number' ? { unreadCount: chat.unreadCount } : {}),
              },
              create: {
                accountId: this.accountId,
                remoteJid: chat.remoteJid,
                phone: chat.phone,
                name: chat.name || null,
                isGroup: chat.isGroup,
                lastMessage: chat.lastMessage ? chat.lastMessage.slice(0, 500) : null,
                lastMessageAt: chat.lastMessageAt ?? new Date(),
                unreadCount: typeof chat.unreadCount === 'number' ? chat.unreadCount : 0,
              },
            })
            .catch((err) => {
              logger.warn({ accountId: this.accountId, remoteJid: chat.remoteJid, err }, 'Failed upserting WA chat');
            }),
        ),
      );
    }
  }

  private async handleHistorySync(payload: {
    chats: Chat[];
    contacts: Contact[];
    messages: WAMessage[];
    isLatest?: boolean;
    syncType?: proto.HistorySync.HistorySyncType;
  }): Promise<void> {
    this.rememberContacts(payload.contacts || []);

    const chatSummaryMap = new Map<
      string,
      {
        remoteJid: string;
        phone: string;
        name: string | null;
        isGroup: boolean;
        lastMessage: string | null;
        lastMessageAt: Date;
        unreadCount: number;
      }
    >();

    for (const chat of payload.chats || []) {
      const jid = chat.id;
      if (!jid || isIgnoredJid(jid)) continue;
      const phone = jidToPhone(jid);
      if (!phone) continue;

      const chatName =
        chat.name?.trim() || chat.displayName?.trim() || this.contactNames.get(jid) || null;
      if (chatName) {
        this.contactNames.set(jid, chatName);
      }

      chatSummaryMap.set(jid, {
        remoteJid: jid,
        phone,
        name: chatName,
        isGroup: jid.endsWith('@g.us'),
        lastMessage: null,
        lastMessageAt: toMessageDate(chat.conversationTimestamp || chat.lastMessageRecvTimestamp),
        unreadCount: Math.max(0, Number(chat.unreadCount ?? 0)),
      });
    }

    const logRows: Array<{
      accountId: string;
      direction: string;
      remoteJid: string;
      phone: string;
      pushName: string | null;
      mediaType: string | null;
      body: string;
      whatsappMsgId: string | null;
      status: string;
      messageTimestamp: Date;
    }> = [];

    for (const msg of payload.messages || []) {
      const remoteJid = msg.key?.remoteJid;
      if (!remoteJid || isIgnoredJid(remoteJid)) continue;
      const extracted = extractMessageContent(msg);
      if (!extracted) continue;

      const phone = jidToPhone(remoteJid);
      if (!phone) continue;

      const isFromMe = Boolean(msg.key?.fromMe);
      const pushName = !isFromMe ? msg.pushName?.trim() || null : null;
      if (pushName && !remoteJid.endsWith('@g.us') && !this.contactNames.has(remoteJid)) {
        this.contactNames.set(remoteJid, pushName);
      }

      const messageTimestamp = toMessageDate(msg.messageTimestamp);

      logRows.push({
        accountId: this.accountId,
        direction: isFromMe ? 'OUTBOUND' : 'INBOUND',
        remoteJid,
        phone,
        pushName: pushName || this.resolveChatName(remoteJid, null),
        mediaType: extracted.mediaType,
        body: extracted.body,
        whatsappMsgId: msg.key?.id ?? null,
        status: isFromMe ? 'SENT' : 'RECEIVED',
        messageTimestamp,
      });

      const existing = chatSummaryMap.get(remoteJid);
      if (!existing) {
        chatSummaryMap.set(remoteJid, {
          remoteJid,
          phone,
          name: this.resolveChatName(remoteJid, pushName),
          isGroup: remoteJid.endsWith('@g.us'),
          lastMessage: extracted.body,
          lastMessageAt: messageTimestamp,
          unreadCount: 0,
        });
      } else if (!existing.lastMessage || messageTimestamp >= existing.lastMessageAt) {
        existing.lastMessage = extracted.body;
        existing.lastMessageAt = messageTimestamp;
        if (!existing.name) {
          existing.name = this.resolveChatName(remoteJid, pushName);
        }
      }
    }

    if (chatSummaryMap.size > 0) {
      await this.upsertChatsBatch(Array.from(chatSummaryMap.values()));
    }

    const LOG_CHUNK = 100;
    for (let i = 0; i < logRows.length; i += LOG_CHUNK) {
      const slice = logRows.slice(i, i + LOG_CHUNK);
      await prisma.whatsAppMessageLog
        .createMany({
          data: slice,
          skipDuplicates: true,
        })
        .catch((err) => {
          logger.warn({ accountId: this.accountId, err }, 'Failed inserting synced WA messages batch');
        });
    }

    logger.info(
      {
        accountId: this.accountId,
        syncType: payload.syncType,
        chatsSynced: chatSummaryMap.size,
        messagesSynced: logRows.length,
        isLatest: payload.isLatest,
      },
      'Processed WhatsApp history sync batch',
    );
  }

  private async handleLiveMessages(messages: WAMessage[], type: string): Promise<void> {
    for (const msg of messages) {
      const remoteJid = msg.key?.remoteJid;
      if (!remoteJid || isIgnoredJid(remoteJid)) continue;

      const phone = jidToPhone(remoteJid);
      if (!phone) continue;

      const extracted = extractMessageContent(msg);
      if (!extracted) continue;

      const isFromMe = Boolean(msg.key?.fromMe);
      const pushName = !isFromMe ? msg.pushName?.trim() || null : null;
      if (pushName && !remoteJid.endsWith('@g.us')) {
        this.contactNames.set(remoteJid, pushName);
      }

      const resolvedName = this.resolveChatName(remoteJid, pushName);
      const messageTimestamp = toMessageDate(msg.messageTimestamp);
      const whatsappMsgId = msg.key?.id ?? null;

      if (!isFromMe) {
        recordInboundActivity(this.accountId);
      }

      const direction = isFromMe ? 'OUTBOUND' : 'INBOUND';
      const status = isFromMe ? 'SENT' : 'RECEIVED';

      // Upsert conversation thread so inbox list stays sorted & up to date
      const existingChat = await prisma.whatsAppChat.findUnique({
        where: {
          accountId_remoteJid: {
            accountId: this.accountId,
            remoteJid,
          },
        },
        select: { unreadCount: true, lastMessageAt: true },
      });

      const nextUnread =
        !isFromMe && type === 'notify'
          ? (existingChat?.unreadCount ?? 0) + 1
          : isFromMe
            ? 0
            : (existingChat?.unreadCount ?? 0);

      await prisma.whatsAppChat
        .upsert({
          where: {
            accountId_remoteJid: {
              accountId: this.accountId,
              remoteJid,
            },
          },
          update: {
            ...(resolvedName ? { name: resolvedName } : {}),
            ...(existingChat == null || messageTimestamp >= existingChat.lastMessageAt
              ? {
                  lastMessage: extracted.body.slice(0, 500),
                  lastMessageAt: messageTimestamp,
                }
              : {}),
            unreadCount: nextUnread,
          },
          create: {
            accountId: this.accountId,
            remoteJid,
            phone,
            name: resolvedName,
            isGroup: remoteJid.endsWith('@g.us'),
            lastMessage: extracted.body.slice(0, 500),
            lastMessageAt: messageTimestamp,
            unreadCount: nextUnread,
          },
        })
        .catch((err) => {
          logger.warn({ accountId: this.accountId, remoteJid, err }, 'Failed upserting live WA chat');
        });

      // Deduplicate by (accountId, whatsappMsgId) when msg ID is present
      if (whatsappMsgId) {
        await prisma.whatsAppMessageLog
          .upsert({
            where: {
              accountId_whatsappMsgId: {
                accountId: this.accountId,
                whatsappMsgId,
              },
            },
            update: {
              body: extracted.body,
              mediaType: extracted.mediaType,
              status,
            },
            create: {
              accountId: this.accountId,
              direction,
              remoteJid,
              phone,
              pushName: resolvedName,
              mediaType: extracted.mediaType,
              body: extracted.body,
              whatsappMsgId,
              status,
              messageTimestamp,
            },
          })
          .catch((err) => {
            logger.warn({ accountId: this.accountId, whatsappMsgId, err }, 'Failed upserting WA message');
          });
      } else {
        await prisma.whatsAppMessageLog.create({
          data: {
            accountId: this.accountId,
            direction,
            remoteJid,
            phone,
            pushName: resolvedName,
            mediaType: extracted.mediaType,
            body: extracted.body,
            whatsappMsgId: null,
            status,
            messageTimestamp,
          },
        });
      }

      if (!isFromMe && type === 'notify') {
        if (this.allowedNumbers.size === 0 || this.allowedNumbers.has(phone)) {
          await publishInboundMessage({
            accountId: this.accountId,
            phone,
            pushName: resolvedName,
            body: extracted.body,
            whatsappMsgId,
          });
        }
      }
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this.sock.ev.on('contacts.upsert', (contacts) => {
      this.rememberContacts(contacts);
      const chatUpdates = contacts
        .filter((c) => c.id && !isIgnoredJid(c.id))
        .map((c) => {
          const jid = c.id!;
          const name = this.resolveChatName(jid, null);
          return name
            ? {
                remoteJid: jid,
                phone: jidToPhone(jid),
                name,
                isGroup: jid.endsWith('@g.us'),
              }
            : null;
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item && item.phone));

      if (chatUpdates.length > 0) {
        void this.upsertChatsBatch(chatUpdates).catch((err) => {
          logger.warn({ accountId: this.accountId, err }, 'contacts.upsert batch failed');
        });
      }
    });

    this.sock.ev.on('contacts.update', (updates) => {
      this.rememberContacts(updates);
    });

    this.sock.ev.on('chats.upsert', (chats) => {
      const normalized = chats
        .filter((chat) => chat.id && !isIgnoredJid(chat.id))
        .map((chat) => {
          const jid = chat.id!;
          const name = chat.name?.trim() || chat.displayName?.trim() || this.contactNames.get(jid) || null;
          if (name) this.contactNames.set(jid, name);
          return {
            remoteJid: jid,
            phone: jidToPhone(jid),
            name,
            isGroup: jid.endsWith('@g.us'),
            lastMessageAt: toMessageDate(chat.conversationTimestamp || chat.lastMessageRecvTimestamp),
            unreadCount: typeof chat.unreadCount === 'number' ? Math.max(0, chat.unreadCount) : undefined,
          };
        })
        .filter((item) => Boolean(item.phone));

      if (normalized.length > 0) {
        void this.upsertChatsBatch(normalized).catch((err) => {
          logger.warn({ accountId: this.accountId, err }, 'chats.upsert batch failed');
        });
      }
    });

    this.sock.ev.on('messaging-history.set', (payload) => {
      void this.handleHistorySync(payload).catch((err) => {
        logger.error({ accountId: this.accountId, err }, 'messaging-history.set handler failed');
      });
    });

    this.sock.ev.on('messages.upsert', ({ messages, type }) => {
      void this.handleLiveMessages(messages, type).catch((err) => {
        logger.error({ accountId: this.accountId, err }, 'Inbound monitor error');
      });
    });

    logger.info({ accountId: this.accountId }, 'Inbound monitor + history sync active');
  }

  async close(): Promise<void> {
    this.started = false;
  }
}
