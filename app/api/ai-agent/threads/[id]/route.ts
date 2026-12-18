import { NextResponse } from 'next/server';
import { canAccessModule, getSessionUser } from '@/lib/auth/rbac';
import { PrismaPostgresSaver } from '@/lib/ai-agent/postgres-checkpointer';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (!canAccessModule(user, 'ai-agent')) {
    return NextResponse.json({ success: false, error: 'Forbidden: AI Agent access is restricted.' }, { status: 403 });
  }

  try {
    const thread = await prisma.aiAgentThread.findFirst({
      where: { id: params.id, userId: user.id },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!thread) {
      return NextResponse.json({ success: false, error: 'Thread not found' }, { status: 404 });
    }

    const formattedMessages = thread.messages.map((m) => ({
      id: m.id,
      role: m.role,
      mode: m.mode,
      content: m.content,
      sourcesChecked: safeParseJson(m.sourcesJson, []),
      recommendations: safeParseJson(m.recommendationsJson, []),
      drafts: safeParseJson(m.draftsJson, []),
      proposedActions: safeParseJson(m.actionsJson, []),
      interruptPreview: safeParseJson(m.interruptJson, null),
      createdAt: m.createdAt,
    }));

    return NextResponse.json({
      success: true,
      thread: {
        id: thread.id,
        title: thread.title,
        mode: thread.mode,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
      },
      messages: formattedMessages,
    });
  } catch (err) {
    console.error('[GET /api/ai-agent/threads/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to load thread' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string } },
) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (!canAccessModule(user, 'ai-agent')) {
    return NextResponse.json({ success: false, error: 'Forbidden: AI Agent access is restricted.' }, { status: 403 });
  }

  try {
    const thread = await prisma.aiAgentThread.findFirst({
      where: { id: params.id, userId: user.id },
      select: { id: true },
    });
    if (!thread) {
      return NextResponse.json({ success: false, error: 'Thread not found' }, { status: 404 });
    }

    await prisma.aiAgentThread.delete({ where: { id: thread.id } });
    const saver = new PrismaPostgresSaver();
    await saver.deleteThread(thread.id).catch(() => null);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/ai-agent/threads/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete thread' }, { status: 500 });
  }
}
