'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, Video, ListTodo } from 'lucide-react';
import {
  LeadFiltersState,
  SavedFilterPreset,
  DatePreset,
  NotContactedDays,
  FollowUpFilter,
  ActionItemsToggleScope,
  countActiveAdvancedFilters,
} from '@/lib/lead-filters';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { FilterGroupBuilder } from './filter-builder/FilterGroupBuilder';
import { SavedFiltersBar } from './filter-builder/SavedFiltersBar';

interface AssigneeOption {
  id: string;
  name: string;
}

interface AdvancedFiltersPanelProps {
  isOpen: boolean;
  onClose: () => void;
  filters: LeadFiltersState;
  onChange: (next: LeadFiltersState) => void;
  onReset: () => void;
  onApply: () => void;
  isDesktop: boolean;
  previewCount: number | null;
  previewLoading: boolean;
  assignees: AssigneeOption[];
  availableSources: string[];
  savedPresets: SavedFilterPreset[];
  activePresetId: string;
  onApplyPreset: (presetId: string) => void;
  onSavePreset: (name: string) => void;
  onUpdatePreset: (presetId: string, name?: string) => void;
  onDuplicatePreset: (presetId: string) => void;
  onDeletePreset: (presetId: string) => void;
  onSetDefaultPreset: (presetId: string) => void;
}

function CollapsibleSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border border-slate-200 dark:border-slate-700/70 rounded-xl overflow-hidden bg-white dark:bg-slate-900/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between text-left bg-[#F8FAFC] dark:bg-slate-900 hover:bg-[#F5F7FF] dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
      >
        <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
          {title}
        </span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-[#4B5563] dark:text-slate-400" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#4B5563] dark:text-slate-400" />
        )}
      </button>
      {open && (
        <div className="p-3.5 space-y-4 border-t border-slate-200 dark:border-slate-800">
          {children}
        </div>
      )}
    </section>
  );
}

