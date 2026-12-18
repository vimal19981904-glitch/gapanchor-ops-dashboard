'use client';

import React from 'react';
import {
  Bot,
  Calendar,
  CheckSquare,
  FileText,
  Mail,
  Phone,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  computeChecklistStats,
  type AiTaskMeta,
  type ChecklistItem,
  type ParsedTaskMeta,
} from '@/lib/tasks/task-utils';

export interface TaskActivityItem {
  id: string;
  action: string;
  actorName: string | null;
  details: string | null;
  createdAt: string;
}

export interface TaskItem {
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
  checklist: ChecklistItem[];
  aiMeta: AiTaskMeta | null;
  parsedMeta: ParsedTaskMeta;
  createdAt: string;
}

// Plain colored text matching /approvals (no pill background, no border)
export const STATUS_TEXT: Record<string, { color: string; label: string }> = {
  OPEN: { color: '#1D4ED8', label: 'OPEN' },
  IN_PROGRESS: { color: '#4338CA', label: 'IN PROGRESS' },
  REVIEW: { color: '#B45309', label: 'REVIEW' },
  OVERDUE: { color: '#DC2626', label: 'OVERDUE' },
  COMPLETED: { color: '#15803D', label: 'COMPLETED' },
  EXPIRED: { color: '#64748B', label: 'EXPIRED' },
  CANCELLED: { color: '#64748B', label: 'CANCELLED' },
};

export const PRIORITY_TEXT: Record<string, { color: string; label: string }> = {
  URGENT: { color: '#DC2626', label: 'Urgent' },
  HIGH: { color: '#EA580C', label: 'High' },
  MEDIUM: { color: '#B45309', label: 'Medium' },
  LOW: { color: '#64748B', label: 'Low' },
};

export const AI_EXEC_TEXT: Record<string, { color: string; label: string }> = {
  PENDING_APPROVAL: { color: '#DC2626', label: 'Pending Approval' },
  APPROVED: { color: '#1D4ED8', label: 'Approved' },
  RUNNING: { color: '#4338CA', label: 'Running' },
  DONE: { color: '#15803D', label: 'Done' },
  FAILED: { color: '#DC2626', label: 'Failed' },
  REJECTED: { color: '#64748B', label: 'Rejected' },
};

interface TaskCardProps {
  task: TaskItem;
  selected?: boolean;
  isDemo?: boolean;
  onSelect: (task: TaskItem) => void;
  onDelete: (id: string) => void;
}

export function getWorkNotesCount(activities: TaskActivityItem[]): number {
  return activities.filter((a) =>
    ['NOTE', 'SUBMITTED_FOR_REVIEW', 'APPROVED_COMPLETED', 'RETURNED_FOR_REWORK'].includes(a.action),
  ).length;
}

