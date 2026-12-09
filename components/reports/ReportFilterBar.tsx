'use client';

import React, { useState } from 'react';
import { Filter, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import {
  ReportCondition,
  ReportDatePreset,
  ReportModuleConfig,
  ReportQueryPayload,
} from '@/lib/reports/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

interface AssigneeOption {
  id: string;
  name: string;
}

interface ReportFilterBarProps {
  config: ReportModuleConfig;
  filters: ReportQueryPayload;
  assignees: AssigneeOption[];
  onChange: (next: ReportQueryPayload) => void;
  onClear: () => void;
}

const DATE_PRESETS: Array<{ value: ReportDatePreset; label: string }> = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 Days' },
  { value: 'last30', label: 'Last 30 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'previous_month', label: 'Previous Month' },
  { value: 'custom', label: 'Custom Range' },
];

export function ReportFilterBar({
  config,
  filters,
  assignees,
  onChange,
  onClear,
}: ReportFilterBarProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const conditions = filters.conditions || [];
  const modFilters = filters.moduleFilters || {};

  const activeCount =
    (filters.datePreset && filters.datePreset !== 'all' ? 1 : 0) +
    (filters.search ? 1 : 0) +
    (filters.status && filters.status !== 'ALL' ? 1 : 0) +
    (filters.assignedTo && filters.assignedTo !== 'ALL' ? 1 : 0) +
    Object.values(modFilters).filter((v) => v && v !== 'ALL').length +
    conditions.filter((c) => c.value.trim()).length;

  const addCondition = () => {
    const firstCol = config.columns[0]?.key || 'id';
    const nextCond: ReportCondition = {
      id: `rc-${Date.now()}-${conditions.length}`,
      field: firstCol,
      operator: 'contains',
      value: '',
    };
    onChange({ ...filters, conditions: [...conditions, nextCond], page: 1 });
  };

  const updateCondition = (id: string, patch: Partial<ReportCondition>) => {
    onChange({
      ...filters,
      conditions: conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      page: 1,
    });
  };

  const removeCondition = (id: string) => {
    onChange({
      ...filters,
      conditions: conditions.filter((c) => c.id !== id),
      page: 1,
    });
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 sm:p-4 space-y-2.5 sm:space-y-3 shadow-sm">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 sm:gap-2.5">
        {/* Keyword Search */}
        <div className="relative col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={filters.search || ''}
            onChange={(e) => onChange({ ...filters, search: e.target.value, page: 1 })}
            placeholder={`Search ${config.shortTitle}...`}
            className="pl-9 h-10 py-1.5 text-sm sm:text-xs w-full"
          />
        </div>

        {/* Date Preset */}
        <Select
          aria-label="Date range preset"
          value={filters.datePreset || 'all'}
          onChange={(e) =>
            onChange({ ...filters, datePreset: e.target.value as ReportDatePreset, page: 1 })
          }
          className="h-10 py-1.5 text-sm sm:text-xs px-2.5 w-full"
        >
          {DATE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>

        {/* Status Filter */}
        {config.supportsStatus && (
          <Select
            aria-label="Status filter"
            value={filters.status || 'ALL'}
            onChange={(e) => onChange({ ...filters, status: e.target.value, page: 1 })}
            className="h-10 py-1.5 text-sm sm:text-xs px-2.5 w-full"
          >
            <option value="ALL">All Statuses</option>
            {config.statusOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </Select>
        )}

        {/* Assignment Filter */}
        {config.supportsAssignment && (
          <Select
            aria-label="Owner filter"
            value={filters.assignedTo || 'ALL'}
            onChange={(e) => onChange({ ...filters, assignedTo: e.target.value, page: 1 })}
            className="h-10 py-1.5 text-sm sm:text-xs px-2.5 w-full"
          >
            <option value="ALL">All Owners</option>
            <option value="UNASSIGNED">Unassigned</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        )}

        {config.moduleFilters.map((mf) =>
          mf.type === 'select' ? (
            <Select
              key={mf.key}
              aria-label={mf.label}
              value={modFilters[mf.key] || 'ALL'}
              onChange={(e) =>
                onChange({
                  ...filters,
                  moduleFilters: { ...modFilters, [mf.key]: e.target.value },
                  page: 1,
                })
              }
              className="h-10 py-1.5 text-sm sm:text-xs px-2.5 w-full lg:hidden"
            >
              <option value="ALL">All {mf.label}</option>
              {(mf.options || []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          ) : null
        )}

        <Button
          variant="outline"
          onClick={() => setShowAdvanced((v) => !v)}
          className="h-10 w-full text-xs justify-center lg:hidden"
        >
          <Filter className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">AND / OR</span>
          {conditions.length > 0 && <Badge>{conditions.length}</Badge>}
        </Button>
      </div>

      {/* Custom Date Range + Desktop Module-Specific Filters */}
      {(filters.datePreset === 'custom' || config.moduleFilters.length > 0) && (
        <div className="hidden lg:flex flex-wrap items-center gap-2.5 pt-1">
          {filters.datePreset === 'custom' && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                aria-label="From date"
                value={filters.dateFrom || ''}
                onChange={(e) => onChange({ ...filters, dateFrom: e.target.value, page: 1 })}
                className="h-9 text-xs w-36"
              />
              <span className="text-xs text-slate-400">to</span>
              <Input
                type="date"
                aria-label="To date"
                value={filters.dateTo || ''}
                onChange={(e) => onChange({ ...filters, dateTo: e.target.value, page: 1 })}
                className="h-9 text-xs w-36"
              />
            </div>
          )}

          {config.moduleFilters.map((mf) =>
            mf.type === 'select' ? (
              <Select
                key={mf.key}
                aria-label={mf.label}
                value={modFilters[mf.key] || 'ALL'}
                onChange={(e) =>
                  onChange({
                    ...filters,
                    moduleFilters: { ...modFilters, [mf.key]: e.target.value },
                    page: 1,
                  })
                }
                className="h-9 text-xs w-44"
              >
                <option value="ALL">All {mf.label}</option>
                {(mf.options || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                key={mf.key}
                aria-label={mf.label}
                value={modFilters[mf.key] || ''}
                placeholder={mf.placeholder || mf.label}
                onChange={(e) =>
                  onChange({
                    ...filters,
                    moduleFilters: { ...modFilters, [mf.key]: e.target.value },
                    page: 1,
                  })
                }
                className="h-9 text-xs w-44"
              />
            )
          )}
        </div>
      )}

      {/* Mobile Custom Date Range */}
      {filters.datePreset === 'custom' && (
        <div className="grid grid-cols-2 gap-1.5 lg:hidden">
          <Input
            type="date"
            aria-label="From date"
            value={filters.dateFrom || ''}
            onChange={(e) => onChange({ ...filters, dateFrom: e.target.value, page: 1 })}
            className="h-8 text-xs"
          />
          <Input
            type="date"
            aria-label="To date"
            value={filters.dateTo || ''}
            onChange={(e) => onChange({ ...filters, dateTo: e.target.value, page: 1 })}
            className="h-8 text-xs"
          />
        </div>
      )}

      {/* Action Bar: Desktop AND/OR Builder Toggle + Clear */}
      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowAdvanced((v) => !v)}
            className="hidden lg:inline-flex"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>AND / OR Conditions</span>
            {conditions.length > 0 && <Badge>{conditions.length}</Badge>}
          </Button>
          {activeCount > 0 && (
            <Button variant="ghost" size="sm" onClick={onClear} className="text-indigo-600 dark:text-cyan-400">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Filters ({activeCount})</span>
            </Button>
          )}
        </div>
      </div>

      {/* Expandable AND/OR Conditions */}
      {showAdvanced && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
              {(['AND', 'OR'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({ ...filters, logic: mode, page: 1 })}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    (filters.logic || 'AND') === mode
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {mode === 'AND' ? 'Match ALL (AND)' : 'Match ANY (OR)'}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={addCondition}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Condition</span>
            </Button>
          </div>

          {conditions.map((cond) => (
            <div key={cond.id} className="flex flex-col sm:flex-row gap-1.5 items-stretch sm:items-center">
              <Select
                value={cond.field}
                onChange={(e) => updateCondition(cond.id, { field: e.target.value })}
                className="h-9 text-xs sm:w-44"
              >
                {config.columns.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <Select
                value={cond.operator}
                onChange={(e) =>
                  updateCondition(cond.id, {
                    operator: e.target.value as ReportCondition['operator'],
                  })
                }
                className="h-9 text-xs sm:w-36"
              >
                <option value="contains">Contains</option>
                <option value="equals">Equals</option>
                <option value="not_equals">Not equals</option>
                <option value="gt">Greater than</option>
                <option value="lt">Less than</option>
              </Select>
              <Input
                value={cond.value}
                onChange={(e) => updateCondition(cond.id, { value: e.target.value })}
                placeholder="Value..."
                className="h-9 text-xs flex-1"
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => removeCondition(cond.id)}
                aria-label="Remove condition"
                className="h-9 w-9 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
