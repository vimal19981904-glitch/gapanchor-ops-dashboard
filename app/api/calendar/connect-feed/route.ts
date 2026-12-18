import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/rbac';
import { disconnectGoogleCalendar } from '@/lib/googleCalendar';
import {
  GAPANCHOR_CALENDAR_EMAIL,
  isCalendarAdminUser,
} from '@/lib/gapanchor-calendar';

export async function POST(request: NextRequest) {
  const user = getSessionUser(request);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (!isCalendarAdminUser(user)) {
    return NextResponse.json({ success: false, error: 'Administrator access required' }, { status: 403 });
  }

  return NextResponse.json(
    {
      success: false,
      error: `Personal Google/iCal calendars are disabled. GapAnchor Calendar synchronizes exclusively with ${GAPANCHOR_CALENDAR_EMAIL} via Microsoft 365 Graph.`,
    },
    { status: 410 },
  );
}
