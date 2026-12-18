import { prisma } from '@/lib/prisma';
import { cleanTeamsMeetingUrl } from '@/lib/teams-utils';
import { MASTER_ADMIN_EMAIL, type SessionUser } from '@/lib/auth/rbac-constants';

export const GAPANCHOR_CALENDAR_EMAIL = 'contact@gapanchor.com';
export const IT_SUPPORT_BOOKINGS_ORGANIZER = 'gapanchortraining@gapanchor.com';

export type MeetingPlatform = 'google_meet' | 'teams' | 'zoom' | 'in_person' | 'other';
export type GapAnchorEventCategory =
  | 'it_support'
  | 'manhattan_active'
  | 'manhattan_proactive'
  | 'blue_yonder'
  | 'restricted_training';

export interface GapAnchorCalendarEvent {
  id: string;
  title: string;
  description: string;
  cleanDescription?: string;
  location: string;
  start: string;
  end: string;
  isAllDay: boolean;
  isCancelled?: boolean;
  durationText: string;
  platform: MeetingPlatform;
  platformName: string;
  joinUrl: string | null;
  attendees: { email: string; name?: string; responseStatus?: string }[];
  organizer?: { email: string; name?: string };
  assignedStaff?: string;
  serviceName?: string;
  categories?: string[];
  webLink?: string;
  htmlLink?: string;
  isDemo?: boolean;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  scmProgram?: string;
  meetingId?: string;
  passcode?: string;
  eventCategory: GapAnchorEventCategory;
  sourceCalendar: string;
}

export interface GapAnchorCalendarStatus {
  connected: boolean;
  configured: boolean;
  email: string;
  lastSynced?: string | null;
  connectionType: 'microsoft_graph';
  authMode?: 'delegated' | 'application' | null;
  error?: string | null;
}

export interface ExtractedBookingInfo {
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  serviceName?: string;
  assignedStaff?: string;
  scmProgram?: string;
  meetingId?: string;
  passcode?: string;
  cleanDescription: string;
}

// ─── ROLE HELPERS ────────────────────────────────────────────────────────
export function isCalendarAdminUser(user: SessionUser | null | undefined): boolean {
  if (!user) return false;
  return (
    user.role === 'admin' ||
    user.role === 'administrator' ||
    (user.email || '').trim().toLowerCase() === MASTER_ADMIN_EMAIL
  );
}

/**
 * Classifies an event from contact@gapanchor.com into IT Support (employee-visible)
 * vs restricted training / internal sessions (admin-only). Fail-closed for unknown events.
 */
export function classifyGapAnchorEvent(input: {
  title?: string;
  organizerEmail?: string;
  serviceName?: string;
}): GapAnchorEventCategory {
  const title = (input.title || '').toLowerCase();
  const org = (input.organizerEmail || '').trim().toLowerCase();
  const service = (input.serviceName || '').trim().toLowerCase();

  // Check explicit restricted training/session subjects first
  if (title.includes('manhattan') && title.includes('proactive')) {
    return 'manhattan_proactive';
  }
  if (title.includes('manhattan')) {
    return 'manhattan_active';
  }
  if (title.includes('blue yonder') || title.includes('blueyonder')) {
    return 'blue_yonder';
  }
  if (
    /\b(o9\s*solution|o9\b|kinaxis|sap|batch\s*[-\d]|webinar|generative\s*ai|gapanchor\s*discussion|internal)\b/i.test(
      title,
    )
  ) {
    return 'restricted_training';
  }

  // Verified IT Support Bookings (organized by gapanchortraining@gapanchor.com or titled IT support)
  if (
    org === IT_SUPPORT_BOOKINGS_ORGANIZER ||
    /\bit\s*support\b/i.test(title) ||
    /\bit\s*support\b/i.test(service)
  ) {
    return 'it_support';
  }

  // Fail closed: any unclassified calendar event stays restricted to administrators
  return 'restricted_training';
}

