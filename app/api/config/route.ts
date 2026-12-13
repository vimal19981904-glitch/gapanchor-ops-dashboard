import { NextResponse } from 'next/server';
import { getSessionUser, isMasterAdminProtected } from '@/lib/auth/rbac';
import { prisma } from '@/lib/prisma';

const SENSITIVE_META_KEYS = new Set([
  'accessToken',
  'refreshToken',
  'clientSecret',
  'secret',
  'token',
  'password',
]);

function sanitizeMetadata(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!SENSITIVE_META_KEYS.has(k)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function isAdmin(req?: Request): boolean {
  const user = getSessionUser(req);
  if (!user || user.isActive === false) return false;
  const role = (user.role || '').toLowerCase();
  return role === 'admin' || role === 'administrator' || isMasterAdminProtected(user.email || '');
}

export async function GET(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized: Admin access required' }, { status: 401 });
  }
  try {
    const configs = await prisma.integrationConfig.findMany();
    const result: Record<string, any> = {};

    configs.forEach((c) => {
      result[c.service] = {
        connected: c.connected,
        lastSynced: c.lastSynced,
        ...sanitizeMetadata(c.metadata),
      };
    });

    return NextResponse.json({ success: true, configs: result });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized: Admin access required' }, { status: 401 });
  }
  try {
    const body = await request.json();
    const { service, connected, metadata } = body;

    if (!service) {
      return NextResponse.json({ success: false, error: 'Service name required' }, { status: 400 });
    }

    const updated = await prisma.integrationConfig.upsert({
      where: { service },
      update: {
        connected: connected ?? true,
        metadata: JSON.stringify(metadata || {}),
        lastSynced: new Date(),
      },
      create: {
        service,
        connected: connected ?? true,
        metadata: JSON.stringify(metadata || {}),
        lastSynced: new Date(),
      },
    });

    return NextResponse.json({ success: true, config: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
