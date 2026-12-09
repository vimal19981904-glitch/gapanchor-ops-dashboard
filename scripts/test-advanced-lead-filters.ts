import assert from 'node:assert/strict';
import {
  DEFAULT_LEAD_FILTERS,
  LeadFiltersState,
  applyLeadFilters,
  buildPrismaWhereFromFilters,
} from '../lib/lead-filters';

const now = new Date();
const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

const mockLeads = [
  {
    id: 'l1',
    leadCode: 'GAMA-0001',
    participantName: 'Aarav Sharma',
    phone: '9876543210',
    email: 'aarav@example.com',
    contactStatus: 'Pending',
    leadQuality: 'High',
    assignedToId: 'emp-1',
    processedNotes: 'Asked about payment plan and weekend batch',
    messageTimestamp: now.toISOString(),
    callFollowUpDate: yesterday,
    callScore: 9,
    source: 'whatsapp',
    callTimeline: [
      {
        id: 'c1',
        callDate: yesterday,
        summary: 'Discussed course fee and payment schedule.',
        verbatimQuotes: 'Can I pay in two installments?',
        customerExperience:
          '9. Immediate Follow-up Actions\n| Action Item | Status |\n| Send payment link | Pending |\n| Share syllabus | Completed |',
      },
      {
        id: 'c2',
        callDate: now.toISOString(),
        summary: 'Follow-up call',
        verbatimQuotes: '',
        customerExperience:
          '9. Immediate Follow-up Actions\n| Action Item | Status |\n| Confirm demo slot | Completed |',
      },
    ],
  },
  {
    id: 'l2',
    leadCode: 'GABY-0002',
    participantName: 'Priya Nair',
    phone: '9123456789',
    email: 'priya@example.com',
    contactStatus: 'Converted',
    leadQuality: 'Medium',
    assignedToId: null,
    processedNotes: 'Enrolled for training',
    messageTimestamp: now.toISOString(),
    callFollowUpDate: nextWeek,
    callScore: 7,
    source: 'outlook',
    callTimeline: [
      {
        id: 'c3',
        callDate: now.toISOString(),
        summary: 'Initial intro call about certification.',
        verbatimQuotes: 'Looking for certification batch',
        customerExperience:
          '9. Immediate Follow-up Actions\n| Action Item | Status |\n| Send onboarding email | Completed |',
      },
    ],
  },
  {
    id: 'l3',
    leadCode: 'GAOR-0003',
    participantName: 'Rohan Verma',
    phone: '9000011111',
    email: '',
    contactStatus: 'Uncontacted',
    leadQuality: 'Low',
    assignedToId: 'emp-2',
    processedNotes: '',
    messageTimestamp: now.toISOString(),
    callFollowUpDate: null,
    callScore: null,
    source: 'excel',
    callTimeline: [],
  },
];

function runWith(patch: Partial<LeadFiltersState>) {
  return applyLeadFilters(mockLeads, { ...DEFAULT_LEAD_FILTERS, ...patch }).map((l) => l.id);
}

// 1. Basic lead info
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [{ id: '1', type: 'condition', field: 'leadCode', operator: 'contains', value: 'GAMA' }],
    },
  }),
  ['l1']
);

// 2. Assignment status (Assigned / Unassigned)
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [{ id: '1', type: 'condition', field: 'assignmentStatus', operator: 'is', value: 'unassigned' }],
    },
  }),
  ['l2']
);

// 3. Internal notes keyword search
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [{ id: '1', type: 'condition', field: 'internalNotes', operator: 'contains', value: 'payment' }],
    },
  }),
  ['l1']
);

// 4. Teams Transcript & AI Summary scope search (transcript vs ai_summary vs both)
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [
        {
          id: '1',
          type: 'condition',
          field: 'teamsContent',
          operator: 'contains',
          value: 'installments',
          scope: 'transcript',
        },
      ],
    },
  }),
  ['l1']
);
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [
        {
          id: '1',
          type: 'condition',
          field: 'teamsContent',
          operator: 'contains',
          value: 'installments',
          scope: 'ai_summary',
        },
      ],
    },
  }),
  []
);

// 5. Mixed Action Items (l1 has 1 open + 2 completed across 2 calls -> matches open, completed, both, NOT all_completed)
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [{ id: '1', type: 'condition', field: 'actionItemStatus', operator: 'is', value: 'has_both_open_and_completed' }],
    },
  }),
  ['l1']
);
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'g',
      type: 'group',
      logic: 'AND',
      items: [{ id: '1', type: 'condition', field: 'actionItemStatus', operator: 'is', value: 'all_completed' }],
    },
  }),
  ['l2']
);

// 6. Toggles: Has Teams Transcript & Has Action Items (all vs open_only vs completed_only)
assert.deepEqual(runWith({ hasTeamsTranscript: true }), ['l1', 'l2']);
assert.deepEqual(runWith({ hasActionItems: true, actionItemsScope: 'all' }), ['l1', 'l2']);
assert.deepEqual(runWith({ hasActionItems: true, actionItemsScope: 'open_only' }), ['l1']);
assert.deepEqual(runWith({ hasActionItems: true, actionItemsScope: 'completed_only' }), ['l1', 'l2']);

// 7. Nested Filter Groups: (High AND Pending) OR (Lead Quality = Low)
assert.deepEqual(
  runWith({
    filterTree: {
      id: 'root',
      type: 'group',
      logic: 'OR',
      items: [
        {
          id: 'g1',
          type: 'group',
          logic: 'AND',
          items: [
            { id: 'c1', type: 'condition', field: 'leadQuality', operator: 'is', value: 'High' },
            { id: 'c2', type: 'condition', field: 'contactStatus', operator: 'is', value: 'Pending' },
          ],
        },
        {
          id: 'g2',
          type: 'group',
          logic: 'AND',
          items: [{ id: 'c3', type: 'condition', field: 'leadQuality', operator: 'is', value: 'Low' }],
        },
      ],
    },
  }),
  ['l1', 'l3']
);

// 8. Prisma where compiler emits callTimeline: { some: ... } without duplicating rows
const prismaWhere = buildPrismaWhereFromFilters({
  ...DEFAULT_LEAD_FILTERS,
  hasTeamsTranscript: true,
  filterTree: {
    id: 'r',
    type: 'group',
    logic: 'AND',
    items: [
      {
        id: 't1',
        type: 'condition',
        field: 'teamsContent',
        operator: 'contains',
        value: 'Payment',
        scope: 'both',
      },
    ],
  },
});
assert.ok(prismaWhere.AND && prismaWhere.AND.length >= 2);

console.log('ALL ADVANCED LEAD FILTER TESTS PASSED (8/8 suites)');
