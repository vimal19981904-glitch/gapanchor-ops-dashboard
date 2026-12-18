import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/rbac';
import { disconnectGoogleCalendar } from '@/lib/googleCalendar';
import { isCalendarAdminUser } from '@/lib/gapanchor-calendar';

export async function GET(request: NextRequest) {
  const user = getSessionUser(request);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (!isCalendarAdminUser(user)) {
    return NextResponse.json({ success: false, error: 'Administrator access required' }, { status: 403 });
  }

  await disconnectGoogleCalendar().catch(() => null);

  return NextResponse.json(
    {
      success: false,
      error: 'Google OAuth calendar is disabled. GapAnchor Calendar exclusively syncs contact@gapanchor.com via Microsoft 365 Graph.',
    },
    { status: 410 },
  );
}
