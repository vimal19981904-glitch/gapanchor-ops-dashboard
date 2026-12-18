'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  EyeOff,
  FileEdit,
  FolderOpen,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Mail,
  MailCheck,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import TaskTimelineModal from './TaskTimelineModal';

export type EmailAgentSection =
  | 'overview'
  | 'emails'
  | 'tasks'
  | 'overdue'
  | 'disappeared'
  | 'insights'
  | 'drafts'
  | 'activity'
  | 'config';

const ALL_SECTIONS: Array<{
  id: EmailAgentSection;
  label: string;
  adminOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'emails', label: 'Email Intelligence', adminOnly: true, icon: Inbox },
  { id: 'tasks', label: 'Task Tracker', icon: ListChecks },
  { id: 'overdue', label: 'Overdue Tasks', icon: Clock },
  { id: 'disappeared', label: 'Disappeared Tasks', icon: EyeOff },
  { id: 'insights', label: 'Employee Insights', icon: Users },
  { id: 'drafts', label: 'AI Email Drafts', adminOnly: true, icon: FileEdit },
  { id: 'activity', label: 'Activity History', icon: History },
  { id: 'config', label: 'Configuration', adminOnly: true, icon: Settings },
];

const CHAT_PRESETS = [
  'Show me tasks pending for more than three days',
  'Which tasks disappeared from the latest PROD report?',
  'What tasks were allocated but never reported as completed?',
  'Which tasks were carried forward more than twice?',
  'Which employee has the highest number of pending tasks?',
  'Prepare an email for all overdue tasks',
];

function fmtDateTime(iso?: string | null): string {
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

function fmtDateOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function daysBetween(fromIso: string, toMs = Date.now()): number {
  const ms = new Date(fromIso).getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.floor((toMs - ms) / (1000 * 3600 * 24)));
}

