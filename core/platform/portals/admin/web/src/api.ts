/** The Admin portal's own API (`/api/o/:org/admin/...`), the module API it also uses, and the shapes they answer with. */
import { moduleApi, orgApi, recordApi, request, withQuery, type FileValue, type PortalRecord, type RecordPage, type RecordValues, type RefLink } from '@dashapp/platform-ui';

export const adminApi = (org: string) => `${orgApi(org)}/admin`;

// ---- Values ----

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const bool = (v: unknown): boolean => v === true;
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
export const files = (v: unknown): FileValue[] => (Array.isArray(v) ? (v as FileValue[]) : v && typeof v === 'object' ? [v as FileValue] : []);

/** A JSON object stored in a long-text field; empty when absent or broken. */
export function jsonObject<T extends object>(raw: unknown): Partial<T> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<T>) : {};
  } catch {
    return {};
  }
}

// ---- Module records (the engine's module API) ----

/** Every record of a module the page needs at once (up to 100, in `sort` order). */
export const allPath = (org: string, module: string, sort = 'createdAt', dir: 'asc' | 'desc' = 'asc') =>
  withQuery(moduleApi(org, module), `sort=${encodeURIComponent(sort)}&dir=${dir}&page=1&pageSize=100`);
export type Page = RecordPage;

export const createRecord = (org: string, module: string, values: RecordValues) =>
  request<PortalRecord>(moduleApi(org, module), { method: 'POST', body: { values } });
export const updateRecord = (org: string, module: string, record: PortalRecord, values: RecordValues) =>
  request<PortalRecord>(recordApi(org, module, record.id), { method: 'PUT', body: { values: { ...record.values, ...values }, version: record.version } });
export const deleteRecord = (org: string, module: string, record: PortalRecord) =>
  request<null>(withQuery(recordApi(org, module, record.id), `version=${record.version}`), { method: 'DELETE' });

// ---- Roles ----

export type Level = 'none' | 'view' | 'edit' | 'manage';
export const LEVELS: Array<{ value: Level; label: string; hint: string }> = [
  { value: 'none', label: 'No access', hint: 'The portal stays closed' },
  { value: 'view', label: 'View', hint: 'Read records and dashboards' },
  { value: 'edit', label: 'Edit', hint: 'Add and change records' },
  { value: 'manage', label: 'Manage', hint: 'Everything, including deleting and settings' },
];
export type Matrix = Record<string, Level>;

export const savePermissions = (org: string, role: PortalRecord, permissions: Matrix) =>
  request<PortalRecord>(`${adminApi(org)}/roles/${encodeURIComponent(role.id)}/permissions`, { method: 'PUT', body: { permissions, version: role.version } });
/** A role's name, key, description and status go through the Admin API (permissions through `savePermissions`). */
export const createRole = (org: string, values: RecordValues) =>
  request<PortalRecord>(`${adminApi(org)}/roles`, { method: 'POST', body: { values } });
export const updateRole = (org: string, role: PortalRecord, values: RecordValues) =>
  request<PortalRecord>(`${adminApi(org)}/roles/${encodeURIComponent(role.id)}`, { method: 'PUT', body: { values, version: role.version } });
export const deleteRole = (org: string, role: PortalRecord) =>
  request<null>(withQuery(`${adminApi(org)}/roles/${encodeURIComponent(role.id)}`, `version=${role.version}`), { method: 'DELETE' });

/** The stored matrix of a role, keeping only real levels. */
export function matrixOf(record: PortalRecord): Matrix {
  const raw = jsonObject<Record<string, unknown>>(record.values.permissions);
  const out: Matrix = {};
  for (const [portal, level] of Object.entries(raw)) {
    if (level === 'view' || level === 'edit' || level === 'manage') out[portal] = level;
  }
  return out;
}

// ---- Approvals ----

export type Decision = 'approve' | 'deny';
export const decideApproval = (org: string, approval: PortalRecord, decision: Decision, notes: string) =>
  request<PortalRecord>(`${adminApi(org)}/approvals/${encodeURIComponent(approval.id)}/decide`, {
    method: 'POST',
    body: { decision, notes: notes.trim() || null, version: approval.version },
  });

/** `Label: value` lines of a request's details, in order; a line without a colon is a value with no label. */
export function details(raw: unknown): Array<[string, string]> {
  return str(raw)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const at = l.indexOf(':');
      return at < 0 ? ['', l] : [l.slice(0, at).trim(), l.slice(at + 1).trim()];
    });
}

// ---- People ----

