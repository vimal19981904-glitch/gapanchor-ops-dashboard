/**
 * Microsoft Graph Teams Transcript Poller
 *
 * Polls Microsoft Graph directly (app-only Client Credentials, no OneDrive/Power Automate)
 * via /users/{userId}/onlineMeetings/getAllTranscripts, cleans VTT into readable
 * speaker + timestamp text, deduplicates & retries with 24h backoff in
 * `processed_transcripts`, matches leads, and runs the existing AI summary + 1-10 scoring.
 */

import { prisma } from '@/lib/prisma';
import {
  extractTranscriptMetadata,
  resolveTargetEnquiry,
} from '@/lib/bookings-transcript-matcher';
import { analyzeTranscript } from '@/lib/transcript-ai-analyzer';

export const POLLER_CONFIG_SERVICE = 'teams_transcript_poller';

export interface PollerRunSummary {
  success: boolean;
  runAt: string;
  organizersChecked: string[];
  discovered: number;
  processed: number;
  needsReview: number;
  duplicatesSkipped: number;
  retried: number;
  failed: number;
  error?: string;
}

const INTERNAL_EMAIL_PATTERNS = [
  '@gapanchor.com',
  'gapanchor',
  'avpartners.consultants@outlook.com',
  'avpartners',
  'contact@gapanchor',
  'admin@gapanchor',
  'enquiry@gapanchor',
  'training@gapanchor',
];

function isInternalEmail(email?: string | null): boolean {
  if (!email) return true;
  const lower = email.toLowerCase().trim();
  if (!lower.includes('@')) return true;
  const extra = (process.env.INTERNAL_TEAM_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return (
    INTERNAL_EMAIL_PATTERNS.some((pat) => lower.includes(pat)) ||
    extra.some((pat) => lower.includes(pat))
  );
}

export function getConfiguredOrganizers(): string[] {
  const raw =
    process.env.TEAMS_ORGANIZER_EMAIL ||
    process.env.TEAMS_TRANSCRIPT_ORGANIZER ||
    'contact@gapanchor.com';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Acquires an app-only Microsoft Graph token via Client Credentials flow.
 * Prefers dedicated TEAMS_GRAPH_* env vars if set, falling back to MICROSOFT_*.
 */
export async function getAppOnlyGraphToken(): Promise<{
  accessToken: string;
} | null> {
  const clientId =
    process.env.TEAMS_GRAPH_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID;
  const clientSecret =
    process.env.TEAMS_GRAPH_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET;
  const tenantId =
    process.env.TEAMS_GRAPH_TENANT_ID || process.env.MICROSOFT_TENANT_ID;

  if (!clientId || !clientSecret || !tenantId) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'client_credentials',
    scope: 'https://graph.microsoft.com/.default',
  });

  const res = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Entra token error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) return null;
  return { accessToken: data.access_token };
}

/**
 * Cleans raw WEBVTT into readable `[HH:MM:SS] Speaker Name: dialogue` text
 * and computes duration in minutes from VTT cues.
 */
