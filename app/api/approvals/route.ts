import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function getSessionUser() {
  const cookieStore = cookies();
  const sessionCookie = cookieStore.get('gapanchor_session');
  if (!sessionCookie?.value) return null;
  try {
    return JSON.parse(sessionCookie.value);
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const user = getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const tasks = await prisma.task.findMany({
      where: {
        description: { contains: '"kind":"APPROVAL"' },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const approvals = tasks.map((t) => {
      let meta: any = {};
      try {
        meta = JSON.parse(t.description || '{}');
      } catch {}
      return {
        id: t.id,
        title: t.title,
        status:
          t.status === 'COMPLETED'
            ? 'APPROVED'
            : t.status === 'CANCELLED'
            ? 'REJECTED'
            : 'PENDING',
        category: meta.category || 'PAYMENT',
        customerEmail: meta.customerEmail || t.relatedPhone || '',
        leadName: meta.leadName || '',
        phone: meta.phone || '',
        department: meta.department || 'Training',
        course: meta.course || '',
        source: meta.source || 'Power Automate',
        details: meta.details || '',
        hasCallback: Boolean(meta.callbackUrl || process.env.POWER_AUTOMATE_PAYMENT_WEBHOOK_URL),
        createdAt: t.createdAt,
        completedAt: t.completedAt,
      };
    });

    return NextResponse.json({ success: true, approvals });
  } catch (err: any) {
    console.error('[API /api/approvals GET]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load approvals' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || '').trim();
    const decision = String(body?.decision || '').toUpperCase(); // APPROVE | REJECT

    if (!id || (decision !== 'APPROVE' && decision !== 'REJECT')) {
      return NextResponse.json(
        { success: false, error: 'id and decision (APPROVE | REJECT) are required' },
        { status: 400 }
      );
    }

    const existing = await prisma.task.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Approval not found' }, { status: 404 });
    }

    let meta: any = {};
    try {
      meta = JSON.parse(existing.description || '{}');
    } catch {}

    let webhookTriggered = false;
    let webhookStatus: number | null = null;

    const targetUrl = meta.callbackUrl || process.env.POWER_AUTOMATE_PAYMENT_WEBHOOK_URL || '';
    if (targetUrl) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            approvalId: existing.id,
            decision: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            customerEmail: meta.customerEmail,
            leadName: meta.leadName,
            course: meta.course,
            approvedBy: user.email || user.name || 'Master Admin',
          }),
        });
        webhookTriggered = true;
        webhookStatus = res.status;
      } catch (err) {
        console.error('[Approvals] Power Automate callback failed:', err);
      }
    }

    await prisma.task.update({
      where: { id },
      data: {
        status: decision === 'APPROVE' ? 'COMPLETED' : 'CANCELLED',
        completedAt: new Date(),
      },
    });

    return NextResponse.json({
      success: true,
      id,
      decision,
      webhookTriggered,
      webhookStatus,
    });
  } catch (err: any) {
    console.error('[API /api/approvals POST]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Approval action failed' },
      { status: 500 }
    );
  }
}
