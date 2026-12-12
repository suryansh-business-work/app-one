/** The AI portal's own API (`/api/o/:org/...`) and the shapes it answers with. */
import { moduleApi, orgApi, recordApi, request, type FlowGraph, type FlowIssue, type PortalRecord } from '@dashapp/platform-ui';

export type Totals = {
  calls: number;
  successCalls: number;
  failedCalls: number;
  skippedCalls: number;
  errorRate: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  avgDurationMs: number;
  activeUsers: number;
  unpricedCalls: number;
};

export type Change = {
  calls: number | null;
  costUsd: number | null;
  totalTokens: number | null;
  activeUsers: number | null;
  avgDurationMs: number | null;
  errorRatePoints: number | null;
};

export type Day = {
  date: string;
  calls: number;
  successCalls: number;
  failedCalls: number;
  skippedCalls: number;
  totalTokens: number;
  costUsd: number;
  avgDurationMs: number;
  activeUsers: number;
};

export type Group = {
  key: string;
  name: string;
  calls: number;
  skippedCalls: number;
  failedCalls: number;
  failureRate: number;
  totalTokens: number;
  costUsd: number;
  avgDurationMs: number;
  lastAt: string | null;
};

export type Count = { key: string; count: number };

export type Overview = {
  rangeDays: number;
  since: string;
  until: string;
  totals: Totals;
  previous: Totals;
  change: Change;
  daily: Day[];
  byModel: Group[];
  byFeature: Group[];
  byPerson: Group[];
  recentErrors: Array<{ id: string; at: string; model: string; task: string; error: string }>;
  unpricedModels: string[];
  monitoring: { scanned: number; flagged: number; blocked: number; failed: number; byRisk: Count[] };
  automation: { runs: number; completed: number; failed: number; inProgress: number; byStatus: Count[]; byChannel: Count[]; activeFlows: number; totalFlows: number };
};

export type FeaturePrompt = { id: string; title: string; role: string; edited: boolean; inLibrary: boolean };

export type FeatureRow = {
  id: string;
  key: string;
  name: string;
  area: string;
  enabled: boolean;
  model: string;
  description: string;
  whenOff: string;
  switchedBy: string | null;
  switchedAt: string | null;
  version: number;
  prompts: FeaturePrompt[];
  calls: number;
  failedCalls: number;
  skippedCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  avgDurationMs: number;
  unpricedCalls: number;
  lastCalledAt: string | null;
};

export type FeatureTotals = {
  featuresTotal: number;
  featuresEnabled: number;
  featuresUsed: number;
  calls: number;
  failedCalls: number;
  skippedCalls: number;
  totalTokens: number;
  costUsd: number;
  avgDurationMs: number;
  unpricedCalls: number;
};

export type FeatureArea = { area: string; features: number; enabled: number; calls: number; failedCalls: number; totalTokens: number; costUsd: number; avgDurationMs: number };
export type FeaturesDashboard = { rangeDays: number; totals: FeatureTotals; areas: FeatureArea[]; daily: Day[]; features: FeatureRow[] };
export type RecentCall = { id: string; at: string; status: string; model: string; person: string; tokens: number; costUsd: number; durationMs: number; error: string };
export type FeatureDetail = { rangeDays: number; feature: FeatureRow; daily: Day[]; byModel: Group[]; recent: RecentCall[] };

export type KindCount = { key: string; feature: number; library: number };
export type PromptStat = {
  id: string;
  key: string;
  kind: string;
  role: string;
  title: string;
  category: string;
  model: string;
  status: string;
  tokenCount: number;
  edited: boolean | null;
  updatedAt: string;
  features: string[];
  calls: number;
  failedCalls: number;
  totalTokens: number;
  costUsd: number;
};
export type Library = {
  rangeDays: number;
  featurePrompts: number;
  systemPrompts: number;
  userPrompts: number;
  libraryPrompts: number;
  approvedLibraryPrompts: number;
  editedFeaturePrompts: number;
  featuresTotal: number;
  featuresWithPrompt: number;
  byCategory: KindCount[];
  byModel: KindCount[];
  prompts: PromptStat[];
};

export type Scope = 'person' | 'channel' | 'app';
export type AllowanceState = 'ok' | 'near' | 'reached' | 'blocked' | 'unlimited';
export type Allowance = {
  scope: Scope;
  key: string;
  limitUsd: number | null;
  limitTokens: number | null;
  bonusUsd: number;
  usedUsd: number;
  usedTokens: number;
  calls: number;
  blockedCalls: number;
  percent: number;
  state: AllowanceState;
  custom: boolean;
  note: string;
  lastAt: string | null;
  ruleId?: string;
};

export type LimitSettings = {
  enabled: boolean;
  period: 'day' | 'week' | 'month';
  defaultPersonUsd: number;
  defaultPersonTokens: number | null;
  defaultChannelUsd: number;
  exemptFeatures: string[];
  emailAdmins: boolean;
  emailPeople: boolean;
  alertEmails: string[];
  utcOffsetMinutes: number;
};

export type LimitsOverview = {
  settings: LimitSettings;
  period: string;
  periodStart: string;
  resetsAt: string;
  channels: Allowance[];
  apps: Allowance[];
  people: Allowance[];
  counts: { near: number; reached: number; blocked: number };
  pendingRequests: number;
  totals: Totals;
  subscriptions: Totals;
  unpricedModels: string[];
};

