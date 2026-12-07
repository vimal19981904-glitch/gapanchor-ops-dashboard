'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  Eye,
  FileText,
  Flame,
  History,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import type {
  AgentMode,
  DraftItem,
  InterruptPreviewPayload,
  ProposedActionItem,
  RecommendationItem,
  SourceCheckItem,
} from '@/lib/ai-agent/types';

interface ThreadSummary {
  id: string;
  title: string;
  mode: string;
  updatedAt: string;
  _count?: { messages: number };
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  mode?: string | null;
  content: string;
  sourcesChecked?: SourceCheckItem[];
  recommendations?: RecommendationItem[];
  drafts?: DraftItem[];
  proposedActions?: ProposedActionItem[];
  interruptPreview?: InterruptPreviewPayload | null;
  createdAt?: string;
}

const QUICK_ACTIONS: Array<{
  mode: AgentMode;
  label: string;
  prompt: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    mode: 'briefing',
    label: 'Daily CRM Briefing',
    prompt: 'What should I focus on today?',
    description: 'Leads, stalled deals, overdue tasks & unread chats',
    icon: Sparkles,
  },
  {
    mode: 'leads',
    label: 'Lead & Contact Intelligence',
    prompt: 'Summarize hot/uncontacted leads & duplicates',
    description: 'Hot prospects, pending replies & duplicate phones',
    icon: Flame,
  },
  {
    mode: 'pipeline',
    label: 'Deal & Pipeline Advisor',
    prompt: 'Show stalled deals & next steps to close',
    description: 'Untouched >3d deals, negotiating stage & forecast',
    icon: TrendingUp,
  },
  {
    mode: 'tasks',
    label: 'Task & Recurrence Copilot',
    prompt: 'List overdue tasks & suggested follow-ups',
    description: 'Escalations, review queue & recurring schedule',
    icon: CalendarClock,
  },
  {
    mode: 'drafts',
    label: 'Draft WhatsApp / Quote',
    prompt: 'Draft follow-up messages for pending quotes',
    description: 'Copy-ready WhatsApp replies, broadcasts & reminders',
    icon: FileText,
  },
  {
    mode: 'preview',
    label: 'Action Preview',
    prompt: 'Preview proposed CRM actions (Read-Only Gate)',
    description: 'LangGraph interrupt() gate preview — zero auto-writes',
    icon: Eye,
  },
];

const PRIORITY_DOT: Record<string, string> = {
  HIGH: 'bg-rose-400 text-rose-400',
  MEDIUM: 'bg-amber-400 text-amber-400',
  LOW: 'bg-slate-400 text-slate-400',
};

