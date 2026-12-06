'use client';

import React from 'react';
import { X } from 'lucide-react';
import { LeadFiltersState, countActiveAdvancedFilters } from '@/lib/lead-filters';

interface AssigneeOption {
  id: string;
  name: string;
}

interface FilterChipsProps {
  filters: LeadFiltersState;
  assignees: AssigneeOption[];
  onChange: (next: LeadFiltersState) => void;
  onClearAll: () => void;
}

interface ChipItem {
  key: string;
  label: string;
  onRemove: () => void;
}

export function FilterChips({ filters, assignees, onChange, onClearAll }: FilterChipsProps) {
  const activeCount = countActiveAdvancedFilters(filters);
  if (activeCount === 0) return null;

  const chips: ChipItem[] = [];

  filters.notesContain.forEach((kw) => {
    chips.push({
      key: `nc-${kw}`,
      label: `Note: "${kw}"`,
      onRemove: () =>
        onChange({ ...filters, notesContain: filters.notesContain.filter((k) => k !== kw) }),
    });
  });

  filters.notesExclude.forEach((ex) => {
    chips.push({
      key: `ne-${ex}`,
      label: `Exclude: "${ex}"`,
      onRemove: () =>
        onChange({ ...filters, notesExclude: filters.notesExclude.filter((k) => k !== ex) }),
    });
  });

  if (filters.notesPresence !== 'any') {
    chips.push({
      key: 'np',
      label: filters.notesPresence === 'has' ? 'Has notes' : 'No notes',
      onRemove: () => onChange({ ...filters, notesPresence: 'any' }),
    });
  }

  if (filters.datePreset !== 'all') {
    const presetMap: Record<string, string> = {
      today: 'Today',
      yesterday: 'Yesterday',
      last7: 'Last 7 days',
      thisMonth: 'This month',
      custom: `${filters.dateFrom || '…'} → ${filters.dateTo || '…'}`,
    };
    chips.push({
      key: 'dp',
      label: `Date: ${presetMap[filters.datePreset] || filters.datePreset}`,
      onRemove: () => onChange({ ...filters, datePreset: 'all', dateFrom: '', dateTo: '' }),
    });
  }

  if (filters.notContactedDays !== null) {
    chips.push({
      key: 'ncd',
      label: `Not contacted: ${filters.notContactedDays}d+`,
      onRemove: () => onChange({ ...filters, notContactedDays: null }),
    });
  }

  if (filters.followUp !== 'all') {
    const fuMap: Record<string, string> = {
      today: 'Follow-up: Today',
      overdue: 'Follow-up: Overdue',
      thisWeek: 'Follow-up: This week',
      none: 'No follow-up',
    };
    chips.push({
      key: 'fu',
      label: fuMap[filters.followUp] || filters.followUp,
      onRemove: () => onChange({ ...filters, followUp: 'all' }),
    });
  }

  if (filters.scoreMin > 1 || filters.scoreMax < 10 || !filters.includeUnrated) {
    chips.push({
      key: 'score',
      label: `Score: ${filters.scoreMin}–${filters.scoreMax}${filters.includeUnrated ? ' (+unrated)' : ''}`,
      onRemove: () => onChange({ ...filters, scoreMin: 1, scoreMax: 10, includeUnrated: true }),
    });
  }

  filters.assignedTo.forEach((id) => {
    const label =
      id === 'UNASSIGNED'
        ? 'Unassigned'
        : assignees.find((a) => a.id === id)?.name || id;
    chips.push({
      key: `asg-${id}`,
      label: `Owner: ${label}`,
      onRemove: () =>
        onChange({ ...filters, assignedTo: filters.assignedTo.filter((a) => a !== id) }),
    });
  });

  filters.sources.forEach((src) => {
    chips.push({
      key: `src-${src}`,
      label: `Source: ${src}`,
      onRemove: () =>
        onChange({ ...filters, sources: filters.sources.filter((s) => s !== src) }),
    });
  });

  if (filters.missingPhone) {
    chips.push({
      key: 'mp',
      label: 'Missing phone',
      onRemove: () => onChange({ ...filters, missingPhone: false }),
    });
  }

  if (filters.missingEmail) {
    chips.push({
      key: 'me',
      label: 'Missing email',
      onRemove: () => onChange({ ...filters, missingEmail: false }),
    });
  }

  if (filters.duplicatesOnly) {
    chips.push({
      key: 'dup',
      label: 'Duplicates only',
      onRemove: () => onChange({ ...filters, duplicatesOnly: false }),
    });
  }

  if (filters.notPickedUp2Plus) {
    chips.push({
      key: 'npu',
      label: 'Not picked up 2+ times',
      onRemove: () => onChange({ ...filters, notPickedUp2Plus: false }),
    });
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2 px-1 py-1.5"
      aria-label="Active advanced filters"
    >
      <span className="text-sm font-medium text-[#4B5563] dark:text-slate-400 mr-1">
        Active filters:
      </span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium bg-[#EEF2FF] text-[#3730A3] border border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`Remove ${chip.label}`}
            className="p-0.5 rounded-full hover:bg-indigo-200/70 dark:hover:bg-indigo-500/40 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="text-sm font-semibold text-indigo-600 hover:text-indigo-800 dark:text-cyan-400 dark:hover:text-cyan-300 px-2 py-1 rounded-lg hover:bg-[#EEF2FF] dark:hover:bg-white/5 transition-colors cursor-pointer"
      >
        Clear all
      </button>
    </div>
  );
}
