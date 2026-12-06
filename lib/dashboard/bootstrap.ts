import { prisma } from '@/lib/prisma';
import type { SessionUser } from '@/lib/auth/types';
import {
  DEMO_ENQUIRIES,
  DEMO_FINANCE_ANALYTICS,
  DEMO_SESSIONS,
} from '@/lib/mockData';
import { DEMO_JOB_SUPPORT_SESSIONS } from '@/lib/demoDataMasker';
import { DEFAULT_TRAINERS } from '@/lib/trainers-sync';

const DEFAULT_MASTER_PARTICIPANTS = [
  'John Doe',
  'Jane Smith',
  'Mike Johnson',
  'Sarah Lee',
  'Tom Wilson',
  'Alex Turner',
  'David Miller',
  'Emma Davis',
  'Robert Taylor',
  'Sophia White',
];

const DEFAULT_JOB_SUPPORT_SESSIONS = [
  {
    id: 'default-js-0',
    title: 'Cloud Architecture Online Job Support - [Oladayo Olawepo]',
    platform: 'Cloud Architecture',
    trainer: 'Senior Cloud Architect',
    participantsCount: 1,
    currentlyParticipating: 1,
    date: new Date().toISOString(),
    status: 'In Progress',
    location: 'Online Sandbox + Teams Remote Access',
    trainerTotalCost: 45000,
    trainerAmountPaid: 15000,
    trainerAmountDue: 30000,
    participants: [
      {
        participantName: 'Oladayo Olawepo',
        amountDue: 75000,
        amountPaid: 25000,
        paymentStatus: 'PARTIAL',
        notes: 'AWS / Cloud Architecture 1-on-1 Support',
      },
    ],
  },
  {
    id: 'default-js-1',
    title: 'Manhattan WMS 1-on-1 Support - [Sakhr Tantaoui]',
    platform: 'Manhattan WMS',
    trainer: 'Employee A (Manhattan WMS)',
    participantsCount: 1,
    currentlyParticipating: 1,
    date: new Date().toISOString(),
    status: 'Scheduled',
    location: 'Teams Sandbox + AnyDesk',
    trainerTotalCost: 50000,
    trainerAmountPaid: 50000,
    trainerAmountDue: 0,
    participants: [
      {
        participantName: 'Sakhr Tantaoui',
        amountDue: 85000,
        amountPaid: 85000,
        paymentStatus: 'PAID',
        notes: 'Manhattan WMS Daily Standup Support',
      },
    ],
  },
  {
    id: 'default-js-2',
    title: 'Manhattan ProActive Job Support - [Divya Gupta]',
    platform: 'Manhattan ProActive',
    trainer: 'Arul Xavier',
    participantsCount: 1,
    currentlyParticipating: 1,
    date: new Date().toISOString(),
    status: 'In Progress',
    location: 'Online Sandbox + Teams',
    trainerTotalCost: 40000,
    trainerAmountPaid: 20000,
    trainerAmountDue: 20000,
    participants: [
      {
        participantName: 'Divya Gupta',
        amountDue: 70000,
        amountPaid: 35000,
        paymentStatus: 'PARTIAL',
        notes: 'ProActive Technical Issue Escalations',
      },
    ],
  },
];

function buildTrainersSummary(trainers: Array<{ role: string; primaryCourse: string; totalBatches?: number | null; jobSupportLeads?: number | null }>) {
  const trainerCount = trainers.filter((t) => t.role === 'Trainer' || t.role === 'Both').length;
  const employeeCount = trainers.filter((t) => t.role === 'Employee' || t.role === 'Both').length;
  const bothCount = trainers.filter((t) => t.role === 'Both').length;

  return {
    totalTrainers: trainers.length,
    trainerCount,
    employeeCount,
    bothCount,
    totalBatchesTaken: trainers.reduce((acc, t) => acc + (t.totalBatches || 0), 0),
    totalJobSupportLeads: trainers.reduce((acc, t) => acc + (t.jobSupportLeads || 0), 0),
    courseDistribution: [
      { name: 'Manhattan WMS', value: trainers.filter((t) => t.primaryCourse === 'Manhattan WMS').length, color: '#38bdf8' },
      { name: 'Blue Yonder', value: trainers.filter((t) => t.primaryCourse === 'Blue Yonder').length, color: '#818cf8' },
      { name: 'Kinaxis', value: trainers.filter((t) => t.primaryCourse === 'Kinaxis').length, color: '#34d399' },
      { name: 'SAP S/4HANA', value: trainers.filter((t) => t.primaryCourse === 'SAP S/4HANA').length, color: '#fbbf24' },
    ],
    roleDistribution: [
      { name: 'Batch Trainers', value: trainerCount, color: '#6366f1' },
      { name: 'Job Support Staff', value: employeeCount, color: '#06b6d4' },
      { name: 'Dual Role (Both)', value: bothCount, color: '#10b981' },
    ],
  };
}

