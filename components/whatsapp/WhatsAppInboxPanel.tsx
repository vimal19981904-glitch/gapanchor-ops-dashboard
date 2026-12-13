'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Loader2,
  MessageSquare,
  Phone,
  QrCode,
  RefreshCw,
  Search,
  Send,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';

export interface InboxAccountSummary {
  id: string;
  label: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  status: string;
}

interface MatchedLead {
  id: string;
  leadCode: string | null;
  participantName: string;
  phone: string;
  status: string;
  contactStatus: string;
  topic: string;
  source: string;
}

interface WhatsAppChatItem {
  id: string;
  accountId: string;
  remoteJid: string;
  phone: string;
  name: string | null;
  isGroup: boolean;
  lastMessage: string | null;
  lastMessageAt: string;
  unreadCount: number;
  account: {
    id: string;
    label: string | null;
    phoneNumber: string | null;
    displayName: string | null;
    status: string;
  };
  lead: MatchedLead | null;
}

interface WhatsAppMessageItem {
  id: string;
  accountId: string;
  direction: string;
  remoteJid: string;
  phone: string;
  pushName: string | null;
  mediaType: string | null;
  body: string;
  whatsappMsgId: string | null;
  status: string;
  messageTimestamp: string;
  createdAt: string;
}

interface WhatsAppInboxPanelProps {
  accounts: InboxAccountSummary[];
  onSwitchToSessions: () => void;
}

function formatChatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function initialsFrom(name: string | null, phone: string): string {
  const cleaned = (name || '').trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).slice(0, 2);
    return parts.map((p) => p[0]?.toUpperCase() || '').join('') || 'WA';
  }
  return phone.slice(-2) || 'WA';
}

