/**
 * The HR desk's API (the HR extension, `/api/o/<org>/hr/...`) and the shapes it answers with. Records are the
 * engine's; the JSON kept in longtext fields (pay lines, balances, breakdowns) is read with the parsers below.
 */
import { moduleApi, orgApi, recordApi, request, withQuery, type PortalRecord } from '@dashapp/platform-ui';

export type Rec = PortalRecord;

export const hrApi = (org: string, path: string) => `${orgApi(org)}/hr/${path}`;

export const hrPost = <T>(org: string, path: string, body?: unknown) => request<T>(hrApi(org, path), { method: 'POST', body: body ?? {} });
export const hrPut = <T>(org: string, path: string, body: unknown) => request<T>(hrApi(org, path), { method: 'PUT', body });
export const hrDelete = (org: string, path: string) => request<null>(hrApi(org, path), { method: 'DELETE' });

/** The engine's generic module API, for modules the HR desk edits record by record (seats, structures). */
export const createRecord = (org: string, module: string, values: Record<string, unknown>) =>
  request<Rec>(moduleApi(org, module), { method: 'POST', body: { values } });
export const updateRecord = (org: string, module: string, rec: Rec, values: Record<string, unknown>) =>
  request<Rec>(recordApi(org, module, rec.id), { method: 'PUT', body: { values: { ...rec.values, ...values }, version: rec.version } });
export const deleteRecord = (org: string, module: string, rec: Rec) =>
  request<null>(withQuery(recordApi(org, module, rec.id), `version=${rec.version}`), { method: 'DELETE' });

// ---- JSON kept in longtext fields ----

export type LineKind = 'earning' | 'deduction' | 'employer';
export type CompLine = { label: string; kind: LineKind; amount: number; targetLinked?: boolean };
export type CompTotals = { fixed: number; variable: number; deductions: number; employer: number; gross: number; net: number; annualCtc: number };
export type Balance = {
  code: string; name: string; paid: boolean; granted: number; carried: number; adjusted: number; taken: number; pending: number;
  available: number | null; closing: number;
};
export type LeaveBalances = { year: number; from: string; to: string; balances: Balance[] };
export type BreakdownLine = { label: string; kind: LineKind; amount: number; targetLinked?: boolean; percent?: number };
export type Adjustment = { label: string; kind: 'earning' | 'deduction'; amount: number; note?: string; by: string; at: string };
export type RunEvent = { at: string; by: string; action: string; note?: string };
export type HistoryDetail = { field: string; label: string; from: unknown; to: unknown };

/** A longtext JSON value as `T`, or `fallback` when it is empty or not JSON. */
export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export const text = (rec: Rec | null | undefined, key: string): string => {
  const v = rec?.values[key];
  return typeof v === 'string' ? v : '';
};
export const num = (rec: Rec | null | undefined, key: string): number | null => {
  const v = rec?.values[key];
  return typeof v === 'number' ? v : null;
};

// ---- Answers ----

export type Person = { id: string; name: string; jobTitle?: string | null; date: string };
export type Overview = {
  counts: { headcount: number; onboarding: number; active: number; onNotice: number; exited: number; pendingLeave: number; pendingBank: number; draftRuns: number; joinedThisMonth: number; exitedThisMonth: number };
  /** People still here by department, largest first; "" is no department. */
  departments: Array<{ name: string; count: number }>;
  /** Members who use the Employee portal without an employee record (their emails). */
  unrecorded: string[];
  upcomingExits: Person[];
  upcomingJoiners: Person[];
  probationEnding: Person[];
  holidays: Array<{ id: string; name: string; date: string; optional?: boolean }>;
  payroll: { id: string; month: string; status: string; payOn: string | null; net: number; blocking: number } | null;
  dueMonths: string[];
};

export type Profile = {
  employee: Rec;
  history: Rec[];
  compensation: Rec[];
  current: CompTotals | null;
  balances: LeaveBalances | null;
  adjustments: Rec[];
  leave: Rec[];
  targets: Rec[];
  lines: Rec[];
  manager: { id: string; name: string } | null;
  reports: Array<{ id: string; name: string; jobTitle?: string | null }>;
};

export type BalanceRows = { year: number; from: string; to: string; rows: Array<{ employee: { id: string; name: string; email: string; employeeCode?: string | null }; balances: Balance[] }> };
/** `stale` (a draft only): whose pay, leave, targets or bank details changed since the run was worked out. */
export type RunAnswer = { run: Rec; lines: Rec[]; stale?: string[] };
/** HR settings with the code the next hire gets. */
export type SettingsAnswer = { settings: Rec; nextCode: string };
export type LineAnswer = { run: Rec; line: Rec };
