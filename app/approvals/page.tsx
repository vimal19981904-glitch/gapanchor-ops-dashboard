'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Clock, RefreshCw, Search, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import AppleApprovalAnimation, {
  type ApprovalAnimStage,
} from '@/components/approvals/AppleApprovalAnimation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

interface ApprovalItem {
  id: string;
  title: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  category: 'PAYMENT' | 'AI_AGENT' | string;
  customerEmail: string;
  leadName: string;
  phone?: string;
  department?: string;
  course: string;
  source: string;
  details: string;
  hasCallback: boolean;
  subKind?: string | null;
  emailDraftId?: string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  subject?: string | null;
  emailBody?: string | null;
  relatedTasks?: Array<{ code: string; title: string; status: string }> | null;
  sourceEmailRefs?: Array<{ subject: string; folderName?: string; receivedAt?: string }> | null;
  emailSendStatus?: string | null;
  approvedBy?: string | null;
  sentAt?: string | null;
  graphMessageId?: string | null;
  sendError?: string | null;
  requiresReconsent?: boolean;
  createdAt: string;
  completedAt: string | null;
}

function formatCompactDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(startIso: string, endIso: string | null): string | null {
  if (!endIso) return null;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  const diffMin = Math.round((end - start) / 60000);
  if (diffMin < 1) return '<1 min';
  if (diffMin < 60) return `${diffMin} min`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'PAYMENT' | 'AI_AGENT' | 'TASK_REVIEW' | 'CALENDAR' | 'ALL'>('PAYMENT');
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [animStages, setAnimStages] = useState<Record<string, ApprovalAnimStage>>({});

  const fetchApprovals = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/approvals', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setApprovals(data.approvals || []);
      } else {
        toast.error(data.error || 'Failed to load approvals');
      }
    } catch {
      toast.error('Failed to load approvals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApprovals();
  }, []);

  const handleDecision = async (id: string, decision: 'APPROVE' | 'REJECT' | 'RETRY_SEND') => {
    if (processingId === id) return;
    setProcessingId(id);

    if (decision === 'APPROVE') {
      setAnimStages((prev) => ({ ...prev, [id]: 'ring' }));
    }

    try {
      const res = await fetch('/api/approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision }),
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || 'Action failed');
      }

      const nowIso = new Date().toISOString();
      const emailOutcome = data.emailFollowUp;

      if (decision === 'APPROVE') {
        // Stage 2: Circular completion + progressive SVG checkmark
        setAnimStages((prev) => ({ ...prev, [id]: 'check' }));
        await new Promise((r) => setTimeout(r, 650));

        // Stage 3: Smooth card shrink, fade, and translate toward Approved
        setAnimStages((prev) => ({ ...prev, [id]: 'exiting' }));
        await new Promise((r) => setTimeout(r, 400));

        // Stage 4: Move card from Pending to Approved
        setApprovals((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'APPROVED',
                  completedAt: nowIso,
                  ...(emailOutcome
                    ? {
                        emailSendStatus: emailOutcome.emailSendStatus,
                        sentAt: emailOutcome.sentAt || null,
                        graphMessageId: emailOutcome.graphMessageId || null,
                        sendError: emailOutcome.error || null,
                        requiresReconsent: Boolean(emailOutcome.requiresReconsent),
                      }
                    : {}),
                }
              : a
          )
        );
        setAnimStages((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });

        if (emailOutcome) {
          if (emailOutcome.sent) {
            toast.success('Approved and sent via Outlook');
          } else {
            toast.error(emailOutcome.error || 'Approved, but email sending failed — click Retry Send.');
          }
        } else {
          toast.success(
            data.webhookTriggered
              ? 'Approved and sent to Power Automate'
              : 'Approved'
          );
        }
      } else if (decision === 'RETRY_SEND') {
        setApprovals((prev) =>
          prev.map((a) =>
            a.id === id && emailOutcome
              ? {
                  ...a,
                  emailSendStatus: emailOutcome.emailSendStatus,
                  sentAt: emailOutcome.sentAt || a.sentAt,
                  graphMessageId: emailOutcome.graphMessageId || a.graphMessageId,
                  sendError: emailOutcome.error || null,
                  requiresReconsent: Boolean(emailOutcome.requiresReconsent),
                }
              : a
          )
        );
        if (emailOutcome?.sent) {
          toast.success('Email delivered via Outlook');
        } else {
          toast.error(emailOutcome?.error || 'Retry failed');
        }
      } else {
        setApprovals((prev) =>
          prev.map((a) =>
            a.id === id
              ? { ...a, status: 'REJECTED', completedAt: nowIso }
              : a
          )
        );
        toast.info('Rejected — flow stopped');
      }
    } catch (err: any) {
      // Restore original Pending card on failure
      setAnimStages((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast.error(err?.message || 'Failed to process decision');
    } finally {
      setProcessingId(null);
    }
  };

  const courseOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of approvals) {
      if (a.course) set.add(a.course);
    }
    return Array.from(set).sort();
  }, [approvals]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvals.filter((a) => {
      if (activeTab !== 'ALL' && a.category !== activeTab) return false;
      if (courseFilter !== 'ALL' && a.course !== courseFilter) return false;
      if (q) {
        const hay = `${a.leadName} ${a.phone || ''} ${a.customerEmail} ${a.course} ${a.department || ''} ${a.title}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [approvals, activeTab, courseFilter, searchQuery]);

  const pendingItems = useMemo(
    () => filtered.filter((a) => a.status === 'PENDING'),
    [filtered]
  );

  const approvedItems = useMemo(
    () => filtered.filter((a) => a.status === 'APPROVED'),
    [filtered]
  );

  const renderCard = (item: ApprovalItem) => {
    const processingTime = formatDuration(item.createdAt, item.completedAt);
    const stage: ApprovalAnimStage = animStages[item.id] || 'idle';
    const isExiting = stage === 'exiting';

    return (
      <div
        key={item.id}
        className={`rounded-xl border border-slate-200/90 dark:border-slate-800 bg-[#FFFFFF] dark:bg-slate-900 px-3.5 py-3 space-y-2 shadow-[0_4px_14px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-md dark:shadow-black/20 transition-all duration-300 ease-out hover:border-slate-300/90 dark:hover:border-slate-700 hover:shadow-[0_10px_24px_rgba(15,23,42,0.09),0_2px_6px_rgba(15,23,42,0.05)] motion-reduce:transition-none ${
          isExiting
            ? 'opacity-0 scale-95 lg:translate-x-4 -translate-y-2 pointer-events-none'
            : 'opacity-100 scale-100 translate-x-0 translate-y-0 hover:-translate-y-0.5 active:translate-y-0'
        }`}
      >
        {/* Card Header: Title + Plain Coloured Status */}
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-[#171717] dark:text-white leading-tight truncate">
            {item.title}
          </h3>
          <span
            style={{
              color: item.status === 'APPROVED' ? '#15803D' : '#DC2626',
            }}
            className="shrink-0 text-[11px] font-semibold uppercase tracking-wide"
          >
            {item.status}
          </span>
        </div>

        {/* Compact Two-Column Body */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[12px] leading-4">
          <div className="space-y-1 min-w-0">
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Name: </span>
              <span className="font-medium text-[#171717] dark:text-white">
                {item.leadName || '—'}
              </span>
            </div>
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Email: </span>
              <span className="text-[#171717] dark:text-slate-300">
                {item.customerEmail || '—'}
              </span>
            </div>
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Phone: </span>
              <span className="text-[#171717] dark:text-slate-300">
                {item.phone || '—'}
              </span>
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Course: </span>
              <span className="font-medium text-[#171717] dark:text-white">
                {item.course || '—'}
              </span>
            </div>
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Department: </span>
              <span className="text-[#171717] dark:text-slate-300">
                {item.department || 'Training'}
              </span>
            </div>
            <div className="truncate">
              <span className="text-[#64748B] dark:text-slate-400">Source: </span>
              <span className="text-[#171717] dark:text-slate-300">
                {item.source || 'Power Automate'}
              </span>
            </div>
          </div>
        </div>

        {/* Email Follow-Up Preview (when generated by Email Intelligence Agent) */}
        {item.subKind === 'EMAIL_FOLLOWUP' && (
          <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-1.5 text-[11.5px]">
            {item.subject && (
              <div className="font-medium text-[#171717] dark:text-slate-100">
                <span className="text-[#64748B]">Subject: </span>
                {item.subject}
              </div>
            )}
            {item.emailBody && (
              <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#334155] dark:text-slate-300 max-h-36 overflow-y-auto bg-white dark:bg-slate-900/60 p-2 rounded border border-slate-200 dark:border-slate-700">
                {item.emailBody}
              </pre>
            )}
            {Array.isArray(item.relatedTasks) && item.relatedTasks.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {item.relatedTasks.map((rt) => (
                  <span
                    key={rt.code}
                    className="inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-medium text-[#334155] dark:text-slate-300"
                  >
                    {rt.code}: {rt.title}
                  </span>
                ))}
              </div>
            )}
            {Array.isArray(item.sourceEmailRefs) && item.sourceEmailRefs.length > 0 && (
              <div className="text-[10.5px] text-[#64748B]">
                Sources: {item.sourceEmailRefs.map((s) => s.subject).join(' • ')}
              </div>
            )}
          </div>
        )}

        {/* Compact Horizontal Timestamp Row */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#64748B] dark:text-slate-400 pt-0.5">
          <span>Received: {formatCompactDateTime(item.createdAt)}</span>
          {item.status === 'APPROVED' && item.completedAt && (
            <>
              <span>•</span>
              <span>Approved: {formatCompactDateTime(item.completedAt)}</span>
              {processingTime && (
                <>
                  <span>•</span>
                  <span>Processing: {processingTime}</span>
                </>
              )}
            </>
          )}
          {item.sentAt && (
            <>
              <span>•</span>
              <span>Sent: {formatCompactDateTime(item.sentAt)}</span>
            </>
          )}
        </div>

        {/* Compact Footer / Actions */}
        {item.status === 'PENDING' ? (
          stage !== 'idle' ? (
            <div className="flex items-center justify-center gap-2.5 pt-1 h-9">
              <AppleApprovalAnimation stage={stage} size={30} />
              <span className="text-xs font-medium text-[#171717] dark:text-slate-200">
                {stage === 'ring' ? 'Processing…' : 'Approved'}
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={processingId === item.id}
                onClick={() => handleDecision(item.id, 'REJECT')}
                style={{ backgroundColor: '#ffffff', color: '#171717' }}
                className="h-8 rounded-md border border-[#E5E7EB] text-xs font-medium hover:bg-[#FAFAFA] transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingId === item.id}
                onClick={() => handleDecision(item.id, 'APPROVE')}
                style={{ backgroundColor: '#171717', color: '#ffffff' }}
                className="h-8 rounded-md text-xs font-medium hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
              >
                Approve
              </button>
            </div>
          )
        ) : (
          <div className="text-[11.5px] font-medium pt-0.5 flex flex-wrap items-center justify-between gap-2">
            {item.status === 'APPROVED' ? (
              item.subKind === 'EMAIL_FOLLOWUP' ? (
                item.emailSendStatus === 'SENT' ? (
                  <span style={{ color: '#15803D' }}>
                    Approved & Sent via Outlook{item.graphMessageId ? ` • Ref ${item.graphMessageId.slice(0, 12)}` : ''}
                  </span>
                ) : item.emailSendStatus === 'SEND_FAILED' ? (
                  <>
                    <span style={{ color: '#DC2626' }}>
                      Send Failed: {item.sendError || 'Outlook Graph error'}
                    </span>
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleDecision(item.id, 'RETRY_SEND')}
                      className="px-2.5 py-1 rounded-md border border-[#E5E7EB] bg-white text-[11px] font-semibold text-[#171717] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      {processingId === item.id ? 'Retrying…' : 'Retry Send'}
                    </button>
                  </>
                ) : (
                  <span style={{ color: '#15803D' }}>Approved</span>
                )
              ) : (
                <span style={{ color: '#15803D' }}>
                  {item.hasCallback ? 'Approved & Dispatched' : 'Approved'}
                </span>
              )
            ) : (
              <span style={{ color: '#DC2626' }}>Rejected</span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#050811] text-[#171717] dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#080D1B]/90 backdrop-blur-md">
        <div className="w-full px-3 sm:px-5 lg:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-1.5 w-8 h-8 md:w-auto md:h-auto md:px-3 md:py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 no-underline shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Dashboard</span>
            </Link>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 md:w-5 md:h-5 text-indigo-600 dark:text-cyan-400 shrink-0" />
              <h1 className="text-[15px] md:text-lg font-extrabold tracking-tight truncate whitespace-nowrap">
                Approvals
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={fetchApprovals} disabled={loading} className="w-8 h-8 p-0 md:w-auto md:h-9 md:px-3">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Refresh</span>
            </Button>
            <NavDrawerButton className="!w-8 !h-8 md:!w-10 md:!h-10" />
          </div>
        </div>
      </header>

      <main className="w-full px-3 sm:px-5 lg:px-6 py-5 space-y-5">
        {/* Category Tabs & Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-3">
          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="flex-1 md:flex-initial inline-flex flex-nowrap overflow-x-auto no-scrollbar rounded-xl border border-[#E2E8F0] dark:border-slate-700 p-1 bg-white dark:bg-slate-900/70 gap-1 min-w-0">
              {(
                [
                  ['PAYMENT', 'Payments'],
                  ['AI_AGENT', 'AI Agent'],
                  ['TASK_REVIEW', 'Task Reviews'],
                  ['CALENDAR', 'Calendar'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  style={
                    activeTab === tabKey
                      ? { backgroundColor: '#171717', color: '#ffffff' }
                      : undefined
                  }
                  className={`px-2.5 md:px-3 py-1 rounded-lg text-[11px] md:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === tabKey
                      ? ''
                      : 'text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setActiveTab('ALL')}
                style={
                  activeTab === 'ALL'
                    ? { backgroundColor: '#171717', color: '#ffffff' }
                    : undefined
                }
                className={`hidden md:inline-flex px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'ALL'
                    ? ''
                    : 'text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All
              </button>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('ALL')}
              style={
                activeTab === 'ALL'
                  ? { backgroundColor: '#171717', color: '#ffffff' }
                  : undefined
              }
              className={`md:hidden inline-flex items-center justify-center px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'ALL'
                  ? 'border-[#171717]'
                  : 'border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900/70 text-slate-700 dark:text-slate-300'
              }`}
            >
              All
            </button>
          </div>

          <div className="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-64 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone..."
                className="compact-mobile-input pl-8 h-9 text-xs border-[#E2E8F0] dark:border-slate-700 w-full"
              />
            </div>
            <Select
              aria-label="Filter by Enrolling For"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="compact-mobile-input h-9 text-xs w-full min-[380px]:w-36 md:w-44 border-[#E2E8F0] dark:border-slate-700 shrink-0"
            >
              <option value="ALL">Enrolling For: All</option>
              {courseOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Two Equal-Width Side-by-Side Sections */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {[...Array(2)].map((_, i) => (
              <div key={i} className="h-52 rounded-xl bg-slate-200/60 dark:bg-slate-800/50 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* LEFT SECTION — PENDING APPROVALS */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Pending Approvals ({pendingItems.length})
                </h2>
              </div>

              {pendingItems.length === 0 ? (
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-6 min-h-[112px] flex flex-col items-center justify-center text-center space-y-1.5">
                  <Clock className="w-6 h-6 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    No pending approvals
                  </p>
                </div>
              ) : (
                <div className="flex flex-col lg:flex-row gap-3 items-start">
                  <div className="w-full lg:w-[75%] space-y-3">{pendingItems.map(renderCard)}</div>
                  <aside className="hidden lg:block lg:w-[25%] rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2 text-[11.5px]">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600">
                      Queue Overview
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Awaiting</span>
                      <span className="font-semibold text-[#DC2626]">{pendingItems.length}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Category</span>
                      <span className="font-medium text-[#171717] dark:text-slate-200 truncate">{activeTab}</span>
                    </div>
                  </aside>
                </div>
              )}
            </section>

            {/* RIGHT SECTION — APPROVED */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Approved ({approvedItems.length})
                </h2>
              </div>

              {approvedItems.length === 0 ? (
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-6 min-h-[112px] flex flex-col items-center justify-center text-center space-y-1.5">
                  <CheckCircle2 className="w-6 h-6 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    No approved requests yet
                  </p>
                </div>
              ) : (
                <div className="flex flex-col lg:flex-row gap-3 items-start">
                  <div className="w-full lg:w-[75%] space-y-3">{approvedItems.map(renderCard)}</div>
                  <aside className="hidden lg:block lg:w-[25%] rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2 text-[11.5px]">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-600">
                      Dispatch Summary
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Completed</span>
                      <span className="font-semibold text-[#15803D]">{approvedItems.length}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Latest</span>
                      <span className="font-medium text-[#171717] dark:text-slate-200 truncate">
                        {formatCompactDateTime(approvedItems[0]?.completedAt)}
                      </span>
                    </div>
                  </aside>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
