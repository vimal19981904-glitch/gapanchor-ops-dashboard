import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo } from '@/lib/wacrm/api-auth';
import { requireEmailAgentAdmin } from '@/lib/email-agent/auth';
import {
  generateFollowUpEmailDraft,
  submitDraftToApprovalPage,
} from '@/lib/email-agent/draft-engine';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;

  try {
    const drafts = await prisma.emailDraft.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return NextResponse.json({ success: true, drafts });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load email drafts' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;
  const demoBlocked = rejectIfDemo(gate.user, 'generating AI email drafts');
  if (demoBlocked) return demoBlocked;

  try {
    const body = await req.json().catch(() => ({}));
    const taskIds = Array.isArray(body?.taskIds)
      ? body.taskIds.map((id: any) => String(id).trim()).filter(Boolean)
      : [];

    if (taskIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Select at least one task to generate a draft.' },
        { status: 400 },
      );
    }

    const draft = await generateFollowUpEmailDraft({
      taskIds,
      draftType: body.draftType === 'CONSOLIDATED' ? 'CONSOLIDATED' : 'INDIVIDUAL',
      recipientEmailOverride: body.recipientEmail ? String(body.recipientEmail).trim() : null,
      recipientNameOverride: body.recipientName ? String(body.recipientName).trim() : null,
      customInstruction: body.customInstruction ? String(body.customInstruction).trim() : null,
      user: gate.user,
    });

    return NextResponse.json({ success: true, draft });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to generate draft' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;
  const demoBlocked = rejectIfDemo(gate.user, 'editing or submitting email drafts');
  if (demoBlocked) return demoBlocked;

  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Draft id is required' }, { status: 400 });
    }

    const existing = await prisma.emailDraft.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Draft not found' }, { status: 404 });
    }

    if (existing.status === 'SENT') {
      return NextResponse.json(
        { success: false, error: 'Sent emails are locked and cannot be edited.' },
        { status: 400 },
      );
    }

    const ccList = Array.isArray(body.ccEmails)
      ? body.ccEmails.map((x: any) => String(x).trim()).filter((x: string) => x.includes('@'))
      : undefined;

    await prisma.emailDraft.update({
      where: { id },
      data: {
        ...(typeof body.recipientEmail === 'string'
          ? { recipientEmail: body.recipientEmail.trim() }
          : {}),
        ...(typeof body.recipientName === 'string'
          ? { recipientName: body.recipientName.trim() }
          : {}),
        ...(ccList !== undefined ? { ccEmailsJson: JSON.stringify(ccList) } : {}),
        ...(typeof body.subject === 'string' ? { subject: body.subject.trim() } : {}),
        ...(typeof body.body === 'string' ? { body: body.body } : {}),
      },
    });

    if (body.action === 'submit_for_approval') {
      const submitted = await submitDraftToApprovalPage({
        draftId: id,
        user: gate.user,
      });
      return NextResponse.json({
        success: true,
        submitted: true,
        draft: submitted.draft,
        approvalTaskId: submitted.approvalTask.id,
        alreadySubmitted: submitted.alreadySubmitted,
      });
    }

    const updated = await prisma.emailDraft.findUnique({ where: { id } });
    return NextResponse.json({ success: true, draft: updated });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed updating draft' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;
  const demoBlocked = rejectIfDemo(gate.user, 'deleting email drafts');
  if (demoBlocked) return demoBlocked;

  try {
    const { searchParams } = new URL(req.url);
    const id = String(searchParams.get('id') || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });
    }
    const existing = await prisma.emailDraft.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    if (existing.status === 'SENT') {
      return NextResponse.json(
        { success: false, error: 'Cannot delete an already-sent email record.' },
        { status: 400 },
      );
    }
    await prisma.emailDraft.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed deleting draft' },
      { status: 500 },
    );
  }
}
