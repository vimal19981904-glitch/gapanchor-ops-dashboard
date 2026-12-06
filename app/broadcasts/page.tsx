'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';

interface BroadcastAccount {
  id: string;
  label: string | null;
  phoneNumber: string | null;
  status: string;
}

interface BroadcastActivityItem {
  id: string;
  action: string;
  details: string | null;
  createdAt: string;
}

interface BroadcastItem {
  id: string;
  name: string;
  message: string;
  status: string;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  delayMs: number;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  createdByName: string | null;
  createdAt: string;
  account: BroadcastAccount;
  activities: BroadcastActivityItem[];
}

interface CrmLeadOption {
  id: string;
  participantName: string;
  phone: string;
  topic: string;
  contactStatus: string;
}

const STATUS_STYLE: Record<string, string> = {
  DRAFT: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  SCHEDULED: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  QUEUED: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  DISPATCHING: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  RUNNING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PAUSED: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  COMPLETED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  CANCELLED: 'bg-slate-800 text-slate-400 border-slate-700',
  FAILED: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

export default function BroadcastsPage() {
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [accounts, setAccounts] = useState<BroadcastAccount[]>([]);
  const [leads, setLeads] = useState<CrmLeadOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Create Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [campaignName, setCampaignName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [message, setMessage] = useState(
    'Hi {{name}}, greetings from GapAnchor! Let us know if you would like a quick walkthrough of our upcoming batch.',
  );
  const [delayMs, setDelayMs] = useState(3000);
  const [sendMode, setSendMode] = useState<'NOW' | 'SCHEDULE' | 'DRAFT'>('NOW');
  const [scheduledAt, setScheduledAt] = useState('');
  const [recipientTab, setRecipientTab] = useState<'LEADS' | 'MANUAL'>('LEADS');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [leadQuery, setLeadQuery] = useState('');
  const [manualText, setManualText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (withLeads = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/broadcasts${withLeads ? '?includeLeads=true' : ''}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (json.success) {
        setBroadcasts(json.broadcasts || []);
        const accs: BroadcastAccount[] = json.accounts || [];
        setAccounts(accs);
        if (withLeads && json.leads) {
          setLeads(json.leads);
        }
        setAccountId((prev) => {
          if (prev && accs.some((a) => a.id === prev)) return prev;
          return accs.find((a) => a.status === 'CONNECTED')?.id ?? accs[0]?.id ?? '';
        });
      } else {
        toast.error(json.error || 'Failed to load broadcasts');
      }
    } catch {
      toast.error('Network error loading broadcasts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  const filteredBroadcasts = useMemo(() => {
    return broadcasts.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!b.name.toLowerCase().includes(q) && !b.message.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [broadcasts, statusFilter, search]);

  const filteredLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        l.participantName.toLowerCase().includes(q) ||
        l.phone.includes(q) ||
        l.topic.toLowerCase().includes(q),
    );
  }, [leads, leadQuery]);

  const controlBroadcast = async (
    id: string,
    action: 'launch' | 'resume' | 'pause' | 'cancel',
    retryFailed = false,
  ) => {
    try {
      const res = await fetch(`/api/broadcasts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, retryFailed }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to update campaign');
        return;
      }
      toast.success(`Campaign updated (${action})`);
      await loadData(false);
    } catch {
      toast.error('Failed to update campaign status');
    }
  };

  const deleteBroadcast = async (id: string) => {
    try {
      const res = await fetch(`/api/broadcasts/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Delete failed');
        return;
      }
      toast.success('Broadcast deleted');
      await loadData(false);
    } catch {
      toast.error('Delete failed');
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const recipients: Array<{ phone: string; name?: string; enquiryId?: string }> = [];

    if (recipientTab === 'LEADS') {
      for (const lead of leads) {
        if (selectedLeadIds.has(lead.id)) {
          recipients.push({
            phone: lead.phone,
            name: lead.participantName,
            enquiryId: lead.id,
          });
        }
      }
    } else {
      for (const rawLine of manualText.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        const parts = line.split(',').map((s) => s.trim());
        if (parts.length >= 2) {
          recipients.push({ name: parts[0], phone: parts[1] });
        } else {
          recipients.push({ phone: parts[0] });
        }
      }
    }

    if (recipients.length === 0) {
      toast.error('Select CRM leads or paste at least one recipient phone number');
      return;
    }

    if (sendMode === 'SCHEDULE' && !scheduledAt) {
      toast.error('Choose a schedule date & time');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          name: campaignName,
          message,
          delayMs,
          recipients,
          launchNow: sendMode === 'NOW',
          scheduledAt: sendMode === 'SCHEDULE' ? new Date(scheduledAt).toISOString() : null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to create campaign');
        return;
      }
      toast.success(
        sendMode === 'NOW'
          ? 'Broadcast queued! Worker will dispatch throttled messages shortly.'
          : sendMode === 'SCHEDULE'
            ? 'Broadcast scheduled successfully.'
            : 'Draft broadcast saved.',
      );
      setModalOpen(false);
      setCampaignName('');
      setSelectedLeadIds(new Set());
      setManualText('');
      await loadData(false);
    } catch {
      toast.error('Failed to create campaign');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleLead = (id: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalSent = broadcasts.reduce((sum, b) => sum + b.sentCount, 0);
  const runningCount = broadcasts.filter((b) =>
    ['RUNNING', 'QUEUED', 'DISPATCHING'].includes(b.status),
  ).length;
  const scheduledCount = broadcasts.filter((b) => b.status === 'SCHEDULED').length;

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 p-3 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href="/"
                className="group flex items-center justify-center w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/50 text-slate-300 hover:text-white transition-all shrink-0"
              >
                <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                <span className="text-xs font-semibold hidden md:inline ml-1.5">Dashboard</span>
              </Link>
              <div className="min-w-0">
                <h1 className="text-base sm:text-2xl font-bold sm:font-black tracking-tight text-white truncate">
                  WhatsApp Broadcasts & Scheduler
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  BullMQ throttled campaign dispatch, pause/cancel mid-batch, and scheduled launches
                </p>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadData(false)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-lg shadow-cyan-500/20 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Broadcast
            </button>
            <div className="hidden sm:block shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Total Campaigns
            </span>
            <p className="text-2xl font-black text-white mt-1">{broadcasts.length}</p>
            <span className="text-[11px] text-slate-500">All CRM Campaigns</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-amber-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Active / Queued
            </span>
            <p className="text-2xl font-black text-amber-400 mt-1">{runningCount}</p>
            <span className="text-[11px] text-slate-500">Throttled Worker Queue</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-indigo-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Scheduled Upcoming
            </span>
            <p className="text-2xl font-black text-indigo-400 mt-1">{scheduledCount}</p>
            <span className="text-[11px] text-slate-500">Auto-dispatched when due</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-emerald-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Messages Delivered
            </span>
            <p className="text-2xl font-black text-emerald-400 mt-1">{totalSent}</p>
            <span className="text-[11px] text-slate-500">Cumulative Broadcasts</span>
          </div>
        </div>

        {/* Filters */}
        <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex flex-col sm:flex-row gap-3 items-center justify-between">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaign title or message text..."
            className="w-full sm:w-80 px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
          />
          <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto">
            {['ALL', 'RUNNING', 'SCHEDULED', 'PAUSED', 'COMPLETED', 'FAILED'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  statusFilter === st
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'bg-slate-800/70 text-slate-400 hover:text-white border border-slate-700/50'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Campaign List */}
        {loading && broadcasts.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
            Loading broadcasts...
          </div>
        ) : filteredBroadcasts.length === 0 ? (
          <div className="p-12 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
            <Send className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-bold text-white">No broadcasts match your filter</p>
            <p className="text-xs text-slate-400">
              Create a WhatsApp campaign targeting GapLink CRM enquiries or custom phone lists.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredBroadcasts.map((b) => {
              const pct = b.totalCount > 0 ? Math.round(((b.sentCount + b.failedCount) / b.totalCount) * 100) : 0;
              const badge = STATUS_STYLE[b.status] || STATUS_STYLE.DRAFT;
              return (
                <div
                  key={b.id}
                  className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white">{b.name}</h3>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge}`}>
                          {b.status}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          via {b.account.label || 'WhatsApp'}
                          {b.account.phoneNumber ? ` (+${b.account.phoneNumber})` : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 bg-slate-950/60 p-2.5 rounded-lg border border-slate-800/70">
                        {b.message}
                      </p>
                      <div className="flex items-center gap-4 text-[11px] text-slate-400 flex-wrap pt-1">
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-cyan-400" />
                          Total: <strong className="text-white">{b.totalCount}</strong>
                        </span>
                        <span className="flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sent: <strong>{b.sentCount}</strong>
                        </span>
                        {b.failedCount > 0 && (
                          <span className="flex items-center gap-1 text-rose-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Failed: <strong>{b.failedCount}</strong>
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          Throttle: {Math.round(b.delayMs / 1000)}s/msg
                        </span>
                        {b.scheduledAt && (
                          <span className="flex items-center gap-1 text-indigo-300">
                            <CalendarClock className="w-3.5 h-3.5" />
                            Scheduled: {new Date(b.scheduledAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {(b.status === 'DRAFT' || b.status === 'SCHEDULED') && (
                        <button
                          onClick={() => void controlBroadcast(b.id, 'launch')}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Launch Now
                        </button>
                      )}
                      {b.status === 'PAUSED' && (
                        <button
                          onClick={() => void controlBroadcast(b.id, 'resume')}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Resume
                        </button>
                      )}
                      {b.status === 'FAILED' && (
                        <button
                          onClick={() => void controlBroadcast(b.id, 'resume', true)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Retry Failed
                        </button>
                      )}
                      {['RUNNING', 'QUEUED', 'DISPATCHING'].includes(b.status) && (
                        <button
                          onClick={() => void controlBroadcast(b.id, 'pause')}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 cursor-pointer"
                        >
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </button>
                      )}
                      {!['COMPLETED', 'CANCELLED'].includes(b.status) && (
                        <button
                          onClick={() => void controlBroadcast(b.id, 'cancel')}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        onClick={() => void deleteBroadcast(b.id)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 cursor-pointer"
                        title="Delete campaign"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {b.activities[0] && (
                      <p className="text-[11px] text-slate-400">
                        Latest log: <strong className="text-slate-300">{b.activities[0].action}</strong>
                        {b.activities[0].details ? ` — ${b.activities[0].details}` : ''}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Broadcast Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700/70 p-5 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Create WhatsApp Broadcast</h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCampaign} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Campaign Name
                  </label>
                  <input
                    type="text"
                    required
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="e.g. Manhattan WMS Weekend Batch"
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Sender WhatsApp Account
                  </label>
                  <select
                    required
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="">Choose account...</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label || 'Account'} ({acc.status})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-300">Message Template</label>
                  <div className="flex items-center gap-1.5">
                    {['{{name}}', '{{phone}}'].map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => setMessage((m) => `${m} ${token}`)}
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                      >
                        + {token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              {/* Dispatch timing & throttling */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Send Mode
                  </label>
                  <select
                    value={sendMode}
                    onChange={(e) => setSendMode(e.target.value as 'NOW' | 'SCHEDULE' | 'DRAFT')}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="NOW">Launch Immediately</option>
                    <option value="SCHEDULE">Schedule for Later</option>
                    <option value="DRAFT">Save as Draft</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Delay Between Messages
                  </label>
                  <select
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value={2000}>2 seconds</option>
                    <option value={3000}>3 seconds (Recommended)</option>
                    <option value={5000}>5 seconds (Safe bulk)</option>
                    <option value={10000}>10 seconds (Ultra conservative)</option>
                  </select>
                </div>
                {sendMode === 'SCHEDULE' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Scheduled Date & Time
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                    />
                  </div>
                )}
              </div>

              {/* Recipient Picker */}
              <div className="border border-slate-800 rounded-xl p-3 space-y-2.5 bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRecipientTab('LEADS')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        recipientTab === 'LEADS'
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      CRM Leads ({selectedLeadIds.size} selected)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecipientTab('MANUAL')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        recipientTab === 'MANUAL'
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Paste Numbers
                    </button>
                  </div>

                  {recipientTab === 'LEADS' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedLeadIds(new Set(filteredLeads.map((l) => l.id)))
                        }
                        className="text-[11px] text-cyan-400 hover:underline cursor-pointer"
                      >
                        Select Visible ({filteredLeads.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedLeadIds(new Set())}
                        className="text-[11px] text-slate-400 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {recipientTab === 'LEADS' ? (
                  <>
                    <input
                      type="text"
                      value={leadQuery}
                      onChange={(e) => setLeadQuery(e.target.value)}
                      placeholder="Filter enquiries by name, phone, or topic..."
                      className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-800 text-white"
                    />
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/60">
                      {filteredLeads.map((lead) => (
                        <label
                          key={lead.id}
                          className="flex items-center justify-between gap-2 py-1.5 px-1 text-xs cursor-pointer hover:bg-slate-900/60"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedLeadIds.has(lead.id)}
                              onChange={() => toggleLead(lead.id)}
                              className="rounded border-slate-700"
                            />
                            <span className="font-semibold text-white truncate">
                              {lead.participantName}
                            </span>
                            <span className="text-slate-400 shrink-0">{lead.phone}</span>
                          </div>
                          <span className="text-[10px] text-cyan-400 shrink-0">{lead.topic}</span>
                        </label>
                      ))}
                    </div>
                  </>
                ) : (
                  <textarea
                    rows={5}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder={`Name, Phone (one per line):\nArul, 919876543210\nPriya, 919812345678`}
                    className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-900 border border-slate-800 text-white"
                  />
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving...' : 'Create Broadcast'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
