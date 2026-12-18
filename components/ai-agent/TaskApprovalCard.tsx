'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Loader2,
  Phone,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { EmployeeOwnerOption } from '@/lib/ai-agent/task-parser';
import type { ProposedActionItem } from '@/lib/ai-agent/types';
import {
  computeChecklistStats,
  type AiExecutionStatus,
  type AiTaskOption,
  type ChecklistItem,
} from '@/lib/tasks/task-utils';

interface TaskApprovalCardProps {
  threadId: string | null;
  messageId: string;
  action: ProposedActionItem;
  employees: EmployeeOwnerOption[];
  onUpdated: (updatedAction: ProposedActionItem) => void;
}

const EXEC_STATUS_UI: Record<
  AiExecutionStatus,
  { wrap: string; label: string }
> = {
  PENDING_APPROVAL: {
    wrap: 'bg-transparent ring-0 px-0 text-amber-800 sm:bg-amber-50 sm:ring-1 sm:ring-amber-200',
    label: 'Pending Approval',
  },
  APPROVED: {
    wrap: 'bg-transparent ring-0 px-0 text-blue-800 sm:bg-blue-50 sm:ring-1 sm:ring-blue-200',
    label: 'Approved',
  },
  RUNNING: {
    wrap: 'bg-transparent ring-0 px-0 text-indigo-800 sm:bg-indigo-50 sm:ring-1 sm:ring-indigo-200',
    label: 'Running',
  },
  DONE: {
    wrap: 'bg-transparent ring-0 px-0 text-emerald-800 sm:bg-emerald-50 sm:ring-1 sm:ring-emerald-200',
    label: 'Done',
  },
  FAILED: {
    wrap: 'bg-transparent ring-0 px-0 text-red-800 sm:bg-red-50 sm:ring-1 sm:ring-red-200',
    label: 'Failed',
  },
  REJECTED: {
    wrap: 'bg-transparent ring-0 px-0 text-slate-700 sm:bg-slate-100 sm:ring-1 sm:ring-slate-200',
    label: 'Rejected',
  },
};

function isoToDatetimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function datetimeLocalToIso(val: string): string | null {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default function TaskApprovalCard({
  threadId,
  messageId,
  action,
  employees,
  onUpdated,
}: TaskApprovalCardProps) {
  const payload = (action.payloadPreview || {}) as Record<string, any>;
  const taskId = action.executedTask?.id || null;

  const [title, setTitle] = useState(String(payload.title || 'Follow up task'));
  const [assignedToId, setAssignedToId] = useState(String(payload.assignedToId || ''));
  const [priority, setPriority] = useState(String(payload.priority || 'MEDIUM').toUpperCase());
  const [dueLocal, setDueLocal] = useState(isoToDatetimeLocal(payload.dueAt));
  const [description, setDescription] = useState(String(payload.description || ''));
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);

  const [liveChecklist, setLiveChecklist] = useState<ChecklistItem[]>(
    Array.isArray(payload.checklist) ? payload.checklist : [],
  );
  const [liveExecStatus, setLiveExecStatus] = useState<AiExecutionStatus>(
    action.status === 'APPROVED'
      ? 'DONE'
      : action.status === 'REJECTED'
      ? 'REJECTED'
      : 'PENDING_APPROVAL',
  );
  const [liveSelectedOption, setLiveSelectedOption] = useState<string | null>(
    payload.selectedOption || null,
  );
  const [liveResultMessage, setLiveResultMessage] = useState<string | null>(null);
  const [liveApprovedBy, setLiveApprovedBy] = useState<string | null>(null);
  const [liveApprovedFrom, setLiveApprovedFrom] = useState<string | null>(null);

  const planSteps: string[] = Array.isArray(payload.planSteps) ? payload.planSteps : [];
  const options: AiTaskOption[] = Array.isArray(payload.options) ? payload.options : [];

  useEffect(() => {
    if (!employees.length) return;
    const hasExactId = employees.some((e) => e.id === assignedToId);
    if (hasExactId) return;
    const targetName = String(payload.assignedToName || '').trim().toLowerCase();
    if (!targetName) return;
    const byName = employees.find((e) => e.name.toLowerCase() === targetName);
    if (byName) setAssignedToId(byName.id);
  }, [employees, assignedToId, payload.assignedToName]);

  // Real-time two-way sync with /tasks every 3s when taskId exists
  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;

    const syncFromTask = async () => {
      try {
        const res = await fetch(`/api/tasks/${taskId}`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const t = json?.task;
        if (!t || cancelled) return;

        if (Array.isArray(t.checklist)) setLiveChecklist(t.checklist);
        if (t.title) setTitle(t.title);
        if (t.priority) setPriority(t.priority);
        if (t.assignedToId) setAssignedToId(t.assignedToId);

        const meta = t.aiMeta || {};
        if (meta.executionStatus) setLiveExecStatus(meta.executionStatus);
        if (meta.selectedOption !== undefined) setLiveSelectedOption(meta.selectedOption);
        if (meta.resultMessage) setLiveResultMessage(meta.resultMessage);
        if (meta.approvedBy) setLiveApprovedBy(meta.approvedBy);
        if (meta.approvedFrom) setLiveApprovedFrom(meta.approvedFrom);

        if (
          (meta.executionStatus === 'DONE' || meta.executionStatus === 'APPROVED') &&
          action.status !== 'APPROVED'
        ) {
          onUpdated({
            ...action,
            status: 'APPROVED',
            decidedAt: meta.approvedAt || new Date().toISOString(),
            decidedBy: meta.approvedBy || undefined,
          });
        } else if (meta.executionStatus === 'REJECTED' && action.status !== 'REJECTED') {
          onUpdated({
            ...action,
            status: 'REJECTED',
            decidedAt: meta.rejectedAt || new Date().toISOString(),
            decidedBy: meta.rejectedBy || undefined,
          });
        }
      } catch {
        // Silent background sync
      }
    };

    syncFromTask();
    const interval = setInterval(syncFromTask, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [taskId]);

  const isLocked =
    liveExecStatus === 'DONE' ||
    liveExecStatus === 'APPROVED' ||
    liveExecStatus === 'REJECTED' ||
    liveExecStatus === 'RUNNING';

  const handleSelectOption = async (optLabel: string) => {
    if (isLocked) return;
    setLiveSelectedOption(optLabel);
    if (taskId) {
      try {
        await fetch(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            aiDecision: 'SELECT_OPTION',
            selectedOption: optLabel,
            source: 'Chat',
          }),
        });
      } catch {
        // Non-fatal
      }
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (submitting || isLocked) return;
    if (decision === 'approve' && !title.trim()) {
      toast.error('Task title is required');
      return;
    }

    const matchedOwner = employees.find((e) => e.id === assignedToId);
    const resolvedOwnerName = matchedOwner?.name || String(payload.assignedToName || '');

    setSubmitting(decision);
    if (decision === 'approve') setLiveExecStatus('RUNNING');

    try {
      if (taskId) {
        const res = await fetch(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: title.trim(),
            priority,
            dueAt: datetimeLocalToIso(dueLocal),
            assignedToId: matchedOwner?.id || assignedToId || undefined,
            aiDecision: decision === 'approve' ? 'APPROVE' : 'REJECT',
            source: 'Chat',
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Failed to ${decision} task`);
        }

        const updatedTask = json.task;
        if (Array.isArray(updatedTask?.checklist)) setLiveChecklist(updatedTask.checklist);
        const meta = updatedTask?.aiMeta || {};
        setLiveExecStatus(
          meta.executionStatus || (decision === 'approve' ? 'DONE' : 'REJECTED'),
        );
        setLiveResultMessage(meta.resultMessage || null);
        setLiveApprovedBy(meta.approvedBy || null);
        setLiveApprovedFrom(meta.approvedFrom || 'Chat');
        setEditing(false);

        toast.success(
          decision === 'approve'
            ? meta.resultMessage || 'Approved & executed'
            : 'Task rejected',
        );

        onUpdated({
          ...action,
          status: decision === 'approve' ? 'APPROVED' : 'REJECTED',
          decidedAt: new Date().toISOString(),
          executedTask: updatedTask
            ? {
                id: updatedTask.id,
                title: updatedTask.title,
                status: updatedTask.status,
                priority: updatedTask.priority,
                assignedToName: updatedTask.assignedToName,
                dueAt: updatedTask.dueAt || null,
              }
            : action.executedTask,
        });
        return;
      }

      // Fallback for legacy threads without pre-created taskId
      const res = await fetch('/api/ai-agent/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId,
          messageId,
          actionId: action.id,
          decision,
          taskPayload: {
            title: title.trim(),
            description: description.trim() || null,
            priority,
            dueAt: datetimeLocalToIso(dueLocal),
            assignedToId: matchedOwner?.id || assignedToId || null,
            assignedToName: resolvedOwnerName || null,
            relatedPhone: payload.relatedPhone || null,
            relatedEnquiryId: payload.relatedEnquiryId || null,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to ${decision} task`);
      }

      setLiveExecStatus(decision === 'approve' ? 'DONE' : 'REJECTED');
      toast.success(decision === 'approve' ? 'Task created & approved' : 'Task rejected');
      onUpdated({
        ...action,
        status: decision === 'approve' ? 'APPROVED' : 'REJECTED',
        decidedAt: new Date().toISOString(),
        executedTask: json.task
          ? {
              id: json.task.id,
              title: json.task.title,
              status: json.task.status,
              priority: json.task.priority,
              assignedToName: json.task.assignedToName,
              dueAt: json.task.dueAt || null,
            }
          : undefined,
      });
    } catch (err) {
      setLiveExecStatus('FAILED');
      toast.error(err instanceof Error ? err.message : 'Approval request failed');
    } finally {
      setSubmitting(null);
    }
  };

  const execBadge = EXEC_STATUS_UI[liveExecStatus] || EXEC_STATUS_UI.PENDING_APPROVAL;
  const stats = computeChecklistStats(liveChecklist);

  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm space-y-3 text-xs">
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
          <Bot className="w-4 h-4 text-indigo-600" />
          <span>{title}</span>
          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-800">
            Created by AI Agent
          </span>
        </span>

        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${execBadge.wrap}`}>
          {execBadge.label}
        </span>
      </div>

      {/* Summary Badges: Priority, Owner, Lead */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
          {priority}
        </span>
        <span className="inline-flex items-center gap-1 font-medium text-slate-800">
          <UserCheck className="w-3.5 h-3.5 text-slate-500" />
          {employees.find((e) => e.id === assignedToId)?.name ||
            payload.assignedToName ||
            'Unassigned'}
        </span>
        {(payload.matchedLeadName || payload.relatedPhone) && (
          <span className="inline-flex items-center gap-1 text-slate-600">
            <Phone className="w-3 h-3 text-slate-500" />
            {payload.matchedLeadName || 'Lead'}
            {payload.relatedPhone ? ` · ${payload.relatedPhone}` : ''}
          </span>
        )}
      </div>

      {/* Editable Fields when Edit is toggled */}
      {editing && !isLocked && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
              Task Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-8 rounded-lg px-2.5 text-xs bg-white border border-slate-300 text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
              Owner
            </label>
            <select
              value={assignedToId}
              onChange={(e) => setAssignedToId(e.target.value)}
              className="w-full h-8 rounded-lg px-2 text-xs bg-white border border-slate-300 text-slate-900"
            >
              <option value="">Assign Owner...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
              Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="w-full h-8 rounded-lg px-2 text-xs bg-white border border-slate-300 text-slate-900"
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
              Due Date
            </label>
            <div className="relative flex items-center">
              <CalendarClock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className="w-full h-8 rounded-lg pl-8 pr-2 text-xs bg-white border border-slate-300 text-slate-900"
              />
            </div>
          </div>
        </div>
      )}

      {/* Short Plan (Steps) */}
      {planSteps.length > 0 && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
            Execution Plan
          </p>
          <ol className="list-decimal list-inside space-y-0.5 text-xs text-slate-700">
            {planSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      )}

      {/* Tappable Options (e.g. Email Templates) */}
      {options.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
            Select Template / Option
          </p>
          <div className="flex flex-wrap gap-1.5">
            {options.map((opt) => {
              const active = liveSelectedOption === opt.label || liveSelectedOption === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => handleSelectOption(opt.label)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  } disabled:opacity-60`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Synced Checklist */}
      {liveChecklist.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1">
              <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
              Checklist ({stats.done}/{stats.total})
            </span>
            <span>{stats.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                stats.done === stats.total ? 'bg-emerald-600' : 'bg-indigo-600'
              }`}
              style={{ width: `${stats.percent}%` }}
            />
          </div>
          <ul className="space-y-1 pt-1">
            {liveChecklist.map((item) => (
              <li
                key={item.id}
                className={`flex items-center gap-2 text-xs ${
                  item.done ? 'line-through text-slate-400' : 'text-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    item.done ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                />
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Result & Footer Actions */}
      {isLocked ? (
        <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
          <div className="text-[11px] text-slate-700">
            {liveResultMessage && <p className="font-semibold text-emerald-700">{liveResultMessage}</p>}
            {liveApprovedBy && (
              <p className="text-slate-500">
                Approved by {liveApprovedBy}
                {liveApprovedFrom ? ` via ${liveApprovedFrom}` : ''}
              </p>
            )}
          </div>
          <Link
            href="/tasks"
            style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold hover:opacity-90 transition"
          >
            <span>View in Tasks</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-100">
          <Link
            href="/tasks"
            className="text-[11px] font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1"
          >
            Open in Tasks
            <ArrowUpRight className="w-3 h-3" />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => setEditing((v) => !v)}
              className="h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              {editing ? 'Done' : 'Edit'}
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleDecision('reject')}
              className="h-8 px-3 rounded-lg text-[11px] font-semibold bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 cursor-pointer disabled:opacity-50"
            >
              {submitting === 'reject' ? 'Rejecting...' : 'Reject'}
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleDecision('approve')}
              style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
              className="h-8 px-3.5 rounded-lg text-[11px] font-semibold hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {submitting === 'approve' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>{submitting === 'approve' ? 'Running...' : 'Approve'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
