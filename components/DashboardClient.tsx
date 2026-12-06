'use client';

import React, { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import DashboardHeader from '@/components/DashboardHeader';
import StatCard from '@/components/StatCard';
import FinanceCard from '@/components/FinanceCard';
import OpsCard from '@/components/OpsCard';
import CommsCard from '@/components/CommsCard';
import JobSupportCard from '@/components/JobSupportCard';
import DevProgressCard from '@/components/DevProgressCard';
import CalendarWidget from '@/components/CalendarWidget';
import TrainersCard from '@/components/TrainersCard';
import { SkeletonKPI } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';
import { DollarSign, Calendar, MessageSquare, Code2 } from 'lucide-react';
import type { DashboardBootstrapData } from '@/lib/dashboard/bootstrap';
import type { SessionUser } from '@/lib/auth/types';

// Lazy-load heavy modals and drawer so first-page JS bundle hydrates well under 2s
const NavigationDrawer = dynamic(() => import('@/components/NavigationDrawer'), { ssr: false });
const FinanceModal = dynamic(() => import('@/components/FinanceModal'), { ssr: false });
const OpsModal = dynamic(() => import('@/components/OpsModal'), { ssr: false });
const JobSupportModal = dynamic(() => import('@/components/JobSupportModal'), { ssr: false });
const DevModal = dynamic(() => import('@/components/DevModal'), { ssr: false });
const SetupModal = dynamic(() => import('@/components/SetupModal'), { ssr: false });
const EnquiryModal = dynamic(() => import('@/components/EnquiryModal'), { ssr: false });

interface DashboardClientProps {
  initialData?: DashboardBootstrapData | null;
  initialUser?: SessionUser | null;
}

export default function DashboardClient({
  initialData = null,
  initialUser = null,
}: DashboardClientProps) {
  const [financeData, setFinanceData] = useState<any>(initialData?.financeData ?? null);
  const [opsData, setOpsData] = useState<any>(initialData?.opsData ?? null);
  const [commsData, setCommsData] = useState<any>(initialData?.commsData ?? null);
  const [devData, setDevData] = useState<any>(initialData?.devData ?? null);
  const [jobSupportData, setJobSupportData] = useState<any>(initialData?.jobSupportData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [refreshing, setRefreshing] = useState(false);

  // Navigation Drawer
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);

  // Modals
  const [isFinanceModalOpen, setIsFinanceModalOpen] = useState(false);
  const [isOpsModalOpen, setIsOpsModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<any | null>(null);
  const [isJobSupportModalOpen, setIsJobSupportModalOpen] = useState(false);
  const [editingJobSupportSession, setEditingJobSupportSession] = useState<any | null>(null);
  const [isDevModalOpen, setIsDevModalOpen] = useState(false);
  const [isEnquiryModalOpen, setIsEnquiryModalOpen] = useState(false);

  // Setup Modal
  const [isSetupModalOpen, setIsSetupModalOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<'meta' | 'microsoft'>('meta');

  const handleOpenAddSession = () => {
    setEditingSession(null);
    setIsOpsModalOpen(true);
  };

  const handleOpenEditSession = (session: any) => {
    setEditingSession(session);
    setIsOpsModalOpen(true);
  };

  const handleOpenAddJobSupportSession = () => {
    setEditingJobSupportSession(null);
    setIsJobSupportModalOpen(true);
  };

  const handleOpenEditJobSupportSession = (session: any) => {
    setEditingJobSupportSession(session);
    setIsJobSupportModalOpen(true);
  };

  const fetchAllData = useCallback(async () => {
    try {
      // Progressive non-blocking updates so fast cards paint immediately even on manual refresh
      const finPromise = fetch('/api/finance')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) setFinanceData(j);
        })
        .catch(() => null);

      const opsPromise = fetch('/api/ops')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) setOpsData(j);
        })
        .catch(() => null);

      const commsPromise = fetch('/api/comms?limit=25')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) setCommsData(j);
        })
        .catch(() => null);

      const devPromise = fetch('/api/dev')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) setDevData(j);
        })
        .catch(() => null);

      const jsPromise = fetch('/api/job-support/session')
        .then((r) => r.json())
        .then((j) => {
          if (j?.success) setJobSupportData(j);
        })
        .catch(() => null);

      await Promise.all([finPromise, opsPromise, commsPromise, devPromise, jsPromise]);
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!initialData) {
      void fetchAllData();
    }
  }, [initialData, fetchAllData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetch('/api/comms/sync', { method: 'POST' });
    } catch (err) {
      console.error('Failed to sync Outlook enquiries:', err);
    }
    await fetchAllData();
  };

  const handleOpenSetup = (tab: 'meta' | 'microsoft') => {
    setSetupInitialTab(tab);
    setIsSetupModalOpen(true);
  };

  const totalIncome = financeData?.summary?.totalIncome || 0;
  const totalExpense = financeData?.summary?.totalExpense || 0;
  const netProfit = totalIncome - totalExpense;
  const totalSessions = opsData?.summary?.totalSessions || 0;
  const totalParticipants = opsData?.summary?.totalParticipants || 0;
  const enquiryTotal = commsData?.summary?.total || 0;
  const actionCount = commsData?.summary?.actionRequiredCount || 0;
  const devCount = devData?.updates?.length || 0;

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2 sm:px-6 md:px-8 py-2 sm:py-6">
      <DashboardHeader
        onRefresh={handleRefresh}
        isRefreshing={refreshing}
        graphStatus={financeData?.graphApiStatus}
        whatsappStatus={commsData?.whatsappConfig}
        onOpenSetup={handleOpenSetup}
        onOpenNav={() => setIsNavDrawerOpen(true)}
      />

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-5 mb-3 sm:mb-7">
        {loading ? (
          <>
            <SkeletonKPI />
            <SkeletonKPI />
            <SkeletonKPI />
            <SkeletonKPI />
          </>
        ) : (
          <>
            <StatCard
              title="Net Revenue"
              value={formatCurrency(netProfit)}
              subtext={`Inc: ${formatCurrency(totalIncome)} • Exp: ${formatCurrency(totalExpense)}`}
              icon={DollarSign}
              color="emerald"
            />
            <StatCard
              title="Training Ops"
              value={`${totalSessions} Sessions`}
              subtext={`${totalParticipants} Participants Across SCM`}
              icon={Calendar}
              color="indigo"
            />
            <StatCard
              title="Leads"
              value={`${enquiryTotal} Total`}
              subtext={actionCount > 0 ? `${actionCount} pending action` : 'All processed'}
              icon={MessageSquare}
              color={actionCount > 0 ? 'amber' : 'cyan'}
            />
            <StatCard
              title="Dev Progress"
              value={`${devCount} Shipped`}
              subtext="Features, Fixes & Infra"
              icon={Code2}
              color="amber"
            />
          </>
        )}
      </div>

      {/* Main Module Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 sm:gap-6">
        {/* Finance Module (Full Width) */}
        <div id="finance-section" className="xl:col-span-2 transition-all rounded-3xl">
          <FinanceCard
            financeData={financeData}
            onOpenModal={() => setIsFinanceModalOpen(true)}
            onRefresh={fetchAllData}
            loading={loading}
          />
        </div>

        {/* Training Operations */}
        <div id="ops-section" className="transition-all rounded-3xl h-full flex flex-col">
          <OpsCard
            opsData={opsData}
            onOpenModal={handleOpenAddSession}
            onEditSession={handleOpenEditSession}
            loading={loading}
          />
        </div>

        {/* Job Support Operations */}
        <div id="job-support-section" className="transition-all rounded-3xl h-full flex flex-col">
          <JobSupportCard
            jobSupportData={jobSupportData}
            onOpenModal={handleOpenAddJobSupportSession}
            onEditSession={handleOpenEditJobSupportSession}
            onRefresh={fetchAllData}
            loading={loading}
          />
        </div>

        {/* WhatsApp & Excel Command Center */}
        <div id="comms-section" className="xl:col-span-2 transition-all rounded-3xl">
          <CommsCard
            commsData={commsData}
            onRefresh={fetchAllData}
            loading={loading}
            onOpenExcelModal={() => setIsEnquiryModalOpen(true)}
            initialUser={initialUser}
          />
        </div>

        {/* Dev Progress */}
        <div id="dev-section" className="xl:col-span-2 transition-all rounded-3xl">
          <DevProgressCard
            devData={devData}
            onOpenModal={() => setIsDevModalOpen(true)}
            loading={loading}
          />
        </div>

        {/* Google Calendar Upcoming Events Widget */}
        <div id="calendar-section" className="xl:col-span-2 transition-all rounded-3xl">
          <CalendarWidget />
        </div>

        {/* Trainers & Operations Work With Us Intake Section */}
        <div id="trainers-section" className="xl:col-span-2 transition-all rounded-3xl">
          <TrainersCard
            onRefreshParent={fetchAllData}
            initialTrainers={initialData?.trainersData?.trainers}
          />
        </div>
      </div>

      {/* Navigation Drawer */}
      {isNavDrawerOpen && (
        <NavigationDrawer
          isOpen={isNavDrawerOpen}
          onClose={() => setIsNavDrawerOpen(false)}
          onOpenFinanceModal={() => setIsFinanceModalOpen(true)}
          onOpenOpsModal={() => setIsOpsModalOpen(true)}
          onOpenEnquiryModal={() => setIsEnquiryModalOpen(true)}
          onOpenDevModal={() => setIsDevModalOpen(true)}
          onOpenSetupModal={handleOpenSetup}
          financeSummary={financeData?.summary}
          opsSummary={opsData?.summary}
          commsSummary={commsData?.summary}
          devSummary={devData}
        />
      )}

      {/* Lazy Modals */}
      {isFinanceModalOpen && (
        <FinanceModal
          isOpen={isFinanceModalOpen}
          onClose={() => setIsFinanceModalOpen(false)}
          onRefresh={fetchAllData}
        />
      )}
      {isOpsModalOpen && (
        <OpsModal
          isOpen={isOpsModalOpen}
          onClose={() => {
            setIsOpsModalOpen(false);
            setEditingSession(null);
          }}
          onRefresh={fetchAllData}
          sessionToEdit={editingSession}
          masterParticipantsList={opsData?.masterParticipants}
        />
      )}
      {isJobSupportModalOpen && (
        <JobSupportModal
          isOpen={isJobSupportModalOpen}
          onClose={() => {
            setIsJobSupportModalOpen(false);
            setEditingJobSupportSession(null);
          }}
          onRefresh={fetchAllData}
          sessionToEdit={editingJobSupportSession}
        />
      )}
      {isDevModalOpen && (
        <DevModal
          isOpen={isDevModalOpen}
          onClose={() => setIsDevModalOpen(false)}
          onRefresh={fetchAllData}
        />
      )}
      {isEnquiryModalOpen && (
        <EnquiryModal
          isOpen={isEnquiryModalOpen}
          onClose={() => setIsEnquiryModalOpen(false)}
          onRefreshParent={fetchAllData}
        />
      )}
      {isSetupModalOpen && (
        <SetupModal
          isOpen={isSetupModalOpen}
          onClose={() => setIsSetupModalOpen(false)}
          onRefresh={fetchAllData}
          initialTab={setupInitialTab}
        />
      )}
    </div>
  );
}
