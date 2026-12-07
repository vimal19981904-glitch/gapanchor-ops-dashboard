import { Annotation, END, START, StateGraph, interrupt } from '@langchain/langgraph';
import type { SessionUser } from '@/lib/auth/types';
import { callGemini, getGeminiConfig } from '@/lib/gemini-client';
import { PrismaPostgresSaver } from './postgres-checkpointer';
import { runReadOnlyTool, selectToolsForQuery } from './tools';
import type {
  AgentMode,
  AgentRunResult,
  DraftItem,
  InterruptPreviewPayload,
  ProposedActionItem,
  RecommendationItem,
  SourceCheckItem,
} from './types';

const AgentGraphAnnotation = Annotation.Root({
  threadId: Annotation<string>(),
  user: Annotation<SessionUser>(),
  mode: Annotation<AgentMode>(),
  userMessage: Annotation<string>(),
  sourcesChecked: Annotation<SourceCheckItem[]>(),
  crmSnapshot: Annotation<Record<string, unknown>>(),
  answer: Annotation<string>(),
  recommendations: Annotation<RecommendationItem[]>(),
  drafts: Annotation<DraftItem[]>(),
  proposedActions: Annotation<ProposedActionItem[]>(),
  interruptPreview: Annotation<InterruptPreviewPayload>(),
  modelUsed: Annotation<string>(),
});

type AgentState = typeof AgentGraphAnnotation.State;

