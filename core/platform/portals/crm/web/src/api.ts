/** The CRM portal's own API (`/api/o/:org/crm/...`) and the shapes it answers with. */
import { orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

export type Option = { value: string; label: string };

// ---- Stages ----

export type Outcome = 'open' | 'won' | 'lost';
export type Phase = 'marketing' | 'sales';
export type Stage = {
  key: string;
  name: string;
  description: string;
  exitCriteria: string;
  tone: string;
  phase: Phase;
  outcome: Outcome;
  probability: number | null;
  targetDays: number | null;
};
export type StagesAnswer = { stages: Stage[]; revision: number; counts: Record<string, number>; canManage: boolean };

// ---- Custom fields ----

export type FieldKind = 'text' | 'textarea' | 'number' | 'boolean' | 'date' | 'select';
export type CustomField = {
  key: string;
  label: string;
  kind: FieldKind;
  options: Option[];
  multi: boolean;
  placeholder: string;
  defaultValue: string;
  hint: string;
  leadTypes: string[];
  required: boolean;
  active: boolean;
};
export type FieldsAnswer = { fields: CustomField[]; revision: number; leadTypes: Option[]; canManage: boolean };

// ---- Email settings ----

export type EmailSettings = { fromName: string; replyTo: string; signature: string; footer: string };
export type EmailAnswer = { settings: EmailSettings; revision: number; variables: string[]; canManage: boolean };
export type Rendered = { subject: string; body: string; placeholders: string[]; unknown: string[]; variables: Record<string, string> };

// ---- Quality ----

export type Evidence = 'verified' | 'pending' | 'failed';
export type SubCriterion = { key: string; name: string; points: number; mandatory: boolean; autoCheck: string; threshold: number | null; guidance: string };
export type Criterion = {
  key: string;
  name: string;
  weightage: number;
  enabled: boolean;
  mandatory: boolean;
  autoCheck: string;
  threshold: number | null;
  guidance: string;
  subCriteria: SubCriterion[];
};
export type Band = { key: string; label: string; min: number; tone: string };
export type QualityConfig = { criteria: Criterion[]; minQualificationScore: number | null; bands: Band[] };
export type Model = {
  id: string;
  leadType: string;
  version: number;
  status: 'draft' | 'published' | 'archived';
  changeNote: string | null;
  revision: number;
  config: QualityConfig;
  createdBy: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
};
export type ModelsAnswer = { published: Model; draft: Model | null; versions: Model[]; autoChecks: string[]; canManage: boolean };
export type Issue = { path: string; code: string; message: string; amount: number | null };
export type Validated = { issues: Issue[]; total: number; config: QualityConfig };

export type ItemResult = { key: string; criterionKey: string; subKey: string | null; name: string; points: number; earned: number; status: Evidence; mandatory: boolean; autoCheck: string; guidance: string };
export type CriterionResult = { key: string; name: string; max: number; earned: number; status: string; mandatory: boolean; items: ItemResult[] };
export type Score = {
  score: number;
  maxScore: number;
  classification: string;
  classificationLabel: string;
  tone: string;
  qualification: 'qualified' | 'not-qualified' | 'pending-verification';
  verification: string;
  minQualificationScore: number | null;
  potentialScore: number;
  gates: Array<{ key: string; name: string; state: 'passed' | 'failed' | 'pending' }>;
  verifiedItems: number;
  pendingItems: number;
  failedItems: number;
  criteria: CriterionResult[];
};
export type EvidenceItem = { status: Evidence; note: string; source: string; by: string; at: string; auto: boolean };

// ---- One lead ----

export type Duplicate = { id: string; name: string; matched: string; value: string };
export type HistoryRow = { from: string; to: string; at: string; by: string };
export type LeadDetail = {
  lead: PortalRecord;
  stages: Stage[];
  fields: CustomField[];
  quality: { score: Score | null; evidence: Record<string, EvidenceItem>; version: number };
  history: HistoryRow[];
  reminders: PortalRecord[];
  calls: PortalRecord[];
  scripts: PortalRecord[];
  templates: PortalRecord[];
  duplicates: Duplicate[];
  emailStatus: string | null;
};

// ---- Views ----

export type Card = { id: string; version: number; updatedAt: string; values: Record<string, unknown> };
export type Column = { key: string; name: string; tone: string; outcome: Outcome; targetDays: number | null; total: number; items: Card[] };
export type PipelineAnswer = { columns: Column[]; stages: Stage[]; leadTypes: Option[] };

export type Slice = { key: string; count: number };
export type Dashboard = {
  totals: {
    total: number; open: number; won: number; lost: number; conversionRate: number | null; winRate: number | null;
    unassigned: number; highPriority: number; overdueFollowUps: number; scored: number; qualified: number; avgQualityScore: number | null;
  };
  byType: Array<{ leadType: string; label: string; total: number; open: number; won: number; lost: number; conversionRate: number | null; avgQualityScore: number | null }>;
  stages: Array<{ key: string; name: string; tone: string; outcome: Outcome; count: number }>;
  priorities: Slice[];
  sources: Slice[];
  cities: Slice[];
  qualityBands: Slice[];
  followUps: Slice[];
  ages: Slice[];
  contact: { withPhone: number; withEmail: number; withSocial: number; withWebsite: number };
  owners: Array<{ owner: string; total: number; open: number; won: number; overdue: number }>;
  trend: Array<{ day: string; total: number; won: number }>;
};

export type FunnelRow = {
  key: string; name: string; tone: string; phase: Phase; outcome: Outcome; probability: number; targetDays: number | null;
  current: number; reached: number; conversionFromPrevious: number | null; conversionFromTop: number | null; dropOff: number;
  lostHere: number; stale: number; avgDaysInStage: number | null; samples: number;
};
export type Funnel = {
  stages: FunnelRow[];
  lost: Array<{ key: string; name: string; tone: string; count: number }>;
  totals: {
    leads: number; open: number; won: number; lost: number; unstaged: number; stale: number; winRate: number | null;
    conversionRate: number | null; expectedWins: number; avgDaysToWin: number | null; winSamples: number;
  };
  bottleneck: string | null;
};
export type FunnelAnswer = { funnel: Funnel; stages: Stage[] };

export type QualityTotals = { total: number; scored: number; averageScore: number | null; qualified: number; notQualified: number; pendingVerification: number };
export type QualityAnalytics = {
  totals: QualityTotals;
  byType: Array<QualityTotals & { leadType: string; label: string; distribution: Slice[]; classifications: Array<{ label: string; count: number }> }>;
  topLeads: Array<{ id: string; name: string; city: string; leadType: string; score: number | null; classification: string; qualification: string }>;
  cities: Array<{ city: string; leads: number; averageScore: number | null; qualified: number }>;
  trend: Array<{ week: string; leads: number; averageScore: number | null }>;
  conversion: Array<{ label: string; leads: number; won: number; conversionRate: number | null }>;
  missingEvidence: Array<{ criterion: string; leads: number }>;
  duplicateLeads: number;
  researchQueue: Array<{ status: string; count: number }>;
};

// ---- Tools ----

export type MoveRow = { id: string; name: string; outcome: 'moved' | 'skipped' | 'failed'; reason: string; carried: string[] };
export type MoveAnswer = { to: string; moved: number; skipped: number; failed: number; rows: MoveRow[] };
export type ImportAnswer = { inserted: number; failed: number; total: number; errors: Array<{ row: number; message: string }> };
export type BroadcastPreview = { matched: number; eligible: number; skipped: Record<string, number>; samples: Array<{ to: string; subject: string; body: string }> };

// ---- Paths and calls ----

export const crmPath = (org: string) => `${orgApi(org)}/crm`;
const enc = encodeURIComponent;
const body = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', payload?: unknown) => request<T>(path, { method, body: payload });

/** `?type=…&q=…` without the empty ones. */
export function filterQuery(filters: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const stagesPath = (org: string) => `${crmPath(org)}/settings/stages`;
export const fieldsPath = (org: string) => `${crmPath(org)}/settings/fields`;
export const emailPath = (org: string) => `${crmPath(org)}/settings/email`;
export const modelsPath = (org: string, type: string) => `${crmPath(org)}/quality/${enc(type)}`;
export const leadPath = (org: string, id: string) => `${crmPath(org)}/leads/${enc(id)}`;

export const saveStages = (org: string, payload: { stages: Stage[]; revision: number; reassign: Record<string, string> }) =>
  body<StagesAnswer & { moved: number }>(stagesPath(org), 'PUT', payload);
export const saveFields = (org: string, payload: { fields: CustomField[]; revision: number }) => body<{ fields: CustomField[]; revision: number }>(fieldsPath(org), 'PUT', payload);
export const saveEmail = (org: string, payload: EmailSettings & { revision: number }) => body<{ settings: EmailSettings; revision: number }>(emailPath(org), 'PUT', payload);
export const renderTemplate = (org: string, payload: { subject: string; body: string; leadId?: string; values?: Record<string, string> }) =>
  body<Rendered>(`${crmPath(org)}/templates/render`, 'POST', payload);

export const validateModel = (org: string, config: QualityConfig, mode: 'draft' | 'publish') => body<Validated>(`${crmPath(org)}/quality/validate`, 'POST', { config, mode });
export const saveDraft = (org: string, type: string, payload: { config: QualityConfig; revision?: number; changeNote: string }) =>
  body<{ draft: Model }>(`${modelsPath(org, type)}/draft`, 'PUT', payload);
export const discardDraft = (org: string, type: string) => body<null>(`${modelsPath(org, type)}/draft`, 'DELETE');
export const publishDraft = (org: string, type: string, revision?: number) => body<{ published: Model; rescored: number }>(`${modelsPath(org, type)}/publish`, 'POST', { revision });

export const moveStage = (org: string, id: string, payload: { stage: string; version?: number; lostReason?: string }) => body<{ lead: PortalRecord }>(`${leadPath(org, id)}/stage`, 'POST', payload);
export const saveCustom = (org: string, id: string, payload: { values: Record<string, unknown>; version?: number }) => body<{ lead: PortalRecord }>(`${leadPath(org, id)}/custom`, 'PUT', payload);
export const recordEvidence = (org: string, id: string, payload: { key: string; status: Evidence; note: string; source: string }) =>
  body<{ score: Score; evidence: Record<string, EvidenceItem>; lead: PortalRecord }>(`${leadPath(org, id)}/evidence`, 'PUT', payload);
export const runChecks = (org: string, id: string) => body<{ score: Score; evidence: Record<string, EvidenceItem>; lead: PortalRecord }>(`${leadPath(org, id)}/checks`, 'POST', {});

export const promoteCandidate = (org: string, id: string, force = false) =>
  body<{ lead: PortalRecord; candidate: PortalRecord; score: Score }>(`${crmPath(org)}/research/${enc(id)}/promote`, 'POST', { force });
export const rejectCandidate = (org: string, id: string, note: string) => body<{ candidate: PortalRecord }>(`${crmPath(org)}/research/${enc(id)}/reject`, 'POST', { note });

export const moveLeads = (org: string, payload: { ids: string[]; to: string; reason?: string }) => body<MoveAnswer>(`${crmPath(org)}/tools/move`, 'POST', payload);
export const importLeads = (org: string, rows: Array<Record<string, string>>) => body<ImportAnswer>(`${crmPath(org)}/tools/import`, 'POST', { rows });
export const verifyEmails = (org: string, emails: string[], origin: 'single' | 'bulk') => body<{ results: PortalRecord[] }>(`${crmPath(org)}/tools/verify`, 'POST', { emails, origin });

export const previewBroadcast = (org: string, id: string) => body<BroadcastPreview>(`${crmPath(org)}/broadcasts/${enc(id)}/preview`, 'POST', {});
export const queueBroadcast = (org: string, id: string) => body<{ broadcast: PortalRecord; queued: number; skipped: Record<string, number> }>(`${crmPath(org)}/broadcasts/${enc(id)}/queue`, 'POST', {});
export const cancelBroadcast = (org: string, id: string) => body<{ broadcast: PortalRecord; stopped: number }>(`${crmPath(org)}/broadcasts/${enc(id)}/cancel`, 'POST', {});

// ---- Small readers ----

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** A lead's custom values (the `customFields` JSON text). */
export function customOf(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
/** 0.256 → "26%"; null → "—" (not enough data, never 0). */
export const percent = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
export const fixed = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined ? '—' : String(Number(v.toFixed(digits))));
