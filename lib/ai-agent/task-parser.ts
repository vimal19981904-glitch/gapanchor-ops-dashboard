import type { SessionUser } from '@/lib/auth/types';
import type { ProposedTaskDraft } from './types';

export interface EmployeeOwnerOption {
  id: string;
  name: string;
  email: string;
  role: string;
  assignedCourse?: string | null;
}

interface LeadCandidate {
  id?: string;
  participantName?: string;
  phone?: string;
  topic?: string;
}

/**
 * Returns true ONLY when the user explicitly asks to create, assign, schedule, or remind someone of a task.
 * Read-only listing queries ("List overdue tasks", "What tasks need review") return false.
 */
export function isTaskCreationIntent(message: string): boolean {
  const clean = (message || '').trim();
  if (!clean) return false;
  if (/^(?:list|show|summarize|check|what|which|how\s+many|get)\b/i.test(clean)) {
    return false;
  }
  return (
    /\b(?:create|add|make|new|assign|schedule|set|log)\b.{0,45}\b(?:task|todo|to-do|follow[\s-]?up|reminder|action\s*item)\b/i.test(
      clean,
    ) ||
    /\b(?:assign|delegate)\s+(?:it|this|to)?\s*(?:to\s+)?(?:employee\s*[abc]|master\s*admin)/i.test(
      clean,
    ) ||
    /\bremind\s+(?:me|myself|employee\s*[abc]|master\s*admin|[a-z]+)\s+to\b/i.test(clean) ||
    /\b(?:send|trigger|dispatch|email|follow\s*up)\b.{0,50}\b(?:payment|email|whatsapp|quote|invoice|demo|lead|wms|blueyonder|o9|manhattan)\b/i.test(
      clean,
    )
  );
}

/**
 * Resolves spoken/typed assignee references ("Employee A", "Emp B", "Manhattan", "myself")
 * against the live active User table list.
 */
export function resolveEmployeeAssignee(
  text: string,
  employees: EmployeeOwnerOption[],
  fallbackUser: SessionUser,
): { assignedToId: string | null; assignedToName: string | null } {
  const lower = (text || '').toLowerCase();

  if (/\b(?:to\s+me|for\s+me|myself|own\s+task|assign\s+to\s+self)\b/i.test(lower)) {
    const selfMatch = employees.find(
      (e) => e.id === fallbackUser.id || e.email.toLowerCase() === (fallbackUser.email || '').toLowerCase(),
    );
    return {
      assignedToId: selfMatch?.id || fallbackUser.id || null,
      assignedToName: selfMatch?.name || fallbackUser.name || null,
    };
  }

  // Exact letter/number aliases for the 3 employee desks
  const letterAliases: Array<{ pattern: RegExp; matchName: string }> = [
    { pattern: /\b(?:employee|emp)[\s-]*a\b|\bemployee\s*1\b/i, matchName: 'employee a' },
    { pattern: /\b(?:employee|emp)[\s-]*b\b|\bemployee\s*2\b/i, matchName: 'employee b' },
    { pattern: /\b(?:employee|emp)[\s-]*c\b|\bemployee\s*3\b/i, matchName: 'employee c' },
    { pattern: /\b(?:master\s*)?admin\b|\barul\b/i, matchName: 'master admin' },
  ];

  for (const alias of letterAliases) {
    if (alias.pattern.test(lower)) {
      const found = employees.find((e) => e.name.toLowerCase().includes(alias.matchName));
      if (found) {
        return { assignedToId: found.id, assignedToName: found.name };
      }
    }
  }

  // Direct name, email prefix, or assignedCourse match
  for (const emp of employees) {
    const nameLower = emp.name.toLowerCase();
    const emailLocal = emp.email.split('@')[0].toLowerCase();
    if (lower.includes(nameLower) || lower.includes(emailLocal)) {
      return { assignedToId: emp.id, assignedToName: emp.name };
    }
  }

  for (const emp of employees) {
    const course = (emp.assignedCourse || '').toLowerCase();
    if (course && course !== 'all platforms') {
      const tokens = course.split(/[\s,&/]+/).filter((t) => t.length >= 3);
      if (tokens.some((tok) => lower.includes(tok))) {
        return { assignedToId: emp.id, assignedToName: emp.name };
      }
    }
  }

  const defaultOwner =
    employees.find(
      (e) => e.id === fallbackUser.id || e.email.toLowerCase() === (fallbackUser.email || '').toLowerCase(),
    ) || employees[0];

  return {
    assignedToId: defaultOwner?.id || fallbackUser.id || null,
    assignedToName: defaultOwner?.name || fallbackUser.name || null,
  };
}

