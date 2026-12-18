import React from 'react';
import { SkeletonBlock, SkeletonKPI, SkeletonCard } from '@/components/ui/Skeleton';

export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-white dark:bg-[#070B19] text-slate-700 dark:text-slate-200 w-full">
      <div className="w-full max-w-full px-2 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
        {/* Top Header Bar Skeleton */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="w-9 h-9 rounded-xl" />
            <div className="space-y-1.5">
              <SkeletonBlock className="h-5 w-40 sm:w-48 rounded-lg" />
              <SkeletonBlock className="h-3 w-28 rounded-md" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-24 rounded-xl" />
            <SkeletonBlock className="w-9 h-9 rounded-xl" />
          </div>
        </div>

        {/* Top 4 KPI Cards Skeleton */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <SkeletonKPI />
          <SkeletonKPI />
          <SkeletonKPI />
          <SkeletonKPI />
        </div>

        {/* Main Workspace Cards Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8">
            <SkeletonCard />
          </div>
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/70 p-4 sm:p-5 space-y-3">
            <SkeletonBlock className="h-4 w-36 rounded-md" />
            <SkeletonBlock className="h-12 w-full rounded-xl" />
            <SkeletonBlock className="h-12 w-full rounded-xl" />
            <SkeletonBlock className="h-12 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
