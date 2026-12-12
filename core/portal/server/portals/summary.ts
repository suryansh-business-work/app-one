import { appEnvSummary } from '../appEnv.ts';
import { ENVIRONMENTS, type Environment } from '../catalog/index.ts';
import { getDb } from '../db.ts';
import { listStates, resolve, type IntegrationState } from '../integrations.ts';
import { kpiValue, rangeFor, trendCounts, validTimeZone, widgetChart, type Range } from './aggregate.ts';
import { ensureModules, errorText, openPortalDb } from './database.ts';
import { HEALTH_SERIES, integrationHealth, type IntegrationHealth } from './health.ts';
import { requireProject } from './project.ts';
import type { RecordDoc } from './records.ts';
import { PORTALS } from './registry.ts';
import { modulesFor, readPortalSettings } from './settings.ts';
import type { ChartSpec, KpiValue, PortalDef } from './types.ts';

export type PortalSummary = {
  id: string; kpis: KpiValue[]; records: number; activity: number[]; integrations: IntegrationHealth[];
  database: { name: string; server: 'portal' | 'custom' } | null; charts: ChartSpec[]; error: string | null;
};
export type AppBrief = {
  domains: Array<{ environment: Environment; app: string; api: string }>;
  release: { iosBundleId: string; androidPackage: string; githubRepo: string; branch: string } | null;
  env: Array<{ environment: Environment; variables: number; secrets: number; missing: number }>;
  envError: string | null;
};
export type ProjectSummary = { brief: AppBrief; portals: PortalSummary[]; charts: ChartSpec[]; dates: string[]; generatedAt: number };

const ACTIVITY_DAYS = 30;
type ReleaseDoc = { release?: { iosBundleId: string; androidPackage: string; githubRepo: string; branch: string } | null };

/** Featured KPIs and charts, total records and records added per day for one portal. Failures stay inside the portal. */
async function summarizePortal(appId: string, portal: PortalDef, states: IntegrationState[], range: Range): Promise<PortalSummary> {
  const integrations = integrationHealth(states, portal.integrations);
  try {
    const modules = modulesFor(portal, await readPortalSettings(appId, portal.id));
    const target = await openPortalDb(appId, portal.id);
    await ensureModules(target, modules);
    const collectionOf = (id: string) => target.db.collection<RecordDoc>(id);
    const moduleOf = (id: string) => modules.find((module) => module.id === id);
    const [kpis, charts, counts, trends] = await Promise.all([
      Promise.all(portal.kpis.filter((spec) => spec.featured).flatMap((spec) => {
        const module = moduleOf(spec.module);
        return module ? [kpiValue(collectionOf(module.id), module, spec, range)] : [];
      })),
      Promise.all(portal.widgets.filter((spec) => spec.featured).flatMap((spec) => {
        const module = moduleOf(spec.module);
        return module ? [widgetChart(collectionOf(module.id), module, spec, range)] : [];
      })),
      Promise.all(modules.map((module) => collectionOf(module.id).countDocuments({ deletedAt: null }))),
      Promise.all(modules.map((module) => trendCounts(collectionOf(module.id), 'createdAt', false, range))),
    ]);
    const activity = range.dates.map((_, day) => trends.reduce((total, series) => total + (series[day] ?? 0), 0));
    const records = counts.reduce((total, count) => total + count, 0);
    return { id: portal.id, kpis, records, activity, integrations, database: { name: target.name, server: target.server }, charts, error: null };
  } catch (error) {
    return { id: portal.id, kpis: [], records: 0, activity: range.dates.map(() => 0), integrations, database: null, charts: [], error: errorText(error) };
  }
}

async function appBrief(appId: string): Promise<AppBrief> {
  const [release, domains, env] = await Promise.all([
    getDb().collection<ReleaseDoc & { _id: string }>('projectConfigs').findOne({ _id: appId }),
    Promise.all(ENVIRONMENTS.map(async (environment) => {
      const dns = await resolve('dns', environment, appId);
      return dns?.appDomain ? [{ environment, app: dns.appDomain, api: dns.apiDomain ?? '' }] : [];
    })),
    appEnvSummary(appId).then((list) => ({ list, error: null }), (error: unknown) => ({ list: [], error: errorText(error) })),
  ]);
  const r = release?.release;
  return {
    domains: domains.flat(),
    release: r ? { iosBundleId: r.iosBundleId, androidPackage: r.androidPackage, githubRepo: r.githubRepo, branch: r.branch } : null,
    env: env.list.map((item) => ({ environment: item.environment, variables: Object.keys(item.variables).length, secrets: item.secretNames.length, missing: item.missing.length })),
    envError: env.error,
  };
}

function activityChart(portals: PortalSummary[], range: Range): ChartSpec {
  return {
    id: 'activity', title: 'Records added per day', description: `New records in every portal of this app, last ${range.days} days.`,
    type: 'bar', axis: 'date', stacked: true, labels: range.dates, format: 'number',
    series: portals.map((summary) => ({ key: summary.id, label: PORTALS.find((p) => p.id === summary.id)?.name ?? summary.id, data: summary.activity })),
  };
}

function healthChart(portals: PortalSummary[]): ChartSpec {
  const withIntegrations = portals.filter((summary) => summary.integrations.length > 0);
  const off = withIntegrations.reduce((total, summary) => total + summary.integrations.filter((item) => item.status === 'off').length, 0);
  return {
    id: 'health', title: 'Integration health', description: 'Enabled integrations per portal by their last connection test.',
    type: 'bar', axis: 'category', stacked: true, horizontal: true, status: true, format: 'number',
    labels: withIntegrations.map((summary) => PORTALS.find((p) => p.id === summary.id)?.name ?? summary.id),
    series: HEALTH_SERIES.map((series) => ({ ...series, data: withIntegrations.map((summary) => summary.integrations.filter((item) => item.status === series.key).length) })),
    ...(off ? { note: `${off} integration${off === 1 ? ' is' : 's are'} not enabled for this app.` } : {}),
  };
}

/** Everything the app overview shows: brief info, each portal's headline numbers, and the overview charts. */
export async function projectSummary(appId: string, tz: string | null): Promise<ProjectSummary> {
  requireProject(appId);
  const range = rangeFor(validTimeZone(tz), ACTIVITY_DAYS);
  const states = await listStates('app', appId);
  const [brief, portals] = await Promise.all([appBrief(appId), Promise.all(PORTALS.map((portal) => summarizePortal(appId, portal, states, range)))]);
  return {
    brief, portals, dates: range.dates, generatedAt: Date.now(),
    charts: [activityChart(portals, range), healthChart(portals), ...portals.flatMap((summary) => summary.charts)],
  };
}
