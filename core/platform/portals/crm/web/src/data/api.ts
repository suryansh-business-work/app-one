/**
 * CRM data catalogues: AI call prompts (the `call-scripts` module), the services offered catalogue and managed option
 * lists (`/api/o/:org/crm/call-prompts…`, `/services-offered…`, `/option-lists…`), their shapes and the rules the
 * forms share with the server. Duncit's `api/call.gql.ts` (the prompt part), `api/data.gql.ts`,
 * `@duncit/forms/schemas/call-prompt` and `@duncit/utils` (crm-service-targets, crm-managed-options).
 */
import { moduleApi, recordApi, request, withQuery, type TablePage, type TableQuery } from '@dashapp/platform-ui';

const enc = encodeURIComponent;
const crm = (org: string) => `/api/o/${enc(org)}/crm`;

// ---- Call prompts (static content) ----

export const PROMPTS_MODULE = 'call-scripts';
export const CALL_PROMPT_LIMITS = { nameMin: 2, nameMax: 80, descriptionMax: 200, contextMin: 10, contextMax: 5000 } as const;

/** The languages a prompt can target (Duncit's `CALL_PROMPT_LANGUAGES`, the module's option values). */
export const CALL_PROMPT_LANGUAGES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'hi-in', label: 'Hindi' },
  { value: 'en-in', label: 'English (India)' },
  { value: 'bn-in', label: 'Bengali' },
  { value: 'ta-in', label: 'Tamil' },
  { value: 'te-in', label: 'Telugu' },
  { value: 'mr-in', label: 'Marathi' },
];
export const languageLabel = (value: string) => CALL_PROMPT_LANGUAGES.find((l) => l.value === value.toLowerCase())?.label ?? value;

export type CallPrompt = {
  id: string; version: number; name: string; description: string; language: string; audience: string; script: string; active: boolean;
  createdBy: string; createdAt: string; updatedAt: string;
};

export type CallPromptValues = { name: string; description: string; language: string; audience: string; script: string; active: boolean };

export const callPromptDefaults: CallPromptValues = { name: '', description: '', language: 'auto', audience: 'any', script: '', active: true };

/** Duncit's `makeCallPromptSchema`, message for message. */
export function callPromptErrors(v: CallPromptValues): Partial<Record<keyof CallPromptValues, string>> {
  const out: Partial<Record<keyof CallPromptValues, string>> = {};
  const L = CALL_PROMPT_LIMITS;
  const name = v.name.trim();
  if (name.length < L.nameMin) out.name = 'Name must be at least 2 characters';
  else if (name.length > L.nameMax) out.name = 'Keep the name under 80 characters';
  if (v.description.trim().length > L.descriptionMax) out.description = 'Keep the description under 200 characters';
  if (!v.language) out.language = 'Select a language';
  const context = v.script.trim();
  if (context.length < L.contextMin) out.script = 'Add at least 10 characters of context';
  else if (context.length > L.contextMax) out.script = 'Context is too long (max 5000 characters)';
  return out;
}

export const listCallPrompts = (org: string, query: TableQuery, signal?: AbortSignal) =>
  request<TablePage<CallPrompt>>(`${crm(org)}/call-prompts/table`, { method: 'POST', body: query, signal });

const promptValues = (v: CallPromptValues) => ({
  name: v.name.trim(), description: v.description.trim(), language: v.language, audience: v.audience, script: v.script.trim(), active: v.active,
});

export const createCallPrompt = (org: string, v: CallPromptValues) =>
  request<unknown>(moduleApi(org, PROMPTS_MODULE), { method: 'POST', body: { values: promptValues(v) } });
export const updateCallPrompt = (org: string, p: Pick<CallPrompt, 'id' | 'version'>, v: CallPromptValues) =>
  request<unknown>(recordApi(org, PROMPTS_MODULE, p.id), { method: 'PUT', body: { values: promptValues(v), version: p.version } });
export const deleteCallPrompt = (org: string, p: Pick<CallPrompt, 'id' | 'version'>) =>
  request<null>(withQuery(recordApi(org, PROMPTS_MODULE, p.id), `version=${p.version}`), { method: 'DELETE' });

// ---- Services offered ----

export type LeadType = { value: string; label: string };

export type ServiceRow = {
  id: string; version: number; title: string; slug: string; group: string; subGroup: string; appliesTo: string[];
  active: boolean; sortOrder: number; createdAt: string; updatedAt: string;
  [flag: `for_${string}`]: boolean;
};

export type ServiceGroups = { groups: Array<{ group: string; subGroups: string[] }>; leadTypes: LeadType[] };

export type ServiceDraft = { group: string; subGroup: string; titles: string[]; appliesTo: string[] };

export const listServices = (org: string, query: TableQuery, signal?: AbortSignal) =>
  request<TablePage<ServiceRow>>(`${crm(org)}/services-offered/table`, { method: 'POST', body: query, signal });