export function cleanVttTranscript(rawVtt: string): {
  cleanedText: string;
  durationMinutes: number;
  speakers: string[];
} {
  const normalized = (rawVtt || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const entries: Array<{ timestamp: string; speaker: string; text: string }> = [];
  const speakerSet = new Set<string>();

  let currentTimestamp = '';
  let firstSec: number | null = null;
  let lastSec: number | null = null;

  const parseSec = (ts: string): number => {
    const m = ts.match(/^(\d{2}):(\d{2}):(\d{2})/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === 'WEBVTT' || /^\d+$/.test(line)) continue;

    const tsMatch = line.match(
      /^(\d{2}:\d{2}:\d{2})(?:\.\d{3})?\s*-->\s*(\d{2}:\d{2}:\d{2})(?:\.\d{3})?/,
    );
    if (tsMatch) {
      currentTimestamp = tsMatch[1];
      const s = parseSec(tsMatch[1]);
      const e = parseSec(tsMatch[2]);
      if (firstSec === null) firstSec = s;
      lastSec = e;
      continue;
    }

    // Parse <v Speaker Name>Text</v>
    const vMatch = line.match(/<v\s+([^>]+)>(.*)$/i);
    if (vMatch) {
      const speaker = vMatch[1].trim().replace(/\s+/g, ' ');
      const text = vMatch[2].replace(/<\/v>/gi, '').replace(/<[^>]+>/g, '').trim();
      if (speaker) speakerSet.add(speaker);
      if (text) {
        const last = entries[entries.length - 1];
        if (last && last.speaker === speaker && entries.length > 0) {
          last.text = `${last.text} ${text}`.trim();
        } else {
          entries.push({
            timestamp: currentTimestamp || '00:00:00',
            speaker: speaker || 'Speaker',
            text,
          });
        }
      }
      continue;
    }

    const plain = line.replace(/<[^>]+>/g, '').trim();
    if (plain) {
      const last = entries[entries.length - 1];
      if (last) {
        last.text = `${last.text} ${plain}`.trim();
      } else {
        entries.push({
          timestamp: currentTimestamp || '00:00:00',
          speaker: 'Speaker',
          text: plain,
        });
      }
    }
  }

  const cleanedText =
    entries.length > 0
      ? entries.map((e) => `[${e.timestamp}] ${e.speaker}: ${e.text}`).join('\n')
      : normalized.trim();

  const durationMinutes =
    firstSec !== null && lastSec !== null && lastSec > firstSec
      ? Math.max(1, Math.round((lastSec - firstSec) / 60))
      : 0;

  return {
    cleanedText,
    durationMinutes,
    speakers: Array.from(speakerSet),
  };
}

function computeNextBackoffDate(attempts: number): Date {
  // 2m, 5m, 15m, 30m, 60m, 120m (capped at 2h)
  const delaysMin = [2, 5, 15, 30, 60, 120];
  const mins = delaysMin[Math.min(Math.max(0, attempts - 1), delaysMin.length - 1)];
  return new Date(Date.now() + mins * 60 * 1000);
}

async function resolveOrganizerUserId(
  accessToken: string,
  organizerEmail: string,
): Promise<{ userId: string; email: string } | null> {
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(organizerEmail)}?$select=id,mail,userPrincipalName`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Cannot resolve organizer "${organizerEmail}" (${res.status}): ${err.slice(0, 180)}`);
  }
  const user = (await res.json()) as { id?: string; mail?: string; userPrincipalName?: string };
  if (!user.id) return null;
  return {
    userId: user.id,
    email: user.mail || user.userPrincipalName || organizerEmail,
  };
}

