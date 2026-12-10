'use client';

import React, { useEffect, useState } from 'react';
import {
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Mail,
  Phone,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  computeChecklistStats,
  type ChecklistItem,
} from '@/lib/tasks/task-utils';
import ChecklistEditor from './ChecklistEditor';
import ConfettiPulse from './ConfettiPulse';
import {
  AI_EXEC_TEXT,
  getWorkNotesCount,
  PRIORITY_TEXT,
  STATUS_TEXT,
  type TaskItem,
} from './TaskCard';

export interface EmployeeOption {
  id: string;
  name: string;
  email: string;
  role: string;
  assignedCourse: string | null;
}

interface TaskDetailDrawerProps {
  task: TaskItem | null;
  open: boolean;
  canReview: boolean;
  isDemo: boolean;
  employees: EmployeeOption[];
  onClose: () => void;
  onTaskUpdated: (updated: TaskItem) => void;
  onDelete: (id: string) => void;
}

export default function TaskDetailDrawer({
  task,
  open,
  canReview,
  isDemo,
  employees,
  onClose,
  onTaskUpdated,
  onDelete,
}: TaskDetailDrawerProps) {
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [editOwnerId, setEditOwnerId] = useState('');
  const [autoCompleteOnAllDone, setAutoCompleteOnAllDone] = useState(false);
  const [editingChecklist, setEditingChecklist] = useState(false);

  useEffect(() => {
    if (task) {
      setEditTitle(task.title);
      setEditPriority(task.priority);
      setEditOwnerId(task.assignedToId || '');
      setEditing(false);
      setEditingChecklist(false);
      setNoteDraft('');
    }
  }, [task?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !task) return null;

  const statusStyle = STATUS_TEXT[task.status] || STATUS_TEXT.OPEN;
  const priorityStyle = PRIORITY_TEXT[task.priority] || PRIORITY_TEXT.MEDIUM;
  const parsed = task.parsedMeta;
  const aiMeta = task.aiMeta;
  const execText = aiMeta?.executionStatus ? AI_EXEC_TEXT[aiMeta.executionStatus] : null;
  const checklist = task.checklist || [];
  const stats = computeChecklistStats(checklist);
  const allDone = stats.total > 0 && stats.done === stats.total;
  const isApprovalTask = Boolean(aiMeta?.createdByAiAgent || parsed?.kind === 'APPROVAL');
  const isAiPending =
    isApprovalTask &&
    (!aiMeta?.executionStatus || aiMeta.executionStatus === 'PENDING_APPROVAL') &&
    task.status !== 'COMPLETED' &&
    task.status !== 'CANCELLED';

  const patchTask = async (payload: Record<string, unknown>, successMsg?: string) => {
    if (isDemo) {
      toast.info('Demo mode is read-only');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to update task');
      }
      onTaskUpdated(json.task);
      if (successMsg) toast.success(successMsg);
    } catch (err: any) {
      toast.error(err?.message || 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleChecklistItem = async (itemId: string) => {
    const nextChecklist: ChecklistItem[] = checklist.map((i) =>
      i.id === itemId ? { ...i, done: !i.done } : i,
    );
    await patchTask({
      checklist: nextChecklist,
      autoCompleteOnAllDone: canReview && autoCompleteOnAllDone,
    });
  };

  const handleSaveChecklistEdit = async (nextChecklist: ChecklistItem[]) => {
    await patchTask({ checklist: nextChecklist }, 'Checklist updated');
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = noteDraft.trim();
    if (!note) return;
    await patchTask({ note }, 'Note added');
    setNoteDraft('');
  };

  const handleSaveEdits = async () => {
    if (!editTitle.trim()) {
      toast.error('Title is required');
      return;
    }
    await patchTask(
      {
        title: editTitle.trim(),
        priority: editPriority,
        ...(canReview && editOwnerId ? { assignedToId: editOwnerId } : {}),
      },
      'Task updated',
    );
    setEditing(false);
  };

  const workNotes = (task.activities || []).filter((a) =>
    ['NOTE', 'SUBMITTED_FOR_REVIEW', 'APPROVED_COMPLETED', 'RETURNED_FOR_REWORK'].includes(
      a.action,
    ),
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel: full-screen on mobile, ~50% width on desktop */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={task.title}
        className="relative z-10 flex h-full w-full md:w-[50vw] md:max-w-3xl flex-col bg-white shadow-2xl border-l border-slate-200 animate-in slide-in-from-right duration-200"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-2">
            {editing ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-base font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as any)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                  {canReview && (
                    <select
                      value={editOwnerId}
                      onChange={(e) => setEditOwnerId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      <option value="">Keep current owner</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveEdits}
                    style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold hover:opacity-90"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="text-xs font-semibold tracking-wide"
                    style={{ color: statusStyle.color }}
                  >
                    {statusStyle.label}
                  </span>
                  <span
                    className="text-xs font-medium"
                    style={{ color: priorityStyle.color }}
                  >
                    · {priorityStyle.label}
                  </span>
                  {parsed?.category && (
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                      · {parsed.category}
                    </span>
                  )}
                  {parsed?.source && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4338CA]">
                      {aiMeta?.createdByAiAgent ? (
                        <Bot className="h-3 w-3" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      {parsed.source}
                    </span>
                  )}
                  {execText && (
                    <span
                      className="text-[11px] font-semibold"
                      style={{ color: execText.color }}
                    >
                      · {execText.label}
                    </span>
                  )}
                </div>

                <h2 className="text-lg font-semibold text-[#171717] leading-snug">{task.title}</h2>
              </>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                {task.assignedToName || 'Unassigned'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                {task.dueAt
                  ? `Due ${new Date(task.dueAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'No due date'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isDemo && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
                title="Edit task"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
              aria-label="Close drawer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Parsed Details Section (never raw JSON, never callbackUrl/signatures) */}
          {(parsed?.isStructured || parsed?.plainDescription) && (
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Task Details
              </h3>

              {parsed?.isStructured ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  {parsed.customerName && (
                    <div>
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Customer
                      </span>
                      <span className="font-semibold text-slate-900">{parsed.customerName}</span>
                    </div>
                  )}
                  {parsed.email && (
                    <div>
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Email
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-slate-800 break-all">
                        <Mail className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        {parsed.email}
                      </span>
                    </div>
                  )}
                  {parsed.phone && (
                    <div>
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Phone
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-slate-800">
                        <Phone className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        {parsed.phone}
                      </span>
                    </div>
                  )}
                  {parsed.course && (
                    <div>
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Course / Program
                      </span>
                      <span className="font-medium text-slate-900">{parsed.course}</span>
                    </div>
                  )}
                  {parsed.department && (
                    <div>
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Department
                      </span>
                      <span className="text-slate-800">{parsed.department}</span>
                    </div>
                  )}
                  {parsed.emailSubject && (
                    <div className="sm:col-span-2">
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Subject
                      </span>
                      <span className="text-slate-800">{parsed.emailSubject}</span>
                    </div>
                  )}
                  {parsed.details && (
                    <div className="sm:col-span-2">
                      <span className="block text-[11px] font-semibold uppercase text-slate-500">
                        Summary
                      </span>
                      <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                        {parsed.details}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                  {parsed.plainDescription}
                </p>
              )}
            </section>
          )}

          {/* AI Agent / Approval Controls (Synced with Chat) */}
          {isApprovalTask && (
            <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-900">
                  <Bot className="h-4 w-4 text-indigo-700" />
                  Approval & Execution
                </h3>
                {execText && (
                  <span className="text-[11px] font-semibold" style={{ color: execText.color }}>
                    {execText.label}
                  </span>
                )}
              </div>

              {aiMeta?.planSteps && aiMeta.planSteps.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase text-slate-600">Agent Plan</p>
                  <ol className="list-decimal list-inside space-y-0.5 text-xs text-slate-700">
                    {aiMeta.planSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {aiMeta?.options && aiMeta.options.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-600">
                    Select Option / Template
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {aiMeta.options.map((opt) => {
                      const active = aiMeta.selectedOption === opt.id || aiMeta.selectedOption === opt.label;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={saving || !isAiPending}
                          onClick={() =>
                            patchTask({
                              aiDecision: 'SELECT_OPTION',
                              selectedOption: opt.label,
                              source: 'Tasks Screen',
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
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

              {isAiPending ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      patchTask(
                        { aiDecision: 'APPROVE', source: 'Tasks Screen' },
                        'Approved & executed',
                      )
                    }
                    style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      patchTask(
                        { aiDecision: 'REJECT', source: 'Tasks Screen' },
                        'Rejected',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-700 space-y-0.5">
                  {aiMeta?.resultMessage && <p className="font-medium">{aiMeta.resultMessage}</p>}
                  {aiMeta?.approvedBy && (
                    <p className="text-slate-600">
                      Approved by <strong>{aiMeta.approvedBy}</strong>
                      {aiMeta.approvedFrom ? ` via ${aiMeta.approvedFrom}` : ''}
                      {aiMeta.approvedAt
                        ? ` · ${new Date(aiMeta.approvedAt).toLocaleString()}`
                        : ''}
                    </p>
                  )}
                  {aiMeta?.rejectedBy && (
                    <p className="text-slate-600">
                      Rejected by <strong>{aiMeta.rejectedBy}</strong>
                      {aiMeta.rejectedFrom ? ` via ${aiMeta.rejectedFrom}` : ''}
                      {aiMeta.rejectedAt
                        ? ` · ${new Date(aiMeta.rejectedAt).toLocaleString()}`
                        : ''}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Checklist Section */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Checklist
                </h3>
                {stats.total > 0 && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                    {stats.done}/{stats.total} ({stats.percent}%)
                  </span>
                )}
                <ConfettiPulse active={allDone} />
              </div>

              <div className="flex items-center gap-2">
                {canReview && stats.total > 0 && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCompleteOnAllDone}
                      onChange={(e) => setAutoCompleteOnAllDone(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    Auto-complete on 100%
                  </label>
                )}
                {!isDemo && (
                  <button
                    type="button"
                    onClick={() => setEditingChecklist((v) => !v)}
                    className="text-xs font-semibold text-indigo-700 hover:text-indigo-900"
                  >
                    {editingChecklist ? 'Done editing' : 'Edit items'}
                  </button>
                )}
              </div>
            </div>

            {stats.total > 0 && (
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ease-out ${
                    allDone ? 'bg-emerald-600' : 'bg-indigo-600'
                  }`}
                  style={{ width: `${stats.percent}%` }}
                />
              </div>
            )}

            {editingChecklist ? (
              <ChecklistEditor
                items={checklist}
                allowToggleDone
                disabled={saving}
                onChange={handleSaveChecklistEdit}
              />
            ) : checklist.length === 0 ? (
              <p className="text-xs text-slate-500">
                No checklist items yet. Click &ldquo;Edit items&rdquo; to add steps.
              </p>
            ) : (
              <ul className="space-y-2">
                {checklist.map((item) => (
                  <li key={item.id}>
                    <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50 cursor-pointer transition-colors">
                      <input
                        type="checkbox"
                        checked={item.done}
                        disabled={saving || isDemo}
                        onChange={() => handleToggleChecklistItem(item.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                      <span
                        className={`flex-1 transition-all ${
                          item.done ? 'line-through text-slate-400' : 'text-slate-800'
                        }`}
                      >
                        {item.text}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Notes Section */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Notes ({getWorkNotesCount(task.activities || [])})
            </h3>

            {!isDemo && (
              <form onSubmit={handleAddNote} className="flex gap-2">
                <input
                  type="text"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Write a work note or update..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                <button
                  type="submit"
                  disabled={saving || !noteDraft.trim()}
                  style={{ backgroundColor: '#171717', color: '#FFFFFF' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  Add
                </button>
              </form>
            )}

            {workNotes.length === 0 ? (
              <p className="text-xs text-slate-500">No notes added yet.</p>
            ) : (
              <div className="space-y-2">
                {workNotes.map((act) => (
                  <div
                    key={act.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                      <span>{act.actorName || 'Team Member'}</span>
                      <span className="text-slate-500">
                        {new Date(act.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-800">{act.details}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Activity History */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              Activity History
            </h3>
            {(!task.activities || task.activities.length === 0) ? (
              <p className="text-xs text-slate-500">No activity recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {task.activities.map((act) => (
                  <li
                    key={act.id}
                    className="flex items-start justify-between gap-3 border-l-2 border-slate-200 pl-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">{act.actorName || 'System'}</span>{' '}
                      <span className="text-slate-600">{act.details || act.action}</span>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {new Date(act.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Footer Status Actions */}
        {!isDemo && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {task.status === 'OPEN' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => patchTask({ status: 'IN_PROGRESS' }, 'Task started')}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Start Task
                </button>
              )}

              {(task.status === 'IN_PROGRESS' || task.status === 'OVERDUE') && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    patchTask(
                      { status: canReview ? 'COMPLETED' : 'REVIEW' },
                      canReview ? 'Marked completed' : 'Submitted for review',
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {canReview ? 'Mark Completed' : 'Submit for Review'}
                </button>
              )}

              {task.status === 'REVIEW' && canReview && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => patchTask({ status: 'COMPLETED' }, 'Approved & completed')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Approve Review
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => patchTask({ status: 'IN_PROGRESS' }, 'Returned to In Progress')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Return
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => {
                onDelete(task.id);
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