export const serviceGroups = (org: string) => request<ServiceGroups>(`${crm(org)}/services-offered/groups`);
export const createServices = (org: string, d: ServiceDraft) =>
  request<{ created: ServiceRow[]; skipped: number }>(`${crm(org)}/services-offered`, {
    method: 'POST', body: { group: d.group.trim(), subGroup: d.subGroup.trim(), titles: d.titles, appliesTo: d.appliesTo },
  });
export const updateService = (org: string, id: string, change: { title?: string; active?: boolean; appliesTo?: string[]; sortOrder?: number }) =>
  request<ServiceRow>(`${crm(org)}/services-offered/${enc(id)}`, { method: 'PUT', body: change });
export const deleteService = (org: string, id: string) => request<null>(`${crm(org)}/services-offered/${enc(id)}`, { method: 'DELETE' });
/** The active titles a lead form of this type offers (the lead form's "services" picker). */
export const serviceTitlesFor = (org: string, leadType: string, group?: string) =>
  request<{ titles: string[] }>(withQuery(`${crm(org)}/services-offered/titles/${enc(leadType)}`, group ? `group=${enc(group)}` : ''));

/** `crmNormalizeServiceTitles`: trimmed, blanks dropped, each title once by slug (the first one wins). */
export function normalizeTitles(titles: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of titles) {
    const t = raw.trim();
    const key = slugify(t);
    if (!t || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** "Sound & Lighting!" becomes "sound-lighting", as the server keys duplicates. */
export const slugify = (title: string) =>
  title.trim().toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

/** `crmServiceTargetLabelKeys`: the lead types a row applies to as labels; every type collapses to "All lead types". */
export function targetLabels(appliesTo: readonly string[], types: readonly LeadType[]): string[] {
  const on = types.filter((t) => appliesTo.includes(t.value));
  if (types.length > 0 && on.length === types.length) return ['All lead types'];
  return on.map((t) => t.label);
}

// ---- Managed option lists ----

export type OptionList = {
  id: string; version: number; key: string; name: string; itemName: string; description: string; count?: number; activeCount?: number;
  createdAt: string; updatedAt: string;
};
export type ManagedOption = { id: string; version: number; list: string; name: string; sortOrder: number; active: boolean; createdAt: string; updatedAt: string };
export type NewOptionList = { name: string; key?: string; itemName: string; description: string; starter: string[] };

const lists = (org: string) => `${crm(org)}/option-lists`;
const listPath = (org: string, key: string) => `${lists(org)}/${enc(key)}`;

export const listOptionLists = (org: string) => request<{ items: OptionList[] }>(lists(org));
export const createOptionList = (org: string, l: NewOptionList) => request<OptionList>(lists(org), { method: 'POST', body: l });
export const updateOptionList = (org: string, key: string, change: Partial<Pick<OptionList, 'name' | 'itemName' | 'description'>>) =>
  request<OptionList>(listPath(org, key), { method: 'PUT', body: change });
export const deleteOptionList = (org: string, key: string) => request<null>(listPath(org, key), { method: 'DELETE' });
export const listOptions = (org: string, key: string) => request<{ items: ManagedOption[] }>(`${listPath(org, key)}/values?inactive=1`);
export const optionNames = (org: string, key: string) => request<{ names: string[] }>(`${listPath(org, key)}/names`);
export const createOption = (org: string, key: string, v: { name: string; sortOrder: number; active: boolean }) =>
  request<ManagedOption>(`${listPath(org, key)}/values`, { method: 'POST', body: v });
export const updateOption = (org: string, key: string, id: string, v: Partial<{ name: string; sortOrder: number; active: boolean }>) =>
  request<ManagedOption>(`${listPath(org, key)}/values/${enc(id)}`, { method: 'PUT', body: v });
export const deleteOption = (org: string, key: string, id: string) => request<null>(`${listPath(org, key)}/values/${enc(id)}`, { method: 'DELETE' });

/** `crmSortManagedOptions`: by place in the list, then by name. */
export const sortOptions = <T extends { name: string; sortOrder: number }>(rows: readonly T[]): T[] =>
  rows.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

/** `crmFilterManagedOptions`: the entries whose name contains the search, case-insensitively. */
export function filterOptions<T extends { name: string }>(rows: readonly T[], search: string): T[] {
  const q = search.trim().toLowerCase();
  return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows.slice();
}

/** `crmNextManagedOrder`: a new entry goes after the last one (0 for an empty list). */
export const nextOrder = (rows: readonly { sortOrder: number }[]): number => (rows.length ? Math.max(...rows.map((r) => r.sortOrder)) + 1 : 0);

/** A typed place: blank is 0; anything but a whole number from 0 is refused (`optionOrderInvalid`). */
export function parseOrder(text: string): number | null {
  const t = text.trim();
  if (!t) return 0;
  return /^\d+$/.test(t) ? Number(t) : null;
}
