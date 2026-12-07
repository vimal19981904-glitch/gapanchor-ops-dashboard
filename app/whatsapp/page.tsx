'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogOut,
  MessageSquare,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import WhatsAppInboxPanel from '@/components/whatsapp/WhatsAppInboxPanel';
import { NavDrawerButton } from '@/components/NavigationContext';

interface WhatsAppAccountItem {
  id: string;
  label: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  status: 'DISCONNECTED' | 'QR_PENDING' | 'CONNECTING' | 'CONNECTED' | string;
  qrCode: string | null;
  hasSavedSession: boolean;
  allowedNumbers: string[];
  consecutiveErrors: number;
  lastConnectedAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  isDefault: boolean;
  createdAt: string;
}

interface WhatsAppMessageItem {
  id: string;
  accountId: string;
  direction: string;
  phone: string;
  pushName: string | null;
  body: string;
  status: string;
  createdAt: string;
}

const STATUS_BADGE: Record<string, string> = {
  CONNECTED: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  QR_PENDING: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  CONNECTING: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  DISCONNECTED: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
};

export default function WhatsAppSessionsPage() {
  const router = useRouter();
  const [navigatingDashboard, setNavigatingDashboard] = useState(false);
  const [accounts, setAccounts] = useState<WhatsAppAccountItem[]>([]);
  const [messages, setMessages] = useState<WhatsAppMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'inbox' | 'sessions'>('inbox');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);

  // Add account modal
  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newAllowed, setNewAllowed] = useState('');
  const [creating, setCreating] = useState(false);

  // Test send message state
  const [sendAccountId, setSendAccountId] = useState('');
  const [sendPhone, setSendPhone] = useState('');
  const [sendText, setSendText] = useState('');
  const [sending, setSending] = useState(false);

  const fetchSessions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/whatsapp-sessions', { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        const list: WhatsAppAccountItem[] = json.accounts || [];
        setAccounts(list);
        setMessages(json.messages || []);

        setSelectedAccountId((prev) => {
          if (prev && list.some((a) => a.id === prev)) return prev;
          const pending = list.find((a) => a.status === 'QR_PENDING' || a.qrCode);
          return pending?.id ?? list[0]?.id ?? null;
        });

        setSendAccountId((prev) => {
          if (prev && list.some((a) => a.id === prev && a.status === 'CONNECTED')) return prev;
          return list.find((a) => a.status === 'CONNECTED')?.id ?? prev;
        });
      } else if (!silent) {
        toast.error(json.error || 'Failed to load WhatsApp accounts');
      }
    } catch {
      if (!silent) toast.error('Network error loading WhatsApp accounts');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSessions(false);
  }, [fetchSessions]);

  // Auto-poll every 3s whenever any account is connecting / awaiting QR scan, else 12s
  const hasPendingSession = useMemo(
    () => accounts.some((a) => a.status === 'QR_PENDING' || a.status === 'CONNECTING'),
    [accounts],
  );

  useEffect(() => {
    const interval = setInterval(() => {
      void fetchSessions(true);
    }, hasPendingSession ? 3000 : 12000);
    return () => clearInterval(interval);
  }, [fetchSessions, hasPendingSession]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? accounts[0] ?? null,
    [accounts, selectedAccountId],
  );

  // Convert raw Baileys QR string into crisp data URL locally
  useEffect(() => {
    let active = true;
    const rawQr = selectedAccount?.qrCode;
    if (!rawQr) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(rawQr, { width: 260, margin: 2 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [selectedAccount?.qrCode]);

  const triggerSessionAction = async (
    accountId: string,
    action: 'start' | 'stop' | 'logout',
  ) => {
    setBusyAccountId(accountId);
    try {
      const res = await fetch('/api/whatsapp-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accountId }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || `Action "${action}" failed`);
        return;
      }
      if (action === 'start') {
        setSelectedAccountId(accountId);
        toast.success('Requested QR session on worker. QR code will appear within a few seconds.');
      } else if (action === 'logout') {
        toast.success('WhatsApp account logged out and session keys cleared.');
      } else {
        toast.success('WhatsApp session stopped.');
      }
      await fetchSessions(true);
    } catch {
      toast.error('Failed to send session command');
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const allowedNumbers = newAllowed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/whatsapp-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          label: newLabel.trim() || 'GapLink WhatsApp Desk',
          allowedNumbers,
          autoConnect: true,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to add WhatsApp account');
        return;
      }
      toast.success('WhatsApp account created & queued for QR pairing.');
      setAddOpen(false);
      setNewLabel('');
      setNewAllowed('');
      if (json.account?.id) setSelectedAccountId(json.account.id);
      await fetchSessions(true);
    } catch {
      toast.error('Network error creating WhatsApp account');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    setBusyAccountId(accountId);
    try {
      const res = await fetch(`/api/whatsapp-sessions?id=${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to remove account');
        return;
      }
      toast.success('WhatsApp account removed');
      await fetchSessions(true);
    } catch {
      toast.error('Failed to delete account');
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendAccountId || !sendPhone.trim() || !sendText.trim()) {
      toast.error('Select a connected account, enter phone & message');
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/whatsapp-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_message',
          accountId: sendAccountId,
          phone: sendPhone,
          text: sendText,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || 'Failed to queue WhatsApp message');
        return;
      }
      toast.success('Message queued for immediate WhatsApp delivery.');
      setSendText('');
      await fetchSessions(true);
    } catch {
      toast.error('Network error sending message');
    } finally {
      setSending(false);
    }
  };

  const connectedCount = accounts.filter((a) => a.status === 'CONNECTED').length;
  const pendingCount = accounts.filter(
    (a) => a.status === 'QR_PENDING' || a.status === 'CONNECTING',
  ).length;
  const disconnectedCount = accounts.filter((a) => a.status === 'DISCONNECTED').length;

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 w-full">
      <div className="w-full max-w-full px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                disabled={navigatingDashboard}
                onMouseEnter={() => router.prefetch('/')}
                onClick={() => {
                  setNavigatingDashboard(true);
                  router.push('/');
                }}
                className="group flex items-center justify-center w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/50 text-slate-300 hover:text-white transition-all shrink-0 cursor-pointer disabled:opacity-75"
              >
                {navigatingDashboard ? (
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                ) : (
                  <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                )}
                <span className="text-xs font-semibold hidden md:inline ml-1.5">
                  {navigatingDashboard ? 'Opening...' : 'Dashboard'}
                </span>
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-2xl font-bold sm:font-black tracking-tight text-white truncate">
                  WhatsApp Session
                </h1>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 ml-auto shrink-0">
            <button
              onClick={() => void fetchSessions(false)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/60 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              onClick={() => setAddOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add WhatsApp Account</span>
            </button>
            <div className="hidden sm:block shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Total Accounts
            </span>
            <p className="text-2xl font-black text-white mt-1">{accounts.length}</p>
            <span className="text-[11px] text-slate-500">Isolated Baileys Sessions</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-emerald-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Connected Online
            </span>
            <p className="text-2xl font-black text-emerald-400 mt-1">{connectedCount}</p>
            <span className="text-[11px] text-slate-500">Ready for Broadcasts & Chat</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-amber-500/20">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Awaiting QR / Sync
            </span>
            <p className="text-2xl font-black text-amber-400 mt-1">{pendingCount}</p>
            <span className="text-[11px] text-slate-500">Auto-polling every 3s</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Disconnected
            </span>
            <p className="text-2xl font-black text-slate-300 mt-1">{disconnectedCount}</p>
            <span className="text-[11px] text-slate-500">Paused or Logged Out</span>
          </div>
        </div>

        {/* Workspace Mode Tabs: WhatsApp CRM Inbox vs Sessions & QR Pairing */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              activeTab === 'inbox'
                ? 'bg-cyan-600 text-white border-cyan-500 shadow-lg shadow-cyan-500/20'
                : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:bg-slate-800/80'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>WhatsApp Inbox</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sessions')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              activeTab === 'sessions'
                ? 'bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/20'
                : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:bg-slate-800/80'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Sessions &amp; QR Pairing</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {pendingCount}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'inbox' ? (
          <WhatsAppInboxPanel
            accounts={accounts}
            onSwitchToSessions={() => setActiveTab('sessions')}
          />
        ) : (
        /* Main Split Grid */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Accounts List */}
          <div className="lg:col-span-2 space-y-3">
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                  Configured WhatsApp Accounts
                </h2>
                <span className="text-[11px] text-slate-400">
                  Watchdog checks every 2m (5m stale timeout)
                </span>
              </div>

              {loading && accounts.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                  Loading WhatsApp sessions...
                </div>
              ) : accounts.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-700/70 rounded-xl space-y-2">
                  <QrCode className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-sm font-semibold text-white">No WhatsApp account linked yet</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Add your GapLink WhatsApp account, generate a QR code via the Oracle worker, and scan from WhatsApp Linked Devices.
                  </p>
                  <button
                    onClick={() => setAddOpen(true)}
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add First Account
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {accounts.map((acc) => {
                    const isSelected = selectedAccount?.id === acc.id;
                    const busy = busyAccountId === acc.id;
                    const badgeClass =
                      STATUS_BADGE[acc.status] || STATUS_BADGE.DISCONNECTED;

                    return (
                      <div
                        key={acc.id}
                        onClick={() => setSelectedAccountId(acc.id)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-slate-800/80 border-emerald-500/50 shadow-md'
                            : 'bg-slate-950/50 border-slate-800/70 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-white">
                                {acc.label || 'WhatsApp Desk'}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeClass}`}
                              >
                                {acc.status}
                              </span>
                              {acc.isDefault && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                  Default
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3 text-xs text-slate-400 flex-wrap">
                              <span className="flex items-center gap-1">
                                {acc.status === 'CONNECTED' ? (
                                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <WifiOff className="w-3.5 h-3.5 text-slate-500" />
                                )}
                                {acc.phoneNumber ? `+${acc.phoneNumber}` : 'Not paired yet'}
                              </span>
                              {acc.displayName && (
                                <span className="text-slate-300">({acc.displayName})</span>
                              )}
                              {acc.consecutiveErrors > 0 && (
                                <span className="text-amber-400 flex items-center gap-1">
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  {acc.consecutiveErrors} error(s)
                                </span>
                              )}
                            </div>

                            {acc.lastErrorMessage && (
                              <p className="text-[11px] text-rose-400">
                                Last disconnect: {acc.lastErrorMessage}
                              </p>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1.5 flex-wrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {acc.status === 'DISCONNECTED' ? (
                              <button
                                disabled={busy}
                                onClick={() => void triggerSessionAction(acc.id, 'start')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5" />
                                Connect / QR
                              </button>
                            ) : (
                              <button
                                disabled={busy}
                                onClick={() => void triggerSessionAction(acc.id, 'stop')}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 disabled:opacity-50 cursor-pointer"
                              >
                                <Power className="w-3.5 h-3.5" />
                                Stop
                              </button>
                            )}

                            <button
                              disabled={busy}
                              onClick={() => void triggerSessionAction(acc.id, 'logout')}
                              title="Unlink device & wipe encrypted Postgres Signal keys"
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 disabled:opacity-50 cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              Unlink
                            </button>

                            <button
                              disabled={busy}
                              onClick={() => void handleDeleteAccount(acc.id)}
                              title="Delete account"
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Live Message Feed */}
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cyan-400" />
                Recent WhatsApp Traffic ({messages.length})
              </h2>

              {messages.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No inbound or outbound messages recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70 max-h-80 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              m.direction === 'INBOUND'
                                ? 'bg-cyan-500/15 text-cyan-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {m.direction}
                          </span>
                          <span className="font-semibold text-white">
                            {m.pushName ? `${m.pushName} (+${m.phone})` : `+${m.phone}`}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {new Date(m.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-slate-300 break-words">{m.body}</p>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: QR Pairing & Quick Send */}
          <div className="space-y-4">
            {/* QR Card */}
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <QrCode className="w-4 h-4 text-amber-400" />
                Live QR Device Pairing
              </h2>

              {!selectedAccount ? (
                <p className="text-xs text-slate-400">Select or add an account to pair via QR.</p>
              ) : selectedAccount.status === 'CONNECTED' ? (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                  <p className="text-sm font-bold text-white">
                    {selectedAccount.label || 'Account'} is Connected
                  </p>
                  <p className="text-xs text-emerald-300">
                    +{selectedAccount.phoneNumber || 'Paired'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Auto-reconnect watchdog is actively monitoring this socket.
                  </p>
                </div>
              ) : qrDataUrl ? (
                <div className="space-y-3 text-center">
                  <div className="bg-white p-3 rounded-xl inline-block mx-auto shadow-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrDataUrl} alt="WhatsApp Pairing QR" className="w-56 h-56" />
                  </div>
                  <p className="text-xs text-slate-300">
                    Open WhatsApp &rarr; <strong>Linked Devices</strong> &rarr;{' '}
                    <strong>Link a Device</strong> and scan above.
                  </p>
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-2">
                  {selectedAccount.status === 'QR_PENDING' || selectedAccount.status === 'CONNECTING' ? (
                    <>
                      <Loader2 className="w-7 h-7 animate-spin text-amber-400 mx-auto" />
                      <p className="text-xs font-semibold text-white">
                        Waiting for Oracle Worker to stream QR...
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Ensure the persistent worker (`gaplink-wacrm-worker`) is running on your Oracle VM.
                      </p>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-7 h-7 text-slate-500 mx-auto" />
                      <p className="text-xs text-slate-400">
                        Click <strong>Connect / QR</strong> on an account to start Baileys pairing.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Quick Test Send */}
            <form
              onSubmit={handleSendTest}
              className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-3"
            >
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-400" />
                Send Quick WhatsApp Message
              </h2>

              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-400">
                  From WhatsApp Account
                </label>
                <select
                  value={sendAccountId}
                  onChange={(e) => setSendAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                >
                  <option value="">Select connected account...</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id} disabled={acc.status !== 'CONNECTED'}>
                      {acc.label || 'Account'} ({acc.status}
                      {acc.phoneNumber ? ` · +${acc.phoneNumber}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-400">
                  Recipient Phone (with country code)
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={sendPhone}
                    onChange={(e) => setSendPhone(e.target.value)}
                    placeholder="e.g. 919876543210"
                    className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-400">Message</label>
                <textarea
                  rows={3}
                  value={sendText}
                  onChange={(e) => setSendText(e.target.value)}
                  placeholder="Hi from GapLink CRM..."
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                />
              </div>

              <button
                type="submit"
                disabled={sending || connectedCount === 0}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send Message
              </button>
            </form>
          </div>
        </div>
        )}
      </div>

      {/* Add Account Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700/70 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Add WhatsApp Account</h3>
              <button
                onClick={() => setAddOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateAccount} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Account Label
                </label>
                <input
                  type="text"
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. GapLink Admissions Desk"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Allowed Numbers Allowlist (optional comma-separated)
                </label>
                <input
                  type="text"
                  value={newAllowed}
                  onChange={(e) => setNewAllowed(e.target.value)}
                  placeholder="e.g. 919876543210, 14155550100"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Creating...' : 'Create & Generate QR'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
