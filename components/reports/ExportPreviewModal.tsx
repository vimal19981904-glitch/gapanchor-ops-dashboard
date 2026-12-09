'use client';

import React from 'react';
import { FileSpreadsheet, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ExportPreviewItem {
  moduleId: string;
  title: string;
  worksheetName: string;
  rowCount: number;
  columnCount: number;
}

interface ExportPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  preview: ExportPreviewItem[];
  loadingPreview: boolean;
  downloading: boolean;
  onConfirmExport: () => void;
}

export function ExportPreviewModal({
  isOpen,
  onClose,
  preview,
  loadingPreview,
  downloading,
  onConfirmExport,
}: ExportPreviewModalProps) {
  if (!isOpen) return null;

  const totalRows = preview.reduce((s, p) => s + p.rowCount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Excel Export Preview"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-2xl overflow-hidden"
      >
        <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Excel Export Preview
            </h3>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </Button>
        </header>

        <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto text-xs">
          {loadingPreview ? (
            <div className="py-8 flex items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Preparing workbook summary...</span>
            </div>
          ) : (
            <>
              <p className="text-slate-600 dark:text-slate-400">
                The following worksheets will be generated in your <strong>.xlsx</strong> workbook using all matching filtered records and selected columns:
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {preview.map((item) => (
                  <div key={item.moduleId} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{item.title}</div>
                      <div className="text-[11px] text-slate-500">
                        Sheet: <span className="font-mono">{item.worksheetName}</span> • {item.columnCount} columns
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold">
                      {item.rowCount} rows
                    </span>
                  </div>
                ))}
              </div>
              <div className="text-right font-semibold text-slate-700 dark:text-slate-300">
                Total: {totalRows} rows across {preview.length} worksheet{preview.length > 1 ? 's' : ''}
              </div>
            </>
          )}
        </div>

        <footer className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={loadingPreview || downloading || preview.length === 0}
            onClick={onConfirmExport}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {downloading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating Excel...</span>
              </>
            ) : (
              <>
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Download .xlsx</span>
              </>
            )}
          </Button>
        </footer>
      </div>
    </div>
  );
}
