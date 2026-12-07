import React from 'react';

export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 w-full">
      <div className="w-full max-w-full px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6 animate-pulse">
        {/* Top Header Bar Skeleton */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-800/80" />
            <div className="space-y-1.5">
              <div className="h-5 w-44 rounded-lg bg-slate-800/80" />
              <div className="h-3 w-28 rounded bg-slate-800/60" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-24 rounded-xl bg-slate-800/70" />
            <div className="w-9 h-9 rounded-xl bg-slate-800/80" />
          </div>
        </div>

        {/* Top 4 KPI Cards Skeleton */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800/80 space-y-3"
            >
              <div className="h-3 w-24 rounded bg-slate-800/80" />
              <div className="h-7 w-20 rounded-lg bg-slate-800" />
              <div className="h-2.5 w-32 rounded bg-slate-800/60" />
            </div>
          ))}
        </div>

        {/* Main Workspace Cards Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-64 rounded-2xl bg-slate-900/70 border border-slate-800/80 p-5 space-y-4">
            <div className="h-4 w-48 rounded bg-slate-800" />
            <div className="h-44 w-full rounded-xl bg-slate-800/50" />
          </div>
          <div className="lg:col-span-4 h-64 rounded-2xl bg-slate-900/70 border border-slate-800/80 p-5 space-y-4">
            <div className="h-4 w-36 rounded bg-slate-800" />
            <div className="space-y-2.5">
              <div className="h-10 rounded-xl bg-slate-800/60" />
              <div className="h-10 rounded-xl bg-slate-800/60" />
              <div className="h-10 rounded-xl bg-slate-800/60" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
