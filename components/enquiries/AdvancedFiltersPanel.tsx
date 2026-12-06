'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  X, ChevronDown, ChevronUp, Bookmark, Plus, RotateCcw, SlidersHorizontal,
} from 'lucide-react';
import {
  LeadFiltersState,
  SavedFilterPreset,
  NOTES_QUICK_CHIPS,
  DatePreset,
  NotContactedDays,
  FollowUpFilter,
  countActiveAdvancedFilters,
} from '@/lib/lead-filters';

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
  onApplyMobile: () => void;
  isDesktop: boolean;
  previewCount: number | null;
  previewLoading: boolean;
  assignees: AssigneeOption[];
  availableSources: string[];
  savedPresets: SavedFilterPreset[];
  onApplyPreset: (presetId: string) => void;
  onSavePreset: (name: string) => void;
}

function KeywordChipInput({
  id,
  label,
  placeholder,
  values,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [inputVal, setInputVal] = useState('');

  const commitTokens = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const merged = Array.from(new Set([...values, ...parts]));
    onChange(merged);
    setInputVal('');
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
        {values.map((chip) => (
          <span
            key={chip}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-sm font-medium bg-[#EEF2FF] text-[#3730A3] border border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40"
          >
            <span>{chip}</span>
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== chip))}
              aria-label={`Remove ${chip}`}
              className="p-0.5 rounded hover:bg-indigo-200/70 dark:hover:bg-indigo-500/40 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          value={inputVal}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(',')) {
              commitTokens(val);
            } else {
              setInputVal(val);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTokens(inputVal);
            } else if (e.key === 'Backspace' && !inputVal && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (inputVal.trim()) commitTokens(inputVal);
          }}
          placeholder={values.length === 0 ? placeholder : 'Add another…'}
          className="flex-1 min-w-[120px] bg-transparent border-0 outline-none text-base lg:text-sm text-[#111827] dark:text-white placeholder-[#4B5563] dark:placeholder-slate-500 py-1 px-1"
        />
      </div>
    </div>
  );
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
        className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between text-left bg-[#F8FAFC] dark:bg-slate-900 hover:bg-[#F5F7FF] dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
      >
        <span className="text-sm font-bold text-[#111827] dark:text-white">{title}</span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-[#4B5563] dark:text-slate-400" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#4B5563] dark:text-slate-400" />
        )}
      </button>
      {open && <div className="p-4 space-y-4 border-t border-slate-200 dark:border-slate-800">{children}</div>}
    </section>
  );
}