function synthesizeLocalAdvisorOutput(
  mode: AgentMode,
  _userMessage: string,
  snapshot: Record<string, any>,
): {
  answer: string;
  recommendations: RecommendationItem[];
  drafts: DraftItem[];
  proposedActions: ProposedActionItem[];
} {
  const briefing = snapshot.get_daily_briefing || {};
  const leadsData = snapshot.list_leads || {};
  const leadsList: any[] = Array.isArray(leadsData.leads) ? leadsData.leads : [];
  const duplicates: any[] = Array.isArray(leadsData.duplicatePhones) ? leadsData.duplicatePhones : [];
  const dealsData = snapshot.list_deals || {};
  const stalledDeals: any[] = Array.isArray(dealsData.stalledDeals) ? dealsData.stalledDeals : [];
  const negotiatingDeals: any[] = Array.isArray(dealsData.negotiatingDeals)
    ? dealsData.negotiatingDeals
    : [];
  const tasksList: any[] = Array.isArray(snapshot.list_tasks) ? snapshot.list_tasks : [];
  const quotesData = snapshot.list_quotes || {};
  const pendingQuotes: any[] = Array.isArray(quotesData.pendingQuotes) ? quotesData.pendingQuotes : [];
  const chatsList: any[] = Array.isArray(snapshot.list_whatsapp_conversations)
    ? snapshot.list_whatsapp_conversations
    : [];

  const recommendations: RecommendationItem[] = [];
  const drafts: DraftItem[] = [];
  const proposedActions: ProposedActionItem[] = [];

  const overdueTasks = tasksList.filter((t) => t.status === 'OVERDUE' || t.status === 'OPEN');
  const reviewTasks = tasksList.filter((t) => t.status === 'REVIEW');
  const pendingLeads = leadsList.filter((l) => (l.contactStatus || '').toLowerCase() === 'pending');
  const unreadChats = chatsList.filter((c) => Number(c.unreadCount || 0) > 0);

  if (pendingLeads.length > 0) {
    const topLead = pendingLeads[0];
    recommendations.push({
      module: 'Leads',
      priority: 'HIGH',
      title: `Contact ${pendingLeads.length} pending enquiry leads`,
      reason: `${topLead.participantName} (${topLead.topic || 'Training'}) and ${Math.max(0, pendingLeads.length - 1)} others are still in Pending status.`,
      suggestedNextStep: 'Send a personalized WhatsApp intro or schedule an intro call manually.',
      entityName: topLead.participantName,
    });
    drafts.push({
      id: `draft-lead-${topLead.id || '1'}`,
      kind: 'whatsapp',
      title: `Intro WhatsApp for ${topLead.participantName}`,
      target: topLead.participantName,
      phone: topLead.phone,
      body: `Hi ${topLead.participantName}, greetings from GapAnchor! Thanks for your enquiry regarding ${topLead.topic || 'our upcoming training batch'}. Would you like to join a quick 10-minute curriculum & schedule walkthrough today?`,
    });
    proposedActions.push({
      id: `preview-lead-${topLead.id || '1'}`,
      actionType: 'UPDATE_LEAD_STATUS',
      target: `${topLead.participantName} (${topLead.phone})`,
      summary: `Move ${topLead.participantName} from Pending to In Touch after sending intro WhatsApp`,
      payloadPreview: {
        enquiryId: topLead.id,
        contactStatus: 'In Touch',
        status: 'Active',
      },
      status: 'PREVIEW_ONLY',
    });
  }

  if (duplicates.length > 0) {
    recommendations.push({
      module: 'Leads',
      priority: 'MEDIUM',
      title: `Review ${duplicates.length} potential duplicate phone number(s)`,
      reason: `Phone ending ${duplicates[0].phone} appears across: ${duplicates[0].entries.join(', ')}.`,
      suggestedNextStep: 'Verify notes and merge or archive duplicate records manually in Leads.',
    });
  }

  if (stalledDeals.length > 0) {
    const deal = stalledDeals[0];
    recommendations.push({
      module: 'Pipeline',
      priority: 'HIGH',
      title: `Follow up on ${stalledDeals.length} stalled pipeline deal(s) (>3 days untouched)`,
      reason: `${deal.participantName} in "${deal.stage}" (${deal.topic}) has been idle for ${deal.daysUntouched} days.`,
      suggestedNextStep: 'Send a decision check-in and confirm batch start timing.',
      entityName: deal.participantName,
    });
    drafts.push({
      id: 'draft-deal-stalled',
      kind: 'whatsapp',
      title: `Follow-up for stalled deal (${deal.participantName})`,
      target: deal.participantName,
      phone: deal.phone,
      body: `Hi ${deal.participantName}, checking in regarding your ${deal.topic || 'training'} batch schedule with GapAnchor. Please let us know if you need syllabus details or fee installment options to finalize your seat.`,
    });
    proposedActions.push({
      id: `preview-deal-${deal.id || '1'}`,
      actionType: 'LOG_PIPELINE_FOLLOWUP',
      target: `${deal.participantName} (${deal.stage})`,
      summary: `Schedule follow-up note for stalled deal (${deal.daysUntouched}d untouched)`,
      payloadPreview: {
        enquiryId: deal.id,
        stage: deal.stage,
        suggestedFollowUp: 'Curriculum & batch schedule WhatsApp check-in',
      },
      status: 'PREVIEW_ONLY',
    });
  } else if (negotiatingDeals.length > 0) {
    const neg = negotiatingDeals[0];
    recommendations.push({
      module: 'Pipeline',
      priority: 'HIGH',
      title: `${negotiatingDeals.length} deal(s) in Negotiating stage`,
      reason: `${neg.participantName} (${neg.topic}) is close to commitment.`,
      suggestedNextStep: 'Confirm batch timing and share enrollment quote details.',
      entityName: neg.participantName,
    });
  }

  if (reviewTasks.length > 0) {
    recommendations.push({
      module: 'Tasks',
      priority: 'HIGH',
      title: `${reviewTasks.length} task(s) waiting in Review queue`,
      reason: `"${reviewTasks[0].title}" (Owner: ${reviewTasks[0].assignedToName || 'Team'}) was submitted for admin approval.`,
      suggestedNextStep: 'Open Tasks & Escalations -> click Review to inspect notes and Approve.',
      entityName: reviewTasks[0].title,
    });
  }

  if (overdueTasks.length > 0) {
    const t = overdueTasks[0];
    recommendations.push({
      module: 'Tasks',
      priority: t.status === 'OVERDUE' ? 'HIGH' : 'MEDIUM',
      title: `${overdueTasks.length} open/overdue task(s) need attention`,
      reason: `"${t.title}" (${t.status}, Priority: ${t.priority}, Owner: ${t.assignedToName || 'Unassigned'}).`,
      suggestedNextStep: 'Start or update notes in Tasks & Escalations.',
      entityName: t.title,
    });
    proposedActions.push({
      id: `preview-task-${t.id || '1'}`,
      actionType: 'CREATE_FOLLOWUP_TASK',
      target: t.assignedToName || 'Lead Owner',
      summary: `Create reminder follow-up task for "${t.title}"`,
      payloadPreview: {
        title: `Follow up: ${t.title}`,
        priority: 'HIGH',
        assignedToName: t.assignedToName,
      },
      status: 'PREVIEW_ONLY',
    });
  }

  if (pendingQuotes.length > 0) {
    const q = pendingQuotes[0];
    const bal = Math.max(0, Number(q.amountDue || 0) - Number(q.amountPaid || 0));
    recommendations.push({
      module: 'Finance',
      priority: 'HIGH',
      title: `${pendingQuotes.length} pending quote / fee balance(s)`,
      reason: `${q.participantName} (${q.session?.title || 'Session'}) has ₹${bal.toLocaleString('en-IN')} pending (${q.paymentStatus}).`,
      suggestedNextStep: 'Copy and send the fee reminder quote below manually via WhatsApp.',
      entityName: q.participantName,
    });
    drafts.push({
      id: `draft-quote-${q.id || '1'}`,
      kind: 'quote',
      title: `Fee / Quote Reminder — ${q.participantName}`,
      target: q.participantName,
      body: `Hi ${q.participantName}, gentle reminder for your ${q.session?.title || 'GapAnchor Training'} enrollment. Your remaining balance is ₹${bal.toLocaleString('en-IN')}. Please share confirmation once completed so we can lock your seat.`,
    });
    proposedActions.push({
      id: `preview-quote-${q.id || '1'}`,
      actionType: 'SEND_QUOTE_REMINDER',
      target: q.participantName,
      summary: `Preview fee/quote reminder for ${q.session?.title || 'Training'} (${q.paymentStatus})`,
      payloadPreview: {
        participantId: q.id,
        paymentStatus: q.paymentStatus,
        balanceInr: bal,
      },
      status: 'PREVIEW_ONLY',
    });
  }

  if (unreadChats.length > 0) {
    const chat = unreadChats[0];
    recommendations.push({
      module: 'WhatsApp',
      priority: 'MEDIUM',
      title: `${unreadChats.length} unread WhatsApp thread(s)`,
      reason: `${chat.name || `+${chat.phone}`} sent: "${(chat.lastMessage || '').slice(0, 80)}"`,
      suggestedNextStep: 'Reply manually from WhatsApp Session -> WhatsApp Inbox.',
      entityName: chat.name || `+${chat.phone}`,
    });
  }

  if (mode === 'drafts' || drafts.length === 0) {
    drafts.push({
      id: 'draft-broadcast-batch',
      kind: 'broadcast',
      title: 'Broadcast Draft — Upcoming Batch Follow-up',
      body: 'Hi {{name}}, greetings from GapAnchor! Our upcoming live hands-on batch seats are filling fast. Reply YES if you want the updated curriculum & weekend timings.',
    });
  }

  if (mode === 'preview' && proposedActions.length === 0) {
    proposedActions.push({
      id: 'preview-daily-review',
      actionType: 'DAILY_CRM_REVIEW_CHECKLIST',
      target: 'GapAnchor CRM Workspace',
      summary: 'Preview-only advisor checklist (Phase 2 1-click execution placeholder)',
      payloadPreview: {
        mode: 'READ_ONLY_ADVISOR',
        recommendationsCount: recommendations.length,
        draftsCount: drafts.length,
      },
      status: 'PREVIEW_ONLY',
    });
  }

  const summaryParts = [
    `**Scope:** ${briefing.scope || 'CRM Snapshot'} (Read-Only Advisor Mode — no CRM changes made).`,
    `• **Leads:** ${briefing.totalLeads ?? leadsList.length} total (${briefing.pendingLeads ?? pendingLeads.length} pending, ${briefing.hotLeads ?? 0} high-priority${briefing.redFlagLeads ? `, ${briefing.redFlagLeads} red-flagged` : ''}).`,
    `• **Pipeline:** ${stalledDeals.length} stalled deal(s) untouched >3 days, ${negotiatingDeals.length} currently in Negotiating.`,
    `• **Tasks:** ${overdueTasks.length} open/overdue, ${reviewTasks.length} awaiting Admin Review.`,
    `• **Comms & Finance:** ${briefing.unreadWhatsAppMessages ?? 0} unread WhatsApp messages, ${pendingQuotes.length} pending fee/quote balance(s).`,
  ];

  return {
    answer: summaryParts.join('\n'),
    recommendations: recommendations.slice(0, 8),
    drafts: drafts.slice(0, 5),
    proposedActions: proposedActions.slice(0, 4),
  };
}