export function isEmployeeAllowedEvent(event: Pick<GapAnchorCalendarEvent, 'eventCategory'>): boolean {
  return event.eventCategory === 'it_support';
}

export function filterCalendarEventsForUser<
  T extends Pick<GapAnchorCalendarEvent, 'eventCategory'>,
>(events: T[], user: SessionUser | null | undefined): T[] {
  if (!user || user.isActive === false) return [];
  if (isCalendarAdminUser(user) || user.role === 'DEMO' || user.isDemo) {
    return events;
  }
  return events.filter((ev) => isEmployeeAllowedEvent(ev));
}

// ─── TOKEN RESOLUTION (STRICTLY contact@gapanchor.com) ───────────────────
export async function getGapAnchorCalendarAccess(): Promise<{
  token: string | null;
  authMode: 'delegated' | 'application' | null;
  lastSynced?: string | null;
  error?: string | null;
}> {
  let tokenError: string | null = null;

  // 1. Primary: Microsoft Graph delegated OAuth token connected for contact@gapanchor.com
  const config = await prisma.integrationConfig.findUnique({
    where: { service: 'microsoft_graph' },
  });

  if (config?.metadata) {
    try {
      const meta = JSON.parse(config.metadata);
      const acct = String(meta.accountEmail || '').trim().toLowerCase();

      if (acct && acct !== GAPANCHOR_CALENDAR_EMAIL) {
        tokenError = `Connected Microsoft account (${acct}) is not ${GAPANCHOR_CALENDAR_EMAIL}.`;
      } else {
        const { refreshToken, accessToken, expiresAt } = meta;
        if (accessToken && expiresAt && Date.now() < expiresAt - 5 * 60 * 1000) {
          return {
            token: accessToken,
            authMode: 'delegated',
            lastSynced: config.lastSynced?.toISOString() || null,
          };
        }

        if (refreshToken) {
          const clientId = process.env.MICROSOFT_CLIENT_ID;
          const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
          const tenantId = process.env.MICROSOFT_TENANT_ID || 'common';

          if (clientId && clientSecret) {
            const params = new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              grant_type: 'refresh_token',
              refresh_token: refreshToken,
              scope:
                'openid profile email Mail.Read Mail.ReadWrite Mail.Send Calendars.Read Calendars.ReadWrite offline_access',
            });

            const tokenRes = await fetch(
              `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: params.toString(),
              },
            );

            if (tokenRes.ok) {
              const tokenData = await tokenRes.json();
              const newAccessToken = tokenData.access_token;
              const newRefreshToken = tokenData.refresh_token || refreshToken;
              const newExpiresAt = Date.now() + (tokenData.expires_in || 3600) * 1000;

              await prisma.integrationConfig.update({
                where: { service: 'microsoft_graph' },
                data: {
                  connected: true,
                  lastSynced: new Date(),
                  metadata: JSON.stringify({
                    ...meta,
                    accountEmail: GAPANCHOR_CALENDAR_EMAIL,
                    accessToken: newAccessToken,
                    refreshToken: newRefreshToken,
                    expiresAt: newExpiresAt,
                  }),
                },
              });

              return {
                token: newAccessToken,
                authMode: 'delegated',
                lastSynced: new Date().toISOString(),
              };
            } else {
              tokenError = 'Microsoft OAuth refresh failed for contact@gapanchor.com.';
            }
          }
        }

        if (accessToken) {
          return {
            token: accessToken,
            authMode: 'delegated',
            lastSynced: config.lastSynced?.toISOString() || null,
          };
        }
      }
    } catch (err: any) {
      tokenError = err?.message || 'Invalid microsoft_graph configuration';
    }
  }

  // 2. Application client credentials fallback strictly for contact@gapanchor.com
  const appTenant = process.env.TEAMS_GRAPH_TENANT_ID;
  const appClientId = process.env.TEAMS_GRAPH_CLIENT_ID;
  const appSecret = process.env.TEAMS_GRAPH_CLIENT_SECRET;
  if (appTenant && appClientId && appSecret) {
    try {
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${appTenant}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: appClientId,
            client_secret: appSecret,
            grant_type: 'client_credentials',
            scope: 'https://graph.microsoft.com/.default',
          }).toString(),
        },
      );
      if (tokenRes.ok) {
        const d = await tokenRes.json();
        if (d.access_token) {
          return {
            token: d.access_token,
            authMode: 'application',
            lastSynced: config?.lastSynced?.toISOString() || null,
          };
        }
      }
    } catch {}
  }

  return {
    token: null,
    authMode: null,
    lastSynced: config?.lastSynced?.toISOString() || null,
    error: tokenError || `Microsoft 365 calendar (${GAPANCHOR_CALENDAR_EMAIL}) is not connected.`,
  };
}

export async function getGapAnchorCalendarStatus(): Promise<GapAnchorCalendarStatus> {
  const access = await getGapAnchorCalendarAccess();
  const configured = Boolean(
    (process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET) ||
      (process.env.TEAMS_GRAPH_TENANT_ID && process.env.TEAMS_GRAPH_CLIENT_ID),
  );

  return {
    connected: Boolean(access.token),
    configured,
    email: GAPANCHOR_CALENDAR_EMAIL,
    lastSynced: access.lastSynced || new Date().toISOString(),
    connectionType: 'microsoft_graph',
    authMode: access.authMode,
    error: access.token ? null : access.error || null,
  };
}

// ─── PARSING & FORMATTING HELPERS ────────────────────────────────────────
export function parseMicrosoftBookingBody(rawBody: string): ExtractedBookingInfo {
  if (!rawBody) return { cleanDescription: '' };

  let text = rawBody
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  text = text.replace(/<style[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<script[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, '\n');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

  const nameMatch = text.match(/(?:Customer\s*Name|Name):\s*([^\r\n]+)/i);
  const emailMatch = text.match(/(?:Customer\s*Email|Email):\s*([^\r\n]+)/i);
  const phoneMatch = text.match(/(?:Customer\s*Phone|Phone(?:\s*Number)?):\s*([^\r\n]+)/i);
  const serviceMatch = text.match(/Service\s*(?:name|Type)?:\s*([^\r\n]+)/i);
  const staffMatch = text.match(/Assigned\s*Staff(?:\s*Group)?:\s*([^\r\n]+)/i);
  const answerMatch =
    text.match(/Answer\s*-\s*([^\r\n]+)/i) ||
    text.match(/What\s+SCM\s+program[^\n]*\n\s*Answer\s*[-:]?\s*([^\r\n]+)/i);
  const meetingIdMatch = text.match(/Meeting\s*ID:\s*([0-9\s]+)/i);
  const passcodeMatch = text.match(/Passcode:\s*([A-Za-z0-9]+)/i);

  const customerName = nameMatch ? nameMatch[1].trim() : undefined;
  const customerEmail = emailMatch ? emailMatch[1].trim() : undefined;
  const customerPhone = phoneMatch ? phoneMatch[1].trim() : undefined;
  const serviceName = serviceMatch ? serviceMatch[1].trim() : undefined;
  const assignedStaff = staffMatch ? staffMatch[1].trim() : undefined;
  const scmProgram = answerMatch ? answerMatch[1].trim() : undefined;
  const meetingId = meetingIdMatch ? meetingIdMatch[1].trim() : undefined;
  const passcode = passcodeMatch ? passcodeMatch[1].trim() : undefined;

  const parts: string[] = [];
  if (customerName) parts.push(`👤 Customer: ${customerName}`);
  if (customerEmail) parts.push(`✉️ ${customerEmail}`);
  if (customerPhone) parts.push(`📞 ${customerPhone}`);
  if (scmProgram) parts.push(`📦 Program: ${scmProgram}`);
  else if (serviceName) parts.push(`🎓 Service: ${serviceName}`);
  if (assignedStaff) parts.push(`👥 Staff: ${assignedStaff}`);
  if (meetingId) parts.push(`🔑 Meeting ID: ${meetingId}`);
  if (passcode) parts.push(`🔒 Passcode: ${passcode}`);

  // Strip verbose Teams footer boilerplate for readable fallback description
  const strippedNoise = text
    .replace(/_{5,}[\s\S]*$/m, '')
    .replace(/Learn more\s+https?:\/\/aka\.ms\/\S+/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const cleanDescription =
    parts.length > 0 ? parts.join('\n') : strippedNoise.slice(0, 400);

  return {
    customerName,
    customerEmail,
    customerPhone,
    serviceName,
    assignedStaff,
    scmProgram,
    meetingId,
    passcode,
    cleanDescription,
  };
}

export function formatDuration(startIso: string, endIso: string, isAllDay: boolean): string {
  if (isAllDay) return 'All Day';
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  const totalMins = Math.max(0, Math.round((e - s) / 60000));
  if (totalMins === 0) return '30m';
  if (totalMins < 60) return `${totalMins}m`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function toIsoTimestamp(rawDt?: string, timeZone?: string, isAllDay?: boolean): string {
  if (!rawDt) return new Date().toISOString();
  if (isAllDay) {
    // Anchor all-day date in IST midnight so calendar day matches local date cleanly
    const datePart = rawDt.slice(0, 10);
    return `${datePart}T00:00:00+05:30`;
  }
  const clean = rawDt.replace(/\.0+$/, '');
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(clean)) return clean;
  if (!timeZone || timeZone.toUpperCase() === 'UTC') return `${clean}Z`;
  if (/india\s*standard\s*time|asia\/kolkata/i.test(timeZone)) return `${clean}+05:30`;
  return `${clean}Z`;
}

function resolvePlatform(evt: {
  onlineMeetingJoinUrl?: string | null;
  bodyText?: string;
  location?: string;
}): { platform: MeetingPlatform; platformName: string; joinUrl: string | null } {
  const direct = evt.onlineMeetingJoinUrl || '';
  const body = evt.bodyText || '';
  const loc = evt.location || '';
  const combined = `${direct} ${loc} ${body}`;

  const teamsMatch = combined.match(/https:\/\/(?:teams\.microsoft\.com|teams\.live\.com)\/[^\s"<>'`]+/i);
  if (teamsMatch) {
    return {
      platform: 'teams',
      platformName: 'Microsoft Teams',
      joinUrl: cleanTeamsMeetingUrl(teamsMatch[0]) || teamsMatch[0],
    };
  }

  const zoomMatch = combined.match(
    /https:\/\/[a-zA-Z0-9_\-.]*\.?zoom\.us\/(?:j\/[0-9]+[^\s"<>'`]*|[^\s"<>'`]+)/i,
  );
  if (zoomMatch) {
    return { platform: 'zoom', platformName: 'Zoom', joinUrl: zoomMatch[0] };
  }

  const meetMatch = combined.match(/https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i);
  if (meetMatch) {
    return { platform: 'google_meet', platformName: 'Google Meet', joinUrl: meetMatch[0] };
  }

  if (/\b(office|room|floor|campus|hub|center|blr|hyd)\b/i.test(loc)) {
    return { platform: 'in_person', platformName: 'In-Person', joinUrl: null };
  }

  return {
    platform: loc.toLowerCase().includes('teams') ? 'teams' : 'other',
    platformName: loc.toLowerCase().includes('teams') ? 'Microsoft Teams' : loc || 'Scheduled',
    joinUrl: null,
  };
}

function isJunkAutomatedDraft(subject: string, body: string): boolean {
  const s = `${subject} ${body}`.toLowerCase();
  return (
    s.includes('ifsc code') ||
    s.includes('account number:') ||
    s.includes('account number :') ||
    s.includes('once the payment is completed')
  );
}

// ─── SWR CACHE + IN-FLIGHT COALESCING (STRICTLY contact@gapanchor.com) ──
const calendarCache = new Map<
  string,
  { events: GapAnchorCalendarEvent[]; fetchedAt: number }
>();
const inFlightFetches = new Map<
  string,
  Promise<{ events: GapAnchorCalendarEvent[]; connected: boolean; error?: string | null }>
>();
const CACHE_TTL_MS = 3 * 60 * 1000;
const STALE_TTL_MS = 15 * 60 * 1000;

export function invalidateGapAnchorCalendarCache(): void {
  calendarCache.clear();
  inFlightFetches.clear();
}

export async function fetchGapAnchorCalendarEvents(options?: {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  forceRefresh?: boolean;
  includeBody?: boolean;
}): Promise<{
  events: GapAnchorCalendarEvent[];
  connected: boolean;
  error?: string | null;
}> {
  const access = await getGapAnchorCalendarAccess();
  if (!access.token) {
    return {
      events: [],
      connected: false,
      error: access.error || `Microsoft 365 calendar (${GAPANCHOR_CALENDAR_EMAIL}) is not connected.`,
    };
  }

  const now = new Date();
  const defaultStart = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString();
  const defaultEnd = new Date(now.getFullYear() + 1, 2, 31, 23, 59, 59).toISOString();
  const start = options?.timeMin || defaultStart;
  const end = options?.timeMax || defaultEnd;
  const maxTotal = Math.min(Math.max(options?.maxResults || 1500, 10), 2500);
  const includeBody = options?.includeBody !== false;
  const cacheKey = `${start}::${end}::${maxTotal}::${includeBody ? 'full' : 'lite'}`;

  const runFetch = async (): Promise<{
    events: GapAnchorCalendarEvent[];
    connected: boolean;
    error?: string | null;
  }> => {
    const existing = inFlightFetches.get(cacheKey);
    if (existing && !options?.forceRefresh) {
      return existing;
    }

    const promise = (async () => {
      const basePath =
        access.authMode === 'application'
          ? `/users/${encodeURIComponent(GAPANCHOR_CALENDAR_EMAIL)}/calendarView`
          : '/me/calendarView';

      const selectFields = [
        'id',
        'subject',
        'start',
        'end',
        'isAllDay',
        'isCancelled',
        'location',
        'attendees',
        'organizer',
        'onlineMeeting',
        'webLink',
        'bodyPreview',
        ...(includeBody ? ['body'] : []),
        'categories',
      ].join(',');

      let nextUrl: string | null =
        `https://graph.microsoft.com/v1.0${basePath}?startDateTime=${encodeURIComponent(start)}&endDateTime=${encodeURIComponent(end)}&$select=${selectFields}&$orderby=start/dateTime&$top=${Math.min(maxTotal, 500)}`;

      const rawItems: any[] = [];
      let pages = 0;
      let lastError: string | null = null;

      while (nextUrl && rawItems.length < maxTotal && pages < 12) {
        pages++;
        const headers: Record<string, string> = {
          Authorization: `Bearer ${access.token}`,
        };
        if (includeBody) {
          headers.Prefer = 'outlook.bodyType="text"';
        }
        const res = await fetch(nextUrl, {
          headers,
          cache: 'no-store',
        });

        if (!res.ok) {
          const errTxt = await res.text().catch(() => res.statusText);
          lastError = `Graph calendar error (${res.status}): ${errTxt.slice(0, 160)}`;
          console.error('[GapAnchor Calendar]', lastError);
          break;
        }

        const json = await res.json();
        if (Array.isArray(json.value)) {
          rawItems.push(...json.value);
        }
        nextUrl = json['@odata.nextLink'] || null;
      }

      if (rawItems.length === 0 && lastError) {
        return { events: [], connected: false, error: lastError };
      }

      const seenIds = new Set<string>();
      const seenKeys = new Set<string>();
      const normalizedEvents: GapAnchorCalendarEvent[] = [];

      for (const evt of rawItems) {
        const id = String(evt.id || '');
        const subject = String(evt.subject || 'Scheduled Meeting').trim();
        const rawBody = String(evt.body?.content || evt.bodyPreview || '');

        if (isJunkAutomatedDraft(subject, rawBody)) continue;

        const isAllDay = Boolean(evt.isAllDay);
        const startIso = toIsoTimestamp(evt.start?.dateTime, evt.start?.timeZone, isAllDay);
        const endIso = toIsoTimestamp(evt.end?.dateTime, evt.end?.timeZone, isAllDay);

        // Deduplicate by Graph ID and (normalized subject + exact start time)
        if (id && seenIds.has(id)) continue;
        const dedupeKey = `${subject.toLowerCase()}__${startIso}`;
        if (seenKeys.has(dedupeKey)) continue;
        if (id) seenIds.add(id);
        seenKeys.add(dedupeKey);

        const location = String(evt.location?.displayName || '').trim();
        const bookingInfo = parseMicrosoftBookingBody(rawBody);
        const meetingInfo = resolvePlatform({
      onlineMeetingJoinUrl: evt.onlineMeeting?.joinUrl || null,
      bodyText: rawBody,
      location,
    });

    const organizerEmail = String(evt.organizer?.emailAddress?.address || GAPANCHOR_CALENDAR_EMAIL).trim();
    const organizerName = String(evt.organizer?.emailAddress?.name || 'GapAnchor').trim();

    const attendees = Array.isArray(evt.attendees)
      ? evt.attendees.map((a: any) => ({
          name: a.emailAddress?.name || undefined,
          email: a.emailAddress?.address || '',
          responseStatus: a.status?.response || undefined,
        }))
      : [];

    const eventCategory = classifyGapAnchorEvent({
      title: subject,
      organizerEmail,
      serviceName: bookingInfo.serviceName,
    });

    normalizedEvents.push({
      id,
      title: subject,
      description: String(evt.bodyPreview || bookingInfo.cleanDescription || '').trim(),
      cleanDescription: bookingInfo.cleanDescription || String(evt.bodyPreview || '').trim(),
      location: location || (meetingInfo.platform === 'teams' ? 'Microsoft Teams Meeting' : ''),
      start: startIso,
      end: endIso,
      isAllDay,
      isCancelled: Boolean(evt.isCancelled) || /^canceled:/i.test(subject),
      durationText: formatDuration(startIso, endIso, isAllDay),
      platform: meetingInfo.platform,
      platformName: meetingInfo.platformName,
      joinUrl: meetingInfo.joinUrl,
      attendees,
      organizer: { email: organizerEmail, name: organizerName },
      assignedStaff: bookingInfo.assignedStaff,
      serviceName: bookingInfo.serviceName,
      categories: Array.isArray(evt.categories) ? evt.categories : [],
      webLink: evt.webLink || undefined,
      htmlLink: evt.webLink || undefined,
      customerName: bookingInfo.customerName,
      customerEmail: bookingInfo.customerEmail,
      customerPhone: bookingInfo.customerPhone,
      scmProgram: bookingInfo.scmProgram,
      meetingId: bookingInfo.meetingId,
      passcode: bookingInfo.passcode,
      eventCategory,
      sourceCalendar: GAPANCHOR_CALENDAR_EMAIL,
    });
  }

      normalizedEvents.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
      const finalList = normalizedEvents.slice(0, maxTotal);

      calendarCache.set(cacheKey, { events: finalList, fetchedAt: Date.now() });

      return { events: finalList, connected: true, error: null };
    })().finally(() => {
      inFlightFetches.delete(cacheKey);
    });

    inFlightFetches.set(cacheKey, promise);
    return promise;
  };

  if (!options?.forceRefresh) {
    const hit = calendarCache.get(cacheKey);
    if (hit) {
      const age = Date.now() - hit.fetchedAt;
      if (age < CACHE_TTL_MS) {
        return { events: hit.events, connected: true, error: null };
      }
      if (age < STALE_TTL_MS) {
        void runFetch();
        return { events: hit.events, connected: true, error: null };
      }
    }
  }

  return runFetch();
}

// ─── CREATE EVENT ON contact@gapanchor.com MICROSOFT CALENDAR ───────────
export async function createGapAnchorCalendarEvent(eventData: {
  summary: string;
  description?: string;
  location?: string;
  startTime: string;
  endTime: string;
  conferenceType?: 'google_meet' | 'teams' | 'zoom' | 'none';
  attendees?: string[];
}): Promise<{ success: boolean; event?: GapAnchorCalendarEvent; error?: string }> {
  const access = await getGapAnchorCalendarAccess();
  if (!access.token) {
    return {
      success: false,
      error: `Please connect Microsoft 365 (${GAPANCHOR_CALENDAR_EMAIL}) to create calendar events.`,
    };
  }

  const startIso = new Date(eventData.startTime).toISOString();
  const endIso = new Date(eventData.endTime).toISOString();
  const createTeams = eventData.conferenceType !== 'none';

  const bodyPayload: any = {
    subject: eventData.summary.trim(),
    body: {
      contentType: 'Text',
      content: eventData.description?.trim() || 'Scheduled via GapAnchor CRM Calendar',
    },
    start: {
      dateTime: startIso.replace('Z', ''),
      timeZone: 'UTC',
    },
    end: {
      dateTime: endIso.replace('Z', ''),
      timeZone: 'UTC',
    },
    location: eventData.location
      ? { displayName: eventData.location }
      : createTeams
      ? { displayName: 'Microsoft Teams Meeting' }
      : undefined,
    attendees: (eventData.attendees || [])
      .map((e) => e.trim())
      .filter(Boolean)
      .map((email) => ({
        emailAddress: { address: email },
        type: 'required',
      })),
    isOnlineMeeting: createTeams,
    onlineMeetingProvider: createTeams ? 'teamsForBusiness' : undefined,
  };

  const postPath =
    access.authMode === 'application'
      ? `/users/${encodeURIComponent(GAPANCHOR_CALENDAR_EMAIL)}/events`
      : '/me/events';

  try {
    const res = await fetch(`https://graph.microsoft.com/v1.0${postPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${access.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      return { success: false, error: `Failed to create event (${res.status}): ${txt.slice(0, 180)}` };
    }

    const created = await res.json();
    invalidateGapAnchorCalendarCache();

    const createdStart = toIsoTimestamp(created.start?.dateTime, created.start?.timeZone, false);
    const createdEnd = toIsoTimestamp(created.end?.dateTime, created.end?.timeZone, false);
    const joinUrl = created.onlineMeeting?.joinUrl
      ? cleanTeamsMeetingUrl(created.onlineMeeting.joinUrl) || created.onlineMeeting.joinUrl
      : null;

    const mapped: GapAnchorCalendarEvent = {
      id: created.id,
      title: created.subject || eventData.summary,
      description: eventData.description || '',
      cleanDescription: eventData.description || '',
      location: created.location?.displayName || eventData.location || (createTeams ? 'Microsoft Teams Meeting' : ''),
      start: createdStart,
      end: createdEnd,
      isAllDay: Boolean(created.isAllDay),
      durationText: formatDuration(createdStart, createdEnd, Boolean(created.isAllDay)),
      platform: createTeams ? 'teams' : 'other',
      platformName: createTeams ? 'Microsoft Teams' : 'Scheduled',
      joinUrl,
      attendees: (created.attendees || []).map((a: any) => ({
        email: a.emailAddress?.address || '',
        name: a.emailAddress?.name || undefined,
      })),
      organizer: { email: GAPANCHOR_CALENDAR_EMAIL, name: 'GapAnchor' },
      webLink: created.webLink || undefined,
      htmlLink: created.webLink || undefined,
      eventCategory: classifyGapAnchorEvent({
        title: created.subject || eventData.summary,
        organizerEmail: GAPANCHOR_CALENDAR_EMAIL,
      }),
      sourceCalendar: GAPANCHOR_CALENDAR_EMAIL,
    };

    return { success: true, event: mapped };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error creating Microsoft Calendar event' };
  }
}
