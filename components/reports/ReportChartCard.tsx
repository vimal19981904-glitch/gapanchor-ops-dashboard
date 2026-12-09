'use client';

import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ReportChartPoint } from '@/lib/reports/types';

interface ReportChartCardProps {
  title: string;
  primaryLabel: string;
  secondaryLabel?: string;
  series: ReportChartPoint[];
}

export function ReportChartCard({
  title,
  primaryLabel,
  secondaryLabel,
  series,
}: ReportChartCardProps) {
  return (
    <div className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-2.5 sm:p-4 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-xs bg-indigo-500" />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-xs bg-rose-500" />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          No chart data for the current filter selection.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
              />
              <Bar dataKey="primary" name={primaryLabel} fill="#6366f1" radius={[6, 6, 0, 0]} />
              {secondaryLabel && (
                <Bar dataKey="secondary" name={secondaryLabel} fill="#f43f5e" radius={[6, 6, 0, 0]} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
