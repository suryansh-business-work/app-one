/** The audience (`/crm/audience/…`) and broadcasts with a sending plan (`/crm/broadcasts/{id}/…`, `/crm/broadcast-safety`). */
import { request, type FilterFieldDef, type FilterTree, type PortalRecord } from '@dashapp/platform-ui';
import { crmPath } from '../../api.ts';

export type Selector = { ids?: string[]; filter?: FilterTree | null; list?: string | null; q?: string };
export type AudienceStats = { total: number; replied: number; converted: number; optedOut: number; sendable: number };
export type FacetField = { key: string; label: string; kind: FilterFieldDef['kind']; options?: Array<{ value: string; label: string; count?: number }> };
export type Facets = { fields: FacetField[] };
export type AudienceRow = {
  id: string; name: string; phone: string | null; whatsapp: string | null; email: string | null; stage: string; stageName: string;
  city: string | null; area: string | null; leadType: string | null; tags: string[]; aiTags: string[]; leftOut: boolean; replied: boolean; createdAt: string;
};
export type AudiencePage = { items: AudienceRow[]; total: number; page: number; pageSize: number };
export type AudienceList = { id: string; name: string; description: string; kind: 'manual' | 'filter' | 'ai'; filter: FilterTree | null; count: number; sendable: number };
export type BulkEdit = { addTags?: string[]; removeTags?: string[]; addLists?: string[]; removeLists?: string[]; campaign?: '' | 'exclude' | 'include' };
export type Suggestion = { name: string; description: string; kind: 'ai'; filter: FilterTree; count: number; sendable: number };
export type Insight = { summary: string; intent: string; nextStep: string; reply: string; at: string; by: string };
export type InsightAnswer = { insight: Insight | null; aiTags: string[]; confidence: number | null; taggedAt: string | null };

export type Counters = { total: number; sent: number; pending: number; paused: number; sending: number; failed: number; skipped: number; cancelled: number; delivered: number; replied: number; optedOut: number };
export type BroadcastDetail = { broadcast: PortalRecord; state: string; actions: string[]; counters: Counters; daysLeft: number; perDay: number; allPaused: boolean };
export type BroadcastCheck = {
  matched: number; eligible: number; skipped: Record<string, number>; strangers: number; perDay: number; days: number;
  warnings: Array<'HAS_LINK' | 'NO_NAME' | 'MOSTLY_STRANGERS'>; problem: string | null; maxRecipients: number;
  samples: Array<{ lead: string; name: string | null; recipient: string; subject: string; body: string }>;
};
export type Recipient = { lead: string; recipient: string | null; status: string; error: string | null; doneAt: string | null; outcome: 'replied' | 'opted-out' | null };
export type Recipients = { items: Recipient[]; total: number; page: number; pageSize: number };
export type Policy = { dailyCap: number; hourlyCap: number; minGapSeconds: number; maxGapSeconds: number; quietStart: string; quietEnd: string; utcOffsetMinutes: number; paused: boolean; version: number };
export type Safety = { policy: Policy; autoPause: boolean; highOptOut: number; minSentForRate: number; status: { sentToday: number; sentThisHour: number; failedToday: number; pending: number; nextSendAt: string | null; quietNow: boolean } };

const a = (org: string) => `${crmPath(org)}/audience`;
const b = (org: string, id: string) => `${crmPath(org)}/broadcasts/${encodeURIComponent(id)}`;
const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body });

export const statsPath = (org: string) => `${a(org)}/stats`;
export const facetsPath = (org: string) => `${a(org)}/facets`;
export const listsPath = (org: string) => `${a(org)}/lists`;
export const tablePage = (org: string, q: Selector & { page: number; pageSize: number; sort?: string; dir?: string }, signal?: AbortSignal) =>
  request<AudiencePage>(`${a(org)}/table`, { method: 'POST', body: q, signal });
