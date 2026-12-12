import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { processEmailFollowUpApprovalDecision } from '@/lib/email-agent/draft-engine';

export const dynamic = 'force-dynamic';

async function withDbRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || '');
      const isTransient =
        err?.code === 'P1001' ||
        err?.code === 'P1002' ||
        err?.code === 'P1017' ||
        /can't reach database|connection|timed out|econnreset|socket/i.test(msg);
      if (!isTransient || i === retries) throw err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr;
}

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

    const tasks = await withDbRetry(() =>
      prisma.task.findMany({
        where: {
          description: { contains: '"kind":"APPROVAL"' },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    );

    // Enrich missing leadName/phone from Enquiry table by email
    const emailsToLookup = Array.from(
      new Set(
        tasks
          .map((t) => {
            try {
              const m = JSON.parse(t.description || '{}');
              return m.customerEmail || t.relatedPhone || '';
            } catch {
              return t.relatedPhone || '';
            }
          })
          .filter(Boolean)
      )
    );

    const enquiryMap = new Map<string, { participantName: string; phone: string; serviceType: string | null }>();
    if (emailsToLookup.length > 0) {
      const matchedEnquiries = await withDbRetry(() =>
        prisma.enquiry.findMany({
          where: { email: { in: emailsToLookup } },
          select: { email: true, participantName: true, phone: true, serviceType: true },
          orderBy: { messageTimestamp: 'desc' },
        })
      );
      for (const e of matchedEnquiries) {
        if (e.email && !enquiryMap.has(e.email.toLowerCase())) {
          enquiryMap.set(e.email.toLowerCase(), {
            participantName: e.participantName,
            phone: e.phone,
            serviceType: e.serviceType,
          });
        }
      }
    }

    const approvals = tasks.map((t) => {
      let meta: any = {};
      try {
        meta = JSON.parse(t.description || '{}');
      } catch {}
      const email = meta.customerEmail || t.relatedPhone || '';
      const enq = email ? enquiryMap.get(email.toLowerCase()) : undefined;
      const resolvedName =
        meta.leadName && meta.leadName !== email
          ? meta.leadName
          : enq?.participantName || meta.leadName || 'Lead';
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
        customerEmail: email,
        leadName: resolvedName,
        phone: meta.phone || enq?.phone || '',
        department: meta.department || enq?.serviceType || 'Training',
        course: meta.course || '',
        source: meta.source || 'Power Automate',
        details: meta.details || '',
        hasCallback: Boolean(!meta.skipWebhook && (meta.callbackUrl || process.env.POWER_AUTOMATE_PAYMENT_WEBHOOK_URL)),
        subKind: meta.subKind || null,
        emailDraftId: meta.emailDraftId || null,
        recipientEmail: meta.recipientEmail || null,
        recipientName: meta.recipientName || null,
        subject: meta.subject || null,
        emailBody: meta.emailBody || null,
        relatedTasks: Array.isArray(meta.relatedTasks) ? meta.relatedTasks : null,
        sourceEmailRefs: Array.isArray(meta.sourceEmailRefs) ? meta.sourceEmailRefs : null,
        emailSendStatus: meta.emailSendStatus || null,
        approvedBy: meta.approvedBy || null,
        sentAt: meta.sentAt || null,
        graphMessageId: meta.graphMessageId || null,
        sendError: meta.sendError || null,
        requiresReconsent: Boolean(meta.requiresReconsent),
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
    const decision = String(body?.decision || '').toUpperCase(); // APPROVE | REJECT | RETRY_SEND

    if (!id || (decision !== 'APPROVE' && decision !== 'REJECT' && decision !== 'RETRY_SEND')) {
      return NextResponse.json(
        { success: false, error: 'id and decision (APPROVE | REJECT | RETRY_SEND) are required' },
        { status: 400 }
      );
    }

    const existing = await withDbRetry(() => prisma.task.findUnique({ where: { id } }));
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Approval not found' }, { status: 404 });
    }

    let meta: any = {};
    try {
      meta = JSON.parse(existing.description || '{}');
    } catch {}

    // Route Email Intelligence follow-up drafts through Microsoft 365 Outlook Graph sendMail
    if (meta.subKind === 'EMAIL_FOLLOWUP') {
      const emailOutcome = await processEmailFollowUpApprovalDecision({
        approvalTaskId: existing.id,
        decision: decision as 'APPROVE' | 'REJECT' | 'RETRY_SEND',
        actorName: user.name || user.email || 'Master Admin',
      });

      return NextResponse.json({
        success: true,
        id,
        decision,
        webhookTriggered: false,
        webhookStatus: null,
        emailFollowUp: emailOutcome,
      });
    }

    if (decision === 'RETRY_SEND') {
      return NextResponse.json(
        { success: false, error: 'Retry send applies only to Email Intelligence drafts.' },
        { status: 400 }
      );
    }

    let webhookTriggered = false;
    let webhookStatus: number | null = null;

    const targetUrl = meta.skipWebhook
      ? ''
      : meta.callbackUrl || process.env.POWER_AUTOMATE_PAYMENT_WEBHOOK_URL || '';
    if (targetUrl) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(6000),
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

    await withDbRetry(() =>
      prisma.task.update({
        where: { id },
        data: {
          status: decision === 'APPROVE' ? 'COMPLETED' : 'CANCELLED',
          completedAt: new Date(),
        },
      })
    );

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
