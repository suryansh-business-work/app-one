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
/** One pipeline: the shared one (`leadType` null), or the one a lead type uses (`own`: it is not the shared one). */
export type StagesAnswer = {
  leadType: string | null;
  own: boolean;
  stages: Stage[];
  revision: number;
  counts: Record<string, number>;
  leadTypes: Array<Option & { own: boolean }>;
  canManage: boolean;
};
/** The shared stages, and those of the lead types that have their own. */
export type StageSets<T = Stage> = { stages: T[]; stagesByType: Record<string, T[]> };
/** The stages a lead of this type moves through. */
export const stagesFor = <T,>(sets: StageSets<T>, leadType: string): T[] => sets.stagesByType[leadType] ?? sets.stages;

// ---- Custom fields ----

export type FieldKind = 'text' | 'textarea' | 'number' | 'boolean' | 'date' | 'select';
export type CustomField = {
  key: string;
  label: string;
  kind: FieldKind;
  options: Option[];
  /** Select: the option list (Data › Option lists) the choices come from; '' for choices of its own. */
  optionList: string;
  multi: boolean;
  placeholder: string;
  defaultValue: string;
  hint: string;
  leadTypes: string[];
  required: boolean;
  active: boolean;
};
/** Where something of the lead form shows: on every lead type, or on these. */
export type Shown = { every: boolean; leadTypes: string[] };
export type GroupId = 'online' | 'creator' | 'community' | 'services';
export type FormGroup = Shown & { id: GroupId; label: string; details: string[] };
export type LeadFormAnswer = { groups: FormGroup[]; revision: number };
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
export type Issue = { path: string; code: string; message: string; amount: number | null };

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

// ---- One lead ----

export type Duplicate = { id: string; name: string; matched: string; value: string };

// ---- Views ----

export type Card = { id: string; version: number; updatedAt: string; values: Record<string, unknown> };
export type Column = { key: string; name: string; tone: string; outcome: Outcome; targetDays: number | null; total: number; items: Card[] };
export type PipelineAnswer = StageSets & { columns: Column[]; leadTypes: Option[] };

export type Slice = { key: string; count: number };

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

const stageSettings = (org: string) => `${crmPath(org)}/settings/stages`;
/** The shared pipeline, or the one of a lead type. */
export const stagesPath = (org: string, leadType = '') => `${stageSettings(org)}${filterQuery({ type: leadType })}`;
/** Every stage of every pipeline once, for a filter over all lead types. */
export const allStagesPath = (org: string) => `${stageSettings(org)}/all`;
export const fieldsPath = (org: string) => `${crmPath(org)}/settings/fields`;
export const leadFormPath = (org: string) => `${crmPath(org)}/settings/lead-form`;
export const saveLeadForm = (org: string, groups: Partial<Record<GroupId, Shown>>, revision: number) =>
  request<LeadFormAnswer>(leadFormPath(org), { method: 'PUT', body: { groups, revision } });
export const emailPath = (org: string) => `${crmPath(org)}/settings/email`;
export const incomingPath = (org: string) => `${crmPath(org)}/settings/incoming-mail`;
/** Which inboxes make leads of people the CRM does not know, and the inboxes emails have come from. */
export type IncomingMail = { leadInboxes: string[]; inboxes: string[]; revision: number; canManage: boolean };
export const saveIncoming = (org: string, payload: Pick<IncomingMail, 'leadInboxes' | 'revision'>) => body<IncomingMail>(incomingPath(org), 'PUT', payload);

/** `leadType` '' saves the shared pipeline; a type's first save gives it its own. */
export type StageSave = { leadType: string; revision: number; reassign: Record<string, string> };
export const saveStages = (org: string, payload: StageSave & { stages: Stage[] }) => body<StagesAnswer & { moved: number }>(stageSettings(org), 'PUT', payload);
/** Removes a lead type's own pipeline: it uses the shared one again. */
export const shareStages = (org: string, payload: StageSave) => body<StagesAnswer & { moved: number }>(`${stageSettings(org)}/share`, 'POST', payload);
export const saveEmail = (org: string, payload: EmailSettings & { revision: number }) => body<{ settings: EmailSettings; revision: number }>(emailPath(org), 'PUT', payload);
export const renderTemplate = (org: string, payload: { subject: string; body: string; leadId?: string; values?: Record<string, string> }) =>
  body<Rendered>(`${crmPath(org)}/templates/render`, 'POST', payload);

// ---- Small readers ----

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** 0.256 → "26%"; null → "—" (not enough data, never 0). */
export const percent = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
export const fixed = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined ? '—' : String(Number(v.toFixed(digits))));
