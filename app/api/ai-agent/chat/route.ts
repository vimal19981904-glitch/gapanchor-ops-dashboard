import { NextResponse } from 'next/server';
import type { TaskPriority } from '@prisma/client';
import { canAccessModule, getSessionUser } from '@/lib/auth/rbac';
import { runAiAgentGraph } from '@/lib/ai-agent/graph';
import type { AgentMode } from '@/lib/ai-agent/types';
import { prisma } from '@/lib/prisma';
import { cleanPhone, serializeChecklist } from '@/lib/tasks/task-utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const VALID_MODES = new Set<AgentMode>([
  'briefing',
  'leads',
  'pipeline',
  'tasks',
  'drafts',
  'preview',
  'chat',
]);

export async function POST(req: Request) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (user.isActive === false) {
    return NextResponse.json({ success: false, error: 'Account deactivated' }, { status: 403 });
  }
  if (!canAccessModule(user, 'ai-agent')) {
    return NextResponse.json({ success: false, error: 'Forbidden: AI Agent access is restricted.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      threadId?: string;
      message?: string;
      mode?: string;
    };

    const message = String(body.message || '').trim();
    if (!message) {
      return NextResponse.json({ success: false, error: 'Message is required' }, { status: 400 });
    }

    const rawMode = String(body.mode || 'chat').toLowerCase() as AgentMode;
    const mode: AgentMode = VALID_MODES.has(rawMode) ? rawMode : 'chat';
    const isDemo = Boolean(user.isDemo || user.role === 'DEMO');

    let threadId = String(body.threadId || '').trim();

    if (isDemo) {
      threadId = threadId || `demo-thread-${Date.now()}`;
      const result = await runAiAgentGraph({
        threadId,
        user,
        mode,
        userMessage: message,
      });

      return NextResponse.json({
        success: true,
        readOnlyBeta: true,
        thread: {
          id: threadId,
          title: message.slice(0, 60),
          mode,
        },
        response: result,
      });
    }

    // Ensure thread exists and belongs to the signed-in user
    let thread = threadId
      ? await prisma.aiAgentThread.findFirst({
          where: { id: threadId, userId: user.id },
        })
      : null;

    if (!thread) {
      thread = await prisma.aiAgentThread.create({
        data: {
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          title: message.slice(0, 65),
          mode,
        },
      });
    }

    // Save user prompt in thread history
    await prisma.aiAgentMessage.create({
      data: {
        threadId: thread.id,
        role: 'user',
        mode,
        content: message,
      },
    });

    // Execute strictly Read-Only LangGraph StateGraph
    const result = await runAiAgentGraph({
      threadId: thread.id,
      user,
      mode,
      userMessage: message,
    });

    // Persist assistant advisor reply first so we have messageId
    const assistantMsg = await prisma.aiAgentMessage.create({
      data: {
        threadId: thread.id,
        role: 'assistant',
        mode,
        content: result.answer,
        sourcesJson: JSON.stringify(result.sourcesChecked),
        recommendationsJson: JSON.stringify(result.recommendations),
        draftsJson: JSON.stringify(result.drafts),
        actionsJson: JSON.stringify(result.proposedActions),
        interruptJson: JSON.stringify(result.interruptPreview),
      },
    });

    // Requirement 6: Every task created by AI Agent appears instantly in Tasks & Escalations
    // tagged "Created by AI Agent" with Pending Approval status, synced with Chat.
    const syncedActions = await Promise.all(
      (result.proposedActions || []).map(async (act) => {
        if (act.actionType !== 'CREATE_TASK') return act;
        const p = (act.payloadPreview || {}) as Record<string, any>;
        const rawPriority = String(p.priority || 'MEDIUM').toUpperCase();
        const priority: TaskPriority = (
          ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(rawPriority) ? rawPriority : 'MEDIUM'
        ) as TaskPriority;
        const dueAt = p.dueAt ? new Date(String(p.dueAt)) : null;
        const validDueAt = dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null;
        const checklist = Array.isArray(p.checklist) ? p.checklist : [];

        const aiMeta = {
          createdByAiAgent: true,
          executionStatus: 'PENDING_APPROVAL',
          planSteps: Array.isArray(p.planSteps) ? p.planSteps : [],
          options: Array.isArray(p.options) ? p.options : undefined,
          selectedOption: p.selectedOption || null,
          threadId: thread.id,
          messageId: assistantMsg.id,
          actionId: act.id,
          actionType: act.actionType,
        };

        const createdTask = await prisma.task.create({
          data: {
            title: String(p.title || 'AI Agent Task').trim(),
            description: p.description ? String(p.description).trim() : null,
            checklistJson: checklist.length > 0 ? serializeChecklist(checklist) : null,
            aiMetaJson: JSON.stringify(aiMeta),
            status: 'OPEN',
            priority,
            dueAt: validDueAt,
            assignedToId: p.assignedToId ? String(p.assignedToId) : user.id,
            assignedToName: p.assignedToName ? String(p.assignedToName) : user.name,
            relatedPhone: cleanPhone(p.relatedPhone),
            relatedEnquiryId: p.relatedEnquiryId ? String(p.relatedEnquiryId) : null,
            activities: {
              create: {
                action: 'CREATED_BY_AI_AGENT',
                actorName: user.name || 'AI Agent',
                details: `Created by AI Agent from chat — awaiting approval`,
              },
            },
          },
        });

        return {
          ...act,
          executedTask: {
            id: createdTask.id,
            title: createdTask.title,
            status: createdTask.status,
            priority: createdTask.priority,
            assignedToName: createdTask.assignedToName,
            dueAt: createdTask.dueAt?.toISOString() ?? null,
          },
        };
      }),
    );

    if (syncedActions.some((a) => a.actionType === 'CREATE_TASK')) {
      result.proposedActions = syncedActions;
      await prisma.aiAgentMessage.update({
        where: { id: assistantMsg.id },
        data: { actionsJson: JSON.stringify(syncedActions) },
      });
    }

    await prisma.aiAgentThread.update({
      where: { id: thread.id },
      data: { mode, updatedAt: new Date() },
    });

    return NextResponse.json({
      success: true,
      readOnlyBeta: true,
      thread: {
        id: thread.id,
        title: thread.title,
        mode: thread.mode,
      },
      messageId: assistantMsg.id,
      response: result,
    });
  } catch (err) {
    console.error('[POST /api/ai-agent/chat]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'AI Agent execution failed' },
      { status: 500 },
    );
  }
}
