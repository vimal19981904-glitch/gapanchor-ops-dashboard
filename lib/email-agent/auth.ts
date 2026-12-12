import { NextResponse } from 'next/server';
import { isMasterAdminProtected, type SessionUser } from '@/lib/auth/rbac';
import { requireModuleAccess } from '@/lib/wacrm/api-auth';

export function isEmailAgentAdmin(user: SessionUser): boolean {
  const role = (user.role || '').toLowerCase();
  return (
    role === 'admin' ||
    role === 'administrator' ||
    isMasterAdminProtected(user.email || '')
  );
}

export function requireEmailAgentUser(req: Request):
  | { user: SessionUser; isAdmin: boolean; errorResponse?: never }
  | { user?: never; isAdmin?: never; errorResponse: NextResponse } {
  const access = requireModuleAccess('ai-agent', req);
  if (access.errorResponse) return { errorResponse: access.errorResponse };
  return {
    user: access.user,
    isAdmin: isEmailAgentAdmin(access.user),
  };
}

export function requireEmailAgentAdmin(req: Request):
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse } {
  const res = requireEmailAgentUser(req);
  if (res.errorResponse) return { errorResponse: res.errorResponse };
  if (!res.isAdmin) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Administrator permission required for Outlook mailbox sync and email drafting.',
        },
        { status: 403 },
      ),
    };
  }
  return { user: res.user };
}
