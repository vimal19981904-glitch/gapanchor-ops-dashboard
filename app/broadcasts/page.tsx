'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as XLSX from 'xlsx';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSpreadsheet,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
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
  serviceType?: string | null;
  contactStatus: string;
}

interface ExcelRecipientRow {
  phone: string;
  rawDigits: string;
  name: string;
}

interface BroadcastRecipientDetail {
  id: string;
  phone: string;
  name: string | null;
  status: string;
  sentAt: string | null;
  errorMessage: string | null;
}

// Borderless clean status pills matching Leads / Tasks aesthetic
const STATUS_MARK: Record<string, { wrap: string; dot: string }> = {
  DRAFT: { wrap: 'bg-slate-500/10 text-slate-400', dot: 'bg-slate-400' },
  SCHEDULED: { wrap: 'bg-indigo-500/10 text-indigo-400', dot: 'bg-indigo-400' },
  QUEUED: { wrap: 'bg-slate-500/10 text-slate-300', dot: 'bg-slate-400' },
  DISPATCHING: { wrap: 'bg-amber-500/10 text-amber-400', dot: 'bg-amber-400' },
  RUNNING: { wrap: 'bg-amber-500/15 text-amber-400', dot: 'bg-amber-400' },
  PAUSED: { wrap: 'bg-orange-500/15 text-orange-400', dot: 'bg-orange-400' },
  COMPLETED: { wrap: 'bg-emerald-500/10 text-emerald-400', dot: 'bg-emerald-400' },
  CANCELLED: { wrap: 'bg-slate-500/10 text-slate-400', dot: 'bg-slate-400' },
  FAILED: { wrap: 'bg-rose-500/15 text-rose-400', dot: 'bg-rose-400' },
};

function formatDelayLabel(delayMs: number): string {
  if (delayMs >= 150_000) return 'Random 30s–3m Rotating (Ultra Safe)';
  if (delayMs >= 55_000) return 'Random 10s–60s Rotating (Anti-Ban)';
  if (delayMs >= 25_000) return 'Random 10s–30s Rotating';
  if (delayMs >= 10_000) return 'Random 10s–20s Floor';
  return `${Math.round(delayMs / 1000)}s/msg`;
}

function estimateBatchEta(delayMs: number, count: number): string {
  if (count <= 1) return 'Instant (< 10s)';
  const avgSec =
    delayMs >= 150_000
      ? 90
      : delayMs >= 55_000
        ? 28
        : delayMs >= 25_000
          ? 20
          : 15;
  const totalSec = (count - 1) * avgSec;
  if (totalSec < 60) return `~${totalSec}s`;
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `~${mins} min`;
  const hrs = (totalSec / 3600).toFixed(1);
  return `~${hrs} hrs`;
}

function formatExcelPhone(rawDigits: string, prefix91: boolean): string {
  if (prefix91 && rawDigits.length === 10) {
    return `91${rawDigits}`;
  }
  return rawDigits;
}

function findColumnKey(keys: string[], candidates: string[]): string | null {
  const lowered = keys.map((k) => ({ raw: k, clean: k.trim().toLowerCase().replace(/[\s_.\-]+/g, '') }));
  for (const cand of candidates) {
    const match = lowered.find((entry) => entry.clean.includes(cand));
    if (match) return match.raw;
  }
  return null;
}

