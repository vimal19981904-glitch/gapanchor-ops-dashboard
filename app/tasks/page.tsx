'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import ChecklistEditor from '@/components/tasks/ChecklistEditor';
import TaskCard, { type TaskItem } from '@/components/tasks/TaskCard';
import TaskDetailDrawer, { type EmployeeOption } from '@/components/tasks/TaskDetailDrawer';
import type { ChecklistItem } from '@/lib/tasks/task-utils';

interface RecurrenceItem {
  id: string;
  title: string;
  description: string | null;
  checklist?: ChecklistItem[];
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM_DAYS';
  intervalDays: number | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assignedToId: string | null;
  assignedToName: string | null;
  nextRunAt: string;
  lastRunAt: string | null;
  isActive: boolean;
  _count: { tasks: number };
}

const PAGE_SIZE = 10;

export default function TasksPage() {
  const router = useRouter();
  const [navigatingDashboard, setNavigatingDashboard] = useState(false);

  const [tab, setTab] = useState<'TASKS' | 'RECURRENCES'>('TASKS');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [summary, setSummary] = useState({
    OPEN: 0,
    IN_PROGRESS: 0,
    REVIEW: 0,
    OVERDUE: 0,
    COMPLETED: 0,
    EXPIRED: 0,
  });
  const [recurrences, setRecurrences] = useState<RecurrenceItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [viewerName, setViewerName] = useState<string>('');
  const [canReview, setCanReview] = useState(false);
  const [canFilterOwners, setCanFilterOwners] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningHousekeeping, setRunningHousekeeping] = useState(false);

  // Filters & Quick Chips
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState<'NONE' | 'TODAY' | 'OVERDUE' | 'MY_TASKS'>('NONE');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Half-screen detail drawer
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  // New Task modal
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [newDueAt, setNewDueAt] = useState('');
  const [newExpiresAt, setNewExpiresAt] = useState('');
  const [newOwnerId, setNewOwnerId] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newChecklist, setNewChecklist] = useState<ChecklistItem[]>([]);
  const [savingTask, setSavingTask] = useState(false);

  // New Recurrence modal
  const [showNewRec, setShowNewRec] = useState(false);
  const [recTitle, setRecTitle] = useState('');
  const [recDesc, setRecDesc] = useState('');
  const [recFreq, setRecFreq] = useState<
    'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM_DAYS'
  >('WEEKLY');
  const [recIntervalDays, setRecIntervalDays] = useState('7');
  const [recPriority, setRecPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [recNextRun, setRecNextRun] = useState('');
  const [recOwnerId, setRecOwnerId] = useState('');
  const [recChecklist, setRecChecklist] = useState<ChecklistItem[]>([]);
  const [savingRec, setSavingRec] = useState(false);

  const fetchEmployeesAndSession = useCallback(async () => {
    try {
      const [empRes, sessRes] = await Promise.all([
        fetch('/api/employees', { cache: 'no-store' }),
        fetch('/api/auth/session', { cache: 'no-store' }).catch(() => null),
      ]);
      const empData = await empRes.json();
      if (empData?.success && Array.isArray(empData.employees)) {
        setEmployees(empData.employees);
      }
      if (sessRes && sessRes.ok) {
        const sess = await sessRes.json().catch(() => null);
        if (sess?.user?.name) setViewerName(sess.user.name);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        if (priorityFilter !== 'ALL') params.set('priority', priorityFilter);
        if (ownerFilter !== 'ALL') params.set('ownerId', ownerFilter);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());

        const [tasksRes, recRes] = await Promise.all([
          fetch(`/api/tasks?${params.toString()}`, { cache: 'no-store' }),
          fetch('/api/task-recurrences', { cache: 'no-store' }),
        ]);

        const tasksData = await tasksRes.json();
        const recData = await recRes.json();

        if (tasksData?.success) {
          setTasks(tasksData.tasks || []);
          setSummary(
            tasksData.summary || {
              OPEN: 0,
              IN_PROGRESS: 0,
              REVIEW: 0,
              OVERDUE: 0,
              COMPLETED: 0,
              EXPIRED: 0,
            },
          );
          setCanReview(Boolean(tasksData.canReview));
          setCanFilterOwners(Boolean(tasksData.canFilterOwners));
          setIsDemo(Boolean(tasksData.isDemo));
        }
        if (recData?.success) {
          setRecurrences(recData.recurrences || []);
        }
      } catch {
        if (!silent) toast.error('Failed to load tasks');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter, priorityFilter, ownerFilter, searchQuery],
  );

  useEffect(() => {
    fetchEmployeesAndSession();
  }, [fetchEmployeesAndSession]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Real-time sync polling every 5s so AI Agent chat approvals/updates appear without refresh
  useEffect(() => {
    const timer = setInterval(() => {
      fetchAll(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [fetchAll]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, priorityFilter, ownerFilter, quickFilter, searchQuery]);

  // Apply quick filter chips on top of fetched list
  const filteredTasks = useMemo(() => {
    if (quickFilter === 'NONE') return tasks;
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfDay = startOfDay + 24 * 60 * 60 * 1000;

    return tasks.filter((t) => {
      if (quickFilter === 'OVERDUE') {
        return t.status === 'OVERDUE';
      }
      if (quickFilter === 'TODAY') {
        if (!t.dueAt) return false;
        const dueMs = new Date(t.dueAt).getTime();
        return dueMs >= startOfDay && dueMs < endOfDay;
      }
      if (quickFilter === 'MY_TASKS') {
        if (!viewerName) return true;
        return (t.assignedToName || '').toLowerCase() === viewerName.toLowerCase();
      }
      return true;
    });
  }, [tasks, quickFilter, viewerName]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTasks.slice(start, start + PAGE_SIZE);
  }, [filteredTasks, safePage]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || null,
    [tasks, selectedTaskId],
  );

  const handleTaskUpdated = (updated: TaskItem) => {
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    fetchAll(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      toast.error('Please enter a task title');
      return;
    }
    setSavingTask(true);
    try {
      const selectedEmp = employees.find((emp) => emp.id === newOwnerId);
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim() || null,
          priority: newPriority,
          dueAt: newDueAt || null,
          expiresAt: newExpiresAt || null,
          assignedToId: selectedEmp?.id || null,
          assignedToName: selectedEmp?.name || null,
          relatedPhone: newPhone.trim() || null,
          checklist: newChecklist,
        }),
      });
      const data = await res.json();
      if (data?.success) {
        toast.success('Task created');
        setShowNewTask(false);
        setNewTitle('');
        setNewDesc('');
        setNewDueAt('');
        setNewExpiresAt('');
        setNewOwnerId('');
        setNewPhone('');
        setNewChecklist([]);
        fetchAll();
      } else {
        toast.error(data?.error || 'Could not create task');
      }
    } catch {
      toast.error('Failed to create task');
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data?.success) {
        toast.success('Task deleted');
        if (selectedTaskId === id) setSelectedTaskId(null);
        fetchAll();
      } else {
        toast.error(data?.error || 'Failed to delete task');
      }
    } catch {
      toast.error('Failed to delete task');
    }
  };

  const handleRunHousekeeping = async () => {
    setRunningHousekeeping(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run_housekeeping' }),
      });
      const data = await res.json();
      if (data?.success) {
        const { escalated, expired, spawned } = data.housekeeping;
        toast.success(
          `Housekeeping complete: ${escalated} escalated, ${expired} expired, ${spawned} recurring spawned.`,
        );
        fetchAll();
      } else {
        toast.error(data?.error || 'Housekeeping failed');
      }
    } catch {
      toast.error('Failed to run housekeeping');
    } finally {
      setRunningHousekeeping(false);
    }
  };

  const handleCreateRecurrence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTitle.trim()) {
      toast.error('Please enter a recurrence title');
      return;
    }
    setSavingRec(true);
    try {
      const selectedEmp = employees.find((emp) => emp.id === recOwnerId);
      const res = await fetch('/api/task-recurrences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: recTitle.trim(),
          description: recDesc.trim() || null,
          frequency: recFreq,
          intervalDays: recFreq === 'CUSTOM_DAYS' ? Number(recIntervalDays) || 1 : null,
          priority: recPriority,
          nextRunAt: recNextRun || new Date().toISOString(),
          assignedToId: selectedEmp?.id || null,
          assignedToName: selectedEmp?.name || null,
          checklist: recChecklist,
        }),
      });
      const data = await res.json();
      if (data?.success) {
        toast.success('Recurrence rule created');
        setShowNewRec(false);
        setRecTitle('');
        setRecDesc('');
        setRecNextRun('');
        setRecOwnerId('');
        setRecChecklist([]);
        fetchAll();
      } else {
        toast.error(data?.error || 'Failed to create recurrence rule');
      }
    } catch {
      toast.error('Failed to create recurrence rule');
    } finally {
      setSavingRec(false);
    }
  };

  const handleToggleRecurrence = async (rec: RecurrenceItem) => {
    try {
      const res = await fetch('/api/task-recurrences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rec.id, isActive: !rec.isActive }),
      });
      const data = await res.json();
      if (data?.success) {
        toast.success(rec.isActive ? 'Recurrence paused' : 'Recurrence activated');
        fetchAll();
      }
    } catch {
      toast.error('Failed to update recurrence');
    }
  };

  const handleDeleteRecurrence = async (id: string) => {
    try {
      const res = await fetch(`/api/task-recurrences?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data?.success) {
        toast.success('Recurrence deleted');
        fetchAll();
      }
    } catch {
      toast.error('Failed to delete recurrence');
    }
  };

  useEffect(() => {
    if (!showNewTask && !showNewRec) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNewTask(false);
        setShowNewRec(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNewTask, showNewRec]);

  const startIdx = filteredTasks.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, filteredTasks.length);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#171717]">
      {/* Top Bar — Full-width so NavDrawerButton sits at the far right edge like Dashboard */}
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md">
        <div className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setNavigatingDashboard(true);
                router.push('/');
              }}
              disabled={navigatingDashboard}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 sm:border-slate-300 bg-white px-2 py-1 text-[11px] sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 shrink-0"
            >
              {navigatingDashboard ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowLeft className="h-3.5 w-3.5" />
              )}
              <span className="hidden xs:inline sm:inline">Dashboard</span>
              <span className="sm:hidden">Back</span>
            </button>
            <h1 className="text-[15px] font-bold tracking-tight text-[#0F172A] sm:text-xl sm:text-slate-900 truncate">
              Tasks &amp; Escalations
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {!isDemo && (
              <>
                <button
                  type="button"
                  onClick={handleRunHousekeeping}
                  disabled={runningHousekeeping}
                  className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] sm:px-3 sm:py-1.5 sm:text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  {runningHousekeeping ? (
                    <Loader2 className="h-3 w-3 sm:h-3.5 sm:w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  )}
                  <span className="hidden sm:inline">Run Escalation Cycle</span>
                  <span className="sm:hidden">Escalate</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewRec(true)}
                  className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-slate-200 sm:border-slate-300 bg-white px-2 py-1 text-[11px] sm:px-3 sm:py-1.5 sm:text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  <span className="hidden sm:inline">New Recurrence</span>
                  <span className="sm:hidden">Recur</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewTask(true)}
                  style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                  className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2.5 py-1 text-[11px] sm:px-3.5 sm:py-1.5 sm:text-xs font-semibold hover:opacity-90"
                >
                  <Plus className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  New Task
                </button>
              </>
            )}
            <NavDrawerButton className="!w-8 !h-8 sm:!w-10 sm:!h-10" />
          </div>
        </div>
      </header>

      <main className="w-full px-2.5 py-2.5 sm:px-6 sm:py-4 space-y-2.5 sm:space-y-4">
        {/* Equal-width Stat Cards: compact horizontal baseline on mobile, unchanged on tablet/desktop */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
          {[
            { label: 'OPEN', value: summary.OPEN, color: 'text-blue-700', filter: 'OPEN' },
            { label: 'IN PROGRESS', value: summary.IN_PROGRESS, color: 'text-indigo-700', filter: 'IN_PROGRESS' },
            { label: 'REVIEW', value: summary.REVIEW, color: 'text-amber-700', filter: 'REVIEW' },
            { label: 'OVERDUE', value: summary.OVERDUE, color: 'text-red-700', filter: 'OVERDUE' },
            { label: 'COMPLETED', value: summary.COMPLETED, color: 'text-emerald-700', filter: 'COMPLETED' },
            { label: 'EXPIRED', value: summary.EXPIRED, color: 'text-slate-700', filter: 'EXPIRED' },
          ].map((card) => {
            const active = statusFilter === card.filter;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => {
                  setTab('TASKS');
                  setStatusFilter(active ? 'ALL' : card.filter);
                }}
                className={`flex flex-row items-baseline justify-between sm:flex-col sm:items-stretch sm:justify-between rounded-xl border bg-white px-3 py-2 sm:px-4 sm:py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:shadow-none transition-all ${
                  active
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-[#E2E8F0] sm:border-slate-200 hover:border-slate-300'
                }`}
              >
                <span className="text-[10px] sm:text-[11px] font-semibold sm:font-bold tracking-wider text-[#64748B] sm:text-slate-600 truncate">
                  {card.label}
                </span>
                <span className={`text-base sm:mt-1.5 sm:text-2xl font-bold tabular-nums leading-none ${card.color}`}>
                  {card.value}
                </span>
              </button>
            );
          })}
        </section>

        {/* Tabs + Quick Filter Chips + Refresh on compact mobile bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
              <div className="inline-flex rounded-xl border border-[#E2E8F0] sm:border-[#E5E7EB] bg-white p-0.5 sm:p-1 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:shadow-none">
                <button
                  type="button"
                  onClick={() => setTab('TASKS')}
                  style={tab === 'TASKS' ? { backgroundColor: '#171717', color: '#FFFFFF' } : undefined}
                  className={`rounded-lg px-2.5 py-1 text-[11px] sm:px-3.5 sm:py-1.5 sm:text-xs font-semibold transition-colors ${
                    tab === 'TASKS' ? '' : 'text-[#475569] hover:bg-[#FAFAFA]'
                  }`}
                >
                  Tasks Queue
                </button>
                <button
                  type="button"
                  onClick={() => setTab('RECURRENCES')}
                  style={tab === 'RECURRENCES' ? { backgroundColor: '#171717', color: '#FFFFFF' } : undefined}
                  className={`rounded-lg px-2.5 py-1 text-[11px] sm:px-3.5 sm:py-1.5 sm:text-xs font-semibold transition-colors ${
                    tab === 'RECURRENCES'
                      ? ''
                      : 'text-[#475569] hover:bg-[#FAFAFA]'
                  }`}
                >
                  Recurrence Rules
                </button>
              </div>

              <button
                type="button"
                onClick={() => fetchAll()}
                className="sm:hidden inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#FAFAFA]"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {tab === 'TASKS' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'TODAY', label: 'Today' },
                    { id: 'OVERDUE', label: 'Overdue' },
                    { id: 'MY_TASKS', label: 'My Tasks' },
                  ] as const
                ).map((chip) => {
                  const active = quickFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setQuickFilter(active ? 'NONE' : chip.id)}
                      style={active ? { backgroundColor: '#171717', color: '#FFFFFF' } : undefined}
                      className={`rounded-full px-2.5 py-1 text-[11px] sm:px-3 sm:py-1 sm:text-xs font-semibold transition-colors ${
                        active
                          ? ''
                          : 'border border-[#E2E8F0] sm:border-[#E5E7EB] bg-white text-[#475569] hover:bg-[#FAFAFA]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
                {quickFilter !== 'NONE' && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('NONE')}
                    className="ml-1 text-[11px] sm:text-xs font-semibold text-[#64748B] hover:text-[#171717] underline"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchAll()}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#FAFAFA]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {tab === 'TASKS' ? (
          <>
            {/* Search & Dropdowns: compact mobile grid matching Leads, unchanged on sm+ */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 sm:h-4 sm:w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, customer, email, phone, owner..."
                    className="compact-mobile-input w-full rounded-xl border border-[#CBD5E1] sm:border-slate-300 bg-[#F8FAFC] sm:bg-white py-1.5 sm:py-2 pl-8.5 sm:pl-9 pr-3 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="compact-mobile-input w-full sm:w-auto rounded-lg sm:rounded-xl border border-[#CBD5E1] sm:border-slate-300 bg-[#F8FAFC] sm:bg-white px-2 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-medium sm:font-semibold text-slate-700 sm:text-slate-800 truncate"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="OPEN">Open</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="REVIEW">Review</option>
                    <option value="OVERDUE">Overdue</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="EXPIRED">Expired</option>
                  </select>

                  <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                    className="compact-mobile-input w-full sm:w-auto rounded-lg sm:rounded-xl border border-[#CBD5E1] sm:border-slate-300 bg-[#F8FAFC] sm:bg-white px-2 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-medium sm:font-semibold text-slate-700 sm:text-slate-800 truncate"
                  >
                    <option value="ALL">All Priorities</option>
                    <option value="URGENT">Urgent</option>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>

                  {canFilterOwners && (
                    <select
                      value={ownerFilter}
                      onChange={(e) => setOwnerFilter(e.target.value)}
                      className="compact-mobile-input col-span-2 sm:col-span-1 w-full sm:w-auto rounded-lg sm:rounded-xl border border-[#CBD5E1] sm:border-slate-300 bg-[#F8FAFC] sm:bg-white px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-medium sm:font-semibold text-slate-700 sm:text-slate-800 truncate"
                    >
                      <option value="ALL">All Task Owners</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
            </div>

            {/* Tasks Grid List */}
            {loading ? (
              <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm font-medium text-slate-600">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
                Loading tasks...
              </div>
            ) : paginatedTasks.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
                <p className="text-base font-bold text-slate-900">All clear 🎉</p>
                <p className="mt-1 text-sm text-slate-600">
                  No tasks match your current filters. Click &ldquo;New Task&rdquo; to create one.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {paginatedTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    selected={selectedTaskId === task.id}
                    isDemo={isDemo}
                    onSelect={(t) => setSelectedTaskId(t.id)}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </div>
            )}

            {/* Bottom Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs font-medium text-slate-700">
              <span>
                Showing {startIdx}–{endIdx} of {filteredTasks.length} tasks
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <span className="px-2 font-semibold text-slate-800">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Recurrence Rules Tab */
          <div className="space-y-3">
            {recurrences.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
                <p className="text-base font-bold text-slate-900">All clear 🎉</p>
                <p className="mt-1 text-sm text-slate-600">
                  No recurrence rules configured yet. Create one to auto-spawn tasks with checklists.
                </p>
              </div>
            ) : (
              recurrences.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-xl border border-[#E2E8F0] sm:border-slate-200 bg-white px-3 py-2.5 sm:px-4 sm:py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:shadow-none"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] sm:text-sm font-semibold text-[#0F172A] sm:text-slate-900">{rec.title}</span>
                      <span
                        className={`px-0 py-0 sm:rounded-full sm:px-2 sm:py-0.5 text-[11px] font-semibold ${
                          rec.isActive
                            ? 'text-emerald-700 sm:bg-emerald-50 sm:text-emerald-800'
                            : 'text-slate-600 sm:bg-slate-100 sm:text-slate-700'
                        }`}
                      >
                        {rec.isActive ? 'Active' : 'Paused'}
                      </span>
                      <span className="px-0 py-0 sm:rounded-full sm:bg-indigo-50 sm:px-2 sm:py-0.5 text-[11px] font-semibold text-indigo-700 sm:text-indigo-800">
                        · {rec.frequency === 'CUSTOM_DAYS'
                          ? `Every ${rec.intervalDays || 1}d`
                          : rec.frequency}
                      </span>
                      {rec.checklist && rec.checklist.length > 0 && (
                        <span className="px-0 py-0 sm:rounded-full sm:bg-slate-100 sm:px-2 sm:py-0.5 text-[11px] font-medium sm:font-semibold text-slate-600 sm:text-slate-700">
                          · {rec.checklist.length} checklist items
                        </span>
                      )}
                    </div>
                    {rec.description && (
                      <p className="text-xs text-slate-600">{rec.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                        {rec.assignedToName || 'Unassigned'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-500" />
                        Next run: {new Date(rec.nextRunAt).toLocaleString()}
                      </span>
                      <span>Spawned: {rec._count?.tasks ?? 0}</span>
                    </div>
                  </div>

                  {!isDemo && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRecurrence(rec)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {rec.isActive ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRecurrence(rec.id)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                        aria-label="Delete recurrence"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* Half-Screen Detail Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        open={Boolean(selectedTask)}
        canReview={canReview}
        isDemo={isDemo}
        employees={employees}
        onClose={() => setSelectedTaskId(null)}
        onTaskUpdated={handleTaskUpdated}
        onDelete={handleDeleteTask}
      />

      {/* New Task Right-Side Slider */}
      {showNewTask && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => setShowNewTask(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="New Task"
            className="relative z-10 flex h-full w-full md:w-[50vw] md:max-w-2xl flex-col border-l border-[#E5E7EB] bg-white shadow-2xl animate-in slide-in-from-right duration-200"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
              <h2 className="text-base font-bold text-[#171717]">New Task</h2>
              <button
                type="button"
                onClick={() => setShowNewTask(false)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Follow up with client for fee confirmation"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Optional context..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Owner</label>
                  <select
                    value={newOwnerId}
                    onChange={(e) => setNewOwnerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Assign to me</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="datetime-local"
                    value={newDueAt}
                    onChange={(e) => setNewDueAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+91 ..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Checklist (optional — Enter to add, drag to reorder)
                </label>
                <ChecklistEditor items={newChecklist} onChange={setNewChecklist} />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setShowNewTask(false)}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#FAFAFA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTask}
                  style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {savingTask && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create Task
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}

      {/* New Recurrence Right-Side Slider */}
      {showNewRec && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => setShowNewRec(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="New Recurrence Rule"
            className="relative z-10 flex h-full w-full md:w-[50vw] md:max-w-2xl flex-col border-l border-[#E5E7EB] bg-white shadow-2xl animate-in slide-in-from-right duration-200"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
              <h2 className="text-base font-bold text-[#171717]">New Recurrence Rule</h2>
              <button
                type="button"
                onClick={() => setShowNewRec(false)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRecurrence} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rule Title *</label>
                <input
                  type="text"
                  required
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder="e.g., Weekly Pipeline Hygiene Review"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={recDesc}
                  onChange={(e) => setRecDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Frequency</label>
                  <select
                    value={recFreq}
                    onChange={(e) => setRecFreq(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="YEARLY">Yearly</option>
                    <option value="CUSTOM_DAYS">Custom Days</option>
                  </select>
                </div>

                {recFreq === 'CUSTOM_DAYS' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Every N Days</label>
                    <input
                      type="number"
                      min={1}
                      value={recIntervalDays}
                      onChange={(e) => setRecIntervalDays(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                    <select
                      value={recPriority}
                      onChange={(e) => setRecPriority(e.target.value as any)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="URGENT">Urgent</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Owner</label>
                  <select
                    value={recOwnerId}
                    onChange={(e) => setRecOwnerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Assign to me</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">First Run</label>
                  <input
                    type="datetime-local"
                    value={recNextRun}
                    onChange={(e) => setRecNextRun(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Checklist Template (copied unticked to each spawned task)
                </label>
                <ChecklistEditor items={recChecklist} onChange={setRecChecklist} />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setShowNewRec(false)}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#FAFAFA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRec}
                  style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {savingRec && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create Rule
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
