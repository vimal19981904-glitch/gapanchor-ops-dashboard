import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifySessionCookieAsync } from '@/lib/auth/session-crypto';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const sessionCookie = request.cookies.get('gapanchor_session');

  // Allow static files, _next, and /login page without session (never bypass /api/*)
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/_next') ||
    (!pathname.startsWith('/api/') && pathname.includes('.'))
  ) {
    return NextResponse.next();
  }

  // Intercept Admin APIs specifically
  if (pathname.startsWith('/api/admin/')) {
    const user = await verifySessionCookieAsync<any>(sessionCookie?.value);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (user.role !== 'admin' && user.email?.toLowerCase() !== 'admin@gapanchor.com') {
      return NextResponse.json({ success: false, error: 'Unauthorized: Master Admin access required.' }, { status: 403 });
    }
    return NextResponse.next();
  }

  // Allow all other API routes to handle their own auth
  if (pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  // Verify signed session cookie for protected pages
  const user = await verifySessionCookieAsync<any>(sessionCookie?.value);
  if (!user) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  // RBAC Permission Check (Bypassed if ENABLE_RBAC === 'false')
  if (process.env.ENABLE_RBAC !== 'false') {
    try {

      // Check if account has been disabled
      if (user.isActive === false) {
        const loginUrl = new URL('/login?error=deactivated', request.url);
        return NextResponse.redirect(loginUrl);
      }

      // Master Admin has unrestricted access to all routes
      if (user.role === 'admin' || user.email?.toLowerCase() === 'admin@gapanchor.com') {
        return NextResponse.next();
      }

      // Credentials management is strictly for Master Admin
      if (pathname.startsWith('/credentials')) {
        const fallbackUrl = new URL('/enquiries?unauthorized=credentials', request.url);
        return NextResponse.redirect(fallbackUrl);
      }

      // Demo users have showcase access to all demo pages, but not credentials
      if (user.role === 'DEMO' || user.isDemo) {
        return NextResponse.next();
      }

      // Check Employee granular module permissions
      const allowed = Array.isArray(user.allowedUIs) ? user.allowedUIs : ['enquiries'];
      if (allowed.includes('*')) {
        return NextResponse.next();
      }

      const routeModuleMap: Record<string, string> = {
        '/calendar': 'calendar',
        '/training': 'training',
        '/trainers': 'training',
        '/finance': 'finance',
        '/ops-analytics': 'ops',
        '/job-support': 'job-support',
        '/whatsapp': 'whatsapp',
        '/broadcasts': 'broadcasts',
        '/tasks': 'tasks',
        '/ai-agent': 'ai-agent',
        '/jarvis': 'jarvis',
      };

      for (const [routePrefix, moduleId] of Object.entries(routeModuleMap)) {
        if (pathname.startsWith(routePrefix)) {
          if (!allowed.includes(moduleId)) {
            const fallbackUrl = new URL(`/enquiries?unauthorized=${moduleId}`, request.url);
            return NextResponse.redirect(fallbackUrl);
          }
        }
      }
    } catch (e) {
      // If parsing fails, fall back to /login
      const loginUrl = new URL('/login', request.url);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
