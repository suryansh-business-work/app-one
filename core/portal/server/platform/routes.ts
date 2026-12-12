/** API routes of the platform: organizations, members, the catalog, and the signed-in person's organizations. */
import type { Context } from '../routes.ts';
import { HANDLED } from '../routes.ts';
import { requireUser } from '../auth.ts';
import { appUrl, catalog } from './catalog.ts';
import { eventsStatus } from './events.ts';
import {
  createOrg, deleteOrg, getOrg, listOrgs, logo, myOrgs, removeLogo, removeMember, requirePlatformAdmin, setLogo, updateOrg, upsertMember,
} from './tenants.ts';
import { HttpError } from '../validate.ts';

type Route = { method: string; pattern: RegExp; handler: (c: Context) => Promise<unknown>; member?: boolean };
const SLUG = '([a-z0-9][a-z0-9-]{0,38}[a-z0-9])';

/** The signed-in platform admin's email (403 for everyone else). */
async function admin(c: Context): Promise<string> {
  const user = await requireUser(c.req);
  requirePlatformAdmin(user.email);
  return user.email;
}

export const platformRoutes: Route[] = [
  {
    method: 'GET', pattern: /^\/api\/platform\/catalog$/, member: true, handler: async () => {
      const c = catalog();
      return { ...c, superadmin: { ...c.superadmin }, apps: c.apps.map((a) => ({ ...a, url: appUrl(a.id) })), events: eventsStatus() };
    },
  },
  { method: 'GET', pattern: /^\/api\/platform\/me$/, member: true, handler: async ({ req }) => myOrgs((await requireUser(req)).email) },
  { method: 'GET', pattern: /^\/api\/platform\/orgs$/, handler: async (c) => { await admin(c); return listOrgs(); } },
  { method: 'POST', pattern: /^\/api\/platform\/orgs$/, handler: async (c) => createOrg(c.body, await admin(c)) },
  { method: 'GET', pattern: new RegExp(`^/api/platform/orgs/${SLUG}$`), handler: async (c) => { await admin(c); return getOrg(c.params[0] ?? ''); } },
  { method: 'PUT', pattern: new RegExp(`^/api/platform/orgs/${SLUG}$`), handler: async (c) => updateOrg(c.params[0] ?? '', c.body, await admin(c)) },
  { method: 'DELETE', pattern: new RegExp(`^/api/platform/orgs/${SLUG}$`), handler: async (c) => deleteOrg(c.params[0] ?? '', c.body ?? {}, await admin(c)) },
  { method: 'PUT', pattern: new RegExp(`^/api/platform/orgs/${SLUG}/logo$`), handler: async (c) => setLogo(c.params[0] ?? '', c.body, await admin(c)) },
  { method: 'DELETE', pattern: new RegExp(`^/api/platform/orgs/${SLUG}/logo$`), handler: async (c) => removeLogo(c.params[0] ?? '', await admin(c)) },
  {
    method: 'GET', pattern: new RegExp(`^/api/platform/orgs/${SLUG}/logo$`), member: true, handler: async (c) => {
      await requireUser(c.req);
      const image = await logo(c.params[0] ?? '');
      if (!image) throw new HttpError(404, 'No logo');
      c.res.writeHead(200, { 'content-type': image.mime, 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff' });
      c.res.end(image.bytes);
      return HANDLED;
    },
  },
  { method: 'PUT', pattern: new RegExp(`^/api/platform/orgs/${SLUG}/members$`), handler: async (c) => upsertMember(c.params[0] ?? '', c.body, await admin(c)) },
  {
    method: 'DELETE', pattern: new RegExp(`^/api/platform/orgs/${SLUG}/members/([^/]{3,254})$`),
    handler: async (c) => removeMember(c.params[0] ?? '', decodeURIComponent(c.params[1] ?? ''), await admin(c)),
  },
];
