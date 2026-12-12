import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PORTAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The standards repository. PORTAL_REPO_ROOT points a container at its clone; locally the portal lives inside it. */
export const REPO_ROOT = process.env.PORTAL_REPO_ROOT ? path.resolve(process.env.PORTAL_REPO_ROOT) : path.resolve(PORTAL_DIR, '..', '..');
export const SKILL_DIR = path.join(REPO_ROOT, 'skills', 'create-app');
/** Every app created from the portal lives here, inside the standards repository. */
export const APPS_DIR = path.join(REPO_ROOT, 'apps');
export const DATA_DIR = process.env.PORTAL_DATA_DIR ?? path.join(PORTAL_DIR, 'data');
/** Requests (prompts) handed to the agent as files, one per run. Git-ignored with the rest of data/. */
export const BRIEF_DIR = path.join(DATA_DIR, 'briefs');
export const DIST_DIR = path.join(PORTAL_DIR, 'dist');

/** Listen address. 127.0.0.1 locally; a container sets 0.0.0.0 and publishes the port on 127.0.0.1 behind a proxy. */
export const HOST = process.env.PORTAL_BIND_HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PORTAL_PORT ?? 4800);
export const DEV_PORT = 5173;
