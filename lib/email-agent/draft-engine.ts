import { prisma } from '@/lib/prisma';
import { getGeminiConfig } from '@/lib/gemini-client';
import type { SessionUser } from '@/lib/auth/types';
import { sendOutlookEmail } from './graph-mail';
import { getOrCreateEmailAgentConfig } from './task-intelligence';

export interface DraftSourceRef {
  emailId: string;
  subject: string;
  folderName: string;
  senderEmail: string | null;
  receivedAt: string;
  excerpt: string | null;
}

async function callDraftGemini(prompt: string): Promise<{ subject: string; body: string } | null> {
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) return null;

  const candidates = [model, 'gemini-3.5-flash', 'gemini-flash-lite-latest'].filter(
    (v, i, a) => Boolean(v) && a.indexOf(v) === i,
  );

  for (const m of candidates) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.25,
              candidateCount: 1,
              maxOutputTokens: 1400,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (!res.ok) continue;
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const textPart = parts.find((p: any) => p.text && !p.thought);
      const raw = String(textPart?.text || parts[0]?.text || '').trim();
      if (!raw) continue;
      const parsed = JSON.parse(raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
      if (parsed?.subject && parsed?.body) {
        return { subject: String(parsed.subject).trim(), body: String(parsed.body).trim() };
      }
    } catch {
      continue;
    }
  }
  return null;
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return 'Not specified';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return 'Not specified';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export async function generateFollowUpEmailDraft(params: {
  taskIds: string[];
  draftType?: 'INDIVIDUAL' | 'CONSOLIDATED';
  recipientEmailOverride?: string | null;
  recipientNameOverride?: string | null;
  customInstruction?: string | null;
  user: SessionUser;
}) {
  const config = await getOrCreateEmailAgentConfig();
  const tasks = await prisma.extractedTask.findMany({
    where: { id: { in: params.taskIds } },
    include: {
      emailRefs: {
        include: {
          processedEmail: {
            select: {
              id: true,
              subject: true,
              folderName: true,
              senderEmail: true,
              receivedAt: true,
            },
          },
        },
        orderBy: { reportedAt: 'desc' },
        take: 4,
      },
    },
    orderBy: { allocationDate: 'asc' },
  });

  if (tasks.length === 0) {
    throw new Error('Select at least one tracked task to generate a follow-up email draft.');
  }

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, email: true },
  });

  // Resolve recipient strictly from task assignee or override or CRM employee directory
  const firstTask = tasks[0];
  const matchedUser = users.find(
    (u) =>
      u.id === firstTask.assignedToUserId ||
      u.name.toLowerCase() === firstTask.assignedToName.toLowerCase(),
  );

  const recipientEmail = (
    params.recipientEmailOverride ||
    firstTask.assignedToEmail ||
    matchedUser?.email ||
    ''
  ).trim();

  const recipientName = (
    params.recipientNameOverride ||
    firstTask.assignedToName ||
    matchedUser?.name ||
    'Team Member'
  ).trim();

  const sourceRefs: DraftSourceRef[] = [];
  const seenEmailIds = new Set<string>();
  for (const t of tasks) {
    for (const ref of t.emailRefs) {
      if (!seenEmailIds.has(ref.processedEmail.id)) {
        seenEmailIds.add(ref.processedEmail.id);
        sourceRefs.push({
          emailId: ref.processedEmail.id,
          subject: ref.processedEmail.subject,
          folderName: ref.processedEmail.folderName,
          senderEmail: ref.processedEmail.senderEmail,
          receivedAt: ref.processedEmail.receivedAt.toISOString(),
          excerpt: ref.excerpt,
        });
      }
    }
  }

  const taskFactsBlock = tasks
    .map((t, idx) => {
      const pendingDays = Math.max(
        0,
        Math.floor((Date.now() - new Date(t.allocationDate).getTime()) / (1000 * 3600 * 24)),
      );
      const flags = [
        t.isDisappeared ? `Disappeared (${t.missingReportsCount} missing report(s))` : null,
        t.isOverdue ? 'Overdue' : null,
        t.isStagnant ? `Stagnant (${t.consecutiveSameStatusCount} reports unchanged)` : null,
      ]
        .filter(Boolean)
        .join(', ');
      return [
        `${idx + 1}. [${t.taskCode}] ${t.title}`,
        `   - Assigned To: ${t.assignedToName}${t.assignedToEmail ? ` (${t.assignedToEmail})` : ''}`,
        `   - Allocated: ${fmtDate(t.allocationDate)} (${pendingDays} day(s) ago)`,
        `   - Expected Deadline: ${fmtDate(t.expectedDeadline)}`,
        `   - Last Reported: ${fmtDate(t.lastReportedDate)}`,
        `   - Latest Status: ${t.isDisappeared ? `${t.previousStatus || 'PENDING'} -> Disappeared from subsequent reports` : t.currentStatus}`,
        `   - Carry Forwards: ${t.carryForwardCount}`,
        flags ? `   - Attention Flags: ${flags}` : null,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const draftType = params.draftType || (tasks.length > 1 ? 'CONSOLIDATED' : 'INDIVIDUAL');

  const aiDraft = await callDraftGemini(`You are drafting an internal operations follow-up email for GapAnchor CRM.
Tone requested: ${config.draftTone}.
Draft Type: ${draftType}.
Recipient Name: ${recipientName}
${params.customInstruction ? `Admin Instruction: ${params.customInstruction}\n` : ''}
STRICT FACTS ONLY (do NOT invent any deadline, task, employee name, or date not listed below):
${taskFactsBlock}

SOURCE EMAIL REFERENCES:
${sourceRefs.map((r) => `- "${r.subject}" (${r.folderName}, ${fmtDate(r.receivedAt)})`).join('\n') || 'None'}

Write a clear, respectful, actionable follow-up email requesting status updates and updated completion timelines for each item.
Return JSON: {"subject": "...", "body": "plain text email with clear line breaks"}`);

  const fallbackSubject =
    tasks.length === 1
      ? `Follow-Up: ${tasks[0].title} (${tasks[0].taskCode})`
      : `Action Required: Follow-Up on ${tasks.length} Pending / Attention Tasks`;

  const fallbackBody = [
    `Hi ${recipientName},`,
    '',
    `Following up on the task(s) tracked from our recent PROD Support / operational reports:`,
    '',
    ...tasks.map((t, i) => {
      const statusDesc = t.isDisappeared
        ? `Previous Status: ${t.previousStatus || 'PENDING'} (missing from ${t.missingReportsCount} recent report(s))`
        : `Current Status: ${t.currentStatus}${t.isOverdue ? ' (Overdue)' : ''}`;
      return `${i + 1}. ${t.title} (${t.taskCode})\n   • Allocated: ${fmtDate(t.allocationDate)} | Last Reported: ${fmtDate(t.lastReportedDate)}${t.expectedDeadline ? ` | Expected: ${fmtDate(t.expectedDeadline)}` : ''}\n   • ${statusDesc}`;
    }),
    '',
    'Could you please share the current progress and expected completion timeline for the above item(s)?',
    '',
    'Thanks & regards,',
    params.user.name || 'GapAnchor Operations',
  ].join('\n');

  const finalSubject = aiDraft?.subject || fallbackSubject;
  const finalBody = aiDraft?.body || fallbackBody;

  const contextNotes = sourceRefs
    .map((r) => `${r.subject} (${fmtDate(r.receivedAt)})`)
    .join(' • ')
    .slice(0, 600);

  const draft = await prisma.emailDraft.create({
    data: {
      recipientEmail: recipientEmail || 'unassigned@gapanchor.com',
      recipientName,
      subject: finalSubject,
      body: finalBody,
      draftType,
      relatedTaskIdsJson: JSON.stringify(tasks.map((t) => t.id)),
      sourceEmailRefsJson: JSON.stringify(sourceRefs),
      aiContextNotes: contextNotes || null,
      status: 'DRAFT',
      createdById: params.user.id,
      createdByName: params.user.name,
    },
  });

  await prisma.emailAgentActivity.create({
    data: {
      eventType: 'DRAFT_GENERATED',
      actorName: params.user.name,
      summary: `Generated ${draftType.toLowerCase()} follow-up email draft for ${recipientName} (${tasks.length} task(s)).`,
      emailDraftId: draft.id,
    },
  });

  return draft;
}

export async function submitDraftToApprovalPage(params: {
  draftId: string;
  user: SessionUser;
}) {
  const draft = await prisma.emailDraft.findUnique({ where: { id: params.draftId } });
  if (!draft) {
    throw new Error('Email draft not found.');
  }
  if (!draft.recipientEmail || !draft.recipientEmail.includes('@')) {
    throw new Error('Please set a valid recipient email address before submitting for approval.');
  }
  if (draft.status === 'SENT') {
    throw new Error('This email draft has already been approved and sent.');
  }

  let relatedTaskIds: string[] = [];
  let sourceRefs: DraftSourceRef[] = [];
  try {
    relatedTaskIds = JSON.parse(draft.relatedTaskIdsJson || '[]');
  } catch {}
  try {
    sourceRefs = JSON.parse(draft.sourceEmailRefsJson || '[]');
  } catch {}

  const relatedTasks = relatedTaskIds.length
    ? await prisma.extractedTask.findMany({
        where: { id: { in: relatedTaskIds } },
        select: { id: true, taskCode: true, title: true, currentStatus: true, assignedToName: true },
      })
    : [];

  // Reuse existing pending approval task if already submitted cleanly (idempotency)
  if (draft.approvalTaskId) {
    const existingApproval = await prisma.task.findUnique({
      where: { id: draft.approvalTaskId },
    });
    if (existingApproval && existingApproval.status === 'OPEN') {
      return { draft, approvalTask: existingApproval, alreadySubmitted: true };
    }
  }

  const approvalMeta = {
    kind: 'APPROVAL',
    category: 'AI_AGENT',
    subKind: 'EMAIL_FOLLOWUP',
    emailDraftId: draft.id,
    customerEmail: draft.recipientEmail,
    leadName: draft.recipientName || draft.recipientEmail,
    recipientEmail: draft.recipientEmail,
    recipientName: draft.recipientName || draft.recipientEmail,
    subject: draft.subject,
    emailBody: draft.body,
    course: `${relatedTasks.length} Task Follow-Up${relatedTasks.length > 1 ? 's' : ''}`,
    department: 'Email Intelligence',
    source: 'Email Intelligence Agent',
    relatedTasks: relatedTasks.map((t) => ({
      code: t.taskCode,
      title: t.title,
      status: t.currentStatus,
    })),
    sourceEmailRefs: sourceRefs.slice(0, 5),
    details: draft.aiContextNotes || draft.subject,
    emailSendStatus: 'PENDING_APPROVAL',
    callbackUrl: '',
    skipWebhook: true,
  };

  const approvalTask = await prisma.task.create({
    data: {
      title: `Send Follow-Up Email — ${draft.subject.slice(0, 90)}`,
      description: JSON.stringify(approvalMeta),
      status: 'OPEN',
      priority: 'HIGH',
      relatedPhone: draft.recipientEmail,
      assignedToName: draft.recipientName || undefined,
    },
  });

  const updatedDraft = await prisma.emailDraft.update({
    where: { id: draft.id },
    data: {
      status: 'PENDING_APPROVAL',
      approvalTaskId: approvalTask.id,
      lastError: null,
    },
  });

  await prisma.emailAgentActivity.create({
    data: {
      eventType: 'DRAFT_SUBMITTED',
      actorName: params.user.name,
      summary: `Submitted email draft "${draft.subject}" (${draft.recipientEmail}) to CRM Approvals queue.`,
      emailDraftId: draft.id,
    },
  });

  return { draft: updatedDraft, approvalTask, alreadySubmitted: false };
}

/**
 * Executes sending when Admin approves (or retries) an EMAIL_FOLLOWUP item inside /approvals.
 * Strictly protected against double-sending and records full Outlook Graph delivery metadata.
 */
export async function processEmailFollowUpApprovalDecision(params: {
  approvalTaskId: string;
  decision: 'APPROVE' | 'REJECT' | 'RETRY_SEND';
  actorName: string;
}): Promise<{
  handled: boolean;
  sent: boolean;
  alreadySent?: boolean;
  emailSendStatus: string;
  graphMessageId?: string | null;
  sentAt?: string | null;
  error?: string | null;
  requiresReconsent?: boolean;
}> {
  const approvalTask = await prisma.task.findUnique({
    where: { id: params.approvalTaskId },
  });
  if (!approvalTask) {
    return { handled: false, sent: false, emailSendStatus: 'NONE' };
  }

  let meta: any = {};
  try {
    meta = JSON.parse(approvalTask.description || '{}');
  } catch {}

  if (meta.subKind !== 'EMAIL_FOLLOWUP' || !meta.emailDraftId) {
    return { handled: false, sent: false, emailSendStatus: 'NONE' };
  }

  const draft = await prisma.emailDraft.findUnique({ where: { id: meta.emailDraftId } });
  if (!draft) {
    return {
      handled: true,
      sent: false,
      emailSendStatus: 'SEND_FAILED',
      error: 'Associated email draft record was not found.',
    };
  }

  if (params.decision === 'REJECT') {
    await prisma.emailDraft.update({
      where: { id: draft.id },
      data: {
        status: 'REJECTED',
        approvedByName: params.actorName,
        approvedAt: new Date(),
      },
    });
    const nextMeta = { ...meta, emailSendStatus: 'REJECTED', approvedBy: params.actorName };
    await prisma.task.update({
      where: { id: approvalTask.id },
      data: {
        status: 'CANCELLED',
        completedAt: new Date(),
        description: JSON.stringify(nextMeta),
      },
    });
    await prisma.emailAgentActivity.create({
      data: {
        eventType: 'DRAFT_REJECTED',
        actorName: params.actorName,
        summary: `Rejected email draft "${draft.subject}" — no email was sent.`,
        emailDraftId: draft.id,
      },
    });
    return { handled: true, sent: false, emailSendStatus: 'REJECTED' };
  }

  // Idempotency lock: never send the same draft twice
  if (draft.status === 'SENT' && draft.sentAt) {
    return {
      handled: true,
      sent: true,
      alreadySent: true,
      emailSendStatus: 'SENT',
      graphMessageId: draft.graphMessageId,
      sentAt: draft.sentAt.toISOString(),
    };
  }

  let ccList: string[] = [];
  try {
    ccList = JSON.parse(draft.ccEmailsJson || '[]');
  } catch {}

  const approvedAt = new Date();
  await prisma.emailDraft.update({
    where: { id: draft.id },
    data: {
      status: 'APPROVED',
      approvedByName: params.actorName,
      approvedAt,
      sendAttempts: { increment: 1 },
    },
  });

  if (params.decision !== 'RETRY_SEND') {
    await prisma.emailAgentActivity.create({
      data: {
        eventType: 'DRAFT_APPROVED',
        actorName: params.actorName,
        summary: `Approved email draft "${draft.subject}" to ${draft.recipientEmail}. Sending via Outlook...`,
        emailDraftId: draft.id,
      },
    });
  }

  const sendResult = await sendOutlookEmail({
    to: [draft.recipientEmail],
    cc: ccList,
    subject: draft.subject,
    bodyText: draft.body,
  });

  if (sendResult.success) {
    const sentAtIso = sendResult.sentAt || new Date().toISOString();
    await prisma.emailDraft.update({
      where: { id: draft.id },
      data: {
        status: 'SENT',
        sentAt: new Date(sentAtIso),
        graphMessageId: sendResult.graphMessageId || null,
        lastError: null,
      },
    });

    const nextMeta = {
      ...meta,
      emailSendStatus: 'SENT',
      approvedBy: params.actorName,
      approvedAt: approvedAt.toISOString(),
      sentAt: sentAtIso,
      graphMessageId: sendResult.graphMessageId || null,
      sendError: null,
    };

    await prisma.task.update({
      where: { id: approvalTask.id },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(sentAtIso),
        description: JSON.stringify(nextMeta),
      },
    });

    await prisma.emailAgentActivity.create({
      data: {
        eventType: 'EMAIL_SENT',
        actorName: params.actorName,
        summary: `Email sent via Microsoft 365 Outlook to ${draft.recipientEmail} ("${draft.subject}").`,
        detailsJson: JSON.stringify({ graphMessageId: sendResult.graphMessageId }),
        emailDraftId: draft.id,
      },
    });

    return {
      handled: true,
      sent: true,
      emailSendStatus: 'SENT',
      graphMessageId: sendResult.graphMessageId || null,
      sentAt: sentAtIso,
    };
  }

  const errorMessage = sendResult.error || 'Failed sending email through Microsoft Graph.';
  await prisma.emailDraft.update({
    where: { id: draft.id },
    data: {
      status: 'SEND_FAILED',
      lastError: errorMessage,
    },
  });

  const failMeta = {
    ...meta,
    emailSendStatus: 'SEND_FAILED',
    approvedBy: params.actorName,
    approvedAt: approvedAt.toISOString(),
    sendError: errorMessage,
    requiresReconsent: Boolean(sendResult.requiresReconsent),
  };

  // Mark approval task COMPLETED (approved by human) while clearly surfacing SEND_FAILED + retry state
  await prisma.task.update({
    where: { id: approvalTask.id },
    data: {
      status: 'COMPLETED',
      completedAt: approvedAt,
      description: JSON.stringify(failMeta),
    },
  });

  await prisma.emailAgentActivity.create({
    data: {
      eventType: 'EMAIL_SEND_FAILED',
      actorName: params.actorName,
      summary: `Approved "${draft.subject}" but Outlook delivery failed: ${errorMessage}`,
      emailDraftId: draft.id,
    },
  });

  return {
    handled: true,
    sent: false,
    emailSendStatus: 'SEND_FAILED',
    error: errorMessage,
    requiresReconsent: sendResult.requiresReconsent,
  };
}
