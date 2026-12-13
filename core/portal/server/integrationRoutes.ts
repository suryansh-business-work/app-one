import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { projectAnalytics } from './analytics.ts';
import { appEnvSummary, syncGithubEnvironments, writeDotEnv } from './appEnv.ts';
import { requireUser } from './auth.ts';
import { ENVIRONMENTS, type Environment, type Scope } from './catalog/index.ts';
import { listSlackChannels } from './clients/slack.ts';
import { applyDns, planDns } from './dns.ts';
import { exportIntegrations, importIntegrations } from './integrationFiles.ts';
import { clearEnv, GLOBAL_ID, listStates, saveEnv, setDefault, setEnabled, setMode, slotUse } from './integrations.ts';
import { jobDetail } from './jobs.ts';
import { buildInfo, getRelease, releaseRuns, saveRelease, syncRepoSecrets, triggerRelease } from './releases.ts';
import { runTest } from './testers.ts';
import { listTests, MAX_TEST_RUNS } from './testLog.ts';
import { HttpError, parseInput } from './validate.ts';

type Context = { req: IncomingMessage; res: ServerResponse; url: URL; params: string[]; body: unknown };
type Route = { method: string; pattern: RegExp; handler: (context: Context) => Promise<unknown>; public?: boolean };

const ID = '([0-9a-f-]{36})';
const INT = '([a-z0-9-]{1,40})';
const ENV = '(staging|production|shared)';

/** Global routes live under /api/integrations, app routes under /api/projects/:id/integrations. */
const scopeOf = (params: string[], app: boolean): { scope: Scope; scopeId: string; rest: string[] } => {
  if (!app) return { scope: 'global', scopeId: GLOBAL_ID, rest: params };
  const id = params[0] ?? '';
  jobDetail(id); // 404 for unknown projects
  return { scope: 'app', scopeId: id, rest: params.slice(1) };
};

function environment(value: string | undefined): Environment {
  if (!(ENVIRONMENTS as readonly string[]).includes(value ?? '')) throw new HttpError(404, 'Unknown environment');
  return value as Environment;
}

function scoped(app: boolean): Route[] {
  const base = app ? `^/api/projects/${ID}/integrations` : '^/api/integrations';
  return [
    { method: 'GET', pattern: new RegExp(`${base}$`), handler: async ({ params }) => { const s = scopeOf(params, app); return listStates(s.scope, s.scopeId); } },
    {
      method: 'PUT', pattern: new RegExp(`${base}/${INT}/enabled$`), handler: async ({ params, body }) => {
        const s = scopeOf(params, app);
        return setEnabled(s.scope, s.scopeId, s.rest[0] ?? '', parseInput(z.object({ enabled: z.boolean() }), body).enabled);
      },
    },
    {
      method: 'PUT', pattern: new RegExp(`${base}/${INT}/env/${ENV}$`), handler: async ({ req, params, body }) => {
        const s = scopeOf(params, app);
        return saveEnv(s.scope, s.scopeId, s.rest[0] ?? '', s.rest[1] ?? '', body, await requireUser(req));
      },
    },
    { method: 'DELETE', pattern: new RegExp(`${base}/${INT}/env/${ENV}$`), handler: async ({ params }) => { const s = scopeOf(params, app); return clearEnv(s.scope, s.scopeId, s.rest[0] ?? '', s.rest[1] ?? ''); } },
    {
      method: 'POST', pattern: new RegExp(`${base}/${INT}/env/${ENV}/test$`), handler: async ({ req, params, body }) => {
        const s = scopeOf(params, app);
        return runTest(s.scope, s.scopeId, s.rest[0] ?? '', s.rest[1] ?? '', body, (await requireUser(req)).email);
      },
    },
    // Default of its slot (also turns it on); returns every integration of the scope, since others stop being default.
    { method: 'PUT', pattern: new RegExp(`${base}/${INT}/default$`), handler: async ({ params }) => { const s = scopeOf(params, app); return setDefault(s.scope, s.scopeId, s.rest[0] ?? ''); } },
    { method: 'GET', pattern: new RegExp(`${base}/in-use$`), handler: async ({ params }) => { const s = scopeOf(params, app); return slotUse(s.scope, s.scopeId); } },
    {
      method: 'GET', pattern: new RegExp(`${base}/${INT}/tests$`), handler: async ({ params, url }) => {
        const s = scopeOf(params, app);
        return listTests({ scope: s.scope, scopeId: s.scopeId, integrationId: s.rest[0] ?? '' }, limitOf(url));
      },
    },
    // Globally: every run of every scope (the super-admin's full log). Per app: that app's runs.
    { method: 'GET', pattern: new RegExp(`${base}/tests$`), handler: async ({ params, url }) => { const s = scopeOf(params, app); return listTests(app ? { scope: s.scope, scopeId: s.scopeId } : {}, limitOf(url)); } },
    { method: 'POST', pattern: new RegExp(`${base}/export$`), handler: async ({ req, params, body }) => { const s = scopeOf(params, app); return exportIntegrations(s.scope, s.scopeId, body, await requireUser(req)); } },
    { method: 'POST', pattern: new RegExp(`${base}/import$`), handler: async ({ req, params, body }) => { const s = scopeOf(params, app); return importIntegrations(s.scope, s.scopeId, body, await requireUser(req)); } },
  ];
}

