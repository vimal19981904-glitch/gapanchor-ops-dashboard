'use client';

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface TabPillItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  title?: string;
}

interface TabPillGlideProps<T extends string = string> {
  items: ReadonlyArray<TabPillItem<T>>;
  value: T;
  onChange: (id: T) => void;
  equalWidth?: boolean;
  scrollable?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  buttonClassName?: string;
  ariaLabel?: string;
}

export function TabPillGlide<T extends string = string>({
  items,
  value,
  onChange,
  equalWidth = false,
  scrollable = false,
  size = 'sm',
  className,
  buttonClassName,
  ariaLabel,
}: TabPillGlideProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const [glider, setGlider] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ left: 0, top: 0, width: 0, height: 0, ready: false });

  const measure = useCallback(() => {
    const activeBtn = btnRefs.current.get(value);
    const track = trackRef.current;
    if (!activeBtn || !track) {
      setGlider((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const left = activeBtn.offsetLeft;
    const top = activeBtn.offsetTop;
    const width = activeBtn.offsetWidth;
    const height = activeBtn.offsetHeight;
    if (width <= 0 || height <= 0) return;

    setGlider((prev) => {
      if (
        prev.ready &&
        prev.left === left &&
        prev.top === top &&
        prev.width === width &&
        prev.height === height
      ) {
        return prev;
      }
      return { left, top, width, height, ready: true };
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(track);
    for (const item of items) {
      const el = btnRefs.current.get(item.id);
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [measure, items, size, equalWidth]);

  const sizeClasses =
    size === 'xs'
      ? 'px-2.5 py-1 text-[10.5px] sm:text-[11px] gap-1'
      : size === 'md'
        ? 'px-3.5 py-1.5 text-xs sm:text-[13px] gap-1.5'
        : 'px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-xs gap-1.5';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'tab-pill-track relative items-center p-1 rounded-full border transition-colors select-none',
        'bg-slate-100 border-slate-200 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]',
        'dark:bg-slate-950/75 dark:border-white/15 dark:shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_4px_16px_rgba(0,0,0,0.4)] dark:backdrop-blur-xl',
        equalWidth ? 'grid' : 'inline-flex',
        scrollable && !equalWidth ? 'overflow-x-auto no-scrollbar max-w-full flex-nowrap' : '',
        className,
      )}
      style={equalWidth ? { gridTemplateColumns: `repeat(${Math.max(items.length, 1)}, minmax(0, 1fr))` } : undefined}
    >
      {/* Floating Gliding Pill Indicator */}
      <span
        aria-hidden="true"
        className={cn(
          'tab-pill-glider pointer-events-none absolute top-0 left-0 rounded-full transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          'bg-white border border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.08),0_1px_2px_rgba(15,23,42,0.04)]',
          'dark:bg-transparent dark:bg-gradient-to-b dark:from-white/[0.18] dark:to-white/[0.06] dark:border-white/25 dark:shadow-[0_2px_12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.35)] dark:backdrop-blur-xl',
          glider.ready ? 'opacity-100' : 'opacity-0',
        )}
        style={{
          width: glider.width,
          height: glider.height,
          transform: `translate3d(${glider.left}px, ${glider.top}px, 0)`,
        }}
      />

      {items.map((item) => {
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              if (el) btnRefs.current.set(item.id, el);
              else btnRefs.current.delete(item.id);
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            title={item.title}
            onClick={() => onChange(item.id)}
            className={cn(
              'tab-pill-btn relative z-10 inline-flex items-center justify-center rounded-full font-bold whitespace-nowrap tracking-tight transition-colors duration-200 active:scale-[0.97] cursor-pointer shrink-0 border border-transparent',
              sizeClasses,
              isActive
                ? 'tab-pill-btn-active text-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
              item.disabled && 'opacity-45 cursor-not-allowed',
              buttonClassName,
            )}
          >
            {item.icon && <span className="shrink-0 inline-flex items-center">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && (
              <span className="shrink-0">{item.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
