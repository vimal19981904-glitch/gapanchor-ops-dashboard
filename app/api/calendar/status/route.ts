import { NextRequest, NextResponse } from 'next/server';
import { canAccessModule, getSessionUser } from '@/lib/auth/rbac';
import { isDemoSession } from '@/lib/demoInterceptor';
import {
  GAPANCHOR_CALENDAR_EMAIL,
  getGapAnchorCalendarStatus,
  isCalendarAdminUser,
} from '@/lib/gapanchor-calendar';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = getSessionUser(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!canAccessModule(user, 'calendar')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const isAdmin = isCalendarAdminUser(user);
    const roleScope = {
      isAdmin,
      canCreate: isAdmin,
      viewOnly: !isAdmin,
      calendarEmail: GAPANCHOR_CALENDAR_EMAIL,
    };

    if (isDemoSession() || user.isDemo || user.role === 'DEMO') {
      return NextResponse.json({
        success: true,
        connected: true,
        configured: true,
        email: GAPANCHOR_CALENDAR_EMAIL,
        connectionType: 'microsoft_graph',
        isDemo: true,
        roleScope,
      });
    }

    const status = await getGapAnchorCalendarStatus();
    return NextResponse.json({ success: true, ...status, roleScope });
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        connected: false,
        configured: false,
        email: GAPANCHOR_CALENDAR_EMAIL,
        error: error.message,
      },
      { status: 500 },
    );
  }
}
