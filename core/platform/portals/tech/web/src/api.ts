/** The Tech portal's own API (`/api/o/:org/tech/...`) and the shapes it answers with. */
import { moduleApi, orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

export const techPath = (org: string) => `${orgApi(org)}/tech`;
const at = (org: string, path: string) => `${techPath(org)}${path}`;
const id = (v: string) => encodeURIComponent(v);

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) : [];

/** Up to 100 records of a module (the module API), for pages that act on each row. */
export const modulePage = (org: string, module: string, extra = '') => `${moduleApi(org, module)}?page=1&pageSize=100${extra}`;
export type Page = { items: PortalRecord[]; total: number };

// ---- Feature flags ----

export type FlagRow = PortalRecord & { effective: boolean; groupKey: string | null; children: number };
export type FlagInput = {
  key?: string;
  name: string;
  description: string;
  enabled: boolean;
  group: string | null;
  rolloutPercent: number;
  environments: string[];
  includeEmails: string;
  includeDomains: string[];
  excludeEmails: string;
  owner: string;
  removeBy: string;
};
export type Decision = { key: string; name: string; on: boolean; reason: string };

export const flagsPath = (org: string) => at(org, '/flags');
export const createFlag = (org: string, body: FlagInput) => request<{ flag: PortalRecord }>(flagsPath(org), { method: 'POST', body });
export const updateFlag = (org: string, flagId: string, version: number, body: FlagInput) =>
  request<{ flag: PortalRecord }>(`${flagsPath(org)}/${id(flagId)}`, { method: 'PUT', body: { ...body, version } });
export const toggleFlag = (org: string, flagId: string, enabled: boolean, version: number) =>
  request<{ flag: PortalRecord }>(`${flagsPath(org)}/${id(flagId)}/toggle`, { method: 'POST', body: { enabled, version } });
export const deleteFlag = (org: string, flagId: string) => request<null>(`${flagsPath(org)}/${id(flagId)}`, { method: 'DELETE' });
export const exportFlags = (org: string) => request<unknown>(`${flagsPath(org)}/export`);
export const importFlags = (org: string, file: unknown) =>
  request<{ created: number; updated: number; skipped: string[] }>(`${flagsPath(org)}/import`, { method: 'POST', body: file });
export const evaluateFlags = (org: string, body: { email: string; environment: string }) =>
  request<{ decisions: Decision[] }>(`${flagsPath(org)}/evaluate`, { method: 'POST', body });

// ---- Domains and DNS ----

export type Level = 'expired' | 'critical' | 'soon' | 'healthy' | 'unknown';
export type ExpiryRow = { id: string; name: string | null; expiresOn: string | null; daysLeft: number | null; level: Level; autoRenew: boolean; renewWarning: boolean };
export type Expiry = { today: string; domains: ExpiryRow[]; certificates: ExpiryRow[] };
export const expiryPath = (org: string) => at(org, '/expiry');

export type PairState = 'matched' | 'missing-staging' | 'missing-production' | 'value-differs';
export type Pair = {
  id: string;
  type: string;
  name: string;
  host: string;
  stagingName: string;
  stagingHost: string;
  productionValues: string[];
  stagingValues: string[];
  ttl: number | null;
  state: PairState;
  fixable: boolean;
};
export type Compare = {
  productionCount: number;
  stagingCount: number;
  matched: number;
  missingStaging: number;
  missingProduction: number;
  differs: number;
  inSync: boolean;
  pairedTypes: string[];
  pairs: Pair[];
  types: Array<{ type: string; total: number; production: number; staging: number }>;
};
export type Staging = { domains: Array<{ id: string; domain: string | null }>; domain?: { id: string; domain: string }; compare: Compare | null };
export const stagingPath = (org: string, domain: string) => at(org, `/dns/staging${domain ? `?domain=${id(domain)}` : ''}`);
export const syncStaging = (org: string, body: { domain: string; type: string; name: string }) =>
  request<{ updated: number; created: number; removed: number }>(at(org, '/dns/staging/sync'), { method: 'POST', body });

export type Route = { id: string; domain: string; location: string; target: string; host: string | null; port: number | null; tls: boolean };
export const routesPath = (org: string) => at(org, '/dns/routes');

// ---- Rate limits ----

