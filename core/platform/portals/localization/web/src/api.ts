/** The Localization portal's own API (`/api/o/:org/l10n`) and the shapes it answers with. */
import { ApiError, errorMessage, msg, orgApi, request, uiLanguage, withQuery, type Job, type Tone, type Translated } from '@dashapp/platform-ui';

export type Language = { code: string; name: string; nativeName: string; rtl: boolean };
export type State = 'missing' | 'review' | 'outdated' | 'approved';
export type Coverage = Record<State | 'total', number>;
export type OrgLanguage = Language & { on: boolean; people: number; coverage?: Coverage };
export type PortalTexts = { id: string; name: string; texts: number; on: boolean; coverage: Record<string, Coverage> | null };
export type Overview = {
  default: string;
  autoPublish: boolean;
  autoTranslate: boolean;
  chosenPortals: string[];
  version: number;
  unpublished: boolean;
  languages: OrgLanguage[];
  portals: PortalTexts[];
  known: Language[];
  manages: boolean;
};

export type Translation = {
  locale: string; text: string; place: string; value: Translated; live: Translated | null; said: string;
  state: State; origin: 'person' | 'ai' | 'import' | 'rename'; version: number; updatedBy: string; updatedAt: string;
};
export type TextRow = {
  id: string; text: string; one: string | null; wording: string | null; portals: string[]; kinds: string[];
  state: State; places: number; translation: Translation | null;
};
export type TextPage = { items: TextRow[]; total: number; page: number; pageSize: number; counts: Coverage };
export type Term = { term: string; keep: boolean; translation: string };
export type TextDetail = {
  id: string; text: string; one: string | null; wording: string; names: string[];
  places: Array<{ portal: string; portalName: string; place: string; kind: string }>;
  translations: Translation[]; glossary: Term[];
};
export type HistoryLine = { id: string; locale: string; place: string; action: string; value: Translated | null; was: Translated | null; by: string; at: string | null };
export type RenameInput = { from: string; to: string; fromMany: string; toMany: string; portal: string };
export type RenamePreview = { fromMany: string; toMany: string; items: Array<{ id: string; now: string; then: string; portals: string[] }> };
export type ImportRow = { id?: string; english?: string; value: Translated };
export type ImportResult = { saved: number; same: number; failed: Array<{ row: number; error: string }> };

/** The texts every portal shows (the shared screens). */
export const SHARED = 'shared';
/** English: the source, and the organization's own wording. */
export const SOURCE = 'en';

const base = (org: string) => `${orgApi(org)}/l10n`;
const query = (values: Record<string, string>) => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '')).toString();

export const languagesPath = (org: string) => `${base(org)}/languages`;
export const textPath = (org: string, id: string) => `${base(org)}/texts/${encodeURIComponent(id)}`;
export const historyPath = (org: string, id: string) => `${textPath(org, id)}/history`;

export type Choice = Pick<Overview, 'default' | 'autoPublish' | 'autoTranslate'> & { portals: string[]; languages: Array<Language & { on: boolean }> };
export const saveLanguages = (org: string, choice: Choice, version: number) =>
  request<Overview>(languagesPath(org), { method: 'PUT', body: { ...choice, version } });

export type TextQuery = { language: string; portal: string; state: string; kind: string; q: string };
export const readTexts = (org: string, wanted: TextQuery, page: number, pageSize: number, signal: AbortSignal) =>
  request<TextPage>(withQuery(`${base(org)}/texts`, query({ ...wanted, page: String(page), pageSize: String(pageSize) })), { signal });
export const exportPath = (org: string, wanted: TextQuery, format: 'csv' | 'json') => withQuery(`${base(org)}/export`, query({ ...wanted, format }));

export type SaveText = { value: Translated; place: string; approve: boolean; version: number };
export const saveText = (org: string, id: string, language: string, body: SaveText) =>
  request<{ translation: Translation; warnings: string[] }>(`${textPath(org, id)}/${encodeURIComponent(language)}`, { method: 'PUT', body });
export const removeText = (org: string, id: string, language: string, place: string) =>
  request<void>(withQuery(`${textPath(org, id)}/${encodeURIComponent(language)}`, query({ place })), { method: 'DELETE' });

export const reviewTexts = (org: string, body: { language: string; ids?: string[]; allOf?: string; approve: boolean }) =>
  request<{ changed: number }>(`${base(org)}/texts/review`, { method: 'POST', body });
export const translateTexts = (org: string, body: { language: string; portal?: string; ids?: string[]; outdated?: boolean }) =>
  request<Job>(`${base(org)}/translate`, { method: 'POST', body });
export const previewRename = (org: string, body: RenameInput) => request<RenamePreview>(`${base(org)}/rename/preview`, { method: 'POST', body });
export const rename = (org: string, body: RenameInput & { ids: string[] }) => request<{ changed: number }>(`${base(org)}/rename`, { method: 'POST', body });
export const importTexts = (org: string, body: { language: string; rows: ImportRow[]; approve: boolean }) =>
  request<ImportResult>(`${base(org)}/import`, { method: 'POST', body });
export const publishTexts = (org: string, note = '') =>
  request<{ portals: number; languages: string[]; texts: number }>(`${base(org)}/publish`, { method: 'POST', body: { note } });

export const STATES: Readonly<Record<State, { label: string; tone: Tone }>> = {
  missing: { label: msg('Missing'), tone: 'neutral' },
  review: { label: msg('Needs review'), tone: 'warn' },
  outdated: { label: msg('Outdated'), tone: 'bad' },
  approved: { label: msg('Approved'), tone: 'good' },
};

/** What a text is on the screen. */
export const KINDS: Readonly<Record<string, string>> = {
  menu: msg('Menu'), module: msg('List or page'), field: msg('Field'), help: msg('Help text'), option: msg('Choice of a field'),
  figure: msg('Figure'), chart: msg('Chart'), list: msg('Option list'), screen: msg('On the screen'), message: msg('Message'),
};

/** "Hindi (हिन्दी)" */
export const languageName = (l: Pick<Language, 'name' | 'nativeName'>): string => (l.nativeName && l.nativeName !== l.name ? `${l.name} (${l.nativeName})` : l.name);

/** The languages texts are translated into. */
export const targets = (all: readonly OrgLanguage[]): OrgLanguage[] => all.filter((l) => l.code !== SOURCE);

/** The language a page opens with: the one asked for, else the person's own, the default, or the first. */
export function pickLanguage(o: Pick<Overview, 'languages' | 'default'>, wanted: string | null, own = uiLanguage()?.code): string | null {
  const codes = targets(o.languages).map((l) => l.code);
  return [wanted, own, o.default].find((c) => c && codes.includes(c)) ?? codes[0] ?? null;
}

/** The plural forms a language tells apart ("one", "other"), the general one last. */
export function pluralForms(code: string): string[] {
  const all = new Intl.PluralRules(code).resolvedOptions().pluralCategories as string[];
  return ['zero', 'one', 'two', 'few', 'many', 'other'].filter((f) => all.includes(f));
}

/** How a translation reads in general. */
export const reads = (value: Translated | null): string => (value === null ? '' : typeof value === 'string' ? value : value.other!);
export const share = (c: Coverage): number => (c.total === 0 ? 1 : c.approved / c.total);

/** What was wrong: the messages of the fields, else the general one. */
export function explain(error: unknown): string {
  const fields = error instanceof ApiError ? Object.values(error.fields) : [];
  return fields.length > 0 ? fields.join(' ') : errorMessage(error);
}
