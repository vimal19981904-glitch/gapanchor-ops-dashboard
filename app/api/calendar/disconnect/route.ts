import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/rbac';
import { disconnectGoogleCalendar } from '@/lib/googleCalendar';
import { invalidateGapAnchorCalendarCache, isCalendarAdminUser } from '@/lib/gapanchor-calendar';

export async function POST(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!isCalendarAdminUser(user)) {
      return NextResponse.json({ success: false, error: 'Administrator access required' }, { status: 403 });
    }

    await disconnectGoogleCalendar();
    invalidateGapAnchorCalendarCache();
    return NextResponse.json({
      success: true,
      message: 'Legacy personal calendar disconnected. Primary calendar remains contact@gapanchor.com.',
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
