/**
 * A login look for one portal, on top of the organization's login page: people who come from the CRM can see other
 * words, another colour and another picture than people who come from HR. Every field that is empty falls back to the
 * organization's page. `fromPortals` on that page decides whether a portal sends signed-out visitors there at all;
 * until then they see the standard page, as before.
 */
import { MongoServerError } from 'mongodb';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { HttpError, parseInput } from '../validate.ts';
import { appUrl, catalog, portalIds } from './catalog.ts';
import type { StoredImage } from './imageFile.ts';
import { EMPTY_LOOK, portalLookSaveSchema, type PortalLookSettings, type PublicLoginPage } from './loginPageSchemas.ts';
import { loginPages, readImages, served, stamp, type LoginPageDoc, type Served } from './loginPageStore.ts';
import { manageable } from './loginPages.ts';

export type PortalLookDoc = PortalLookSettings & { _id: string; org: string; portal: string; image: StoredImage | null; version: number; updatedAt: Date; updatedBy: string };

export const portalLooks = () => getDb().collection<PortalLookDoc>('platformPortalLooks');
const key = (org: string, portal: string) => `${org}#${portal}`;

function known(portal: string): string {
  if (!portalIds().includes(portal)) throw new HttpError(404, 'No such portal');
  return portal;
}

export type PortalLookView = { org: { slug: string; name: string }; portal: { id: string; name: string }; settings: PortalLookSettings; version: number; imageUrl: string | null; updatedAt: number | null; updatedBy: string | null };
export type PortalLooksView = { pageOn: boolean; fromPortals: boolean; portals: Array<{ id: string; name: string; changed: boolean }> };

export async function listPortalLooks(org: string, email: string): Promise<PortalLooksView> {
  await manageable(org, email);
  const [page, looks] = await Promise.all([
    loginPages().findOne({ _id: org }, { projection: { enabled: 1, fromPortals: 1 } }), portalLooks().find({ org }, { projection: { portal: 1 } }).toArray(),
  ]);
  return {
    pageOn: page?.enabled ?? false, fromPortals: page?.fromPortals ?? false,
    portals: catalog().apps.map((a) => ({ id: a.id, name: a.name, changed: looks.some((l) => l.portal === a.id) })),
  };
}

/** Sends people who open a portal signed out to the organization's page, or (the default) to the standard one. */
export async function saveFromPortals(org: string, body: unknown, actor: string): Promise<PortalLooksView> {
  await manageable(org, actor);
  const { fromPortals } = parseInput(z.object({ fromPortals: z.boolean() }), body);
  const { matchedCount } = await loginPages().updateOne({ _id: org, ...(fromPortals ? { enabled: true } : {}) }, { $set: { fromPortals } });
  if (matchedCount === 0 && fromPortals) throw new HttpError(409, 'Switch the login page on first');
  return listPortalLooks(org, actor);
}

export async function getPortalLook(org: string, portal: string, email: string): Promise<PortalLookView> {
  const owner = await manageable(org, email);
  const doc = await portalLooks().findOne({ _id: key(org, known(portal)) }, { projection: { 'image.data': 0 } });
  const { heading, text, panelTitle, panelText, imageAlt, brandColor } = doc ?? EMPTY_LOOK;
  return {
    org: { slug: org, name: owner.name }, portal: { id: portal, name: catalog().apps.find((a) => a.id === portal)?.name ?? portal },
    settings: { heading, text, panelTitle, panelText, imageAlt, brandColor }, version: doc?.version ?? 0,
    imageUrl: doc?.image ? `/api/platform/orgs/${org}/login-page/portals/${portal}/image?v=${stamp(doc)}` : null,
    updatedAt: doc?.updatedAt.getTime() ?? null, updatedBy: doc?.updatedBy ?? null,
  };
}

export async function savePortalLook(org: string, portal: string, body: unknown, actor: string): Promise<PortalLookView> {
  await manageable(org, actor);
  const { version, image, ...input } = parseInput(portalLookSaveSchema, body);
  const _id = key(org, known(portal));
  const set = { ...input, ...readImages({ image }), updatedAt: new Date(), updatedBy: actor };
  const stale = new HttpError(409, 'Someone else changed this login page. Reload and try again.');
  if (version === 0) {
    try {
      await portalLooks().insertOne({ image: null, ...set, _id, org, portal, version: 1 });
    } catch (error) {
      throw error instanceof MongoServerError && error.code === 11000 ? stale : error;
    }
  } else if ((await portalLooks().updateOne({ _id, version }, { $set: set, $inc: { version: 1 } })).matchedCount === 0) throw stale;
  return getPortalLook(org, portal, actor);
}

export async function resetPortalLook(org: string, portal: string, actor: string): Promise<PortalLookView> {
  await manageable(org, actor);
  await portalLooks().deleteOne({ _id: key(org, known(portal)) });
  return getPortalLook(org, portal, actor);
}

export async function portalLookImage(org: string, portal: string, email: string): Promise<Served> {
  await manageable(org, email);
  const image = (await portalLooks().findOne({ _id: key(org, portal) }, { projection: { image: 1 } }))?.image;
  if (!image) throw new HttpError(404, 'No image');
  return served(image);
}

// ── For visitors ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The organization's page with what its portal says differently. An unknown portal changes nothing. */
export async function withPortalLook(page: PublicLoginPage, org: string, portal: string, base: string): Promise<PublicLoginPage> {
  const look = await portalLooks().findOne({ _id: key(org, portal) }, { projection: { 'image.data': 0 } });
  if (!look) return page;
  const own = Object.fromEntries((['heading', 'text', 'panelTitle', 'panelText', 'brandColor'] as const).flatMap((field) => (look[field] ? [[field, look[field]]] : [])));
  // Its own picture comes without the organization's dark one, which would hide it in dark mode.
  return { ...page, ...own, ...(look.image ? { imageUrl: `${base}/portal-image/${portal}?v=${stamp(look)}`, imageDarkUrl: null, imageAlt: look.imageAlt } : {}) };
}

export async function publicPortalImage(page: Pick<LoginPageDoc, '_id'>, portal: string): Promise<Served> {
  const image = (await portalLooks().findOne({ _id: key(page._id, portal) }, { projection: { image: 1 } }))?.image;
  if (!image) throw new HttpError(404, 'Not found');
  return served(image);
}

/**
 * The login page for someone who came from a portal (`https://crm.dashapp.cloud/o/acme/…`), or null for the standard
 * one. Also for an organization that does not exist: the answer tells nobody which it is.
 */
export async function loginPageFor(back: string | null): Promise<string | null> {
  if (!back) return null;
  const url = new URL(back);
  const portal = portalIds().find((id) => new URL(appUrl(id)).host === url.host);
  const org = /^\/o\/([a-z0-9][a-z0-9-]{0,38}[a-z0-9])(?:\/|$)/.exec(url.pathname)?.[1];
  if (!portal || !org) return null;
  const page = await loginPages().findOne({ _id: org, enabled: true, fromPortals: true }, { projection: { slug: 1 } });
  return page?.slug ? `/login/${page.slug}?portal=${portal}` : null;
}
