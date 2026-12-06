import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('broadcasts', req);
    if (auth.errorResponse) return auth.errorResponse;

    const broadcast = await prisma.broadcast.findUnique({
      where: { id: params.id },
      include: {
        account: { select: { id: true, label: true, phoneNumber: true, status: true } },
        recipients: { orderBy: { createdAt: 'asc' }, take: 200 },
        activities: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });

    if (!broadcast) {
      return NextResponse.json({ success: false, error: 'Broadcast not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, broadcast });
  } catch (err) {
    console.error('[GET /api/broadcasts/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to load broadcast' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('broadcasts', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'broadcast status control');
    if (demoBlocked) return demoBlocked;

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    const existing = await prisma.broadcast.findUnique({
      where: { id: params.id },
      select: { id: true, status: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Broadcast not found' }, { status: 404 });
    }

    if (action === 'launch' || action === 'resume') {
      if (body?.retryFailed) {
        await prisma.broadcastRecipient.updateMany({
          where: { broadcastId: params.id, status: 'FAILED' },
          data: { status: 'PENDING', errorMessage: null },
        });
      }

      const updated = await prisma.broadcast.update({
        where: { id: params.id },
        data: { status: 'QUEUED' },
      });
      await prisma.broadcastActivity.create({
        data: {
          broadcastId: params.id,
          action: action === 'resume' ? 'RESUMED' : 'STARTED',
          details: `Triggered by ${auth.user.name}.`,
        },
      });
      return NextResponse.json({ success: true, broadcast: updated });
    }

    if (action === 'pause') {
      const updated = await prisma.broadcast.update({
        where: { id: params.id },
        data: { status: 'PAUSED' },
      });
      await prisma.broadcastActivity.create({
        data: {
          broadcastId: params.id,
          action: 'PAUSED',
          details: `Paused by ${auth.user.name}.`,
        },
      });
      return NextResponse.json({ success: true, broadcast: updated });
    }

    if (action === 'cancel') {
      const [, updated] = await prisma.$transaction([
        prisma.broadcastRecipient.updateMany({
          where: { broadcastId: params.id, status: 'PENDING' },
          data: { status: 'SKIPPED' },
        }),
        prisma.broadcast.update({
          where: { id: params.id },
          data: { status: 'CANCELLED', completedAt: new Date() },
        }),
        prisma.broadcastActivity.create({
          data: {
            broadcastId: params.id,
            action: 'CANCELLED',
            details: `Cancelled by ${auth.user.name}.`,
          },
        }),
      ]);
      return NextResponse.json({ success: true, broadcast: updated });
    }

    return NextResponse.json({ success: false, error: 'Unsupported broadcast action' }, { status: 400 });
  } catch (err) {
    console.error('[PATCH /api/broadcasts/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to update broadcast' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string } },
) {
  try {
    const auth = requireModuleAccess('broadcasts', req);
    if (auth.errorResponse) return auth.errorResponse;

    const demoBlocked = rejectIfDemo(auth.user, 'broadcast deletion');
    if (demoBlocked) return demoBlocked;

    await prisma.broadcast.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/broadcasts/[id]]', err);
    return NextResponse.json({ success: false, error: 'Failed to delete broadcast' }, { status: 500 });
  }
}
