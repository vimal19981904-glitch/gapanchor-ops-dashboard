'use client';

import React, { useMemo, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  ColumnDef,
} from '@tanstack/react-table';
import { ArrowUpDown, ChevronLeft, ChevronRight, Columns3 } from 'lucide-react';
import { ReportColumnDef } from '@/lib/reports/types';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

interface ReportDataTableProps {
  columns: ReportColumnDef[];
  rows: Record<string, any>[];
  visibleColumns: string[];
  onChangeVisibleColumns: (next: string[]) => void;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  onSortChange: (colKey: string) => void;
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  loading: boolean;
}

function formatCellValue(val: any, type: ReportColumnDef['type']) {
  if (val === null || val === undefined || val === '') {
    return <span className="text-slate-400">—</span>;
  }
  if (type === 'date') {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  if (type === 'currency') {
    const num = Number(val);
    return Number.isNaN(num) ? String(val) : `₹${num.toLocaleString('en-IN')}`;
  }
  if (type === 'number') {
    const num = Number(val);
    return Number.isNaN(num) ? String(val) : num.toLocaleString('en-IN');
  }
  if (type === 'status') {
    return <Badge variant="secondary">{String(val)}</Badge>;
  }
  return <span className="line-clamp-2">{String(val)}</span>;
}

export function ReportDataTable({
  columns,
  rows,
  visibleColumns,
  onChangeVisibleColumns,
  sortBy,
  sortDir,
  onSortChange,
  page,
  pageSize,
  totalCount,
  onPageChange,
  onPageSizeChange,
  loading,
}: ReportDataTableProps) {
  const [colMenuOpen, setColMenuOpen] = useState(false);

  const activeDefs = useMemo(
    () => columns.filter((c) => visibleColumns.includes(c.key)),
    [columns, visibleColumns]
  );

  const tableColumns = useMemo<ColumnDef<Record<string, any>>[]>(
    () =>
      activeDefs.map((col) => ({
        id: col.key,
        accessorKey: col.key,
        header: () =>
          col.sortable ? (
            <button
              type="button"
              onClick={() => onSortChange(col.key)}
              className="inline-flex items-center gap-1 font-bold text-left hover:text-indigo-600 dark:hover:text-cyan-400 cursor-pointer"
            >
              <span>{col.label}</span>
              <ArrowUpDown
                className={`w-3.5 h-3.5 ${
                  sortBy === col.key ? 'text-indigo-600 dark:text-cyan-400' : 'opacity-40'
                }`}
              />
            </button>
          ) : (
            <span className="font-bold">{col.label}</span>
          ),
        cell: (info) => formatCellValue(info.getValue(), col.type),
      })),
    [activeDefs, sortBy, sortDir, onSortChange]
  );

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
  });

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const toggleColumn = (key: string) => {
    if (visibleColumns.includes(key)) {
      if (visibleColumns.length <= 1) return;
      onChangeVisibleColumns(visibleColumns.filter((k) => k !== key));
    } else {
      onChangeVisibleColumns([...visibleColumns, key]);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 shadow-sm overflow-hidden">
      {/* Table Top Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs text-slate-600 dark:text-slate-400">
          Showing <strong className="text-slate-900 dark:text-white">{rows.length}</strong> of{' '}
          <strong className="text-slate-900 dark:text-white">{totalCount}</strong> matching records
        </div>

        <div className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setColMenuOpen((o) => !o)}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span>Columns ({visibleColumns.length}/{columns.length})</span>
          </Button>
          {colMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-2.5 z-30 space-y-1.5 max-h-72 overflow-y-auto">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1 pb-1 border-b border-slate-200 dark:border-slate-800">
                Visible & Export Columns
              </div>
              {columns.map((c) => (
                <label
                  key={c.key}
                  className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={visibleColumns.includes(c.key)}
                    onChange={() => toggleColumn(c.key)}
                    className="rounded accent-indigo-600"
                  />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => (
                  <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i}>
                  <td colSpan={activeDefs.length} className="px-4 py-3">
                    <div className="h-5 rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={activeDefs.length} className="px-4 py-10 text-center text-slate-500">
                  No records match the selected filters.
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className="px-4 py-3 text-slate-700 dark:text-slate-200 max-w-[260px]"
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap text-xs">
        <div className="flex items-center gap-2">
          <span className="text-slate-500">Rows per page:</span>
          <Select
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-8 w-20 text-xs"
          >
            {[10, 20, 50, 100].map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </Button>
          <span className="text-slate-600 dark:text-slate-300 font-medium">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
