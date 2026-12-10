import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import { prisma } from '@/lib/prisma';
import {
  computeAutoStatusFromChecklist,
  extractServerCallbackUrl,
  parseAiMeta,
  parseChecklist,
  parseTaskDescription,
  sanitizeDescriptionForClient,
  serializeChecklist,
  tryParseJsonObject,
  type AiTaskMeta,
  type ChecklistItem,
} from '@/lib/tasks/task-utils';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const VALID_STATUSES = new Set([
  'OPEN',
  'IN_PROGRESS',
  'REVIEW',
  'OVERDUE',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
]);

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const task = await prisma.task.findUnique({
      where: { id: params.id },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });
    if (!task) {
      return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
    }

    const aiMeta = parseAiMeta(task.aiMetaJson);
    return NextResponse.json({
      success: true,
      task: {
        ...task,
        description: sanitizeDescriptionForClient(task.description),
        checklistJson: undefined,
        aiMetaJson: undefined,
        checklist: parseChecklist(task.checklistJson),
        aiMeta,
        parsedMeta: parseTaskDescription(task.description, task.relatedPhone, aiMeta),
      },
    });
  } catch (err) {
    console.error('[GET /api/tasks/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to load task' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task updates');
    if (demoBlocked) return demoBlocked;

    const isAdmin =
      auth.user.role === 'admin' ||
      auth.user.role === 'administrator' ||
      isMasterAdminProtected(auth.user.email);

    const existing = await prisma.task.findUnique({ where: { id: params.id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
    }

    // Employees may only modify tasks assigned to them
    if (
      !isAdmin &&
      existing.assignedToId !== auth.user.id &&
      existing.assignedToName !== auth.user.name
    ) {
      return NextResponse.json(
        { success: false, error: 'You can only update tasks assigned to you' },
        { status: 403 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === 'string' ? body.note.trim() : '';
    const data: Record<string, unknown> = {};
    const activityCreates: Array<{ action: string; actorName: string; details: string }> = [];

    if (typeof body?.title === 'string' && body.title.trim()) {
      data.title = body.title.trim();
    }
    if (typeof body?.description === 'string') {
      data.description = body.description.trim() || null;
    }

    if (typeof body?.assignedToId === 'string' && isAdmin) {
      const nextOwnerId = body.assignedToId.trim();
      if (nextOwnerId) {
        const ownerUser = await prisma.user.findUnique({
          where: { id: nextOwnerId },
          select: { id: true, name: true },
        });
        if (ownerUser) {
          data.assignedToId = ownerUser.id;
          data.assignedToName = ownerUser.name;
          activityCreates.push({
            action: 'REASSIGNED',
            actorName: auth.user.name,
            details: `Reassigned owner to ${ownerUser.name}`,
          });
        }
      }
    } else if (typeof body?.assignedToName === 'string' && isAdmin) {
      data.assignedToName = body.assignedToName.trim() || null;
    }

    if (typeof body?.priority === 'string' && VALID_PRIORITIES.has(body.priority.toUpperCase() as TaskPriority)) {
      const nextPriority = body.priority.toUpperCase() as TaskPriority;
      data.priority = nextPriority;
      activityCreates.push({
        action: 'UPDATED',
        actorName: auth.user.name,
        details: `Priority -> ${nextPriority}`,
      });
    }

    if (body?.dueAt !== undefined) {
      data.dueAt = body.dueAt ? new Date(String(body.dueAt)) : null;
    }
    if (body?.expiresAt !== undefined) {
      data.expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    }

    if (typeof body?.status === 'string' && VALID_STATUSES.has(body.status.toUpperCase())) {
      let nextStatus = body.status.toUpperCase();

      // Employees completing a task enter REVIEW rather than bypassing admin approval
      if (!isAdmin && nextStatus === 'COMPLETED') {
        nextStatus = 'REVIEW';
      }

      data.status = nextStatus;
      data.completedAt = nextStatus === 'COMPLETED' ? new Date() : null;

      if (nextStatus === 'REVIEW') {
        activityCreates.push({
          action: 'SUBMITTED_FOR_REVIEW',
          actorName: auth.user.name,
          details: note || 'Submitted task for Master Admin review',
        });
      } else if (nextStatus === 'COMPLETED') {
        activityCreates.push({
          action: existing.status === 'REVIEW' ? 'APPROVED_COMPLETED' : 'COMPLETED',
          actorName: auth.user.name,
          details:
            note ||
            (existing.status === 'REVIEW'
              ? 'Approved review and marked completed'
              : 'Marked task completed'),
        });
      } else if (existing.status === 'REVIEW' && nextStatus === 'IN_PROGRESS') {
        activityCreates.push({
          action: 'RETURNED_FOR_REWORK',
          actorName: auth.user.name,
          details: note || 'Returned from review to In Progress',
        });
      } else {
        activityCreates.push({
          action: 'UPDATED',
          actorName: auth.user.name,
          details: note ? `Status -> ${nextStatus}: ${note}` : `Status -> ${nextStatus}`,
        });
      }
    } else if (note) {
      activityCreates.push({
        action: 'NOTE',
        actorName: auth.user.name,
        details: note,
      });
    }

    // Handle checklist updates & auto-status transitions
    if (Array.isArray(body?.checklist)) {
      const prevChecklist = parseChecklist(existing.checklistJson);
      const nextChecklist: ChecklistItem[] = body.checklist.map((item: any, idx: number) => ({
        id: String(item?.id || `chk-${Date.now()}-${idx}`),
        text: String(item?.text || '').trim(),
        done: Boolean(item?.done),
        order: typeof item?.order === 'number' ? item.order : idx,
      })).filter((i: ChecklistItem) => i.text.length > 0);

      data.checklistJson = serializeChecklist(nextChecklist);
      const doneCount = nextChecklist.filter((i) => i.done).length;

      // Only auto-transition status if caller didn't explicitly set status in the same request
      if (typeof body?.status !== 'string') {
        const autoComplete = Boolean(body?.autoCompleteOnAllDone) && isAdmin;
        const autoStatus = computeAutoStatusFromChecklist(
          String(data.status || existing.status),
          prevChecklist,
          nextChecklist,
          autoComplete,
        );
        if (autoStatus) {
          let resolvedStatus = autoStatus;
          if (!isAdmin && resolvedStatus === 'COMPLETED') {
            resolvedStatus = 'REVIEW';
          }
          data.status = resolvedStatus;
          data.completedAt = resolvedStatus === 'COMPLETED' ? new Date() : null;
          activityCreates.push({
            action: 'CHECKLIST_AUTO_STATUS',
            actorName: auth.user.name,
            details: `Checklist ${doneCount}/${nextChecklist.length} completed -> Status moved to ${resolvedStatus}`,
          });
        } else {
          activityCreates.push({
            action: 'CHECKLIST_UPDATED',
            actorName: auth.user.name,
            details: `Checklist updated (${doneCount}/${nextChecklist.length} done)`,
          });
        }
      }
    }

    // Handle AI Agent / Approval decision (from Chat or Tasks Drawer)
    const aiDecision = typeof body?.aiDecision === 'string' ? body.aiDecision.toUpperCase() : null;
    const approvedFrom: 'Chat' | 'Tasks Screen' =
      body?.source === 'Chat' ? 'Chat' : 'Tasks Screen';
    const existingAiMeta: AiTaskMeta = parseAiMeta(existing.aiMetaJson) || {};

    if (aiDecision === 'SELECT_OPTION' && typeof body?.selectedOption === 'string') {
      const nextMeta: AiTaskMeta = {
        ...existingAiMeta,
        selectedOption: body.selectedOption.trim(),
      };
      data.aiMetaJson = JSON.stringify(nextMeta);
      activityCreates.push({
        action: 'OPTION_SELECTED',
        actorName: auth.user.name,
        details: `Selected option "${body.selectedOption.trim()}" via ${approvedFrom}`,
      });
    } else if (aiDecision === 'REJECT') {
      const nowIso = new Date().toISOString();
      const nextMeta: AiTaskMeta = {
        ...existingAiMeta,
        executionStatus: 'REJECTED',
        rejectedBy: auth.user.name,
        rejectedFrom: approvedFrom,
        rejectedAt: nowIso,
        resultMessage: `Rejected by ${auth.user.name} via ${approvedFrom}`,
      };
      data.aiMetaJson = JSON.stringify(nextMeta);
      data.status = 'CANCELLED';
      data.completedAt = new Date();
      activityCreates.push({
        action: 'AI_REJECTED',
        actorName: auth.user.name,
        details: `Rejected via ${approvedFrom}`,
      });
    } else if (aiDecision === 'APPROVE') {
      const nowIso = new Date().toISOString();
      let checklist = parseChecklist(
        (data.checklistJson as string | undefined) ?? existing.checklistJson,
      );
      if (checklist.length > 0) {
        checklist = checklist.map((item, idx) =>
          idx === 0 ? { ...item, done: true } : item,
        );
      }

      // Execute server-side webhook if callbackUrl exists on server
      const targetUrl =
        extractServerCallbackUrl(existing.description, existing.aiMetaJson) || '';
      const descObj = tryParseJsonObject(existing.description) || {};
      let webhookOk = true;
      let webhookStatus: number | null = null;
      let resultMessage = `Approved & executed by ${auth.user.name} via ${approvedFrom}`;

      if (targetUrl) {
        try {
          const res = await fetch(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              approvalId: existing.id,
              decision: 'APPROVED',
              customerEmail: descObj.customerEmail || null,
              leadName: descObj.leadName || null,
              course: existingAiMeta.selectedOption || descObj.course || null,
              selectedOption: existingAiMeta.selectedOption || null,
              approvedBy: auth.user.email || auth.user.name || 'Master Admin',
              approvedFrom,
            }),
          });
          webhookStatus = res.status;
          webhookOk = res.ok;
          resultMessage = res.ok
            ? `Webhook triggered (${res.status}) and completed via ${approvedFrom}`
            : `Webhook returned HTTP ${res.status}`;
        } catch (err: any) {
          webhookOk = false;
          resultMessage = `Webhook failed: ${err?.message || 'Network error'}`;
        }
      }

      if (webhookOk && checklist.length > 0) {
        checklist = checklist.map((item) => ({ ...item, done: true }));
      }
      if (checklist.length > 0) {
        data.checklistJson = serializeChecklist(checklist);
      }

      const nextMeta: AiTaskMeta = {
        ...existingAiMeta,
        executionStatus: webhookOk ? 'DONE' : 'FAILED',
        approvedBy: auth.user.name,
        approvedFrom,
        approvedAt: nowIso,
        webhookStatus,
        resultMessage,
      };
      data.aiMetaJson = JSON.stringify(nextMeta);
      data.status = webhookOk ? (isAdmin ? 'COMPLETED' : 'REVIEW') : 'IN_PROGRESS';
      data.completedAt = webhookOk && isAdmin ? new Date() : null;

      activityCreates.push({
        action: webhookOk ? 'AI_APPROVED_EXECUTED' : 'AI_EXECUTION_FAILED',
        actorName: auth.user.name,
        details: `${resultMessage} (Approved by ${auth.user.name} via ${approvedFrom})`,
      });
    }

    if (activityCreates.length === 0) {
      activityCreates.push({
        action: 'UPDATED',
        actorName: auth.user.name,
        details: 'Updated task details',
      });
    }

    const updated = await prisma.task.update({
      where: { id: params.id },
      data: {
        ...data,
        activities: {
          create: activityCreates,
        },
      },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });

    // Sync back to AiAgentMessage if this task is linked to a chat thread
    const finalAiMeta = parseAiMeta(updated.aiMetaJson);
    if (finalAiMeta?.threadId && finalAiMeta?.messageId && finalAiMeta?.actionId && aiDecision) {
      try {
        const msg = await prisma.aiAgentMessage.findFirst({
          where: { id: finalAiMeta.messageId, threadId: finalAiMeta.threadId },
        });
        if (msg?.actionsJson) {
          const actions = JSON.parse(msg.actionsJson) as Array<Record<string, any>>;
          const synced = actions.map((act) =>
            act.id === finalAiMeta.actionId
              ? {
                  ...act,
                  status:
                    aiDecision === 'REJECT'
                      ? 'REJECTED'
                      : aiDecision === 'APPROVE'
                      ? 'APPROVED'
                      : act.status,
                  decidedAt: new Date().toISOString(),
                  decidedBy: auth.user.name,
                  executedTask: {
                    id: updated.id,
                    title: updated.title,
                    status: updated.status,
                    priority: updated.priority,
                    assignedToName: updated.assignedToName,
                    dueAt: updated.dueAt?.toISOString() ?? null,
                    executionStatus: finalAiMeta.executionStatus,
                    resultMessage: finalAiMeta.resultMessage,
                  },
                }
              : act,
          );
          await prisma.aiAgentMessage.update({
            where: { id: msg.id },
            data: { actionsJson: JSON.stringify(synced) },
          });
        }
      } catch (syncErr) {
        console.error('[PATCH /api/tasks/[id]] AI thread sync failed:', syncErr);
      }
    }

    return NextResponse.json({
      success: true,
      task: {
        ...updated,
        description: sanitizeDescriptionForClient(updated.description),
        checklistJson: undefined,
        aiMetaJson: undefined,
        checklist: parseChecklist(updated.checklistJson),
        aiMeta: finalAiMeta,
        parsedMeta: parseTaskDescription(updated.description, updated.relatedPhone, finalAiMeta),
      },
    });
  } catch (err) {
    console.error('[PATCH /api/tasks/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to update task' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('tasks', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'task deletion');
    if (demoBlocked) return demoBlocked;

    await prisma.task.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/tasks/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete task' }, { status: 500 });
  }
}
