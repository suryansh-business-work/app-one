import { z } from 'zod';
import type { PublicUser } from '../auth.ts';
import { listStates } from '../integrations.ts';
import type { JobStatus } from '../jobs.ts';
import { decryptSecret, encryptSecret } from '../secrets.ts';
import { HttpError, parseInput } from '../validate.ts';
import { kpiValue, rangeFor, validTimeZone, widgetChart, widgetsFor } from './aggregate.ts';
import type { ModuleCustomization } from './customize.ts';
import { defaultDbName, dropAppDatabases, ensureModules, errorText, openPortalDb, testConnection } from './database.ts';
import { integrationHealth, type IntegrationHealth } from './health.ts';
import { requirePortal, requireProject } from './project.ts';
import type { RecordDoc } from './records.ts';
import { PORTALS } from './registry.ts';
import { customizationOf, modulesFor, readPortalSettings, removeAppSettings, saveCustomization, updatePortalSettings } from './settings.ts';
import type { ChartSpec, KpiValue, ModuleDef, PortalDef } from './types.ts';

export type DatabaseInfo = {
  portalId: string; name: string; defaultName: string; server: 'portal' | 'custom'; hint: string | null; customName: boolean;
  collections: Array<{ id: string; name: string; count: number }>; sizeBytes: number | null; error: string | null;
};
export type PortalState = {
  project: { id: string; displayName: string; slug: string; status: JobStatus };
  portalId: string; modules: ModuleDef[]; customizations: Record<string, ModuleCustomization>;
  database: DatabaseInfo; integrations: IntegrationHealth[];
};
export type PortalInsights = { kpis: KpiValue[]; charts: ChartSpec[]; days: number; tz: string; generatedAt: number };

const RESERVED_DATABASES = new Set(['admin', 'local', 'config']);

/** Database name, server and record counts per module. A server that cannot be reached is reported, not thrown. */
export async function databaseInfo(appId: string, portal: PortalDef): Promise<DatabaseInfo> {
  const project = requireProject(appId);
  const settings = await readPortalSettings(appId, portal.id);
  const modules = modulesFor(portal, settings);
  const defaultName = defaultDbName(project.id, project.slug, portal.id);
  const base = { portalId: portal.id, defaultName, customName: !!settings?.database?.uri && !!settings.database.dbName };
  try {
    const target = await openPortalDb(appId, portal.id, settings?.database);
    await ensureModules(target, modules);
    const [counts, stats] = await Promise.all([
      Promise.all(modules.map(async (module) => ({ id: module.id, name: module.name, count: await target.db.collection(module.id).countDocuments({ deletedAt: null }) }))),
      target.db.command({ dbStats: 1 }).catch(() => null),
    ]);
    const size = typeof stats?.dataSize === 'number' ? stats.dataSize : null;
    return { ...base, name: target.name, server: target.server, hint: target.hint, collections: counts, sizeBytes: size, error: null };
  } catch (error) {
    const server = settings?.database?.uri ? 'custom' : 'portal';
    return { ...base, name: settings?.database?.dbName || defaultName, server, hint: settings?.database?.uri?.hint ?? null, collections: [], sizeBytes: null, error: errorText(error) };
  }
}

export async function portalState(appId: string, portalId: string): Promise<PortalState> {
  const project = requireProject(appId);
  const portal = requirePortal(portalId);
  const settings = await readPortalSettings(appId, portalId);
  const [database, states] = await Promise.all([databaseInfo(appId, portal), listStates('app', appId)]);
  return {
    project: { id: project.id, displayName: project.displayName, slug: project.slug, status: project.status },
    portalId, modules: modulesFor(portal, settings), database, integrations: integrationHealth(states, portal.integrations),
    customizations: Object.fromEntries(portal.modules.filter((m) => m.customizable).map((m) => [m.id, customizationOf(settings, m.id)])),
  };
}

