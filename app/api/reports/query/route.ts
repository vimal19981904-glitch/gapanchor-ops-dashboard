import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import {
  canAccessReportModule,
  executeReportQuery,
  getReportModuleCounts,
  SessionUser,
} from '@/lib/reports/query-engine';
import { ReportModuleId, ReportQueryPayload } from '@/lib/reports/types';

export const dynamic = 'force-dynamic';

function getSessionUser(): SessionUser | null {
  const cookieStore = cookies();
  const sessionCookie = cookieStore.get('gapanchor_session');
  if (!sessionCookie?.value) return null;
  try {
    return JSON.parse(sessionCookie.value);
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const user = getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const counts = await getReportModuleCounts(user);
    const assignees = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      counts,
      assignees,
    });
  } catch (err: any) {
    console.error('[API /api/reports/query GET]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load report summary' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = getSessionUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as ReportQueryPayload;
    if (!body.moduleId) {
      return NextResponse.json({ success: false, error: 'moduleId is required' }, { status: 400 });
    }

    if (!canAccessReportModule(user, body.moduleId as ReportModuleId)) {
      return NextResponse.json(
        { success: false, error: 'Access denied for this report module' },
        { status: 403 }
      );
    }

    const result = await executeReportQuery(body, user);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[API /api/reports/query POST]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Report query failed' },
      { status: 500 }
    );
  }
}