const limitOf = (url: URL) => z.coerce.number().int().min(1).max(MAX_TEST_RUNS).catch(100).parse(url.searchParams.get('limit') ?? 100);

/** Routes for integrations (global and per app), app environments, DNS, releases and analytics. */
export const integrationRoutes: Route[] = [
  ...scoped(false),
  ...scoped(true),
  {
    method: 'PUT', pattern: new RegExp(`^/api/projects/${ID}/integrations/${INT}/mode$`), handler: async ({ params, body }) => {
      return setMode(jobDetail(params[0] ?? '').id, params[1] ?? '', parseInput(z.object({ mode: z.enum(['inherit', 'override']) }), body).mode);
    },
  },
  { method: 'GET', pattern: /^\/api\/slack\/channels$/, handler: async () => listSlackChannels() },

  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/env$`), handler: async ({ params }) => appEnvSummary(jobDetail(params[0] ?? '').id) },
  { method: 'POST', pattern: new RegExp(`^/api/projects/${ID}/env/(staging|production)/write$`), handler: async ({ params }) => writeDotEnv(params[0] ?? '', environment(params[1])) },
  { method: 'POST', pattern: new RegExp(`^/api/projects/${ID}/env/sync-github$`), handler: async ({ params }) => syncGithubEnvironments(params[0] ?? '') },
  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/dns/(staging|production)$`), handler: async ({ params }) => planDns(params[0] ?? '', environment(params[1])) },
  { method: 'POST', pattern: new RegExp(`^/api/projects/${ID}/dns/(staging|production)/apply$`), handler: async ({ params }) => applyDns(params[0] ?? '', environment(params[1])) },

  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/release$`), handler: async ({ params }) => getRelease(params[0] ?? '') },
  { method: 'PUT', pattern: new RegExp(`^/api/projects/${ID}/release$`), handler: async ({ params, body }) => saveRelease(params[0] ?? '', body) },
  { method: 'POST', pattern: new RegExp(`^/api/projects/${ID}/release/sync-secrets$`), handler: async ({ params }) => syncRepoSecrets(params[0] ?? '') },
  { method: 'POST', pattern: new RegExp(`^/api/projects/${ID}/release/trigger$`), handler: async ({ req, params, body }) => triggerRelease(params[0] ?? '', body, await requireUser(req)) },
  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/release/runs$`), handler: async ({ params }) => releaseRuns(params[0] ?? '') },
  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/builds$`), handler: async ({ params }) => buildInfo(params[0] ?? '') },
  {
    method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/analytics$`), handler: async ({ params, url }) => {
      const days = z.coerce.number().int().min(7).max(90).catch(30).parse(url.searchParams.get('days') ?? 30);
      return projectAnalytics(params[0] ?? '', days);
    },
  },
];