export function AdvancedFiltersPanel({
  isOpen,
  onClose,
  filters,
  onChange,
  onReset,
  onApplyMobile,
  isDesktop,
  previewCount,
  previewLoading,
  assignees,
  availableSources,
  savedPresets,
  onApplyPreset,
  onSavePreset,
}: AdvancedFiltersPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [presetName, setPresetName] = useState('');

  // Esc key & focus trap
  useEffect(() => {
    if (!isOpen) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const panelEl = panelRef.current;
    panelEl?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panelEl) {
        const focusable = panelEl.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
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

  const toggleQuickChip = (kw: string) => {
    const exists = filters.notesContain.some((c) => c.toLowerCase() === kw.toLowerCase());
    onChange({
      ...filters,
      notesContain: exists
        ? filters.notesContain.filter((c) => c.toLowerCase() !== kw.toLowerCase())
        : [...filters.notesContain, kw],
    });
  };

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
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-slate-900/40 backdrop-blur-[2px] transition-opacity duration-200"
      onClick={onClose}
      aria-hidden="false"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Advanced Filters"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full h-[90vh] lg:h-full lg:w-[420px] bg-white dark:bg-slate-950 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 rounded-t-2xl lg:rounded-none shadow-2xl flex flex-col outline-none transition-transform duration-200"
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
              Advanced Filters
            </h2>
            {activeCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#EEF2FF] text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                {activeCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReset}
              className="min-h-[36px] px-2.5 py-1 rounded-lg text-sm font-semibold text-indigo-600 hover:bg-[#EEF2FF] dark:text-cyan-400 dark:hover:bg-white/5 cursor-pointer"
            >
              Clear all
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Advanced Filters"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#4B5563] hover:text-[#111827] hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
          {/* Saved Presets & Save Current Filter */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="saved-filter-preset" className="text-sm font-semibold text-[#111827] dark:text-slate-200 flex items-center gap-1.5">
                <Bookmark className="w-4 h-4 text-indigo-600 dark:text-cyan-400" />
                <span>Saved filters</span>
              </label>
              <button
                type="button"
                onClick={() => setShowSaveInput((v) => !v)}
                className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-800 dark:text-cyan-400 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Save current filter</span>
              </button>
            </div>
            <select
              id="saved-filter-preset"
              value={selectedPresetId}
              onChange={(e) => {
                setSelectedPresetId(e.target.value);
                if (e.target.value) onApplyPreset(e.target.value);
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base lg:text-sm text-[#111827] dark:text-white"
            >
              <option value="">Choose a preset…</option>
              {savedPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {showSaveInput && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Preset name (e.g. Q1 Hot)"
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base lg:text-sm text-[#111827] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!presetName.trim()) return;
                    onSavePreset(presetName);
                    setPresetName('');
                    setShowSaveInput(false);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            )}
          </div>

          {/* A) Notes (Open by default) */}
          <CollapsibleSection title="Notes" defaultOpen={true}>
            <KeywordChipInput
              id="notes-contain-input"
              label="Notes contain"
              placeholder="e.g. Thursday, January, 30%"
              values={filters.notesContain}
              onChange={(notesContain) => onChange({ ...filters, notesContain })}
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#4B5563] dark:text-slate-400">
                Match mode
              </span>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-[#F8FAFC] dark:bg-slate-950">
                {(['any', 'all'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChange({ ...filters, notesMatch: mode })}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      filters.notesMatch === mode
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-[#4B5563] dark:text-slate-400 hover:text-[#111827]'
                    }`}
                  >
                    {mode === 'any' ? 'Any word' : 'All words'}
                  </button>
                ))}
              </div>
            </div>

            <KeywordChipInput
              id="notes-exclude-input"
              label="Exclude words"
              placeholder="e.g. no need, lost"
              values={filters.notesExclude}
              onChange={(notesExclude) => onChange({ ...filters, notesExclude })}
            />

            <div className="space-y-1.5">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
                Note presence
              </span>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950">
                {(
                  [
                    ['any', 'Any'],
                    ['has', 'Has notes'],
                    ['none', 'No notes'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onChange({ ...filters, notesPresence: val })}
                    className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      filters.notesPresence === val
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-[#4B5563] dark:text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
                Quick keywords
              </span>
              <div className="flex flex-wrap gap-2">
                {NOTES_QUICK_CHIPS.map((kw) => {
                  const active = filters.notesContain.some(
                    (c) => c.toLowerCase() === kw.toLowerCase()
                  );
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => toggleQuickChip(kw)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-full text-sm font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-950 text-[#111827] dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-[#F5F7FF]'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            </div>
          </CollapsibleSection>

          {/* B) Dates */}
          <CollapsibleSection title="Dates & Follow-up" defaultOpen={false}>
            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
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
                    className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium border cursor-pointer ${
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
                  <div>
                    <label htmlFor="date-from" className="block text-sm text-[#4B5563] mb-1">
                      From
                    </label>
                    <input
                      id="date-from"
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
                      className="w-full min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base lg:text-sm text-[#111827] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="date-to" className="block text-sm text-[#4B5563] mb-1">
                      To
                    </label>
                    <input
                      id="date-to"
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
                      className="w-full min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base lg:text-sm text-[#111827] dark:text-white"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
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
                    className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium border cursor-pointer ${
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

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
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
                    className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium border cursor-pointer ${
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
          </CollapsibleSection>

          {/* C) Lead */}
          <CollapsibleSection title="Lead & Quality" defaultOpen={false}>
            {/* Call score 1-10 dual range */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#111827] dark:text-slate-200">
                  Call score
                </span>
                <span className="text-sm font-bold text-indigo-600 dark:text-cyan-400">
                  {filters.scoreMin} – {filters.scoreMax}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="score-min" className="block text-sm text-[#4B5563]">
                    Min ({filters.scoreMin})
                  </label>
                  <input
                    id="score-min"
                    type="range"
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
                </div>
                <div>
                  <label htmlFor="score-max" className="block text-sm text-[#4B5563]">
                    Max ({filters.scoreMax})
                  </label>
                  <input
                    id="score-max"
                    type="range"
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
              </div>
              <label className="flex items-center gap-2.5 min-h-[40px] cursor-pointer text-sm text-[#111827] dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={filters.includeUnrated}
                  onChange={(e) => onChange({ ...filters, includeUnrated: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>Include unrated leads</span>
              </label>
            </div>

            {/* Assigned to */}
            <div className="space-y-1.5">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
                Assigned to
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleAssigned('UNASSIGNED')}
                  className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium border cursor-pointer ${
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
                    className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium border cursor-pointer ${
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

            {/* Lead source (rendered when sources exist) */}
            {availableSources.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
                  Lead source
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {availableSources.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => toggleSource(src)}
                      className={`min-h-[38px] px-3 py-1 rounded-lg text-sm font-medium capitalize border cursor-pointer ${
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

            {/* Data quality */}
            <div className="space-y-1">
              <span className="block text-sm font-semibold text-[#111827] dark:text-slate-200">
                Data quality
              </span>
              <label className="flex items-center gap-2.5 min-h-[40px] cursor-pointer text-sm text-[#111827] dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={filters.missingPhone}
                  onChange={(e) => onChange({ ...filters, missingPhone: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>Missing phone</span>
              </label>
              <label className="flex items-center gap-2.5 min-h-[40px] cursor-pointer text-sm text-[#111827] dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={filters.missingEmail}
                  onChange={(e) => onChange({ ...filters, missingEmail: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>Missing email</span>
              </label>
              <label className="flex items-center gap-2.5 min-h-[40px] cursor-pointer text-sm text-[#111827] dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={filters.duplicatesOnly}
                  onChange={(e) => onChange({ ...filters, duplicatesOnly: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>Show duplicates only (same email or phone)</span>
              </label>
            </div>
          </CollapsibleSection>

          {/* D) Activity */}
          <CollapsibleSection title="Activity" defaultOpen={false}>
            <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer text-sm text-[#111827] dark:text-slate-200">
              <input
                type="checkbox"
                checked={filters.notPickedUp2Plus}
                onChange={(e) => onChange({ ...filters, notPickedUp2Plus: e.target.checked })}
                className="w-4 h-4 accent-indigo-600 rounded"
              />
              <span>Not picked up 2+ times</span>
            </label>
          </CollapsibleSection>
        </div>

        {/* Sticky Footer */}
        <footer className="px-4 py-3.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-slate-200 text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={isDesktop ? onClose : onApplyMobile}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm cursor-pointer transition-colors"
          >
            {previewLoading
              ? 'Counting leads…'
              : `Show ${previewCount ?? 0} leads`}
          </button>
        </footer>
      </div>
    </div>
  );
}
