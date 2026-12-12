import { prisma } from '@/lib/prisma';
import { getGeminiConfig } from '@/lib/gemini-client';
import {
  fetchFolderMessages,
  resolveEmailAgentGraphAuth,
  type FetchedGraphEmail,
} from './graph-mail';
import type {
  EmailAgentScanResult,
  ExtractedTaskStatus,
  MatchingSensitivity,
  SelectedOutlookFolder,
} from './types';

interface ParsedTaskCandidate {
  title: string;
  description: string;
  category: 'PROD_SUPPORT' | 'OPERATIONS' | 'DEVELOPMENT' | 'ADMIN' | 'FOLLOW_UP';
  assignedToName: string;
  assignedToEmail: string | null;
  reportedStatus: ExtractedTaskStatus;
  expectedDeadlineIso: string | null;
  evidenceSnippet: string;
  confidence: number;
}

interface EmailParseOutput {
  isOperationalTaskEmail: boolean;
  parseSummary: string;
  tasks: ParsedTaskCandidate[];
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'to', 'of', 'in', 'on', 'with', 'by', 'from',
  'is', 'are', 'was', 'were', 'be', 'been', 'will', 'should', 'please', 'need', 'needs',
  'task', 'tasks', 'issue', 'issues', 'item', 'items', 'work', 'update', 'updates',
]);

const SYNONYMS: Record<string, string> = {
  fix: 'resolve',
  fixed: 'resolve',
  fixing: 'resolve',
  correct: 'resolve',
  corrected: 'resolve',
  solve: 'resolve',
  solved: 'resolve',
  bug: 'issue',
  error: 'issue',
  functionality: 'feature',
  mobile: 'mobile',
  crm: 'crm',
};

export function normalizeTaskKey(title: string): string {
  const stripped = title
    .replace(/\((?:previous\s+)?carry[- ]?forward\)/gi, ' ')
    .replace(/\[(?:completed|pending|in progress|cancelled|deferred)\]/gi, ' ');
  const words = stripped
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => SYNONYMS[w] || w)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return Array.from(new Set(words)).sort().join(' ').slice(0, 180);
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter(Boolean));
  const setB = new Set(b.split(/\s+/).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  setA.forEach((t) => {
    if (setB.has(t)) intersection++;
  });
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function normalizeStatus(raw: string): ExtractedTaskStatus {
  const s = String(raw || '').toUpperCase().trim();
  if (/COMPLET|DONE|CLOSED|RESOLVED|FIXED|FINISHED/.test(s)) return 'COMPLETED';
  if (/IN[_\s-]?PROGRESS|WIP|ONGOING|WORKING|STARTED/.test(s)) return 'IN_PROGRESS';
  if (/CANCEL|DROPPED|ABORTED/.test(s)) return 'CANCELLED';
  if (/DEFER|HOLD|POSTPONED|BACKLOG/.test(s)) return 'DEFERRED';
  if (/PEND|OPEN|TODO|ALLOCAT|NEXT|CARR|WAIT/.test(s)) return 'PENDING';
  return 'UNKNOWN';
}

function normalizeCategory(raw: string): ParsedTaskCandidate['category'] {
  const c = String(raw || '').toUpperCase().trim();
  if (c.includes('DEV')) return 'DEVELOPMENT';
  if (c.includes('OP')) return 'OPERATIONS';
  if (c.includes('ADMIN')) return 'ADMIN';
  if (c.includes('FOLLOW')) return 'FOLLOW_UP';
  return 'PROD_SUPPORT';
}

async function callGeminiJson(prompt: string, maxTokens = 2400): Promise<any | null> {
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
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              candidateCount: 1,
              maxOutputTokens: maxTokens,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }
      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const textPart = parts.find((p: any) => p.text && !p.thought);
      const raw = String(textPart?.text || parts[0]?.text || '').trim();
      if (!raw) continue;
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return JSON.parse(cleaned);
    } catch {
      continue;
    }
  }
  return null;
}

