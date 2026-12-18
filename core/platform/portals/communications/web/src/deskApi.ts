/** The logs, dashboards, sending rules and ready-made templates (server/src/desk.rs) and the shapes they answer with. */
import { moduleListQuery, orgApi, recordApi, request, withQuery, type PortalRecord, type TableQuery } from '@dashapp/platform-ui';
import type { Variable } from './api.ts';

const enc = encodeURIComponent;

// ---- Logs ----

export type LogPage = { items: PortalRecord[]; total: number; page: number; pageSize: number; counts: Record<string, number> };
/** What a log page always asks for: filter fields, exact texts and the window it was logged in. */
export type LogScope = { filters: Record<string, string>; exact: Record<string, string>; from: string; to: string };

export function logPath(org: string, module: string, scope: LogScope, query: TableQuery): string {
  const params = new URLSearchParams(moduleListQuery(query));
  for (const [k, v] of Object.entries(scope.filters)) if (v) params.set(`f.${k}`, v);
  for (const [k, v] of Object.entries(scope.exact)) if (v) params.set(`eq.${k}`, v);
  if (scope.from) params.set('from', scope.from);
  if (scope.to) params.set('to', scope.to);
  return withQuery(`${orgApi(org)}/logs/${enc(module)}`, params.toString());
}

export type DeleteAnswer = { deleted: number; kept: number; remaining: number };
export const deleteRows = (org: string, module: string, body: { ids?: string[]; before?: string; channel?: string }) =>
  request<DeleteAnswer>(`${orgApi(org)}/logs/${enc(module)}/delete`, { method: 'POST', body });

export type RetryAnswer = { queued: number; held: number; refused: number; items: Array<{ id: string; status: string; reason: string }> };
export const retryMessages = (org: string, ids: string[]) => request<RetryAnswer>(`${orgApi(org)}/messages/retry`, { method: 'POST', body: { ids } });

export type Step = { state: string; label: string; at: string | null; detail: string };
export type Advice = { code: string; title: string; advice: string };
export type Delivery = { timeline: Step[]; failure: Advice | null; retryBlock: string | null; message: PortalRecord };
export const deliveryPath = (org: string, id: string) => `${orgApi(org)}/messages/${enc(id)}/delivery`;

// ---- Dashboards ----

export type Health = { channel: string; name: string; kind: 'stuck' | 'failing'; count: number; since: string | null; reason: string; advice: string };
export type Counts = { total: number; sent: number; delivered: number; read: number; failed: number; skipped: number; waiting: number; cost: number };
export type Keyed = Counts & { key: string };
export type Traffic = {
  channel: string;
  from: string;
  to: string;
  days: number;
  totals: Counts;
  previous: Counts;
  daily: Array<Counts & { date: string }>;
  channels: Keyed[];
  categories: Keyed[];
  templates: Keyed[];
  failures: Array<Advice & { count: number }>;
  targets: Array<{ channel: string; goal: number; sent: number }>;
  others: Record<'slack' | 'otp' | 'calls', { total: number; failed: number }> | null;
  alerts: Health[];
};
export const trafficPath = (org: string, channel: string, from: string, to: string) =>
  `${orgApi(org)}/traffic?channel=${enc(channel)}&from=${enc(from)}&to=${enc(to)}`;

// ---- Sending rules ----

export type Rules = {
  paused?: boolean;
  pauseReason?: string;
  dailyCap?: number;
  personWeeklyCap?: number;
  monthlyTarget?: number;
  rateMarketing?: number;
  rateUtility?: number;
  rateAuthentication?: number;
  rateService?: number;
};
export type ChannelRules = { channel: string; name: string; version: number; updatedBy: string | null; updatedAt: string | null; rules: Rules; held: number; sentToday: number };
export const rulesPath = (org: string) => `${orgApi(org)}/sending-rules`;
export const saveRules = (org: string, channel: string, version: number, rules: Rules) =>
  request<{ items: ChannelRules[]; released: number }>(`${rulesPath(org)}/${enc(channel)}`, { method: 'PUT', body: { version, rules } });

// ---- Ready-made templates, fragments, the AI writer, test messages ----

export type Starter = { name: string; channel: string; category: string; description: string; id: string | null; changed: boolean };
export type Library = { items: Starter[]; fragment: { key: string; id: string | null; changed: boolean } };
export const libraryPath = (org: string) => `${orgApi(org)}/library`;
export const installStarters = (org: string, names: string[]) => request<{ added: string[] }>(libraryPath(org), { method: 'POST', body: { names } });
export const resetToOriginal = (org: string, kind: 'templates' | 'fragments', id: string) =>
  request<PortalRecord>(`${libraryPath(org)}/${kind}/${enc(id)}/reset`, { method: 'POST', body: {} });
export const connectFragment = (org: string, id: string, templates: string[]) =>
  request<{ added: string[]; removed: string[]; failed: string[] }>(`${libraryPath(org)}/fragments/${enc(id)}/connect`, { method: 'POST', body: { templates } });
export const draftEmail = (org: string, body: { instruction: string; category: string; subject: string; body: string }) =>
  request<{ subject: string; body: string; variables: Variable[] }>(`${libraryPath(org)}/draft`, { method: 'POST', body });
export const sendTestMessage = (org: string, id: string, body: { to: string; vars: Record<string, string> }) =>
  request<{ record: PortalRecord }>(`${libraryPath(org)}/templates/${enc(id)}/test-message`, { method: 'POST', body });

/** Removes a template or fragment (the engine checks the version it was read at). */
export const removeRecord = (org: string, module: string, record: PortalRecord) =>
  request<void>(withQuery(recordApi(org, module, record.id), `version=${record.version}`), { method: 'DELETE' });
