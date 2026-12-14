import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { signSessionCookieAsync } from '@/lib/auth/session-crypto';

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordSafe(password: string, stored: string): { valid: boolean; needsUpgrade: boolean } {
  if (stored.startsWith('scrypt:')) {
    const parts = stored.split(':');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, hashHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return { valid: false, needsUpgrade: false };
    return { valid: crypto.timingSafeEqual(derived, storedBuf), needsUpgrade: false };
  }
  // Legacy plaintext comparison with transparent auto-upgrade on successful login
  return { valid: stored === password, needsUpgrade: stored === password };
}

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ success: false, error: 'Email and password are required' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // 100% DB-Free Demo Account Interceptor
    if (cleanEmail === 'demo@gapanchor.com') {
      const demoUserData = {
        id: 'demo-account-001',
        name: 'Demo Account (Showcase)',
        email: 'demo@gapanchor.com',
        role: 'DEMO',
        accountType: 'demo',
        isDemo: true,
        assignedCourse: 'Full Enterprise Showcase',
      };

      const res = NextResponse.json({ success: true, user: demoUserData });
      const signedDemoSession = await signSessionCookieAsync(JSON.stringify(demoUserData));
      res.cookies.set({
        name: 'gapanchor_session',
        value: signedDemoSession,
        httpOnly: true,
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
        sameSite: 'lax',
      });
      return res;
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    const pwdCheck = user ? verifyPasswordSafe(password, user.password) : { valid: false, needsUpgrade: false };
    if (!user || !pwdCheck.valid) {
      return NextResponse.json({ success: false, error: 'Invalid email or password' }, { status: 401 });
    }

    if (pwdCheck.needsUpgrade) {
      try {
        await prisma.user.update({
          where: { id: user.id },
          data: { password: hashPasswordScrypt(password) },
        });
      } catch {}
    }

    if (user.isActive === false) {
      return NextResponse.json({
        success: false,
        error: 'Your account has been deactivated by the administrator. Please contact admin@gapanchor.com.'
      }, { status: 403 });
    }

    const userData = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      assignedCourse: user.assignedCourse,
      allowedUIs: user.allowedUIs || (user.role === 'admin' ? ['*'] : ['enquiries']),
      isActive: user.isActive,
    };

    const res = NextResponse.json({ success: true, user: userData });
    
    const signedSession = await signSessionCookieAsync(JSON.stringify(userData));

    // Set HTTP-only signed session cookie
    res.cookies.set({
      name: 'gapanchor_session',
      value: signedSession,
      httpOnly: true,
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
      sameSite: 'lax',
    });

    return res;
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