/** Every match as a CSV file's text, in the table's order. */
export const exportAudience = (org: string, q: Selector & { sort?: string; dir?: string }) => post<{ csv: string; total: number }>(`${a(org)}/export`, q);
export const countAudience = (org: string, sel: Selector, signal?: AbortSignal) =>
  request<{ count: number; sendable: number }>(`${a(org)}/count`, { method: 'POST', body: sel, signal });
export const saveList = (org: string, id: string | null, body: { name: string; description: string; kind: string; filter?: FilterTree | null }) =>
  request<AudienceList>(id ? `${listsPath(org)}/${encodeURIComponent(id)}` : listsPath(org), { method: id ? 'PUT' : 'POST', body });
export const deleteList = (org: string, id: string) => request<unknown>(`${listsPath(org)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const bulkEdit = (org: string, sel: Selector, edit: BulkEdit) => post<{ changed: number; failed: number }>(`${a(org)}/bulk`, { ...sel, edit });
export const bulkDelete = (org: string, sel: Selector) => post<{ deleted: number }>(`${a(org)}/bulk-delete`, sel);
export const cleanData = (org: string) => post<{ removedInvalid: number; removedDuplicates: number; remaining: number }>(`${a(org)}/clean`);
export const aiFilter = (org: string, ask: string) => post<{ filter: FilterTree; count: number }>(`${a(org)}/ai-filter`, { ask });
export const aiLists = (org: string) => post<{ items: Suggestion[] }>(`${a(org)}/ai-lists`);
export const insightPath = (org: string, lead: string) => `${a(org)}/insight/${encodeURIComponent(lead)}`;
export const askInsight = (org: string, lead: string) => post<Insight>(insightPath(org, lead));
export const startTagging = (org: string, sel: Selector) => post<{ id: string }>(`${a(org)}/ai-tag`, sel);

export const detailPath = (org: string, id: string) => `${b(org, id)}/detail`;
export const checkBroadcast = (org: string, id: string) => post<BroadcastCheck>(`${b(org, id)}/check`);
export const setStatus = (org: string, id: string, action: string, agree = false) => post<{ broadcast: PortalRecord; result: Record<string, unknown> }>(`${b(org, id)}/status`, { action, agree });
export const recipientsPath = (org: string, id: string, status: string, page: number) =>
  `${b(org, id)}/recipients?${new URLSearchParams({ ...(status ? { status } : {}), page: String(page), pageSize: '25' }).toString()}`;
export const setOutcome = (org: string, id: string, lead: string, outcome: string) => post<{ replied: number; optedOut: number }>(`${b(org, id)}/recipients/${encodeURIComponent(lead)}/outcome`, { outcome });
export const safetyPath = (org: string) => `${crmPath(org)}/broadcast-safety`;
export const saveSafety = (org: string, body: Omit<Policy, 'utcOffsetMinutes'> & { autoPause: boolean; utcOffsetMinutes?: number }) => request<Safety>(safetyPath(org), { method: 'PUT', body });
export const pauseAll = (org: string, on: boolean) => post<{ paused: boolean }>(`${safetyPath(org)}/pause-all`, { on });
export const writeMessage = (org: string, goal: string, channel: string) => post<{ subject: string; message: string; warnings: string[] }>(`${crmPath(org)}/broadcasts-write`, { goal, channel });

export const WARNINGS: Record<string, string> = {
  HAS_LINK: 'The message has a link. Links to strangers are often reported as spam.',
  NO_NAME: 'The message does not greet people by name. Add {{ first_name }}.',
  MOSTLY_STRANGERS: 'Most recipients never heard from you. Start with people who know you.',
};
export const STATES: Record<string, { label: string; tone: 'neutral' | 'info' | 'warn' | 'good' | 'bad' }> = {
  draft: { label: 'Draft', tone: 'neutral' }, running: { label: 'Running', tone: 'info' }, queued: { label: 'Running', tone: 'info' },
  paused: { label: 'Paused', tone: 'warn' }, done: { label: 'Done', tone: 'good' }, cancelled: { label: 'Cancelled', tone: 'bad' },
};
export const ACTION_LABEL: Record<string, string> = { start: 'Start', pause: 'Pause', resume: 'Resume', cancel: 'Cancel' };
