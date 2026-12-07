'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';

interface TaskActivityItem {
  id: string;
  action: string;
  actorName: string | null;
  details: string | null;
  createdAt: string;
}

interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dueAt: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  escalatedAt: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  relatedPhone: string | null;
  recurrence: { id: string; title: string; frequency: string } | null;
  activities: TaskActivityItem[];
  createdAt: string;
}

interface RecurrenceItem {
  id: string;
  title: string;
  description: string | null;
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

interface EmployeeOption {
  id: string;
  name: string;
  email: string;
  role: string;
  assignedCourse: string | null;
}

const PAGE_SIZE = 10;

// Clean borderless watermark-style indicator styling (no outer border box)
const PRIORITY_MARK: Record<string, { wrap: string; dot: string; label: string }> = {
  LOW: { wrap: 'bg-slate-500/10 text-slate-400', dot: 'bg-slate-400', label: 'Low' },
  MEDIUM: { wrap: 'bg-cyan-500/10 text-cyan-400', dot: 'bg-cyan-400', label: 'Medium' },
  HIGH: { wrap: 'bg-amber-500/10 text-amber-400', dot: 'bg-amber-400', label: 'High' },
  URGENT: { wrap: 'bg-rose-500/15 text-rose-400', dot: 'bg-rose-400', label: 'Urgent' },
};

const STATUS_MARK: Record<string, { wrap: string; dot: string; label: string }> = {
  OPEN: { wrap: 'bg-indigo-500/10 text-indigo-400', dot: 'bg-indigo-400', label: 'Open' },
  IN_PROGRESS: { wrap: 'bg-cyan-500/10 text-cyan-400', dot: 'bg-cyan-400', label: 'In Progress' },
  REVIEW: { wrap: 'bg-amber-500/15 text-amber-400', dot: 'bg-amber-400', label: 'Review' },
  OVERDUE: { wrap: 'bg-rose-500/15 text-rose-400', dot: 'bg-rose-400', label: 'Overdue' },
  COMPLETED: { wrap: 'bg-emerald-500/10 text-emerald-400', dot: 'bg-emerald-400', label: 'Completed' },
  EXPIRED: { wrap: 'bg-slate-500/10 text-slate-400', dot: 'bg-slate-400', label: 'Expired' },
  CANCELLED: { wrap: 'bg-slate-500/10 text-slate-400', dot: 'bg-slate-400', label: 'Cancelled' },
};

function getWorkNotes(activities: TaskActivityItem[]): TaskActivityItem[] {
  return activities.filter((a) =>
    ['NOTE', 'SUBMITTED_FOR_REVIEW', 'APPROVED_COMPLETED', 'RETURNED_FOR_REWORK'].includes(a.action),
  );
}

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
  const [canReview, setCanReview] = useState(false);
  const [canFilterOwners, setCanFilterOwners] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningHousekeeping, setRunningHousekeeping] = useState(false);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [taskPage, setTaskPage] = useState(1);
  const [recPage, setRecPage] = useState(1);

  // Task Modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [tDueAt, setTDueAt] = useState('');
  const [tExpiresAt, setTExpiresAt] = useState('');
  const [tOwnerId, setTOwnerId] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  // Recurrence Modal
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [rTitle, setRTitle] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rFreq, setRFreq] = useState<RecurrenceItem['frequency']>('WEEKLY');
  const [rIntervalDays, setRIntervalDays] = useState(3);
  const [rPriority, setRPriority] = useState<RecurrenceItem['priority']>('MEDIUM');
  const [rNextRunAt, setRNextRunAt] = useState('');
  const [rOwnerId, setROwnerId] = useState('');
  const [savingRec, setSavingRec] = useState(false);

  // Notes & Review Modal
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [modalMode, setModalMode] = useState<'WORK' | 'REVIEW'>('WORK');
  const [noteInput, setNoteInput] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  useEffect(() => {
    router.prefetch('/');
  }, [router]);

  const loadEmployees = useCallback(async () => {
    try {
      const res = await fetch('/api/employees', { cache: 'no-store' });
      const json = await res.json();
      if (json.success && Array.isArray(json.employees)) {
        setEmployees(json.employees);
      }
    } catch {
      /* ignore non-fatal employee lookup error */
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (priorityFilter !== 'ALL') params.set('priority', priorityFilter);
      if (ownerFilter !== 'ALL') {
        params.set('ownerId', ownerFilter);
        const ownerObj = employees.find((e) => e.id === ownerFilter);
        if (ownerObj) params.set('ownerName', ownerObj.name);
      }
      if (search.trim()) params.set('q', search.trim());

      const [tRes, rRes] = await Promise.all([
        fetch(`/api/tasks?${params.toString()}`, { cache: 'no-store' }),
        fetch('/api/task-recurrences', { cache: 'no-store' }),
      ]);
      const tJson = await tRes.json();
      const rJson = await rRes.json();

      if (tJson.success) {
        setTasks(tJson.tasks || []);
        if (tJson.summary) setSummary(tJson.summary);
        setCanReview(Boolean(tJson.canReview));
        setCanFilterOwners(Boolean(tJson.canFilterOwners));
      }
      if (rJson.success) {
        setRecurrences(rJson.recurrences || []);
      }
    } catch {
      toast.error('Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, ownerFilter, search, employees]);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Reset pagination to page 1 when filters/tab change
  useEffect(() => {
    setTaskPage(1);
  }, [statusFilter, priorityFilter, ownerFilter, search, tab]);

  const totalTaskPages = Math.max(1, Math.ceil(tasks.length / PAGE_SIZE));
  const safeTaskPage = Math.min(taskPage, totalTaskPages);
  const paginatedTasks = useMemo(() => {
    const start = (safeTaskPage - 1) * PAGE_SIZE;
    return tasks.slice(start, start + PAGE_SIZE);
  }, [tasks, safeTaskPage]);

  const totalRecPages = Math.max(1, Math.ceil(recurrences.length / PAGE_SIZE));
  const safeRecPage = Math.min(recPage, totalRecPages);
  const paginatedRecurrences = useMemo(() => {
    const start = (safeRecPage - 1) * PAGE_SIZE;
    return recurrences.slice(start, start + PAGE_SIZE);
  }, [recurrences, safeRecPage]);

  const handleRunHousekeeping = async () => {
    setRunningHousekeeping(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run_housekeeping' }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Housekeeping failed');
        return;
      }
      const { escalated, expired, spawned } = json.housekeeping;
      toast.success(
        `Housekeeping complete: ${escalated} escalated, ${expired} expired, ${spawned} recurring spawned.`,
      );
      await loadAll();
    } catch {
      toast.error('Housekeeping check failed');
    } finally {
      setRunningHousekeeping(false);
    }
  };

  const patchTask = async (
    id: string,
    payload: { status?: string; note?: string },
    successMsg: string,
  ): Promise<boolean> => {
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Update failed');
        return false;
      }
      toast.success(successMsg);
      await loadAll();
      return true;
    } catch {
      toast.error('Failed to update task');
      return false;
    } finally {
      setSubmittingAction(false);
    }
  };

  const deleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast.success('Task deleted');
        await loadAll();
      } else {
        toast.error(json.error || 'Delete failed');
      }
    } catch {
      toast.error('Delete failed');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTask(true);
    try {
      const selectedOwner = employees.find((emp) => emp.id === tOwnerId);
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: tTitle,
          description: tDesc,
          priority: tPriority,
          dueAt: tDueAt ? new Date(tDueAt).toISOString() : null,
          expiresAt: tExpiresAt ? new Date(tExpiresAt).toISOString() : null,
          assignedToId: selectedOwner?.id || undefined,
          assignedToName: selectedOwner?.name || undefined,
          relatedPhone: tPhone || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to create task');
        return;
      }
      toast.success('Task created');
      setTaskModalOpen(false);
      setTTitle('');
      setTDesc('');
      setTDueAt('');
      setTExpiresAt('');
      setTOwnerId('');
      setTPhone('');
      await loadAll();
    } catch {
      toast.error('Failed to create task');
    } finally {
      setSavingTask(false);
    }
  };

  const handleCreateRecurrence = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRec(true);
    try {
      const selectedOwner = employees.find((emp) => emp.id === rOwnerId);
      const res = await fetch('/api/task-recurrences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: rTitle,
          description: rDesc,
          frequency: rFreq,
          intervalDays: rFreq === 'CUSTOM_DAYS' ? rIntervalDays : null,
          priority: rPriority,
          nextRunAt: rNextRunAt ? new Date(rNextRunAt).toISOString() : new Date().toISOString(),
          assignedToId: selectedOwner?.id || undefined,
          assignedToName: selectedOwner?.name || undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to save recurrence rule');
        return;
      }
      toast.success('Recurrence rule created');
      setRecModalOpen(false);
      setRTitle('');
      setRDesc('');
      setRNextRunAt('');
      setROwnerId('');
      await loadAll();
    } catch {
      toast.error('Failed to save recurrence rule');
    } finally {
      setSavingRec(false);
    }
  };

  const toggleRecurrence = async (rec: RecurrenceItem) => {
    try {
      const res = await fetch('/api/task-recurrences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rec.id, isActive: !rec.isActive }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Rule ${!rec.isActive ? 'activated' : 'paused'}`);
        await loadAll();
      }
    } catch {
      toast.error('Failed to toggle recurrence');
    }
  };

  const deleteRecurrence = async (id: string) => {
    try {
      const res = await fetch(`/api/task-recurrences?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        toast.success('Recurrence rule deleted');
        await loadAll();
      }
    } catch {
      toast.error('Failed to delete recurrence rule');
    }
  };

  const openTaskModal = (task: TaskItem, mode: 'WORK' | 'REVIEW') => {
    setActiveTask(task);
    setModalMode(mode);
    setNoteInput('');
  };

  const kpiCards = [
    { key: 'OPEN', label: 'Open', value: summary.OPEN, color: 'text-indigo-400', border: 'border-indigo-500/20' },
    { key: 'IN_PROGRESS', label: 'In Progress', value: summary.IN_PROGRESS, color: 'text-cyan-400', border: 'border-cyan-500/20' },
    { key: 'REVIEW', label: 'Review', value: summary.REVIEW, color: 'text-amber-400', border: 'border-amber-500/25' },
    { key: 'OVERDUE', label: 'Overdue / Escalated', value: summary.OVERDUE, color: 'text-rose-400', border: 'border-rose-500/25' },
    { key: 'COMPLETED', label: 'Completed', value: summary.COMPLETED, color: 'text-emerald-400', border: 'border-emerald-500/20' },
    { key: 'EXPIRED', label: 'Expired', value: summary.EXPIRED, color: 'text-slate-400', border: 'border-slate-800/80' },
  ];

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 w-full">
      <div className="w-full max-w-full px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Header */}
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
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                ) : (
                  <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                )}
                <span className="text-xs font-semibold hidden md:inline ml-1.5">
                  {navigatingDashboard ? 'Opening...' : 'Dashboard'}
                </span>
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-2xl font-bold sm:font-black tracking-tight text-white truncate">
                  Tasks &amp; Escalations
                </h1>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 flex-wrap sm:ml-auto shrink-0">
            <button
              disabled={runningHousekeeping}
              onClick={() => void handleRunHousekeeping()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 cursor-pointer disabled:opacity-50"
            >
              {runningHousekeeping ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              Run Escalation Cycle
            </button>
            <button
              onClick={() => setRecModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer"
            >
              <Repeat className="w-3.5 h-3.5 text-indigo-400" />
              New Recurrence
            </button>
            <button
              onClick={() => setTaskModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Task
            </button>
            <div className="hidden sm:block shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* KPI Cards — Even 2x3 on mobile with roomier card padding, 6-across on desktop */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {kpiCards.map((card) => {
            const active = statusFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => {
                  setTab('TASKS');
                  setStatusFilter((prev) => (prev === card.key ? 'ALL' : card.key));
                }}
                className={`text-left p-4 sm:p-3.5 rounded-xl bg-slate-900/70 border transition-all cursor-pointer ${
                  active ? 'ring-2 ring-indigo-500/60 border-indigo-500/50' : card.border
                }`}
              >
                <span className="text-[11px] sm:text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                  {card.label}
                </span>
                <p className={`text-3xl sm:text-2xl font-black mt-1.5 sm:mt-1 ${card.color}`}>
                  {card.value}
                </p>
              </button>
            );
          })}
        </div>

        {/* Sub-view Switcher (No counts on top tabs) */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-slate-900/70 p-1 rounded-xl border border-slate-800">
            <button
              onClick={() => setTab('TASKS')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                tab === 'TASKS' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Tasks Queue
            </button>
            <button
              onClick={() => setTab('RECURRENCES')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                tab === 'RECURRENCES'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Recurrence Rules
            </button>
          </div>

          <button
            onClick={() => void loadAll()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-slate-300 border border-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {tab === 'TASKS' ? (
          <>
            {/* Filters */}
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex flex-col lg:flex-row gap-3 items-center justify-between">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, owner, phone..."
                className="w-full lg:w-72 px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="REVIEW">REVIEW</option>
                  <option value="OVERDUE">OVERDUE</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="EXPIRED">EXPIRED</option>
                </select>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="URGENT">URGENT</option>
                </select>
                {canFilterOwners && (
                  <select
                    value={ownerFilter}
                    onChange={(e) => setOwnerFilter(e.target.value)}
                    aria-label="Filter tasks by owner"
                    className="px-3 py-1.5 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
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

            {loading && tasks.length === 0 ? (
              <div className="p-12 rounded-xl bg-slate-900/50 border border-slate-800 text-center space-y-2">
                <Loader2 className="w-7 h-7 animate-spin text-cyan-400 mx-auto" />
                <p className="text-xs text-slate-400">Loading tasks...</p>
              </div>
            ) : tasks.length === 0 ? (
              <div className="p-12 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
                <Clock className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-bold text-white">No tasks found</p>
                <p className="text-xs text-slate-400">
                  Create tasks with due dates and owners, or define a recurring follow-up rule.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  {paginatedTasks.map((task) => {
                    const pMark = PRIORITY_MARK[task.priority] || PRIORITY_MARK.MEDIUM;
                    const sMark = STATUS_MARK[task.status] || STATUS_MARK.OPEN;
                    const notes = getWorkNotes(task.activities || []);
                    const latestNote = notes[0];

                    return (
                      <div
                        key={task.id}
                        className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-white">{task.title}</span>
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${pMark.wrap}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${pMark.dot}`} />
                              {pMark.label}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${sMark.wrap}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${sMark.dot}`} />
                              {sMark.label}
                            </span>
                            {task.recurrence && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-400">
                                <Repeat className="w-3 h-3" /> {task.recurrence.frequency}
                              </span>
                            )}
                          </div>

                          {task.description && (
                            <p className="text-xs text-slate-300">{task.description}</p>
                          )}

                          <div className="flex items-center gap-4 text-[11px] text-slate-400 flex-wrap">
                            {task.assignedToName && (
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3 text-indigo-400" />
                                Owner: {task.assignedToName}
                              </span>
                            )}
                            {task.relatedPhone && <span>Phone: {task.relatedPhone}</span>}
                            {task.dueAt && (
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-cyan-400" />
                                Due: {new Date(task.dueAt).toLocaleString()}
                              </span>
                            )}
                            {task.expiresAt && (
                              <span className="flex items-center gap-1 text-amber-400">
                                <AlertTriangle className="w-3 h-3" />
                                Expires: {new Date(task.expiresAt).toLocaleString()}
                              </span>
                            )}
                            {task.escalatedAt && (
                              <span className="flex items-center gap-1 text-rose-400">
                                <ShieldAlert className="w-3 h-3" />
                                Escalated: {new Date(task.escalatedAt).toLocaleString()}
                              </span>
                            )}
                          </div>

                          {latestNote ? (
                            <div className="text-[11px] text-slate-300 bg-slate-950/50 rounded-lg px-2.5 py-1.5 mt-1">
                              <span className="font-semibold text-cyan-400">
                                Note ({latestNote.actorName || 'Team'}):
                              </span>{' '}
                              {latestNote.details}
                              {notes.length > 1 && (
                                <span className="text-slate-500 ml-1.5">
                                  (+{notes.length - 1} more)
                                </span>
                              )}
                            </div>
                          ) : (
                            task.activities[0] && (
                              <p className="text-[11px] text-slate-500">
                                Activity: <strong>{task.activities[0].action}</strong>
                                {task.activities[0].details ? ` — ${task.activities[0].details}` : ''}
                              </p>
                            )
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          {task.status !== 'IN_PROGRESS' &&
                            task.status !== 'REVIEW' &&
                            task.status !== 'COMPLETED' && (
                              <button
                                onClick={() =>
                                  void patchTask(task.id, { status: 'IN_PROGRESS' }, 'Task started')
                                }
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 cursor-pointer"
                              >
                                Start
                              </button>
                            )}

                          {/* Notes & Completion for Open / In Progress / Overdue */}
                          {task.status !== 'COMPLETED' && task.status !== 'REVIEW' && (
                            <button
                              onClick={() => openTaskModal(task, 'WORK')}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {canReview ? 'Complete / Note' : 'Notes & Complete'}
                            </button>
                          )}

                          {/* Review state actions */}
                          {task.status === 'REVIEW' && canReview && (
                            <button
                              onClick={() => openTaskModal(task, 'REVIEW')}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> Review
                            </button>
                          )}

                          {task.status === 'REVIEW' && !canReview && (
                            <button
                              onClick={() => openTaskModal(task, 'WORK')}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" /> Pending Review (Add Note)
                            </button>
                          )}

                          {task.status === 'COMPLETED' && (
                            <button
                              onClick={() => openTaskModal(task, canReview ? 'REVIEW' : 'WORK')}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" /> Notes ({notes.length})
                            </button>
                          )}

                          <button
                            onClick={() => void deleteTask(task.id)}
                            aria-label="Delete task"
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Count & Pagination (10 tasks per page) */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 px-1 text-xs text-slate-400">
                  <span>
                    Showing {(safeTaskPage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safeTaskPage * PAGE_SIZE, tasks.length)} of {tasks.length} tasks
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeTaskPage <= 1}
                      onClick={() => setTaskPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <span className="px-2 font-semibold text-slate-300">
                      Page {safeTaskPage} of {totalTaskPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeTaskPage >= totalTaskPages}
                      onClick={() => setTaskPage((p) => Math.min(totalTaskPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        ) : (
          /* Recurrence Rules Tab */
          <div className="space-y-3">
            {recurrences.length === 0 ? (
              <div className="p-12 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
                <Repeat className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-bold text-white">No recurrence rules yet</p>
                <p className="text-xs text-slate-400">
                  Configure DAILY, WEEKLY, MONTHLY, QUARTERLY, YEARLY, or CUSTOM_DAYS follow-ups.
                </p>
              </div>
            ) : (
              <>
                {paginatedRecurrences.map((rec) => {
                  const pMark = PRIORITY_MARK[rec.priority] || PRIORITY_MARK.MEDIUM;
                  return (
                    <div
                      key={rec.id}
                      className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{rec.title}</span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-400">
                            {rec.frequency === 'CUSTOM_DAYS'
                              ? `Every ${rec.intervalDays ?? 1} day(s)`
                              : rec.frequency}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${pMark.wrap}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${pMark.dot}`} />
                            {pMark.label}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              rec.isActive
                                ? 'bg-emerald-500/10 text-emerald-400'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {rec.isActive ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        {rec.description && <p className="text-xs text-slate-400">{rec.description}</p>}
                        <div className="flex items-center gap-4 text-[11px] text-slate-400 flex-wrap">
                          <span>Next spawn: {new Date(rec.nextRunAt).toLocaleString()}</span>
                          <span>Spawned so far: {rec._count.tasks}</span>
                          {rec.assignedToName && <span>Owner: {rec.assignedToName}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => void toggleRecurrence(rec)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                        >
                          {rec.isActive ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          onClick={() => void deleteRecurrence(rec.id)}
                          aria-label="Delete recurrence rule"
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Bottom Count & Pagination for Recurrence Rules */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 px-1 text-xs text-slate-400">
                  <span>
                    Showing {(safeRecPage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safeRecPage * PAGE_SIZE, recurrences.length)} of {recurrences.length}{' '}
                    recurrence rules
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeRecPage <= 1}
                      onClick={() => setRecPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Previous
                    </button>
                    <span className="px-2 font-semibold text-slate-300">
                      Page {safeRecPage} of {totalRecPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeRecPage >= totalRecPages}
                      onClick={() => setRecPage((p) => Math.min(totalRecPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Create Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/70 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Create CRM Task</h3>
              <button onClick={() => setTaskModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-3">
              <input
                type="text"
                required
                value={tTitle}
                onChange={(e) => setTTitle(e.target.value)}
                placeholder="Task title..."
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <textarea
                rows={2}
                value={tDesc}
                onChange={(e) => setTDesc(e.target.value)}
                placeholder="Notes or action steps..."
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Priority</label>
                  <select
                    value={tPriority}
                    onChange={(e) => setTPriority(e.target.value as TaskItem['priority'])}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="URGENT">URGENT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Task Owner</label>
                  <select
                    value={tOwnerId}
                    onChange={(e) => setTOwnerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="">Assign to me (default)</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                        {emp.assignedCourse ? ` (${emp.assignedCourse})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Due At (Escalates)</label>
                  <input
                    type="datetime-local"
                    value={tDueAt}
                    onChange={(e) => setTDueAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Expires At</label>
                  <input
                    type="datetime-local"
                    value={tExpiresAt}
                    onChange={(e) => setTExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
              </div>
              <input
                type="text"
                value={tPhone}
                onChange={(e) => setTPhone(e.target.value)}
                placeholder="Related Lead Phone (optional)"
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTaskModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTask}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  {savingTask ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Recurrence Modal */}
      {recModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/70 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Create Task Recurrence Rule</h3>
              <button onClick={() => setRecModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRecurrence} className="space-y-3">
              <input
                type="text"
                required
                value={rTitle}
                onChange={(e) => setRTitle(e.target.value)}
                placeholder="Recurring task title (e.g. Weekly Lead Audit)..."
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <textarea
                rows={2}
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                placeholder="Recurring checklist instructions..."
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Frequency</label>
                  <select
                    value={rFreq}
                    onChange={(e) => setRFreq(e.target.value as RecurrenceItem['frequency'])}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="DAILY">DAILY</option>
                    <option value="WEEKLY">WEEKLY</option>
                    <option value="MONTHLY">MONTHLY</option>
                    <option value="QUARTERLY">QUARTERLY</option>
                    <option value="YEARLY">YEARLY</option>
                    <option value="CUSTOM_DAYS">CUSTOM_DAYS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Priority</label>
                  <select
                    value={rPriority}
                    onChange={(e) => setRPriority(e.target.value as RecurrenceItem['priority'])}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="URGENT">URGENT</option>
                  </select>
                </div>
              </div>
              {rFreq === 'CUSTOM_DAYS' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Every N Days</label>
                  <input
                    type="number"
                    min={1}
                    value={rIntervalDays}
                    onChange={(e) => setRIntervalDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">First Run At</label>
                  <input
                    type="datetime-local"
                    value={rNextRunAt}
                    onChange={(e) => setRNextRunAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Default Owner</label>
                  <select
                    value={rOwnerId}
                    onChange={(e) => setROwnerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  >
                    <option value="">Assign to me (default)</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRecModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRec}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  {savingRec ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Notes, Completion & Admin Review Modal */}
      {activeTask && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/70 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white truncate">
                  {modalMode === 'REVIEW' ? 'Review Task Submission' : 'Task Notes & Completion'}
                </h3>
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  {activeTask.title}
                  {activeTask.assignedToName ? ` · Owner: ${activeTask.assignedToName}` : ''}
                </p>
              </div>
              <button
                onClick={() => setActiveTask(null)}
                className="text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Existing Notes & Timeline */}
            <div className="max-h-52 overflow-y-auto space-y-2 rounded-xl bg-slate-950/60 border border-slate-800 p-3">
              {activeTask.activities.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">No notes recorded yet.</p>
              ) : (
                activeTask.activities.map((act) => (
                  <div key={act.id} className="text-xs border-b border-slate-800/70 last:border-0 pb-2 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-cyan-400">
                        {act.actorName || 'System'} · {act.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(act.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {act.details && <p className="text-slate-300 mt-0.5">{act.details}</p>}
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-400">
                {modalMode === 'REVIEW' ? 'Admin Review Comment (optional)' : 'Work Notes / Resolution'}
              </label>
              <textarea
                rows={3}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder={
                  modalMode === 'REVIEW'
                    ? 'Add approval note or feedback if sending back...'
                    : 'Write what was completed or add a progress update...'
                }
                className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => setActiveTask(null)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 cursor-pointer"
              >
                Close
              </button>

              {modalMode === 'REVIEW' && canReview ? (
                <>
                  {activeTask.status === 'REVIEW' && (
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={async () => {
                        const ok = await patchTask(
                          activeTask.id,
                          { status: 'IN_PROGRESS', note: noteInput.trim() || undefined },
                          'Returned task to In Progress',
                        );
                        if (ok) setActiveTask(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Send Back
                    </button>
                  )}
                  {activeTask.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={async () => {
                        const ok = await patchTask(
                          activeTask.id,
                          { status: 'COMPLETED', note: noteInput.trim() || undefined },
                          'Approved and completed',
                        );
                        if (ok) setActiveTask(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Approve &amp; Complete
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submittingAction || !noteInput.trim()}
                    onClick={async () => {
                      const ok = await patchTask(
                        activeTask.id,
                        { note: noteInput.trim() },
                        'Note added to task',
                      );
                      if (ok) setActiveTask(null);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40"
                  >
                    Save Note Only
                  </button>
                  {activeTask.status !== 'COMPLETED' && activeTask.status !== 'REVIEW' && (
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={async () => {
                        const targetStatus = canReview ? 'COMPLETED' : 'REVIEW';
                        const msg = canReview
                          ? 'Task marked completed'
                          : 'Submitted for Master Admin review';
                        const ok = await patchTask(
                          activeTask.id,
                          { status: targetStatus, note: noteInput.trim() || undefined },
                          msg,
                        );
                        if (ok) setActiveTask(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {canReview ? 'Mark Completed' : 'Submit for Review'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
