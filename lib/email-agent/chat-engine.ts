import { prisma } from '@/lib/prisma';
import { getGeminiConfig } from '@/lib/gemini-client';
import { isMasterAdminProtected } from '@/lib/auth/rbac-constants';
import type { SessionUser } from '@/lib/auth/types';
import { generateFollowUpEmailDraft } from './draft-engine';

export interface EmailChatCitation {
  emailId: string;
  subject: string;
  folderName: string;
  receivedAt: string;
  senderName: string | null;
}

export interface EmailChatResponse {
  answer: string;
  verifiedFacts: string[];
  recommendations: string[];
  citations: EmailChatCitation[];
  matchedTasksCount: number;
  generatedDraft?: {
    id: string;
    subject: string;
    recipientEmail: string;
    recipientName: string | null;
  } | null;
  modelUsed: string;
}

function isAdminUser(user: SessionUser): boolean {
  const role = (user.role || '').toLowerCase();
  return (
    role === 'admin' ||
    role === 'administrator' ||
    isMasterAdminProtected(user.email || '')
  );
}

async function runChatGemini(prompt: string): Promise<{ text: string; model: string } | null> {
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) return null;

  const candidates = [model, 'gemini-3.5-flash', 'gemini-flash-lite-latest'].filter(
    (v, i, a) => Boolean(v) && a.indexOf(v) === i,
  );

  for (const m of candidates) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.15,
              candidateCount: 1,
              maxOutputTokens: 1600,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (!res.ok) continue;
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const textPart = parts.find((p: any) => p.text && !p.thought);
      const raw = String(textPart?.text || parts[0]?.text || '').trim();
      if (!raw) continue;
      return { text: raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim(), model: m };
    } catch {
      continue;
    }
  }
  return null;
}

