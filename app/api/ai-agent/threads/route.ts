import { NextResponse } from 'next/server';
import { canAccessModule, getSessionUser } from '@/lib/auth/rbac';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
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

  if (user.isDemo || user.role === 'DEMO') {
    return NextResponse.json({
      success: true,
      threads: [],
      isDemo: true,
    });
  }

  try {
    const threads = await prisma.aiAgentThread.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        title: true,
        mode: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });

    return NextResponse.json({
      success: true,
      threads,
    });
  } catch (err) {
    console.error('[GET /api/ai-agent/threads]', err);
    return NextResponse.json({ success: false, error: 'Failed to load threads' }, { status: 500 });
  }
}
