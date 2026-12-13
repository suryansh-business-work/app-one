/** The lead-quality API (`/api/o/:org/crm/quality/…` and `/leads/:id/quality/…`) and the shapes it answers with. */
import { ApiError, request } from '@dashapp/platform-ui';
import { crmPath, type Evidence, type Issue, type QualityConfig, type Score } from '../api.ts';

export type { Evidence, Issue, QualityConfig, Score };

const enc = encodeURIComponent;
const send = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) => request<T>(path, { method, body });

// ---- The scoring model ----

export type ModelStatus = 'draft' | 'published' | 'archived';
export type QualityModel = {
  id: string;
  leadType: string;
  version: number;
  status: ModelStatus;
  changeNote: string | null;
  revision: number;
  config: QualityConfig;
  createdBy: string | null;
  updatedBy: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  createdAt?: string | null;
  archivedAt?: string | null;
  weightageTotal: number;
};
export type Limits = { criteria: number; subCriteria: number; bands: number; name: number; guidance: number; note: number };
export type QualitySettingsAnswer = {
  published: QualityModel;
  draft: QualityModel | null;
  versions: QualityModel[];
  autoChecks: string[];
  thresholdChecks: string[];
  limits: Limits;
  canManage: boolean;
};
export type QualityEvent = {
  id: string;
  kind: 'score' | 'evidence' | 'config-draft' | 'config-publish' | 'config-discard';
  lead: string | null;
  trigger: string | null;
  via: 'manual' | 'mcp' | 'system' | 'ai';
  by: string;
  at: string | null;
  version: number | null;
  note: string | null;
  scoreBefore: number | null;
  scoreAfter: number | null;
  delta: number | null;
  classification: string | null;
  qualification: string | null;
  items: string[] | null;
  detail: unknown;
};
export type PublishAnswer = { published: QualityModel; recalculationJobId: string | null; total: number; rescored: number };

export const MODEL = 'model';
export const modelPath = (org: string) => `${crmPath(org)}/quality/${MODEL}`;
export const changesPath = (org: string, limit = 100) => `${modelPath(org)}/changes?limit=${limit}`;
export const validate = (org: string, config: QualityConfig, mode: 'draft' | 'publish') =>
  send<{ issues: Issue[]; total: number; config: QualityConfig }>(`${crmPath(org)}/quality/validate`, 'POST', { config, mode });
export const saveDraft = (org: string, payload: { config: QualityConfig; revision?: number; changeNote: string }) =>
  send<{ draft: QualityModel }>(`${modelPath(org)}/draft`, 'PUT', payload);
export const discardDraft = (org: string) => send<{ discarded: number }>(`${modelPath(org)}/draft`, 'DELETE');
export const publishModel = (org: string, payload: { revision?: number; changeNote?: string }) => send<PublishAnswer>(`${modelPath(org)}/publish`, 'POST', payload);
export const draftFromVersion = (org: string, version: number) =>
  send<{ draft: QualityModel; from: number }>(`${modelPath(org)}/versions/${version}/draft`, 'POST', {});

// ---- One lead ----

export type Provenance = {
  status: Evidence;
  note: string;
  evidence?: string;
  source: string;
  sources?: string[];
  notes?: string;
  by: string;
  at: string;
  auto: boolean;
  via?: string;
  provider?: string;
  method?: string;
  confidence?: string;
  observed?: unknown;
  expiresAt?: string | null;
  engineVersion?: string;
  configVersion?: number;
  conflict?: string | null;
};
export type ItemRow = {
  key: string;
  criterion: string;
  name: string;
  points: number;
  earned: number;
  status: Evidence;
  mandatory: boolean;
  autoCheck: string;
  threshold: number | null;
  guidance: string;
  evidence: Provenance | null;
};
export type Diagnostic = { code: string; provider: string; check: string; item: string; message: string; api: boolean; at: string };
export type Finding = { kind: string; label: string; detail?: string; rating?: number | null; reviews?: number | null; followers?: number | null; lastPostAt?: string | null; url?: string; provider?: string };
export type LeadQuality = {
  leadId: string;
  leadName: string;
  scored: boolean;
  recorded: boolean;
  result: Score;
  current: Score;
  items: ItemRow[];
  evidence: Record<string, Provenance>;
  scoredVersion: number | null;
  publishedVersion: number;
  stale: boolean;
  scoredAt: string | null;
  origin: string;
  candidate: string | null;
  completenessPct: number;
  diagnostics: { api: Diagnostic[]; evidence: Diagnostic[] };
  findings: Finding[];
  intelCheckedAt: string | null;
  config: QualityConfig;
  canManage?: boolean;
};
export type Scored = { score: Score; evidence: Record<string, Provenance>; diagnostics: Diagnostic[]; skipped: string[]; conflicts: string[]; before: number | null };
export type ItemChange = { key: string; name: string; before: Evidence | null; after: Evidence | null; earnedBefore: number | null; earnedAfter: number | null };
export type LeadPreview = {
  leadId: string;
  name: string;
  before: number | null;
  after: number;
  delta: number | null;
  qualificationBefore: string | null;
  qualificationAfter: string;
  classificationBefore: string | null;
  classificationAfter: string;
  changes: ItemChange[];
  model: { version: number; draft: boolean };
  saved: false;
};
export type Decision = { key: string; status: Evidence; evidence: string; source: string; notes: string };
export type Started = { jobId: string | null; total: number };