export type RuleInput = {
  name: string;
  description: string;
  enabled: boolean;
  mode: string;
  priority: number;
  surface: string;
  app: string;
  channel: string;
  audience: string;
  operations: string;
  operationType: string;
  paths: string;
  methods: string[];
  keyBy: string;
  algorithm: string;
  limit: number;
  windowSeconds: number;
  burst: number;
  blockSeconds: number;
  exemptRoles: string[];
  exemptIps: string;
  message: string;
  notifyTeam: boolean;
};
export const createRule = (org: string, body: RuleInput) => request<{ rule: PortalRecord }>(at(org, '/rate-limits/rules'), { method: 'POST', body });
export const updateRule = (org: string, ruleId: string, version: number, body: RuleInput) =>
  request<{ rule: PortalRecord }>(at(org, `/rate-limits/rules/${id(ruleId)}`), { method: 'PUT', body: { ...body, version } });

export type TestRequest = { channel: string; surface: string; app: string; operation: string; path: string; method: string; ip: string; userId: string; roles: string[] };
export type RuleTrace = { id: string; name: string; matches: boolean; exempt: boolean; key: string | null; mode: string; skipped: string | null };
export type TestAnswer = { outcome: 'off' | 'allow-listed' | 'block-listed' | 'counted' | 'unlimited'; message: string; rules: RuleTrace[] };
export const testRequest = (org: string, body: TestRequest) => request<TestAnswer>(at(org, '/rate-limits/test'), { method: 'POST', body });

export type Step = { at: number; allowed: boolean; cooling: boolean; count: number; remaining: number; retryAfter: number };
export type Simulation = { monitor: boolean; allowed: number; refused: number; steps: Step[] };
export const simulateRule = (org: string, body: { ruleId: string; offsets: number[] }) =>
  request<Simulation>(at(org, '/rate-limits/simulate'), { method: 'POST', body });

export type System = { surface: string; app: string; breaches: number; blocked: number; ruleCount: number; lastBlockedAt: string | null };
export const systemsPath = (org: string) => at(org, '/rate-limits/systems');
export const liftBlock = (org: string, clientId: string) => request<{ client: PortalRecord }>(at(org, `/blocked/${id(clientId)}/lift`), { method: 'POST' });

// ---- Settings ----

export type RateLimitSettings = { enabled: boolean; monitorOnly: boolean; exemptRoles: string[]; allowIps: string; blockIps: string; defaultMessage: string };
export type AuthSettings = { jwtExpiresIn: string | null; jwtNoExpiry: boolean };
export type DeletionSettings = { retentionDays: number };
export type BackupSettings = { enabled: boolean; frequency: 'daily' | 'weekly'; timeOfDay: string; weekday: number; keepLast: number; utcOffset: string };
export type Settings = { 'rate-limits': RateLimitSettings; authentication: AuthSettings; deletions: DeletionSettings; backups: BackupSettings };
/** The sections the person may see: an organization gets its own, the platform team all of them. */
export type SettingsAnswer = { settings: Partial<Settings>; canManage: boolean };
export const settingsPath = (org: string) => at(org, '/settings');
export const saveSettings = <K extends keyof Settings>(org: string, section: K, body: Settings[K]) =>
  request<{ settings: Settings }>(`${settingsPath(org)}/${section}`, { method: 'PUT', body });

export type TokenInfo = { hasToken: boolean; createdAt: string | null; lastUsedAt: string | null; token?: string };
export const tokenPath = (org: string) => at(org, '/table-token');
export const rotateToken = (org: string) => request<TokenInfo>(tokenPath(org), { method: 'POST' });
export const revokeToken = (org: string) => request<TokenInfo>(tokenPath(org), { method: 'DELETE' });
export const tableUrl = (org: string, module: string) => `/api/tech/table/${id(org)}/${id(module)}`;

// ---- Account deletions ----

export type DeletionRow = PortalRecord & { daysRemaining: number | null };
export type Deletions = { items: DeletionRow[]; retentionDays: number; canManage: boolean };
export const deletionsPath = (org: string) => at(org, '/deletions');
export const requestDeletion = (org: string, body: { email: string; name: string; reason: string; channel: string }) =>
  request<{ request: PortalRecord }>(deletionsPath(org), { method: 'POST', body });
