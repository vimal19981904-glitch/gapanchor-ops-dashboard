import { Annotation, END, START, StateGraph, interrupt } from '@langchain/langgraph';
import type { SessionUser } from '@/lib/auth/types';
import { getGeminiConfig } from '@/lib/gemini-client';
import { PrismaPostgresSaver } from './postgres-checkpointer';
import {
  extractTaskDraftFromPrompt,
  isTaskCreationIntent,
  resolveEmployeeAssignee,
  type EmployeeOwnerOption,
} from './task-parser';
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

const FAST_ADVISOR_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3-flash-preview',
];

async function callFastAdvisorGemini(
  apiKey: string,
  prompt: string,
): Promise<{ text: string; model: string }> {
  let lastError = 'Gemini request failed';
  for (const model of FAST_ADVISOR_MODELS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              candidateCount: 1,
              maxOutputTokens: 1600,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (!res.ok) {
        lastError = `${res.status}: ${(await res.text()).slice(0, 180)}`;
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const textPart = parts.find((p: any) => p.text && !p.thought);
      const raw = String(textPart?.text || parts[0]?.text || '').trim();
      if (!raw) continue;
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return { text: cleaned, model };
    } catch (err: any) {
      lastError = err?.name === 'AbortError' ? `${model} timed out after 7s` : String(err?.message || err);
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw new Error(lastError);
}

type AgentState = typeof AgentGraphAnnotation.State;

function synthesizeLocalAdvisorOutput(
  mode: AgentMode,
  userMessage: string,
  snapshot: Record<string, any>,
  user: SessionUser,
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

  const employeesList: EmployeeOwnerOption[] = Array.isArray(snapshot.list_employees)
    ? snapshot.list_employees
    : [];
  const searchContacts: any[] = Array.isArray(snapshot.search_contacts)
    ? snapshot.search_contacts
    : [];

  if (isTaskCreationIntent(userMessage)) {
    const taskDraft = extractTaskDraftFromPrompt(
      userMessage,
      employeesList,
      searchContacts.length > 0 ? searchContacts : leadsList,
      user,
    );
    const taskAction: ProposedActionItem = {
      id: `approve-task-${Date.now()}`,
      actionType: 'CREATE_TASK',
      target: taskDraft.assignedToName || user.name || 'Team',
      summary: `Create task "${taskDraft.title}" (${taskDraft.priority}) for ${taskDraft.assignedToName || user.name}`,
      payloadPreview: { ...taskDraft },
      status: 'AWAITING_APPROVAL',
    };

    const dueLabel = taskDraft.dueAt
      ? ` · **Due:** ${new Date(taskDraft.dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`
      : '';
    const leadLabel = taskDraft.matchedLeadName
      ? `\n• **Linked Lead:** ${taskDraft.matchedLeadName}${taskDraft.relatedPhone ? ` (${taskDraft.relatedPhone})` : ''}`
      : '';

    return {
      answer: [
        `**Task Copilot — Awaiting 1-Click Approval** (Paused at LangGraph \`human_approval_gate\`; nothing created yet).`,
        `• **Task:** ${taskDraft.title}`,
        `• **Assignee:** ${taskDraft.assignedToName || user.name}`,
        `• **Priority:** ${taskDraft.priority}${dueLabel}${leadLabel}`,
        `\nReview or edit fields below and click **Approve & Create Task** to publish straight to the **Tasks & Escalations** dashboard.`,
      ].join('\n'),
      recommendations: [],
      drafts: [],
      proposedActions: [taskAction],
    };
  }

  const searchContactsList: any[] = Array.isArray(snapshot.search_contacts)
    ? snapshot.search_contacts
    : [];
  const paymentsList: any[] = Array.isArray(snapshot.list_payments)
    ? snapshot.list_payments
    : [];

  const summaryParts: string[] = [];

  if (unreadChats.length > 0 && /whatsapp|chat|reply|unread|message/i.test(userMessage)) {
    summaryParts.push(
      `**WhatsApp Threads Needing Attention (${unreadChats.length} unread):**\n` +
        unreadChats
          .slice(0, 5)
          .map((c) => `• **${c.name || `+${c.phone}`}** (${c.unreadCount} unread): "${(c.lastMessage || '').slice(0, 80)}"`)
          .join('\n'),
    );
  }

  if (paymentsList.length > 0 && /revenue|income|payment|finance|fee/i.test(userMessage)) {
    const totalInc = paymentsList
      .filter((p) => String(p.type || '').toLowerCase() === 'income')
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const totalExp = paymentsList
      .filter((p) => String(p.type || '').toLowerCase() === 'expense')
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    summaryParts.push(
      `**Finance & Payments Summary (Latest ${paymentsList.length} Transactions):**\n` +
        `• **Income:** ₹${totalInc.toLocaleString('en-IN')} · **Expense:** ₹${totalExp.toLocaleString('en-IN')} · **Net:** ₹${(totalInc - totalExp).toLocaleString('en-IN')}\n` +
        paymentsList
          .slice(0, 4)
          .map((p) => `• ${p.date || 'Recent'} — ${p.sourceOrCategory || p.type}: ₹${Number(p.amount || 0).toLocaleString('en-IN')} (${p.paymentMethod || p.type})`)
          .join('\n'),
    );
  }

  if (searchContactsList.length > 0 && /who|about|find|search|lead|contact/i.test(userMessage)) {
    summaryParts.push(
      `**Matching CRM Contacts:**\n` +
        searchContactsList
          .slice(0, 4)
          .map((c) => `• **${c.participantName}** (${c.topic || 'Training'} · ${c.contactStatus || 'Pending'}${c.phone ? ` · ${c.phone}` : ''})`)
          .join('\n'),
    );
  }

  summaryParts.push(
    `**Scope:** ${briefing.scope || 'CRM Snapshot'} (Read-Only Advisor Mode — no CRM changes made).`,
    `• **Leads:** ${briefing.totalLeads ?? leadsList.length} total (${briefing.pendingLeads ?? pendingLeads.length} pending, ${briefing.hotLeads ?? 0} high-priority${briefing.redFlagLeads ? `, ${briefing.redFlagLeads} red-flagged` : ''}).`,
    `• **Pipeline:** ${stalledDeals.length} stalled deal(s) untouched >3 days, ${negotiatingDeals.length} currently in Negotiating.`,
    `• **Tasks:** ${overdueTasks.length} open/overdue, ${reviewTasks.length} awaiting Admin Review.`,
    `• **Comms & Finance:** ${briefing.unreadWhatsAppMessages ?? 0} unread WhatsApp messages, ${pendingQuotes.length} pending fee/quote balance(s).`,
  );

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
      const toolSet = new Set(selectToolsForQuery(state.mode, state.userMessage));
      if (isTaskCreationIntent(state.userMessage)) {
        toolSet.add('list_employees');
        toolSet.add('search_contacts');
      }
      const toolNames = Array.from(toolSet);
      // Execute sequentially so serverless connection_limit=1 Postgres pools never time out
      const results = [];
      for (const toolName of toolNames) {
        try {
          results.push(await runReadOnlyTool(toolName, state.user, state.userMessage));
        } catch (err) {
          results.push({
            name: toolName,
            label: toolName,
            count: 0,
            data: { error: err instanceof Error ? err.message : 'Read error' },
          });
        }
      }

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
      const snapshot = (state.crmSnapshot || {}) as Record<string, any>;
      const employeesList: EmployeeOwnerOption[] = Array.isArray(snapshot.list_employees)
        ? snapshot.list_employees
        : [];
      const fallback = synthesizeLocalAdvisorOutput(
        state.mode,
        state.userMessage,
        snapshot,
        state.user,
      );

      const taskRequested = isTaskCreationIntent(state.userMessage);
      const { apiKey } = getGeminiConfig();
      if (!apiKey) {
        return {
          ...fallback,
          crmSnapshot: {},
          modelUsed: 'local-crm-advisor',
        };
      }

      const compactSnapshotJson = JSON.stringify(state.crmSnapshot).slice(0, 9500);
      const prompt = [
        'You are GapLink AI Agent operating in Advisor + Human-Approved Task Copilot mode.',
        'RULES:',
        '1. Never invent names, phone numbers, emails, amounts, or records not present in the JSON snapshot.',
        '2. Never claim a task or record is already created — all writes wait behind human_approval_gate.',
        '3. If the user asks to create/assign/schedule a task or reminder, include ONE action in "proposedActions" with actionType: "CREATE_TASK", status: "AWAITING_APPROVAL", and payloadPreview: { title, description, priority ("LOW"|"MEDIUM"|"HIGH"|"URGENT"), dueAt (ISO string or null), assignedToId (exact id from list_employees or null), assignedToName (exact name from list_employees), relatedPhone, relatedEnquiryId }. Any other proposedActions must have status: "PREVIEW_ONLY".',
        '4. Return STRICT JSON ONLY matching schema:',
        '{',
        '  "answer": "Concise markdown executive answer grounded in the snapshot",',
        '  "recommendations": [{ "module": "Leads|Pipeline|Tasks|WhatsApp|Broadcasts|Finance", "priority": "HIGH|MEDIUM|LOW", "title": "...", "reason": "...", "suggestedNextStep": "...", "entityName": "..." }],',
        '  "drafts": [{ "id": "...", "kind": "whatsapp|broadcast|email|quote", "title": "...", "target": "...", "phone": "...", "body": "..." }],',
        '  "proposedActions": [{ "id": "...", "actionType": "...", "target": "...", "summary": "...", "payloadPreview": {}, "status": "AWAITING_APPROVAL|PREVIEW_ONLY" }]',
        '}',
        `CURRENT UTC TIME: ${new Date().toISOString()} (IST is UTC+05:30)`,
        `USER ROLE SCOPE: ${state.user.role} (${state.user.name})`,
        `REQUEST MODE: ${state.mode}`,
        `USER REQUEST: ${state.userMessage}`,
        `LIVE READ-ONLY CRM SNAPSHOT:\n${compactSnapshotJson}`,
      ].join('\n');

      try {
        const res = await callFastAdvisorGemini(apiKey, prompt);
        const parsed = JSON.parse(res.text) as {
          answer?: string;
          recommendations?: RecommendationItem[];
          drafts?: DraftItem[];
          proposedActions?: ProposedActionItem[];
        };

        let finalActions: ProposedActionItem[] =
          Array.isArray(parsed.proposedActions) && parsed.proposedActions.length > 0
            ? parsed.proposedActions.map((a, i) => {
                if (a.actionType === 'CREATE_TASK') {
                  const rawPayload = (a.payloadPreview || {}) as Record<string, any>;
                  const fallbackTask = fallback.proposedActions[0]?.payloadPreview || {};
                  const resolved = resolveEmployeeAssignee(
                    String(rawPayload.assignedToName || rawPayload.assignedToId || state.userMessage),
                    employeesList,
                    state.user,
                  );
                  return {
                    ...a,
                    id: a.id || `approve-task-${Date.now()}-${i}`,
                    actionType: 'CREATE_TASK',
                    target: resolved.assignedToName || String(rawPayload.assignedToName || state.user.name),
                    payloadPreview: {
                      ...fallbackTask,
                      ...rawPayload,
                      title: String(rawPayload.title || fallbackTask.title || 'Follow up'),
                      description: rawPayload.description || fallbackTask.description || null,
                      priority: String(rawPayload.priority || fallbackTask.priority || 'MEDIUM').toUpperCase(),
                      dueAt: rawPayload.dueAt || fallbackTask.dueAt || null,
                      assignedToId: resolved.assignedToId || rawPayload.assignedToId || fallbackTask.assignedToId || null,
                      assignedToName: resolved.assignedToName || rawPayload.assignedToName || fallbackTask.assignedToName || state.user.name,
                      relatedPhone: rawPayload.relatedPhone || fallbackTask.relatedPhone || null,
                      relatedEnquiryId: rawPayload.relatedEnquiryId || fallbackTask.relatedEnquiryId || null,
                      matchedLeadName: rawPayload.matchedLeadName || fallbackTask.matchedLeadName || null,
                    },
                    status: 'AWAITING_APPROVAL' as const,
                  };
                }
                return {
                  ...a,
                  id: a.id || `preview-${i + 1}`,
                  status: 'PREVIEW_ONLY' as const,
                };
              })
            : fallback.proposedActions;

        if (taskRequested && !finalActions.some((a) => a.actionType === 'CREATE_TASK')) {
          finalActions = [...fallback.proposedActions, ...finalActions];
        }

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
          proposedActions: finalActions,
          crmSnapshot: {},
          modelUsed: res.model,
        };
      } catch {
        return {
          ...fallback,
          crmSnapshot: {},
          modelUsed: 'local-crm-advisor',
        };
      }
    })
    .addNode('human_approval_gate', async (state: AgentState) => {
      const actions = Array.isArray(state.proposedActions) ? state.proposedActions : [];
      const actionsCount = actions.length;
      const hasApprovalTask = actions.some(
        (a) => a.actionType === 'CREATE_TASK' && a.status === 'AWAITING_APPROVAL',
      );

      // Interrupt at human_approval_gate for interactive task creation approvals OR Action Preview mode.
      // Zero CRM writes happen here — execution requires explicit 1-click user approval.
      if (hasApprovalTask || (state.mode === 'preview' && actionsCount > 0)) {
        interrupt({
          gateName: 'human_approval_gate',
          betaMode: hasApprovalTask ? 'HUMAN_APPROVAL_GATE' : 'READ_ONLY_ADVISOR',
          message: hasApprovalTask
            ? 'Paused at human_approval_gate: review & approve task draft before writing to /tasks.'
            : 'Phase 2 Human Approval Gate (Preview Only in Beta — zero mutations executed)',
          proposedActions: actions,
        });
      }

      return {
        interruptPreview: {
          gateName: 'human_approval_gate',
          betaMode: 'READ_ONLY_ADVISOR',
          autoExecutionEnabled: false,
          requiresApproval: false,
          interrupted: false,
          note: 'Beta Read-Only Advisor Mode — no automatic CRM changes executed.',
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
  const hasApprovalTask = proposedActions.some(
    (a) => a.actionType === 'CREATE_TASK' && a.status === 'AWAITING_APPROVAL',
  );

  const interruptPreview: InterruptPreviewPayload = wasInterrupted
    ? {
        gateName: 'human_approval_gate',
        betaMode: hasApprovalTask ? 'HUMAN_APPROVAL_GATE' : 'READ_ONLY_ADVISOR',
        autoExecutionEnabled: false,
        requiresApproval: hasApprovalTask,
        interrupted: true,
        note: hasApprovalTask
          ? 'LangGraph interrupt() paused at human_approval_gate. Review owner, priority & due time, then click Approve & Create Task.'
          : 'LangGraph interrupt() paused at human_approval_gate in Preview-Only mode. Copy drafts or review proposed payloads below.',
        actionsCount: proposedActions.length,
      }
    : (rawResult.interruptPreview ?? {
        gateName: 'human_approval_gate',
        betaMode: 'READ_ONLY_ADVISOR',
        autoExecutionEnabled: false,
        requiresApproval: false,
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
