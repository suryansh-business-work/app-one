/** The email verifier's and Move leads' calls and shapes (server `tools/`). */
import { request, type EmailStatus, type Job } from '@dashapp/platform-ui';
import { crmPath } from '../api.ts';
import { parseCsv } from '../csv.ts';

const base = (org: string) => `${crmPath(org)}/tools`;

/** The checks one file may hold (the server says the same). */
export const MAX_BULK = 5000;
/** Leads per move. */
export const MAX_MOVE = 100;
export const MAX_REASON = 300;

export type CheckResult = {
  email: string; status: 'valid' | 'risky' | 'invalid' | 'unknown'; validFormat: boolean; hasMailServer: boolean | null;
  canConnectSmtp: boolean | null; deliverable: boolean | null; catchAll: boolean | null; fullInbox: boolean | null; disabled: boolean | null;
  disposable: boolean; roleAccount: boolean; suggestion: string | null; method: 'provider' | 'reacher' | 'dns' | 'syntax';
};
export type CheckRow = {
  id: string; email: string; suggestion: string | null; status: EmailStatus; origin: 'single' | 'bulk'; job: string; checkedBy: string; checkedAt: string;
  lead: string | null;
};
export type MoveRow = {
  id: string; leadType: string; name: string; city: string; area: string; place: string; stage: string; stageKey: string; owner: string;
  score: number | null; createdAt: string;
};
export type MoveOutcome = { id: string; name: string; outcome: 'moved' | 'skipped' | 'failed'; reason: string; carried: string[]; openUrl: string | null };
export type MoveResult = { from: string; to: string; moved: number; skipped: number; failed: number; rows: MoveOutcome[] };

export const verifyEmail = (org: string, email: string) => request<{ check: CheckRow; result: CheckResult }>(`${base(org)}/email/verify`, { method: 'POST', body: { email } });
export const startBulk = (org: string, fileName: string, data: string) =>
  request<{ job: Job; count: number }>(`${base(org)}/email/bulk`, { method: 'POST', body: { fileName, data, url: '/email-verifier' } });
export const listChecks = (org: string, qs: string, signal?: AbortSignal) => request<{ rows: CheckRow[]; total: number }>(`${base(org)}/email/checks${qs}`, { signal });
export const runningChecks = (org: string) => request<{ jobs: Job[]; total: number }>(`${base(org)}/email/running`);
export const emailStatuses = (org: string, emails: string[]) =>
  request<{ statuses: Record<string, EmailStatus> }>(`${base(org)}/email/statuses`, { method: 'POST', body: { emails } }).then((r) => r.statuses);
/** `qs` carries `from` (see `queryString(q, { from })`). */
export const listMovable = (org: string, qs: string, signal?: AbortSignal) => request<{ rows: MoveRow[]; total: number }>(`${base(org)}/move/leads${qs}`, { signal });
export const moveLeads = (org: string, body: { from: string; to: string; leadIds: string[]; reason: string }) =>
  request<MoveResult>(`${base(org)}/move/run`, { method: 'POST', body });

/** What leads pick from a list: the options offered now, and the values leads hold with how many hold each. */
export type Choice = {
  id: string; label: string; list: string | null; options: { value: string; label: string }[];
  held: { value: string; label: string; leads: number; offered: boolean }[];
};
export type Choices = { fields: Choice[]; canManage: boolean };
export const choicesPath = (org: string) => `${crmPath(org)}/choices`;
/** Changes `from` to `to` on every lead that has it, in the background. */
export const replaceChoice = (org: string, body: { field: string; from: string; to: string }) =>
  request<Job>(`${choicesPath(org)}/replace`, { method: 'POST', body });

/** The verifier's status as the badge's ("valid" shows as Verified). */
export const asBadge = (s: CheckResult['status']): EmailStatus => (s === 'valid' ? 'verified' : s);

/** The email column of a CSV: the first header that looks like "email" / "e-mail"; the addresses under it. */
export function emailsFromCsv(text: string): { emails: string[]; error: string | null } {
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  const col = header.findIndex((h) => /e-?mail/i.test(h));
  if (col < 0) return { emails: [], error: 'No email column found. Name a column "email".' };
  const emails = [...new Set(rows.slice(1).map((r) => (r[col] ?? '').trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) return { emails, error: 'The email column is empty.' };
  if (emails.length > MAX_BULK) return { emails: [], error: `Check at most ${MAX_BULK} emails at a time.` };
  return { emails, error: null };
}

/** A file's bytes as base64 (no data: prefix). */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

/** A file's text (FileReader works in every browser and in tests). */
export function fileText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsText(file);
  });
}
