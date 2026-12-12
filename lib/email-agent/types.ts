export type MatchingSensitivity = 'STRICT' | 'BALANCED' | 'RELAXED';
export type DraftTone = 'PROFESSIONAL' | 'FIRM' | 'CONCISE';
export type ReportFrequency = 'DAILY_WEEKDAYS' | 'DAILY_ALL' | 'UNKNOWN';

export interface SelectedOutlookFolder {
  id: string;
  displayName: string;
  path?: string;
}

export interface OutlookFolderNode {
  id: string;
  displayName: string;
  path: string;
  totalItemCount: number;
  unreadItemCount: number;
  childFolderCount: number;
  wellKnownName?: string | null;
}

export interface EmailConnectionStatus {
  connected: boolean;
  accountEmail: string;
  mode: 'delegated' | 'app_only' | 'disconnected';
  mailReadGranted: boolean;
  mailSendGranted: boolean;
  grantedScopes: string[];
  lastConnectedAt: string | null;
  error?: string | null;
}

export type ExtractedTaskStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DEFERRED'
  | 'DISAPPEARED'
  | 'UNKNOWN';

export interface EmailAgentScanResult {
  success: boolean;
  syncRunId: string;
  trigger: 'MANUAL' | 'CRON';
  foldersScanned: Array<{ id: string; displayName: string; isSentItem?: boolean }>;
  emailsFetched: number;
  emailsProcessed: number;
  emailsSkipped: number;
  tasksCreated: number;
  tasksUpdated: number;
  tasksCompleted: number;
  disappearedDetected: number;
  overdueDetected: number;
  stagnantDetected: number;
  durationMs: number;
  error?: string | null;
}

export interface EmployeeInsightRow {
  employeeName: string;
  employeeEmail: string | null;
  userId: string | null;
  totalAllocated: number;
  completedCount: number;
  pendingCount: number;
  inProgressCount: number;
  overdueCount: number;
  disappearedCount: number;
  stagnantCount: number;
  repeatedCarryForwardCount: number;
  avgCompletionHours: number | null;
  latestActivityAt: string | null;
}
