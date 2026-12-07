import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { maskEnquiriesForDemo } from '@/lib/demoDataMasker';
import { normalizePhoneDigits, rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = requireModuleAccess('broadcasts', req);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(req.url);
    const includeLeads = searchParams.get('includeLeads') === 'true';
    const isDemo = Boolean(auth.user.isDemo || auth.user.role === 'DEMO');

    const [broadcasts, accounts] = await Promise.all([
      prisma.broadcast.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          account: {
            select: { id: true, label: true, phoneNumber: true, displayName: true, status: true },
          },
          activities: {
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
          _count: {
            select: { recipients: true },
          },
        },
        take: 60,
      }),
      prisma.whatsAppAccount.findMany({
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, label: true, phoneNumber: true, displayName: true, status: true },
      }),
    ]);

    let leads: Array<{
      id: string;
      participantName: string;
      phone: string;
      topic: string;
      serviceType: string | null;
      contactStatus: string;
    }> = [];

    if (includeLeads) {
      const rawLeads = await prisma.enquiry.findMany({
        orderBy: { messageTimestamp: 'desc' },
        take: 1000,
        select: {
          id: true,
          participantName: true,
          phone: true,
          topic: true,
          serviceType: true,
          contactStatus: true,
          leadQuality: true,
        },
      });
      const processed = isDemo ? maskEnquiriesForDemo(rawLeads as never[]) : rawLeads;
      leads = processed
        .filter((l: { phone?: string | null }) => Boolean(l.phone && normalizePhoneDigits(String(l.phone)).length >= 7))
        .map((l: { id: string; participantName: string; phone: string; topic: string; serviceType?: string | null; contactStatus: string }) => ({
          id: l.id,
          participantName: l.participantName,
          phone: l.phone,
          topic: l.topic,
          serviceType: l.serviceType ?? null,
          contactStatus: l.contactStatus,
        }));
    }

    return NextResponse.json({
      success: true,
      broadcasts,
      accounts,
      leads,
      isDemo,
    });
  } catch (err) {
    console.error('[GET /api/broadcasts]', err);
    return NextResponse.json({ success: false, error: 'Failed to load broadcasts' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = requireModuleAccess('broadcasts', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'WhatsApp broadcast creation');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const accountId = String(body?.accountId || '').trim();
    const name = String(body?.name || '').trim();
    const message = String(body?.message || '').trim();
    const launchNow = Boolean(body?.launchNow);
    const delayMs = Math.min(180_000, Math.max(10_000, Number(body?.delayMs || 60_000)));
    const scheduledAtRaw = body?.scheduledAt ? new Date(String(body.scheduledAt)) : null;

    if (!accountId || !name || !message) {
      return NextResponse.json(
        { success: false, error: 'accountId, campaign name, and message are required' },
        { status: 400 },
      );
    }

    if (scheduledAtRaw && Number.isNaN(scheduledAtRaw.getTime())) {
      return NextResponse.json({ success: false, error: 'Invalid scheduledAt date' }, { status: 400 });
    }

    const inputRecipients = Array.isArray(body?.recipients) ? body.recipients : [];
    const seenPhones = new Set<string>();
    const cleanRecipients: Array<{ phone: string; name?: string; enquiryId?: string }> = [];

    for (const r of inputRecipients) {
      const phone = normalizePhoneDigits(String(r?.phone || ''));
      if (phone.length < 7 || seenPhones.has(phone)) continue;
      seenPhones.add(phone);
      cleanRecipients.push({
        phone,
        name: r?.name ? String(r.name).trim() : undefined,
        enquiryId: r?.enquiryId ? String(r.enquiryId).trim() : undefined,
      });
    }

    if (cleanRecipients.length === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one valid recipient phone number is required' },
        { status: 400 },
      );
    }

    const status = launchNow
      ? 'QUEUED'
      : scheduledAtRaw
        ? 'SCHEDULED'
        : 'DRAFT';

    const created = await prisma.broadcast.create({
      data: {
        accountId,
        name,
        message,
        status,
        scheduledAt: !launchNow && scheduledAtRaw ? scheduledAtRaw : null,
        delayMs,
        totalCount: cleanRecipients.length,
        createdById: auth.user.id,
        createdByName: auth.user.name,
        recipients: {
          create: cleanRecipients,
        },
        activities: {
          create: {
            action: status === 'SCHEDULED' ? 'SCHEDULED' : 'CREATED',
            details:
              status === 'QUEUED'
                ? `Queued immediately for ${cleanRecipients.length} recipients.`
                : status === 'SCHEDULED'
                  ? `Scheduled for ${scheduledAtRaw?.toISOString()} (${cleanRecipients.length} recipients).`
                  : `Saved draft for ${cleanRecipients.length} recipients.`,
          },
        },
      },
      include: {
        account: { select: { id: true, label: true, phoneNumber: true, status: true } },
        activities: true,
      },
    });

    return NextResponse.json({ success: true, broadcast: created });
  } catch (err) {
    console.error('[POST /api/broadcasts]', err);
    return NextResponse.json({ success: false, error: 'Failed to create broadcast' }, { status: 500 });
  }
}
