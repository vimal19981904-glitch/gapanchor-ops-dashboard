import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireEmailAgentUser } from '@/lib/email-agent/auth';
import { checkOutlookMailConnection } from '@/lib/email-agent/graph-mail';
import { getOrCreateEmailAgentConfig } from '@/lib/email-agent/task-intelligence';
import type { EmployeeInsightRow } from '@/lib/email-agent/types';

export const dynamic = 'force-dynamic';

function parseDateRange(searchParams: URLSearchParams): { from?: Date; to?: Date } {
  const range = (searchParams.get('range') || 'all').toLowerCase();
  const now = new Date();
  if (range === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { from: start, to: now };
  }
  if (range === '7d') {
    return { from: new Date(now.getTime() - 7 * 86400_000), to: now };
  }
  if (range === '30d') {
    return { from: new Date(now.getTime() - 30 * 86400_000), to: now };
  }
  if (range === 'custom') {
    const fromRaw = searchParams.get('dateFrom');
    const toRaw = searchParams.get('dateTo');
    const from = fromRaw ? new Date(fromRaw) : undefined;
    const to = toRaw ? new Date(toRaw) : undefined;
    return {
      from: from && !Number.isNaN(from.getTime()) ? from : undefined,
      to: to && !Number.isNaN(to.getTime()) ? to : undefined,
    };
  }
  return {};
}