export interface DashboardBootstrapData {
  financeData: any;
  opsData: any;
  commsData: any;
  devData: any;
  jobSupportData: any;
  trainersData: any;
}

export async function getDashboardBootstrapData(
  sessionUser: SessionUser | null,
): Promise<DashboardBootstrapData | null> {
  if (!sessionUser) return null;

  // Instant 0ms DB-free Demo payload
  if (sessionUser.isDemo || sessionUser.role === 'DEMO') {
    const platformCounts: Record<string, number> = {};
    let totalParticipants = 0;
    let totalCurrentlyParticipating = 0;
    let grandPaidCount = 0;
    let grandPartialCount = 0;
    let grandPendingCount = 0;

    const enrichedSessions = DEMO_SESSIONS.map((s) => {
      platformCounts[s.platform] = (platformCounts[s.platform] || 0) + 1;
      totalParticipants += s.participantsCount;
      totalCurrentlyParticipating += s.currentlyParticipating;

      let paidCount = 0;
      let partialCount = 0;
      let pendingCount = 0;
      s.participants.forEach((p) => {
        if (p.paymentStatus === 'PAID') paidCount++;
        else if (p.paymentStatus === 'PARTIAL') partialCount++;
        else pendingCount++;
      });
      grandPaidCount += paidCount;
      grandPartialCount += partialCount;
      grandPendingCount += pendingCount;

      return { ...s, paymentSummary: { paidCount, partialCount, pendingCount } };
    });

    const enquiries = DEMO_ENQUIRIES.map((e) => ({
      id: e.id,
      participantName: e.participantName,
      phone: e.phone,
      topic: `${e.courseInterest} Enquiry`,
      lastMessage: e.notes,
      messageTimestamp: e.createdAt,
      status: e.stage === 'ENROLLED' ? 'Processed' : 'Open',
      source: e.source,
      isStale: false,
      assignedToId: 'demo-account-001',
      assignedToName: 'Demo Account (Showcase)',
    }));

    return {
      financeData: {
        success: true,
        summary: {
          totalIncome: DEMO_FINANCE_ANALYTICS.summary.totalIncome,
          totalExpense: DEMO_FINANCE_ANALYTICS.summary.totalExpenses,
          netProfit: DEMO_FINANCE_ANALYTICS.summary.netProfit,
          incomeBySource: { 'Participant Tuition': 365000, 'Corporate Training': 120000 },
          expenseByCategory: {
            'Trainer Fees': 93000,
            'Cloud Servers': 27000,
            Marketing: 15000,
            Operations: 10000,
          },
          quarterlyTrends: [
            { quarter: 'Q1', income: 380000, expense: 110000, net: 270000 },
            { quarter: 'Q2', income: 420000, expense: 130000, net: 290000 },
            { quarter: 'Q3', income: 485000, expense: 145000, net: 340000 },
            { quarter: 'Q4', income: 510000, expense: 150000, net: 360000 },
          ],
        },
        transactions: DEMO_FINANCE_ANALYTICS.recentTransactions,
        graphApiStatus: { connected: true, outlookEmail: 'demo.showcase@outlook.com' },
      },
      opsData: {
        success: true,
        summary: {
          totalSessions: DEMO_SESSIONS.length,
          totalParticipants,
          totalCurrentlyParticipating,
          platformCounts,
          paymentSummary: {
            paidCount: grandPaidCount,
            partialCount: grandPartialCount,
            pendingCount: grandPendingCount,
          },
        },
        masterParticipants: DEFAULT_MASTER_PARTICIPANTS,
        sessions: enrichedSessions,
      },
      commsData: {
        success: true,
        summary: {
          total: enquiries.length,
          staleCount: 0,
          openCount: 1,
          processedCount: 1,
          actionRequiredCount: 0,
          avgResponseTimeMins: 8,
        },
        enquiries,
        whatsappConfig: { connected: true, phoneNumber: '+91 7598 505 274 (Demo Sandbox)' },
      },
      devData: {
        success: true,
        updates: [],
      },
      jobSupportData: {
        success: true,
        sessions: DEMO_JOB_SUPPORT_SESSIONS,
      },
      trainersData: {
        success: true,
        trainers: DEFAULT_TRAINERS,
        summary: buildTrainersSummary(DEFAULT_TRAINERS),
      },
    };
  }

  try {
    const enquiryWhere = sessionUser.role === 'employee' ? { assignedToId: sessionUser.id } : {};

    const [
      transactions,
      sessions,
      enquiryStats,
      recentEnquiries,
      participantNames,
      devUpdates,
      configs,
      trainers,
    ] = await Promise.all([
      prisma.transaction.findMany({
        orderBy: { date: 'desc' },
      }),
      prisma.session.findMany({
        include: {
          participants: {
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { date: 'desc' },
      }),
      prisma.enquiry.groupBy({
        by: ['status', 'isStale'],
        where: enquiryWhere,
        _count: { _all: true },
      }),
      prisma.enquiry.findMany({
        where: enquiryWhere,
        orderBy: { messageTimestamp: 'desc' },
        take: 25,
        select: {
          id: true,
          leadCode: true,
          participantName: true,
          phone: true,
          topic: true,
          lastMessage: true,
          messageTimestamp: true,
          status: true,
          serviceType: true,
          trainingType: true,
          isStale: true,
          assignedToId: true,
          assignedToName: true,
          source: true,
          assignedTo: {
            select: { id: true, name: true, email: true, role: true, assignedCourse: true },
          },
        },
      }),
      prisma.enquiry.findMany({
        orderBy: { messageTimestamp: 'desc' },
        take: 60,
        select: { participantName: true },
      }),
      prisma.devLog.findMany({
        orderBy: { date: 'desc' },
        take: 30,
      }),
      prisma.integrationConfig.findMany({
        where: { service: { in: ['microsoft_graph', 'whatsapp'] } },
      }),
      prisma.trainerRegistration.findMany({
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // 1. Finance summary (computed once from single transaction query)
    const income = transactions.filter((t) => t.type === 'income');
    const expenses = transactions.filter((t) => t.type === 'expense');
    const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
    const totalExpense = expenses.reduce((sum, t) => sum + t.amount, 0);
    const incomeBySource: Record<string, number> = {};
    income.forEach((t) => {
      incomeBySource[t.sourceOrCategory] = (incomeBySource[t.sourceOrCategory] || 0) + t.amount;
    });
    const expenseByCategory: Record<string, number> = {};
    expenses.forEach((t) => {
      expenseByCategory[t.sourceOrCategory] = (expenseByCategory[t.sourceOrCategory] || 0) + t.amount;
    });
    const quarterlyTrends = ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => {
      const qIncome = transactions.filter((t) => t.quarter === q && t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const qExpense = transactions.filter((t) => t.quarter === q && t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return { quarter: q, income: qIncome, expense: qExpense, net: qIncome - qExpense };
    });

    const graphConfig = configs.find((c) => c.service === 'microsoft_graph');
    const whatsappConfig = configs.find((c) => c.service === 'whatsapp');

    const financeData = {
      success: true,
      summary: {
        totalIncome,
        totalExpense,
        netProfit: totalIncome - totalExpense,
        incomeBySource,
        expenseByCategory,
        quarterlyTrends,
      },
      transactions,
      graphApiStatus: graphConfig
        ? {
            connected: graphConfig.connected,
            lastSynced: graphConfig.lastSynced,
            ...(graphConfig.metadata ? JSON.parse(graphConfig.metadata) : {}),
          }
        : { connected: false },
    };

    // 2. Ops + Job Support (shared from single Session query)
    const platformCounts: Record<string, number> = {};
    let totalParticipants = 0;
    let totalCurrentlyParticipating = 0;
    let grandPaidCount = 0;
    let grandPartialCount = 0;
    let grandPendingCount = 0;

    const enrichedSessions = sessions.map((s) => {
      platformCounts[s.platform] = (platformCounts[s.platform] || 0) + 1;
      totalParticipants += s.participantsCount;
      totalCurrentlyParticipating += s.currentlyParticipating;

      let paidCount = 0;
      let partialCount = 0;
      let pendingCount = 0;
      s.participants.forEach((p) => {
        if (p.paymentStatus === 'PAID') paidCount++;
        else if (p.paymentStatus === 'PARTIAL') partialCount++;
        else pendingCount++;
      });
      grandPaidCount += paidCount;
      grandPartialCount += partialCount;
      grandPendingCount += pendingCount;

      return { ...s, paymentSummary: { paidCount, partialCount, pendingCount } };
    });

    const masterParticipants = Array.from(
      new Set([
        ...DEFAULT_MASTER_PARTICIPANTS,
        ...participantNames.map((e) => e.participantName).filter(Boolean),
      ]),
    );

    const jobSupportFiltered = sessions.filter((s) => {
      const titleLower = (s.title || '').toLowerCase();
      const platformLower = (s.platform || '').toLowerCase();
      const locLower = (s.location || '').toLowerCase();
      return (
        titleLower.includes('job support') ||
        platformLower.includes('job support') ||
        locLower.includes('remote access')
      );
    });

    // 3. Comms stats from single groupBy
    let total = 0;
    let staleCount = 0;
    let openCount = 0;
    let processedCount = 0;
    let actionRequiredCount = 0;
    for (const row of enquiryStats) {
      const c = row._count._all;
      total += c;
      if (row.isStale) staleCount += c;
      if (row.status === 'Open' || row.status === 'Active') openCount += c;
      if (row.status === 'Processed') processedCount += c;
      if (row.status === 'Action Required') actionRequiredCount += c;
    }

    const trainersList = trainers.length > 0 ? trainers : DEFAULT_TRAINERS;

    // Ensure full JSON serializability for Server -> Client boundary (Date -> ISO string)
    return JSON.parse(
      JSON.stringify({
        financeData,
        opsData: {
          success: true,
          summary: {
            totalSessions: sessions.length,
            totalParticipants,
            totalCurrentlyParticipating,
            platformCounts,
            paymentSummary: {
              paidCount: grandPaidCount,
              partialCount: grandPartialCount,
              pendingCount: grandPendingCount,
            },
          },
          masterParticipants,
          sessions: enrichedSessions,
        },
        commsData: {
          success: true,
          summary: {
            total,
            staleCount,
            openCount,
            processedCount,
            actionRequiredCount,
            avgResponseTimeMins: 14,
          },
          enquiries: recentEnquiries,
          whatsappConfig: whatsappConfig
            ? {
                connected: whatsappConfig.connected,
                lastSynced: whatsappConfig.lastSynced,
                ...(whatsappConfig.metadata ? JSON.parse(whatsappConfig.metadata) : {}),
              }
            : { connected: false },
        },
        devData: {
          success: true,
          updates: devUpdates,
        },
        jobSupportData: {
          success: true,
          sessions:
            jobSupportFiltered.length > 0 ? jobSupportFiltered : DEFAULT_JOB_SUPPORT_SESSIONS,
        },
        trainersData: {
          success: true,
          trainers: trainersList,
          summary: buildTrainersSummary(trainersList),
        },
      }),
    ) as DashboardBootstrapData;
  } catch (err) {
    console.error('[getDashboardBootstrapData] SSR error, falling back to client:', err);
    return null;
  }
}
