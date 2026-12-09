'use client';

import React from 'react';
import { Trash2 } from 'lucide-react';
import {
  FILTER_FIELD_DEFINITIONS,
  FilterCondition,
  FilterFieldKey,
  FilterOperator,
  TeamsSearchScope,
  getFieldDefinition,
} from '@/lib/lead-filters';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';

interface AssigneeOption {
  id: string;
  name: string;
}

interface ConditionRowProps {
  condition: FilterCondition;
  assignees: AssigneeOption[];
  availableSources: string[];
  onChange: (next: FilterCondition) => void;
  onRemove: () => void;
}

const CATEGORIES = Array.from(
  new Set(FILTER_FIELD_DEFINITIONS.map((d) => d.category))
);

export function ConditionRow({
  condition,
  assignees,
  availableSources,
  onChange,
  onRemove,
}: ConditionRowProps) {
  const def = getFieldDefinition(condition.field);
  const hideValueInput =
    condition.operator === 'is_empty' || condition.operator === 'is_not_empty';

  const handleFieldChange = (newField: FilterFieldKey) => {
    const nextDef = getFieldDefinition(newField);
    const defaultValue =
      newField === 'assignedToId'
        ? assignees[0]?.id || ''
        : nextDef.options?.[0]?.value || '';
    onChange({
      ...condition,
      field: newField,
      operator: nextDef.operators[0].value,
      value: defaultValue,
      valueEnd: '',
      scope: newField === 'teamsContent' ? condition.scope || 'both' : undefined,
    });
  };

  const renderValueControl = () => {
    if (hideValueInput) return null;

    if (condition.field === 'assignedToId') {
      return (
        <Select
          aria-label="Select Lead Owner"
          value={condition.value}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
          className="h-9 text-xs"
        >
          <option value="">Select owner…</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      );
    }

    if (condition.field === 'source') {
      const sourceOpts =
        availableSources.length > 0
          ? availableSources
          : (def.options || []).map((o) => o.value);
      return (
        <Select
          aria-label="Select Lead Source"
          value={condition.value}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
          className="h-9 text-xs"
        >
          <option value="">Select source…</option>
          {sourceOpts.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </Select>
      );
    }

    if (def.options && def.options.length > 0) {
      return (
        <Select
          aria-label={`Select value for ${def.label}`}
          value={condition.value}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
          className="h-9 text-xs"
        >
          {def.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      );
    }

    if (def.valueType === 'date') {
      return (
        <div className="flex flex-col sm:flex-row gap-1.5 w-full">
          <Input
            type="date"
            aria-label={`Date for ${def.label}`}
            value={condition.value}
            onChange={(e) => onChange({ ...condition, value: e.target.value })}
            className="h-9 text-xs"
          />
          {condition.operator === 'between' && (
            <Input
              type="date"
              aria-label={`End date for ${def.label}`}
              value={condition.valueEnd || ''}
              onChange={(e) => onChange({ ...condition, valueEnd: e.target.value })}
              className="h-9 text-xs"
            />
          )}
        </div>
      );
    }

    if (def.valueType === 'number') {
      return (
        <div className="flex items-center gap-1.5 w-full">
          <Input
            type="number"
            aria-label={`Number value for ${def.label}`}
            placeholder={def.placeholder || 'Value'}
            value={condition.value}
            onChange={(e) => onChange({ ...condition, value: e.target.value })}
            className="h-9 text-xs"
          />
          {condition.operator === 'between' && (
            <Input
              type="number"
              aria-label={`Max value for ${def.label}`}
              placeholder="Max"
              value={condition.valueEnd || ''}
              onChange={(e) => onChange({ ...condition, valueEnd: e.target.value })}
              className="h-9 text-xs"
            />
          )}
        </div>
      );
    }

    return (
      <Input
        type="text"
        aria-label={`Value for ${def.label}`}
        placeholder={def.placeholder || 'Enter value…'}
        value={condition.value}
        onChange={(e) => onChange({ ...condition, value: e.target.value })}
        className="h-9 text-xs"
      />
    );
  };

  return (
    <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/80 space-y-2 shadow-xs">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
        {/* Field Selector */}
        <Select
          aria-label="Filter Field"
          value={condition.field}
          onChange={(e) => handleFieldChange(e.target.value as FilterFieldKey)}
          className="h-9 text-xs sm:w-[44%] font-medium"
        >
          {CATEGORIES.map((cat) => (
            <optgroup key={cat} label={cat}>
              {FILTER_FIELD_DEFINITIONS.filter((d) => d.category === cat).map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>

        {/* Operator Selector */}
        <Select
          aria-label="Filter Operator"
          value={condition.operator}
          onChange={(e) => onChange({ ...condition, operator: e.target.value as FilterOperator })}
          className="h-9 text-xs sm:w-[32%]"
        >
          {def.operators.map((op) => (
            <option key={op.value} value={op.value}>
              {op.label}
            </option>
          ))}
        </Select>

        {/* Remove Condition */}
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remove condition"
          className="h-9 w-9 shrink-0 text-slate-400 hover:text-rose-600 self-end sm:self-auto"
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>

      {/* Scope + Value Input Row */}
      {(condition.field === 'teamsContent' || !hideValueInput) && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
          {condition.field === 'teamsContent' && (
            <Select
              aria-label="Teams Search Scope"
              value={condition.scope || 'both'}
              onChange={(e) =>
                onChange({ ...condition, scope: e.target.value as TeamsSearchScope })
              }
              className="h-9 text-xs sm:w-[44%] bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60"
            >
              <option value="both">Both Transcript & AI Summary</option>
              <option value="transcript">Teams Transcript Only</option>
              <option value="ai_summary">AI Summary Only</option>
            </Select>
          )}
          <div className="flex-1">{renderValueControl()}</div>
        </div>
      )}
    </div>
  );
}
