import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser, canAccessModule } from '@/lib/auth/rbac';
import { isDemoSession } from '@/lib/demoInterceptor';
import { DEMO_CALENDAR_EVENTS } from '@/lib/demoDataMasker';
import {
  classifyGapAnchorEvent,
  createGapAnchorCalendarEvent,
  fetchGapAnchorCalendarEvents,
  filterCalendarEventsForUser,
  GAPANCHOR_CALENDAR_EMAIL,
  isCalendarAdminUser,
  isEmployeeAllowedEvent,
} from '@/lib/gapanchor-calendar';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!canAccessModule(user, 'calendar')) {
      return NextResponse.json(
        { success: false, error: 'Calendar module access is locked for your account.' },
        { status: 403 },
      );
    }

    const isAdmin = isCalendarAdminUser(user);
    const roleScope = {
      isAdmin,
      canCreate: isAdmin,
      viewOnly: !isAdmin,
      calendarEmail: GAPANCHOR_CALENDAR_EMAIL,
    };

    if (isDemoSession() || user.isDemo || user.role === 'DEMO') {
      const demoMapped = DEMO_CALENDAR_EVENTS.map((ev) => ({
        ...ev,
        eventCategory: classifyGapAnchorEvent({ title: ev.title }),
        sourceCalendar: GAPANCHOR_CALENDAR_EMAIL,
      }));
      return NextResponse.json({
        success: true,
        events: filterCalendarEventsForUser(demoMapped, user),
        connected: true,
        isDemo: true,
        calendarEmail: GAPANCHOR_CALENDAR_EMAIL,
        roleScope,
      });
    }

    const searchParams = request.nextUrl.searchParams;
    const eventId = searchParams.get('eventId') || undefined;
    const timeMin = searchParams.get('timeMin') || undefined;
    const timeMax = searchParams.get('timeMax') || undefined;
    const maxResultsStr = searchParams.get('maxResults');
    const maxResults = maxResultsStr ? parseInt(maxResultsStr, 10) : 2000;
    const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('force') === 'true';
    const lite = searchParams.get('lite') === '1' || searchParams.get('includeBody') === '0';
    const search = (searchParams.get('search') || searchParams.get('q') || '').trim();

    const result = await fetchGapAnchorCalendarEvents({
      timeMin,
      timeMax,
      maxResults: eventId ? 2000 : maxResults,
      forceRefresh,
      includeBody: eventId ? true : !lite,
    });

    // Direct single-event query via ?eventId=... must enforce strict RBAC
    if (eventId) {
      const target = result.events.find((e) => e.id === eventId);
      if (!target) {
        return NextResponse.json({ success: false, error: 'Event not found' }, { status: 404 });
      }
      if (!isAdmin && !isEmployeeAllowedEvent(target)) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: restricted calendar session' },
          { status: 403 },
        );
      }
      return NextResponse.json({
        success: true,
        event: target,
        connected: result.connected,
        calendarEmail: GAPANCHOR_CALENDAR_EMAIL,
        roleScope,
      });
    }

    // Filter by user role FIRST before applying search, counts, or limits
    let permittedEvents = filterCalendarEventsForUser(result.events, user);

    if (search) {
      const q = search.toLowerCase();
      permittedEvents = permittedEvents.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          (e.cleanDescription || '').toLowerCase().includes(q) ||
          e.location.toLowerCase().includes(q) ||
          (e.customerName || '').toLowerCase().includes(q) ||
          (e.customerEmail || '').toLowerCase().includes(q) ||
          e.attendees.some(
            (a) =>
              a.email.toLowerCase().includes(q) ||
              (a.name && a.name.toLowerCase().includes(q)),
          ),
      );
    }

    return NextResponse.json({
      success: true,
      events: maxResults > 0 ? permittedEvents.slice(0, maxResults) : permittedEvents,
      connected: result.connected,
      error: result.error || null,
      isDemo: false,
      calendarEmail: GAPANCHOR_CALENDAR_EMAIL,
      roleScope,
    });
  } catch (error: any) {
    console.error('Error in /api/calendar/events GET:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch calendar events' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!isCalendarAdminUser(user)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Employees have view-only access to IT Support calendar events.',
        },
        { status: 403 },
      );
    }

    const body = await request.json();
    const { summary, description, location, startTime, endTime, conferenceType, attendees } = body;

    if (!summary || !startTime || !endTime) {
      return NextResponse.json(
        { success: false, error: 'Event summary, start time, and end time are required' },
        { status: 400 },
      );
    }

    const result = await createGapAnchorCalendarEvent({
      summary,
      description,
      location,
      startTime,
      endTime,
      conferenceType,
      attendees,
    });

    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error }, { status: 500 });
    }

    return NextResponse.json({ success: true, event: result.event });
  } catch (error: any) {
    console.error('Error in /api/calendar/events POST:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to create event' },
      { status: 500 },
    );
  }
}