export async function runEmailIntelligenceChat(params: {
  question: string;
  user: SessionUser;
}): Promise<EmailChatResponse> {
  const admin = isAdminUser(params.user);
  const q = params.question.trim();
  const qLower = q.toLowerCase();

  const taskWhere = admin
    ? {}
    : {
        OR: [
          { assignedToUserId: params.user.id },
          { assignedToEmail: params.user.email },
          { assignedToName: params.user.name },
        ],
      };

  const [tasks, recentEmails] = await Promise.all([
    prisma.extractedTask.findMany({
      where: taskWhere,
      include: {
        emailRefs: {
          include: {
            processedEmail: {
              select: {
                id: true,
                subject: true,
                folderName: true,
                senderName: true,
                receivedAt: true,
              },
            },
          },
          orderBy: { reportedAt: 'desc' },
          take: 3,
        },
        history: {
          orderBy: { reportDate: 'desc' },
          take: 4,
        },
      },
      orderBy: { lastReportedDate: 'desc' },
      take: 150,
    }),
    admin
      ? prisma.processedEmail.findMany({
          where: { parseStatus: 'PROCESSED' },
          orderBy: { receivedAt: 'desc' },
          take: 25,
          select: {
            id: true,
            subject: true,
            folderName: true,
            senderName: true,
            senderEmail: true,
            receivedAt: true,
            parseSummary: true,
            extractedTaskCount: true,
          },
        })
      : Promise.resolve([]),
  ]);

  if (tasks.length === 0 && recentEmails.length === 0) {
    return {
      answer:
        'No processed operational emails or tracked tasks are in the Email Intelligence database yet. Configure monitored Outlook folders and click "Scan Emails" first so I can answer using real email records.',
      verifiedFacts: [],
      recommendations: [
        admin
          ? 'Open Configuration -> select your Outlook task folders -> click Scan Emails.'
          : 'Ask your administrator to sync Outlook operational task folders.',
      ],
      citations: [],
      matchedTasksCount: 0,
      generatedDraft: null,
      modelUsed: 'grounded-db-check',
    };
  }

  // Handle explicit draft generation request cleanly inside chat (Admins only; NEVER auto-sends)
  let generatedDraft: EmailChatResponse['generatedDraft'] = null;
  if (
    admin &&
    /\b(prepare|draft|write|generate)\b.*\b(email|follow[- ]?up|mail)\b/i.test(qLower)
  ) {
    const wantsOverdue = /overdue/i.test(qLower);
    const wantsDisappeared = /disappear|missing/i.test(qLower);
    const targetTasks = tasks.filter((t) => {
      if (wantsOverdue) return t.isOverdue && t.currentStatus !== 'COMPLETED';
      if (wantsDisappeared) return t.isDisappeared;
      return t.currentStatus !== 'COMPLETED' && (t.isOverdue || t.isDisappeared || t.isStagnant);
    });
    if (targetTasks.length > 0) {
      const draft = await generateFollowUpEmailDraft({
        taskIds: targetTasks.slice(0, 8).map((t) => t.id),
        draftType: targetTasks.length > 1 ? 'CONSOLIDATED' : 'INDIVIDUAL',
        customInstruction: q,
        user: params.user,
      });
      generatedDraft = {
        id: draft.id,
        subject: draft.subject,
        recipientEmail: draft.recipientEmail,
        recipientName: draft.recipientName,
      };
    }
  }

  const nowMs = Date.now();
  const compactTasks = tasks.slice(0, 75).map((t) => ({
    code: t.taskCode,
    title: t.title,
    employee: t.assignedToName,
    status: t.currentStatus,
    previousStatus: t.previousStatus,
    allocatedAt: t.allocationDate.toISOString(),
    expectedDeadline: t.expectedDeadline ? t.expectedDeadline.toISOString() : null,
    lastReportedAt: t.lastReportedDate.toISOString(),
    pendingDays: Math.floor((nowMs - t.allocationDate.getTime()) / (1000 * 3600 * 24)),
    carryForwards: t.carryForwardCount,
    consecutiveUnchanged: t.consecutiveSameStatusCount,
    missingReports: t.missingReportsCount,
    isOverdue: t.isOverdue,
    isDisappeared: t.isDisappeared,
    isStagnant: t.isStagnant,
    sourceEmails: t.emailRefs.map((r) => ({
      emailId: r.processedEmail.id,
      subject: r.processedEmail.subject,
      folder: r.processedEmail.folderName,
      date: r.processedEmail.receivedAt.toISOString(),
      excerpt: r.excerpt,
    })),
  }));

  const citationPool = new Map<string, EmailChatCitation>();
  for (const e of recentEmails) {
    citationPool.set(e.id, {
      emailId: e.id,
      subject: e.subject,
      folderName: e.folderName,
      receivedAt: e.receivedAt.toISOString(),
      senderName: e.senderName,
    });
  }
  for (const t of tasks) {
    for (const r of t.emailRefs) {
      if (!citationPool.has(r.processedEmail.id)) {
        citationPool.set(r.processedEmail.id, {
          emailId: r.processedEmail.id,
          subject: r.processedEmail.subject,
          folderName: r.processedEmail.folderName,
          receivedAt: r.processedEmail.receivedAt.toISOString(),
          senderName: r.processedEmail.senderName,
        });
      }
    }
  }

  const geminiPrompt = `You are GapAnchor Email Intelligence Agent Assistant.
Answer the user's question strictly using the REAL historical database records below.
NEVER fabricate tasks, counts, employees, dates, or completion statuses. If records do not cover the asked period or employee, state that clearly.
Distinguish strictly between VERIFIED FACTS (from email history) and AI RECOMMENDATIONS.

USER QUESTION: "${q}"
${generatedDraft ? `\nNOTE: A follow-up draft ("${generatedDraft.subject}" to ${generatedDraft.recipientEmail}) was saved as an editable DRAFT (not sent). Mention that the user can review and submit it to Approvals.\n` : ''}
TRACKED TASKS JSON (${compactTasks.length} shown):
${JSON.stringify(compactTasks.slice(0, 50))}

RECENT PROCESSED EMAILS (${recentEmails.length}):
${JSON.stringify(recentEmails.slice(0, 15))}

Return valid JSON only:
{
  "answer": "clear, accurate answer referencing exact task codes, dates, counts & employees",
  "verifiedFacts": ["short bullet 1", "short bullet 2"],
  "recommendations": ["next step 1"],
  "citedEmailIds": ["emailId1", "emailId2"]
}`;

  const ai = await runChatGemini(geminiPrompt);
  if (ai) {
    try {
      const parsed = JSON.parse(ai.text);
      const citedIds: string[] = Array.isArray(parsed.citedEmailIds) ? parsed.citedEmailIds : [];
      const citations = citedIds
        .map((id) => citationPool.get(id))
        .filter((c): c is EmailChatCitation => Boolean(c));

      return {
        answer: String(parsed.answer || 'No summary generated.'),
        verifiedFacts: Array.isArray(parsed.verifiedFacts)
          ? parsed.verifiedFacts.map((x: any) => String(x)).slice(0, 12)
          : [],
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations.map((x: any) => String(x)).slice(0, 6)
          : [],
        citations: citations.slice(0, 8),
        matchedTasksCount: tasks.length,
        generatedDraft,
        modelUsed: ai.model,
      };
    } catch {}
  }

  // Deterministic database-grounded fallback answer
  const overdue = tasks.filter((t) => t.isOverdue && t.currentStatus !== 'COMPLETED');
  const disappeared = tasks.filter((t) => t.isDisappeared);
  const completed = tasks.filter((t) => t.currentStatus === 'COMPLETED');
  const pending = tasks.filter((t) => t.currentStatus === 'PENDING' || t.currentStatus === 'IN_PROGRESS');

  const facts: string[] = [
    `Tracked Tasks: ${tasks.length} total (${completed.length} Completed, ${pending.length} Pending/In Progress, ${overdue.length} Overdue, ${disappeared.length} Disappeared).`,
  ];

  if (/disappear|missing/i.test(qLower)) {
    disappeared.slice(0, 6).forEach((t) =>
      facts.push(
        `[${t.taskCode}] "${t.title}" (${t.assignedToName}) — missing from ${t.missingReportsCount} report(s).`,
      ),
    );
  } else if (/overdue|pending/i.test(qLower)) {
    overdue.slice(0, 6).forEach((t) =>
      facts.push(
        `[${t.taskCode}] "${t.title}" (${t.assignedToName}) — carried forward ${t.carryForwardCount}x.`,
      ),
    );
  } else if (/carry|twice|stagnant/i.test(qLower)) {
    tasks
      .filter((t) => t.carryForwardCount >= 2 || t.isStagnant)
      .slice(0, 6)
      .forEach((t) =>
        facts.push(
          `[${t.taskCode}] "${t.title}" (${t.assignedToName}) — carry forwards: ${t.carryForwardCount}, status: ${t.currentStatus}.`,
        ),
      );
  }

  return {
    answer:
      generatedDraft
        ? `Prepared follow-up email draft "${generatedDraft.subject}" for ${generatedDraft.recipientEmail} inside AI Email Drafts (pending human submission to Approvals — nothing sent automatically).`
        : facts.join('\n'),
    verifiedFacts: facts,
    recommendations:
      overdue.length + disappeared.length > 0
        ? ['Review Overdue and Disappeared Tasks and submit follow-up drafts to the CRM Approvals queue.']
        : ['All tracked tasks are currently accounted for.'],
    citations: Array.from(citationPool.values()).slice(0, 5),
    matchedTasksCount: tasks.length,
    generatedDraft,
    modelUsed: 'deterministic-db-query',
  };
}