/**
 * Extracts priority from natural language.
 */
export function extractPriority(text: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' {
  const lower = (text || '').toLowerCase();
  if (/\b(?:urgent|asap|immediately|critical|right\s+now|emergency)\b/i.test(lower)) {
    return 'URGENT';
  }
  if (/\b(?:high(?:\s*-?\s*priority)?|important|p1|top\s+priority)\b/i.test(lower)) {
    return 'HIGH';
  }
  if (/\b(?:low(?:\s*-?\s*priority)?|whenever|p3|minor)\b/i.test(lower)) {
    return 'LOW';
  }
  return 'MEDIUM';
}

/**
 * Parses natural-language relative date/time (IST +05:30 anchor) into an ISO string.
 */
export function parseDueDateTime(text: string): string | null {
  const lower = (text || '').toLowerCase();
  const hasAnyDateCue =
    /\b(?:today|tonight|tomorrow|day\s+after\s+tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|by\s+\d|at\s+\d|in\s+\d+\s+(?:hour|hr|day|minute|min))\b/i.test(
      lower,
    );
  if (!hasAnyDateCue) return null;

  // Compute current time shifted into IST (+05:30)
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowUtc = Date.now();
  const istNow = new Date(nowUtc + IST_OFFSET_MS);

  const relHours = lower.match(/\bin\s+(\d+)\s+(?:hour|hours|hr|hrs)\b/i);
  if (relHours) {
    return new Date(nowUtc + Number(relHours[1]) * 3600_000).toISOString();
  }

  const relMins = lower.match(/\bin\s+(\d+)\s+(?:minute|minutes|min|mins)\b/i);
  if (relMins) {
    return new Date(nowUtc + Number(relMins[1]) * 60_000).toISOString();
  }

  let dayOffset = 0;
  if (/\bday\s+after\s+tomorrow\b/i.test(lower)) {
    dayOffset = 2;
  } else if (/\btomorrow\b/i.test(lower)) {
    dayOffset = 1;
  } else {
    const relDays = lower.match(/\bin\s+(\d+)\s+days?\b/i);
    if (relDays) {
      dayOffset = Number(relDays[1]);
    } else {
      const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      for (let idx = 0; idx < weekdays.length; idx++) {
        if (new RegExp(`\\b${weekdays[idx]}\\b`, 'i').test(lower)) {
          const currentDow = istNow.getUTCDay();
          dayOffset = (idx - currentDow + 7) % 7;
          if (dayOffset === 0) dayOffset = 7;
          break;
        }
      }
    }
  }

  // Extract explicit clock time (e.g. "5 pm", "5:30 pm", "17:00", "10:15am")
  let hour = dayOffset === 0 ? 18 : 11;
  let minute = 0;

  const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (timeMatch) {
    let h = Number(timeMatch[1]);
    const m = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const mer = timeMatch[3].replace(/\./g, '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    hour = Math.min(23, Math.max(0, h));
    minute = Math.min(59, Math.max(0, m));
  } else {
    const h24Match = lower.match(/\b(?:at|by)\s+(\d{1,2}):(\d{2})\b/i);
    if (h24Match) {
      hour = Math.min(23, Math.max(0, Number(h24Match[1])));
      minute = Math.min(59, Math.max(0, Number(h24Match[2])));
    } else if (/\bmorning\b/i.test(lower)) {
      hour = 10;
    } else if (/\bafternoon\b/i.test(lower)) {
      hour = 15;
    } else if (/\bevening\b|\btonight\b/i.test(lower)) {
      hour = 18;
    }
  }

  const targetIst = new Date(
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate() + dayOffset,
      hour,
      minute,
      0,
    ),
  );
  return new Date(targetIst.getTime() - IST_OFFSET_MS).toISOString();
}

