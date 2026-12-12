'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Mail,
  User,
  X,
} from 'lucide-react';

interface TaskTimelineModalProps {
  taskId: string | null;
  onClose: () => void;
  onGenerateDraft?: (taskIds: string[]) => void;
  isAdmin?: boolean;
}

export default function TaskTimelineModal({
  taskId,
  onClose,
  onGenerateDraft,
  isAdmin,
}: TaskTimelineModalProps) {
  const [loading, setLoading] = useState(false);
  const [task, setTask] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!taskId) {
      setTask(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/email-agent/tasks/${encodeURIComponent(taskId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (!data.success) {
          setError(data.error || 'Failed to load task history');
        } else {
          setTask(data.task);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message || 'Network error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  useEffect(() => {
    if (!taskId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [taskId, onClose]);

  if (!taskId) return null;

  const fmt = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full md:w-[560px] lg:w-[640px] h-full bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900">
          <div className="min-w-0">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-600 dark:text-cyan-400">
              {task?.taskCode || 'Task Timeline'}
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {task?.title || 'Loading task history...'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border crisp-border bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
            aria-label="Close timeline"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
              <span>Loading historical timeline...</span>
            </div>
          ) : error ? (
            <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">
              {error}
            </div>
          ) : task ? (
            <>
              {/* Task Metadata Grid */}
              <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl border crisp-card-border bg-slate-50/70 dark:bg-slate-900/50">
                <div>
                  <span className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    <User className="w-3 h-3" /> Assigned To
                  </span>
                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {task.assignedToName}
                    {task.assignedToEmail ? ` (${task.assignedToEmail})` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Current Status
                  </span>
                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {task.currentStatus}
                    {task.isDisappeared && ' • Disappeared'}
                    {task.isOverdue && ' • Overdue'}
                    {task.isStagnant && ' • Stagnant'}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> Allocated Date
                  </span>
                  <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                    {fmt(task.allocationDate)}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> Expected Deadline
                  </span>
                  <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                    {fmt(task.expectedDeadline)}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] text-slate-500">Last Reported</span>
                  <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                    {fmt(task.lastReportedDate)}
                  </p>
                </div>
                <div>
                  <span className="text-[10.5px] text-slate-500">Carry Forwards / Missing</span>
                  <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                    {task.carryForwardCount} carry-forward(s) • {task.missingReportsCount} missing report(s)
                  </p>
                </div>
              </div>

              {task.description && (
                <div className="space-y-1">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Task Details (From Email)
                  </h4>
                  <p className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 leading-relaxed">
                    {task.description}
                  </p>
                </div>
              )}

              {task.completionEvidence && (
                <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Completion Evidence</p>
                    <p className="mt-0.5">{task.completionEvidence}</p>
                  </div>
                </div>
              )}

              {/* Historical State Transitions */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Multi-Day Status Timeline ({task.history?.length || 0})
                </h4>
                <div className="space-y-2">
                  {(task.history || []).map((h: any) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[11px] text-slate-900 dark:text-white">
                          {h.changeType.replace(/_/g, ' ')} ({h.reportedStatus})
                        </span>
                        <span className="text-[10.5px] text-slate-500">{fmt(h.reportDate)}</span>
                      </div>
                      {h.note && <p className="text-slate-600 dark:text-slate-400">{h.note}</p>}
                      {h.evidenceSnippet && (
                        <blockquote className="text-[11px] text-slate-500 italic border-l-2 border-slate-300 pl-2">
                          "{h.evidenceSnippet}"
                        </blockquote>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Linked Outlook Source Emails */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" />
                  Source Outlook Emails ({task.emailRefs?.length || 0})
                </h4>
                <div className="space-y-2">
                  {(task.emailRefs || []).map((ref: any) => (
                    <div
                      key={ref.id}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white truncate">
                          {ref.processedEmail?.subject}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0">
                          {ref.relationRole}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        Folder: {ref.processedEmail?.folderName} • From:{' '}
                        {ref.processedEmail?.senderName || ref.processedEmail?.senderEmail} •{' '}
                        {fmt(ref.processedEmail?.receivedAt)}
                      </div>
                      {ref.excerpt && (
                        <p className="text-[11px] text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 p-2 rounded border border-slate-200">
                          {ref.excerpt}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>

        {isAdmin && task && task.currentStatus !== 'COMPLETED' && onGenerateDraft && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                onGenerateDraft([task.id]);
                onClose();
              }}
              className="px-3 py-1.5 rounded-lg bg-[#171717] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Generate Follow-Up Email Draft
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