export default function BroadcastsPage() {
  const router = useRouter();
  const [navigatingDashboard, setNavigatingDashboard] = useState(false);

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
  const [delayMs, setDelayMs] = useState(180_000);
  const [sendMode, setSendMode] = useState<'NOW' | 'SCHEDULE' | 'DRAFT'>('NOW');
  const [scheduledAt, setScheduledAt] = useState('');
  const [recipientTab, setRecipientTab] = useState<'LEADS' | 'EXCEL' | 'MANUAL'>('LEADS');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [leadQuery, setLeadQuery] = useState('');
  const [leadTopicFilter, setLeadTopicFilter] = useState('ALL');
  const [excelRows, setExcelRows] = useState<ExcelRecipientRow[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [prefixIndia91, setPrefixIndia91] = useState(true);
  const [manualText, setManualText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [expandedBroadcastId, setExpandedBroadcastId] = useState<string | null>(null);
  const [recipientDetailsById, setRecipientDetailsById] = useState<
    Record<string, BroadcastRecipientDetail[]>
  >({});
  const [loadingRecipientsId, setLoadingRecipientsId] = useState<string | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    router.prefetch('/');
  }, [router]);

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

  const leadTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of leads) {
      const label = (lead.topic || lead.serviceType || '').trim();
      if (!label) continue;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadTopicFilter !== 'ALL') {
        const label = (l.topic || l.serviceType || '').trim();
        if (label !== leadTopicFilter) return false;
      }
      if (!q) return true;
      return (
        l.participantName.toLowerCase().includes(q) ||
        l.phone.includes(q) ||
        l.topic.toLowerCase().includes(q) ||
        (l.serviceType || '').toLowerCase().includes(q)
      );
    });
  }, [leads, leadQuery, leadTopicFilter]);

  const parsedManualRecipients = useMemo(() => {
    const list: Array<{ phone: string; name?: string }> = [];
    for (const rawLine of manualText.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length >= 2) {
        const digits = parts[1].replace(/\D/g, '');
        if (digits.length >= 7) list.push({ name: parts[0], phone: digits });
      } else {
        const digits = parts[0].replace(/\D/g, '');
        if (digits.length >= 7) list.push({ phone: digits });
      }
    }
    return list;
  }, [manualText]);

  const activeRecipientCount = useMemo(() => {
    if (recipientTab === 'LEADS') return selectedLeadIds.size;
    if (recipientTab === 'EXCEL') return excelRows.length;
    return parsedManualRecipients.length;
  }, [recipientTab, selectedLeadIds.size, excelRows.length, parsedManualRecipients.length]);

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array', raw: false });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        toast.error('No worksheet found in uploaded file');
        return;
      }

      const sheet = workbook.Sheets[firstSheet];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (rawJson.length === 0) {
        toast.error('Spreadsheet appears empty');
        return;
      }

      const sampleKeys = Object.keys(rawJson[0]);
      let phoneCol = findColumnKey(sampleKeys, [
        'mobilenumber',
        'mobileno',
        'phonenumber',
        'phoneno',
        'whatsapp',
        'contactnumber',
        'contactno',
        'mobile',
        'phone',
        'phno',
        'tel',
        'cell',
        'number',
        'contact',
      ]);

      // Fallback: inspect sample rows to detect which column holds phone numbers
      if (!phoneCol) {
        let bestKey = sampleKeys[0];
        let bestScore = -1;
        for (const key of sampleKeys) {
          const score = rawJson.slice(0, 15).filter((r) => {
            const digits = String(r[key] ?? '').replace(/\D/g, '');
            return digits.length >= 7 && digits.length <= 15;
          }).length;
          if (score > bestScore) {
            bestScore = score;
            bestKey = key;
          }
        }
        phoneCol = bestKey;
      }

      const nameCol =
        findColumnKey(
          sampleKeys.filter((k) => k !== phoneCol),
          ['participantname', 'fullname', 'contactname', 'studentname', 'name', 'lead', 'student', 'client'],
        ) ||
        sampleKeys.find((k) => k !== phoneCol) ||
        sampleKeys[0];

      const seen = new Set<string>();
      const parsed: ExcelRecipientRow[] = [];

      for (const row of rawJson) {
        const rawPhone = String(row[phoneCol] ?? '').trim();
        const rawDigits = rawPhone.replace(/\D/g, '');
        if (rawDigits.length < 7) continue;
        const phone = formatExcelPhone(rawDigits, prefixIndia91);
        if (seen.has(phone)) continue;
        seen.add(phone);
        const rawName = nameCol !== phoneCol ? String(row[nameCol] ?? '').trim() : '';
        parsed.push({
          name: rawName || `+${phone}`,
          rawDigits,
          phone,
        });
      }

      if (parsed.length === 0) {
        toast.error('No valid mobile numbers found. Ensure Name and Mobile Number columns exist.');
        return;
      }

      setExcelRows(parsed);
      setExcelFileName(file.name);
      setRecipientTab('EXCEL');
      if (!campaignName.trim()) {
        setCampaignName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
      toast.success(`Imported ${parsed.length} contacts from ${file.name}`);
    } catch {
      toast.error('Could not read Excel/CSV file. Verify format (.xlsx, .xls, .csv).');
    } finally {
      e.target.value = '';
    }
  };

  const toggleExpandRecipients = async (broadcastId: string) => {
    if (expandedBroadcastId === broadcastId) {
      setExpandedBroadcastId(null);
      return;
    }
    setExpandedBroadcastId(broadcastId);
    setLoadingRecipientsId(broadcastId);
    try {
      const res = await fetch(`/api/broadcasts/${broadcastId}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success && json.broadcast?.recipients) {
        setRecipientDetailsById((prev) => ({
          ...prev,
          [broadcastId]: json.broadcast.recipients,
        }));
      }
    } catch {
      toast.error('Failed to load recipient list');
    } finally {
      setLoadingRecipientsId(null);
    }
  };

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

    if (!campaignName.trim()) {
      toast.error('Please enter a Campaign Name');
      return;
    }
    if (!accountId) {
      toast.error('Please choose a Sender WhatsApp Account');
      return;
    }
    if (!message.trim()) {
      toast.error('Please enter a Message Template');
      return;
    }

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
    } else if (recipientTab === 'EXCEL') {
      for (const row of excelRows) {
        recipients.push({
          phone: formatExcelPhone(row.rawDigits, prefixIndia91),
          name: row.name,
        });
      }
    } else {
      for (const row of parsedManualRecipients) {
        recipients.push(row);
      }
    }

    if (recipients.length === 0) {
      toast.error('Select CRM leads, import an Excel sheet, or paste recipient numbers');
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
          ? 'Broadcast queued with randomized 10s+ anti-ban cadence.'
          : sendMode === 'SCHEDULE'
            ? 'Broadcast scheduled successfully.'
            : 'Draft broadcast saved.',
      );
      setModalOpen(false);
      setCampaignName('');
      setSelectedLeadIds(new Set());
      setExcelRows([]);
      setExcelFileName('');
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

  const selectFilteredLeads = () => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      for (const lead of filteredLeads) {
        next.add(lead.id);
      }
      return next;
    });
  };

  const totalSent = broadcasts.reduce((sum, b) => sum + b.sentCount, 0);
  const runningCount = broadcasts.filter((b) =>
    ['RUNNING', 'QUEUED', 'DISPATCHING'].includes(b.status),
  ).length;
  const scheduledCount = broadcasts.filter((b) => b.status === 'SCHEDULED').length;

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 w-full">
      <div className="w-full max-w-full px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Full-Width Header matching Leads */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                disabled={navigatingDashboard}
                onMouseEnter={() => router.prefetch('/')}
                onClick={() => {
                  setNavigatingDashboard(true);
                  router.push('/');
                }}
                className="group flex items-center justify-center w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/50 text-slate-300 hover:text-white transition-all shrink-0 cursor-pointer disabled:opacity-75"
              >
                {navigatingDashboard ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
                ) : (
                  <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                )}
                <span className="text-xs font-semibold hidden md:inline ml-1.5">
                  {navigatingDashboard ? 'Opening...' : 'Dashboard'}
                </span>
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-2xl font-bold sm:font-black tracking-tight text-white truncate">
                  WhatsApp Broadcasts
                </h1>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 sm:ml-auto shrink-0">
            <button
              onClick={() => void loadData(false)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer"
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
            <span className="text-[11px] text-slate-500">Randomized Anti-Ban Queue</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Scheduled Upcoming
            </span>
            <p className="text-2xl font-black text-slate-200 mt-1">{scheduledCount}</p>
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
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  statusFilter === st
                    ? 'bg-slate-800 text-white border border-slate-600'
                    : 'bg-slate-900/70 text-slate-400 hover:text-white border border-slate-800'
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
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
            Loading broadcasts...
          </div>
        ) : filteredBroadcasts.length === 0 ? (
          <div className="p-12 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
            <Send className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-bold text-white">No broadcasts match your filter</p>
            <p className="text-xs text-slate-400">
              Create a WhatsApp campaign targeting CRM leads, Excel sheets, or custom phone lists.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredBroadcasts.map((b) => {
              const pct =
                b.totalCount > 0 ? Math.round(((b.sentCount + b.failedCount) / b.totalCount) * 100) : 0;
              const mark = STATUS_MARK[b.status] || STATUS_MARK.DRAFT;
              return (
                <div
                  key={b.id}
                  className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white">{b.name}</h3>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${mark.wrap}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${mark.dot}`} />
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
                          <Users className="w-3.5 h-3.5 text-slate-400" />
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
                          Cadence: {formatDelayLabel(b.delayMs)}
                        </span>
                        {b.scheduledAt && (
                          <span className="flex items-center gap-1 text-slate-300">
                            <CalendarClock className="w-3.5 h-3.5" />
                            Scheduled: {new Date(b.scheduledAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleExpandRecipients(b.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Recipients ({b.totalCount})</span>
                        {expandedBroadcastId === b.id ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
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
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 cursor-pointer"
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
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        title="Delete campaign"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Clean Emerald Progress Bar */}
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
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

                  {/* Expanded Recipients Table */}
                  {expandedBroadcastId === b.id && (
                    <div className="border-t border-slate-800 pt-3">
                      {loadingRecipientsId === b.id && !recipientDetailsById[b.id] ? (
                        <div className="py-4 text-xs text-slate-400 flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading recipients...
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800/60 bg-slate-950/50">
                          {(recipientDetailsById[b.id] || []).map((rec, i) => (
                            <div
                              key={rec.id}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-[10px] text-slate-500 w-6 shrink-0">
                                  #{i + 1}
                                </span>
                                <span className="font-semibold text-white truncate">
                                  {rec.name || `+${rec.phone}`}
                                </span>
                                <span className="text-slate-400 font-mono shrink-0">
                                  +{rec.phone}
                                </span>
                              </div>
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                                  rec.status === 'SENT'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : rec.status === 'FAILED'
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {rec.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Larger Create Broadcast Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700/70 p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base sm:text-lg font-bold text-white">Create WhatsApp Broadcast</h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCampaign} noValidate className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                    className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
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
                    className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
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
                        className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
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
                  className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              {/* Dispatch timing & anti-ban random cadence */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Send Mode
                  </label>
                  <select
                    value={sendMode}
                    onChange={(e) => setSendMode(e.target.value as 'NOW' | 'SCHEDULE' | 'DRAFT')}
                    className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="NOW">Launch Immediately</option>
                    <option value="SCHEDULE">Schedule for Later</option>
                    <option value="DRAFT">Save as Draft</option>
                  </select>
                </div>
                <div className={sendMode === 'SCHEDULE' ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Delay Between Messages (Anti-Ban Randomizer)
                  </label>
                  <select
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value={180000}>
                      Ultra Safe Anti-Ban: Random 30s–3 Min Rotating (Recommended)
                    </option>
                    <option value={60000}>Smart Anti-Ban: Random 10s–60s Rotating</option>
                    <option value={30000}>Balanced Safe Random: 10s–30s Rotating</option>
                    <option value={20000}>Faster Safe Floor: Random 10s–20s</option>
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    1st message sends on queue pickup (&lt;3s); remaining gaps rotate randomly
                    {activeRecipientCount > 1
                      ? ` (${estimateBatchEta(delayMs, activeRecipientCount)} est. for ${activeRecipientCount})`
                      : '.'}
                  </p>
                </div>
                {sendMode === 'SCHEDULE' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Scheduled Date &amp; Time
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-xs sm:text-sm bg-slate-950 border border-slate-800 text-white"
                    />
                  </div>
                )}
              </div>

              {/* Recipient Picker: CRM Leads + Topic Filter, Import Excel/CSV, Paste Numbers */}
              <div className="border border-slate-800 rounded-xl p-3.5 space-y-3 bg-slate-950/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRecipientTab('LEADS')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        recipientTab === 'LEADS'
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      CRM Leads ({selectedLeadIds.size} selected)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecipientTab('EXCEL')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        recipientTab === 'EXCEL'
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                      Import Excel ({excelRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecipientTab('MANUAL')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        recipientTab === 'MANUAL'
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Paste Numbers ({parsedManualRecipients.length})
                    </button>
                  </div>

                  {recipientTab === 'LEADS' && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={selectFilteredLeads}
                        className="text-xs font-semibold text-emerald-400 hover:underline cursor-pointer"
                      >
                        Select Filtered ({filteredLeads.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedLeadIds(new Set())}
                        className="text-xs text-slate-400 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {recipientTab === 'LEADS' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={leadQuery}
                        onChange={(e) => setLeadQuery(e.target.value)}
                        placeholder="Search enquiries by name, phone, or topic..."
                        className="w-full px-3 py-2 rounded-lg text-xs bg-slate-900 border border-slate-800 text-white"
                      />
                      <select
                        value={leadTopicFilter}
                        onChange={(e) => setLeadTopicFilter(e.target.value)}
                        aria-label="Filter CRM leads by course or topic"
                        className="w-full px-3 py-2 rounded-lg text-xs bg-slate-900 border border-slate-800 text-white"
                      >
                        <option value="ALL">All Lead Types / Topics ({leads.length})</option>
                        {leadTopics.map(([topicName, count]) => (
                          <option key={topicName} value={topicName}>
                            {topicName} ({count})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/60 pr-1">
                      {filteredLeads.length === 0 ? (
                        <p className="py-8 text-center text-xs text-slate-400">
                          No leads match your current filter.
                        </p>
                      ) : (
                        filteredLeads.map((lead) => (
                          <label
                            key={lead.id}
                            className="flex items-center justify-between gap-2 py-2 px-1.5 text-xs cursor-pointer hover:bg-slate-900/60 rounded"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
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
                            <span className="text-[11px] font-medium text-slate-300 shrink-0">
                              {lead.topic || lead.serviceType}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  </>
                ) : recipientTab === 'EXCEL' ? (
                  <div className="space-y-3">
                    <input
                      ref={excelInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleExcelUpload}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-dashed border-slate-700 bg-slate-900/40">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-white">
                          {excelFileName
                            ? `Loaded ${excelRows.length} contacts from "${excelFileName}"`
                            : 'Upload Excel (.xlsx / .xls) or CSV with Name and Mobile Number columns'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Supports columns like Name / Participant and Mobile / Phone / WhatsApp.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prefixIndia91}
                            onChange={(e) => {
                              const nextVal = e.target.checked;
                              setPrefixIndia91(nextVal);
                              setExcelRows((prev) =>
                                prev.map((r) => ({
                                  ...r,
                                  phone: formatExcelPhone(r.rawDigits, nextVal),
                                })),
                              );
                            }}
                            className="rounded border-slate-700"
                          />
                          Prefix +91 on 10-digit numbers
                        </label>
                        {excelRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setExcelRows([]);
                              setExcelFileName('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 cursor-pointer"
                          >
                            Clear Sheet
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => excelInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {excelRows.length > 0 ? 'Replace Excel / CSV' : 'Upload Excel / CSV'}
                        </button>
                      </div>
                    </div>

                    {excelRows.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                          <span>Showing all {excelRows.length} imported contacts</span>
                          <span>Ready to broadcast</span>
                        </div>
                        <div className="max-h-72 overflow-y-auto overflow-x-auto border border-slate-800 rounded-lg">
                          <table className="w-full min-w-[420px] text-left text-xs">
                            <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                              <tr>
                                <th className="py-2 px-3 w-10">#</th>
                                <th className="py-2 px-3">Name</th>
                                <th className="py-2 px-3">Mobile Number</th>
                                <th className="py-2 px-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {excelRows.map((row, idx) => (
                                <tr key={row.rawDigits + '-' + idx} className="hover:bg-slate-900/50">
                                  <td className="py-1.5 px-3 text-slate-500">{idx + 1}</td>
                                  <td className="py-1.5 px-3 font-semibold text-white">{row.name}</td>
                                  <td className="py-1.5 px-3 text-slate-300 font-mono">
                                    +{formatExcelPhone(row.rawDigits, prefixIndia91)}
                                  </td>
                                  <td className="py-1.5 px-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExcelRows((prev) =>
                                          prev.filter((_, rIdx) => rIdx !== idx),
                                        )
                                      }
                                      className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <textarea
                    rows={6}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder={`Name, Phone (one per line):\nArul, 919876543210\nPriya, 919812345678`}
                    className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-900 border border-slate-800 text-white"
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || activeRecipientCount === 0}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Saving...'
                    : `Create Broadcast (${activeRecipientCount} recipients)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
