'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Clock, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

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
  createdAt: string;
  completedAt: string | null;
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'PAYMENT' | 'AI_AGENT' | 'ALL'>('PAYMENT');
  const [processingId, setProcessingId] = useState<string | null>(null);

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

  const handleDecision = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    setProcessingId(id);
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
      setApprovals((prev) =>
        prev.map((a) =>
          a.id === id
            ? { ...a, status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' }
            : a
        )
      );
      if (decision === 'APPROVE') {
        toast.success(
          data.webhookTriggered
            ? 'Approved and sent to Power Automate'
            : 'Approved'
        );
      } else {
        toast.info('Rejected — flow stopped');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to process decision');
    } finally {
      setProcessingId(null);
    }
  };

  const filtered = useMemo(() => {
    if (activeTab === 'ALL') return approvals;
    return approvals.filter((a) => a.category === activeTab);
  }, [approvals, activeTab]);

  const pendingCount = filtered.filter((a) => a.status === 'PENDING').length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#050811] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#080D1B]/90 backdrop-blur-md">
        <div className="w-full px-3 sm:px-5 lg:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 no-underline shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-cyan-400 shrink-0" />
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                Approvals
              </h1>
              {pendingCount > 0 && <Badge>{pendingCount} Pending</Badge>}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={fetchApprovals} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <NavDrawerButton />
          </div>
        </div>
      </header>

      <main className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-5 space-y-4">
        {/* Category Tabs */}
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 p-1 bg-white dark:bg-slate-900/70 gap-1">
          {(
            [
              ['PAYMENT', 'Payments'],
              ['AI_AGENT', 'AI Agent'],
              ['ALL', 'All'],
            ] as const
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setActiveTab(tabKey)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === tabKey
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Approval Cards */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-36 rounded-xl bg-slate-200/60 dark:bg-slate-800/50 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-8 text-center space-y-2">
            <Clock className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No {activeTab === 'PAYMENT' ? 'payment' : activeTab === 'AI_AGENT' ? 'AI Agent' : ''} approvals right now
            </p>
            <p className="text-xs text-slate-500">
              When Power Automate or the AI Agent requests human approval, the card will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 sm:p-5 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5">
                    <h2 className="text-[15px] font-semibold text-[#111827] dark:text-white">
                      {item.title}
                    </h2>
                    <div className="text-[13.5px] text-[#374151] dark:text-slate-300 space-y-0.5">
                      <div>
                        <span className="font-medium text-[#111827] dark:text-white">{item.leadName || item.customerEmail}</span>
                        {item.phone ? ` • ${item.phone}` : ''}
                      </div>
                      <div className="text-[#4B5563] dark:text-slate-400">
                        {item.customerEmail} • {item.course}{item.department ? ` (${item.department})` : ''}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant={item.status === 'PENDING' ? 'default' : 'secondary'}
                    className="shrink-0"
                  >
                    {item.status}
                  </Badge>
                </div>

                <p className="text-xs text-[#6B7280] dark:text-slate-400">
                  {item.status === 'PENDING'
                    ? 'Approving authorizes sending the payment email immediately.'
                    : item.status === 'APPROVED'
                    ? 'Approved and dispatched.'
                    : 'Rejected — flow stopped.'}
                </p>

                {item.status === 'PENDING' ? (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleDecision(item.id, 'REJECT')}
                      style={{ backgroundColor: '#ffffff', color: '#111827' }}
                      className="h-10 rounded-lg border border-[#D1D5DB] text-sm font-semibold hover:bg-[#F9FAFB] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleDecision(item.id, 'APPROVE')}
                      style={{ backgroundColor: '#111827', color: '#ffffff' }}
                      className="h-10 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      {processingId === item.id ? 'Processing…' : 'Approve'}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-semibold pt-1">
                    {item.status === 'APPROVED' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" /> Approved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                        <XCircle className="w-4 h-4" /> Rejected
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