let compiledGraphCache: ReturnType<typeof buildCompiledGraph> | null = null;

function buildCompiledGraph() {
  const checkpointer = new PrismaPostgresSaver();

  const graph = new StateGraph(AgentGraphAnnotation)
    .addNode('read_crm_data', async (state: AgentState) => {
      const toolNames = selectToolsForQuery(state.mode, state.userMessage);
      const results = await Promise.all(
        toolNames.map((toolName) =>
          runReadOnlyTool(toolName, state.user, state.userMessage).catch((err) => ({
            name: toolName,
            label: toolName,
            count: 0,
            data: { error: err instanceof Error ? err.message : 'Read error' },
          })),
        ),
      );

      const sourcesChecked: SourceCheckItem[] = results.map((r) => ({
        name: r.name,
        label: r.label,
        count: r.count,
        status: r.count > 0 ? 'ok' : 'empty',
      }));

      const crmSnapshot: Record<string, unknown> = {};
      for (const r of results) {
        crmSnapshot[r.name] = r.data;
      }

      return {
        sourcesChecked,
        crmSnapshot,
        interruptPreview: {
          gateName: 'human_approval_gate',
          betaMode: 'READ_ONLY_ADVISOR',
          autoExecutionEnabled: false,
          interrupted: false,
          note: 'Beta Read-Only Advisor Mode — awaiting gate evaluation.',
          actionsCount: 0,
        } satisfies InterruptPreviewPayload,
      };
    })
    .addNode('analyze_and_suggest', async (state: AgentState) => {
      const fallback = synthesizeLocalAdvisorOutput(
        state.mode,
        state.userMessage,
        state.crmSnapshot || {},
      );

      const { apiKey } = getGeminiConfig();
      if (!apiKey) {
        return {
          ...fallback,
          modelUsed: 'local-crm-advisor',
        };
      }

      const compactSnapshotJson = JSON.stringify(state.crmSnapshot).slice(0, 14000);
      const prompt = [
        'You are GapLink AI Agent (Beta) operating strictly in READ-ONLY ADVISOR MODE.',
        'RULES:',
        '1. Never invent names, phone numbers, emails, amounts, or records not present in the JSON snapshot.',
        '2. Never claim you edited, sent, created, or deleted any CRM record — all actions are advisor suggestions or copy-paste drafts only.',
        '3. Return STRICT JSON ONLY matching schema:',
        '{',
        '  "answer": "Concise markdown executive answer grounded in the snapshot",',
        '  "recommendations": [{ "module": "Leads|Pipeline|Tasks|WhatsApp|Broadcasts|Finance", "priority": "HIGH|MEDIUM|LOW", "title": "...", "reason": "...", "suggestedNextStep": "...", "entityName": "..." }],',
        '  "drafts": [{ "id": "...", "kind": "whatsapp|broadcast|email|quote", "title": "...", "target": "...", "phone": "...", "body": "..." }],',
        '  "proposedActions": [{ "id": "...", "actionType": "...", "target": "...", "summary": "...", "payloadPreview": {}, "status": "PREVIEW_ONLY" }]',
        '}',
        `USER ROLE SCOPE: ${state.user.role} (${state.user.name})`,
        `REQUEST MODE: ${state.mode}`,
        `USER REQUEST: ${state.userMessage}`,
        `LIVE READ-ONLY CRM SNAPSHOT:\n${compactSnapshotJson}`,
      ].join('\n');

      try {
        const res = await callGemini(prompt, {
          jsonMode: true,
          temperature: 0.2,
          maxOutputTokens: 1600,
        });
        const parsed = JSON.parse(res.text) as {
          answer?: string;
          recommendations?: RecommendationItem[];
          drafts?: DraftItem[];
          proposedActions?: ProposedActionItem[];
        };

        return {
          answer: typeof parsed.answer === 'string' && parsed.answer.trim() ? parsed.answer : fallback.answer,
          recommendations:
            Array.isArray(parsed.recommendations) && parsed.recommendations.length > 0
              ? parsed.recommendations.slice(0, 8)
              : fallback.recommendations,
          drafts:
            Array.isArray(parsed.drafts) && parsed.drafts.length > 0
              ? parsed.drafts.slice(0, 5)
              : fallback.drafts,
          proposedActions:
            Array.isArray(parsed.proposedActions) && parsed.proposedActions.length > 0
              ? parsed.proposedActions.map((a, i) => ({
                  ...a,
                  id: a.id || `preview-${i + 1}`,
                  status: 'PREVIEW_ONLY' as const,
                }))
              : fallback.proposedActions,
          modelUsed: res.model,
        };
      } catch {
        return {
          ...fallback,
          modelUsed: 'local-crm-advisor',
        };
      }
    })
    .addNode('human_approval_gate', async (state: AgentState) => {
      const actionsCount = Array.isArray(state.proposedActions) ? state.proposedActions.length : 0;

      // Placeholder human-in-the-loop gate using LangGraph interrupt() in preview mode;
      // disabled from side effects in Beta so no automatic CRM writes ever occur.
      if (state.mode === 'preview' && actionsCount > 0) {
        interrupt({
          gateName: 'human_approval_gate',
          betaMode: 'READ_ONLY_ADVISOR',
          message: 'Phase 2 Human Approval Gate (Preview Only in Beta — zero mutations executed)',
          proposedActions: state.proposedActions,
        });
      }

      return {
        interruptPreview: {
          gateName: 'human_approval_gate',
          betaMode: 'READ_ONLY_ADVISOR',
          autoExecutionEnabled: false,
          interrupted: state.mode === 'preview' && actionsCount > 0,
          note: 'Beta Read-Only Advisor Mode — proposed CRM updates remain preview-only until Phase 2 approval execution is enabled.',
          actionsCount,
        } satisfies InterruptPreviewPayload,
      };
    })
    .addEdge(START, 'read_crm_data')
    .addEdge('read_crm_data', 'analyze_and_suggest')
    .addEdge('analyze_and_suggest', 'human_approval_gate')
    .addEdge('human_approval_gate', END);

  return graph.compile({ checkpointer });
}

