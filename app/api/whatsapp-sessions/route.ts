import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { normalizePhoneDigits, rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = requireModuleAccess('whatsapp', req);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const accountId = searchParams.get('accountId');

    const rawAccounts = await prisma.whatsAppAccount.findMany({
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        label: true,
        phoneNumber: true,
        displayName: true,
        status: true,
        qrCode: true,
        sessionDataEnc: true,
        allowedNumbers: true,
        consecutiveErrors: true,
        lastConnectedAt: true,
        lastErrorAt: true,
        lastErrorMessage: true,
        isDefault: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const accounts = rawAccounts.map(({ sessionDataEnc, ...rest }) => ({
      ...rest,
      hasSavedSession: Boolean(sessionDataEnc),
    }));

    const messageWhere = accountId ? { accountId } : {};
    const messages = await prisma.whatsAppMessageLog.findMany({
      where: messageWhere,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    return NextResponse.json({
      success: true,
      accounts,
      messages,
      isDemo: Boolean(auth.user.isDemo || auth.user.role === 'DEMO'),
    });
  } catch (err) {
    console.error('[GET /api/whatsapp-sessions]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load WhatsApp accounts' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = requireModuleAccess('whatsapp', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'WhatsApp session management');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    if (action === 'create') {
      const label = String(body?.label || '').trim() || 'GapLink WhatsApp Desk';
      const existingCount = await prisma.whatsAppAccount.count();
      const allowedNumbers: string[] = Array.isArray(body?.allowedNumbers)
        ? body.allowedNumbers.map((n: string) => normalizePhoneDigits(String(n))).filter(Boolean)
        : [];

      const created = await prisma.whatsAppAccount.create({
        data: {
          label,
          allowedNumbers,
          isDefault: existingCount === 0 || Boolean(body?.isDefault),
          status: body?.autoConnect ? 'QR_PENDING' : 'DISCONNECTED',
        },
        select: {
          id: true,
          label: true,
          phoneNumber: true,
          displayName: true,
          status: true,
          qrCode: true,
          allowedNumbers: true,
          isDefault: true,
          createdAt: true,
        },
      });

      return NextResponse.json({ success: true, account: created });
    }

    const accountId = String(body?.accountId || '').trim();
    if (!accountId) {
      return NextResponse.json({ success: false, error: 'accountId is required' }, { status: 400 });
    }

    if (action === 'start') {
      const updated = await prisma.whatsAppAccount.update({
        where: { id: accountId },
        data: {
          status: 'QR_PENDING',
          qrCode: null,
          lastErrorMessage: null,
        },
        select: { id: true, status: true },
      });
      return NextResponse.json({
        success: true,
        account: updated,
        message: 'Session queued for QR/connection on Oracle worker.',
      });
    }

    if (action === 'stop') {
      const updated = await prisma.whatsAppAccount.update({
        where: { id: accountId },
        data: {
          status: 'DISCONNECTED',
          qrCode: null,
        },
        select: { id: true, status: true },
      });
      return NextResponse.json({ success: true, account: updated });
    }

    if (action === 'logout') {
      await prisma.$transaction([
        prisma.whatsAppSessionKey.deleteMany({ where: { accountId } }),
        prisma.whatsAppAccount.update({
          where: { id: accountId },
          data: {
            status: 'DISCONNECTED',
            qrCode: null,
            sessionDataEnc: null,
            phoneNumber: null,
            displayName: null,
          },
        }),
      ]);
      return NextResponse.json({ success: true, message: 'WhatsApp credentials cleared.' });
    }

    if (action === 'update') {
      const data: Record<string, unknown> = {};
      if (typeof body?.label === 'string') data.label = body.label.trim();
      if (Array.isArray(body?.allowedNumbers)) {
        data.allowedNumbers = body.allowedNumbers
          .map((n: unknown) => normalizePhoneDigits(String(n)))
          .filter(Boolean);
      }
      if (typeof body?.isDefault === 'boolean') {
        if (body.isDefault) {
          await prisma.whatsAppAccount.updateMany({ data: { isDefault: false } });
        }
        data.isDefault = body.isDefault;
      }

      const updated = await prisma.whatsAppAccount.update({
        where: { id: accountId },
        data,
        select: { id: true, label: true, allowedNumbers: true, isDefault: true },
      });
      return NextResponse.json({ success: true, account: updated });
    }

    if (action === 'send_message') {
      const phone = normalizePhoneDigits(String(body?.phone || ''));
      const text = String(body?.text || '').trim();
      if (!phone || !text) {
        return NextResponse.json(
          { success: false, error: 'Recipient phone and message text are required' },
          { status: 400 },
        );
      }

      const acc = await prisma.whatsAppAccount.findUnique({
        where: { id: accountId },
        select: { id: true, status: true },
      });
      if (!acc) {
        return NextResponse.json({ success: false, error: 'WhatsApp account not found' }, { status: 404 });
      }
      if (acc.status !== 'CONNECTED') {
        return NextResponse.json(
          { success: false, error: 'WhatsApp account must be CONNECTED before sending messages.' },
          { status: 400 },
        );
      }

      const queued = await prisma.whatsAppMessageLog.create({
        data: {
          accountId,
          direction: 'OUTBOUND',
          remoteJid: `${phone}@s.whatsapp.net`,
          phone,
          body: text,
          status: 'QUEUED',
        },
      });

      return NextResponse.json({ success: true, messageLog: queued });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/whatsapp-sessions]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to process WhatsApp session action' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = requireModuleAccess('whatsapp', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'WhatsApp account deletion');
    if (demoBlocked) return demoBlocked;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, error: 'Account id required' }, { status: 400 });
    }

    await prisma.whatsAppAccount.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/whatsapp-sessions]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete WhatsApp account' },
      { status: 500 },
    );
  }
}
