/**
 * The organization portals' catalog (core/platform/catalog/apps.json in the repository): the super-admin shows it as the
 * Apps tree and checks portal ids against it. PORTAL_CATALOG_FILE overrides the location.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.ts';

export type CatalogApp = { id: string; name: string; group: string; icon: string; port: number; summary: string };
export type Catalog = {
  domain: string;
  superadmin: { id: string; name: string; host: string; port: number; summary: string };
  groups: Array<{ id: string; name: string; summary: string }>;
  apps: CatalogApp[];
};

const EMPTY: Catalog = { domain: 'dashapp.cloud', superadmin: { id: 'superadmin', name: 'Super-admin', host: 'app.dashapp.cloud', port: 4800, summary: '' }, groups: [], apps: [] };

export const CATALOG_FILE = process.env.PORTAL_CATALOG_FILE ?? path.join(REPO_ROOT, 'core', 'platform', 'catalog', 'apps.json');

let cached: Catalog | null = null;

export function catalog(): Catalog {
  if (cached) return cached;
  try {
    cached = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as Catalog;
  } catch (error) {
    console.error(`Could not read the portal catalog at ${CATALOG_FILE}:`, error instanceof Error ? error.message : error);
    return EMPTY;
  }
  return cached;
}

export const portalIds = (): string[] => catalog().apps.map((app) => app.id);

/** A portal's address: https://<id>.<domain>, or PORTAL_APP_URL_PATTERN with {id} and {port} (local development). */
export function appUrl(id: string): string {
  const app = catalog().apps.find((a) => a.id === id);
  const pattern = process.env.PORTAL_APP_URL_PATTERN ?? `https://{id}.${catalog().domain}`;
  return pattern.replaceAll('{id}', id).replaceAll('{port}', String(app?.port ?? 0));
}
