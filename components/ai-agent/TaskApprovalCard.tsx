'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Phone,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { EmployeeOwnerOption } from '@/lib/ai-agent/task-parser';
import type { ProposedActionItem } from '@/lib/ai-agent/types';

interface TaskApprovalCardProps {
  threadId: string | null;
  messageId: string;
  action: ProposedActionItem;
  employees: EmployeeOwnerOption[];
  onUpdated: (updatedAction: ProposedActionItem) => void;
}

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

  const [title, setTitle] = useState(String(payload.title || 'Follow up task'));
  const [assignedToId, setAssignedToId] = useState(String(payload.assignedToId || ''));
  const [priority, setPriority] = useState(String(payload.priority || 'MEDIUM').toUpperCase());
  const [dueLocal, setDueLocal] = useState(isoToDatetimeLocal(payload.dueAt));
  const [description, setDescription] = useState(String(payload.description || ''));
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);

  useEffect(() => {
    if (!employees.length) return;
    const hasExactId = employees.some((e) => e.id === assignedToId);
    if (hasExactId) return;
    const targetName = String(payload.assignedToName || '').trim().toLowerCase();
    if (!targetName) return;
    const byName = employees.find((e) => e.name.toLowerCase() === targetName);
    if (byName) {
      setAssignedToId(byName.id);
    }
  }, [employees, assignedToId, payload.assignedToName]);

  const isLocked = action.status === 'APPROVED' || action.status === 'REJECTED';

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (submitting || isLocked) return;
    if (decision === 'approve' && !title.trim()) {
      toast.error('Task title is required');
      return;
    }

    const matchedOwner = employees.find((e) => e.id === assignedToId);
    const resolvedOwnerName = matchedOwner?.name || String(payload.assignedToName || '');

    setSubmitting(decision);
    try {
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

      if (decision === 'approve') {
        toast.success(json.message || 'Task created on combined Tasks dashboard');
        onUpdated({
          ...action,
          status: 'APPROVED',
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
      } else {
        toast.info('Task draft rejected — no CRM changes made');
        onUpdated({
          ...action,
          status: 'REJECTED',
          decidedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval request failed');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      className={`p-3.5 rounded-xl border space-y-3 text-xs transition-colors ${
        action.status === 'APPROVED'
          ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700/50'
          : action.status === 'REJECTED'
            ? 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-75'
            : 'bg-amber-50/60 dark:bg-slate-900/80 border-amber-300/80 dark:border-amber-500/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
          {action.status === 'APPROVED' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          ) : action.status === 'REJECTED' ? (
            <XCircle className="w-4 h-4 text-slate-500" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          )}
          <span>Task Copilot — 1-Click Approval</span>
        </span>

        {action.status === 'APPROVED' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
            Created on /tasks
          </span>
        ) : action.status === 'REJECTED' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
            Cancelled
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
            Awaiting Approval · interrupt()
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="sm:col-span-2">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Task Title
          </label>
          <input
            type="text"
            value={title}
            disabled={isLocked}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full h-9 rounded-lg px-2.5 text-xs font-semibold bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Assign To (Owner)
          </label>
          <div className="relative">
            <select
              value={assignedToId}
              disabled={isLocked}
              onChange={(e) => setAssignedToId(e.target.value)}
              className="w-full h-9 rounded-lg px-2.5 text-xs font-semibold bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
            >
              <option value="">Assign Owner...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                  {emp.assignedCourse ? ` (${emp.assignedCourse})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Priority
          </label>
          <select
            value={priority}
            disabled={isLocked}
            onChange={(e) => setPriority(e.target.value)}
            className="w-full h-9 rounded-lg px-2.5 text-xs font-semibold bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
          >
            <option value="LOW">LOW</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="HIGH">HIGH</option>
            <option value="URGENT">URGENT</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Due Date & Time
          </label>
          <div className="relative flex items-center">
            <CalendarClock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <input
              type="datetime-local"
              value={dueLocal}
              disabled={isLocked}
              onChange={(e) => setDueLocal(e.target.value)}
              className="w-full h-9 rounded-lg pl-8 pr-2 text-xs bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
            />
          </div>
        </div>

        <div className="flex items-end">
          {(payload.matchedLeadName || payload.relatedPhone) ? (
            <div className="w-full h-9 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 truncate">
              <Phone className="w-3 h-3 text-indigo-600 dark:text-cyan-400 shrink-0" />
              <span className="truncate">
                Lead: {payload.matchedLeadName || 'CRM Contact'}
                {payload.relatedPhone ? ` · ${payload.relatedPhone}` : ''}
              </span>
            </div>
          ) : (
            <div className="w-full h-9 px-2.5 rounded-lg bg-slate-100/60 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <UserCheck className="w-3 h-3 shrink-0" />
              <span>Combined & Owner /tasks Sync</span>
            </div>
          )}
        </div>

        <div className="sm:col-span-2">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Notes / Instructions
          </label>
          <textarea
            rows={2}
            value={description}
            disabled={isLocked}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg p-2 text-xs bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
          />
        </div>
      </div>

      {action.status === 'APPROVED' ? (
        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Live in CRM · Assigned to {action.executedTask?.assignedToName || employees.find((e) => e.id === assignedToId)?.name || 'Team'}
          </span>
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition"
          >
            <span>Open Combined Tasks Dashboard</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : action.status === 'AWAITING_APPROVAL' ? (
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleDecision('reject')}
            className="h-8 px-3 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 cursor-pointer disabled:opacity-50"
          >
            {submitting === 'reject' ? 'Cancelling...' : 'Reject'}
          </button>
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleDecision('approve')}
            className="h-8 px-3.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            {submitting === 'approve' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>{submitting === 'approve' ? 'Creating Task...' : 'Approve & Create Task'}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
