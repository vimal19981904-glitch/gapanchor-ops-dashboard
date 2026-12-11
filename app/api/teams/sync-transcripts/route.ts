import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/rbac';
import { prisma } from '@/lib/prisma';
import {
  getConfiguredOrganizers,
  POLLER_CONFIG_SERVICE,
  runTeamsTranscriptPollCycle,
} from '@/lib/teams-graph-poller';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedWorkerOrCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const workerSecret = process.env.WORKER_SECRET || process.env.WACRM_WORKER_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  const xWorker = req.headers.get('x-worker-secret') || '';

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) return true;
  if (workerSecret && xWorker === workerSecret) return true;
  if (cronSecret && xWorker === cronSecret) return true;
  return false;
}

export async function GET(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user && !isAuthorizedWorkerOrCron(request)) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const [config, counts, needsReviewItems] = await Promise.all([
      prisma.integrationConfig.findUnique({
        where: { service: POLLER_CONFIG_SERVICE },
      }),
      prisma.processedTranscript.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      prisma.processedTranscript.findMany({
        where: { status: 'NEEDS_REVIEW' },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: {
          id: true,
          transcriptId: true,
          meetingId: true,
          meetingTitle: true,
          meetingDate: true,
          durationMinutes: true,
          attendeeEmails: true,
          error: true,
          createdAt: true,
        },
      }),
    ]);

    let meta: Record<string, any> = {};
    try {
      if (config?.metadata) meta = JSON.parse(config.metadata);
    } catch {}

    const statusCounts: Record<string, number> = {
      COMPLETED: 0,
      NEEDS_REVIEW: 0,
      FAILED: 0,
      PENDING: 0,
    };
    for (const row of counts) {
      statusCounts[row.status] = row._count._all;
    }

    return NextResponse.json({
      success: true,
      status: {
        connected: Boolean(config?.connected),
        lastRunAt: meta.lastRunAt || config?.lastSynced || null,
        lastSuccessAt: meta.lastSuccessAt || null,
        lastError: meta.lastError || null,
        organizersChecked: meta.organizersChecked || getConfiguredOrganizers(),
        processedTotal: statusCounts.COMPLETED || 0,
        needsReviewCount: statusCounts.NEEDS_REVIEW || 0,
        failedCount: statusCounts.FAILED || 0,
        pendingRetryCount: statusCounts.PENDING || 0,
        lastProcessed: meta.lastProcessed ?? 0,
        needsReviewItems,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/teams/sync-transcripts]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load transcript sync status' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user && !isAuthorizedWorkerOrCron(request)) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    console.info('[Teams Transcript Sync] Starting Microsoft Graph poll cycle...');
    const summary = await runTeamsTranscriptPollCycle();
    console.info('[Teams Transcript Sync] Poll cycle finished:', JSON.stringify(summary));

    if (!summary.success) {
      return NextResponse.json(
        {
          success: false,
          error: summary.error || 'Transcript sync failed',
          summary,
        },
        { status: 500 },
      );
    }

    const message =
      summary.processed > 0
        ? `Synced ${summary.processed} new Teams transcript(s)!`
        : summary.needsReview > 0
        ? `${summary.needsReview} unmatched transcript(s) saved to Needs Review.`
        : 'No new Teams transcripts found.';

    return NextResponse.json({
      success: true,
      syncedCount: summary.processed,
      summary,
      message,
    });
  } catch (err: any) {
    console.error('[POST /api/teams/sync-transcripts]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Transcript sync failed' },
      { status: 500 },
    );
  }
}