function deterministicParseEmail(
  email: FetchedGraphEmail,
  employees: Array<{ id: string; name: string; email: string }>,
): EmailParseOutput {
  const combined = `${email.subject}\n${email.bodyText}`;
  const lower = combined.toLowerCase();

  const looksLikeTaskEmail =
    /\b(task|prod|support|allocat|pending|completed|in progress|carry forward|status|daily update|yesterday|next day)\b/i.test(
      lower,
    );

  if (!looksLikeTaskEmail) {
    return {
      isOperationalTaskEmail: false,
      parseSummary: 'Skipped — email does not appear to contain operational tasks or status updates.',
      tasks: [],
    };
  }

  const lines = email.bodyText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  const tasks: ParsedTaskCandidate[] = [];
  let sectionAssignee = email.senderName || 'Team / Unassigned';
  let sectionStatus: ExtractedTaskStatus = 'PENDING';

  for (const line of lines) {
    // Check if line is a section header indicating status or employee name
    if (/completed tasks?/i.test(line)) {
      sectionStatus = 'COMPLETED';
      continue;
    }
    if (/pending tasks?|next[- ]day allocations?|carry forward/i.test(line)) {
      sectionStatus = 'PENDING';
      continue;
    }
    if (/in progress/i.test(line) && line.length < 40) {
      sectionStatus = 'IN_PROGRESS';
      continue;
    }

    const empHeader = employees.find((e) =>
      line.toLowerCase().includes(e.name.toLowerCase()),
    );
    if (empHeader && line.length < 60 && line.endsWith(':')) {
      sectionAssignee = empHeader.name;
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/) || line.match(/^([^|]+)\|\s*([^|]+)$/);
    if (!bulletMatch) continue;

    let rawTitle = (bulletMatch[1] || line).trim();
    let explicitStatus: ExtractedTaskStatus = sectionStatus;
    if (bulletMatch[2]) {
      explicitStatus = normalizeStatus(bulletMatch[2]);
    } else if (/[-–:]\s*(completed|done|pending|in progress|cancelled|deferred)\s*$/i.test(rawTitle)) {
      const m = rawTitle.match(/^(.*?)[-–:]\s*(completed|done|pending|in progress|cancelled|deferred)\s*$/i);
      if (m) {
        rawTitle = m[1].trim();
        explicitStatus = normalizeStatus(m[2]);
      }
    }

    if (rawTitle.length < 4 || /^(task|status|description|employee|remarks)$/i.test(rawTitle)) {
      continue;
    }

    const matchedEmp =
      employees.find((e) => rawTitle.toLowerCase().includes(e.name.toLowerCase())) ||
      employees.find((e) => e.name.toLowerCase() === sectionAssignee.toLowerCase());

    tasks.push({
      title: rawTitle.slice(0, 140),
      description: line.slice(0, 500),
      category: 'PROD_SUPPORT',
      assignedToName: matchedEmp?.name || sectionAssignee,
      assignedToEmail: matchedEmp?.email || null,
      reportedStatus: explicitStatus,
      expectedDeadlineIso: null,
      evidenceSnippet: line.slice(0, 260),
      confidence: 0.65,
    });
  }

  return {
    isOperationalTaskEmail: tasks.length > 0,
    parseSummary:
      tasks.length > 0
        ? `Extracted ${tasks.length} task update(s) from "${email.subject}".`
        : 'No structured task items detected.',
    tasks: tasks.slice(0, 30),
  };
}

async function extractTasksFromEmail(
  email: FetchedGraphEmail,
  employees: Array<{ id: string; name: string; email: string }>,
): Promise<EmailParseOutput> {
  const empDirectory = employees
    .map((e) => `${e.name} <${e.email}>`)
    .slice(0, 30)
    .join(', ');

  const attachmentText = email.attachmentsSummary
    .filter((a) => a.excerpt)
    .map((a) => `Attachment "${a.name}":\n${a.excerpt}`)
    .join('\n\n');

  const prompt = `You are the GapAnchor CRM Email Intelligence Extraction Engine.
Read this Outlook email carefully and determine whether it contains operational/PROD support/team tasks, allocations, progress updates, carry-forwards, or completion reports.

EMAIL METADATA:
- Folder: ${email.folderName}${email.isSentItem ? ' (Sent Items)' : ''}
- Subject: ${email.subject}
- From: ${email.senderName} <${email.senderEmail}>
- Recipients: ${email.recipients.map((r) => `${r.name} <${r.address}>`).join(', ')}
- Timestamp: ${email.receivedAt}

CRM EMPLOYEE DIRECTORY (use exact name/email when matched; never invent employees):
${empDirectory || 'None listed'}

EMAIL BODY:
${email.bodyText.slice(0, 9000)}
${attachmentText ? `\n${attachmentText.slice(0, 3000)}` : ''}

STRICT EXTRACTION RULES:
1. Understand email sections like COMMON TASKS – GAPANCHOR (assign to "Common / GapAnchor"), INDIVIDUAL RESPONSIBILITIES – <NAME> (assign to <NAME>), Previous Day Status, Completed Tasks, Pending Tasks, Next-Day Allocations, Carry Forward items.
2. Deduplicate repeated "(previous carry-forward)" variants of the same task within the same email so each distinct task appears once per email. Strip "[COMPLETED]" or "(previous carry-forward)" from the clean "title" field.
3. NEVER invent tasks, employees, statuses, or deadlines not supported by the email text.
4. If an email is marketing, newsletter, billing receipt, or calendar boilerplate with NO team tasks, set "isOperationalTaskEmail": false and "tasks": [].
5. For expectedDeadlineIso, output YYYY-MM-DDTHH:mm:ssZ ONLY if an explicit deadline/due date appears in the email; otherwise null.
6. Status must be strictly one of: PENDING, IN_PROGRESS, COMPLETED, CANCELLED, DEFERRED, UNKNOWN.

Return valid JSON only:
{
  "isOperationalTaskEmail": boolean,
  "parseSummary": "1-2 sentence accurate summary",
  "tasks": [
    {
      "title": "concise specific task title",
      "description": "task details from the email",
      "category": "PROD_SUPPORT | OPERATIONS | DEVELOPMENT | ADMIN | FOLLOW_UP",
      "assignedToName": "employee name or Unassigned",
      "assignedToEmail": "email or null",
      "reportedStatus": "PENDING | IN_PROGRESS | COMPLETED | CANCELLED | DEFERRED | UNKNOWN",
      "expectedDeadlineIso": "ISO string or null",
      "evidenceSnippet": "short verbatim quote from the email",
      "confidence": 0.9
    }
  ]
}`;

  const parsed = await callGeminiJson(prompt, 4600);
  if (parsed && typeof parsed.isOperationalTaskEmail === 'boolean') {
    const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    return {
      isOperationalTaskEmail: parsed.isOperationalTaskEmail && rawTasks.length > 0,
      parseSummary: String(parsed.parseSummary || `Processed "${email.subject}".`).slice(0, 500),
      tasks: rawTasks
        .filter((t: any) => t && String(t.title || '').trim().length >= 3)
        .slice(0, 40)
        .map((t: any) => {
          const assigneeRaw = String(t.assignedToName || '').trim() || email.senderName || 'Unassigned';
          const matchedEmp = employees.find(
            (e) =>
              (t.assignedToEmail && e.email.toLowerCase() === String(t.assignedToEmail).toLowerCase()) ||
              e.name.toLowerCase() === assigneeRaw.toLowerCase(),
          );
          let deadlineIso: string | null = null;
          if (t.expectedDeadlineIso) {
            const d = new Date(String(t.expectedDeadlineIso));
            if (!Number.isNaN(d.getTime())) deadlineIso = d.toISOString();
          }
          return {
            title: String(t.title).trim().slice(0, 180),
            description: String(t.description || t.title).trim().slice(0, 1000),
            category: normalizeCategory(String(t.category || 'PROD_SUPPORT')),
            assignedToName: matchedEmp?.name || assigneeRaw.slice(0, 100),
            assignedToEmail:
              matchedEmp?.email || (t.assignedToEmail ? String(t.assignedToEmail).toLowerCase() : null),
            reportedStatus: normalizeStatus(String(t.reportedStatus || 'UNKNOWN')),
            expectedDeadlineIso: deadlineIso,
            evidenceSnippet: String(t.evidenceSnippet || email.subject).slice(0, 400),
            confidence: Number.isFinite(Number(t.confidence)) ? Number(t.confidence) : 0.8,
          };
        }),
    };
  }

  return deterministicParseEmail(email, employees);
}