/** KPIs and charts for one portal, computed on the server in the viewer's time zone (standards/ANALYTICS.md). */
export async function portalInsights(appId: string, portalId: string, params: URLSearchParams): Promise<PortalInsights> {
  requireProject(appId);
  const portal = requirePortal(portalId);
  const days = z.coerce.number().int().min(7).max(90).catch(30).parse(params.get('days') ?? 30);
  const range = rangeFor(validTimeZone(params.get('tz')), days);
  const modules = modulesFor(portal, await readPortalSettings(appId, portalId));
  const target = await openPortalDb(appId, portalId);
  await ensureModules(target, modules);
  const collectionOf = (module: ModuleDef) => target.db.collection<RecordDoc>(module.id);
  const moduleOf = (id: string) => modules.find((module) => module.id === id);
  const [kpis, charts] = await Promise.all([
    Promise.all(portal.kpis.flatMap((spec) => {
      const module = moduleOf(spec.module);
      return module ? [kpiValue(collectionOf(module), module, spec, range)] : [];
    })),
    Promise.all(modules.flatMap((module) => widgetsFor(module, portal.widgets).map((spec) => widgetChart(collectionOf(module), module, spec, range)))),
  ]);
  return { kpis, charts, days, tz: range.tz, generatedAt: Date.now() };
}

export async function saveModuleCustomization(appId: string, portalId: string, moduleId: string, body: unknown, user: PublicUser): Promise<PortalState> {
  requireProject(appId);
  await saveCustomization(appId, requirePortal(portalId), moduleId, body, user);
  return portalState(appId, portalId);
}

const databaseInputSchema = z.object({
  server: z.enum(['portal', 'custom']),
  uri: z.string().trim().max(2000).default('').refine((value) => value === '' || /^mongodb(\+srv)?:\/\/\S+$/.test(value), 'Enter a connection string starting with mongodb:// or mongodb+srv://'),
  dbName: z.string().trim().default('').refine((value) => value === '' || (/^[A-Za-z0-9_-]{1,63}$/.test(value) && !RESERVED_DATABASES.has(value)), 'Use up to 63 letters, numbers, hyphens or underscores (not admin, local or config)'),
});

/** The host part of a connection string, without credentials, as a recognizable hint. */
function uriHint(uri: string): string {
  const match = /^(mongodb(?:\+srv)?:\/\/)(?:[^@/]*@)?([^/?]+)/.exec(uri);
  return match ? `${match[1]}${match[2]}` : 'custom server';
}

/** Moves a portal to a custom MongoDB server (tested before saving) or back to the portal's server. Data is not copied. */
export async function saveDatabase(appId: string, portalId: string, body: unknown, user: PublicUser): Promise<PortalState> {
  const project = requireProject(appId);
  requirePortal(portalId);
  const input = parseInput(databaseInputSchema, body);
  if (input.server === 'portal') {
    await updatePortalSettings(appId, portalId, { database: { uri: null, dbName: null } }, user);
    return portalState(appId, portalId);
  }
  const saved = (await readPortalSettings(appId, portalId))?.database?.uri;
  const uri = input.uri || (saved ? decryptSecret(saved.enc) : '');
  if (!uri) throw new HttpError(400, 'uri: Enter the connection string');
  const dbName = input.dbName || defaultDbName(project.id, project.slug, portalId);
  await testConnection(uri, dbName).catch((error: unknown) => {
    throw new HttpError(400, `uri: Could not connect: ${errorText(error)}`);
  });
  const stored = input.uri ? { enc: encryptSecret(uri), hint: uriHint(uri) } : saved;
  await updatePortalSettings(appId, portalId, { database: { uri: stored, dbName: input.dbName || null } }, user);
  return portalState(appId, portalId);
}

/** Deletes an app's portal databases on the portal's server and its portal settings (custom servers are left untouched). */
export async function removePortalData(appId: string): Promise<void> {
  await dropAppDatabases(appId, PORTALS.map((portal) => portal.id));
  await removeAppSettings(appId);
}

export async function appDatabases(appId: string): Promise<DatabaseInfo[]> {
  requireProject(appId);
  return Promise.all(PORTALS.map((portal) => databaseInfo(appId, portal)));
}
