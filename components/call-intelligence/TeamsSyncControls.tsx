'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';

interface NeedsReviewItem {
  id: string;
  transcriptId: string;
  meetingId: string | null;
  meetingTitle: string | null;
  meetingDate: string | null;
  durationMinutes: number;
  attendeeEmails: string | null;
  error: string | null;
}

interface SyncStatusData {
  connected: boolean;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  organizersChecked: string[];
  processedTotal: number;
  needsReviewCount: number;
  failedCount: number;
  pendingRetryCount: number;
  lastProcessed: number;
  needsReviewItems: NeedsReviewItem[];
}

interface TeamsSyncControlsProps {
  onSyncComplete?: () => void;
  compact?: boolean;
  className?: string;
}

export function TeamsSyncControls({
  onSyncComplete,
  compact = false,
  className = '',
}: TeamsSyncControlsProps) {
  const [syncing, setSyncing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [status, setStatus] = useState<SyncStatusData | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/teams/sync-transcripts', { cache: 'no-store' });
      const data = await res.json();
      if (data?.success && data?.status) {
        setStatus(data.status);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleSyncTeams = async () => {
    try {
      setSyncing(true);
      const res = await fetch('/api/teams/sync-transcripts', {
        method: 'POST',
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to sync Teams transcripts');
      }

      if (data.syncedCount > 0) {
        toast.success(data.message || `Synced ${data.syncedCount} new call transcripts!`);
      } else {
        toast.info(data.message || 'No new Teams transcripts found.');
      }

      await fetchStatus();
      if (onSyncComplete) onSyncComplete();
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || 'Error syncing Teams transcripts');
      await fetchStatus();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="relative inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleSyncTeams}
        disabled={syncing}
        style={{ borderColor: '#334155', color: '#0F172A' }}
        className={`crisp-border h-7 sm:h-10 flex items-center gap-1 sm:gap-2 px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-sm font-semibold bg-white hover:bg-slate-50 text-slate-900 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 dark:text-slate-200 border dark:border-slate-600 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? '!h-7 !px-2 !py-1 !text-[11px]' : ''
        } ${className}`}
        title="Sync completed Teams call transcripts directly from Microsoft Graph"
      >
        <RefreshCw className={`w-3 h-3 sm:w-4 sm:h-4 text-indigo-400 ${syncing ? 'animate-spin' : ''}`} />
        <span>{syncing ? 'Syncing...' : 'Sync now'}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPanelOpen((v) => !v);
          void fetchStatus();
        }}
        style={{ borderColor: '#334155', color: '#0F172A' }}
        className="crisp-border h-7 sm:h-10 inline-flex items-center gap-1.5 px-2.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-semibold border dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
        title="View Transcript Sync status"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            status?.lastError
              ? 'bg-red-500'
              : status?.connected
              ? 'bg-emerald-500'
              : 'bg-amber-500'
          }`}
        />
        <span>Transcript Sync</span>
        {status && status.needsReviewCount > 0 && (
          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
            {status.needsReviewCount}
          </span>
        )}
      </button>

      {panelOpen && (
        <div className="absolute right-0 top-full mt-2 z-50 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-xl text-left space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              {status?.lastError ? (
                <AlertCircle className="h-4 w-4 text-red-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
              <span>Transcript Sync (Every 5m)</span>
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Processed</div>
              <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                {status?.processedTotal ?? 0}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Needs Review</div>
              <div className="text-sm font-bold text-amber-700 dark:text-amber-400">
                {status?.needsReviewCount ?? 0}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Failures</div>
              <div className="text-sm font-bold text-red-700 dark:text-red-400">
                {status?.failedCount ?? 0}
              </div>
            </div>
          </div>

          <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>
                Last run:{' '}
                {status?.lastRunAt
                  ? new Date(status.lastRunAt).toLocaleString()
                  : 'Not run yet'}
              </span>
            </div>
            {status?.organizersChecked && status.organizersChecked.length > 0 && (
              <div className="text-[10.5px] text-slate-500 truncate">
                Organiser: {status.organizersChecked.join(', ')}
              </div>
            )}
            {status?.lastError && (
              <p className="rounded bg-red-50 dark:bg-red-950/40 px-2 py-1 text-[11px] text-red-700 dark:text-red-300">
                {status.lastError}
              </p>
            )}
          </div>

          {status?.needsReviewItems && status.needsReviewItems.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Needs Review ({status.needsReviewItems.length})
              </div>
              <ul className="max-h-36 overflow-y-auto space-y-1.5">
                {status.needsReviewItems.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-md border border-amber-200 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/20 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {item.meetingTitle || 'Teams Meeting'}
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                      {item.attendeeEmails || 'No external email'} · {item.durationMinutes}m
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncTeams}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync now'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
