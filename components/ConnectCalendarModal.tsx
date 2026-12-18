'use client';

import React, { useState } from 'react';
import { X, Calendar, ShieldCheck, ExternalLink, Loader2 } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConnected?: (email: string) => void;
  defaultEmail?: string;
}

export default function ConnectCalendarModal({ isOpen, onClose }: Props) {
  const [redirecting, setRedirecting] = useState(false);

  if (!isOpen) return null;

  const handleConnectMicrosoft = () => {
    setRedirecting(true);
    window.location.href = `/api/auth/microsoft/connect?email=${encodeURIComponent(
      'contact@gapanchor.com',
    )}&redirectTo=${encodeURIComponent('/calendar')}`;
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-md z-[9999] flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88dvh] overflow-y-auto my-auto rounded-3xl border border-slate-200 dark:border-cyan-500/40 bg-white dark:bg-[#0b1329] p-5 sm:p-7 shadow-2xl animate-slide-up text-slate-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200 dark:border-slate-700/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-cyan-500/20 border border-indigo-200 dark:border-cyan-500/40 text-indigo-600 dark:text-cyan-300 flex items-center justify-center shrink-0">
              <Calendar size={20} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold">GapAnchor Calendar Integration</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Synchronized exclusively with contact@gapanchor.com
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 rounded-2xl border border-indigo-200 dark:border-cyan-500/30 bg-indigo-50/70 dark:bg-cyan-500/10 mb-5 space-y-2 text-xs">
          <p className="font-bold text-indigo-700 dark:text-cyan-300 flex items-center gap-1.5">
            <ShieldCheck size={14} /> Official Microsoft 365 Mailbox Lock
          </p>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            GapAnchor CRM only synchronizes events from{' '}
            <strong className="font-mono">contact@gapanchor.com</strong> via Microsoft Graph
            OAuth. Personal Google or secondary calendars are permanently disabled.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleConnectMicrosoft}
            disabled={redirecting}
            className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-60 cursor-pointer"
          >
            {redirecting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Redirecting to Microsoft…</span>
              </>
            ) : (
              <>
                <ExternalLink size={14} />
                <span>Authorize contact@gapanchor.com</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
