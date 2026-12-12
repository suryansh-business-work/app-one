import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireUser } from '../auth.ts';
import { boardRecords, createRecord, listRecords, moduleContext, setDeleted, updateRecord } from './records.ts';
import { appDatabases, portalInsights, portalState, saveDatabase, saveModuleCustomization } from './service.ts';
import { projectSummary } from './summary.ts';

type Context = { req: IncomingMessage; res: ServerResponse; url: URL; params: string[]; body: unknown };
type Route = { method: string; pattern: RegExp; handler: (context: Context) => Promise<unknown> };

const ID = '([0-9a-f-]{36})';
const SLUG = '([a-z][a-z0-9-]{1,30})';
const RECORD = '([0-9a-f]{24})';
const PORTAL = `^/api/projects/${ID}/portal/${SLUG}`;
const MODULE = `${PORTAL}/m/${SLUG}`;
const p = (params: string[], index: number) => params[index] ?? '';

/**
 * Portal API. Every app has every portal: /api/projects/:id/portal/:portal, with records under /m/:module.
 * Portal and module ids are checked against the registry, so new portals need no new routes.
 */
export const portalRoutes: Route[] = [
  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/portals/summary$`), handler: async ({ params, url }) => projectSummary(p(params, 0), url.searchParams.get('tz')) },
  { method: 'GET', pattern: new RegExp(`^/api/projects/${ID}/databases$`), handler: async ({ params }) => appDatabases(p(params, 0)) },
  { method: 'GET', pattern: new RegExp(`${PORTAL}$`), handler: async ({ params }) => portalState(p(params, 0), p(params, 1)) },
  { method: 'GET', pattern: new RegExp(`${PORTAL}/insights$`), handler: async ({ params, url }) => portalInsights(p(params, 0), p(params, 1), url.searchParams) },
  {
    method: 'PUT', pattern: new RegExp(`${PORTAL}/database$`),
    handler: async ({ req, params, body }) => saveDatabase(p(params, 0), p(params, 1), body, await requireUser(req)),
  },
  {
    method: 'PUT', pattern: new RegExp(`${MODULE}/customization$`),
    handler: async ({ req, params, body }) => saveModuleCustomization(p(params, 0), p(params, 1), p(params, 2), body, await requireUser(req)),
  },
  { method: 'GET', pattern: new RegExp(`${MODULE}$`), handler: async ({ params, url }) => listRecords(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), url.searchParams) },
  { method: 'GET', pattern: new RegExp(`${MODULE}/board$`), handler: async ({ params, url }) => boardRecords(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), url.searchParams) },
  {
    method: 'POST', pattern: new RegExp(`${MODULE}$`),
    handler: async ({ req, params, body }) => createRecord(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), body, await requireUser(req)),
  },
  {
    method: 'PUT', pattern: new RegExp(`${MODULE}/${RECORD}$`),
    handler: async ({ req, params, body }) => updateRecord(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), p(params, 3), body, await requireUser(req)),
  },
  {
    method: 'DELETE', pattern: new RegExp(`${MODULE}/${RECORD}$`),
    handler: async ({ req, params }) => setDeleted(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), p(params, 3), true, await requireUser(req)),
  },
  {
    method: 'POST', pattern: new RegExp(`${MODULE}/${RECORD}/restore$`),
    handler: async ({ req, params }) => setDeleted(await moduleContext(p(params, 0), p(params, 1), p(params, 2)), p(params, 3), false, await requireUser(req)),
  },
];