async function verifySemanticMatchWithAI(
  existingTitle: string,
  candidateTitle: string,
  assigneeA: string,
  assigneeB: string,
): Promise<boolean> {
  const res = await callGeminiJson(
    `Decide carefully whether these two operational CRM email tasks represent the EXACT same task across days (conservative rule: do not merge merely similar topics).\nTask A (${assigneeA}): "${existingTitle}"\nTask B (${assigneeB}): "${candidateTitle}"\nReturn JSON: {"sameTask": boolean, "reason": "short"}`,
    250,
  );
  return Boolean(res?.sameTask);
}

async function findMatchingTask(params: {
  title: string;
  normalizedKey: string;
  assignedToName: string;
  sensitivity: MatchingSensitivity;
  candidates: Array<{
    id: string;
    title: string;
    normalizedKey: string;
    assignedToName: string;
    currentStatus: string;
  }>;
}): Promise<{ id: string } | null> {
  const { title, normalizedKey, assignedToName, sensitivity, candidates } = params;
  const exactNorm = candidates.find(
    (c) =>
      c.normalizedKey === normalizedKey &&
      (c.assignedToName.toLowerCase() === assignedToName.toLowerCase() ||
        c.assignedToName === 'Unassigned' ||
        assignedToName === 'Unassigned'),
  );
  if (exactNorm) return { id: exactNorm.id };

  const minDirect = sensitivity === 'STRICT' ? 0.8 : sensitivity === 'RELAXED' ? 0.48 : 0.62;
  const minAiCheck = sensitivity === 'STRICT' ? 0.65 : sensitivity === 'RELAXED' ? 0.35 : 0.45;

  let best: { id: string; title: string; assignedToName: string; score: number } | null = null;
  for (const c of candidates) {
    const score = tokenJaccardSimilarity(normalizedKey, c.normalizedKey);
    const sameOwner =
      c.assignedToName.toLowerCase() === assignedToName.toLowerCase() ||
      c.assignedToName === 'Unassigned' ||
      assignedToName === 'Unassigned';
    const adjusted = sameOwner ? score : score * 0.72;
    if (!best || adjusted > best.score) {
      best = { id: c.id, title: c.title, assignedToName: c.assignedToName, score: adjusted };
    }
  }

  if (!best) return null;
  if (best.score >= minDirect) return { id: best.id };
  if (best.score >= minAiCheck) {
    const confirmed = await verifySemanticMatchWithAI(
      best.title,
      title,
      best.assignedToName,
      assignedToName,
    );
    if (confirmed) return { id: best.id };
  }
  return null;
}

