import { NextResponse } from 'next/server';
import { canAccessModule, getSessionUser, type SessionUser } from '@/lib/auth/rbac';

export function requireModuleAccess(
  moduleId: string,
  req?: Request,
): { user: SessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse } {
  const user = getSessionUser(req);
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 },
      ),
    };
  }

  if (!canAccessModule(user, moduleId)) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: `Access denied for module: ${moduleId}` },
        { status: 403 },
      ),
    };
  }

  return { user };
}

export function rejectIfDemo(user: SessionUser, actionLabel = 'live CRM modifications'): NextResponse | null {
  if (user.isDemo || user.role === 'DEMO') {
    return NextResponse.json(
      {
        success: false,
        error: `Demo accounts cannot perform ${actionLabel}. Please sign in with a standard GapLink operator account.`,
        isDemo: true,
      },
      { status: 403 },
    );
  }
  return null;
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}