export default function TaskCard({
  task,
  selected = false,
  isDemo = false,
  onSelect,
  onDelete,
}: TaskCardProps) {
  const statusStyle = STATUS_TEXT[task.status] || STATUS_TEXT.OPEN;
  const priorityStyle = PRIORITY_TEXT[task.priority] || PRIORITY_TEXT.MEDIUM;
  const stats = computeChecklistStats(task.checklist || []);
  const notesCount = getWorkNotesCount(task.activities || []);
  const isOverdue = task.status === 'OVERDUE';
  const parsed = task.parsedMeta;
  const aiMeta = task.aiMeta;
  const execText = aiMeta?.executionStatus ? AI_EXEC_TEXT[aiMeta.executionStatus] : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(task);
        }
      }}
      className={`group grid grid-cols-1 lg:grid-cols-12 items-center gap-1.5 sm:gap-3 rounded-xl sm:rounded-lg border bg-white px-3 py-2.5 sm:px-4 sm:py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:shadow-none transition-colors cursor-pointer focus:outline-none ${
        isOverdue ? 'border-l-4 border-l-[#DC2626]' : ''
      } ${
        selected
          ? 'border-[#171717] bg-[#FAFAFA]'
          : 'border-[#E2E8F0] sm:border-[#E5E7EB] hover:border-[#CBD5E1]'
      }`}
    >
      {/* Left: Title + Plain Colored Status/Priority Text + Clean Parsed Summary */}
      <div className="lg:col-span-6 min-w-0 space-y-0.5 sm:space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:gap-2.5">
          <h3 className="text-[13px] sm:text-[13.5px] font-semibold text-[#0F172A] sm:text-[#171717] truncate max-w-full leading-snug">
            {task.title}
          </h3>

          <span
            className="text-[10.5px] sm:text-[11px] font-semibold tracking-wide bg-transparent border-0 p-0"
            style={{ color: statusStyle.color }}
          >
            {statusStyle.label}
          </span>

          <span
            className="text-[10.5px] sm:text-[11px] font-medium bg-transparent border-0 p-0"
            style={{ color: priorityStyle.color }}
          >
            · {priorityStyle.label}
          </span>

          {parsed?.category && (
            <span className="text-[10px] sm:text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B]">
              · {parsed.category}
            </span>
          )}

          {parsed?.source && (
            <span className="inline-flex items-center gap-1 text-[10.5px] sm:text-[11px] font-medium text-[#4338CA]">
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
              className="text-[10.5px] sm:text-[11px] font-semibold bg-transparent border-0 p-0"
              style={{ color: execText.color }}
            >
              · {execText.label}
            </span>
          )}
        </div>

        {/* Clean parsed customer / course / plain description line */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:gap-x-3 sm:gap-y-1 text-[11px] sm:text-[12px] text-[#64748B]">
          {parsed?.customerName && (
            <span className="font-medium text-[#171717] truncate max-w-[180px]">
              {parsed.customerName}
            </span>
          )}
          {parsed?.email && (
            <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
              <Mail className="h-3 w-3 shrink-0" />
              {parsed.email}
            </span>
          )}
          {parsed?.phone && (
            <span className="inline-flex items-center gap-1">
              <Phone className="h-3 w-3 shrink-0" />
              {parsed.phone}
            </span>
          )}
          {parsed?.course && (
            <span className="font-medium text-[#475569] truncate max-w-[180px]">
              {parsed.course}
            </span>
          )}
          {!parsed?.isStructured && parsed?.plainDescription && (
            <p className="text-[12px] text-[#64748B] line-clamp-1">{parsed.plainDescription}</p>
          )}
        </div>
      </div>

      {/* Middle: Owner + Due Date */}
      <div className="lg:col-span-3 flex flex-wrap lg:flex-col lg:items-start gap-x-3 gap-y-0.5 sm:gap-x-4 sm:gap-y-1 text-[11px] sm:text-[12px] text-[#64748B]">
        <span className="inline-flex items-center gap-1 sm:gap-1.5 font-medium text-[#334155] sm:text-[#171717]">
          <UserCheck className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-[#64748B] shrink-0" />
          {task.assignedToName || 'Unassigned'}
        </span>
        <span
          className={`inline-flex items-center gap-1 sm:gap-1.5 ${
            isOverdue ? 'font-semibold text-[#DC2626]' : 'text-[#64748B]'
          }`}
        >
          <Calendar className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
          {task.dueAt
            ? new Date(task.dueAt).toLocaleString([], {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'No due date'}
        </span>
      </div>

      {/* Right: Checklist Progress + Notes + Delete */}
      <div className="lg:col-span-3 flex items-center justify-between lg:justify-end gap-2.5">
        {stats.total > 0 ? (
          <div className="flex items-center gap-2 rounded-md border border-[#E5E7EB] bg-[#FAFAFA] px-2.5 py-1">
            <CheckSquare className="h-3.5 w-3.5 text-[#4338CA] shrink-0" />
            <div className="w-16">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#171717]">
                <span>
                  {stats.done}/{stats.total}
                </span>
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    stats.done === stats.total ? 'bg-[#15803D]' : 'bg-[#4338CA]'
                  }`}
                  style={{ width: `${stats.percent}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-[#64748B] hidden sm:inline">No checklist</span>
        )}

        <span className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11.5px] font-medium text-[#475569]">
          <FileText className="h-3.5 w-3.5 text-[#64748B]" />
          {notesCount}
        </span>

        {!isDemo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(task.id);
            }}
            className="rounded-md p-1.5 text-[#64748B] hover:bg-red-50 hover:text-[#DC2626] transition-colors"
            aria-label={`Delete ${task.title}`}
            title="Delete task"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
