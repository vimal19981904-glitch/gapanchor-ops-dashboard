import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { maskEnquiriesForDemo } from '@/lib/demoDataMasker';
import { verifySessionCookieAsync } from '@/lib/auth/session-crypto';
import {
  LeadFiltersState,
  DEFAULT_LEAD_FILTERS,
  buildPrismaWhereFromFilters,
  applyLeadFilters,
  treeRequiresCallTimeline,
} from '@/lib/lead-filters';

export async function POST(req: Request) {
  try {
    const cookieStore = cookies();
    const sessionCookie = cookieStore.get('gapanchor_session');
    const sessionUser = await verifySessionCookieAsync<any>(sessionCookie?.value);

    if (!sessionUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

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

    // Determine whether we need callTimeline included for post-evaluation
    // (CX action item parsing, multi-call OR/AND evaluations, or missed call counts)
    const needsCallTimeline =
      filters.notPickedUp2Plus ||
      filters.hasActionItems ||
      treeRequiresCallTimeline(filters.filterTree);

    const needsPostEval =
      filters.duplicatesOnly ||
      filters.notPickedUp2Plus ||
      filters.hasActionItems ||
      treeRequiresCallTimeline(filters.filterTree);

    const sortBy = String(body?.sortBy || 'date_desc');
    const orderBy =
      sortBy === 'date_asc'
        ? ({ messageTimestamp: 'asc' } as const)
        : ({ messageTimestamp: 'desc' } as const);

    const enquiries = await prisma.enquiry.findMany({
      where: prismaWhere,
      orderBy,
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        ...(needsCallTimeline
          ? {
              callTimeline: {
                select: {
                  id: true,
                  callDate: true,
                  score: true,
                  summary: true,
                  customerExperience: true,
                  verbatimQuotes: true,
                  nextAction: true,
                },
                orderBy: { callDate: 'desc' },
              },
            }
          : {}),
      },
    });

    const finalResults = needsPostEval ? applyLeadFilters(enquiries, filters) : enquiries;

    if (sortBy === 'quality') {
      const qualityRank: Record<string, number> = { High: 3, Medium: 2, Low: 1, Unrated: 0 };
      finalResults.sort(
        (a, b) => (qualityRank[b.leadQuality] || 0) - (qualityRank[a.leadQuality] || 0)
      );
    }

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
