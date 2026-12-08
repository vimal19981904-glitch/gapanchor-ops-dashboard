import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/rbac';
import { runAiAgentGraph } from '@/lib/ai-agent/graph';
import type { AgentMode } from '@/lib/ai-agent/types';
import { prisma } from '@/lib/prisma';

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

    // Persist assistant advisor reply (still zero CRM mutations)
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
