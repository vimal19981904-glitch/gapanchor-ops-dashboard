export type ReportModuleId =
  | 'inquiry_intelligence'
  | 'opspeak_analytics'
  | 'finance_intelligence'
  | 'whatsapp_sessions'
  | 'whatsapp_broadcast'
  | 'task_recurrence'
  | 'job_support'
  | 'operations'
  | 'training_operations'
  | 'calendar';

export type ReportDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'this_month'
  | 'previous_month'
  | 'custom';

export type ReportColumnType = 'text' | 'number' | 'currency' | 'date' | 'status';

export interface ReportColumnDef {
  key: string;
  label: string;
  type: ReportColumnType;
  defaultVisible: boolean;
  sortable?: boolean;
}

export interface ReportFilterFieldDef {
  key: string;
  label: string;
  type: 'select' | 'text' | 'number';
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

export interface ReportCondition {
  id: string;
  field: string;
  operator: 'contains' | 'equals' | 'not_equals' | 'gt' | 'lt';
  value: string;
}

export interface ReportModuleConfig {
  id: ReportModuleId;
  title: string;
  shortTitle: string;
  description: string;
  worksheetName: string; // Excel worksheet name (<= 31 chars)
  permissionModuleId: string; // Maps to NavigationDrawer moduleId / allowedUIs
  dateFieldLabel: string;
  supportsStatus: boolean;
  statusOptions: string[];
  supportsAssignment: boolean;
  defaultSortBy: string;
  columns: ReportColumnDef[];
  moduleFilters: ReportFilterFieldDef[];
}

export interface ReportQueryPayload {
  moduleId: ReportModuleId;
  datePreset?: ReportDatePreset;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  status?: string;
  assignedTo?: string;
  logic?: 'AND' | 'OR';
  conditions?: ReportCondition[];
  moduleFilters?: Record<string, string>;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface ReportKpiCard {
  label: string;
  value: string | number;
  sublabel?: string;
}

export interface ReportChartPoint {
  name: string;
  primary: number;
  secondary?: number;
}

export interface ReportQueryResult {
  moduleId: ReportModuleId;
  rows: Record<string, any>[];
  totalCount: number;
  page: number;
  pageSize: number;
  kpis: ReportKpiCard[];
  chartTitle: string;
  chartPrimaryLabel: string;
  chartSecondaryLabel?: string;
  chartSeries: ReportChartPoint[];
}
