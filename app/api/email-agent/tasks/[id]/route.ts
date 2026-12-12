import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireEmailAgentUser } from '@/lib/email-agent/auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> | { id: string } },
) {
  const gate = requireEmailAgentUser(req);
  if (gate.errorResponse) return gate.errorResponse;
  const { user, isAdmin } = gate;

  try {
    const resolved = await context.params;
    const id = String(resolved?.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Task ID is required' }, { status: 400 });
    }

    const task = await prisma.extractedTask.findUnique({
      where: { id },
      include: {
        history: { orderBy: { reportDate: 'asc' } },
        emailRefs: {
          include: {
            processedEmail: {
              select: {
                id: true,
                subject: true,
                folderName: true,
                senderName: true,
                senderEmail: true,
                receivedAt: true,
                bodyPreview: true,
                isSentItem: true,
              },
            },
          },
          orderBy: { reportedAt: 'asc' },
        },
      },
    });

    if (!task) {
      return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
    }

    if (!isAdmin) {
      const assignedMatches =
        task.assignedToUserId === user.id ||
        (task.assignedToEmail && task.assignedToEmail.toLowerCase() === user.email.toLowerCase()) ||
        task.assignedToName.toLowerCase() === user.name.toLowerCase();
      if (!assignedMatches) {
        return NextResponse.json(
          { success: false, error: 'You are only permitted to view tasks assigned to you.' },
          { status: 403 },
        );
      }
    }

    return NextResponse.json({ success: true, task });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load task timeline' },
      { status: 500 },
    );
  }
}