function getCompiledGraph() {
  if (!compiledGraphCache) {
    compiledGraphCache = buildCompiledGraph();
  }
  return compiledGraphCache;
}

export async function runAiAgentGraph(input: {
  threadId: string;
  user: SessionUser;
  mode: AgentMode;
  userMessage: string;
}): Promise<AgentRunResult> {
  const compiled = getCompiledGraph();

  const rawResult = (await compiled.invoke(
    {
      threadId: input.threadId,
      user: input.user,
      mode: input.mode,
      userMessage: input.userMessage,
      sourcesChecked: [],
      crmSnapshot: {},
      answer: '',
      recommendations: [],
      drafts: [],
      proposedActions: [],
      modelUsed: 'local-crm-advisor',
    },
    {
      configurable: {
        thread_id: input.threadId,
      },
    },
  )) as AgentState & { __interrupt__?: Array<{ value?: unknown }> };

  const wasInterrupted = Array.isArray(rawResult.__interrupt__) && rawResult.__interrupt__.length > 0;
  const proposedActions = Array.isArray(rawResult.proposedActions) ? rawResult.proposedActions : [];

  const interruptPreview: InterruptPreviewPayload = wasInterrupted
    ? {
        gateName: 'human_approval_gate',
        betaMode: 'READ_ONLY_ADVISOR',
        autoExecutionEnabled: false,
        interrupted: true,
        note: 'LangGraph interrupt() paused at human_approval_gate in Preview-Only mode. Copy drafts or review proposed payloads below; Phase 2 will unlock 1-click execution.',
        actionsCount: proposedActions.length,
      }
    : (rawResult.interruptPreview ?? {
        gateName: 'human_approval_gate',
        betaMode: 'READ_ONLY_ADVISOR',
        autoExecutionEnabled: false,
        interrupted: false,
        note: 'Beta Read-Only Advisor Mode — no automatic CRM changes performed.',
        actionsCount: proposedActions.length,
      });

  return {
    threadId: input.threadId,
    mode: input.mode,
    answer: rawResult.answer || 'Ready.',
    sourcesChecked: rawResult.sourcesChecked || [],
    recommendations: rawResult.recommendations || [],
    drafts: rawResult.drafts || [],
    proposedActions,
    interruptPreview,
    modelUsed: rawResult.modelUsed || 'local-crm-advisor',
  };
}
