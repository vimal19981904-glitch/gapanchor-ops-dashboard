'use client';

import React from 'react';
import { FolderPlus, Plus, Trash2 } from 'lucide-react';
import {
  FilterCondition,
  FilterGroup,
  FilterLogic,
  createEmptyCondition,
  createEmptyGroup,
} from '@/lib/lead-filters';
import { Button } from '@/components/ui/button';
import { ConditionRow } from './ConditionRow';

interface AssigneeOption {
  id: string;
  name: string;
}

interface FilterGroupBuilderProps {
  group: FilterGroup;
  depth?: number;
  assignees: AssigneeOption[];
  availableSources: string[];
  onChange: (next: FilterGroup) => void;
  onRemoveGroup?: () => void;
}

export function FilterGroupBuilder({
  group,
  depth = 0,
  assignees,
  availableSources,
  onChange,
  onRemoveGroup,
}: FilterGroupBuilderProps) {
  const isRoot = depth === 0;

  const setLogic = (logic: FilterLogic) => {
    onChange({ ...group, logic });
  };

  const addCondition = () => {
    onChange({
      ...group,
      items: [...group.items, createEmptyCondition('teamsContent')],
    });
  };

  const addNestedGroup = () => {
    const child = createEmptyGroup(group.logic === 'AND' ? 'OR' : 'AND');
    child.items.push(createEmptyCondition('leadQuality'));
    onChange({
      ...group,
      items: [...group.items, child],
    });
  };

  const updateItem = (idx: number, nextItem: FilterCondition | FilterGroup) => {
    const nextItems = [...group.items];
    nextItems[idx] = nextItem;
    onChange({ ...group, items: nextItems });
  };

  const removeItem = (idx: number) => {
    onChange({
      ...group,
      items: group.items.filter((_, i) => i !== idx),
    });
  };

  return (
    <div
      className={`rounded-xl border p-3 space-y-2.5 ${
        isRoot
          ? 'border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50'
          : 'border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20'
      }`}
    >
      {/* Group Header: Match ALL / Match ANY + Remove Group */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isRoot ? 'Filter Rules' : 'Nested Group'}
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-950">
            {(['AND', 'OR'] as const).map((logicMode) => (
              <button
                key={logicMode}
                type="button"
                onClick={() => setLogic(logicMode)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  group.logic === logicMode
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {logicMode === 'AND' ? 'Match ALL (AND)' : 'Match ANY (OR)'}
              </button>
            ))}
          </div>
        </div>

        {!isRoot && onRemoveGroup && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onRemoveGroup}
            className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove Group</span>
          </Button>
        )}
      </div>

      {/* Items */}
      {group.items.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-2 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">
          No conditions added yet. Click &ldquo;Add Condition&rdquo; to filter by lead info, notes, Teams transcripts, or action items.
        </p>
      ) : (
        <div className="space-y-2">
          {group.items.map((item, idx) => (
            <React.Fragment key={item.id}>
              {idx > 0 && (
                <div className="flex items-center gap-2 px-1">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700/70" />
                  <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {group.logic}
                  </span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700/70" />
                </div>
              )}
              {item.type === 'condition' ? (
                <ConditionRow
                  condition={item}
                  assignees={assignees}
                  availableSources={availableSources}
                  onChange={(next) => updateItem(idx, next)}
                  onRemove={() => removeItem(idx)}
                />
              ) : (
                <FilterGroupBuilder
                  group={item}
                  depth={depth + 1}
                  assignees={assignees}
                  availableSources={availableSources}
                  onChange={(next) => updateItem(idx, next)}
                  onRemoveGroup={() => removeItem(idx)}
                />
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Group Actions */}
      <div className="flex items-center gap-2 pt-1 flex-wrap">
        <Button variant="outline" size="sm" onClick={addCondition} className="h-8 text-xs">
          <Plus className="w-3.5 h-3.5" />
          <span>Add Condition</span>
        </Button>
        {depth < 2 && (
          <Button variant="outline" size="sm" onClick={addNestedGroup} className="h-8 text-xs">
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Add Filter Group</span>
          </Button>
        )}
      </div>
    </div>
  );
}
