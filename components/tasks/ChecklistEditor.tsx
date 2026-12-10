'use client';

import React, { useRef, useState } from 'react';
import { GripVertical, Plus, X } from 'lucide-react';
import type { ChecklistItem } from '@/lib/tasks/task-utils';

interface ChecklistEditorProps {
  items: ChecklistItem[];
  onChange: (next: ChecklistItem[]) => void;
  placeholder?: string;
  allowToggleDone?: boolean;
  disabled?: boolean;
}

export default function ChecklistEditor({
  items,
  onChange,
  placeholder = 'Add checklist item and press Enter...',
  allowToggleDone = false,
  disabled = false,
}: ChecklistEditorProps) {
  const [draft, setDraft] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const addItem = () => {
    const text = draft.trim();
    if (!text || disabled) return;
    const next: ChecklistItem[] = [
      ...items,
      {
        id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        done: false,
        order: items.length,
      },
    ];
    onChange(next);
    setDraft('');
    inputRef.current?.focus();
  };

  const removeItem = (id: string) => {
    if (disabled) return;
    const next = items
      .filter((i) => i.id !== id)
      .map((i, idx) => ({ ...i, order: idx }));
    onChange(next);
  };

  const toggleItem = (id: string) => {
    if (!allowToggleDone || disabled) return;
    const next = items.map((i) => (i.id === id ? { ...i, done: !i.done } : i));
    onChange(next);
  };

  const handleDrop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex || disabled) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    const copy = [...items];
    const [moved] = copy.splice(dragIndex, 1);
    copy.splice(targetIndex, 0, moved);
    onChange(copy.map((item, idx) => ({ ...item, order: idx })));
    setDragIndex(null);
    setDragOverIndex(null);
  };

  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <ul className="space-y-1.5">
          {items.map((item, idx) => (
            <li
              key={item.id}
              draggable={!disabled}
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverIndex !== idx) setDragOverIndex(idx);
              }}
              onDragLeave={() => setDragOverIndex(null)}
              onDrop={() => handleDrop(idx)}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              className={`group flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors ${
                dragOverIndex === idx
                  ? 'border-blue-400 bg-blue-50/70'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <span
                className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
                title="Drag to reorder"
              >
                <GripVertical className="h-4 w-4" />
              </span>

              {allowToggleDone && (
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={disabled}
                  onChange={() => toggleItem(item.id)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
              )}

              <span
                className={`flex-1 text-sm ${
                  item.done ? 'line-through text-slate-400' : 'text-slate-800'
                }`}
              >
                {item.text}
              </span>

              <button
                type="button"
                disabled={disabled}
                onClick={() => removeItem(item.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                aria-label={`Remove ${item.text}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addItem();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        <button
          type="button"
          disabled={disabled || !draft.trim()}
          onClick={addItem}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>
    </div>
  );
}