export const qualityPath = (org: string, id: string) => `${crmPath(org)}/leads/${enc(id)}/quality`;
export const historyPath = (org: string, id: string, limit = 200) => `${qualityPath(org, id)}/history?limit=${limit}`;
export const recalculate = (org: string, id: string, payload: { external?: boolean; deep?: boolean } = {}) => send<Scored>(`${qualityPath(org, id)}/recalculate`, 'POST', payload);
export const reverify = (org: string, id: string, deep: boolean) => send<Started>(`${qualityPath(org, id)}/reverify`, 'POST', { deep });
export const previewLead = (org: string, id: string, useDraft: boolean) => send<LeadPreview>(`${qualityPath(org, id)}/preview`, 'POST', { useDraft });
export const decide = (org: string, id: string, decisions: Decision[]) => send<Scored>(`${qualityPath(org, id)}/evidence`, 'POST', { decisions });

// ---- Analytics ----

export type Overview = {
  total: number;
  scored: number;
  averageScore: number | null;
  qualified: number;
  notQualified: number;
  pendingVerification: number;
  failedGateLeads: number;
  pendingItems: number;
  qualifiedRate: number | null;
  distribution: Array<{ key: string; count: number }>;
  classifications: Array<{ label: string; count: number }>;
};
export type Analytics = {
  generatedAt: string;
  leadType: string | null;
  totals: Overview;
  byType: Array<Overview & { leadType: string; label: string }>;
  distribution: Array<{ key: string; count: number }>;
  classifications: Array<{ label: string; count: number }>;
  topLeads: Array<{ id: string; name: string; leadType: string; leadTypeLabel: string; city: string; score: number | null; classification: string; qualification: string }>;
  cities: Array<{ city: string; leads: number; averageScore: number | null; qualified: number; qualifiedRate: number | null }>;
  trend: Array<{ week: string; leads: number; averageScore: number | null }>;
  conversion: Array<{ label: string; leads: number; won: number; ratePct: number | null; conversionRate: number | null }>;
  origins: Array<{ origin: 'research' | 'manual'; leads: number; averageScore: number | null; qualified: number; qualifiedRate: number | null }>;
  missingEvidence: Array<{ criterion: string; leadType: string; leadTypeLabel: string; leads: number }>;
  duplicateLeads: number;
  researchQueue: Array<{ status: string; count: number; averageScore: number | null }>;
  empty: boolean;
};
export const analyticsPath = (org: string, leadType: string) => `${crmPath(org)}/quality/analytics${leadType ? `?leadType=${enc(leadType)}` : ''}`;

// ---- Errors ----

/** The rules' issues a refusal carried (`issues`), for the form to show next to its fields. */
export function issuesOf(err: unknown): Issue[] {
  if (err instanceof ApiError && err.body && typeof err.body === 'object' && Array.isArray((err.body as { issues?: unknown }).issues)) {
    return (err.body as { issues: Issue[] }).issues;
  }
  return [];
}

/** The evidence rules' problems a refusal carried (`problems`). */
export function problemsOf(err: unknown): string[] {
  if (err instanceof ApiError && err.body && typeof err.body === 'object' && Array.isArray((err.body as { problems?: unknown }).problems)) {
    return (err.body as { problems: string[] }).problems;
  }
  return [];
}

export const isConflict = (err: unknown): boolean => err instanceof ApiError && err.status === 409;
