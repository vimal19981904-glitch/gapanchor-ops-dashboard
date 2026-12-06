import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { normalizePhoneDigits, rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

type LeadMatch = {
  id: string;
  leadCode: string | null;
  participantName: string;
  phone: string;
  status: string;
  contactStatus: string;
  topic: string;
  source: string;
};

function phoneMatchKey(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  return digits.length >= 8 ? digits.slice(-10) : digits;
}

async function backfillChatsFromLogsIfEmpty(accountIdFilter?: string): Promise<void> {
  const chatCount = await prisma.whatsAppChat.count({
    where: accountIdFilter && accountIdFilter !== 'all' ? { accountId: accountIdFilter } : undefined,
  });
  if (chatCount > 0) return;

  const recentLogs = await prisma.whatsAppMessageLog.findMany({
    where: accountIdFilter && accountIdFilter !== 'all' ? { accountId: accountIdFilter } : undefined,
    orderBy: { messageTimestamp: 'desc' },
    take: 250,
  });
  if (recentLogs.length === 0) return;

  const grouped = new Map<
    string,
    {
      accountId: string;
      remoteJid: string;
      phone: string;
      name: string | null;
      isGroup: boolean;
      lastMessage: string;
      lastMessageAt: Date;
    }
  >();

  for (const log of recentLogs) {
    const key = `${log.accountId}::${log.remoteJid}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        accountId: log.accountId,
        remoteJid: log.remoteJid,
        phone: log.phone,
        name: log.pushName || null,
        isGroup: log.remoteJid.endsWith('@g.us'),
        lastMessage: log.body.slice(0, 500),
        lastMessageAt: log.messageTimestamp,
      });
    }
  }

  for (const chat of Array.from(grouped.values())) {
    await prisma.whatsAppChat
      .upsert({
        where: {
          accountId_remoteJid: {
            accountId: chat.accountId,
            remoteJid: chat.remoteJid,
          },
        },
        update: {},
        create: {
          ...chat,
          unreadCount: 0,
        },
      })
      .catch(() => null);
  }
}

export async function GET(req: Request) {
  const auth = requireModuleAccess('whatsapp', req);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const accountId = searchParams.get('accountId') || 'all';
    const q = (searchParams.get('q') || '').trim();
    const chatId = searchParams.get('chatId') || '';
    const remoteJid = searchParams.get('remoteJid') || '';

    await backfillChatsFromLogsIfEmpty(accountId);

    const chatWhere: {
      accountId?: string;
      OR?: Array<{
        name?: { contains: string; mode: 'insensitive' };
        phone?: { contains: string };
        lastMessage?: { contains: string; mode: 'insensitive' };
      }>;
    } = {};

    if (accountId !== 'all') {
      chatWhere.accountId = accountId;
    }
    if (q) {
      chatWhere.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q.replace(/\D/g, '') || q } },
        { lastMessage: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [chats, enquiries, unreadAggregate] = await Promise.all([
      prisma.whatsAppChat.findMany({
        where: chatWhere,
        include: {
          account: {
            select: {
              id: true,
              label: true,
              phoneNumber: true,
              displayName: true,
              status: true,
            },
          },
        },
        orderBy: { lastMessageAt: 'desc' },
        take: 150,
      }),
      prisma.enquiry.findMany({
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          status: true,
          contactStatus: true,
          topic: true,
          source: true,
        },
        orderBy: { messageTimestamp: 'desc' },
        take: 1000,
      }),
      prisma.whatsAppChat.aggregate({
        where: accountId !== 'all' ? { accountId } : undefined,
        _sum: { unreadCount: true },
      }),
    ]);

    const leadByPhoneKey = new Map<string, LeadMatch>();
    for (const enq of enquiries) {
      const key = phoneMatchKey(enq.phone || '');
      if (key && !leadByPhoneKey.has(key)) {
        leadByPhoneKey.set(key, enq);
      }
    }

    const enrichedChats = chats.map((chat) => {
      const matchKey = !chat.isGroup ? phoneMatchKey(chat.phone) : '';
      return {
        ...chat,
        lead: matchKey ? leadByPhoneKey.get(matchKey) ?? null : null,
      };
    });

    let activeChat: (typeof enrichedChats)[number] | null = null;
    if (chatId) {
      activeChat = enrichedChats.find((c) => c.id === chatId) ?? null;
    } else if (remoteJid && accountId !== 'all') {
      activeChat =
        enrichedChats.find((c) => c.remoteJid === remoteJid && c.accountId === accountId) ?? null;
    }

    let messages: Array<{
      id: string;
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
      createdAt: Date;
    }> = [];

    if (activeChat) {
      messages = await prisma.whatsAppMessageLog.findMany({
        where: {
          accountId: activeChat.accountId,
          remoteJid: activeChat.remoteJid,
        },
        orderBy: { messageTimestamp: 'asc' },
        take: 250,
      });

      if (activeChat.unreadCount > 0) {
        await prisma.whatsAppChat.update({
          where: { id: activeChat.id },
          data: { unreadCount: 0 },
        });
        activeChat.unreadCount = 0;
      }
    }

    return NextResponse.json({
      success: true,
      chats: enrichedChats,
      activeChat,
      messages,
      totalUnread: unreadAggregate._sum.unreadCount ?? 0,
    });
  } catch (err: unknown) {
    console.error('[GET /api/whatsapp-inbox]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Database error' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const auth = requireModuleAccess('whatsapp', req);
  if (auth.errorResponse) return auth.errorResponse;

  const demoGuard = rejectIfDemo(auth.user, 'WhatsApp CRM Inbox actions');
  if (demoGuard) return demoGuard;

  try {
    const body = (await req.json()) as {
      action?: 'reply' | 'mark_read' | 'sync_lead';
      accountId?: string;
      chatId?: string;
      remoteJid?: string;
      phone?: string;
      text?: string;
      name?: string;
      topic?: string;
    };

    if (body.action === 'reply') {
      const accountId = body.accountId?.trim();
      const text = body.text?.trim();
      if (!accountId || !text) {
        return NextResponse.json(
          { success: false, error: 'accountId and reply text are required' },
          { status: 400 },
        );
      }

      const account = await prisma.whatsAppAccount.findUnique({ where: { id: accountId } });
      if (!account) {
        return NextResponse.json({ success: false, error: 'WhatsApp account not found' }, { status: 404 });
      }
      if (account.status !== 'CONNECTED') {
        return NextResponse.json(
          { success: false, error: 'Connect WhatsApp session first before sending replies' },
          { status: 400 },
        );
      }

      let remoteJid = body.remoteJid?.trim() || '';
      let phone = normalizePhoneDigits(body.phone || '');

      if (body.chatId && (!remoteJid || !phone)) {
        const existingChat = await prisma.whatsAppChat.findUnique({
          where: { id: body.chatId },
        });
        if (existingChat) {
          remoteJid = remoteJid || existingChat.remoteJid;
          phone = phone || existingChat.phone;
        }
      }

      if (!remoteJid && phone) {
        remoteJid = `${phone}@s.whatsapp.net`;
      }
      if (!phone && remoteJid) {
        phone = normalizePhoneDigits(remoteJid.split('@')[0]?.split(':')[0] || '');
      }

      if (!remoteJid || !phone) {
        return NextResponse.json(
          { success: false, error: 'Valid recipient chat or phone number is required' },
          { status: 400 },
        );
      }

      const now = new Date();
      const [message] = await prisma.$transaction([
        prisma.whatsAppMessageLog.create({
          data: {
            accountId,
            direction: 'OUTBOUND',
            remoteJid,
            phone,
            mediaType: 'text',
            body: text,
            status: 'QUEUED',
            messageTimestamp: now,
          },
        }),
        prisma.whatsAppChat.upsert({
          where: {
            accountId_remoteJid: {
              accountId,
              remoteJid,
            },
          },
          update: {
            lastMessage: text.slice(0, 500),
            lastMessageAt: now,
            unreadCount: 0,
          },
          create: {
            accountId,
            remoteJid,
            phone,
            isGroup: remoteJid.endsWith('@g.us'),
            lastMessage: text.slice(0, 500),
            lastMessageAt: now,
            unreadCount: 0,
          },
        }),
      ]);

      return NextResponse.json({ success: true, message });
    }

    if (body.action === 'mark_read') {
      if (!body.chatId) {
        return NextResponse.json({ success: false, error: 'chatId is required' }, { status: 400 });
      }
      await prisma.whatsAppChat.update({
        where: { id: body.chatId },
        data: { unreadCount: 0 },
      });
      return NextResponse.json({ success: true });
    }

    if (body.action === 'sync_lead') {
      const chat = body.chatId
        ? await prisma.whatsAppChat.findUnique({ where: { id: body.chatId } })
        : null;

      const phone = normalizePhoneDigits(body.phone || chat?.phone || '');
      if (!phone) {
        return NextResponse.json({ success: false, error: 'Valid contact phone is required' }, { status: 400 });
      }

      const key = phoneMatchKey(phone);
      const existingCandidates = await prisma.enquiry.findMany({
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          status: true,
          contactStatus: true,
          topic: true,
          source: true,
        },
        orderBy: { messageTimestamp: 'desc' },
        take: 1000,
      });

      const alreadyMatched = existingCandidates.find((c) => phoneMatchKey(c.phone) === key);
      if (alreadyMatched) {
        return NextResponse.json({
          success: true,
          existing: true,
          lead: alreadyMatched,
        });
      }

      const dbUser =
        auth.user.id && auth.user.id !== 'master'
          ? await prisma.user.findUnique({ where: { id: auth.user.id }, select: { id: true, name: true } })
          : null;

      const latestInbound = chat
        ? await prisma.whatsAppMessageLog.findFirst({
            where: { accountId: chat.accountId, remoteJid: chat.remoteJid },
            orderBy: { messageTimestamp: 'desc' },
          })
        : null;

      const leadCode = `GAWA-${phone.slice(-4)}-${Math.floor(100 + Math.random() * 900)}`;
      const enquiry = await prisma.enquiry.create({
        data: {
          leadCode,
          participantName: (body.name || chat?.name || `+${phone}`).trim(),
          phone: `+${phone}`,
          topic: (body.topic || 'WhatsApp CRM Inbound').trim(),
          lastMessage: (latestInbound?.body || chat?.lastMessage || '').slice(0, 500) || null,
          messageTimestamp: chat?.lastMessageAt ?? new Date(),
          status: 'Open',
          contactStatus: 'Pending',
          leadQuality: 'Unrated',
          source: 'whatsapp',
          whatsappMessageId: latestInbound?.whatsappMsgId ?? null,
          assignedToId: dbUser?.id ?? null,
          assignedToName: dbUser?.name ?? auth.user.name ?? null,
        },
      });

      return NextResponse.json({
        success: true,
        existing: false,
        lead: {
          id: enquiry.id,
          leadCode: enquiry.leadCode,
          participantName: enquiry.participantName,
          phone: enquiry.phone,
          status: enquiry.status,
          contactStatus: enquiry.contactStatus,
          topic: enquiry.topic,
          source: enquiry.source,
        },
      });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err: unknown) {
    console.error('[POST /api/whatsapp-inbox]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Action failed' },
      { status: 500 },
    );
  }
}
