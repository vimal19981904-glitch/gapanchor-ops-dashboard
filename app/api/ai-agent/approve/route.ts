import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { getSessionUser } from '@/lib/auth/rbac';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';
import type { ProposedActionItem } from '@/lib/ai-agent/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const VALID_PRIORITIES = new Set<TaskPriority>(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

interface ApproveRequestBody {
  threadId?: string;
  messageId?: string;
  actionId?: string;
  decision?: 'approve' | 'reject';
  taskPayload?: {
    title?: string;
    description?: string | null;
    priority?: string;
    dueAt?: string | null;
    assignedToId?: string | null;
    assignedToName?: string | null;
    relatedPhone?: string | null;
    relatedEnquiryId?: string | null;
  };
}

export async function POST(req: Request) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (user.isActive === false) {
    return NextResponse.json({ success: false, error: 'Account deactivated' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as ApproveRequestBody;
    const decision = body.decision === 'reject' ? 'reject' : 'approve';
    const threadId = String(body.threadId || '').trim();
    const messageId = String(body.messageId || '').trim();
    const actionId = String(body.actionId || '').trim();

    if (decision === 'reject') {
      if (messageId && threadId) {
        const msg = await prisma.aiAgentMessage.findFirst({
          where: { id: messageId, threadId, thread: { userId: user.id } },
        });
        if (msg?.actionsJson) {
          try {
            const parsed = JSON.parse(msg.actionsJson) as ProposedActionItem[];
            const updated = parsed.map((act) =>
              act.id === actionId
                ? {
                    ...act,
                    status: 'REJECTED' as const,
                    decidedAt: new Date().toISOString(),
                    decidedBy: user.name,
                  }
                : act,
            );
            await prisma.aiAgentMessage.update({
              where: { id: msg.id },
              data: { actionsJson: JSON.stringify(updated) },
            });
          } catch {}
        }
      }

      return NextResponse.json({
        success: true,
        decision: 'reject',
        message: 'Task draft cancelled — no task was created.',
      });
    }

    // Approve -> enforce tasks module permission + block Demo mutations
    const access = requireModuleAccess('tasks', req);
    if (access.errorResponse) return access.errorResponse;

    const demoBlocked = rejectIfDemo(user, 'task approval & creation');
    if (demoBlocked) return demoBlocked;

    const payload = body.taskPayload || {};
    const title = String(payload.title || '').trim();
    if (!title) {
      return NextResponse.json({ success: false, error: 'Task title is required' }, { status: 400 });
    }

    const priorityRaw = String(payload.priority || 'MEDIUM').toUpperCase() as TaskPriority;
    const priority: TaskPriority = VALID_PRIORITIES.has(priorityRaw) ? priorityRaw : 'MEDIUM';

    const dueAt = payload.dueAt ? new Date(String(payload.dueAt)) : null;
    const validDueAt = dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null;

    let assignedToId = payload.assignedToId ? String(payload.assignedToId).trim() : null;
    let assignedToName = payload.assignedToName ? String(payload.assignedToName).trim() : null;

    if (assignedToId) {
      const ownerRecord = await prisma.user.findUnique({
        where: { id: assignedToId },
        select: { id: true, name: true },
      });
      if (ownerRecord) {
        assignedToId = ownerRecord.id;
        assignedToName = ownerRecord.name;
      } else {
        assignedToId = null;
      }
    }

    if (!assignedToId && assignedToName) {
      const ownerByName = await prisma.user.findFirst({
        where: { name: { equals: assignedToName, mode: 'insensitive' }, isActive: true },
        select: { id: true, name: true },
      });
      if (ownerByName) {
        assignedToId = ownerByName.id;
        assignedToName = ownerByName.name;
      }
    }

    if (!assignedToId && !assignedToName) {
      assignedToId = user.id;
      assignedToName = user.name;
    }

    // Check if this action was already approved on this message to avoid duplicates
    let existingMessage: { id: string; actionsJson: string | null } | null = null;
    if (messageId && threadId) {
      existingMessage = await prisma.aiAgentMessage.findFirst({
        where: { id: messageId, threadId, thread: { userId: user.id } },
        select: { id: true, actionsJson: true },
      });
      if (existingMessage?.actionsJson) {
        try {
          const parsedActions = JSON.parse(existingMessage.actionsJson) as ProposedActionItem[];
          const already = parsedActions.find((a) => a.id === actionId);
          if (already?.status === 'APPROVED' && already.executedTask) {
            return NextResponse.json({
              success: true,
              decision: 'approve',
              alreadyApproved: true,
              task: already.executedTask,
              message: `Task "${already.executedTask.title}" was already created on /tasks.`,
            });
          }
        } catch {}
      }
    }

    const created = await prisma.task.create({
      data: {
        title,
        description: payload.description ? String(payload.description).trim() : null,
        status: 'OPEN',
        priority,
        dueAt: validDueAt,
        assignedToName,
        assignedToId,
        relatedPhone: payload.relatedPhone ? String(payload.relatedPhone).trim() : null,
        relatedEnquiryId: payload.relatedEnquiryId ? String(payload.relatedEnquiryId).trim() : null,
        activities: {
          create: {
            action: 'CREATED',
            actorName: user.name,
            details: `Approved via AI Agent Task Copilot (${priority}) -> Owner: ${assignedToName || 'Unassigned'}`,
          },
        },
      },
      include: {
        activities: { orderBy: { createdAt: 'desc' }, take: 20 },
        recurrence: { select: { id: true, title: true, frequency: true } },
      },
    });

    if (existingMessage?.actionsJson) {
      try {
        const parsedActions = JSON.parse(existingMessage.actionsJson) as ProposedActionItem[];
        const updatedActions = parsedActions.map((act) =>
          act.id === actionId
            ? {
                ...act,
                status: 'APPROVED' as const,
                decidedAt: new Date().toISOString(),
                decidedBy: user.name,
                executedTask: {
                  id: created.id,
                  title: created.title,
                  status: created.status,
                  priority: created.priority,
                  assignedToName: created.assignedToName,
                  dueAt: created.dueAt ? created.dueAt.toISOString() : null,
                },
              }
            : act,
        );
        await prisma.aiAgentMessage.update({
          where: { id: existingMessage.id },
          data: { actionsJson: JSON.stringify(updatedActions) },
        });
      } catch {}
    }

    return NextResponse.json({
      success: true,
      decision: 'approve',
      task: created,
      message: `Approved & created "${created.title}" assigned to ${created.assignedToName || 'Team'}.`,
    });
  } catch (err) {
    console.error('[POST /api/ai-agent/approve]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Approval execution failed' },
      { status: 500 },
    );
  }
}