export function AdvancedFiltersPanel({
  isOpen,
  onClose,
  filters,
  onChange,
  onReset,
  onApply,
  previewCount,
  previewLoading,
  assignees,
  availableSources,
  savedPresets,
  activePresetId,
  onApplyPreset,
  onSavePreset,
  onUpdatePreset,
  onDuplicatePreset,
  onDeletePreset,
  onSetDefaultPreset,
}: AdvancedFiltersPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const panelEl = panelRef.current;
    panelEl?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      prevFocused?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeCount = countActiveAdvancedFilters(filters);

  const toggleAssigned = (id: string) => {
    const exists = filters.assignedTo.includes(id);
    onChange({
      ...filters,
      assignedTo: exists
        ? filters.assignedTo.filter((a) => a !== id)
        : [...filters.assignedTo, id],
    });
  };

  const toggleSource = (src: string) => {
    const exists = filters.sources.includes(src);
    onChange({
      ...filters,
      sources: exists ? filters.sources.filter((s) => s !== src) : [...filters.sources, src],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-slate-900/40 backdrop-blur-[2px]"
      onClick={onClose}
      aria-hidden="false"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Advanced Lead Filters"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full h-[92vh] lg:h-full lg:w-[540px] bg-white dark:bg-slate-950 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 rounded-t-2xl lg:rounded-none shadow-2xl flex flex-col outline-none"
      >
        {/* Mobile Drag Handle */}
        <div className="lg:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Sticky Header */}
        <header className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-cyan-400" />
            <h2 className="text-base font-bold text-[#111827] dark:text-white">
              Advanced Lead Filters
            </h2>
            {activeCount > 0 && <Badge>{activeCount}</Badge>}
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={onReset} className="text-indigo-600 dark:text-cyan-400">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear All</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close Advanced Filters"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
          {/* 1. Saved Filters (UI Persistence) */}
          <SavedFiltersBar
            savedPresets={savedPresets}
            activePresetId={activePresetId}
            onSelectPreset={onApplyPreset}
            onSavePreset={onSavePreset}
            onUpdatePreset={onUpdatePreset}
            onDuplicatePreset={onDuplicatePreset}
            onDeletePreset={onDeletePreset}
            onSetDefaultPreset={onSetDefaultPreset}
          />

          {/* 2. Teams & CX Indicator Toggles */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 space-y-3">
            <span className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Teams Transcript & Action Item Toggles
            </span>

            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="toggle-has-transcript"
                className="flex items-center gap-2 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer"
              >
                <Video className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Has Teams Transcript</span>
              </label>
              <Switch
                id="toggle-has-transcript"
                checked={filters.hasTeamsTranscript}
                onCheckedChange={(checked) =>
                  onChange({ ...filters, hasTeamsTranscript: checked })
                }
                aria-label="Has Teams Transcript"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="toggle-has-action-items"
                  className="flex items-center gap-2 text-sm font-medium text-[#111827] dark:text-slate-200 cursor-pointer"
                >
                  <ListTodo className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Has To-Do / Action Items</span>
                </label>
                <Switch
                  id="toggle-has-action-items"
                  checked={filters.hasActionItems}
                  onCheckedChange={(checked) =>
                    onChange({ ...filters, hasActionItems: checked })
                  }
                  aria-label="Has To-Do / Action Items"
                />
              </div>

              {filters.hasActionItems && (
                <div className="pl-6">
                  <Select
                    aria-label="Action Item Status Scope"
                    value={filters.actionItemsScope}
                    onChange={(e) =>
                      onChange({
                        ...filters,
                        actionItemsScope: e.target.value as ActionItemsToggleScope,
                      })
                    }
                    className="h-9 text-xs"
                  >
                    <option value="all">All Action Items (Open or Completed)</option>
                    <option value="open_only">Open Only</option>
                    <option value="completed_only">Completed Only</option>
                    <option value="open_and_completed">Open and Completed</option>
                  </Select>
                </div>
              )}
            </div>
          </div>

          {/* 3. Structured Query Builder (AND/OR + Nested Groups) */}
          <FilterGroupBuilder
            group={filters.filterTree}
            assignees={assignees}
            availableSources={availableSources}
            onChange={(filterTree) => onChange({ ...filters, filterTree })}
          />

          {/* 4. Additional Lead, Date & Activity Filters (Preserved Existing Controls) */}
          <CollapsibleSection title="Dates, Call Score & Data Quality" defaultOpen={false}>
            {/* Enquiry Date */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#111827] dark:text-slate-200">
                Enquiry date
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All time'],
                    ['today', 'Today'],
                    ['yesterday', 'Yesterday'],
                    ['last7', 'Last 7 days'],
                    ['thisMonth', 'This month'],
                    ['custom', 'Custom'],
                  ] as [DatePreset, string][]
                ).map(([preset, lbl]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChange({ ...filters, datePreset: preset })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      filters.datePreset === preset
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {filters.datePreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input
                    type="date"
                    aria-label="Enquiry date from"
                    value={filters.dateFrom}
                    onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
                    className="h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-[#111827] dark:text-white"
                  />
                  <input
                    type="date"
                    aria-label="Enquiry date to"
                    value={filters.dateTo}
                    onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
                    className="h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-[#111827] dark:text-white"
                  />
                </div>
              )}
            </div>

            {/* Not Contacted In */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#111827] dark:text-slate-200">
                Not contacted in
              </span>
              <div className="flex flex-wrap gap-1.5">
                {([3, 7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...filters,
                        notContactedDays:
                          filters.notContactedDays === days ? null : (days as NotContactedDays),
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      filters.notContactedDays === days
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {days} days
                  </button>
                ))}
              </div>
            </div>

            {/* Follow-up Schedule */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#111827] dark:text-slate-200">
                Follow-up schedule
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Any'],
                    ['today', 'Today'],
                    ['overdue', 'Overdue'],
                    ['thisWeek', 'This week'],
                    ['none', 'No follow-up'],
                  ] as [FollowUpFilter, string][]
                ).map(([fu, lbl]) => (
                  <button
                    key={fu}
                    type="button"
                    onClick={() => onChange({ ...filters, followUp: fu })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      filters.followUp === fu
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* Call Score Range */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111827] dark:text-slate-200">
                  Call score range
                </span>
                <span className="text-xs font-bold text-indigo-600 dark:text-cyan-400">
                  {filters.scoreMin} – {filters.scoreMax}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="range"
                  aria-label="Min call score"
                  min={1}
                  max={10}
                  value={filters.scoreMin}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChange({
                      ...filters,
                      scoreMin: val,
                      scoreMax: Math.max(val, filters.scoreMax),
                    });
                  }}
                  className="w-full accent-indigo-600 cursor-pointer"
                />
                <input
                  type="range"
                  aria-label="Max call score"
                  min={1}
                  max={10}
                  value={filters.scoreMax}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChange({
                      ...filters,
                      scoreMax: val,
                      scoreMin: Math.min(val, filters.scoreMin),
                    });
                  }}
                  className="w-full accent-indigo-600 cursor-pointer"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.includeUnrated}
                  onChange={(e) => onChange({ ...filters, includeUnrated: e.target.checked })}
                  className="rounded accent-indigo-600"
                />
                <span>Include unrated leads</span>
              </label>
            </div>

            {/* Multi-select Assignees & Sources */}
            {assignees.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#111827] dark:text-slate-200">
                  Owners (multi-select)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleAssigned('UNASSIGNED')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                      filters.assignedTo.includes('UNASSIGNED')
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    Unassigned
                  </button>
                  {assignees.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleAssigned(a.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        filters.assignedTo.includes(a.id)
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {availableSources.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#111827] dark:text-slate-200">
                  Sources
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {availableSources.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => toggleSource(src)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border capitalize cursor-pointer ${
                        filters.sources.includes(src)
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {src}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Data Quality & Activity Checkboxes */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {[
                ['missingPhone', 'Missing phone'],
                ['missingEmail', 'Missing email'],
                ['duplicatesOnly', 'Duplicates only'],
                ['notPickedUp2Plus', 'Not picked up 2+'],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean((filters as any)[key])}
                    onChange={(e) => onChange({ ...filters, [key]: e.target.checked })}
                    className="rounded accent-indigo-600"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </CollapsibleSection>
        </div>

        {/* Sticky Footer */}
        <footer className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            {previewLoading ? (
              <span>Counting matching leads…</span>
            ) : previewCount !== null ? (
              <span>
                <strong className="text-slate-900 dark:text-white">{previewCount}</strong> leads match
              </span>
            ) : (
              <span>Ready to filter</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onReset}>
              Clear All
            </Button>
            <Button size="sm" onClick={onApply}>
              Apply Filters
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