export type MyLimit = {
  allowance: Allowance;
  usedText: string;
  limitText: string;
  period: string;
  resetsAt: string;
  enabled: boolean;
  requests: PortalRecord[];
};

export type History = {
  rangeDays: number;
  totals: Totals;
  daily: Day[];
  byPerson: Group[];
  byChannel: Group[];
  byApp: Group[];
  byDevice: Group[];
  byFeature: Group[];
  byModel: Group[];
};
export type Subscriptions = { rangeDays: number; totals: Totals; daily: Day[]; byPerson: Group[]; byModel: Group[] };
export type Models = { rangeDays: number; totals: Totals; byTask: Group[]; byModel: Group[]; unpricedModels: string[]; rates: PortalRecord[] };

export type TestStep = { node: string; kind: string; exit: string | null; note: string };
export type TestRun = { status: string; steps: TestStep[]; vars: Record<string, string>; error: string | null };

export type MonitoringView = {
  id: string | null;
  version: number | null;
  values: Record<string, unknown>;
  imagePromptText: string;
};

const api = (org: string) => orgApi(org);
const days = (n: number) => `?days=${n}`;

export const overviewPath = (org: string, n: number) => `${api(org)}/overview${days(n)}`;
export const featuresPath = (org: string, n: number) => `${api(org)}/features/dashboard${days(n)}`;
export const featurePath = (org: string, id: string, n: number) => `${api(org)}/features/${encodeURIComponent(id)}${days(n)}`;
export const libraryPath = (org: string, n: number) => `${api(org)}/prompts/dashboard${days(n)}`;
export const limitsPath = (org: string) => `${api(org)}/limits`;
export const myLimitPath = (org: string) => `${api(org)}/limits/me`;
export const historyPath = (org: string, n: number, filters: Record<string, string> = {}) => {
  const q = new URLSearchParams({ days: String(n) });
  for (const [k, v] of Object.entries(filters)) if (v.trim()) q.set(k, v.trim());
  return `${api(org)}/limits/history?${q.toString()}`;
};
export const subscriptionsPath = (org: string, n: number) => `${api(org)}/limits/subscriptions${days(n)}`;
export const modelsPath = (org: string, n: number) => `${api(org)}/models${days(n)}`;
export const monitoringPath = (org: string) => `${api(org)}/monitoring/settings`;
/** Every record of a module the page needs at once (the module API's largest page). */
export const listPath = (org: string, module: string) => `${moduleApi(org, module)}?pageSize=100`;

export const switchFeature = (org: string, id: string, enabled: boolean) =>
  request<PortalRecord>(`${api(org)}/features/${encodeURIComponent(id)}/switch`, { method: 'POST', body: { enabled } });

export type TargetBody = { scope: Scope; target: string; limitUsd?: number | null; limitTokens?: number | null; unlimited?: boolean; blocked?: boolean; amountUsd?: number; note?: string };
export const setLimit = (org: string, body: TargetBody) => request<Allowance>(`${limitsPath(org)}/set`, { method: 'POST', body });
export const giveExtra = (org: string, body: TargetBody) => request<Allowance>(`${limitsPath(org)}/extra`, { method: 'POST', body });
export const blockLimit = (org: string, body: TargetBody) => request<Allowance>(`${limitsPath(org)}/block`, { method: 'POST', body });
export const resetLimit = (org: string, body: TargetBody) => request<Allowance>(`${limitsPath(org)}/reset`, { method: 'POST', body });

export const askForMore = (org: string, body: { amountUsd: number; reason: string; scope?: Scope; target?: string; app?: string }) =>
  request<PortalRecord>(`${api(org)}/limit-requests`, { method: 'POST', body });
export const decideRequest = (org: string, id: string, body: { approve: boolean; amountUsd?: number; mode?: 'this-period' | 'always'; note: string }) =>
  request<{ request: PortalRecord; allowance: Allowance; stillStopped: boolean }>(`${api(org)}/limit-requests/${encodeURIComponent(id)}/decide`, { method: 'POST', body });

export const saveRecord = (org: string, module: string, values: Record<string, unknown>, base?: PortalRecord | null) =>
  base
    ? request<PortalRecord>(recordApi(org, module, base.id), { method: 'PUT', body: { values: { ...base.values, ...values }, version: base.version } })
    : request<PortalRecord>(moduleApi(org, module), { method: 'POST', body: { values } });

export const validateFlow = (org: string, id: string) =>
  request<{ issues: FlowIssue[]; kinds: string[]; triggers: string[] }>(`${api(org)}/flows/${encodeURIComponent(id)}/validate`, { method: 'POST', body: {} });
export const saveGraph = (org: string, id: string, graph: FlowGraph, trigger?: string) =>
  request<{ flow: PortalRecord; issues: FlowIssue[] }>(`${api(org)}/flows/${encodeURIComponent(id)}/graph`, { method: 'POST', body: { graph, trigger } });
export const setFlowStatus = (org: string, id: string, status: 'draft' | 'active' | 'paused') =>
  request<PortalRecord>(`${api(org)}/flows/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } });
export const testFlow = (org: string, id: string, body: { contactName: string; contactEmail: string; contactPhone: string; text: string; subject: string; replies: string[] }) =>
  request<{ run: TestRun; record: PortalRecord }>(`${api(org)}/flows/${encodeURIComponent(id)}/test`, { method: 'POST', body });

export const saveMonitoring = (org: string, body: Record<string, unknown>) => request<MonitoringView>(monitoringPath(org), { method: 'PUT', body });

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
