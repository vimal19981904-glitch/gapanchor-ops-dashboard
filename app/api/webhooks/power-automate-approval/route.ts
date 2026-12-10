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

    // Parse structured lead fields from emailBody if present
    const nameMatch = emailBody.match(/Name:\s*([^\r\n]+?)(?:\s+Email:|$)/i);
    const phoneMatch = emailBody.match(/Phone:\s*([^\r\n]+?)(?:\s+Service\s*Type:|$)/i);
    const serviceMatch = emailBody.match(/Service\s*Type:\s*([^\r\n]+?)(?:\s+Training\s*Type:|\s+Message:|$)/i);

    const parsedName = (nameMatch?.[1] || leadName).trim();
    const parsedPhone = (phoneMatch?.[1] || body?.phone || '').trim();
    const parsedDepartment = (serviceMatch?.[1] || body?.department || 'Training').trim();

    // Deduplicate rapid Power Automate retries (same customerEmail + course within 60s)
    const sixtySecondsAgo = new Date(Date.now() - 60 * 1000);
    const existingRecent = await prisma.task.findFirst({
      where: {
        status: 'OPEN',
        relatedPhone: customerEmail || null,
        createdAt: { gte: sixtySecondsAgo },
        description: { contains: '"kind":"APPROVAL"' },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existingRecent) {
      return NextResponse.json({
        success: true,
        approvalId: existingRecent.id,
        status: 'PENDING',
        deduplicated: true,
      });
    }

    const meta = {
      kind: 'APPROVAL',
      category,
      customerEmail,
      leadName: parsedName,
      phone: parsedPhone,
      department: parsedDepartment,
      course,
      emailSubject: emailSubject || null,
      callbackUrl: callbackUrl || null,
      source: body?.source || 'Power Automate',
      details: `${parsedName} • ${parsedPhone || 'No phone'} • ${customerEmail} • ${course} (${parsedDepartment})`,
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