export async function getOrCreateEmailAgentConfig() {
  const existing = await prisma.emailAgentConfig.findFirst({ orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  return prisma.emailAgentConfig.create({
    data: {
      accountEmail: 'contact@gapanchor.com',
      selectedFoldersJson: '[]',
      includeSentItems: true,
      scanIntervalMinutes: 15,
      matchingSensitivity: 'BALANCED',
      missingReportThreshold: 2,
      stagnantThresholdDays: 3,
      overdueDefaultDays: 2,
      expectedReportFrequency: 'DAILY_WEEKDAYS',
      draftTone: 'PROFESSIONAL',
      autoDraftOverdue: false,
    },
  });
}

async function nextTaskCode(offset: number): Promise<string> {
  const count = await prisma.extractedTask.count();
  return `ET-${String(count + 1 + offset).padStart(4, '0')}`;
}

/**
 * Re-evaluates Disappeared, Overdue, and Stagnant flags across all active extracted tasks
 * based strictly on processed emails, real deadlines, and admin-configured thresholds.
 */
export async function reconcileHistoricalTaskFlags(config: {
  missingReportThreshold: number;
  stagnantThresholdDays: number;
  overdueDefaultDays: number;
  expectedReportFrequency: string;
}) {
  const now = new Date();
  const activeTasks = await prisma.extractedTask.findMany({
    where: {
      currentStatus: { notIn: ['COMPLETED', 'CANCELLED', 'DEFERRED'] },
    },
  });

  // Only non-sent, successfully processed operational emails count as reporting check-ins
  const processedReports = await prisma.processedEmail.findMany({
    where: {
      parseStatus: 'PROCESSED',
      isSentItem: false,
      extractedTaskCount: { gt: 0 },
    },
    select: { id: true, receivedAt: true, subject: true },
    orderBy: { receivedAt: 'asc' },
  });

  let disappearedDetected = 0;
  let overdueDetected = 0;
  let stagnantDetected = 0;

  for (const t of activeTasks) {
    const lastReportMs = new Date(t.lastReportedDate).getTime();

    // Count distinct calendar days of subsequent operational reports arriving >14h after task's last report
    const subsequentDayKeys = new Set<string>();
    for (const r of processedReports) {
      const rMs = new Date(r.receivedAt).getTime();
      if (rMs > lastReportMs + 14 * 3600 * 1000) {
        subsequentDayKeys.add(new Date(r.receivedAt).toISOString().slice(0, 10));
      }
    }

    const missingCount = subsequentDayKeys.size;
    // Never mark disappeared if reporting schedule is unknown and missingCount == 0
    const shouldMarkDisappeared =
      config.expectedReportFrequency !== 'UNKNOWN' &&
      missingCount >= Math.max(1, config.missingReportThreshold);

    const hasExplicitDeadline = Boolean(t.expectedDeadline);
    const deadlinePassed = hasExplicitDeadline && now.getTime() > new Date(t.expectedDeadline!).getTime();
    const ageDays = (now.getTime() - new Date(t.allocationDate).getTime()) / (1000 * 60 * 60 * 24);
    const agingExceeded =
      !hasExplicitDeadline &&
      config.overdueDefaultDays > 0 &&
      ageDays > config.overdueDefaultDays &&
      t.carryForwardCount >= 1;

    const shouldMarkOverdue = deadlinePassed || agingExceeded;
    const shouldMarkStagnant =
      t.consecutiveSameStatusCount >= Math.max(2, config.stagnantThresholdDays) &&
      !shouldMarkDisappeared;

    const nextStatus = shouldMarkDisappeared
      ? 'DISAPPEARED'
      : t.currentStatus === 'DISAPPEARED'
        ? t.previousStatus || 'PENDING'
        : t.currentStatus;

    const dirty =
      t.missingReportsCount !== missingCount ||
      t.isDisappeared !== shouldMarkDisappeared ||
      t.isOverdue !== shouldMarkOverdue ||
      t.isStagnant !== shouldMarkStagnant ||
      t.currentStatus !== nextStatus;

    if (!dirty) continue;

    const newlyDisappeared = !t.isDisappeared && shouldMarkDisappeared;
    const newlyOverdue = !t.isOverdue && shouldMarkOverdue;
    const newlyStagnant = !t.isStagnant && shouldMarkStagnant;

    await prisma.extractedTask.update({
      where: { id: t.id },
      data: {
        missingReportsCount: missingCount,
        isDisappeared: shouldMarkDisappeared,
        isOverdue: shouldMarkOverdue,
        isStagnant: shouldMarkStagnant,
        previousStatus: newlyDisappeared ? t.currentStatus : t.previousStatus,
        currentStatus: nextStatus,
      },
    });

    if (newlyDisappeared) {
      disappearedDetected++;
      await prisma.taskStatusHistory.create({
        data: {
          extractedTaskId: t.id,
          changeType: 'DISAPPEARED',
          reportedStatus: 'DISAPPEARED',
          previousStatus: t.currentStatus,
          reportDate: now,
          note: `Absent from ${missingCount} subsequent report day(s) without completion or cancellation.`,
        },
      });
      await prisma.emailAgentActivity.create({
        data: {
          eventType: 'DISAPPEARED_DETECTED',
          actorName: 'Email Intelligence Engine',
          summary: `Disappeared task flagged: "${t.title}" (${t.assignedToName}) — missing from ${missingCount} report(s).`,
          extractedTaskId: t.id,
        },
      });
    }

    if (newlyOverdue) {
      overdueDetected++;
      await prisma.taskStatusHistory.create({
        data: {
          extractedTaskId: t.id,
          changeType: 'OVERDUE_FLAGGED',
          reportedStatus: nextStatus,
          previousStatus: t.currentStatus,
          reportDate: now,
          note: deadlinePassed
            ? `Exceeded expected completion deadline (${new Date(t.expectedDeadline!).toLocaleDateString('en-IN')}).`
            : `Pending ${Math.floor(ageDays)} days across carry-forward reports.`,
        },
      });
      await prisma.emailAgentActivity.create({
        data: {
          eventType: 'OVERDUE_DETECTED',
          actorName: 'Email Intelligence Engine',
          summary: `Overdue task flagged: "${t.title}" (${t.assignedToName}).`,
          extractedTaskId: t.id,
        },
      });
    }

    if (newlyStagnant) {
      stagnantDetected++;
      await prisma.taskStatusHistory.create({
        data: {
          extractedTaskId: t.id,
          changeType: 'STAGNANT_FLAGGED',
          reportedStatus: nextStatus,
          previousStatus: t.currentStatus,
          reportDate: now,
          note: `Reported ${t.consecutiveSameStatusCount} consecutive times without status progression.`,
        },
      });
      await prisma.emailAgentActivity.create({
        data: {
          eventType: 'STAGNANT_DETECTED',
          actorName: 'Email Intelligence Engine',
          summary: `Stagnant task flagged: "${t.title}" (${t.consecutiveSameStatusCount} identical status reports).`,
          extractedTaskId: t.id,
        },
      });
    }
  }

  return { disappearedDetected, overdueDetected, stagnantDetected };
}

export async function runEmailIntelligenceScan(params: {
  trigger: 'MANUAL' | 'CRON';
  triggeredBy?: string;
}): Promise<EmailAgentScanResult> {
  const startedMs = Date.now();
  const config = await getOrCreateEmailAgentConfig();

  let selectedFolders: SelectedOutlookFolder[] = [];
  try {
    selectedFolders = JSON.parse(config.selectedFoldersJson || '[]');
  } catch {}

  const syncRun = await prisma.emailSyncHistory.create({
    data: {
      trigger: params.trigger,
      triggeredBy: params.triggeredBy || 'System',
      status: 'RUNNING',
      foldersScannedJson: JSON.stringify(selectedFolders),
    },
  });

  if (selectedFolders.length === 0) {
    const msg =
      'No Outlook folders selected yet. Open Configuration and choose specific folders (e.g. PROD Support Tasks) before scanning.';
    await prisma.emailSyncHistory.update({
      where: { id: syncRun.id },
      data: {
        status: 'PARTIAL',
        errorMessage: msg,
        durationMs: Date.now() - startedMs,
        completedAt: new Date(),
      },
    });
    return {
      success: false,
      syncRunId: syncRun.id,
      trigger: params.trigger,
      foldersScanned: [],
      emailsFetched: 0,
      emailsProcessed: 0,
      emailsSkipped: 0,
      tasksCreated: 0,
      tasksUpdated: 0,
      tasksCompleted: 0,
      disappearedDetected: 0,
      overdueDetected: 0,
      stagnantDetected: 0,
      durationMs: Date.now() - startedMs,
      error: msg,
    };
  }

  try {
    const auth = await resolveEmailAgentGraphAuth();
    if (!auth) {
      throw new Error(
        'Microsoft 365 Outlook integration is not connected. Re-authorize Outlook in Configuration.',
      );
    }

    // Look back 48h before lastCursorIso (or 60 days on initial scan) for safety against timezone/late emails;
    // dedupe guarantees zero duplicate processing.
    const sinceDate = config.lastCursorIso
      ? new Date(new Date(config.lastCursorIso).getTime() - 48 * 3600 * 1000)
      : new Date(Date.now() - 60 * 24 * 3600 * 1000);
    const sinceIso = sinceDate.toISOString();

    const foldersToScan: Array<{ id: string; displayName: string; isSentItem: boolean }> =
      selectedFolders.map((f) => ({
        id: f.id,
        displayName: f.path || f.displayName,
        isSentItem: false,
      }));

    if (config.includeSentItems) {
      foldersToScan.push({
        id: 'sentitems',
        displayName: 'Sent Items',
        isSentItem: true,
      });
    }

    const fetchedAll: FetchedGraphEmail[] = [];
    for (const folder of foldersToScan) {
      const msgs = await fetchFolderMessages({
        auth,
        folderId: folder.id,
        folderName: folder.displayName,
        isSentItem: folder.isSentItem,
        sinceIso,
        maxMessages: 40,
      });
      fetchedAll.push(...msgs);
    }

    // Sort chronologically ascending so multi-day allocations, updates & completions replay accurately
    fetchedAll.sort(
      (a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime(),
    );

    const uniqueIds = fetchedAll.map((m) => m.graphMessageId);
    const alreadyProcessed = uniqueIds.length
      ? await prisma.processedEmail.findMany({
          where: { graphMessageId: { in: uniqueIds } },
          select: { graphMessageId: true, parseStatus: true },
        })
      : [];
    const seenMap = new Map(alreadyProcessed.map((p) => [p.graphMessageId, p.parseStatus]));

    const crmUsers = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true },
    });

    const historicalTasks = await prisma.extractedTask.findMany({
      where: {
        OR: [
          { currentStatus: { notIn: ['CANCELLED'] } },
          { updatedAt: { gte: new Date(Date.now() - 21 * 24 * 3600 * 1000) } },
        ],
      },
      orderBy: { lastReportedDate: 'desc' },
      take: 300,
    });

    let emailsProcessed = 0;
    let emailsSkipped = 0;
    let tasksCreated = 0;
    let tasksUpdated = 0;
    let tasksCompleted = 0;
    let latestCursorMs = config.lastCursorIso ? new Date(config.lastCursorIso).getTime() : 0;

    // Pre-extract unparsed emails in parallel batches of 3, then replay chronologically
    const unparsedEmails = fetchedAll.filter((e) => {
      const prevStatus = seenMap.get(e.graphMessageId);
      return prevStatus !== 'PROCESSED' && prevStatus !== 'SKIPPED';
    });

    const extractionMap = new Map<string, EmailParseOutput>();
    for (let i = 0; i < unparsedEmails.length; i += 3) {
      const chunk = unparsedEmails.slice(i, i + 3);
      const results = await Promise.all(
        chunk.map((em) => extractTasksFromEmail(em, crmUsers)),
      );
      chunk.forEach((em, idx) => {
        extractionMap.set(em.graphMessageId, results[idx]);
      });
    }

    for (const email of fetchedAll) {
      const emailDate = new Date(email.receivedAt);
      if (emailDate.getTime() > latestCursorMs) latestCursorMs = emailDate.getTime();

      const prevStatus = seenMap.get(email.graphMessageId);
      if (prevStatus === 'PROCESSED' || prevStatus === 'SKIPPED') {
        emailsSkipped++;
        continue;
      }

      const extraction = extractionMap.get(email.graphMessageId) || (await extractTasksFromEmail(email, crmUsers));

      const savedEmail = await prisma.processedEmail.upsert({
        where: { graphMessageId: email.graphMessageId },
        create: {
          graphMessageId: email.graphMessageId,
          internetMessageId: email.internetMessageId,
          conversationId: email.conversationId,
          folderId: email.folderId,
          folderName: email.folderName,
          isSentItem: email.isSentItem,
          subject: email.subject,
          senderName: email.senderName,
          senderEmail: email.senderEmail,
          recipientsJson: JSON.stringify(email.recipients),
          receivedAt: emailDate,
          bodyText: email.bodyText,
          bodyPreview: email.bodyPreview,
          hasAttachments: email.hasAttachments,
          attachmentsJson: JSON.stringify(email.attachmentsSummary),
          parseStatus: extraction.isOperationalTaskEmail ? 'PROCESSED' : 'SKIPPED',
          parseSummary: extraction.parseSummary,
          extractedTaskCount: extraction.tasks.length,
          syncRunId: syncRun.id,
        },
        update: {
          parseStatus: extraction.isOperationalTaskEmail ? 'PROCESSED' : 'SKIPPED',
          parseSummary: extraction.parseSummary,
          extractedTaskCount: extraction.tasks.length,
          syncRunId: syncRun.id,
          processedAt: new Date(),
        },
      });

      if (!extraction.isOperationalTaskEmail) {
        emailsSkipped++;
        await prisma.emailAgentActivity.create({
          data: {
            eventType: 'EMAIL_SKIPPED',
            actorName: 'Email Intelligence Engine',
            summary: `Skipped email "${email.subject}" (${email.folderName}): ${extraction.parseSummary}`,
            processedEmailId: savedEmail.id,
          },
        });
        continue;
      }

      emailsProcessed++;
      await prisma.emailAgentActivity.create({
        data: {
          eventType: 'EMAIL_PROCESSED',
          actorName: 'Email Intelligence Engine',
          summary: `Processed "${email.subject}" (${email.folderName}) — ${extraction.tasks.length} task(s) extracted.`,
          processedEmailId: savedEmail.id,
        },
      });

      for (const candidate of extraction.tasks) {
        const normKey = normalizeTaskKey(candidate.title);
        const match = await findMatchingTask({
          title: candidate.title,
          normalizedKey: normKey,
          assignedToName: candidate.assignedToName,
          sensitivity: (config.matchingSensitivity as MatchingSensitivity) || 'BALANCED',
          candidates: historicalTasks,
        });

        const matchedUser = crmUsers.find(
          (u) =>
            (candidate.assignedToEmail &&
              u.email.toLowerCase() === candidate.assignedToEmail.toLowerCase()) ||
            u.name.toLowerCase() === candidate.assignedToName.toLowerCase(),
        );

        if (match) {
          const existing = historicalTasks.find((ht) => ht.id === match.id);
          if (!existing) continue;

          const isChronologicalNewer = emailDate.getTime() >= new Date(existing.lastReportedDate).getTime();
          const role =
            candidate.reportedStatus === 'COMPLETED'
              ? 'COMPLETION'
              : isChronologicalNewer
                ? 'CARRY_FORWARD'
                : 'MENTION';

          await prisma.taskEmailReference.upsert({
            where: {
              extractedTaskId_processedEmailId_relationRole: {
                extractedTaskId: existing.id,
                processedEmailId: savedEmail.id,
                relationRole: role,
              },
            },
            create: {
              extractedTaskId: existing.id,
              processedEmailId: savedEmail.id,
              relationRole: role,
              excerpt: candidate.evidenceSnippet,
              reportedAt: emailDate,
            },
            update: {
              excerpt: candidate.evidenceSnippet,
            },
          });

          if (!isChronologicalNewer) continue;

          const prevDay = new Date(existing.lastReportedDate).toISOString().slice(0, 10);
          const currDay = emailDate.toISOString().slice(0, 10);
          const isNewDay = currDay !== prevDay;

          const wasDisappeared = existing.isDisappeared || existing.currentStatus === 'DISAPPEARED';
          const becameCompleted =
            candidate.reportedStatus === 'COMPLETED' && existing.currentStatus !== 'COMPLETED';
          const carriedForward =
            isNewDay &&
            (candidate.reportedStatus === 'PENDING' || candidate.reportedStatus === 'IN_PROGRESS') &&
            (existing.currentStatus === 'PENDING' ||
              existing.currentStatus === 'IN_PROGRESS' ||
              wasDisappeared);

          const sameOpenStatus =
            isNewDay &&
            candidate.reportedStatus === existing.currentStatus &&
            (candidate.reportedStatus === 'PENDING' || candidate.reportedStatus === 'IN_PROGRESS');

          const newConsecutiveSame = sameOpenStatus
            ? existing.consecutiveSameStatusCount + 1
            : candidate.reportedStatus === existing.currentStatus
              ? existing.consecutiveSameStatusCount
              : 1;

          const nextDeadline = candidate.expectedDeadlineIso
            ? new Date(candidate.expectedDeadlineIso)
            : existing.expectedDeadline;

          const updated = await prisma.extractedTask.update({
            where: { id: existing.id },
            data: {
              lastReportedDate: emailDate,
              lastReportEmailId: savedEmail.id,
              previousStatus: existing.currentStatus,
              currentStatus: candidate.reportedStatus,
              assignedToUserId: existing.assignedToUserId || matchedUser?.id || null,
              assignedToEmail: existing.assignedToEmail || candidate.assignedToEmail || matchedUser?.email || null,
              expectedDeadline: nextDeadline,
              carryForwardCount: carriedForward
                ? existing.carryForwardCount + 1
                : existing.carryForwardCount,
              consecutiveSameStatusCount: newConsecutiveSame,
              missingReportsCount: 0,
              isDisappeared: false,
              isOverdue: candidate.reportedStatus === 'COMPLETED' ? false : existing.isOverdue,
              isStagnant: candidate.reportedStatus === 'COMPLETED' ? false : existing.isStagnant,
              completionEmailId: becameCompleted ? savedEmail.id : existing.completionEmailId,
              completionEvidence: becameCompleted
                ? candidate.evidenceSnippet
                : existing.completionEvidence,
              completedAt: becameCompleted ? emailDate : existing.completedAt,
            },
          });

          const idx = historicalTasks.findIndex((h) => h.id === updated.id);
          if (idx >= 0) historicalTasks[idx] = updated;

          const changeType = becameCompleted
            ? 'COMPLETED'
            : wasDisappeared
              ? 'REAPPEARED'
              : carriedForward
                ? 'CARRIED_FORWARD'
                : candidate.reportedStatus === 'IN_PROGRESS'
                  ? 'PROGRESSED'
                  : 'STATUS_UPDATED';

          await prisma.taskStatusHistory.create({
            data: {
              extractedTaskId: updated.id,
              changeType,
              reportedStatus: candidate.reportedStatus,
              previousStatus: existing.currentStatus,
              reportDate: emailDate,
              sourceEmailId: savedEmail.id,
              evidenceSnippet: candidate.evidenceSnippet,
              note: becameCompleted
                ? `Completed as reported in "${email.subject}".`
                : wasDisappeared
                  ? `Task reappeared in "${email.subject}" after previous absence.`
                  : `Status updated via "${email.subject}".`,
            },
          });

          if (becameCompleted) {
            tasksCompleted++;
            await prisma.emailAgentActivity.create({
              data: {
                eventType: 'TASK_COMPLETED',
                actorName: 'Email Intelligence Engine',
                summary: `Task completed: "${updated.title}" (${updated.assignedToName}) via "${email.subject}".`,
                extractedTaskId: updated.id,
                processedEmailId: savedEmail.id,
              },
            });
          } else {
            tasksUpdated++;
            await prisma.emailAgentActivity.create({
              data: {
                eventType: 'TASK_UPDATED',
                actorName: 'Email Intelligence Engine',
                summary: `Updated "${updated.title}" -> ${updated.currentStatus} (${updated.assignedToName}).`,
                extractedTaskId: updated.id,
                processedEmailId: savedEmail.id,
              },
            });
          }
        } else {
          const code = await nextTaskCode(tasksCreated);
          const created = await prisma.extractedTask.create({
            data: {
              taskCode: code,
              title: candidate.title,
              normalizedKey: normKey || candidate.title.toLowerCase().slice(0, 120),
              description: candidate.description,
              category: candidate.category,
              assignedToUserId: matchedUser?.id || null,
              assignedToName: candidate.assignedToName,
              assignedToEmail: candidate.assignedToEmail || matchedUser?.email || null,
              allocationDate: emailDate,
              expectedDeadline: candidate.expectedDeadlineIso
                ? new Date(candidate.expectedDeadlineIso)
                : null,
              lastReportedDate: emailDate,
              lastReportEmailId: savedEmail.id,
              currentStatus: candidate.reportedStatus,
              sourceEmailId: savedEmail.id,
              completionEmailId: candidate.reportedStatus === 'COMPLETED' ? savedEmail.id : null,
              completionEvidence:
                candidate.reportedStatus === 'COMPLETED' ? candidate.evidenceSnippet : null,
              completedAt: candidate.reportedStatus === 'COMPLETED' ? emailDate : null,
              aiConfidence: candidate.confidence,
            },
          });

          historicalTasks.unshift(created);
          tasksCreated++;

          await prisma.taskEmailReference.create({
            data: {
              extractedTaskId: created.id,
              processedEmailId: savedEmail.id,
              relationRole: candidate.reportedStatus === 'COMPLETED' ? 'COMPLETION' : 'ALLOCATION',
              excerpt: candidate.evidenceSnippet,
              reportedAt: emailDate,
            },
          });

          await prisma.taskStatusHistory.create({
            data: {
              extractedTaskId: created.id,
              changeType: created.currentStatus === 'COMPLETED' ? 'COMPLETED' : 'ALLOCATED',
              reportedStatus: created.currentStatus,
              previousStatus: null,
              reportDate: emailDate,
              sourceEmailId: savedEmail.id,
              evidenceSnippet: candidate.evidenceSnippet,
              note: `Extracted from "${email.subject}" (${email.folderName}).`,
            },
          });

          await prisma.emailAgentActivity.create({
            data: {
              eventType: 'TASK_CREATED',
              actorName: 'Email Intelligence Engine',
              summary: `New task tracked (${created.taskCode}): "${created.title}" -> ${created.assignedToName}.`,
              extractedTaskId: created.id,
              processedEmailId: savedEmail.id,
            },
          });
        }
      }
    }

    const reconciled = await reconcileHistoricalTaskFlags({
      missingReportThreshold: config.missingReportThreshold,
      stagnantThresholdDays: config.stagnantThresholdDays,
      overdueDefaultDays: config.overdueDefaultDays,
      expectedReportFrequency: config.expectedReportFrequency,
    });

    const durationMs = Date.now() - startedMs;
    await prisma.emailAgentConfig.update({
      where: { id: config.id },
      data: {
        accountEmail: auth.accountEmail,
        lastSyncedAt: new Date(),
        lastSyncStatus: 'OK',
        lastSyncError: null,
        lastCursorIso: latestCursorMs ? new Date(latestCursorMs).toISOString() : config.lastCursorIso,
      },
    });

    await prisma.emailSyncHistory.update({
      where: { id: syncRun.id },
      data: {
        status: 'COMPLETED',
        foldersScannedJson: JSON.stringify(foldersToScan),
        emailsFetched: fetchedAll.length,
        emailsProcessed,
        emailsSkipped,
        tasksCreated,
        tasksUpdated,
        tasksCompleted,
        disappearedDetected: reconciled.disappearedDetected,
        overdueDetected: reconciled.overdueDetected,
        stagnantDetected: reconciled.stagnantDetected,
        durationMs,
        completedAt: new Date(),
      },
    });

    await prisma.emailAgentActivity.create({
      data: {
        eventType: 'EMAIL_SCANNED',
        actorName: params.triggeredBy || 'System',
        summary: `Scan finished (${params.trigger}): ${fetchedAll.length} fetched, ${emailsProcessed} processed, ${emailsSkipped} skipped, ${tasksCreated} new, ${tasksUpdated} updated, ${tasksCompleted} completed.`,
      },
    });

    return {
      success: true,
      syncRunId: syncRun.id,
      trigger: params.trigger,
      foldersScanned: foldersToScan,
      emailsFetched: fetchedAll.length,
      emailsProcessed,
      emailsSkipped,
      tasksCreated,
      tasksUpdated,
      tasksCompleted,
      disappearedDetected: reconciled.disappearedDetected,
      overdueDetected: reconciled.overdueDetected,
      stagnantDetected: reconciled.stagnantDetected,
      durationMs,
    };
  } catch (err: any) {
    const errMsg = String(err?.message || 'Email intelligence scan failed');
    await prisma.emailAgentConfig.update({
      where: { id: config.id },
      data: {
        lastSyncStatus: 'ERROR',
        lastSyncError: errMsg,
      },
    });
    await prisma.emailSyncHistory.update({
      where: { id: syncRun.id },
      data: {
        status: 'FAILED',
        errorMessage: errMsg,
        durationMs: Date.now() - startedMs,
        completedAt: new Date(),
      },
    });
    return {
      success: false,
      syncRunId: syncRun.id,
      trigger: params.trigger,
      foldersScanned: [],
      emailsFetched: 0,
      emailsProcessed: 0,
      emailsSkipped: 0,
      tasksCreated: 0,
      tasksUpdated: 0,
      tasksCompleted: 0,
      disappearedDetected: 0,
      overdueDetected: 0,
      stagnantDetected: 0,
      durationMs: Date.now() - startedMs,
      error: errMsg,
    };
  }
}
