import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser, canAccessModule } from '@/lib/auth/rbac';
import {
  classifyGapAnchorEvent,
  fetchGapAnchorCalendarEvents,
  GAPANCHOR_CALENDAR_EMAIL,
  getGapAnchorCalendarAccess,
  isCalendarAdminUser,
  isEmployeeAllowedEvent,
  parseMicrosoftBookingBody,
} from '@/lib/gapanchor-calendar';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!canAccessModule(user, 'calendar')) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Calendar access locked.' },
        { status: 403 },
      );
    }

    const isAdmin = isCalendarAdminUser(user);
    const eventId = decodeURIComponent(params.id || '').trim();
    if (!eventId) {
      return NextResponse.json({ success: false, error: 'Event ID is required' }, { status: 400 });
    }

    // Check cached/windowed calendar first
    const calRes = await fetchGapAnchorCalendarEvents({ maxResults: 500 });
    const cachedMatch = calRes.events.find((e) => e.id === eventId);
    if (cachedMatch) {
      if (!isAdmin && !isEmployeeAllowedEvent(cachedMatch)) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You do not have permission to view this session.' },
          { status: 403 },
        );
      }
      return NextResponse.json({ success: true, event: cachedMatch });
    }

    // Fallback: direct Graph lookup for historical/future IDs outside default window
    const access = await getGapAnchorCalendarAccess();
    if (!access.token) {
      return NextResponse.json(
        { success: false, error: access.error || 'Calendar integration disconnected' },
        { status: 503 },
      );
    }

    const path =
      access.authMode === 'application'
        ? `/users/${encodeURIComponent(GAPANCHOR_CALENDAR_EMAIL)}/events/${encodeURIComponent(eventId)}`
        : `/me/events/${encodeURIComponent(eventId)}`;

    const res = await fetch(
      `https://graph.microsoft.com/v1.0${path}?$select=id,subject,start,end,isAllDay,isCancelled,location,attendees,organizer,onlineMeeting,webLink,bodyPreview,body`,
      { headers: { Authorization: `Bearer ${access.token}` }, cache: 'no-store' },
    );

    if (res.status === 404) {
      return NextResponse.json({ success: false, error: 'Calendar event not found' }, { status: 404 });
    }
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: `Failed to retrieve event (${res.status})` },
        { status: res.status },
      );
    }

    const evt = await res.json();
    const bookingInfo = parseMicrosoftBookingBody(String(evt.body?.content || evt.bodyPreview || ''));
    const category = classifyGapAnchorEvent({
      title: evt.subject,
      organizerEmail: evt.organizer?.emailAddress?.address,
      serviceName: bookingInfo.serviceName,
    });

    if (!isAdmin && category !== 'it_support') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: You do not have permission to view this session.' },
        { status: 403 },
      );
    }

    return NextResponse.json({
      success: true,
      event: {
        id: evt.id,
        title: evt.subject || 'Scheduled Meeting',
        start: evt.start?.dateTime,
        end: evt.end?.dateTime,
        location: evt.location?.displayName || '',
        joinUrl: evt.onlineMeeting?.joinUrl || null,
        organizer: {
          name: evt.organizer?.emailAddress?.name || 'GapAnchor',
          email: evt.organizer?.emailAddress?.address || GAPANCHOR_CALENDAR_EMAIL,
        },
        cleanDescription: bookingInfo.cleanDescription,
        customerName: bookingInfo.customerName,
        customerEmail: bookingInfo.customerEmail,
        customerPhone: bookingInfo.customerPhone,
        scmProgram: bookingInfo.scmProgram,
        eventCategory: category,
        sourceCalendar: GAPANCHOR_CALENDAR_EMAIL,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to fetch event details' },
      { status: 500 },
    );
  }
}
