/**
 * The Website portal's API: the engine's module API for plain records, and the portal's own routes
 * (`/api/o/<org>/careers/...`, `/documents/...`, `/sites/...`, `/navigation/...`) for what needs its rules.
 */
import { listQuery, moduleApi, orgApi, recordApi, request, withQuery, type PortalRecord } from '@dashapp/platform-ui';

export type Rec = PortalRecord;
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export const siteApi = (org: string, path: string) => `${orgApi(org)}/${path}`;
export const get = <T>(org: string, path: string) => request<T>(siteApi(org, path));
export const post = <T>(org: string, path: string, body?: unknown) => request<T>(siteApi(org, path), { method: 'POST', body: body ?? {} });
export const put = <T>(org: string, path: string, body: unknown) => request<T>(siteApi(org, path), { method: 'PUT', body });

/** A module's records (first 200), for lists the portal's pages draw themselves. */
export const listPath = (org: string, module: string, filters: Record<string, string> = {}, q = '') =>
  withQuery(moduleApi(org, module), listQuery({ q, filters, pageSize: 200, sort: { field: 'createdAt', dir: 'desc' } }));
export const createRecord = (org: string, module: string, values: Record<string, unknown>) =>
  request<Rec>(moduleApi(org, module), { method: 'POST', body: { values } });
export const updateRecord = (org: string, module: string, rec: Rec, values: Record<string, unknown>) =>
  request<Rec>(recordApi(org, module, rec.id), { method: 'PUT', body: { values: { ...rec.values, ...values }, version: rec.version } });
export const deleteRecord = (org: string, module: string, rec: Rec) =>
  request<null>(withQuery(recordApi(org, module, rec.id), `version=${rec.version}`), { method: 'DELETE' });

// ---- Careers ----

export type JobStatus = 'draft' | 'open' | 'closed' | 'expired';
export type CareerSettings = {
  hrEmail: string; hrName: string; hrPhone: string; countryCode: string; defaultExpiryDays: number;
  showClosedJobs: boolean; showApplicantCount: boolean; requirePhone: boolean; requireResume: boolean; notifyHr: boolean;
};
export type JobRow = { job: Rec; status: JobStatus; applications: number; applicants: number; newApplications: number; hrEmail: string };
export type JobList = { rows: JobRow[]; settings: CareerSettings };
export type SettingsAnswer = { settings: CareerSettings; record: Rec | null };

// ---- Designs ----

export type DesignKind = 'pages' | 'fragments';
export type Draft = { blocks: string; html: string; css: string; js: string };
export type Published = { html: string; css: string; js: string; version: number; publishedAt: string; publishedBy: string };
export type VersionInfo = { version: number; publishedAt: string; publishedBy: string };
export type PlacedComponent = { id: string; key: string; name: string; html: string; css: string };
export type DesignDocument = {
  record: Rec;
  draft: Draft;
  published: Published | null;
  updatedAt: string | null;
  versions: VersionInfo[];
  site: { css: string; fontsHref: string | null; fontUrls: string[] };
  components: PlacedComponent[];
  canEditCode: boolean;
};
export const documentPath = (kind: DesignKind, id: string) => `documents/${kind}/${encodeURIComponent(id)}`;

// ---- Sites ----

export type Token = { name: string; value: string; group: string };
export type Font = { family: string; source: 'google' | 'custom'; weights: number[]; italic: boolean; role: string; fallback: string; url: string };
export type Design = { tokens: Token[]; fonts: Font[]; fontUrls: string[]; baseCss: string };
export type SiteCode = { headHtml: string; bodyEndHtml: string; css: string; js: string };
export type Revision = { revision: number; section: 'design' | 'code'; restoredFrom: number | null; savedBy: string; savedAt: string };
export type SiteDesign = { design: Design; code: SiteCode; fontsHref: string | null; css: string; revisions: Revision[]; canEdit: boolean };

/** A text value of a record ('' when missing). */
export const txt = (rec: Rec | null | undefined, key: string): string => {
  const v = rec?.values[key];
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
};
export const bool = (rec: Rec | null | undefined, key: string): boolean => rec?.values[key] === true;
export const num = (rec: Rec | null | undefined, key: string): number | null => {
  const v = rec?.values[key];
  return typeof v === 'number' ? v : null;
};