function cleanTaskTitle(prompt: string, assigneeName: string | null): string {
  let t = (prompt || '').trim();

  // Strip leading command phrasing up to "to " or ":" if present
  const toClause = t.match(
    /^(?:please\s+)?(?:create|add|make|new|assign|schedule|set|log|remind)\b[^:]{0,60}?\b(?:to|about|for)\s+(.+)$/i,
  );
  if (toClause && toClause[1] && toClause[1].trim().length >= 5) {
    // Only strip up to second "to " if first match was "for Employee A to ..."
    const nestedTo = toClause[1].match(/^(?:employee\s*[abc]|master\s*admin|[a-z]+\s*[abc]?)\s+to\s+(.+)$/i);
    t = nestedTo ? nestedTo[1].trim() : toClause[1].trim();
  }

  // Remove assignee / priority / trailing time boilerplate
  if (assigneeName) {
    const escaped = assigneeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\b(?:assigned?\\s+to|for|to)\\s+${escaped}\\b`, 'gi'), '');
  }
  t = t
    .replace(/\b(?:employee|emp)[\s-]*[abc]\b/gi, '')
    .replace(/\b(?:high|low|medium|urgent)[\s-]*priority\b/gi, '')
    .replace(
      /\b(?:by|before|at|on)?\s*(?:today|tonight|tomorrow|day\s+after\s+tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:at|by)?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?\b/gi,
      '',
    )
    .replace(/\b(?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s:,-]+|[\s:,-]+$/g, '')
    .trim();

  if (t.length < 4) {
    return prompt.trim().slice(0, 90);
  }
  return t.charAt(0).toUpperCase() + t.slice(1, 110);
}

/**
 * Extracts a structured Task Draft from a voice/text command using live CRM owners & leads.
 */
export function extractTaskDraftFromPrompt(
  userMessage: string,
  employees: EmployeeOwnerOption[],
  leads: LeadCandidate[],
  fallbackUser: SessionUser,
): ProposedTaskDraft {
  const { assignedToId, assignedToName } = resolveEmployeeAssignee(
    userMessage,
    employees,
    fallbackUser,
  );
  const priority = extractPriority(userMessage);
  const dueAt = parseDueDateTime(userMessage);
  const title = cleanTaskTitle(userMessage, assignedToName);

  // Match any mentioned CRM lead for automatic phone & enquiry link
  const lower = userMessage.toLowerCase();
  const matchedLead = leads.find((l) => {
    const name = (l.participantName || '').trim().toLowerCase();
    if (!name || name === 'unknown') return false;
    const firstWord = name.split(/\s+/)[0];
    return lower.includes(name) || (firstWord.length >= 4 && lower.includes(firstWord));
  });

  // Build short plan & checklist + tappable template options when relevant
  const isEmailOrPayment = /\b(?:payment|email|mail|invoice|quote|template|send)\b/i.test(lower);
  const planSteps = isEmailOrPayment
    ? [
        'Verify lead contact details & email address',
        'Confirm email / payment template selection',
        'Trigger Power Automate webhook on approval',
        'Log dispatch confirmation in task activity',
      ]
    : [
        'Review task requirements & owner assignment',
        'Contact lead / complete requested action',
        'Record outcome notes & close task',
      ];

  const checklist = planSteps.map((step, idx) => ({
    id: `ai-chk-${Date.now()}-${idx}`,
    text: step,
    done: false,
    order: idx,
  }));

  const options = isEmailOrPayment
    ? [
        { id: 'manhattan-active', label: 'Manhattan Active WMS' },
        { id: 'manhattan-proactive', label: 'Manhattan Proactive' },
        { id: 'blueyonder-wms', label: 'BlueYonder WMS' },
        { id: 'o9-solutions', label: 'o9 Solutions' },
      ]
    : undefined;

  let selectedOption: string | null = null;
  if (options) {
    if (lower.includes('proactive')) selectedOption = 'Manhattan Proactive';
    else if (lower.includes('blueyonder')) selectedOption = 'BlueYonder WMS';
    else if (lower.includes('o9')) selectedOption = 'o9 Solutions';
    else if (lower.includes('manhattan') || lower.includes('wms')) selectedOption = 'Manhattan Active WMS';
  }

  return {
    title,
    description: `Created by AI Agent from request: "${userMessage.trim()}"`,
    priority,
    dueAt,
    assignedToId,
    assignedToName,
    relatedPhone: matchedLead?.phone || null,
    relatedEnquiryId: matchedLead?.id || null,
    matchedLeadName: matchedLead?.participantName || null,
    planSteps,
    checklist,
    options,
    selectedOption,
  };
}
