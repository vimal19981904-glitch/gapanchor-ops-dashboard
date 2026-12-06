'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Trash2,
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
  assignedToName: string | null;
  nextRunAt: string;
  lastRunAt: string | null;
  isActive: boolean;
  _count: { tasks: number };
}

const PRIORITY_STYLE: Record<string, string> = {
  LOW: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  MEDIUM: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  HIGH: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  URGENT: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
};

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  IN_PROGRESS: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  OVERDUE: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
  COMPLETED: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  EXPIRED: 'bg-slate-800 text-slate-400 border-slate-700',
  CANCELLED: 'bg-slate-800 text-slate-500 border-slate-700',
};

export default function TasksPage() {
  const [tab, setTab] = useState<'TASKS' | 'RECURRENCES'>('TASKS');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [summary, setSummary] = useState({
    OPEN: 0,
    IN_PROGRESS: 0,
    OVERDUE: 0,
    COMPLETED: 0,
    EXPIRED: 0,
  });
  const [recurrences, setRecurrences] = useState<RecurrenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningHousekeeping, setRunningHousekeeping] = useState(false);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Task Modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [tDueAt, setTDueAt] = useState('');
  const [tExpiresAt, setTExpiresAt] = useState('');
  const [tAssignee, setTAssignee] = useState('');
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
  const [rAssignee, setRAssignee] = useState('');
  const [savingRec, setSavingRec] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (priorityFilter !== 'ALL') params.set('priority', priorityFilter);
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
      }
      if (rJson.success) {
        setRecurrences(rJson.recurrences || []);
      }
    } catch {
      toast.error('Failed to load tasks & recurrences');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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

  const updateTaskStatus = async (id: string, status: string) => {
    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Update failed');
        return;
      }
      toast.success(`Task marked ${status}`);
      await loadAll();
    } catch {
      toast.error('Failed to update task');
    }
  };

  const deleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast.success('Task deleted');
        await loadAll();
      }
    } catch {
      toast.error('Delete failed');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTask(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: tTitle,
          description: tDesc,
          priority: tPriority,
          dueAt: tDueAt ? new Date(tDueAt).toISOString() : null,
          expiresAt: tExpiresAt ? new Date(tExpiresAt).toISOString() : null,
          assignedToName: tAssignee || undefined,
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
          assignedToName: rAssignee || undefined,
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
                  Tasks, Escalations & Recurrences
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-400">
                  Automatic overdue priority escalation, deadline expiry, and recurring follow-up rules
                </p>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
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
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 text-white shadow-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Task
            </button>
            <div className="hidden sm:block shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-indigo-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Open</span>
            <p className="text-2xl font-black text-indigo-400 mt-1">{summary.OPEN}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-cyan-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">In Progress</span>
            <p className="text-2xl font-black text-cyan-400 mt-1">{summary.IN_PROGRESS}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-rose-500/25">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Overdue / Escalated</span>
            <p className="text-2xl font-black text-rose-400 mt-1">{summary.OVERDUE}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-emerald-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Completed</span>
            <p className="text-2xl font-black text-emerald-400 mt-1">{summary.COMPLETED}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Expired</span>
            <p className="text-2xl font-black text-slate-400 mt-1">{summary.EXPIRED}</p>
          </div>
        </div>

        {/* Sub-view Switcher */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-slate-900/70 p-1 rounded-xl border border-slate-800">
            <button
              onClick={() => setTab('TASKS')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                tab === 'TASKS' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Tasks Queue ({tasks.length})
            </button>
            <button
              onClick={() => setTab('RECURRENCES')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                tab === 'RECURRENCES'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Recurrence Rules ({recurrences.length})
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
                placeholder="Search title, assignee, phone..."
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
              </div>
            </div>

            {tasks.length === 0 ? (
              <div className="p-12 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
                <Clock className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-bold text-white">No tasks found</p>
                <p className="text-xs text-slate-400">
                  Create tasks with due dates and expiration deadlines, or define a recurring follow-up rule.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white">{task.title}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            PRIORITY_STYLE[task.priority]
                          }`}
                        >
                          {task.priority}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            STATUS_STYLE[task.status] || STATUS_STYLE.OPEN
                          }`}
                        >
                          {task.status}
                        </span>
                        {task.recurrence && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                            <Repeat className="w-3 h-3" /> {task.recurrence.frequency}
                          </span>
                        )}
                      </div>

                      {task.description && (
                        <p className="text-xs text-slate-300">{task.description}</p>
                      )}

                      <div className="flex items-center gap-4 text-[11px] text-slate-400 flex-wrap">
                        {task.assignedToName && <span>Owner: {task.assignedToName}</span>}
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

                      {task.activities[0] && (
                        <p className="text-[11px] text-slate-500">
                          Activity: <strong>{task.activities[0].action}</strong>
                          {task.activities[0].details ? ` — ${task.activities[0].details}` : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {task.status !== 'IN_PROGRESS' && task.status !== 'COMPLETED' && (
                        <button
                          onClick={() => void updateTaskStatus(task.id, 'IN_PROGRESS')}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 cursor-pointer"
                        >
                          Start
                        </button>
                      )}
                      {task.status !== 'COMPLETED' && (
                        <button
                          onClick={() => void updateTaskStatus(task.id, 'COMPLETED')}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Complete
                        </button>
                      )}
                      <button
                        onClick={() => void deleteTask(task.id)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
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
              recurrences.map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{rec.title}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                        {rec.frequency === 'CUSTOM_DAYS'
                          ? `Every ${rec.intervalDays ?? 1} day(s)`
                          : rec.frequency}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          PRIORITY_STYLE[rec.priority]
                        }`}
                      >
                        {rec.priority}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          rec.isActive
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {rec.isActive ? 'ACTIVE' : 'PAUSED'}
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
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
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
                  <label className="block text-[11px] text-slate-400 mb-1">Assignee Name</label>
                  <input
                    type="text"
                    value={tAssignee}
                    onChange={(e) => setTAssignee(e.target.value)}
                    placeholder="Optional owner"
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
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
                  <input
                    type="text"
                    value={rAssignee}
                    onChange={(e) => setRAssignee(e.target.value)}
                    placeholder="Optional owner"
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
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
    </div>
  );
}