function TaskStatusPill({ task }: { task: any }) {
  if (task.isDisappeared || task.currentStatus === 'DISAPPEARED') {
    return (
      <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-orange-50 text-[#C2410C] border-0 sm:border sm:border-orange-200">
        Disappeared
      </span>
    );
  }
  if (task.currentStatus === 'COMPLETED') {
    return (
      <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-emerald-50 text-[#15803D] border-0 sm:border sm:border-emerald-200">
        Completed
      </span>
    );
  }
  if (task.isOverdue) {
    return (
      <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-rose-50 text-[#DC2626] border-0 sm:border sm:border-rose-200">
        Overdue
      </span>
    );
  }
  if (task.currentStatus === 'IN_PROGRESS') {
    return (
      <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-blue-50 text-[#1D4ED8] border-0 sm:border sm:border-blue-200">
        In Progress
      </span>
    );
  }
  if (task.currentStatus === 'PENDING') {
    return (
      <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-amber-50 text-[#B45309] border-0 sm:border sm:border-amber-200">
        Pending
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-0 py-0 sm:px-2 sm:py-0.5 sm:rounded-full text-[11px] sm:text-[10.5px] font-semibold bg-transparent sm:bg-slate-100 text-slate-600 border-0 sm:border sm:border-slate-300">
      {task.currentStatus || 'Unknown'}
    </span>
  );
}

export default function EmailIntelligenceHub() {
  const [section, setSection] = useState<EmailAgentSection>('overview');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [data, setData] = useState<any>(null);

  // Filters
  const [insightsRange, setInsightsRange] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [taskSearch, setTaskSearch] = useState('');
  const [taskEmpFilter, setTaskEmpFilter] = useState('ALL');
  const [taskStatusFilter, setTaskStatusFilter] = useState('ALL');
  const [taskCategoryFilter, setTaskCategoryFilter] = useState('ALL');
  const [taskSourceEmailFilter, setTaskSourceEmailFilter] = useState('ALL');
  const [taskOverdueOnly, setTaskOverdueOnly] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [timelineTaskId, setTimelineTaskId] = useState<string | null>(null);

  // Chat state
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatHistory, setChatHistory] = useState<Array<{ q: string; res: any }>>([]);

  // Draft editing state
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftForm, setDraftForm] = useState({
    recipientEmail: '',
    recipientName: '',
    ccEmails: '',
    subject: '',
    body: '',
  });
  const [savingDraft, setSavingDraft] = useState(false);

  // Config & Folder state
  const [foldersList, setFoldersList] = useState<any[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [foldersError, setFoldersError] = useState<string | null>(null);
  const [folderSearch, setFolderSearch] = useState('');
  const [configDraft, setConfigDraft] = useState<any>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Expanded Email detail
  const [expandedEmailId, setExpandedEmailId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ range: insightsRange });
      if (insightsRange === 'custom') {
        if (customFrom) qs.set('dateFrom', customFrom);
        if (customTo) qs.set('dateTo', customTo);
      }
      const res = await fetch(`/api/email-agent/overview?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to load Email Intelligence');
      } else {
        setData(json);
        if (json.config) {
          setConfigDraft(json.config);
        }
      }
    } catch {
      toast.error('Failed to connect to Email Intelligence API');
    } finally {
      setLoading(false);
    }
  }, [insightsRange, customFrom, customTo]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const isAdmin = Boolean(data?.isAdmin);
  const visibleSections = useMemo(
    () => ALL_SECTIONS.filter((s) => isAdmin || !s.adminOnly),
    [isAdmin],
  );

  const handleScanEmails = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const res = await fetch('/api/email-agent/scan', { method: 'POST' });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Email scan could not complete');
      } else {
        toast.success(
          `Scanned ${json.emailsFetched} email(s): ${json.emailsProcessed} processed, ${json.tasksCreated} new, ${json.tasksUpdated} updated, ${json.tasksCompleted} completed.`,
        );
      }
      await loadOverview();
    } catch {
      toast.error('Scan failed due to network error');
    } finally {
      setScanning(false);
    }
  };

  const handleLoadFolders = async () => {
    setLoadingFolders(true);
    setFoldersError(null);
    try {
      const res = await fetch('/api/email-agent/config?folders=1', { cache: 'no-store' });
      const json = await res.json();
      if (!json.success) {
        setFoldersError(json.error || 'Failed to load folders');
      } else {
        setFoldersList(json.folders || []);
        if (json.foldersError) setFoldersError(json.foldersError);
        if (json.config) setConfigDraft(json.config);
      }
    } catch {
      setFoldersError('Network error while listing Outlook folders');
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!configDraft || savingConfig) return;
    setSavingConfig(true);
    try {
      const res = await fetch('/api/email-agent/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(configDraft),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed saving configuration');
      } else {
        toast.success('Email Intelligence configuration saved');
        await loadOverview();
      }
    } catch {
      toast.error('Failed saving configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleGenerateDraft = async (
    taskIds: string[],
    draftType: 'INDIVIDUAL' | 'CONSOLIDATED' = taskIds.length > 1 ? 'CONSOLIDATED' : 'INDIVIDUAL',
    recipientEmail?: string,
    recipientName?: string,
  ) => {
    if (taskIds.length === 0 || generatingDraft) return;
    setGeneratingDraft(true);
    try {
      const res = await fetch('/api/email-agent/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskIds,
          draftType,
          ...(recipientEmail ? { recipientEmail } : {}),
          ...(recipientName ? { recipientName } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed generating draft');
        return;
      }
      toast.success('Follow-up draft ready for your review (not sent automatically).');
      await loadOverview();
      const d = json.draft;
      let cc = '';
      try {
        const arr = JSON.parse(d.ccEmailsJson || '[]');
        cc = Array.isArray(arr) ? arr.join(', ') : '';
      } catch {}
      setEditingDraftId(d.id);
      setDraftForm({
        recipientEmail: d.recipientEmail || '',
        recipientName: d.recipientName || '',
        ccEmails: cc,
        subject: d.subject || '',
        body: d.body || '',
      });
      setSection('drafts');
    } catch {
      toast.error('Network error generating draft');
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleSaveOrSubmitDraft = async (action: 'save' | 'submit_for_approval') => {
    if (!editingDraftId || savingDraft) return;
    setSavingDraft(true);
    try {
      const ccArr = draftForm.ccEmails
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter((x) => x.includes('@'));
      const res = await fetch('/api/email-agent/drafts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingDraftId,
          recipientEmail: draftForm.recipientEmail,
          recipientName: draftForm.recipientName,
          ccEmails: ccArr,
          subject: draftForm.subject,
          body: draftForm.body,
          action,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed updating draft');
      } else if (action === 'submit_for_approval') {
        toast.success('Submitted to CRM Approvals Page! Approve it there to send via Outlook.');
        setEditingDraftId(null);
      } else {
        toast.success('Draft changes saved');
      }
      await loadOverview();
    } catch {
      toast.error('Network error saving draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    try {
      const res = await fetch(`/api/email-agent/drafts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Could not delete draft');
      } else {
        if (editingDraftId === id) setEditingDraftId(null);
        toast.success('Draft removed');
        await loadOverview();
      }
    } catch {
      toast.error('Failed to remove draft');
    }
  };

  const handleAskChat = async (questionText?: string) => {
    const q = (questionText ?? chatQuestion).trim();
    if (!q || chatBusy) return;
    setChatBusy(true);
    try {
      const res = await fetch('/api/email-agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Chat query failed');
      } else {
        setChatHistory((prev) => [{ q, res: json }, ...prev]);
        if (!questionText) setChatQuestion('');
        if (json.generatedDraft) {
          toast.success('AI prepared a draft under AI Email Drafts (requires Approval before sending).');
          await loadOverview();
        }
      }
    } catch {
      toast.error('Failed querying Email Intelligence');
    } finally {
      setChatBusy(false);
    }
  };

  const tasks = data?.tasks || [];
  const emails = data?.emails || [];
  const drafts = data?.drafts || [];
  const activities = data?.activities || [];
  const syncHistory = data?.syncHistory || [];
  const employeeInsights = data?.employeeInsights || [];
  const stats = data?.dailyIntelligence || {};
  const connection = data?.connection;

  const employeeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) if (t.assignedToName) set.add(t.assignedToName);
    return Array.from(set).sort();
  }, [tasks]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) if (t.category) set.add(t.category);
    return Array.from(set).sort();
  }, [tasks]);

  const sourceEmailOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tasks) {
      for (const r of t.emailRefs || []) {
        if (r.processedEmail?.id) map.set(r.processedEmail.id, r.processedEmail.subject);
      }
    }
    return Array.from(map.entries());
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return tasks.filter((t: any) => {
      if (taskEmpFilter !== 'ALL' && t.assignedToName !== taskEmpFilter) return false;
      if (taskCategoryFilter !== 'ALL' && t.category !== taskCategoryFilter) return false;
      if (taskOverdueOnly && !t.isOverdue) return false;
      if (taskStatusFilter !== 'ALL') {
        if (taskStatusFilter === 'OVERDUE' && !t.isOverdue) return false;
        else if (taskStatusFilter === 'DISAPPEARED' && !t.isDisappeared && t.currentStatus !== 'DISAPPEARED')
          return false;
        else if (taskStatusFilter === 'STAGNANT' && !t.isStagnant) return false;
        else if (
          !['OVERDUE', 'DISAPPEARED', 'STAGNANT'].includes(taskStatusFilter) &&
          t.currentStatus !== taskStatusFilter
        )
          return false;
      }
      if (taskSourceEmailFilter !== 'ALL') {
        const hasRef = (t.emailRefs || []).some(
          (r: any) => r.processedEmail?.id === taskSourceEmailFilter,
        );
        if (!hasRef) return false;
      }
      if (q) {
        const hay = `${t.taskCode} ${t.title} ${t.description || ''} ${t.assignedToName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    tasks,
    taskSearch,
    taskEmpFilter,
    taskCategoryFilter,
    taskStatusFilter,
    taskOverdueOnly,
    taskSourceEmailFilter,
  ]);

  const overdueList = useMemo(
    () => tasks.filter((t: any) => t.isOverdue && t.currentStatus !== 'COMPLETED'),
    [tasks],
  );
  const disappearedList = useMemo(
    () => tasks.filter((t: any) => t.isDisappeared || t.currentStatus === 'DISAPPEARED'),
    [tasks],
  );
  const stagnantList = useMemo(
    () => tasks.filter((t: any) => t.isStagnant && t.currentStatus !== 'COMPLETED'),
    [tasks],
  );

  const toggleSelectTask = (id: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  if (loading && !data) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-16 gap-3 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
        <p className="text-xs font-medium">Loading Email Intelligence Agent...</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-x-hidden">
      {/* Compact Header Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900/75 border crisp-card-border rounded-xl px-2.5 py-2 sm:px-3.5 sm:py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <MailCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-[#171717] dark:text-white">
                Email Intelligence Agent
              </span>
              {isAdmin && (
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                    connection?.connected
                      ? 'text-slate-700'
                      : 'text-[#DC2626]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      connection?.connected ? 'bg-emerald-600' : 'bg-rose-600'
                    }`}
                  />
                  {connection?.connected
                    ? `Outlook: ${connection.accountEmail}`
                    : 'Outlook Disconnected'}
                </span>
              )}
            </div>
            {isAdmin && data?.config?.lastSyncedAt && (
              <p className="text-[10.5px] text-[#64748B] truncate">
                Last scan: {fmtDateTime(data.config.lastSyncedAt)}
                {!connection?.mailSendGranted && connection?.connected && (
                  <span className="text-amber-700 font-medium">
                    {' '}
                    • Read active (re-authorize Mail.Send in Configuration to send approvals)
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleScanEmails}
                disabled={scanning}
                className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100/80 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                <span>{scanning ? 'Scanning Emails…' : 'Scan Emails'}</span>
              </button>
              <Link
                href="/approvals?tab=AI_AGENT"
                className="inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 no-underline"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Approvals Queue</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </>
          )}
        </div>
      </div>

      {/* 9-Section Navigation Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {visibleSections.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          const badge =
            s.id === 'overdue' && overdueList.length > 0
              ? overdueList.length
              : s.id === 'disappeared' && disappearedList.length > 0
                ? disappearedList.length
                : s.id === 'drafts' && drafts.filter((d: any) => d.status === 'DRAFT' || d.status === 'PENDING_APPROVAL').length > 0
                  ? drafts.filter((d: any) => d.status === 'DRAFT' || d.status === 'PENDING_APPROVAL').length
                  : null;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-[11.5px] font-semibold whitespace-nowrap border transition cursor-pointer shrink-0 ${
                active
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{s.label}</span>
              {badge !== null && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    active ? 'bg-indigo-100 text-indigo-700' : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Section Content */}
      <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto">
        {/* 1. OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-2.5 sm:space-y-3">
            {/* Daily Operational Intelligence Summary Card */}
            <div className="bg-white border crisp-card-border rounded-xl p-2.5 sm:p-4 space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-600">
                    GapAnchor — Daily Operations Intelligence
                  </span>
                  <h2 className="text-sm font-bold text-[#171717]">
                    Historical Email Task Overview
                  </h2>
                </div>
                {isAdmin && stats.attentionTasks > 0 && (
                  <button
                    type="button"
                    disabled={generatingDraft}
                    onClick={() =>
                      void handleGenerateDraft(
                        (stats.requiresAttention || []).slice(0, 8).map((x: any) => x.id),
                        'CONSOLIDATED',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border crisp-border bg-white text-xs font-semibold text-[#171717] hover:bg-slate-50 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Generate Follow-Up Email ({stats.attentionTasks})</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
                {[
                  { label: 'Active Tasks', val: stats.activeTasks ?? 0, tone: 'text-[#171717]' },
                  { label: 'Completed', val: stats.completedTasks ?? 0, tone: 'text-[#15803D]' },
                  { label: 'Pending', val: stats.pendingTasks ?? 0, tone: 'text-[#B45309]' },
                  { label: 'Overdue', val: stats.overdueTasks ?? 0, tone: 'text-[#DC2626]' },
                  { label: 'Disappeared', val: stats.disappearedTasks ?? 0, tone: 'text-[#C2410C]' },
                  { label: 'Stagnant', val: stats.stagnantTasks ?? 0, tone: 'text-slate-700' },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="flex items-baseline justify-between sm:block px-2.5 py-2 sm:p-2.5 rounded-xl sm:rounded-lg border border-slate-200 bg-[#FAFAFA]"
                  >
                    <div className="text-[10.5px] font-medium text-[#64748B]">{m.label}</div>
                    <div className={`text-base sm:text-lg font-extrabold sm:mt-0.5 tabular-nums ${m.tone}`}>{m.val}</div>
                  </div>
                ))}
              </div>

              {/* Requires Attention List (Full-Width Compact Mobile Cards, Unchanged Desktop) */}
              {(stats.requiresAttention || []).length > 0 ? (
                <div className="space-y-1.5 pt-0.5 sm:pt-1">
                  <div className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-600 px-0.5 sm:px-0">
                    Requires Attention ({stats.requiresAttention.length})
                  </div>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl sm:rounded-lg overflow-hidden">
                    {stats.requiresAttention.map((t: any) => (
                      <div
                        key={t.id}
                        className="px-2.5 py-2 sm:px-3 sm:py-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 text-xs hover:bg-slate-50"
                      >
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <span className="text-[12.5px] sm:text-xs font-semibold text-[#0F172A] sm:text-[#171717] hover:underline block sm:inline leading-snug">
                            {t.title}
                          </span>
                          <span className="text-[#64748B] block sm:inline sm:ml-2 text-[11px] mt-0.5 sm:mt-0">
                            {t.assignedToName}
                            {t.isDisappeared
                              ? ` · Missing from ${t.missingReportsCount} report(s)`
                              : t.isOverdue
                                ? ` · Overdue (${t.carryForwardCount} carry-forward(s))`
                                : ' · Stagnant (no progress)'}
                          </span>
                        </button>
                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-0.5 sm:pt-0">
                          <TaskStatusPill task={t} />
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleGenerateDraft([t.id], 'INDIVIDUAL')}
                              className="h-7 sm:h-auto px-2.5 py-0.5 sm:py-1 rounded-lg sm:rounded border crisp-border bg-white text-[11px] font-semibold text-[#0F172A] sm:text-[#171717] hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              Follow Up
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-slate-200 bg-[#FAFAFA] text-xs text-[#64748B]">
                  {isAdmin && (data?.config?.selectedFolders || []).length === 0
                    ? 'No Outlook folders selected yet. Go to Configuration to select your operational task folders (e.g. PROD Support Tasks), then click Scan Emails.'
                    : 'No overdue, disappeared, or stagnant tasks flagged right now.'}
                </div>
              )}
            </div>

            {/* Natural Language Email Intelligence Chat (Compact Full-Width Mobile, Unchanged Desktop) */}
            <div className="bg-white border crisp-card-border rounded-xl p-2.5 sm:p-4 space-y-2 sm:space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#0F172A] sm:text-[#171717] truncate">
                    Ask Email Intelligence (Grounded in Real Email History)
                  </h3>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CHAT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={chatBusy}
                    onClick={() => void handleAskChat(preset)}
                    className="text-left px-2.5 py-1 rounded-lg sm:rounded-full border border-[#E2E8F0] sm:border-slate-300 bg-[#F8FAFC] sm:bg-[#FAFAFA] hover:bg-slate-100 text-[11px] font-medium text-slate-700 leading-snug cursor-pointer disabled:opacity-50"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskChat();
                }}
                className="flex items-center gap-1.5 sm:gap-2"
              >
                <input
                  type="text"
                  value={chatQuestion}
                  onChange={(e) => setChatQuestion(e.target.value)}
                  placeholder="Ask about pending, overdue, or disappeared tasks..."
                  className="compact-mobile-input crisp-border flex-1 min-w-0 h-9 px-2.5 sm:px-3 rounded-xl sm:rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] sm:bg-white text-xs text-[#0F172A] sm:text-[#171717]"
                />
                <button
                  type="submit"
                  disabled={chatBusy || !chatQuestion.trim()}
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                  className="h-9 px-3 sm:px-3.5 rounded-xl sm:rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {chatBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Ask</span>
                </button>
              </form>

              {chatHistory.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  {chatHistory.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg border border-slate-200 bg-[#FAFAFA] space-y-2 text-xs"
                    >
                      <div className="font-semibold text-[#171717]">Q: {item.q}</div>
                      <div className="whitespace-pre-wrap text-slate-800 leading-relaxed">
                        {item.res.answer}
                      </div>
                      {Array.isArray(item.res.verifiedFacts) && item.res.verifiedFacts.length > 0 && (
                        <div className="space-y-0.5">
                          <div className="text-[10.5px] font-bold uppercase text-emerald-700">
                            Verified Email Records
                          </div>
                          <ul className="list-disc pl-4 text-[11.5px] text-slate-700 space-y-0.5">
                            {item.res.verifiedFacts.map((f: string, i: number) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(item.res.recommendations) && item.res.recommendations.length > 0 && (
                        <div className="space-y-0.5">
                          <div className="text-[10.5px] font-bold uppercase text-indigo-700">
                            AI Recommendations
                          </div>
                          <ul className="list-disc pl-4 text-[11.5px] text-slate-700 space-y-0.5">
                            {item.res.recommendations.map((r: string, i: number) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(item.res.citations) && item.res.citations.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {item.res.citations.map((c: any) => (
                            <span
                              key={c.emailId}
                              className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] text-slate-600"
                            >
                              Ref: {c.subject} ({fmtDateOnly(c.receivedAt)})
                            </span>
                          ))}
                        </div>
                      )}
                      {item.res.generatedDraft && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setSection('drafts')}
                            className="px-2.5 py-1 rounded bg-[#171717] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Review & Submit Draft "{item.res.generatedDraft.subject}"
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. EMAIL INTELLIGENCE (Admin Only) */}
        {section === 'emails' && isAdmin && (
          <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#171717]">
                Scanned Outlook Emails ({emails.length})
              </h2>
              <span className="text-[11px] text-[#64748B]">
                Only selected folders + Sent Items (when enabled) are synced.
              </span>
            </div>

            {emails.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                No emails scanned yet. Select folders in Configuration and click Scan Emails.
              </p>
            ) : (
              <div className="space-y-2">
                {emails.map((em: any) => {
                  const open = expandedEmailId === em.id;
                  return (
                    <div
                      key={em.id}
                      className="rounded-lg border border-slate-200 bg-[#FAFAFA] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedEmailId(open ? null : em.id)}
                          className="font-semibold text-[#171717] hover:underline text-left cursor-pointer"
                        >
                          {em.subject}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] font-medium text-slate-700">
                            {em.folderName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                              em.parseStatus === 'PROCESSED'
                                ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-300'
                            }`}
                          >
                            {em.parseStatus} ({em.extractedTaskCount} tasks)
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        From: {em.senderName || em.senderEmail} ({em.senderEmail}) •{' '}
                        {fmtDateTime(em.receivedAt)}
                      </div>
                      {em.parseSummary && (
                        <p className="text-[11.5px] text-slate-700">{em.parseSummary}</p>
                      )}
                      {open && em.bodyPreview && (
                        <div className="p-2.5 rounded border border-slate-200 bg-white text-[11px] text-slate-700 whitespace-pre-wrap">
                          {em.bodyPreview}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. TASK TRACKER */}
        {section === 'tasks' && (
          <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#171717]">
                Historical Task Tracker ({filteredTasks.length})
              </h2>
              {isAdmin && selectedTaskIds.length > 0 && (
                <button
                  type="button"
                  disabled={generatingDraft}
                  onClick={() => void handleGenerateDraft(selectedTaskIds, 'CONSOLIDATED')}
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Draft Email for Selected ({selectedTaskIds.length})</span>
                </button>
              )}
            </div>

            {/* Filters Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Search task code, title, assignee..."
                  className="compact-mobile-input crisp-border w-full h-8 pl-8 pr-2.5 rounded-lg border bg-white text-xs text-[#171717]"
                />
              </div>
              <select
                value={taskEmpFilter}
                onChange={(e) => setTaskEmpFilter(e.target.value)}
                className="compact-mobile-input crisp-border h-8 px-2 rounded-lg border bg-white text-xs text-[#171717]"
              >
                <option value="ALL">All Employees</option>
                {employeeOptions.map((emp) => (
                  <option key={emp} value={emp}>
                    {emp}
                  </option>
                ))}
              </select>
              <select
                value={taskStatusFilter}
                onChange={(e) => setTaskStatusFilter(e.target.value)}
                className="compact-mobile-input crisp-border h-8 px-2 rounded-lg border bg-white text-xs text-[#171717]"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="COMPLETED">Completed</option>
                <option value="OVERDUE">Overdue</option>
                <option value="DISAPPEARED">Disappeared</option>
                <option value="STAGNANT">Stagnant</option>
                <option value="UNKNOWN">Unknown</option>
              </select>
              <select
                value={taskCategoryFilter}
                onChange={(e) => setTaskCategoryFilter(e.target.value)}
                className="compact-mobile-input crisp-border h-8 px-2 rounded-lg border bg-white text-xs text-[#171717]"
              >
                <option value="ALL">All Categories</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={taskSourceEmailFilter}
                onChange={(e) => setTaskSourceEmailFilter(e.target.value)}
                className="compact-mobile-input crisp-border h-8 px-2 rounded-lg border bg-white text-xs text-[#171717]"
              >
                <option value="ALL">All Source Emails</option>
                {sourceEmailOptions.map(([eid, subj]) => (
                  <option key={eid} value={eid}>
                    {subj.slice(0, 42)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={taskOverdueOnly}
                  onChange={(e) => setTaskOverdueOnly(e.target.checked)}
                />
                <span>Overdue Duration Only</span>
              </label>
            </div>

            {filteredTasks.length === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">
                No tasks match your current filters.
              </p>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAFAFA] border-b border-slate-200 text-[11px] text-[#64748B] uppercase">
                      <tr>
                        {isAdmin && <th className="p-2.5 w-8"></th>}
                        <th className="p-2.5">Task</th>
                        <th className="p-2.5">Employee</th>
                        <th className="p-2.5">Allocated</th>
                        <th className="p-2.5">Deadline</th>
                        <th className="p-2.5">Last Report</th>
                        <th className="p-2.5">Carry Fwd</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredTasks.map((t: any) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          {isAdmin && (
                            <td className="p-2.5">
                              <input
                                type="checkbox"
                                checked={selectedTaskIds.includes(t.id)}
                                onChange={() => toggleSelectTask(t.id)}
                              />
                            </td>
                          )}
                          <td className="p-2.5 max-w-xs">
                            <button
                              type="button"
                              onClick={() => setTimelineTaskId(t.id)}
                              className="text-left font-semibold text-[#171717] hover:underline cursor-pointer"
                            >
                              <span className="text-indigo-700 mr-1">{t.taskCode}</span>
                              {t.title}
                            </button>
                            <div className="text-[10.5px] text-[#64748B] mt-0.5">
                              {t.category} • {t._count?.history || 1} event(s)
                            </div>
                          </td>
                          <td className="p-2.5 text-slate-700">{t.assignedToName}</td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">
                            {fmtDateOnly(t.allocationDate)}
                          </td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">
                            {fmtDateOnly(t.expectedDeadline)}
                          </td>
                          <td className="p-2.5 text-slate-600 whitespace-nowrap">
                            {fmtDateOnly(t.lastReportedDate)}
                          </td>
                          <td className="p-2.5 text-slate-700">{t.carryForwardCount}x</td>
                          <td className="p-2.5">
                            <TaskStatusPill task={t} />
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setTimelineTaskId(t.id)}
                              className="px-2 py-1 rounded border crisp-border bg-white text-[11px] font-medium text-[#171717] hover:bg-slate-100 cursor-pointer"
                            >
                              Timeline
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="block md:hidden space-y-2">
                  {filteredTasks.map((t: any) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-lg border border-slate-200 bg-[#FAFAFA] space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="font-semibold text-[#171717] text-left cursor-pointer"
                        >
                          <span className="text-indigo-700 mr-1">{t.taskCode}</span>
                          {t.title}
                        </button>
                        <TaskStatusPill task={t} />
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {t.assignedToName} • Allocated {fmtDateOnly(t.allocationDate)} • Carry Fwd:{' '}
                        {t.carryForwardCount}x
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="px-2.5 py-1 rounded border crisp-border bg-white text-[11px] font-semibold text-[#171717] cursor-pointer"
                        >
                          View Timeline
                        </button>
                        {isAdmin && t.currentStatus !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => void handleGenerateDraft([t.id], 'INDIVIDUAL')}
                            className="px-2.5 py-1 rounded bg-[#171717] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Draft Follow-Up
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* 4. OVERDUE TASKS */}
        {section === 'overdue' && (
          <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#171717]">
                  Overdue Tasks ({overdueList.length})
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  Tasks that exceeded explicit deadlines or configured carry-forward aging thresholds.
                </p>
              </div>
              {isAdmin && overdueList.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void handleGenerateDraft(
                      overdueList.map((t: any) => t.id),
                      'CONSOLIDATED',
                    )
                  }
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Draft Follow-Up for All Overdue
                </button>
              )}
            </div>

            {overdueList.length === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">No overdue tasks.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {overdueList.map((t: any) => {
                  const pendingDays = daysBetween(t.allocationDate);
                  return (
                    <div
                      key={t.id}
                      className="p-3.5 rounded-lg border border-rose-200 bg-rose-50/30 space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="font-bold text-[#171717] hover:underline text-left cursor-pointer"
                        >
                          [{t.taskCode}] {t.title}
                        </button>
                        <span className="text-[10.5px] font-bold text-[#DC2626] shrink-0">
                          OVERDUE • {pendingDays}d
                        </span>
                      </div>
                      <div className="text-[11.5px] text-slate-700 space-y-0.5">
                        <div>
                          Employee: <strong>{t.assignedToName}</strong>
                        </div>
                        <div>
                          Allocated: {fmtDateOnly(t.allocationDate)} • Expected:{' '}
                          {t.expectedDeadline
                            ? fmtDateOnly(t.expectedDeadline)
                            : 'Aging threshold exceeded'}
                        </div>
                        <div>
                          Last Status: {t.currentStatus} • Carry Forwards: {t.carryForwardCount}
                        </div>
                      </div>
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#DC2626]">
                          Recommendation: Request updated ETA
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTimelineTaskId(t.id)}
                            className="px-2 py-1 rounded border crisp-border bg-white text-[11px] font-medium text-[#171717] cursor-pointer"
                          >
                            History
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleGenerateDraft([t.id], 'INDIVIDUAL')}
                              className="px-2.5 py-1 rounded bg-[#171717] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Follow Up
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 5. DISAPPEARED & STAGNANT TASKS */}
        {section === 'disappeared' && (
          <div className="space-y-2.5 sm:space-y-3">
            <div className="bg-white border crisp-card-border rounded-xl p-2.5 sm:p-4 space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs sm:text-sm font-bold text-[#0F172A] sm:text-[#171717]">
                    Disappeared Tasks — Requires Attention ({disappearedList.length})
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Allocated tasks absent from subsequent report emails without explicit completion or cancellation.
                  </p>
                </div>
                {isAdmin && disappearedList.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleGenerateDraft(
                        disappearedList.map((t: any) => t.id),
                        'CONSOLIDATED',
                      )
                    }
                    style={{ backgroundColor: '#171717', color: '#ffffff' }}
                    className="h-7 sm:h-auto px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold cursor-pointer"
                  >
                    Draft Update Request
                  </button>
                )}
              </div>

              {disappearedList.length === 0 ? (
                <p className="text-xs text-[#64748B] py-6 text-center">
                  No disappeared tasks detected.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden md:border-0 md:divide-y-0 md:grid md:grid-cols-2 md:gap-3">
                  {disappearedList.map((t: any) => (
                    <div
                      key={t.id}
                      className="p-2.5 md:p-3.5 md:rounded-lg md:border md:border-orange-200 bg-white md:bg-orange-50/40 space-y-1 sm:space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="text-[12.5px] sm:text-xs font-semibold sm:font-bold text-[#0F172A] sm:text-[#171717] hover:underline text-left cursor-pointer leading-snug"
                        >
                          [{t.taskCode}] {t.title}
                        </button>
                      </div>
                      <div className="text-[11px] sm:text-[11.5px] text-[#64748B] sm:text-slate-700 space-y-0.5">
                        <div>
                          Assigned To: <strong className="text-[#334155] sm:text-[#171717]">{t.assignedToName}</strong> · Missing from {t.missingReportsCount} report(s)
                        </div>
                        <div className="truncate">
                          Allocated: {fmtDateOnly(t.allocationDate)} · Last: {fmtDateOnly(t.lastReportedDate)} · Prev: {t.previousStatus || 'PENDING'}
                        </div>
                      </div>
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#C2410C]">
                          Disappeared
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTimelineTaskId(t.id)}
                            className="h-7 px-2.5 rounded-lg sm:rounded border crisp-border bg-white text-[11px] font-medium text-[#171717] cursor-pointer"
                          >
                            History
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleGenerateDraft([t.id], 'INDIVIDUAL')}
                              className="h-7 px-2.5 rounded-lg sm:rounded bg-[#171717] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Follow Up
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stagnant Tasks */}
            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#171717]">
                Stagnant Tasks — No Reported Progress ({stagnantList.length})
              </h3>
              {stagnantList.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4 text-center">
                  No stagnant tasks flagged.
                </p>
              ) : (
                <div className="space-y-2">
                  {stagnantList.map((t: any) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-lg border border-amber-200 bg-amber-50/30 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => setTimelineTaskId(t.id)}
                          className="font-semibold text-[#171717] hover:underline cursor-pointer"
                        >
                          [{t.taskCode}] {t.title}
                        </button>
                        <p className="text-[11px] text-[#64748B]">
                          {t.assignedToName} • Same status ({t.currentStatus}) across{' '}
                          {t.consecutiveSameStatusCount} consecutive reports • Carry forwards:{' '}
                          {t.carryForwardCount}
                        </p>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleGenerateDraft([t.id], 'INDIVIDUAL')}
                          className="px-2.5 py-1 rounded bg-[#171717] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Draft Follow-Up
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. EMPLOYEE INSIGHTS */}
        {section === 'insights' && (
          <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#171717]">
                  Employee Productivity Intelligence
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  Calculated strictly from processed emails and historical task records (zero fabricated stats).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'today', '7d', '30d', 'custom'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setInsightsRange(r)}
                    style={
                      insightsRange === r
                        ? { backgroundColor: '#171717', color: '#ffffff' }
                        : undefined
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      insightsRange === r
                        ? 'border-[#171717]'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {r === 'all'
                      ? 'All Time'
                      : r === 'today'
                        ? 'Today'
                        : r === '7d'
                          ? 'Last 7 Days'
                          : r === '30d'
                            ? 'Last 30 Days'
                            : 'Custom'}
                  </button>
                ))}
              </div>
            </div>

            {insightsRange === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="compact-mobile-input h-8 px-2 rounded border crisp-border"
                />
                <span>to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="compact-mobile-input h-8 px-2 rounded border crisp-border"
                />
              </div>
            )}

            {employeeInsights.length === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">
                No employee task records found for this range.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] border-b border-slate-200 text-[11px] text-[#64748B] uppercase">
                    <tr>
                      <th className="p-2.5">Employee</th>
                      <th className="p-2.5">Allocated</th>
                      <th className="p-2.5">Completed</th>
                      <th className="p-2.5">Pending / WIP</th>
                      <th className="p-2.5">Overdue</th>
                      <th className="p-2.5">Disappeared</th>
                      <th className="p-2.5">Repeated CF (&ge;2)</th>
                      <th className="p-2.5">Avg Complete</th>
                      <th className="p-2.5">Latest Activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {employeeInsights.map((emp: any) => (
                      <tr key={emp.employeeName} className="hover:bg-slate-50">
                        <td className="p-2.5 font-semibold text-[#171717]">
                          <div>{emp.employeeName}</div>
                          {emp.employeeEmail && (
                            <div className="text-[10.5px] font-normal text-[#64748B]">
                              {emp.employeeEmail}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 font-bold">{emp.totalAllocated}</td>
                        <td className="p-2.5 text-[#15803D] font-semibold">
                          {emp.completedCount}
                        </td>
                        <td className="p-2.5">
                          {emp.pendingCount + emp.inProgressCount}
                        </td>
                        <td className="p-2.5 text-[#DC2626] font-semibold">
                          {emp.overdueCount}
                        </td>
                        <td className="p-2.5 text-[#C2410C] font-semibold">
                          {emp.disappearedCount}
                        </td>
                        <td className="p-2.5">{emp.repeatedCarryForwardCount}</td>
                        <td className="p-2.5">
                          {emp.avgCompletionHours !== null ? `${emp.avgCompletionHours}h` : '—'}
                        </td>
                        <td className="p-2.5 text-[#64748B]">
                          {fmtDateTime(emp.latestActivityAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 7. AI EMAIL DRAFTS (Admin Only) */}
        {section === 'drafts' && isAdmin && (
          <div className="space-y-3">
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-900">
              <ShieldCheck className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                <strong>Approval Gate Active:</strong> AI drafts are never sent directly. Every draft must be submitted to the existing{' '}
                <Link href="/approvals" className="underline font-semibold">
                  CRM Approvals Page
                </Link>{' '}
                and explicitly approved by an administrator before Microsoft 365 Outlook dispatches it.
              </span>
            </div>

            {editingDraftId && (
              <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#171717]">Edit Follow-Up Email Draft</h3>
                  <button
                    type="button"
                    onClick={() => setEditingDraftId(null)}
                    className="text-xs text-[#64748B] hover:text-[#171717] cursor-pointer"
                  >
                    Close Editor
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[#64748B]">Recipient Email</label>
                    <input
                      type="email"
                      value={draftForm.recipientEmail}
                      onChange={(e) =>
                        setDraftForm((f) => ({ ...f, recipientEmail: e.target.value }))
                      }
                      className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#64748B]">Recipient Name</label>
                    <input
                      type="text"
                      value={draftForm.recipientName}
                      onChange={(e) =>
                        setDraftForm((f) => ({ ...f, recipientName: e.target.value }))
                      }
                      className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[#64748B]">
                      CC Emails (comma separated)
                    </label>
                    <input
                      type="text"
                      value={draftForm.ccEmails}
                      onChange={(e) => setDraftForm((f) => ({ ...f, ccEmails: e.target.value }))}
                      placeholder="optional@gapanchor.com"
                      className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#64748B]">Subject</label>
                    <input
                      type="text"
                      value={draftForm.subject}
                      onChange={(e) => setDraftForm((f) => ({ ...f, subject: e.target.value }))}
                      className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">Email Body</label>
                  <textarea
                    rows={8}
                    value={draftForm.body}
                    onChange={(e) => setDraftForm((f) => ({ ...f, body: e.target.value }))}
                    className="compact-mobile-input crisp-border w-full p-2.5 rounded border mt-0.5 font-sans text-xs leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={() => void handleSaveOrSubmitDraft('save')}
                    className="h-8 px-3 rounded-lg border crisp-border bg-white text-xs font-semibold text-[#171717] cursor-pointer"
                  >
                    Save Edits
                  </button>
                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={() => void handleSaveOrSubmitDraft('submit_for_approval')}
                    style={{ backgroundColor: '#171717', color: '#ffffff' }}
                    className="h-8 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{savingDraft ? 'Submitting…' : 'Submit to Approvals Page'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#171717]">
                  AI Follow-Up Email Drafts ({drafts.length})
                </h2>
                {(overdueList.length > 0 || disappearedList.length > 0) && (
                  <button
                    type="button"
                    disabled={generatingDraft}
                    onClick={() =>
                      void handleGenerateDraft(
                        [...overdueList, ...disappearedList].slice(0, 8).map((x: any) => x.id),
                        'CONSOLIDATED',
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border crisp-border bg-white text-xs font-semibold text-[#171717] hover:bg-slate-50 cursor-pointer"
                  >
                    + New Consolidated Follow-Up
                  </button>
                )}
              </div>

              {drafts.length === 0 ? (
                <p className="text-xs text-[#64748B] py-8 text-center">
                  No drafts yet. Click "Follow Up" on any Overdue or Disappeared task to generate one.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {drafts.map((d: any) => (
                    <div
                      key={d.id}
                      className="p-3 rounded-lg border border-slate-200 bg-[#FAFAFA] space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#171717]">{d.subject}</div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                            d.status === 'SENT'
                              ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                              : d.status === 'SEND_FAILED' || d.status === 'REJECTED'
                                ? 'bg-rose-50 text-[#DC2626] border-rose-200'
                                : d.status === 'PENDING_APPROVAL'
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          {d.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        To: {d.recipientName} &lt;{d.recipientEmail}&gt; • {d.draftType}
                        {d.sentAt && ` • Sent ${fmtDateTime(d.sentAt)}`}
                        {d.approvedByName && ` • Reviewed by ${d.approvedByName}`}
                      </div>
                      {d.lastError && (
                        <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
                          Send Error: {d.lastError}
                        </div>
                      )}
                      <pre className="whitespace-pre-wrap font-sans text-[11px] bg-white p-2 rounded border border-slate-200 max-h-28 overflow-y-auto text-slate-700">
                        {d.body}
                      </pre>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        {d.status !== 'SENT' && d.status !== 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                let cc = '';
                                try {
                                  cc = (JSON.parse(d.ccEmailsJson || '[]') || []).join(', ');
                                } catch {}
                                setEditingDraftId(d.id);
                                setDraftForm({
                                  recipientEmail: d.recipientEmail,
                                  recipientName: d.recipientName || '',
                                  ccEmails: cc,
                                  subject: d.subject,
                                  body: d.body,
                                });
                              }}
                              className="px-2.5 py-1 rounded border crisp-border bg-white text-[11px] font-semibold text-[#171717] cursor-pointer"
                            >
                              Edit & Submit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDraft(d.id)}
                              className="px-2 py-1 rounded border border-rose-200 bg-white text-rose-600 text-[11px] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {(d.status === 'PENDING_APPROVAL' || d.status === 'SEND_FAILED') && (
                          <Link
                            href="/approvals"
                            className="px-2.5 py-1 rounded bg-[#171717] text-white text-[11px] font-semibold no-underline"
                          >
                            {d.status === 'SEND_FAILED' ? 'Retry on Approvals Page' : 'Open on Approvals Page'}
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 8. ACTIVITY HISTORY */}
        {section === 'activity' && (
          <div className="space-y-3">
            {isAdmin && syncHistory.length > 0 && (
              <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#171717]">
                  Synchronization Runs ({syncHistory.length})
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAFAFA] border-b border-slate-200 text-[10.5px] text-[#64748B] uppercase">
                      <tr>
                        <th className="p-2">Started</th>
                        <th className="p-2">Trigger</th>
                        <th className="p-2">Status</th>
                        <th className="p-2">Emails</th>
                        <th className="p-2">Tasks (+ / Upd / Done)</th>
                        <th className="p-2">Alerts</th>
                        <th className="p-2">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {syncHistory.map((r: any) => (
                        <tr key={r.id}>
                          <td className="p-2 whitespace-nowrap">{fmtDateTime(r.startedAt)}</td>
                          <td className="p-2">{r.trigger} ({r.triggeredBy})</td>
                          <td className="p-2 font-semibold">{r.status}</td>
                          <td className="p-2">
                            {r.emailsFetched} fetched / {r.emailsProcessed} proc / {r.emailsSkipped} skip
                          </td>
                          <td className="p-2">
                            +{r.tasksCreated} / {r.tasksUpdated} / {r.tasksCompleted}
                          </td>
                          <td className="p-2">
                            {r.disappearedDetected} disp, {r.overdueDetected} over, {r.stagnantDetected} stag
                          </td>
                          <td className="p-2">{r.durationMs}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-2.5">
              <h2 className="text-sm font-bold text-[#171717]">
                Audit Activity Trail ({activities.length})
              </h2>
              {activities.length === 0 ? (
                <p className="text-xs text-[#64748B] py-8 text-center">No activity logged yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {activities.map((a: any) => (
                    <div
                      key={a.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 mr-2">
                          {a.eventType}
                        </span>
                        <span className="text-[#171717]">{a.summary}</span>
                      </div>
                      <span className="text-[10.5px] text-[#64748B] shrink-0">
                        {fmtDateTime(a.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 9. CONFIGURATION (Admin Only) */}
        {section === 'config' && isAdmin && configDraft && (
          <div className="space-y-3">
            {/* Outlook Connection Status & Permission Card */}
            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#171717]">
                    Microsoft 365 Outlook Connection
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Account: <strong>{connection?.accountEmail || configDraft.accountEmail}</strong> •{' '}
                    Mail.Read: {connection?.mailReadGranted ? 'Granted' : 'Missing'} • Mail.Send:{' '}
                    {connection?.mailSendGranted ? 'Granted' : 'Needs Consent'}
                  </p>
                </div>
                <a
                  href={`/api/auth/microsoft/connect?email=${encodeURIComponent(
                    connection?.accountEmail || configDraft.accountEmail || 'contact@gapanchor.com',
                  )}&redirectTo=${encodeURIComponent('/ai-agent?agent=email')}`}
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold no-underline inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {connection?.mailSendGranted
                      ? 'Reconnect Outlook'
                      : 'Authorize Outlook (with Mail.Send)'}
                  </span>
                </a>
              </div>
              {connection?.error && (
                <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-[11px]">
                  {connection.error}
                </div>
              )}
            </div>

            {/* Dynamic Outlook Folder Selector */}
            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#171717]">
                    Monitored Outlook Folders ({(configDraft.selectedFolders || []).length} selected)
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Only explicitly checked folders are scanned. Never scans unrelated mailbox folders.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingFolders}
                  onClick={() => void handleLoadFolders()}
                  className="px-3 py-1.5 rounded-lg border crisp-border bg-white text-xs font-semibold text-[#171717] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{loadingFolders ? 'Loading Outlook Folders…' : 'Load Outlook Folders'}</span>
                </button>
              </div>

              {foldersError && (
                <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px]">
                  {foldersError}
                </div>
              )}

              {foldersList.length > 0 && (
                <>
                  <input
                    type="text"
                    value={folderSearch}
                    onChange={(e) => setFolderSearch(e.target.value)}
                    placeholder="Search loaded Outlook folders..."
                    className="compact-mobile-input crisp-border w-full sm:w-72 h-8 px-2.5 rounded border"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto p-1">
                    {foldersList
                      .filter(
                        (f) =>
                          f.wellKnownName !== 'sentitems' &&
                          (!folderSearch.trim() ||
                            f.path.toLowerCase().includes(folderSearch.toLowerCase())),
                      )
                      .map((f) => {
                        const checked = (configDraft.selectedFolders || []).some(
                          (sf: any) => sf.id === f.id,
                        );
                        return (
                          <label
                            key={f.id}
                            className={`flex items-center justify-between gap-2 p-2 rounded-lg border cursor-pointer ${
                              checked
                                ? 'bg-indigo-50/70 border-indigo-400'
                                : 'bg-[#FAFAFA] border-slate-200'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const curr = configDraft.selectedFolders || [];
                                  const next = e.target.checked
                                    ? [...curr, { id: f.id, displayName: f.displayName, path: f.path }]
                                    : curr.filter((x: any) => x.id !== f.id);
                                  setConfigDraft((prev: any) => ({ ...prev, selectedFolders: next }));
                                }}
                              />
                              <span className="truncate font-medium text-[#171717]">{f.path}</span>
                            </span>
                            <span className="text-[10.5px] text-[#64748B] shrink-0">
                              {f.totalItemCount}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </>
              )}

              {/* Currently Saved Selected Folders Pills */}
              {(configDraft.selectedFolders || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {configDraft.selectedFolders.map((sf: any) => (
                    <span
                      key={sf.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-300 text-[11px] font-medium text-[#171717]"
                    >
                      {sf.path || sf.displayName}
                      <button
                        type="button"
                        onClick={() =>
                          setConfigDraft((prev: any) => ({
                            ...prev,
                            selectedFolders: (prev.selectedFolders || []).filter(
                              (x: any) => x.id !== sf.id,
                            ),
                          }))
                        }
                        className="text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Intelligence & Threshold Settings */}
            <div className="bg-white border crisp-card-border rounded-xl p-4 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-[#171717]">
                Scanning, Matching & Threshold Controls
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Auto Scan Interval (Minutes)
                  </label>
                  <select
                    value={configDraft.scanIntervalMinutes}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({
                        ...p,
                        scanIntervalMinutes: Number(e.target.value),
                      }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2 rounded border mt-0.5"
                  >
                    <option value={15}>Every 15 minutes</option>
                    <option value={30}>Every 30 minutes</option>
                    <option value={60}>Every 60 minutes</option>
                    <option value={1440}>Daily (24 hours)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Task Matching Sensitivity
                  </label>
                  <select
                    value={configDraft.matchingSensitivity}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({ ...p, matchingSensitivity: e.target.value }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2 rounded border mt-0.5"
                  >
                    <option value="STRICT">Strict (avoid merging)</option>
                    <option value="BALANCED">Balanced (recommended)</option>
                    <option value="RELAXED">Relaxed (semantic phrasing)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Reporting Schedule Expectation
                  </label>
                  <select
                    value={configDraft.expectedReportFrequency}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({
                        ...p,
                        expectedReportFrequency: e.target.value,
                      }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2 rounded border mt-0.5"
                  >
                    <option value="DAILY_WEEKDAYS">Daily (Weekdays)</option>
                    <option value="DAILY_ALL">Daily (All Days)</option>
                    <option value="UNKNOWN">Unknown (Do not auto-flag missing)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Follow-Up Draft Tone
                  </label>
                  <select
                    value={configDraft.draftTone}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({ ...p, draftTone: e.target.value }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2 rounded border mt-0.5"
                  >
                    <option value="PROFESSIONAL">Professional</option>
                    <option value="CONCISE">Concise</option>
                    <option value="FIRM">Firm Escalation</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Missing Report Threshold (Disappeared)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={configDraft.missingReportThreshold}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({
                        ...p,
                        missingReportThreshold: Number(e.target.value),
                      }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Stagnant Threshold (Unchanged Reports)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={configDraft.stagnantThresholdDays}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({
                        ...p,
                        stagnantThresholdDays: Number(e.target.value),
                      }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#64748B]">
                    Aging Overdue Threshold (No-Deadline Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={configDraft.overdueDefaultDays}
                    onChange={(e) =>
                      setConfigDraft((p: any) => ({
                        ...p,
                        overdueDefaultDays: Number(e.target.value),
                      }))
                    }
                    className="compact-mobile-input crisp-border w-full h-8 px-2.5 rounded border mt-0.5"
                  />
                </div>

                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#171717]">
                    <input
                      type="checkbox"
                      checked={Boolean(configDraft.includeSentItems)}
                      onChange={(e) =>
                        setConfigDraft((p: any) => ({ ...p, includeSentItems: e.target.checked }))
                      }
                    />
                    <span>Monitor Sent Items</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleSaveConfig()}
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                  className="h-8 px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingConfig ? 'Saving…' : 'Save Configuration'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Historical Task Timeline Drawer/Modal */}
      <TaskTimelineModal
        taskId={timelineTaskId}
        onClose={() => setTimelineTaskId(null)}
        isAdmin={isAdmin}
        onGenerateDraft={(ids) => void handleGenerateDraft(ids, 'INDIVIDUAL')}
      />
    </div>
  );
}