export async function GET(req: Request) {
  const gate = requireEmailAgentUser(req);
  if (gate.errorResponse) return gate.errorResponse;
  const { user, isAdmin } = gate;

  try {
    const { searchParams } = new URL(req.url);
    const { from, to } = parseDateRange(searchParams);

    const taskScopeWhere: any = isAdmin
      ? {}
      : {
          OR: [
            { assignedToUserId: user.id },
            { assignedToEmail: user.email },
            { assignedToName: user.name },
          ],
        };

    if (from || to) {
      taskScopeWhere.allocationDate = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }

    const [config, allTasks, emails, drafts, activities, syncHistory, connectionStatus] =
      await Promise.all([
        getOrCreateEmailAgentConfig(),
        prisma.extractedTask.findMany({
          where: taskScopeWhere,
          include: {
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
                  },
                },
              },
              orderBy: { reportedAt: 'desc' },
              take: 4,
            },
            _count: { select: { history: true, emailRefs: true } },
          },
          orderBy: [{ isDisappeared: 'desc' }, { isOverdue: 'desc' }, { lastReportedDate: 'desc' }],
          take: 250,
        }),
        isAdmin
          ? prisma.processedEmail.findMany({
              orderBy: { receivedAt: 'desc' },
              take: 80,
              select: {
                id: true,
                graphMessageId: true,
                folderId: true,
                folderName: true,
                isSentItem: true,
                subject: true,
                senderName: true,
                senderEmail: true,
                receivedAt: true,
                bodyPreview: true,
                hasAttachments: true,
                parseStatus: true,
                parseSummary: true,
                parseError: true,
                extractedTaskCount: true,
                processedAt: true,
              },
            })
          : Promise.resolve([]),
        isAdmin
          ? prisma.emailDraft.findMany({
              orderBy: { updatedAt: 'desc' },
              take: 50,
            })
          : Promise.resolve([]),
        prisma.emailAgentActivity.findMany({
          where: isAdmin ? {} : { eventType: { in: ['TASK_CREATED', 'TASK_UPDATED', 'TASK_COMPLETED'] } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        isAdmin
          ? prisma.emailSyncHistory.findMany({
              orderBy: { startedAt: 'desc' },
              take: 25,
            })
          : Promise.resolve([]),
        isAdmin ? checkOutlookMailConnection().catch(() => null) : Promise.resolve(null),
      ]);

    const completedTasks = allTasks.filter((t) => t.currentStatus === 'COMPLETED');
    const pendingTasks = allTasks.filter((t) => t.currentStatus === 'PENDING');
    const inProgressTasks = allTasks.filter((t) => t.currentStatus === 'IN_PROGRESS');
    const disappearedTasks = allTasks.filter((t) => t.isDisappeared || t.currentStatus === 'DISAPPEARED');
    const overdueTasks = allTasks.filter((t) => t.isOverdue && t.currentStatus !== 'COMPLETED');
    const stagnantTasks = allTasks.filter((t) => t.isStagnant && t.currentStatus !== 'COMPLETED');
    const unknownTasks = allTasks.filter((t) => t.currentStatus === 'UNKNOWN');
    const activeTasks = allTasks.filter(
      (t) => !['COMPLETED', 'CANCELLED', 'DEFERRED'].includes(t.currentStatus),
    );
    const attentionTasks = allTasks.filter(
      (t) =>
        t.currentStatus !== 'COMPLETED' &&
        (t.isOverdue || t.isDisappeared || t.isStagnant),
    );

    // Employee Productivity Intelligence strictly derived from real ExtractedTask records
    const empBuckets = new Map<
      string,
      {
        employeeName: string;
        employeeEmail: string | null;
        userId: string | null;
        tasks: typeof allTasks;
      }
    >();

    for (const t of allTasks) {
      const key = (t.assignedToEmail || t.assignedToName || 'Unassigned').toLowerCase();
      if (!empBuckets.has(key)) {
        empBuckets.set(key, {
          employeeName: t.assignedToName || 'Unassigned',
          employeeEmail: t.assignedToEmail || null,
          userId: t.assignedToUserId || null,
          tasks: [],
        });
      }
      const bucket = empBuckets.get(key)!;
      if (!bucket.employeeEmail && t.assignedToEmail) bucket.employeeEmail = t.assignedToEmail;
      if (!bucket.userId && t.assignedToUserId) bucket.userId = t.assignedToUserId;
      bucket.tasks.push(t);
    }

    const employeeInsights: EmployeeInsightRow[] = Array.from(empBuckets.values())
      .map((b) => {
        const completedWithTime = b.tasks.filter((x) => x.currentStatus === 'COMPLETED' && x.completedAt);
        const avgHours =
          completedWithTime.length > 0
            ? Number(
                (
                  completedWithTime.reduce((sum, x) => {
                    const hrs =
                      (new Date(x.completedAt!).getTime() - new Date(x.allocationDate).getTime()) /
                      (1000 * 3600);
                    return sum + Math.max(0, hrs);
                  }, 0) / completedWithTime.length
                ).toFixed(1),
              )
            : null;

        const latestMs = b.tasks.reduce(
          (max, x) => Math.max(max, new Date(x.lastReportedDate).getTime()),
          0,
        );

        return {
          employeeName: b.employeeName,
          employeeEmail: b.employeeEmail,
          userId: b.userId,
          totalAllocated: b.tasks.length,
          completedCount: b.tasks.filter((x) => x.currentStatus === 'COMPLETED').length,
          pendingCount: b.tasks.filter((x) => x.currentStatus === 'PENDING').length,
          inProgressCount: b.tasks.filter((x) => x.currentStatus === 'IN_PROGRESS').length,
          overdueCount: b.tasks.filter((x) => x.isOverdue && x.currentStatus !== 'COMPLETED').length,
          disappearedCount: b.tasks.filter(
            (x) => x.isDisappeared || x.currentStatus === 'DISAPPEARED',
          ).length,
          stagnantCount: b.tasks.filter((x) => x.isStagnant && x.currentStatus !== 'COMPLETED').length,
          repeatedCarryForwardCount: b.tasks.filter((x) => x.carryForwardCount >= 2).length,
          avgCompletionHours: avgHours,
          latestActivityAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
        };
      })
      .sort((a, b) => b.totalAllocated - a.totalAllocated);

    // Non-admin employees only see activities tied to their task IDs
    const scopedTaskIdSet = new Set(allTasks.map((t) => t.id));
    const safeActivities = isAdmin
      ? activities
      : activities.filter((a) => !a.extractedTaskId || scopedTaskIdSet.has(a.extractedTaskId));

    let selectedFolders = [];
    try {
      selectedFolders = JSON.parse(config.selectedFoldersJson || '[]');
    } catch {}

    return NextResponse.json({
      success: true,
      isAdmin,
      dailyIntelligence: {
        totalTasks: allTasks.length,
        activeTasks: activeTasks.length,
        completedTasks: completedTasks.length,
        pendingTasks: pendingTasks.length,
        inProgressTasks: inProgressTasks.length,
        overdueTasks: overdueTasks.length,
        disappearedTasks: disappearedTasks.length,
        stagnantTasks: stagnantTasks.length,
        unknownTasks: unknownTasks.length,
        attentionTasks: attentionTasks.length,
        requiresAttention: attentionTasks.slice(0, 10).map((t) => ({
          id: t.id,
          taskCode: t.taskCode,
          title: t.title,
          assignedToName: t.assignedToName,
          currentStatus: t.currentStatus,
          isOverdue: t.isOverdue,
          isDisappeared: t.isDisappeared,
          isStagnant: t.isStagnant,
          missingReportsCount: t.missingReportsCount,
          carryForwardCount: t.carryForwardCount,
          lastReportedDate: t.lastReportedDate,
          expectedDeadline: t.expectedDeadline,
        })),
      },
      tasks: allTasks,
      emails,
      employeeInsights,
      drafts,
      activities: safeActivities,
      syncHistory,
      config: isAdmin
        ? {
            id: config.id,
            accountEmail: config.accountEmail,
            selectedFolders,
            includeSentItems: config.includeSentItems,
            scanIntervalMinutes: config.scanIntervalMinutes,
            matchingSensitivity: config.matchingSensitivity,
            missingReportThreshold: config.missingReportThreshold,
            stagnantThresholdDays: config.stagnantThresholdDays,
            overdueDefaultDays: config.overdueDefaultDays,
            expectedReportFrequency: config.expectedReportFrequency,
            draftTone: config.draftTone,
            autoDraftOverdue: config.autoDraftOverdue,
            lastSyncedAt: config.lastSyncedAt,
            lastSyncStatus: config.lastSyncStatus,
            lastSyncError: config.lastSyncError,
          }
        : null,
      connection: connectionStatus,
    });
  } catch (err: any) {
    console.error('[API /api/email-agent/overview GET]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Email Intelligence workspace' },
      { status: 500 },
    );
  }
}
