import React from 'react';
import { cn } from '@/lib/utils';

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} />;
}

export function SkeletonCard() {
  return (
    <div className="glass-card space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <SkeletonBlock className="h-10 w-10 rounded-xl" />
          <div className="space-y-2">
            <SkeletonBlock className="h-4 w-32" />
            <SkeletonBlock className="h-3 w-48" />
          </div>
        </div>
        <SkeletonBlock className="h-8 w-24 rounded-lg" />
      </div>
      <SkeletonBlock className="h-48 w-full rounded-xl" />
      <div className="space-y-2">
        <SkeletonBlock className="h-3 w-full" />
        <SkeletonBlock className="h-3 w-3/4" />
        <SkeletonBlock className="h-3 w-1/2" />
      </div>
    </div>
  );
}

export function SkeletonKPI() {
  return (
    <div className="glass-card space-y-2 sm:space-y-3 !p-2.5 sm:!p-5 rounded-2xl sm:rounded-3xl">
      <div className="flex justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3 w-20 sm:w-24" />
          <SkeletonBlock className="h-5 sm:h-7 w-24 sm:w-32" />
        </div>
        <SkeletonBlock className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl" />
      </div>
      <SkeletonBlock className="h-2.5 sm:h-3 w-32 sm:w-40" />
    </div>
  );
}

export function SkeletonTable({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      <SkeletonBlock className="h-10 w-full rounded-lg" />
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonBlock key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}

/** Compact animated shimmer bars for inline buffering (zero circular spinners) */
export function SkeletonPulseBars({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5 h-3.5 align-middle', className)} aria-hidden="true">
      <span className="w-1 h-3 rounded-full bg-current skeleton-bar" style={{ animationDelay: '0ms' }} />
      <span className="w-1 h-3.5 rounded-full bg-current skeleton-bar" style={{ animationDelay: '150ms' }} />
      <span className="w-1 h-2.5 rounded-full bg-current skeleton-bar" style={{ animationDelay: '300ms' }} />
    </span>
  );
}

/** Monthly Calendar Grid + Sidebar Skeleton (matches 12-col desktop & full-width mobile layout) */
export function SkeletonCalendarMonth() {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start w-full">
      <div className="xl:col-span-9 w-full bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3 sm:p-5 space-y-3">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pb-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-3.5 w-8 sm:w-12 mx-auto rounded-md" />
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {Array.from({ length: 35 }).map((_, i) => (
            <div
              key={i}
              className="min-h-[76px] sm:min-h-[120px] xl:min-h-[132px] rounded-xl border border-slate-100 dark:border-slate-800/70 p-1.5 sm:p-2 space-y-1.5"
            >
              <SkeletonBlock className="h-4 w-5 rounded-full mx-auto" />
              {i % 3 !== 2 && <SkeletonBlock className="h-4 sm:h-5 w-full rounded-md" />}
              {i % 4 === 0 && <SkeletonBlock className="h-4 sm:h-5 w-4/5 rounded-md" />}
              {i % 5 === 0 && <SkeletonBlock className="h-3.5 w-3/4 rounded-md hidden sm:block" />}
            </div>
          ))}
        </div>
      </div>

      {/* Right Desktop Context Sidebar Skeleton */}
      <div className="hidden xl:flex xl:col-span-3 flex-col gap-3 w-full">
        <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="space-y-1.5">
              <SkeletonBlock className="h-4 w-36 rounded-md" />
              <SkeletonBlock className="h-3 w-20 rounded-md" />
            </div>
            <SkeletonBlock className="h-6 w-14 rounded-full" />
          </div>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1.5">
              <SkeletonBlock className="h-3.5 w-4/5 rounded-md" />
              <SkeletonBlock className="h-3 w-1/2 rounded-md" />
            </div>
          ))}
        </div>
        <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 space-y-2.5">
          <SkeletonBlock className="h-3.5 w-32 rounded-md" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/** Task / Card List Skeleton */
export function SkeletonTaskList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 sm:p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <SkeletonBlock className="h-4 w-44 sm:w-64 rounded-md" />
              <SkeletonBlock className="h-3.5 w-16 rounded-md" />
            </div>
            <SkeletonBlock className="h-6 w-20 rounded-lg shrink-0" />
          </div>
          <SkeletonBlock className="h-3 w-3/4 rounded-md" />
          <div className="flex items-center gap-3 pt-0.5">
            <SkeletonBlock className="h-3 w-24 rounded-md" />
            <SkeletonBlock className="h-3 w-28 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Directory / Broadcasts / Inbox Rows Skeleton */
export function SkeletonListRows({ rows = 5, compact = false }: { rows?: number; compact?: boolean }) {
  return (
    <div className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={cn('flex items-center justify-between gap-3', compact ? 'px-3 py-2.5' : 'px-4 py-3.5')}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <SkeletonBlock className="h-9 w-9 rounded-full shrink-0" />
            <div className="space-y-1.5 min-w-0 flex-1">
              <SkeletonBlock className="h-3.5 w-40 sm:w-52 rounded-md" />
              <SkeletonBlock className="h-2.5 w-28 sm:w-64 rounded-md" />
            </div>
          </div>
          <SkeletonBlock className="h-6 w-20 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Chat / AI Advisor Skeleton Bubbles */
export function SkeletonChatMessages({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4 py-2">
      {Array.from({ length: rows }).map((_, i) => {
        const isRight = i % 2 === 0;
        return (
          <div key={i} className={cn('flex', isRight ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'rounded-2xl border p-3.5 space-y-2',
                isRight
                  ? 'w-[72%] sm:w-[48%] bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                  : 'w-[85%] sm:w-[68%] bg-white dark:bg-slate-900/40 border-slate-200 dark:border-slate-800',
              )}
            >
              <SkeletonBlock className="h-3 w-3/4 rounded-md" />
              <SkeletonBlock className="h-3 w-full rounded-md" />
              {!isRight && <SkeletonBlock className="h-3 w-1/2 rounded-md" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
