export interface ActionItem {
  text: string;
  status: 'pending' | 'completed';
  priority?: 'High' | 'Medium' | 'Low';
}

/**
 * Parses action items from customerExperience markdown or nextAction fallback.
 * Strictly reads action item tables/lists (Section 9 Immediate Follow-up Actions,
 * Section 5 Next Actions, or tables with Action Item/Task + Status headers) so
 * qualification or pricing tables never leak in as false action items.
 */
export function extractActionItems(
  cxText: string | null | undefined,
  nextActionFallback?: string | null
): ActionItem[] {
  const items: ActionItem[] = [];
  const seen = new Set<string>();

  if (cxText) {
    const lines = cxText.split(/\r?\n/);
    let headerActionIdx = -1;
    let headerStatusIdx = -1;
    let inActionSection = false;
    let inActionTable = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        inActionTable = false;
        continue;
      }

      if (/^(?:9\.\s*)?Immediate\s+Follow[\s-]?up\s+Actions|^(?:5\.\s*)?Next\s+Actions|^Action\s+Items/i.test(line)) {
        inActionSection = true;
        inActionTable = false;
        continue;
      }
      if (inActionSection && /^(?:CRM\s+Lead\s+Status|Overall\s+Outcome|\d+\.\s+[A-Z])/i.test(line)) {
        inActionSection = false;
        inActionTable = false;
      }

      // Skip markdown separator rows like |---|---|---|
      if (/^\|?[\s\-:|]+\|?$/.test(line) && line.includes('-')) continue;

      const isTableRow = line.includes('\t') || line.includes('|');
      if (isTableRow) {
        const cells = line.includes('\t')
          ? line.split('\t').map((c) => c.trim())
          : line.split('|').map((c) => c.trim()).filter(Boolean);

        if (cells.length < 2) continue;

        // Header row detection — strictly requires Action Item / Task column
        if (cells.some((c) => /action\s*item|follow[\s-]?up\s*action|^task$/i.test(c))) {
          headerActionIdx = cells.findIndex((c) => /action\s*item|follow[\s-]?up\s*action|^task$/i.test(c));
          headerStatusIdx = cells.findIndex((c) => /^status$/i.test(c));
          inActionTable = true;
          continue;
        }

        // Only parse rows inside an Action Item table or Action Section
        if (!inActionTable && !inActionSection) continue;

        const statusCell = headerStatusIdx >= 0 && cells[headerStatusIdx] !== undefined
          ? cells[headerStatusIdx]
          : cells[cells.length - 1];

        const isDone = /^(?:done|completed|confirmed|sent|resolved)$/i.test(statusCell) || /\b(?:done|completed)\b/i.test(statusCell);
        const isPending = /^(?:pending|open|in\s*progress|to\s*do|todo)$/i.test(statusCell) || /\bpending\b/i.test(statusCell);

        let priority: 'High' | 'Medium' | 'Low' = 'Medium';
        if (cells.some((c) => /^high$/i.test(c))) priority = 'High';
        else if (cells.some((c) => /^low$/i.test(c))) priority = 'Low';

        if (isPending || isDone) {
          const idx = headerActionIdx >= 0 ? headerActionIdx : 1;
          let desc = cells[idx] || cells[1] || cells[0];
          desc = desc.replace(/^[\*\_\`\-\•\d\.\s]+/, '').replace(/[\*\_\`]+$/, '').trim();

          if (
            desc &&
            !/^(priority|status|action item|gapanchor|done|pending|responsibility)$/i.test(desc) &&
            !seen.has(desc.toLowerCase())
          ) {
            seen.add(desc.toLowerCase());
            items.push({
              text: desc,
              status: isDone ? 'completed' : 'pending',
              priority,
            });
          }
        }
        continue;
      }

      // Handle bullet list inside Immediate Follow-up Actions section if not formatted as a table
      if (inActionSection && /^[•\-\*]\s+/.test(line)) {
        const cleaned = line.replace(/^[•\-\*]\s+/, '').trim();
        const isDone = /\((?:done|completed)\)|\[x\]/i.test(cleaned);
        const desc = cleaned
          .replace(/\[[x\s]\]/gi, '')
          .replace(/\((?:done|completed|pending|open)\)/gi, '')
          .trim();
        if (desc.length > 4 && !seen.has(desc.toLowerCase())) {
          seen.add(desc.toLowerCase());
          items.push({
            text: desc,
            status: isDone ? 'completed' : 'pending',
            priority: 'High',
          });
        }
      }
    }
  }

  // Fallback: if no table/list parsed from CX, use nextAction from Teams Transcript analysis
  if (items.length === 0 && nextActionFallback && nextActionFallback.trim().length > 3) {
    items.push({
      text: nextActionFallback.trim(),
      status: 'pending',
      priority: 'High',
    });
  }

  return items;
}
