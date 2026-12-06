import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { maskEnquiriesForDemo } from '@/lib/demoDataMasker';
import {
  LeadFiltersState,
  DEFAULT_LEAD_FILTERS,
  buildPrismaWhereFromFilters,
  applyLeadFilters,
} from '@/lib/lead-filters';

export async function POST(req: Request) {
  try {
    const cookieStore = cookies();
    const sessionCookie = cookieStore.get('gapanchor_session');

    if (!sessionCookie || !sessionCookie.value) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const sessionUser = JSON.parse(sessionCookie.value);
    const body = await req.json().catch(() => ({}));
    const filters: LeadFiltersState = {
      ...DEFAULT_LEAD_FILTERS,
      ...(body?.filters || {}),
    };
    const basicFilters = body?.basicFilters || {};
    const countOnly = Boolean(body?.countOnly);

    // 100% DB-Free Demo Account Interceptor
    if (sessionUser.isDemo || sessionUser.email?.toLowerCase() === 'demo@gapanchor.com') {
      const demoEnquiries = await prisma.enquiry.findMany({
        take: 100,
        orderBy: { messageTimestamp: 'desc' },
        include: { callTimeline: true },
      });
      const masked = maskEnquiriesForDemo(demoEnquiries);
      const filtered = applyLeadFilters(masked, filters);
      return NextResponse.json({
        success: true,
        count: filtered.length,
        enquiries: countOnly ? [] : filtered,
        isDemo: true,
      });
    }

    // Build base RBAC + toolbar where clause
    const baseAnd: any[] = [];
    if (sessionUser.role === 'employee') {
      baseAnd.push({ assignedToId: sessionUser.id });
    }

    if (basicFilters.country && basicFilters.country !== 'ALL') {
      baseAnd.push({ country: basicFilters.country });
    }
    if (basicFilters.status && basicFilters.status !== 'ALL') {
      baseAnd.push({ contactStatus: basicFilters.status });
    }
    if (basicFilters.quality && basicFilters.quality !== 'ALL') {
      baseAnd.push({ leadQuality: basicFilters.quality });
    }
    if (basicFilters.course && basicFilters.course !== 'ALL') {
      if (basicFilters.course === 'Job Support') {
        baseAnd.push({
          OR: [
            { serviceType: { equals: 'Job Support', mode: 'insensitive' } },
            { trainingType: { equals: 'Job Support', mode: 'insensitive' } },
          ],
        });
      } else if (basicFilters.course === 'Training') {
        baseAnd.push({
          AND: [
            { OR: [{ serviceType: null }, { NOT: { serviceType: { equals: 'Job Support', mode: 'insensitive' } } }] },
            { OR: [{ trainingType: null }, { NOT: { trainingType: { equals: 'Job Support', mode: 'insensitive' } } }] },
          ],
        });
      } else {
        baseAnd.push({
          OR: [
            { trainingType: basicFilters.course },
            { topic: basicFilters.course },
          ],
        });
      }
    }
    if (basicFilters.search && String(basicFilters.search).trim()) {
      const q = String(basicFilters.search).trim();
      baseAnd.push({
        OR: [
          { participantName: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          { country: { contains: q, mode: 'insensitive' } },
          { trainingType: { contains: q, mode: 'insensitive' } },
          { topic: { contains: q, mode: 'insensitive' } },
          { processedNotes: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const baseWhere = baseAnd.length > 0 ? { AND: baseAnd } : {};
    const prismaWhere = buildPrismaWhereFromFilters(filters, baseWhere);

    // If duplicatesOnly or notPickedUp2Plus are active, fetch matching rows + callTimeline to evaluate accurately
    const needsPostEval = filters.duplicatesOnly || filters.notPickedUp2Plus;

    const enquiries = await prisma.enquiry.findMany({
      where: prismaWhere,
      orderBy: { messageTimestamp: 'desc' },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        ...(filters.notPickedUp2Plus ? { callTimeline: true } : {}),
      },
    });

    const finalResults = needsPostEval ? applyLeadFilters(enquiries, filters) : enquiries;

    return NextResponse.json({
      success: true,
      count: finalResults.length,
      enquiries: countOnly ? [] : finalResults,
    });
  } catch (err: any) {
    console.error('Filter API error:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Filter query failed' },
      { status: 500 }
    );
  }
}
