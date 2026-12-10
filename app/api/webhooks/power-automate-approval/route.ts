import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Webhook called by Power Automate (instead of Microsoft "Start and wait for an approval")
 * to create a Payment Approval card inside the CRM /approvals hub.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const customerEmail = String(body?.customerEmail || body?.email || '').trim();
    const leadName = String(body?.leadName || body?.name || customerEmail || 'Candidate').trim();
    const course = String(body?.course || body?.keyword || 'Manhattan Active WMS').trim();
    const callbackUrl = String(body?.callbackUrl || process.env.POWER_AUTOMATE_PAYMENT_WEBHOOK_URL || '').trim();
    const category = String(body?.category || 'PAYMENT').toUpperCase(); // PAYMENT | AI_AGENT
    const emailSubject = String(body?.emailSubject || '').trim();
    const emailBody = String(body?.emailBody || '').trim();

    if (!customerEmail && category === 'PAYMENT') {
      return NextResponse.json(
        { success: false, error: 'customerEmail is required' },
        { status: 400 }
      );
    }

    const defaultDetails = [
      `Send payment email to ${customerEmail} for ${course}.`,
      emailSubject ? `Subject: ${emailSubject}` : '',
      emailBody ? `Inquiry: ${emailBody.slice(0, 180)}` : '',
    ]
      .filter(Boolean)
      .join(' • ');

    const meta = {
      kind: 'APPROVAL',
      category,
      customerEmail,
      leadName,
      course,
      emailSubject: emailSubject || null,
      callbackUrl: callbackUrl || null,
      source: body?.source || 'Power Automate',
      details: body?.details || defaultDetails,
    };

    const task = await prisma.task.create({
      data: {
        title:
          body?.title ||
          (category === 'PAYMENT'
            ? `Send Payment Email — ${course}`
            : `AI Agent Action Approval`),
        description: JSON.stringify(meta),
        status: 'OPEN',
        priority: 'HIGH',
        assignedToName: 'Master Admin',
        relatedPhone: customerEmail || null,
      },
    });

    return NextResponse.json({
      success: true,
      approvalId: task.id,
      status: 'PENDING',
    });
  } catch (err: any) {
    console.error('[API /api/webhooks/power-automate-approval]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create approval' },
      { status: 500 }
    );
  }
}
