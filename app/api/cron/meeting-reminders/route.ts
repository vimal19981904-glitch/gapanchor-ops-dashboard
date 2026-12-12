import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formatToIst, getUnifiedCalendarEvents } from '@/lib/microsoft-calendar';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const REMINDER_CONFIG_SERVICE = 'calendar_meeting_reminders';
const DEFAULT_NTFY_URL = 'https://ntfy.sh/gapanchor-leads-alert';
const DEFAULT_ICON_URL = 'https://gapanchor-ops-dashboard-two.vercel.app/gaplink-logo.png';

function isAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const workerSecret = process.env.WORKER_SECRET || process.env.WACRM_WORKER_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  const xWorker = req.headers.get('x-worker-secret') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) return true;
  if (workerSecret && xWorker === workerSecret) return true;
  if (cronSecret && xWorker === cronSecret) return true;
  return false;
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const now = Date.now();
    const startIso = new Date(now).toISOString();
    const endIso = new Date(now + 15 * 60 * 1000).toISOString();

    const events = await getUnifiedCalendarEvents({
      startDate: startIso,
      endDate: endIso,
    });

    // Load recently alerted meeting IDs to prevent duplicate alerts
    const cfg = await prisma.integrationConfig.findUnique({
      where: { service: REMINDER_CONFIG_SERVICE },
    });
    let alertedIds: string[] = [];
    try {
      if (cfg?.metadata) {
        const parsed = JSON.parse(cfg.metadata);
        if (Array.isArray(parsed.alertedIds)) alertedIds = parsed.alertedIds;
      }
    } catch {}
    const alertedSet = new Set(alertedIds);

    const ntfyUrl = process.env.NTFY_TOPIC_URL || DEFAULT_NTFY_URL;
    const newlyAlerted: string[] = [];

    for (const ev of events) {
      if (!ev.startIso) continue;
      const startMs = new Date(ev.startIso).getTime();
      if (Number.isNaN(startMs)) continue;

      const minsUntil = Math.round((startMs - now) / 60000);
      if (minsUntil < 1 || minsUntil > 15) continue;

      const dedupeKey = `${ev.id}_${ev.startIso}`;
      if (alertedSet.has(dedupeKey)) continue;

      const title = (ev.subject || 'Upcoming Meeting').replace(/[&<>"]/g, ' ').trim();
      const istTime = formatToIst(ev.startIso);
      const externalAttendee = (ev.attendees || []).find(
        (a) => a.email && !a.email.toLowerCase().includes('gapanchor') && !a.email.toLowerCase().includes('avpartners'),
      );
      const attendeeNames = (ev.attendees || []).map((a) => a.name || a.email).filter(Boolean);

      // Enrich lead name & course from Enquiry if available
      let whoLabel = externalAttendee?.name || externalAttendee?.email?.split('@')[0] || '';
      let courseLabel = '';
      if (externalAttendee?.email) {
        const matched = await prisma.enquiry.findFirst({
          where: { email: { equals: externalAttendee.email, mode: 'insensitive' } },
          select: { participantName: true, trainingType: true, topic: true },
        }).catch(() => null);
        if (matched) {
          if (matched.participantName) whoLabel = matched.participantName;
          courseLabel = matched.trainingType || matched.topic || '';
        }
      }

      if (!whoLabel) {
        const titleName = title.match(/[-–—:]\s*(.+)$/);
        if (titleName?.[1]?.trim()) whoLabel = titleName[1].trim();
      }

      const cleanWho = whoLabel.replace(/[&<>"]/g, ' ').trim();
      const cleanCourse = courseLabel.replace(/[&<>"]/g, ' ').trim();
      const alexaSpeech = cleanWho && cleanCourse
        ? `Hey GapAnchor team, your meeting with ${cleanWho} regarding ${cleanCourse} starts in ${minsUntil} minutes.`
        : cleanWho
        ? `Hey GapAnchor team, your meeting with ${cleanWho} starts in ${minsUntil} minutes.`
        : `Hey GapAnchor team, your meeting ${title} starts in ${minsUntil} minutes.`;

      // 1. Send ntfy push notification with PNG logo
      await fetch(ntfyUrl, {
        method: 'POST',
        headers: {
          Title: `Meeting in ${minsUntil} mins: ${title.slice(0, 60)}`,
          Priority: 'high',
          Icon: DEFAULT_ICON_URL,
          Click: 'https://gapanchor-ops-dashboard-two.vercel.app/calendar',
        },
        body: `Starts at ${istTime} IST${cleanCourse ? ` · ${cleanCourse}` : ''}\n${attendeeNames.length ? `Attendees: ${attendeeNames.slice(0, 3).join(', ')}` : 'GapAnchor Calendar'}`,
      }).catch(() => null);

      // 2. Optional Voice Monkey Alexa announcement if token is configured
      const vmToken = process.env.VOICEMONKEY_TOKEN;
      const vmDevice = process.env.VOICEMONKEY_DEVICE || 'office-echo-jaa5y';
      if (vmToken) {
        await fetch('https://api-v3.voicemonkey.io/announce', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: vmToken,
            device: vmDevice,
            speech: alexaSpeech,
          }),
        }).catch(() => null);
      }

      alertedSet.add(dedupeKey);
      newlyAlerted.push(dedupeKey);
    }

    if (newlyAlerted.length > 0) {
      const trimmed = Array.from(alertedSet).slice(-100);
      await prisma.integrationConfig.upsert({
        where: { service: REMINDER_CONFIG_SERVICE },
        create: {
          service: REMINDER_CONFIG_SERVICE,
          connected: true,
          metadata: JSON.stringify({ alertedIds: trimmed }),
          lastSynced: new Date(),
        },
        update: {
          connected: true,
          metadata: JSON.stringify({ alertedIds: trimmed }),
          lastSynced: new Date(),
        },
      });
    }

    return NextResponse.json({
      success: true,
      checked: events.length,
      alerted: newlyAlerted.length,
    });
  } catch (err: any) {
    console.error('[POST /api/cron/meeting-reminders]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Meeting reminder check failed' },
      { status: 500 },
    );
  }
}