export type Role = 'owner' | 'admin' | 'member';
export type PersonStatus = 'active' | 'invited' | 'suspended' | 'left';
export type ChangeAction = 'invite' | 'access' | 'remove' | 'suspend' | 'restore';
/** A change of someone's access: asked here, applied by DashApp. */
export type Change = {
  id: string; version: number; createdAt: string; email: string; action: ChangeAction; status: string; role?: string | null; portals?: string[] | null;
  oldRole?: string | null; oldPortals?: string[] | null; reason: string; requestedBy: string; response?: string | null;
};
/** One line of the members list. The optional part is only sent to owners and admins (and about yourself). */
export type Person = {
  email: string; name: string; role: string; status: PersonStatus; jobTitle: string | null; photo: FileValue | null;
  department: RefLink | null; location: RefLink | null;
  portals?: string[]; phone?: string | null; roles?: string[]; joinedOn?: string | null; lastSeen?: string | null; issues?: string[]; waiting?: Change | null;
};
export type PersonDetail = Person & {
  full: boolean; profile?: PortalRecord | null; access?: Record<string, Level>; changes?: Change[];
  can?: { contact: boolean; work: boolean; access: boolean; why: string | null };
};
/** What moved: the values before and after, or only that a private field changed. */
export type Move = { field: string; before?: string | null; after?: string | null; private?: boolean };
export type HistoryLine = { id: string; at: string; action: string; step: string; by: string; reason: string | null; changes: Move[] };
export type AccessAsk = { action: ChangeAction; email: string; name?: string; role?: string; portals?: string[]; reason: string };

export const membersPath = (org: string) => `${adminApi(org)}/members`;
export const memberPath = (org: string, email: string) => `${membersPath(org)}/${encodeURIComponent(email)}`;
export const memberHistoryPath = (org: string, email: string) => `${memberPath(org, email)}/history`;
export const saveProfile = (org: string, email: string, values: RecordValues, version: number | undefined, reason: string) =>
  request<PortalRecord>(`${memberPath(org, email)}/profile`, { method: 'PUT', body: { values, version, reason } });
export const saveMemberRoles = (org: string, email: string, roles: string[], reason: string) =>
  request<PortalRecord>(`${memberPath(org, email)}/roles`, { method: 'PUT', body: { roles, reason } });
export const askChange = (org: string, ask: AccessAsk) => request<PortalRecord>(`${adminApi(org)}/member-changes`, { method: 'POST', body: ask });
export const cancelChange = (org: string, id: string, reason: string) =>
  request<PortalRecord>(`${adminApi(org)}/member-changes/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason } });
export const askPortals = (org: string, portals: string[], reason: string) =>
  request<PortalRecord>(`${adminApi(org)}/access-requests`, { method: 'POST', body: { portals, reason } });

// ---- Settings ----

export type SettingsAnswer = { record: PortalRecord | null; presets?: { date: string[]; time: string[] }; defaults?: { minSignupAge: number } };
export const brandingPath = (org: string) => `${adminApi(org)}/settings/branding`;
export const appSettingsPath = (org: string) => `${adminApi(org)}/settings/app`;
export const saveSettings = (path: string, values: RecordValues, version: number | null) =>
  request<SettingsAnswer>(path, { method: 'PUT', body: { values, version } });

// ---- Categories ----

export type CategoryLevel = 'super' | 'category' | 'sub';
export const createCategory = (org: string, values: RecordValues) =>
  request<PortalRecord>(`${adminApi(org)}/categories`, { method: 'POST', body: { values } });
export const updateCategory = (org: string, record: PortalRecord, values: RecordValues) =>
  request<PortalRecord>(`${adminApi(org)}/categories/${encodeURIComponent(record.id)}`, { method: 'PUT', body: { values, version: record.version } });
export const deleteCategory = (org: string, record: PortalRecord) =>
  request<{ deleted: number }>(withQuery(`${adminApi(org)}/categories/${encodeURIComponent(record.id)}`, `version=${record.version}`), { method: 'DELETE' });

// ---- Email validations ----

export type Check = { key: string; passed: boolean | null };
export type Validation = { record: PortalRecord; checks: Check[] };
export type EmailStats = {
  from: string;
  to: string;
  total: number;
  verdicts: { valid: number; risky: number; invalid: number };
  days: string[];
  trend: { valid: number[]; risky: number[]; invalid: number[] };
  portals: Array<{ portal: string; valid: number; risky: number; invalid: number; total: number }>;
  failing: Array<{ key: string; count: number }>;
};
export const emailPath = (org: string) => `${adminApi(org)}/email-validations`;
export const statsPath = (org: string, days: number) => `${emailPath(org)}/stats?days=${days}`;
export const checkEmail = (org: string, email: string) => request<Validation>(emailPath(org), { method: 'POST', body: { email } });
export const revalidate = (org: string, id: string) =>
  request<Validation>(`${emailPath(org)}/${encodeURIComponent(id)}/revalidate`, { method: 'POST' });

export const CHECK_LABELS: Record<string, string> = {
  syntax: 'Valid syntax',
  'mail-server': 'Domain accepts mail',
  'smtp-connection': 'Mail server answered',
  'mailbox-exists': 'Mailbox exists',
  'mailbox-enabled': 'Mailbox is active',
  'inbox-has-space': 'Inbox has space',
  'not-catch-all': 'Not a catch-all domain',
  'not-disposable': 'Not a throwaway address',
  'not-role-account': 'Not a role address',
};
