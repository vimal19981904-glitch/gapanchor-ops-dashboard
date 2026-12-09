'use client';

import React, { useState } from 'react';
import { Bookmark, Copy, Pencil, Plus, Star, Trash2, Check, X } from 'lucide-react';
import { SavedFilterPreset } from '@/lib/lead-filters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

interface SavedFiltersBarProps {
  savedPresets: SavedFilterPreset[];
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  onSavePreset: (name: string) => void;
  onUpdatePreset: (presetId: string, name?: string) => void;
  onDuplicatePreset: (presetId: string) => void;
  onDeletePreset: (presetId: string) => void;
  onSetDefaultPreset: (presetId: string) => void;
}

export function SavedFiltersBar({
  savedPresets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  onUpdatePreset,
  onDuplicatePreset,
  onDeletePreset,
  onSetDefaultPreset,
}: SavedFiltersBarProps) {
  const [mode, setMode] = useState<'idle' | 'creating' | 'renaming'>('idle');
  const [nameInput, setNameInput] = useState('');

  const selectedPreset = savedPresets.find((p) => p.id === activePresetId);

  const handleSaveNew = () => {
    if (!nameInput.trim()) return;
    onSavePreset(nameInput.trim());
    setNameInput('');
    setMode('idle');
  };

  const handleRename = () => {
    if (!selectedPreset || !nameInput.trim()) return;
    onUpdatePreset(selectedPreset.id, nameInput.trim());
    setNameInput('');
    setMode('idle');
  };

  return (
    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="saved-filter-preset"
          className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5"
        >
          <Bookmark className="w-3.5 h-3.5 text-indigo-600 dark:text-cyan-400" />
          <span>Saved Filters</span>
        </label>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setNameInput('');
            setMode((m) => (m === 'creating' ? 'idle' : 'creating'));
          }}
          className="h-7 px-2 text-xs text-indigo-600 dark:text-cyan-400"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Save Current</span>
        </Button>
      </div>

      <div className="flex items-center gap-1.5">
        <Select
          id="saved-filter-preset"
          value={activePresetId}
          onChange={(e) => onSelectPreset(e.target.value)}
          className="h-9 text-xs flex-1"
        >
          <option value="">
            {savedPresets.length === 0 ? 'No saved filters yet…' : 'Load a saved filter…'}
          </option>
          {savedPresets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.isDefault ? `★ ${p.name} (Default)` : p.name}
            </option>
          ))}
        </Select>

        {selectedPreset && (
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              title="Update saved filter with current rules"
              aria-label="Update saved filter"
              onClick={() => onUpdatePreset(selectedPreset.id)}
            >
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              title="Rename saved filter"
              aria-label="Rename saved filter"
              onClick={() => {
                setNameInput(selectedPreset.name);
                setMode('renaming');
              }}
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              title="Duplicate saved filter"
              aria-label="Duplicate saved filter"
              onClick={() => onDuplicatePreset(selectedPreset.id)}
            >
              <Copy className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              title={selectedPreset.isDefault ? 'Default filter' : 'Set as default filter'}
              aria-label="Set as default filter"
              onClick={() => onSetDefaultPreset(selectedPreset.id)}
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  selectedPreset.isDefault ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                }`}
              />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 hover:text-rose-600"
              title="Delete saved filter"
              aria-label="Delete saved filter"
              onClick={() => onDeletePreset(selectedPreset.id)}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </div>

      {mode !== 'idle' && (
        <div className="flex items-center gap-1.5 pt-1">
          <Input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={mode === 'renaming' ? 'New filter name…' : 'e.g. Payment Discussions'}
            className="h-9 text-xs flex-1"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                mode === 'renaming' ? handleRename() : handleSaveNew();
              }
            }}
          />
          <Button
            size="sm"
            className="h-9 text-xs"
            onClick={mode === 'renaming' ? handleRename : handleSaveNew}
          >
            {mode === 'renaming' ? 'Rename' : 'Save'}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label="Cancel"
            onClick={() => setMode('idle')}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
