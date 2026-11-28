import { createHash } from 'node:crypto';
import { MongoClient, MongoServerError, type Db } from 'mongodb';
import { getClient } from '../db.ts';
import { decryptSecret } from '../secrets.ts';
import { HttpError } from '../validate.ts';
import { buildIndexes, buildValidator, SCHEMA_VERSION } from './jsonSchema.ts';
import { requireProject } from './project.ts';
import { readPortalSettings, type DatabaseBinding } from './settings.ts';
import type { ModuleDef } from './types.ts';

/** An open portal database. `serverKey` identifies the server without revealing the connection string. */
export type PortalDb = { db: Db; name: string; defaultName: string; server: 'portal' | 'custom'; serverKey: string; hint: string | null };

const NAMESPACE_EXISTS = 48;
const external = new Map<string, Promise<MongoClient>>();
const ensured = new Map<string, Promise<void>>();
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
export const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error');

/**
 * Every app gets one MongoDB database per portal: app_<slug>_<id prefix>_<portal>, for example app_pet_care_6c744c26_crm.
 * The id prefix keeps names unique when a slug is reused after a project is deleted. At most 55 characters (limit 64).
 */
export function defaultDbName(appId: string, slug: string, portalId: string): string {
  const base = slug.replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_|_$/g, '').slice(0, 28) || 'app';
  return `app_${base}_${appId.slice(0, 8)}_${portalId}`;
}

/** Connects to a custom server once and reuses the client; a failed connection is not cached. */
export async function connectExternal(uri: string): Promise<MongoClient> {
  const key = sha(uri);
  let pending = external.get(key);
  if (!pending) {
    pending = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, appName: 'standards-portal' }).connect();
    external.set(key, pending);
    pending.catch(() => external.delete(key));
  }
  return pending;
}

export async function openPortalDb(appId: string, portalId: string, binding?: DatabaseBinding): Promise<PortalDb> {
  const project = requireProject(appId);
  const settings = binding ?? (await readPortalSettings(appId, portalId))?.database;
  const defaultName = defaultDbName(project.id, project.slug, portalId);
  // On the portal's own server the name is always derived, so it can never point at the portal database or another app's.
  if (!settings?.uri) return { db: getClient().db(defaultName), name: defaultName, defaultName, server: 'portal', serverKey: 'portal', hint: null };
  const name = settings.dbName || defaultName;
  const uri = decryptSecret(settings.uri.enc);
  try {
    const client = await connectExternal(uri);
    return { db: client.db(name), name, defaultName, server: 'custom', serverKey: sha(uri).slice(0, 16), hint: settings.uri.hint };
  } catch (error) {
    throw new HttpError(502, `Could not connect to the ${portalId} database server (${settings.uri.hint}): ${errorText(error)}`);
  }
}

async function ensureModule(db: Db, module: ModuleDef, hash: string): Promise<void> {
  const meta = db.collection<{ _id: string; hash: string }>('_meta');
  if ((await meta.findOne({ _id: module.id }))?.hash === hash) return;
  const validator = buildValidator(module);
  try {
    await db.createCollection(module.id, { validator, validationLevel: 'moderate', validationAction: 'error' });
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === NAMESPACE_EXISTS)) throw error;
    await db.command({ collMod: module.id, validator, validationLevel: 'moderate', validationAction: 'error' });
  }
  await db.collection(module.id).createIndexes(buildIndexes(module));
  await meta.updateOne(
    { _id: module.id },
    { $set: { hash, schemaVersion: SCHEMA_VERSION, fields: module.fields.map((field) => field.key), updatedAt: new Date() } },
    { upsert: true },
  );
}

/**
 * Creates each module's collection with its validator and indexes, or updates them after the module changed
 * (for example a new custom field). Idempotent and safe to run concurrently; the result is cached per process.
 */
export async function ensureModules(target: PortalDb, modules: readonly ModuleDef[]): Promise<void> {
  await Promise.all(modules.map((module) => {
    const hash = sha(JSON.stringify({ v: SCHEMA_VERSION, validator: buildValidator(module), indexes: buildIndexes(module) }));
    const key = `${target.serverKey}/${target.name}/${module.id}/${hash}`;
    let pending = ensured.get(key);
    if (!pending) {
      pending = ensureModule(target.db, module, hash);
      ensured.set(key, pending);
      pending.catch(() => ensured.delete(key));
    }
    return pending;
  }));
}

/** Tests a connection string and database name without saving them. */
export async function testConnection(uri: string, dbName: string): Promise<void> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, appName: 'standards-portal' });
  try {
    await client.connect();
    await client.db(dbName).command({ ping: 1 });
  } finally {
    await client.close().catch(() => undefined);
  }
}

/**
 * Drops the app's portal databases on the portal's own server, including ones left behind after a portal moved to a
 * custom server (derived names on this server always belong to the app). Databases on custom servers belong to someone
 * else and are never dropped; the caller removes only their saved connection settings.
 */
export async function dropAppDatabases(appId: string, portalIds: readonly string[]): Promise<void> {
  const project = requireProject(appId);
  await Promise.all(portalIds.map((portalId) => getClient().db(defaultDbName(project.id, project.slug, portalId)).dropDatabase()));
}