export default function AiAgentWorkspace() {
  const router = useRouter();
  const [navigatingDashboard, setNavigatingDashboard] = useState(false);

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    router.prefetch('/');
  }, [router]);

  const fetchThreads = useCallback(async () => {
    setLoadingThreads(true);
    try {
      const res = await fetch('/api/ai-agent/threads', { cache: 'no-store' });
      const json = await res.json();
      if (json.success && Array.isArray(json.threads)) {
        setThreads(json.threads);
      }
    } catch {
      /* ignore non-fatal history load */
    } finally {
      setLoadingThreads(false);
    }
  }, []);

  useEffect(() => {
    void fetchThreads();
  }, [fetchThreads]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const openThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/ai-agent/threads/${threadId}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success && Array.isArray(json.messages)) {
        setMessages(json.messages);
      } else {
        toast.error(json.error || 'Could not load conversation');
      }
    } catch {
      toast.error('Failed to load thread history');
    } finally {
      setLoadingHistory(false);
    }
  };

  const deleteThread = async (threadId: string) => {
    try {
      const res = await fetch(`/api/ai-agent/threads/${threadId}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        if (activeThreadId === threadId) {
          setActiveThreadId(null);
          setMessages([]);
        }
        toast.success('Thread deleted');
        await fetchThreads();
      }
    } catch {
      toast.error('Failed deleting thread');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Draft copied to clipboard');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      toast.error('Clipboard copy unavailable');
    }
  };

  const sendPrompt = async (promptText: string, mode: AgentMode = 'chat') => {
    const clean = promptText.trim();
    if (!clean || sending) return;

    const optimisticUser: ChatMessageItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      mode,
      content: clean,
    };

    setMessages((prev) => [...prev, optimisticUser]);
    if (mode === 'chat') setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/ai-agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeThreadId || undefined,
          message: clean,
          mode,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'AI Agent failed to respond');
      }

      if (json.thread?.id && json.thread.id !== activeThreadId) {
        setActiveThreadId(json.thread.id);
      }

      const r = json.response;
      const assistantMsg: ChatMessageItem = {
        id: json.messageId || `assistant-${Date.now()}`,
        role: 'assistant',
        mode: r.mode,
        content: r.answer,
        sourcesChecked: r.sourcesChecked || [],
        recommendations: r.recommendations || [],
        drafts: r.drafts || [],
        proposedActions: r.proposedActions || [],
        interruptPreview: r.interruptPreview || null,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      void fetchThreads();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Advisor request failed');
    } finally {
      setSending(false);
    }
  };

  const groupRecommendations = (recs: RecommendationItem[]) => {
    const groups = new Map<string, RecommendationItem[]>();
    for (const rec of recs) {
      const key = rec.module || 'Leads';
      const arr = groups.get(key) || [];
      arr.push(rec);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  };

  return (
    <div className="min-h-screen bg-[#070B19] text-slate-200 w-full">
      <div className="w-full max-w-full px-3 sm:px-6 md:px-8 py-4 sm:py-6 space-y-4">
        {/* Top Header */}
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
                  <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
                ) : (
                  <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                )}
                <span className="text-xs font-semibold hidden md:inline ml-1.5">
                  {navigatingDashboard ? 'Opening...' : 'Dashboard'}
                </span>
              </button>
              <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                <h1 className="text-base sm:text-2xl font-bold sm:font-black tracking-tight text-white truncate">
                  AI Agent (Beta)
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  Beta — Read-Only Advisor Mode (No automatic CRM changes)
                </span>
              </div>
            </div>
            <div className="sm:hidden shrink-0">
              <NavDrawerButton />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 sm:ml-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveThreadId(null);
                setMessages([]);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Chat
            </button>
            <div className="hidden sm:block shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* 6 Quick-Action Advisor Chips */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {QUICK_ACTIONS.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.mode}
                type="button"
                disabled={sending}
                onClick={() => void sendPrompt(qa.prompt, qa.mode)}
                className="text-left p-3 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-700 transition-all cursor-pointer disabled:opacity-50 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{qa.label}</span>
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{qa.description}</p>
              </button>
            );
          })}
        </div>

        {/* Main Split Workspace: Saved Threads Left + LangGraph Chat Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[580px]">
          {/* Conversation History Rail */}
          <div className="lg:col-span-3 bg-slate-900/70 border border-slate-800 rounded-2xl p-3 flex flex-col max-h-[680px]">
            <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-800">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-slate-400" />
                Advisor Threads
              </span>
              <span className="text-[10px] text-slate-400">{threads.length} saved</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {loadingThreads ? (
                <div className="py-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading history...
                </div>
              ) : threads.length === 0 ? (
                <div className="py-8 px-3 text-center text-xs text-slate-400 space-y-1">
                  <MessageSquare className="w-5 h-5 text-slate-500 mx-auto" />
                  <p>No saved advisor threads yet.</p>
                  <p className="text-[11px] text-slate-500">
                    Click any Quick Action or ask a question to begin.
                  </p>
                </div>
              ) : (
                threads.map((t) => {
                  const isActive = t.id === activeThreadId;
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-slate-800/90 border-slate-600'
                          : 'bg-slate-950/40 border-slate-800/70 hover:bg-slate-800/50'
                      }`}
                      onClick={() => void openThread(t.id)}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {t.mode.toUpperCase()} · {t._count?.messages ?? 0} msgs
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteThread(t.id);
                        }}
                        aria-label="Delete thread"
                        className="p-1 rounded text-slate-500 hover:text-rose-400 opacity-70 group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Advisor Chat Workspace */}
          <div className="lg:col-span-9 bg-slate-900/70 border border-slate-800 rounded-2xl flex flex-col overflow-hidden min-h-[580px] max-h-[680px]">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {loadingHistory ? (
                <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                  Loading LangGraph thread checkpoint...
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center max-w-xl mx-auto space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto">
                    <Bot className="w-6 h-6 text-cyan-400" />
                  </div>
                  <h2 className="text-base font-bold text-white">
                    GapLink CRM Advisor (LangGraph Read-Only Beta)
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Ask anything about your live CRM leads, stalled pipeline deals, overdue tasks,
                    unread WhatsApp chats, broadcasts, or pending fee quotes. Every tool runs
                    strictly read-only and returns recommendations plus copy-ready drafts.
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 bg-slate-800 border border-slate-700 text-xs sm:text-sm text-white font-medium">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="w-full space-y-3 rounded-2xl rounded-bl-sm p-4 bg-slate-950/60 border border-slate-800">
                        {/* Read-Only Sources Checked Pills */}
                        {msg.sourcesChecked && msg.sourcesChecked.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1">
                              <Database className="w-3 h-3 text-cyan-400" />
                              Sources Checked:
                            </span>
                            {msg.sourcesChecked.map((src) => (
                              <span
                                key={src.name}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800/90 text-slate-300"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
                                {src.label} ({src.count})
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Main Advisor Summary */}
                        <div className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {msg.content}
                        </div>

                        {/* Grouped Prioritized Recommendations */}
                        {msg.recommendations && msg.recommendations.length > 0 && (
                          <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              Prioritized Recommendations
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                              {groupRecommendations(msg.recommendations).map(([modName, items]) => (
                                <div
                                  key={modName}
                                  className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2"
                                >
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                                    {modName}
                                  </span>
                                  <div className="space-y-2">
                                    {items.map((rec, i) => (
                                      <div key={i} className="space-y-0.5 text-xs">
                                        <div className="flex items-center gap-1.5">
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                              (PRIORITY_DOT[rec.priority] || PRIORITY_DOT.MEDIUM).split(
                                                ' ',
                                              )[0]
                                            }`}
                                          />
                                          <span className="font-bold text-white">{rec.title}</span>
                                        </div>
                                        <p className="text-[11px] text-slate-400">{rec.reason}</p>
                                        <p className="text-[11px] text-emerald-400 font-medium">
                                          Next: {rec.suggestedNextStep}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Ready-to-Copy Drafts */}
                        {msg.drafts && msg.drafts.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-800/80">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              Ready-to-Copy Drafts (Send Manually)
                            </p>
                            <div className="space-y-2">
                              {msg.drafts.map((draft) => (
                                <div
                                  key={draft.id}
                                  className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-white">
                                      {draft.title}
                                      {draft.phone ? ` · ${draft.phone}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopy(draft.id, draft.body)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer shrink-0"
                                    >
                                      {copiedId === draft.id ? (
                                        <>
                                          <Check className="w-3 h-3 text-emerald-400" />
                                          Copied
                                        </>
                                      ) : (
                                        <>
                                          <ClipboardCopy className="w-3 h-3" />
                                          Copy
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <p className="text-xs text-slate-300 bg-slate-950/60 p-2.5 rounded-lg whitespace-pre-wrap">
                                    {draft.body}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Proposed Action Preview (LangGraph human_approval_gate) */}
                        {msg.proposedActions && msg.proposedActions.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-800/80">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                                <Eye className="w-3.5 h-3.5" />
                                Action Preview (Beta Read-Only Gate — No Auto Execution)
                              </span>
                              {msg.interruptPreview?.interrupted && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                                  LangGraph interrupt() Gate Active
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {msg.proposedActions.map((act) => (
                                <div
                                  key={act.id}
                                  className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-white truncate">
                                      {act.actionType}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopy(
                                          act.id,
                                          `${act.summary}\n${JSON.stringify(act.payloadPreview, null, 2)}`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
                                    >
                                      {copiedId === act.id ? (
                                        <>
                                          <Check className="w-2.5 h-2.5 text-emerald-400" />
                                          Copied
                                        </>
                                      ) : (
                                        <>
                                          <ClipboardCopy className="w-2.5 h-2.5" />
                                          Copy Draft
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <p className="text-[11px] text-slate-300">{act.summary}</p>
                                  <p className="text-[10px] text-slate-500 font-mono truncate">
                                    Target: {act.target} · PREVIEW_ONLY
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-slate-400 p-3 rounded-xl bg-slate-950/50 border border-slate-800 w-fit">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  Running LangGraph StateGraph (read_crm_data → analyze_and_suggest)...
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Bottom Prompt Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(input, 'chat');
              }}
              className="p-3 border-t border-slate-800 bg-slate-950/50 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
                placeholder="Ask AI Agent (Beta) about leads, pipeline deals, tasks, WhatsApp chats, or quote drafts..."
                className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-slate-600 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-10 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Ask Advisor
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
