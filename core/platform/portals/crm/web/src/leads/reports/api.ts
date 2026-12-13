/** Answers of the home dashboard, leads dashboard and leads funnel (`/crm/home`, `/crm/leads-dashboard`, `/crm/leads-funnel`). */
import { request } from '@dashapp/platform-ui';
import type { Funnel, Stage } from '../../api.ts';
import { crmPath } from '../../api.ts';

export type Slice = { key: string; count: number };
export type TypeCount = { leadType: string; count: number };

export type HomeAnswer = {
  range: string;
  from: string | null;
  to: string | null;
  generatedAt: string;
  totals: {
    total: number;
    byType: Array<{ leadType: string; label: string; count: number }>;
    won: number;
    conversionRate: number;
    uniqueServices: number;
  };
  stages: Array<{ key: string; name: string; tone: string; outcome: string; total: number; byType: TypeCount[] }>;
  priorities: Slice[];
  categories: Array<{ label: string; total: number; byType: TypeCount[] }>;
  services: Array<{ label: string; count: number }>;
};

export type DashboardAnswer = {
  grandTotal: number;
  entityType: string | null;
  generatedAt: string;
  trendBucket: 'DAY' | 'WEEK' | 'MONTH';
  whatsapp: null | { total: number; replied: number; converted: number; notInterested: number; byStage: Array<{ key: string; name: string; count: number }> };
  totals: {
    total: number; open: number; won: number; lost: number; conversionRate: number | null; winRate: number | null;
    unassigned: number; highPriority: number; overdueFollowUps: number; scored: number; qualified: number; avgQualityScore: number | null;
  };
  byType: Array<{ leadType: string; label: string; total: number; open: number; won: number; lost: number; conversionRate: number | null; avgQualityScore: number | null }>;
  trend: Array<{ period: string; total: number; won: number; byType: TypeCount[] }>;
  stages: Array<{ key: string; name: string; tone: string; outcome: string; count: number }>;
  priorities: Slice[];
  sources: Slice[];
  cities: Slice[];
  qualityBands: Slice[];
  followUps: Slice[];
  ages: Slice[];
  contact: { withPhone: number; withEmail: number; withInstagram: number; withWebsite: number };
  owners: Array<{ id: string; name: string; legacy: boolean; total: number; open: number; won: number; overdue: number }>;
};

export type FunnelReport = {
  funnel: Funnel;
  stages: Stage[];
  byType: Array<{ leadType: string; label: string; leads: number; open: number; won: number; lost: number; conversionRate: number | null }>;
  truncated: boolean;
  maxLeads: number;
  generatedAt: string;
  entityType: string | null;
};

export type InsightAction = { title: string; detail: string; stage: string | null; priority: 'HIGH' | 'MEDIUM' | 'LOW' };
export type FunnelInsight = { summary: string; bottleneck: string | null; actions: InsightAction[]; risks: string[]; generatedAt?: string };

/** The filters of the leads dashboard and funnel; only set ones are sent. */
export type LeadFilters = { type?: string; from?: string; to?: string; source?: string; city?: string; assignee?: string; priority?: string };

export const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
] as const;

/** Minutes the viewer's clock is ahead of UTC. */
export const utcOffset = (): number => -new Date().getTimezoneOffset();

export function query(filters: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** "To before From" and bad days, as the server checks them. */
export function filterErrors(f: LeadFilters): Record<string, string> {
  const e: Record<string, string> = {};
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (f.from && !day.test(f.from)) e.from = 'Use a day written yyyy-MM-dd.';
  if (f.to && !day.test(f.to)) e.to = 'Use a day written yyyy-MM-dd.';
  if (f.from && f.to && day.test(f.from) && day.test(f.to) && f.to < f.from) e.to = 'To cannot be before From.';
  return e;
}

export const homePath = (org: string, range: string, from: string, to: string) =>
  `${crmPath(org)}/home${query({ range, from: range === 'custom' ? from : '', to: range === 'custom' ? to : '', utcOffset: utcOffset() })}`;
export const dashboardPath = (org: string, f: LeadFilters) => `${crmPath(org)}/leads-dashboard${query({ ...f, utcOffset: utcOffset() })}`;
export const funnelPath = (org: string, f: LeadFilters) => `${crmPath(org)}/leads-funnel${query({ ...f, priority: undefined, utcOffset: utcOffset() })}`;
export const funnelInsights = (org: string, f: LeadFilters) =>
  request<FunnelInsight>(`${crmPath(org)}/leads-funnel/insights`, { method: 'POST', body: { ...f, priority: undefined, utcOffset: utcOffset() } });

/** Labels of the fixed slices. */
export const SLICE_LABELS: Record<string, string> = {
  __none: 'None', __other: 'Other', high: 'High', medium: 'Medium', low: 'Low', NONE: 'None',
  B0: '0-19', B1: '20-39', B2: '40-59', B3: '60-79', B4: '80-100', UNSCORED: 'Not scored',
  OVERDUE: 'Overdue', TODAY: 'Due today', UPCOMING: 'Upcoming',
  D0_7: '0-7 days', D8_30: '8-30 days', D31_90: '31-90 days', D90_PLUS: 'Over 90 days',
};
export const sliceName = (key: string) => SLICE_LABELS[key] ?? key;
export const BUCKET_LABEL: Record<string, string> = { DAY: 'Leads added per day', WEEK: 'Leads added per week (from Monday)', MONTH: 'Leads added per month' };