async function fetchCalendarCustomerInfo(
  accessToken: string,
  organizerUserId: string,
  options: {
    subject?: string | null;
    startDateTime?: string | null;
    fallbackDateTime?: string | null;
    joinWebUrl?: string | null;
  },
): Promise<{
  email: string | null;
  phone: string | null;
  name: string | null;
}> {
  try {
    const anchorIso = options.startDateTime || options.fallbackDateTime;
    const anchorMs = anchorIso ? new Date(anchorIso).getTime() : Date.now();
    if (Number.isNaN(anchorMs)) return { email: null, phone: null, name: null };

    const winStart = new Date(anchorMs - 4 * 60 * 60 * 1000).toISOString();
    const winEnd = new Date(anchorMs + 4 * 60 * 60 * 1000).toISOString();

    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(
      organizerUserId,
    )}/calendarView?startDateTime=${encodeURIComponent(winStart)}&endDateTime=${encodeURIComponent(
      winEnd,
    )}&$top=25&$select=subject,start,attendees,body,onlineMeeting`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return { email: null, phone: null, name: null };

    const data = (await res.json()) as { value?: any[] };
    const events = Array.isArray(data.value) ? data.value : [];
    if (events.length === 0) return { email: null, phone: null, name: null };

    const normSubj = (options.subject || '').toLowerCase().trim();
    const matchedEvent =
      events.find((ev) => {
        const evJoin = String(ev?.onlineMeeting?.joinUrl || '').toLowerCase();
        if (options.joinWebUrl && evJoin) {
          // Compare decoded thread ID if present (19:meeting_...)
          const threadMatch = options.joinWebUrl.match(/19[:%]meeting_[^/&?%]+/i);
          if (threadMatch && evJoin.includes(threadMatch[0].replace('%3a', ':').toLowerCase())) {
            return true;
          }
        }
        const evSubj = String(ev?.subject || '').toLowerCase().trim();
        return Boolean(normSubj && evSubj && evSubj === normSubj);
      }) ||
      events.find((ev) => {
        const evSubj = String(ev?.subject || '').toLowerCase().trim();
        return Boolean(normSubj && evSubj && (evSubj.includes(normSubj) || normSubj.includes(evSubj)));
      });

    if (!matchedEvent) return { email: null, phone: null, name: null };

    // 1. Check Calendar Event attendees for external email
    let foundEmail: string | null = null;
    for (const att of matchedEvent.attendees || []) {
      const addr = att?.emailAddress?.address;
      if (addr && !isInternalEmail(addr)) {
        foundEmail = String(addr).trim().toLowerCase();
        break;
      }
    }

    // 2. Parse Bookings "Customer Info" block inside Calendar Event HTML/text body
    const rawHtml = String(matchedEvent?.body?.content || '');
    const cleanText = rawHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&');

    if (!foundEmail) {
      const emailMatch = cleanText.match(/Email\s*:\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
      if (emailMatch?.[1] && !isInternalEmail(emailMatch[1])) {
        foundEmail = emailMatch[1].trim().toLowerCase();
      }
    }

    let foundPhone: string | null = null;
    const phoneMatch = cleanText.match(/Phone(?:\s*Number)?\s*:\s*([^\r\n]+)/i);
    if (phoneMatch?.[1]) {
      const digits = phoneMatch[1].replace(/\D/g, '');
      if (digits.length >= 8) {
        foundPhone = phoneMatch[1].trim();
      }
    }

    let foundName: string | null = null;
    const nameMatch = cleanText.match(/Name\s*:\s*([^\r\n]+)/i);
    if (nameMatch?.[1]) {
      const candidate = nameMatch[1].trim();
      if (candidate && !candidate.toLowerCase().includes('gapanchor')) {
        foundName = candidate;
      }
    }

    return { email: foundEmail, phone: foundPhone, name: foundName };
  } catch {
    return { email: null, phone: null, name: null };
  }
}

async function fetchMeetingDetails(
  accessToken: string,
  organizerUserId: string,
  meetingId: string,
  fallbackDateTime?: string | null,
): Promise<{
  subject: string | null;
  startDateTime: string | null;
  endDateTime: string | null;
  externalEmails: string[];
  externalPhones: string[];
  externalNames: string[];
}> {
  try {
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(organizerUserId)}/onlineMeetings/${encodeURIComponent(meetingId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) {
      return {
        subject: null,
        startDateTime: null,
        endDateTime: null,
        externalEmails: [],
        externalPhones: [],
        externalNames: [],
      };
    }
    const mtg = (await res.json()) as any;
    const attendees: any[] = mtg?.participants?.attendees || [];
    const externalEmails: string[] = [];
    const externalPhones: string[] = [];
    const externalNames: string[] = [];

    for (const att of attendees) {
      const upn = att?.upn || att?.identity?.user?.userPrincipalName || '';
      const disp = att?.identity?.user?.displayName || '';
      if (upn && !isInternalEmail(upn)) {
        externalEmails.push(upn.trim().toLowerCase());
      }
      if (disp && !disp.toLowerCase().includes('gapanchor')) {
        externalNames.push(disp.trim());
      }
    }

    // Extract Bookings Customer Info (Email, Phone, Name) from the Calendar Event body
    const calInfo = await fetchCalendarCustomerInfo(accessToken, organizerUserId, {
      subject: mtg?.subject || null,
      startDateTime: mtg?.startDateTime || null,
      fallbackDateTime,
      joinWebUrl: mtg?.joinWebUrl || mtg?.joinUrl || null,
    });

    if (calInfo.email && !externalEmails.includes(calInfo.email)) {
      externalEmails.unshift(calInfo.email);
    }
    if (calInfo.phone) {
      externalPhones.push(calInfo.phone);
    }
    if (calInfo.name && !externalNames.includes(calInfo.name)) {
      externalNames.unshift(calInfo.name);
    }

    return {
      subject: mtg?.subject || null,
      startDateTime: mtg?.startDateTime || null,
      endDateTime: mtg?.endDateTime || null,
      externalEmails,
      externalPhones,
      externalNames,
    };
  } catch {
    return {
      subject: null,
      startDateTime: null,
      endDateTime: null,
      externalEmails: [],
      externalPhones: [],
      externalNames: [],
    };
  }
}

async function processSingleTranscript(
  accessToken: string,
  organizerUserId: string,
  organizerEmail: string,
  item: {
    transcriptId: string;
    meetingId: string;
    createdDateTime?: string;
    transcriptContentUrl?: string;
    recheckNeedsReview?: boolean;
  },
): Promise<'COMPLETED' | 'NEEDS_REVIEW' | 'DUPLICATE' | 'RETRY_SCHEDULED' | 'FAILED'> {
  const { transcriptId, meetingId } = item;

  // 1. Check existing dedupe record
  const existing = await prisma.processedTranscript.findUnique({
    where: { transcriptId },
  });

  if (existing && existing.status === 'COMPLETED') {
    return 'DUPLICATE';
  }
  // If previously NEEDS_REVIEW and flagged recently (<= 14 days), allow re-matching against new leads/calendar info
  if (existing && existing.status === 'NEEDS_REVIEW' && !item.recheckNeedsReview) {
    return 'DUPLICATE';
  }

  // Enforce 24h retry ceiling ONLY for transient VTT download retries (PENDING)
  if (existing && existing.status === 'PENDING' && !item.recheckNeedsReview) {
    const ageMs = Date.now() - existing.firstSeenAt.getTime();
    if (ageMs > 24 * 60 * 60 * 1000) {
      await prisma.processedTranscript.update({
        where: { id: existing.id },
        data: {
          status: 'FAILED',
          nextRetryAt: null,
          error: existing.error || 'Exceeded 24-hour retry window',
        },
      });
      return 'FAILED';
    }
  }

  // Upsert PROCESSING state
  const record = await prisma.processedTranscript.upsert({
    where: { transcriptId },
    create: {
      transcriptId,
      meetingId,
      organizerEmail,
      status: 'PROCESSING',
      attempts: 1,
      lastAttemptAt: new Date(),
    },
    update: {
      status: 'PROCESSING',
      attempts: { increment: 1 },
      lastAttemptAt: new Date(),
    },
  });

  try {
    // 2. Download VTT content from Graph
    const contentUrl = item.transcriptContentUrl
      ? item.transcriptContentUrl.includes('$format')
        ? item.transcriptContentUrl
        : `${item.transcriptContentUrl}${item.transcriptContentUrl.includes('?') ? '&' : '?'}$format=text/vtt`
      : `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(organizerUserId)}/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts/${encodeURIComponent(transcriptId)}/content?$format=text/vtt`;

    const vttRes = await fetch(contentUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'text/vtt, text/plain',
      },
    });

    if (!vttRes.ok) {
      const errBody = await vttRes.text().catch(() => '');
      throw new Error(`Graph VTT download HTTP ${vttRes.status}: ${errBody.slice(0, 180)}`);
    }

    const rawVtt = await vttRes.text();
    if (!rawVtt || rawVtt.trim().length < 15) {
      throw new Error('Downloaded VTT transcript is empty or not ready yet');
    }

    const { cleanedText, durationMinutes: vttDuration } = cleanVttTranscript(rawVtt);

    // 3. Fetch meeting details & Calendar Bookings Customer Info (Email, Phone, Name)
    const meeting = await fetchMeetingDetails(
      accessToken,
      organizerUserId,
      meetingId,
      item.createdDateTime || existing?.meetingDate?.toISOString() || null,
    );
    const titleHint = meeting.subject || `Teams Meeting ${meetingId.slice(0, 10)}`;
    const meta = extractTranscriptMetadata(cleanedText, titleHint);
    if (meeting.subject) {
      meta.rawTitle = meeting.subject;
      // Extract candidate name from "IT support & Training - <Name>"
      const titleNameMatch = meeting.subject.match(/IT\s+support\s*&\s*Training\s*[-–—:]\s*(.+)$/i);
      if (titleNameMatch?.[1]?.trim()) {
        meta.customerName = titleNameMatch[1].trim();
      }
    }

    const meetingDate =
      (meeting.startDateTime && new Date(meeting.startDateTime)) ||
      (item.createdDateTime && new Date(item.createdDateTime)) ||
      meta.meetingDate ||
      new Date();

    let durationMinutes = vttDuration || meta.durationMinutes || 0;
    if (!durationMinutes && meeting.startDateTime && meeting.endDateTime) {
      const diff =
        new Date(meeting.endDateTime).getTime() - new Date(meeting.startDateTime).getTime();
      if (diff > 0) durationMinutes = Math.max(1, Math.round(diff / 60000));
    }

    // 4. Lead Matching (Primary: Calendar Customer Info / attendee email -> Phone -> Title/Name)
    const primaryEmail = meeting.externalEmails[0];
    const primaryPhone = meeting.externalPhones[0];
    const primaryName =
      meeting.externalNames[0] ||
      (meta.customerName !== 'Unknown Candidate' ? meta.customerName : undefined);

    const resolved = await resolveTargetEnquiry(prisma, meta, {
      directEmail: primaryEmail,
      directPhone: primaryPhone,
      directName: primaryName,
    });

    if (!resolved.enquiry) {
      // No match: store in Needs Review queue — never drop it
      await prisma.processedTranscript.update({
        where: { id: record.id },
        data: {
          status: 'NEEDS_REVIEW',
          meetingTitle: meeting.subject || meta.rawTitle,
          meetingDate,
          durationMinutes,
          attendeeEmails: meeting.externalEmails.join(', ') || null,
          cleanedTranscript: cleanedText,
          nextRetryAt: null,
          processedAt: new Date(),
          error: 'No matching lead found (saved for manual review)',
        },
      });
      return 'NEEDS_REVIEW';
    }

    // 5. Idempotency check on LeadCall before inserting
    const existingCall = await prisma.leadCall.findFirst({
      where: {
        OR: [{ driveFileId: transcriptId }, { teamsMeetingId: meetingId }],
      },
    });

    if (existingCall) {
      await prisma.processedTranscript.update({
        where: { id: record.id },
        data: {
          status: 'COMPLETED',
          enquiryId: existingCall.enquiryId,
          leadCallId: existingCall.id,
          meetingTitle: meeting.subject || meta.rawTitle,
          meetingDate,
          durationMinutes,
          cleanedTranscript: cleanedText,
          nextRetryAt: null,
          processedAt: new Date(),
          error: null,
        },
      });
      return 'DUPLICATE';
    }

    // 6. Run AI summary + 1-10 score + follow-up commitments
    const candidateName =
      resolved.enquiry.participantName || primaryName || 'Candidate';
    const analysis = await analyzeTranscript(cleanedText, candidateName);
    const finalDuration = durationMinutes || analysis.durationMinutes || 1;
    const safeFollowUpDate =
      analysis.followUpDate && !Number.isNaN(new Date(analysis.followUpDate).getTime())
        ? new Date(analysis.followUpDate)
        : new Date(Date.now() + 24 * 3600 * 1000);

    // 7. Save LeadCall + update Enquiry atomically
    const newCall = await prisma.leadCall.create({
      data: {
        enquiryId: resolved.enquiry.id,
        callDate: meetingDate,
        durationMinutes: finalDuration,
        candidateTalkPct: analysis.candidateTalkPct,
        score: analysis.score,
        summary: analysis.summary,
        customerExperience: analysis.customerExperience,
        clientNeed: analysis.clientNeed,
        budget: analysis.budget,
        timeline: analysis.timeline,
        decisionMaker: analysis.decisionMaker,
        objections: analysis.objections,
        counterPitch: analysis.counterPitch,
        verbatimQuotes: JSON.stringify(analysis.verbatimQuotes),
        rubricBreakdown: JSON.stringify(analysis.rubricBreakdown),
        whatsappDraft: analysis.whatsappDraft,
        nextAction: analysis.nextAction,
        fullTranscript: cleanedText,
        teamsMeetingId: meetingId,
        driveFileId: transcriptId,
      },
    });

    await prisma.enquiry.update({
      where: { id: resolved.enquiry.id },
      data: {
        callScore: analysis.score,
        callFollowUpDate: safeFollowUpDate,
        hasRedFlag: analysis.hasRedFlag,
        redFlagReason: analysis.redFlagReason,
        redFlagDismissed: false,
        status:
          resolved.enquiry.status === 'Open' || resolved.enquiry.status === 'Pending'
            ? 'Talked'
            : resolved.enquiry.status,
        contactStatus: 'Talked',
        lastMessage: `[Call: ${analysis.score}/10] ${analysis.summary.slice(0, 150)}`,
        ...(primaryEmail && !resolved.enquiry.email ? { email: primaryEmail } : {}),
      },
    });

    await prisma.processedTranscript.update({
      where: { id: record.id },
      data: {
        status: 'COMPLETED',
        enquiryId: resolved.enquiry.id,
        leadCallId: newCall.id,
        meetingTitle: meeting.subject || meta.rawTitle,
        meetingDate,
        durationMinutes: finalDuration,
        attendeeEmails: meeting.externalEmails.join(', ') || null,
        cleanedTranscript: cleanedText,
        nextRetryAt: null,
        processedAt: new Date(),
        error: null,
      },
    });

    return 'COMPLETED';
  } catch (err: any) {
    const errMsg = err?.message || 'Transcript processing error';
    const ageMs = Date.now() - record.firstSeenAt.getTime();
    const expired = ageMs >= 24 * 60 * 60 * 1000;

    await prisma.processedTranscript.update({
      where: { id: record.id },
      data: {
        status: expired ? 'FAILED' : 'PENDING',
        nextRetryAt: expired ? null : computeNextBackoffDate(record.attempts),
        error: errMsg.slice(0, 1000),
      },
    });

    return expired ? 'FAILED' : 'RETRY_SCHEDULED';
  }
}

/**
 * Main 5-minute polling entry point (called by Server B worker and "Sync now" API).
 */
export async function runTeamsTranscriptPollCycle(): Promise<PollerRunSummary> {
  const runAt = new Date();
  const organizers = getConfiguredOrganizers();
  const summary: PollerRunSummary = {
    success: true,
    runAt: runAt.toISOString(),
    organizersChecked: organizers,
    discovered: 0,
    processed: 0,
    needsReview: 0,
    duplicatesSkipped: 0,
    retried: 0,
    failed: 0,
  };

  try {
    const tokenInfo = await getAppOnlyGraphToken();
    if (!tokenInfo?.accessToken) {
      summary.success = false;
      summary.error =
        'Microsoft Graph app-only credentials missing (MICROSOFT_CLIENT_ID / SECRET / TENANT_ID).';
      await savePollerState(summary);
      return summary;
    }

    const existingConfig = await prisma.integrationConfig.findUnique({
      where: { service: POLLER_CONFIG_SERVICE },
    });
    let prevMeta: Record<string, any> = {};
    try {
      if (existingConfig?.metadata) prevMeta = JSON.parse(existingConfig.metadata);
    } catch {}

    // Look back 15 mins before last successful run (or 48h on first run) so delayed transcripts aren't missed
    const lastSuccessMs = prevMeta.lastSuccessAt
      ? new Date(prevMeta.lastSuccessAt).getTime()
      : Date.now() - 48 * 60 * 60 * 1000;
    const startIso = new Date(Math.max(0, lastSuccessMs - 15 * 60 * 1000))
      .toISOString()
      .replace(/\.\d{3}Z$/, 'Z');
    const endIso = runAt.toISOString().replace(/\.\d{3}Z$/, 'Z');

    for (const orgEmail of organizers) {
      const orgUser = await resolveOrganizerUserId(tokenInfo.accessToken, orgEmail);
      if (!orgUser) continue;

      // 1. Poll Graph getAllTranscripts for this organizer
      const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(orgUser.userId)}/onlineMeetings/getAllTranscripts(meetingOrganizerUserId='${encodeURIComponent(orgUser.userId)}',startDateTime=${startIso},endDateTime=${endIso})`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${tokenInfo.accessToken}` },
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(
          `Graph getAllTranscripts failed for ${orgEmail} (${res.status}): ${errText.slice(0, 220)}`,
        );
      }

      const data = (await res.json()) as { value?: any[] };
      const transcripts = Array.isArray(data.value) ? data.value : [];
      summary.discovered += transcripts.length;

      for (const tr of transcripts) {
        if (!tr?.id || !tr?.meetingId) continue;
        const outcome = await processSingleTranscript(
          tokenInfo.accessToken,
          orgUser.userId,
          orgUser.email,
          {
            transcriptId: tr.id,
            meetingId: tr.meetingId,
            createdDateTime: tr.createdDateTime,
            transcriptContentUrl: tr.transcriptContentUrl,
          },
        );
        if (outcome === 'COMPLETED') summary.processed += 1;
        else if (outcome === 'NEEDS_REVIEW') summary.needsReview += 1;
        else if (outcome === 'DUPLICATE') summary.duplicatesSkipped += 1;
        else if (outcome === 'FAILED') summary.failed += 1;
      }

      // 2. Process any due PENDING retries (from earlier delayed transcripts)
      const dueRetries = await prisma.processedTranscript.findMany({
        where: {
          status: 'PENDING',
          organizerEmail: orgUser.email,
          OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
        },
        take: 20,
      });

      for (const retry of dueRetries) {
        if (!retry.meetingId) continue;
        summary.retried += 1;
        const outcome = await processSingleTranscript(
          tokenInfo.accessToken,
          orgUser.userId,
          orgUser.email,
          {
            transcriptId: retry.transcriptId,
            meetingId: retry.meetingId,
          },
        );
        if (outcome === 'COMPLETED') summary.processed += 1;
        else if (outcome === 'NEEDS_REVIEW') summary.needsReview += 1;
        else if (outcome === 'FAILED') summary.failed += 1;
      }
      // 3. Re-evaluate recent NEEDS_REVIEW (or unmatched) transcripts in case Enquiries or Calendar Customer Info are now present
      const reviewItems = await prisma.processedTranscript.findMany({
        where: {
          organizerEmail: orgUser.email,
          leadCallId: null,
          createdAt: { gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
          OR: [
            { status: 'NEEDS_REVIEW' },
            { status: 'FAILED', error: { contains: 'No matching lead found' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });

      for (const rev of reviewItems) {
        if (!rev.meetingId) continue;
        const outcome = await processSingleTranscript(
          tokenInfo.accessToken,
          orgUser.userId,
          orgUser.email,
          {
            transcriptId: rev.transcriptId,
            meetingId: rev.meetingId,
            createdDateTime: rev.meetingDate?.toISOString(),
            recheckNeedsReview: true,
          },
        );
        if (outcome === 'COMPLETED') {
          summary.processed += 1;
        }
      }
    }

    await savePollerState(summary);
    return summary;
  } catch (err: any) {
    summary.success = false;
    summary.error = err?.message || 'Teams transcript poll cycle failed';
    await savePollerState(summary);
    return summary;
  }
}

async function savePollerState(summary: PollerRunSummary): Promise<void> {
  try {
    const existing = await prisma.integrationConfig.findUnique({
      where: { service: POLLER_CONFIG_SERVICE },
    });
    let prev: Record<string, any> = {};
    try {
      if (existing?.metadata) prev = JSON.parse(existing.metadata);
    } catch {}

    const nextMeta = {
      ...prev,
      lastRunAt: summary.runAt,
      lastSuccessAt: summary.success ? summary.runAt : prev.lastSuccessAt || null,
      lastProcessed: summary.processed,
      lastDiscovered: summary.discovered,
      lastFailed: summary.failed,
      lastNeedsReview: summary.needsReview,
      lastError: summary.error || null,
      organizersChecked: summary.organizersChecked,
    };

    await prisma.integrationConfig.upsert({
      where: { service: POLLER_CONFIG_SERVICE },
      create: {
        service: POLLER_CONFIG_SERVICE,
        connected: summary.success,
        metadata: JSON.stringify(nextMeta),
        lastSynced: new Date(),
      },
      update: {
        connected: summary.success,
        metadata: JSON.stringify(nextMeta),
        lastSynced: new Date(),
      },
    });
  } catch (err) {
    console.error('[Teams Poller] Failed to save state:', err);
  }
}