export const closeDeletion = (org: string, requestId: string, action: 'complete' | 'reject', body: { note: string; purgeLog?: string }) =>
  request<{ request: PortalRecord }>(`${deletionsPath(org)}/${id(requestId)}/${action}`, { method: 'POST', body });

// ---- Backups ----

export type BackupSummary = {
  enabled: boolean;
  lastRunAt: string | null;
  lastDueAt: string | null;
  nextRunAt: string | null;
  due: boolean;
  keepLast: number;
  toExpire: number;
  byStatus: Record<string, number>;
  completedSizeMb: number;
  canManage: boolean;
};
export const backupSummaryPath = (org: string) => at(org, '/backups/summary');
export const pruneBackups = (org: string) => request<{ expired: number }>(at(org, '/backups/prune'), { method: 'POST' });

// ---- Runtime health ----

type Tally = { errors: number; crashes: number; warnings: number };
export type Runtime = {
  hours: number;
  since: string;
  until: string;
  totals: Tally & { events: number };
  apps: Array<Tally & { app: string; lastAt: string }>;
  routes: Array<{ page: string; failures: number; lastAt: string; lastMessage: string }>;
  operations: Array<{ operation: string; failures: number; lastAt: string; lastMessage: string }>;
  trend: { bucket: 'hour' | 'day'; points: Array<Tally & { at: string }> };
  deployments: Array<{ id: string; release: string | null; environment: string | null; date: string }>;
};
export const runtimePath = (org: string, hours: number) => at(org, `/runtime?hours=${hours}`);

// ---- Package updates ----

export type PackageRow = PortalRecord & { grade: string; stale: boolean };
export type PackageReport = {
  counts: Record<string, number>;
  projects: Array<{ project: string; total: number; outdated: number; major: number }>;
  items: PackageRow[];
};
export const packagesPath = (org: string) => at(org, '/packages');
export const refreshPackages = (org: string) => request<{ checked: number; changed: number }>(`${packagesPath(org)}/refresh`, { method: 'POST' });

// ---- Verifications ----

export type Verifications = { items: PortalRecord[]; canManage: boolean; me: string };
export const verificationsPath = (org: string) => at(org, '/verifications');
export const decideVerification = (org: string, requestId: string, body: { approve: boolean; note: string }) =>
  request<{ request: PortalRecord }>(`${verificationsPath(org)}/${id(requestId)}/decide`, { method: 'POST', body });

// ---- Environments ----

export type EnvCell = { id: string; present: boolean; required: boolean; secret: boolean; rotatedOn: string | null };
export type EnvMatrix = {
  environments: string[];
  services: string[];
  missing: number;
  rows: Array<{ service: string; name: string; cells: Record<string, EnvCell> }>;
};
export const environmentsPath = (org: string) => at(org, '/environments');

// ---- Secrets (the server's keys, platform admins only) ----

export type SecretRow = { id: string; name: string; source: string; service: string; fingerprint: string; length: number; note: string | null };
export type SecretReveal = { name: string; source: string; by: string; at: string | null };
export type SecretList = { configured: boolean; writtenAt?: string | null; secrets: SecretRow[]; reveals: SecretReveal[] };

export const secretsPath = (org: string) => at(org, '/secrets');
export const revealSecret = (org: string, secretId: string) =>
  request<{ id: string; name: string; source: string; value: string }>(`${secretsPath(org)}/${id(secretId)}/reveal`, { method: 'POST' });

// ---------- payments (Razorpay, platform admins only) ----------

export type PaymentSettings = {
  /** The server has PAYMENTS_KEY, so secrets can be stored. */
  configured: boolean;
  provider: 'razorpay';
  enabled: boolean;
  keyId: string;
  mode: string;
  keySecretSet: boolean;
  webhookSecretSet: boolean;
  keySecretHint: string | null;
  webhookUrl: string;
  updatedAt: string | null;
  updatedBy: string | null;
  version: number | null;
};
export type PaymentInput = { keyId: string; keySecret?: string; webhookSecret?: string; enabled: boolean };
export const paymentsPath = (org: string) => at(org, '/payments');
export const savePayments = (org: string, body: PaymentInput) => request<PaymentSettings>(paymentsPath(org), { method: 'PUT', body });