export default function WhatsAppInboxPanel({
  accounts,
  onSwitchToSessions,
}: WhatsAppInboxPanelProps) {
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [chats, setChats] = useState<WhatsAppChatItem[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessageItem[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [syncingLeadId, setSyncingLeadId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevMessageCountRef = useRef<number>(0);

  const connectedAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'CONNECTED'),
    [accounts],
  );

  const activeChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId) ?? null,
    [chats, selectedChatId],
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const fetchInbox = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const params = new URLSearchParams();
        if (accountFilter !== 'all') params.set('accountId', accountFilter);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (selectedChatId) params.set('chatId', selectedChatId);

        const res = await fetch(`/api/whatsapp-inbox?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load WhatsApp inbox');
        }

        const nextChats: WhatsAppChatItem[] = data.chats ?? [];
        setChats(nextChats);
        setTotalUnread(data.totalUnread ?? 0);
        setErrorMsg(null);

        if (selectedChatId) {
          setMessages(data.messages ?? []);
        } else if (nextChats.length > 0) {
          // On desktop, auto-select first conversation on initial load
          setSelectedChatId((prev) => prev ?? nextChats[0].id);
        }
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch inbox');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [accountFilter, searchQuery, selectedChatId],
  );

  useEffect(() => {
    void fetchInbox(false);
  }, [fetchInbox]);

  useEffect(() => {
    const timer = setInterval(() => {
      void fetchInbox(true);
    }, 3500);
    return () => clearInterval(timer);
  }, [fetchInbox]);

  useEffect(() => {
    if (messages.length !== prevMessageCountRef.current) {
      prevMessageCountRef.current = messages.length;
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedChatId]);

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeChat || !replyText.trim() || sendingReply) return;

    const text = replyText.trim();
    setSendingReply(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp-inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reply',
          accountId: activeChat.accountId,
          chatId: activeChat.id,
          remoteJid: activeChat.remoteJid,
          phone: activeChat.phone,
          text,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to send reply');
      }

      setReplyText('');
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      }
      await fetchInbox(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed sending WhatsApp reply');
    } finally {
      setSendingReply(false);
    }
  };

  const handleSyncLead = async (chat: WhatsAppChatItem) => {
    if (syncingLeadId) return;
    setSyncingLeadId(chat.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp-inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_lead',
          chatId: chat.id,
          phone: chat.phone,
          name: chat.name || `+${chat.phone}`,
          lastMessage: chat.lastMessage || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to save CRM lead');
      }

      showToast(
        data.existing
          ? `Linked with existing CRM Lead ${data.lead?.leadCode || data.lead?.participantName}`
          : `Saved to CRM Enquiries (${data.lead?.leadCode || 'Open'})`,
      );
      await fetchInbox(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed saving CRM Lead');
    } finally {
      setSyncingLeadId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Inbox Filter & Sync Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-900/70 border border-slate-800 rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-semibold">
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{chats.length} Conversations</span>
          </div>
          {totalUnread > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              {totalUnread} Unread
            </span>
          )}
          <select
            value={accountFilter}
            onChange={(e) => {
              setAccountFilter(e.target.value);
              setSelectedChatId(null);
            }}
            aria-label="Filter chats by WhatsApp account"
            className="bg-slate-950/80 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60"
          >
            <option value="all">All WhatsApp Accounts ({accounts.length})</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.label || acc.displayName || 'WhatsApp'} (
                {acc.phoneNumber ? `+${acc.phoneNumber}` : acc.status})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {toastMsg && (
            <span className="text-xs font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
              {toastMsg}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchInbox(false)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-xs font-medium text-slate-200 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Sync Chats
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchInbox(false)}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Two-Column CRM Chat Shell */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-0 md:min-h-[600px] h-[calc(100dvh-210px)] md:h-[calc(100vh-260px)] max-h-[840px]">
        {/* Left Pane: Conversation List */}
        <div
          className={`md:col-span-5 lg:col-span-4 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col min-h-0 ${
            selectedChatId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contact, phone, or message..."
                className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                Loading WhatsApp conversations...
              </div>
            ) : chats.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mx-auto">
                  <MessageSquare className="w-5 h-5 text-slate-400" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">No WhatsApp chats synced yet</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {connectedAccounts.length > 0
                      ? `Connected session (+${connectedAccounts[0].phoneNumber || 'online'}) will stream every incoming and outgoing WhatsApp chat automatically. To import all older chat history from the phone immediately, re-link the QR once under Sessions.`
                      : 'Connect your WhatsApp number first to view chats and reply directly from CRM.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSwitchToSessions}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white transition"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {connectedAccounts.length > 0 ? 'Re-link QR / Manage Sessions' : 'Connect WhatsApp'}
                </button>
              </div>
            ) : (
              chats.map((chat) => {
                const isSelected = chat.id === selectedChatId;
                const displayName =
                  chat.name || chat.lead?.participantName || `+${chat.phone}`;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      setSelectedChatId(chat.id);
                    }}
                    className={`w-full text-left p-3 transition-colors flex items-start gap-2.5 ${
                      isSelected
                        ? 'bg-cyan-500/10 border-l-2 border-l-cyan-400'
                        : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 text-xs font-bold text-cyan-300">
                      {chat.isGroup ? (
                        <Users className="w-4 h-4 text-emerald-400" />
                      ) : (
                        initialsFrom(chat.name || chat.lead?.participantName || null, chat.phone)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-white truncate">{displayName}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatChatTime(chat.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[11px] text-slate-400 truncate">
                          {chat.lastMessage || `+${chat.phone}`}
                        </p>
                        {chat.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500 text-slate-950 shrink-0">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {chat.lead ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            Lead {chat.lead.leadCode ? `· ${chat.lead.leadCode}` : `· ${chat.lead.status}`}
                          </span>
                        ) : !chat.isGroup ? (
                          <span className="text-[10px] text-slate-500">+{chat.phone}</span>
                        ) : (
                          <span className="text-[10px] text-slate-500">Group Thread</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Chat Thread & Composer */}
        <div
          className={`md:col-span-7 lg:col-span-8 flex flex-col min-h-0 ${
            selectedChatId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center">
                <MessageSquare className="w-6 h-6 text-cyan-400" />
              </div>
              <p className="text-sm font-semibold text-white">Select a WhatsApp conversation</p>
              <p className="text-xs text-slate-400 max-w-sm">
                View message threads synced from your linked WhatsApp account, reply directly, or turn
                conversations into CRM Enquiries in one click.
              </p>
            </div>
          ) : (
            <>
              {/* Conversation Header */}
              <div className="p-3 sm:px-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-950/40">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedChatId(null)}
                    className="md:hidden p-1.5 rounded-lg bg-slate-800 text-slate-300"
                    aria-label="Back to chat list"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-cyan-300 shrink-0">
                    {activeChat.isGroup ? (
                      <Users className="w-4 h-4 text-emerald-400" />
                    ) : (
                      initialsFrom(
                        activeChat.name || activeChat.lead?.participantName || null,
                        activeChat.phone,
                      )
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-white truncate">
                        {activeChat.name || activeChat.lead?.participantName || `+${activeChat.phone}`}
                      </h3>
                      {activeChat.account.status !== 'CONNECTED' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <WifiOff className="w-2.5 h-2.5" /> Session Offline
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 flex items-center gap-2 truncate">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" />+{activeChat.phone}
                      </span>
                      <span>·</span>
                      <span>
                        via {activeChat.account.label || activeChat.account.displayName || 'WhatsApp'}
                      </span>
                    </p>
                  </div>
                </div>

                {/* CRM Lead Match Action */}
                <div className="flex items-center gap-2">
                  {activeChat.lead ? (
                    <Link
                      href="/enquiries"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-semibold text-emerald-300 transition"
                    >
                      <span>
                        CRM Lead {activeChat.lead.leadCode ? `(${activeChat.lead.leadCode})` : ''} ·{' '}
                        {activeChat.lead.contactStatus}
                      </span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  ) : !activeChat.isGroup ? (
                    <button
                      type="button"
                      onClick={() => void handleSyncLead(activeChat)}
                      disabled={syncingLeadId === activeChat.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white transition disabled:opacity-50"
                    >
                      {syncingLeadId === activeChat.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      Save as CRM Lead
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Message Thread Bubbles */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-950/30">
                {messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    No messages stored in this conversation yet.
                  </div>
                ) : (
                  messages.map((m) => {
                    const isOutbound = m.direction === 'OUTBOUND';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 border ${
                            isOutbound
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-slate-100 rounded-br-sm'
                              : 'bg-slate-800/80 border-slate-700/70 text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {!isOutbound && m.pushName && activeChat.isGroup && (
                            <p className="text-[10px] font-semibold text-cyan-300 mb-0.5">
                              {m.pushName}
                            </p>
                          )}
                          {m.mediaType && m.mediaType !== 'text' && (
                            <span className="inline-block mb-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-slate-900/60 border border-slate-700 text-cyan-300">
                              {m.mediaType}
                            </span>
                          )}
                          <p className="text-xs sm:text-[13px] whitespace-pre-wrap break-words leading-relaxed">
                            {m.body}
                          </p>
                          <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-slate-400">
                            <span>{formatMessageTime(m.messageTimestamp || m.createdAt)}</span>
                            {isOutbound &&
                              (m.status === 'QUEUED' ? (
                                <Clock className="w-3 h-3 text-amber-400" />
                              ) : m.status === 'SENT' ? (
                                <CheckCheck className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Check className="w-3 h-3 text-rose-400" />
                              ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Instant Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="p-3 border-t border-slate-800 bg-slate-950/50 flex items-end gap-2"
              >
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendReply();
                    }
                  }}
                  rows={2}
                  disabled={activeChat.account.status !== 'CONNECTED' || sendingReply}
                  placeholder={
                    activeChat.account.status === 'CONNECTED'
                      ? `Reply to ${activeChat.name || activeChat.lead?.participantName || `+${activeChat.phone}`} (Enter to send)...`
                      : 'Session disconnected — reconnect under Sessions & QR Pairing to send replies'
                  }
                  className="flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none focus:border-cyan-500/60 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={
                    activeChat.account.status !== 'CONNECTED' || sendingReply || !replyText.trim()
                  }
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                >
                  {sendingReply ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Send
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
