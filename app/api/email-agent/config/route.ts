import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo } from '@/lib/wacrm/api-auth';
import { requireEmailAgentAdmin } from '@/lib/email-agent/auth';
import {
  checkOutlookMailConnection,
  listOutlookMailFolders,
} from '@/lib/email-agent/graph-mail';
import {
  getOrCreateEmailAgentConfig,
  reconcileHistoricalTaskFlags,
} from '@/lib/email-agent/task-intelligence';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const loadFolders = searchParams.get('folders') === '1';

    const config = await getOrCreateEmailAgentConfig();
    const connection = await checkOutlookMailConnection();

    let folders: any[] = [];
    let foldersError: string | null = null;
    if (loadFolders) {
      try {
        const res = await listOutlookMailFolders();
        folders = res.folders;
      } catch (err: any) {
        foldersError = err?.message || 'Failed to load Outlook folders';
      }
    }

    let selectedFolders = [];
    try {
      selectedFolders = JSON.parse(config.selectedFoldersJson || '[]');
    } catch {}

    return NextResponse.json({
      success: true,
      config: {
        ...config,
        selectedFolders,
      },
      connection,
      folders,
      foldersError,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load configuration' },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request) {
  const gate = requireEmailAgentAdmin(req);
  if (gate.errorResponse) return gate.errorResponse;
  const demoBlocked = rejectIfDemo(gate.user, 'updating Email Intelligence configuration');
  if (demoBlocked) return demoBlocked;

  try {
    const body = await req.json().catch(() => ({}));
    const config = await getOrCreateEmailAgentConfig();

    const selectedFolders = Array.isArray(body.selectedFolders)
      ? body.selectedFolders
          .filter((f: any) => f && f.id && f.displayName)
          .map((f: any) => ({
            id: String(f.id),
            displayName: String(f.displayName),
            ...(f.path ? { path: String(f.path) } : {}),
          }))
      : undefined;

    const updated = await prisma.emailAgentConfig.update({
      where: { id: config.id },
      data: {
        ...(selectedFolders !== undefined
          ? { selectedFoldersJson: JSON.stringify(selectedFolders) }
          : {}),
        ...(typeof body.includeSentItems === 'boolean'
          ? { includeSentItems: body.includeSentItems }
          : {}),
        ...(Number.isFinite(Number(body.scanIntervalMinutes))
          ? { scanIntervalMinutes: Math.max(5, Math.min(1440, Number(body.scanIntervalMinutes))) }
          : {}),
        ...(typeof body.matchingSensitivity === 'string' &&
        ['STRICT', 'BALANCED', 'RELAXED'].includes(body.matchingSensitivity.toUpperCase())
          ? { matchingSensitivity: body.matchingSensitivity.toUpperCase() }
          : {}),
        ...(Number.isFinite(Number(body.missingReportThreshold))
          ? { missingReportThreshold: Math.max(1, Math.min(30, Number(body.missingReportThreshold))) }
          : {}),
        ...(Number.isFinite(Number(body.stagnantThresholdDays))
          ? { stagnantThresholdDays: Math.max(2, Math.min(30, Number(body.stagnantThresholdDays))) }
          : {}),
        ...(Number.isFinite(Number(body.overdueDefaultDays))
          ? { overdueDefaultDays: Math.max(0, Math.min(30, Number(body.overdueDefaultDays))) }
          : {}),
        ...(typeof body.expectedReportFrequency === 'string' &&
        ['DAILY_WEEKDAYS', 'DAILY_ALL', 'UNKNOWN'].includes(body.expectedReportFrequency.toUpperCase())
          ? { expectedReportFrequency: body.expectedReportFrequency.toUpperCase() }
          : {}),
        ...(typeof body.draftTone === 'string' &&
        ['PROFESSIONAL', 'FIRM', 'CONCISE'].includes(body.draftTone.toUpperCase())
          ? { draftTone: body.draftTone.toUpperCase() }
          : {}),
        ...(typeof body.autoDraftOverdue === 'boolean'
          ? { autoDraftOverdue: body.autoDraftOverdue }
          : {}),
      },
    });

    await reconcileHistoricalTaskFlags({
      missingReportThreshold: updated.missingReportThreshold,
      stagnantThresholdDays: updated.stagnantThresholdDays,
      overdueDefaultDays: updated.overdueDefaultDays,
      expectedReportFrequency: updated.expectedReportFrequency,
    });

    let parsedFolders = [];
    try {
      parsedFolders = JSON.parse(updated.selectedFoldersJson || '[]');
    } catch {}

    return NextResponse.json({
      success: true,
      config: {
        ...updated,
        selectedFolders: parsedFolders,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save configuration' },
      { status: 500 },
    );
  }
}
