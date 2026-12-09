'use client';

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  Briefcase,
  Calendar,
  CheckSquare,
  Code2,
  DollarSign,
  FileSpreadsheet,
  GraduationCap,
  Lock,
  MessageSquare,
  Send,
  Smartphone,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { REPORT_MODULES, getReportModuleConfig } from '@/lib/reports/registry';
import { ReportModuleId, ReportQueryPayload, ReportQueryResult } from '@/lib/reports/types';
import { ReportFilterBar } from '@/components/reports/ReportFilterBar';
import { ReportChartCard } from '@/components/reports/ReportChartCard';
import { ReportDataTable } from '@/components/reports/ReportDataTable';
import { ExportPreviewItem, ExportPreviewModal } from '@/components/reports/ExportPreviewModal';

const MODULE_ICONS: Record<ReportModuleId, React.ComponentType<{ className?: string }>> = {
  inquiry_intelligence: MessageSquare,
  opspeak_analytics: BarChart3,
  finance_intelligence: DollarSign,
  whatsapp_sessions: Smartphone,
  whatsapp_broadcast: Send,
  task_recurrence: CheckSquare,
  job_support: Briefcase,
  operations: Code2,
  training_operations: GraduationCap,
  calendar: Calendar,
};

export default function ReportsPage() {
  const [counts, setCounts] = useState<Record<string, { count: number; accessible: boolean }>>({});
  const [assignees, setAssignees] = useState<Array<{ id: string; name: string }>>([]);
  const [loadingSummary, setLoadingSummary] = useState(true);

  const [activeModuleId, setActiveModuleId] = useState<ReportModuleId>('inquiry_intelligence');
  const [selectedForExport, setSelectedForExport] = useState<ReportModuleId[]>(['inquiry_intelligence']);

  const activeConfig = useMemo(() => getReportModuleConfig(activeModuleId), [activeModuleId]);

  const [filters, setFilters] = useState<ReportQueryPayload>({
    moduleId: 'inquiry_intelligence',
    datePreset: 'all',
    search: '',
    status: 'ALL',
    assignedTo: 'ALL',
    logic: 'AND',
    conditions: [],
    moduleFilters: {},
    sortBy: 'messageTimestamp',
    sortDir: 'desc',
    page: 1,
    pageSize: 20,
  });

  const [visibleColumnsByModule, setVisibleColumnsByModule] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const m of REPORT_MODULES) {
      init[m.id] = m.columns.filter((c) => c.defaultVisible).map((c) => c.key);
    }
    return init;
  });

  const [queryResult, setQueryResult] = useState<ReportQueryResult | null>(null);
  const [loadingQuery, setLoadingQuery] = useState(false);

  // Export preview modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModulesPending, setExportModulesPending] = useState<ReportModuleId[]>([]);
  const [exportPreview, setExportPreview] = useState<ExportPreviewItem[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);

  // Load summary counts & assignees
  useEffect(() => {
    setLoadingSummary(true);
    fetch('/api/reports/query', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          setCounts(data.counts || {});
          setAssignees(data.assignees || []);
          // Switch activeModuleId if first default is locked
          const firstAccessible = REPORT_MODULES.find((m) => data.counts?.[m.id]?.accessible !== false);
          if (firstAccessible && data.counts?.inquiry_intelligence?.accessible === false) {
            handleSelectModule(firstAccessible.id);
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingSummary(false));
  }, []);

  const handleSelectModule = (modId: ReportModuleId) => {
    if (counts[modId]?.accessible === false) {
      toast.error('You do not have permission to access this report category.');
      return;
    }
    const cfg = getReportModuleConfig(modId);
    setActiveModuleId(modId);
    setFilters({
      moduleId: modId,
      datePreset: 'all',
      search: '',
      status: 'ALL',
      assignedTo: 'ALL',
      logic: 'AND',
      conditions: [],
      moduleFilters: {},
      sortBy: cfg.defaultSortBy,
      sortDir: 'desc',
      page: 1,
      pageSize: 20,
    });
  };

  // Fetch active module report data
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingQuery(true);
      try {
        const res = await fetch('/api/reports/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(filters),
        });
        const data = await res.json();
        if (data.success) {
          setQueryResult(data);
        } else if (res.status !== 403) {
          toast.error(data.error || 'Failed to load report');
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          toast.error('Report query error');
        }
      } finally {
        setLoadingQuery(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters]);

  const toggleModuleForExport = (modId: ReportModuleId) => {
    setSelectedForExport((prev) =>
      prev.includes(modId) ? prev.filter((m) => m !== modId) : [...prev, modId]
    );
  };

  const openExportPreview = useCallback(
    async (modIds: ReportModuleId[]) => {
      if (modIds.length === 0) {
        toast.error('Select at least one report category to export.');
        return;
      }
      setExportModulesPending(modIds);
      setExportModalOpen(true);
      setLoadingPreview(true);
      try {
        const payload = {
          previewOnly: true,
          modules: modIds.map((id) => ({
            moduleId: id,
            selectedColumns: visibleColumnsByModule[id],
            filters: id === activeModuleId ? filters : { moduleId: id },
          })),
        };
        const res = await fetch('/api/reports/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.success) {
          setExportPreview(data.preview || []);
        } else {
          toast.error(data.error || 'Failed to preview export');
          setExportModalOpen(false);
        }
      } catch {
        toast.error('Failed to preview export');
        setExportModalOpen(false);
      } finally {
        setLoadingPreview(false);
      }
    },
    [activeModuleId, filters, visibleColumnsByModule]
  );

  const handleConfirmDownload = async () => {
    setDownloadingExport(true);
    try {
      const payload = {
        previewOnly: false,
        modules: exportModulesPending.map((id) => ({
          moduleId: id,
          selectedColumns: visibleColumnsByModule[id],
          filters: id === activeModuleId ? filters : { moduleId: id },
        })),
      };
      const res = await fetch('/api/reports/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      a.href = url;
      a.download = match ? match[1] : `GapAnchor-Reports-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Excel workbook downloaded');
      setExportModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Excel export failed');
    } finally {
      setDownloadingExport(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#050811] text-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#080D1B]/90 backdrop-blur-md">
        <div className="w-full px-3 sm:px-5 lg:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 no-underline shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
              Centralized Reports
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => openExportPreview(selectedForExport)}
              disabled={selectedForExport.length === 0}
              className="hidden sm:inline-flex"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Export Combined ({selectedForExport.length})</span>
            </Button>
            <NavDrawerButton />
          </div>
        </div>
      </header>

      <main className="w-full px-2.5 sm:px-5 lg:px-6 py-2.5 sm:py-5 space-y-3 sm:space-y-5">
        {/* 10 Report Categories Grid */}
        <section className="space-y-1.5 sm:space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Report Categories (10)
            </h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openExportPreview(selectedForExport)}
              disabled={selectedForExport.length === 0}
              className="sm:hidden h-7 px-2 text-[11px]"
            >
              <FileSpreadsheet className="w-3 h-3 text-emerald-600" />
              <span>Export ({selectedForExport.length})</span>
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
            {REPORT_MODULES.map((mod) => {
              const Icon = MODULE_ICONS[mod.id];
              const info = counts[mod.id];
              const isLocked = info?.accessible === false;
              const isActive = activeModuleId === mod.id;
              const isChecked = selectedForExport.includes(mod.id);

              return (
                <div
                  key={mod.id}
                  onClick={() => !isLocked && handleSelectModule(mod.id)}
                  className={`rounded-2xl border p-3 sm:p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    isLocked
                      ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/30'
                      : isActive
                      ? 'border-indigo-500 dark:border-cyan-400 bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-indigo-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                        {isLocked ? <Lock className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                      </div>
                      <span className="text-xs font-bold leading-tight line-clamp-2 sm:truncate">{mod.title}</span>
                    </div>
                    {!isLocked && (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleModuleForExport(mod.id)}
                        aria-label={`Include ${mod.title} in combined export`}
                        title="Include in combined Excel export"
                        className="rounded accent-indigo-600 mt-0.5 shrink-0 cursor-pointer"
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">{mod.shortTitle}</span>
                    <Badge variant="outline" className="text-[10px] px-2 py-0.5">
                      {loadingSummary ? '…' : mod.id === 'calendar' ? 'Live' : info?.count ?? 0}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Active Report Workspace */}
        <section className="space-y-2.5 sm:space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                {activeConfig.title}
              </h2>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
                {activeConfig.description}
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => openExportPreview([activeModuleId])}
              className="h-7 sm:h-9 px-2.5 sm:px-3 text-[11px] sm:text-xs bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Export {activeConfig.shortTitle}</span>
            </Button>
          </div>

          {/* KPI Strip */}
          {queryResult && queryResult.kpis.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-3">
              {queryResult.kpis.map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 px-2.5 py-1.5 sm:px-4 sm:py-3 shadow-sm flex items-center justify-between sm:block"
                >
                  <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {kpi.label}
                  </div>
                  <div className="text-sm sm:text-xl font-extrabold text-slate-900 dark:text-white sm:mt-0.5">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Filter Bar */}
          <ReportFilterBar
            config={activeConfig}
            filters={filters}
            assignees={assignees}
            onChange={setFilters}
            onClear={() => handleSelectModule(activeModuleId)}
          />

          {/* Recharts Visualization */}
          {queryResult && (
            <ReportChartCard
              title={queryResult.chartTitle}
              primaryLabel={queryResult.chartPrimaryLabel}
              secondaryLabel={queryResult.chartSecondaryLabel}
              series={queryResult.chartSeries}
            />
          )}

          {/* TanStack Data Table */}
          <ReportDataTable
            columns={activeConfig.columns}
            rows={queryResult?.rows || []}
            visibleColumns={visibleColumnsByModule[activeModuleId] || []}
            onChangeVisibleColumns={(next) =>
              setVisibleColumnsByModule((prev) => ({ ...prev, [activeModuleId]: next }))
            }
            sortBy={filters.sortBy || activeConfig.defaultSortBy}
            sortDir={filters.sortDir || 'desc'}
            onSortChange={(colKey) =>
              setFilters((prev) => ({
                ...prev,
                sortBy: colKey,
                sortDir: prev.sortBy === colKey && prev.sortDir === 'desc' ? 'asc' : 'desc',
                page: 1,
              }))
            }
            page={queryResult?.page || filters.page || 1}
            pageSize={filters.pageSize || 20}
            totalCount={queryResult?.totalCount || 0}
            onPageChange={(page) => setFilters((prev) => ({ ...prev, page }))}
            onPageSizeChange={(pageSize) =>
              setFilters((prev) => ({ ...prev, pageSize, page: 1 }))
            }
            loading={loadingQuery}
          />
        </section>
      </main>

      <ExportPreviewModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        preview={exportPreview}
        loadingPreview={loadingPreview}
        downloading={downloadingExport}
        onConfirmExport={handleConfirmDownload}
      />
    </div>
  );
}
