'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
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
  MailCheck,
  MessageSquare,
  Mic,
  MicOff,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { NavDrawerButton } from '@/components/NavigationContext';
import TaskApprovalCard from '@/components/ai-agent/TaskApprovalCard';
import EmailIntelligenceHub from '@/components/ai-agent/email-agent/EmailIntelligenceHub';
import type { EmployeeOwnerOption } from '@/lib/ai-agent/task-parser';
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
    label: 'Daily Briefing',
    prompt: 'What should I focus on today?',
    description: 'Leads, stalled deals & tasks',
    icon: Sparkles,
  },
  {
    mode: 'leads',
    label: 'Leads Intel',
    prompt: 'Summarize hot/uncontacted leads & duplicates',
    description: 'Hot prospects & duplicates',
    icon: Flame,
  },
  {
    mode: 'pipeline',
    label: 'Pipeline Advisor',
    prompt: 'Show stalled deals & next steps to close',
    description: 'Stalled deals >3d & forecast',
    icon: TrendingUp,
  },
  {
    mode: 'tasks',
    label: 'Tasks Copilot',
    prompt: 'List overdue tasks & suggested follow-ups',
    description: 'Escalations & review queue',
    icon: CalendarClock,
  },
  {
    mode: 'drafts',
    label: 'Draft Quotes',
    prompt: 'Draft follow-up messages for pending quotes',
    description: 'WhatsApp replies & reminders',
    icon: FileText,
  },
  {
    mode: 'preview',
    label: 'Action Preview',
    prompt: 'Preview proposed CRM actions (Read-Only Gate)',
    description: 'Read-only interrupt() preview',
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
  const [activeAgent, setActiveAgent] = useState<'advisor' | 'email'>('advisor');

  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('agent') === 'email') {
        setActiveAgent('email');
      }
      if (qs.get('graph_connected') === 'true') {
        toast.success('Microsoft 365 Outlook authorized cleanly.');
      }
    } catch {}
  }, []);

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showMobileThreads, setShowMobileThreads] = useState(false);
  const [employees, setEmployees] = useState<EmployeeOwnerOption[]>([]);
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'transcribing'>('idle');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const speechRecRef = useRef<any>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    router.prefetch('/');
    fetch('/api/employees')
      .then((res) => res.json())
      .then((json) => {
        if (json?.success && Array.isArray(json.employees)) {
          setEmployees(json.employees);
        }
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    return () => {
      try { speechRecRef.current?.abort(); } catch {}
      try {
        if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
          mediaRecRef.current.stop();
        }
      } catch {}
      try {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {}
    };
  }, []);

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
    setShowMobileThreads(false);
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
      const rawText = await res.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }
      if (!res.ok || !json?.success) {
        const msg =
          json?.error ||
          (res.status === 504
            ? 'AI Agent timed out on server (504). Please try again.'
            : `AI Agent error (HTTP ${res.status})`);
        throw new Error(msg);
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
      const errMsg = err instanceof Error ? err.message : 'Advisor request failed';
      toast.error(errMsg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          mode,
          content: `Could not complete that request: ${errMsg}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleActionUpdated = (messageId: string, updatedAction: ProposedActionItem) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              proposedActions: (m.proposedActions || []).map((a) =>
                a.id === updatedAction.id ? updatedAction : a,
              ),
            }
          : m,
      ),
    );
  };

  const stopVoiceCapture = () => {
    try { speechRecRef.current?.stop(); } catch {}
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop();
      }
    } catch {}
  };

  const startMediaRecorderVoice = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Microphone capture is not supported in this browser.');
      setVoiceState('idle');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecRef.current = null;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 300) {
          setVoiceState('idle');
          return;
        }

        setVoiceState('transcribing');
        try {
          const form = new FormData();
          form.append('audio', blob, 'voice-command.webm');
          const res = await fetch('/api/ai-agent/transcribe', {
            method: 'POST',
            body: form,
          });
          const json = await res.json();
          if (!res.ok || !json.success) {
            throw new Error(json.error || 'Voice transcription failed');
          }
          const spoken = String(json.transcript || '').trim();
          if (spoken) {
            setInput(spoken);
            void sendPrompt(spoken, 'tasks');
          } else {
            toast.info('No speech detected. Try speaking closer to the mic.');
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Voice transcription failed');
        } finally {
          setVoiceState('idle');
        }
      };

      recorder.start();
      setVoiceState('listening');
      toast.info('Listening — tap the mic again when finished speaking.');
      setTimeout(() => {
        if (mediaRecRef.current && mediaRecRef.current.state === 'recording') {
          mediaRecRef.current.stop();
        }
      }, 15000);
    } catch (err: any) {
      toast.error(err?.message || 'Microphone permission denied.');
      setVoiceState('idle');
    }
  };

  const toggleVoiceCapture = () => {
    if (sending || voiceState === 'transcribing') return;
    if (voiceState === 'listening') {
      stopVoiceCapture();
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      void startMediaRecorderVoice();
      return;
    }

    let finalTranscript = '';
    let gotAnySpeech = false;
    const startedAt = Date.now();
    const rec = new SpeechRec();
    speechRecRef.current = rec;
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    setVoiceState('listening');

    rec.onresult = (event: any) => {
      gotAnySpeech = true;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += `${piece} `;
        } else {
          interim += piece;
        }
      }
      const combined = `${finalTranscript}${interim}`.trim();
      if (combined) setInput(combined);
    };

    rec.onerror = (event: any) => {
      const code = String(event?.error || '');
      speechRecRef.current = null;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setVoiceState('idle');
        toast.error('Microphone permission blocked. Allow mic access in browser settings.');
        return;
      }
      if (!gotAnySpeech) {
        void startMediaRecorderVoice();
      } else {
        setVoiceState('idle');
      }
    };

    rec.onend = () => {
      speechRecRef.current = null;
      const trimmed = finalTranscript.trim();
      if (trimmed) {
        setVoiceState('idle');
        setInput('');
        void sendPrompt(trimmed, 'tasks');
        return;
      }
      if (!gotAnySpeech && Date.now() - startedAt < 1500) {
        void startMediaRecorderVoice();
        return;
      }
      setVoiceState('idle');
    };

    try {
      rec.start();
    } catch {
      speechRecRef.current = null;
      void startMediaRecorderVoice();
    }
  };

  const renderFormattedContent = (raw: string) => {
    const parts = raw.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((segment, i) => {
      if (segment.startsWith('**') && segment.endsWith('**')) {
        return (
          <strong key={i} className="font-bold text-slate-900 dark:text-white">
            {segment.slice(2, -2)}
          </strong>
        );
      }
      if (segment.startsWith('`') && segment.endsWith('`')) {
        return (
          <code
            key={i}
            className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-indigo-700 dark:text-cyan-300"
          >
            {segment.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={i}>{segment}</React.Fragment>;
    });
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
    <div className="min-h-[100dvh] flex flex-col bg-[#070B19] text-slate-200 w-full overflow-x-hidden">
      <div className="flex-1 flex flex-col w-full max-w-full px-3 sm:px-6 md:px-8 py-3 sm:py-5 gap-3 sm:gap-4 min-h-0">
        {/* Clean Medium Header */}
        <div className="flex items-center justify-between gap-2.5 w-full shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              disabled={navigatingDashboard}
              onMouseEnter={() => router.prefetch('/')}
              onClick={() => {
                setNavigatingDashboard(true);
                router.push('/');
              }}
              className="group flex items-center justify-center w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all shrink-0 cursor-pointer disabled:opacity-75"
              title="Back to Dashboard"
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
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h1 className="text-base sm:text-xl font-bold sm:font-black tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                AI Agent (Beta)
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/25 whitespace-nowrap shrink-0">
                <ShieldCheck className="w-3 h-3 shrink-0" />
                <span className="sm:hidden">Read-Only</span>
                <span className="hidden sm:inline">Beta — Read-Only Advisor Mode</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobileThreads((prev) => !prev)}
              className={`lg:hidden inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                showMobileThreads
                  ? 'bg-indigo-50 dark:bg-cyan-500/20 text-indigo-700 dark:text-cyan-300 border-indigo-200 dark:border-cyan-500/30'
                  : 'bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
              title="Saved Threads"
            >
              <History className="w-3.5 h-3.5" />
              <span>{threads.length}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveThreadId(null);
                setMessages([]);
                setShowMobileThreads(false);
              }}
              className="inline-flex items-center gap-1 h-8 px-2.5 sm:px-3 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-white border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
            <div className="shrink-0">
              <NavDrawerButton />
            </div>
          </div>
        </div>

        {/* Native AI Agent Module Selector inside AI Agent (Beta) */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex flex-wrap rounded-xl border crisp-card-border dark:border-slate-700 p-1 bg-white dark:bg-slate-900/75 gap-1">
            <button
              type="button"
              onClick={() => setActiveAgent('advisor')}
              style={
                activeAgent === 'advisor'
                  ? { backgroundColor: '#171717', color: '#ffffff' }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeAgent === 'advisor'
                  ? ''
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>CRM Advisor &amp; Task Copilot</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveAgent('email')}
              style={
                activeAgent === 'email'
                  ? { backgroundColor: '#171717', color: '#ffffff' }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeAgent === 'email'
                  ? ''
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MailCheck className="w-3.5 h-3.5" />
              <span>EMAIL INTELLIGENCE AGENT</span>
            </button>
          </div>
        </div>

        {activeAgent === 'email' ? (
          <EmailIntelligenceHub />
        ) : (
          <>
        {/* 6 Quick-Action Cards — Medium Grouped & Aligned 2x3 Mobile Grid, 6-Col Desktop Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 shrink-0">
          {QUICK_ACTIONS.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.mode}
                type="button"
                disabled={sending}
                onClick={() => void sendPrompt(qa.prompt, qa.mode)}
                className="text-left p-3 rounded-xl bg-white dark:bg-slate-900/75 hover:bg-slate-50 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-slate-800/80 shadow-xs transition-all cursor-pointer disabled:opacity-50 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Icon className="w-3.5 h-3.5 text-indigo-600 dark:text-cyan-400 shrink-0" />
                  <span className="truncate">{qa.label}</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{qa.description}</p>
              </button>
            );
          })}
        </div>

        {/* Mobile Collapsible Threads Tray */}
        {showMobileThreads && (
          <div className="lg:hidden bg-white dark:bg-slate-900/90 rounded-xl p-2.5 space-y-1.5 max-h-52 overflow-y-auto shrink-0 border border-slate-200 dark:border-slate-800/80 shadow-sm">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-200 dark:border-slate-800/80">
              <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                <History className="w-3 h-3 text-cyan-400" />
                Advisor Threads ({threads.length})
              </span>
              <button
                type="button"
                onClick={() => setShowMobileThreads(false)}
                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close threads"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {loadingThreads ? (
              <div className="py-4 text-center text-[11px] text-slate-400">Loading history...</div>
            ) : threads.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-slate-400">No saved threads yet.</p>
            ) : (
              threads.map((t) => {
                const isActive = t.id === activeThreadId;
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer ${
                      isActive ? 'bg-slate-800' : 'bg-slate-950/50 hover:bg-slate-800/60'
                    }`}
                    onClick={() => void openThread(t.id)}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-white truncate">{t.title}</p>
                      <p className="text-[10px] text-slate-400">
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
                      className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Main Split Workspace: Saved Threads Left (Desktop) + Framed Full-Space Chat */}
        <div className="flex-1 flex flex-col lg:grid lg:grid-cols-12 gap-3 min-h-0">
          {/* Desktop Conversation History Rail */}
          <div className="hidden lg:flex lg:col-span-3 bg-white dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800/80 rounded-xl p-3 flex-col max-h-[calc(100vh-14.5rem)]">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800/70">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                Advisor Threads
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{threads.length} saved</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {loadingThreads ? (
                <div className="py-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading history...
                </div>
              ) : threads.length === 0 ? (
                <div className="py-8 px-3 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <MessageSquare className="w-5 h-5 text-slate-400 dark:text-slate-500 mx-auto" />
                  <p>No saved advisor threads yet.</p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Click any Quick Action or ask a question to begin.
                  </p>
                </div>
              ) : (
                threads.map((t) => {
                  const isActive = t.id === activeThreadId;
                  return (
                    <div
                      key={t.id}
                      className={`group flex items-center justify-between gap-2 p-2 rounded-lg border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-slate-800/90 border-indigo-200 dark:border-slate-600'
                          : 'bg-slate-50/70 dark:bg-slate-950/35 border-slate-200/80 dark:border-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800/50'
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

          {/* Active Advisor Chat Workspace — crisp border in both Light and Dark mode */}
          <div className="flex-1 lg:col-span-9 bg-white dark:bg-slate-900/35 border border-slate-200 dark:border-slate-800/80 rounded-xl flex flex-col overflow-hidden min-h-[300px] lg:min-h-[560px] lg:max-h-[calc(100vh-14.5rem)]">
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 min-h-0">
              {loadingHistory ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-cyan-400" />
                  Loading LangGraph thread checkpoint...
                </div>
              ) : messages.length === 0 ? (
                <div className="py-8 sm:py-12 px-2 text-center max-w-lg mx-auto space-y-3">
                  <img
                    src="/gaplink-logo-light.svg"
                    alt="GapLink AI Agent"
                    className="h-12 w-auto mx-auto select-none dark:hidden"
                  />
                  <img
                    src="/gaplink-logo-dark.svg"
                    alt="GapLink AI Agent"
                    className="h-12 w-auto mx-auto opacity-95 select-none hidden dark:block"
                  />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    GapLink CRM Advisor & Task Copilot
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Read-only CRM analysis plus voice-controlled task creation with 1-click
                    approval before creating tasks on the combined Tasks & Escalations dashboard.
                  </p>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      void sendPrompt(
                        'Create a high priority task for Employee A to follow up on pending leads by tomorrow 5 PM',
                        'tasks',
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5 text-indigo-600 dark:text-cyan-400 shrink-0" />
                    <span>
                      Try voice command: &ldquo;Create high priority task for Employee A tomorrow 5 PM&rdquo;
                    </span>
                  </button>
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
                        <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {renderFormattedContent(msg.content)}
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

                        {/* Proposed Actions & Interactive Task Approval Gate (LangGraph human_approval_gate) */}
                        {msg.proposedActions && msg.proposedActions.length > 0 && (
                          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                            {msg.proposedActions
                              .filter((act) => act.actionType === 'CREATE_TASK')
                              .map((act) => (
                                <TaskApprovalCard
                                  key={act.id}
                                  threadId={activeThreadId}
                                  messageId={msg.id}
                                  action={act}
                                  employees={employees}
                                  onUpdated={(updated) => handleActionUpdated(msg.id, updated)}
                                />
                              ))}

                            {msg.proposedActions.some((act) => act.actionType !== 'CREATE_TASK') && (
                              <>
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                                    <Eye className="w-3.5 h-3.5" />
                                    Action Preview (Beta Read-Only Gate — No Auto Execution)
                                  </span>
                                  {msg.interruptPreview?.interrupted && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300">
                                      LangGraph interrupt() Gate Active
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                  {msg.proposedActions
                                    .filter((act) => act.actionType !== 'CREATE_TASK')
                                    .map((act) => (
                                      <div
                                        key={act.id}
                                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-bold text-slate-900 dark:text-white truncate">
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
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                                          >
                                            {copiedId === act.id ? (
                                              <>
                                                <Check className="w-2.5 h-2.5 text-emerald-500 dark:text-emerald-400" />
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
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300">{act.summary}</p>
                                        <p className="text-[10px] text-slate-500 font-mono truncate">
                                          Target: {act.target} · {act.status}
                                        </p>
                                      </div>
                                    ))}
                                </div>
                              </>
                            )}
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

            {/* Bottom Prompt Input — cloud-bot SVG logo inside textbox & medium Ask button */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(input, 'chat');
              }}
              className="p-2.5 sm:p-3 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-950/45 flex items-center gap-2 shrink-0"
            >
              <div className="relative flex-1 flex items-center min-w-0">
                <img
                  src="/gaplink-logo-light.svg"
                  alt=""
                  className="w-5 h-5 object-contain absolute left-3 pointer-events-none opacity-85 dark:hidden"
                />
                <img
                  src="/gaplink-logo-dark.svg"
                  alt=""
                  className="w-5 h-5 object-contain absolute left-3 pointer-events-none opacity-85 hidden dark:block"
                />
                <input
                  id="ai-agent-prompt"
                  name="prompt"
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending || voiceState === 'transcribing'}
                  placeholder={
                    voiceState === 'listening'
                      ? 'Listening... speak your task or CRM question'
                      : voiceState === 'transcribing'
                        ? 'Transcribing voice command...'
                        : 'Ask AI Agent or speak: "Create high priority task for Employee A..."'
                  }
                  className="w-full h-10 bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700 rounded-xl pl-10 pr-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 dark:focus:border-slate-500 disabled:opacity-50"
                />
              </div>
              <button
                type="button"
                onClick={toggleVoiceCapture}
                disabled={sending || voiceState === 'transcribing'}
                title={
                  voiceState === 'listening'
                    ? 'Stop listening'
                    : 'Speak a task assignment or CRM question'
                }
                aria-label={voiceState === 'listening' ? 'Stop voice input' : 'Start voice input'}
                className={`h-10 w-10 rounded-xl border inline-flex items-center justify-center transition cursor-pointer disabled:opacity-50 shrink-0 ${
                  voiceState === 'listening'
                    ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 animate-pulse'
                    : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                }`}
              >
                {voiceState === 'transcribing' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-cyan-400" />
                ) : voiceState === 'listening' ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-10 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Ask</span>
              </button>
            </form>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
