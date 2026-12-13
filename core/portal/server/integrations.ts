import type { PublicUser } from './auth.ts';
import { buildSchema } from './catalog/schema.ts';
import { catalogFor, envKeysFor, fieldsFor, getDef, GROUPS, isSecret, slotInfo, slotMembers, type EnvKey, type IntegrationDef, type Scope, type SlotId } from './catalog/index.ts';
import { getDb } from './db.ts';
import { becomesDefaultOnEnable, inUseOf, makeDefault, repairSlot, slotStatus, type SlotMember, type SlotStatus } from './integrationDefaults.ts';
import { decryptSecret, encryptSecret } from './secrets.ts';
import { HttpError, parseInput } from './validate.ts';

export type TestLevel = 'success' | 'warning' | 'error';
export type SecretDoc = { enc: string; hint: string };
export type EnvDoc = { values: Record<string, string>; secrets: Record<string, SecretDoc>; updatedAt: Date; updatedBy: string; lastTest?: { level: TestLevel; message: string; at: Date } | null };
export type Mode = 'inherit' | 'override';
export type ConfigDoc = {
  _id: string; scope: Scope; scopeId: string; integrationId: string; enabled: boolean; mode: Mode; envs?: Partial<Record<EnvKey, EnvDoc>>; updatedAt: Date;
  /** The one integration of its slot this scope uses (when also enabled). See integrationDefaults.ts. */
  isDefault?: boolean;
  createdAt?: Date;
};

export type EnvView = {
  configured: boolean; values: Record<string, string>; secrets: Record<string, { saved: boolean; hint: string }>;
  updatedAt: number | null; updatedBy: string | null; lastTest: { level: TestLevel; message: string; at: number } | null;
};
export type IntegrationState = {
  id: string; scope: Scope; slot: SlotId; enabled: boolean; mode: Mode;
  /** Default of its slot in this scope; in use when also enabled. */
  isDefault: boolean; inUse: boolean;
  envs: Partial<Record<EnvKey, EnvView>>;
  /** App scope only: the global settings this app inherits. */
  global: { enabled: boolean; isDefault: boolean; envs: Partial<Record<EnvKey, EnvView>> } | null;
};
/** Which integration of a slot a scope uses. */
export type SlotUse = { group: string; slot: SlotId; inUse: string | null; defaultId: string | null; status: SlotStatus; active: string[] };

export const GLOBAL_ID = 'portal';
export const configs = () => getDb().collection<ConfigDoc>('integrationConfigs');
export const docId = (scope: Scope, scopeId: string, id: string) => `${scope}:${scopeId}:${id}`;

export function requireDef(id: string, scope: Scope): IntegrationDef {
  const def = getDef(id);
  if (!def?.scopes.includes(scope)) throw new HttpError(404, 'Unknown integration');
  return def;
}

export function requireEnv(def: IntegrationDef, env: string): EnvKey {
  if (!(envKeysFor(def) as string[]).includes(env)) throw new HttpError(404, `${def.name} has no ${env} settings`);
  return env as EnvKey;
}

/** A non-secret hint: a service account email for JSON keys, otherwise the last four characters. */
export function hintOf(secret: string): string {
  if (secret.trimStart().startsWith('{')) {
    try {
      const email = (JSON.parse(secret) as { client_email?: string }).client_email;
      if (email) return email;
    } catch {
      // Fall back to the generic hint.
    }
  }
  const compact = secret.replaceAll(/-----[A-Z ]+-----/g, '').replaceAll(/\s/g, '');
  return compact.length > 8 ? `…${compact.slice(-4)}` : '…';
}

function envView(def: IntegrationDef, scope: Scope, env: EnvDoc | undefined): EnvView {
  return {
    configured: env !== undefined,
    values: env?.values ?? {},
    secrets: Object.fromEntries(fieldsFor(def, scope).filter(isSecret).map((f) => [f.key, { saved: !!env?.secrets[f.key], hint: env?.secrets[f.key]?.hint ?? '' }])),
    updatedAt: env ? env.updatedAt.getTime() : null,
    updatedBy: env?.updatedBy ?? null,
    lastTest: env?.lastTest ? { ...env.lastTest, at: env.lastTest.at.getTime() } : null,
  };
}

function envViews(def: IntegrationDef, scope: Scope, doc: ConfigDoc | null): Partial<Record<EnvKey, EnvView>> {
  return Object.fromEntries(envKeysFor(def).map((key) => [key, envView(def, scope, doc?.envs?.[key])]));
}

export async function listStates(scope: Scope, scopeId: string): Promise<IntegrationState[]> {
  const defs = catalogFor(scope);
  const docs = await configs().find({ $or: [{ scope, scopeId }, ...(scope === 'app' ? [{ scope: 'global' as const, scopeId: GLOBAL_ID }] : [])] }).toArray();
  return defs.map((def) => {
    const own = docs.find((doc) => doc._id === docId(scope, scopeId, def.id)) ?? null;
    const globalDoc = scope === 'app' ? docs.find((doc) => doc._id === docId('global', GLOBAL_ID, def.id)) ?? null : null;
    const enabled = own?.enabled ?? false;
    const isDefault = own?.isDefault ?? false;
    return {
      id: def.id, scope, slot: def.slot, enabled, mode: own?.mode ?? 'inherit', isDefault, inUse: enabled && isDefault, envs: envViews(def, scope, own),
      global: scope === 'app' ? { enabled: globalDoc?.enabled ?? false, isDefault: globalDoc?.isDefault ?? false, envs: envViews(def, 'global', globalDoc) } : null,
    };
  });
}

export async function getState(scope: Scope, scopeId: string, id: string): Promise<IntegrationState> {
  const state = (await listStates(scope, scopeId)).find((item) => item.id === id);
  if (!state) throw new HttpError(404, 'Unknown integration');
  return state;
}

export async function upsert(scope: Scope, scopeId: string, id: string, update: Record<string, unknown>): Promise<void> {
  await configs().updateOne(
    { _id: docId(scope, scopeId, id) },
    { $set: { ...update, updatedAt: new Date() }, $setOnInsert: { scope, scopeId, integrationId: id, createdAt: new Date(), ...('enabled' in update ? {} : { enabled: true }), ...('mode' in update ? {} : { mode: scope === 'app' ? 'inherit' : 'override' }) } },
    { upsert: true },
  );
  const def = getDef(id);
  if (def && update.isDefault === undefined) await repairDefault(scope, scopeId, def.slot);
}

/** Keeps a slot valid after a change: one default at most, and an active integration becomes the default when none is. */
export async function repairDefault(scope: Scope, scopeId: string, slot: SlotId): Promise<void> {
  const { set, clear } = repairSlot(await slotMembersOf(scope, scopeId, slot), slotMembers(slot, scope).map((def) => def.id));
  if (clear.length) await configs().updateMany({ scope, scopeId, integrationId: { $in: clear } }, { $set: { isDefault: false } });
  if (set) await configs().updateOne({ _id: docId(scope, scopeId, set) }, { $set: { isDefault: true } });
}

/** The integrations of one slot in a scope that have a saved setting, as the pure default rules see them. */
export async function slotMembersOf(scope: Scope, scopeId: string, slot: SlotId): Promise<SlotMember[]> {
  const ids = slotMembers(slot, scope).map((def) => def.id);
  const docs = await configs().find({ scope, scopeId, integrationId: { $in: ids } }).toArray();
  return docs.map(memberOf);
}

export function memberOf(doc: ConfigDoc): SlotMember {
  return { id: doc.integrationId, enabled: doc.enabled, isDefault: doc.isDefault ?? false, since: (doc.createdAt ?? doc.updatedAt).getTime() };
}

/** Turns an integration on or off. Turning on in a slot without a default makes it the default. */
export async function setEnabled(scope: Scope, scopeId: string, id: string, enabled: boolean): Promise<IntegrationState> {
  const def = requireDef(id, scope);
  const makeItDefault = enabled && becomesDefaultOnEnable(await slotMembersOf(scope, scopeId, def.slot), id);
  await upsert(scope, scopeId, id, { enabled, ...(makeItDefault ? { isDefault: true } : {}) });
  return getState(scope, scopeId, id);
}

/** Makes an integration the default of its slot in this scope (and active); the others in the slot stop being default. */
export async function setDefault(scope: Scope, scopeId: string, id: string): Promise<IntegrationState[]> {
  const def = requireDef(id, scope);
  const after = makeDefault(await slotMembersOf(scope, scopeId, def.slot), id);
  const others = after.filter((member) => member.id !== id).map((member) => member.id);
  if (others.length) await configs().updateMany({ scope, scopeId, integrationId: { $in: others } }, { $set: { isDefault: false, updatedAt: new Date() } });
  await upsert(scope, scopeId, id, { enabled: true, isDefault: true });
  return listStates(scope, scopeId);
}

/** Per slot of a scope: the integration in use, the default and the active ones. Slots with nothing saved are left out. */
export async function slotUse(scope: Scope, scopeId: string): Promise<SlotUse[]> {
  const docs = await configs().find({ scope, scopeId }).toArray();
  const result: SlotUse[] = [];
  for (const group of GROUPS) {
    for (const slot of group.slots) {
      const ids = new Set(slotMembers(slot.id, scope).map((def) => def.id));
      if (!ids.size) continue;
      const members = docs.filter((doc) => ids.has(doc.integrationId)).map(memberOf);
      result.push({
        group: group.id, slot: slot.id, inUse: inUseOf(members), defaultId: members.find((member) => member.isDefault)?.id ?? null, status: slotStatus(members),
        active: members.filter((member) => member.enabled).map((member) => member.id),
      });
    }
  }
  return result;
}

/**
 * The integration a slot uses: globally, or for one app (its own default, no fallback to the global one, because an
 * app only uses integrations turned on for it).
 */
export async function inUse(slot: SlotId, appId?: string): Promise<string | null> {
  slotInfo(slot);
  return appId ? inUseOf(await slotMembersOf('app', appId, slot)) : inUseOf(await slotMembersOf('global', GLOBAL_ID, slot));
}

export async function setMode(appId: string, id: string, mode: Mode): Promise<IntegrationState> {
  requireDef(id, 'app');
  await upsert('app', appId, id, { mode, enabled: true });
  return getState('app', appId, id);
}

/** Saves one environment. Blank secrets keep the saved value; in app overrides any blank field inherits the global value. */
export async function saveEnv(scope: Scope, scopeId: string, id: string, env: string, body: unknown, user: PublicUser): Promise<IntegrationState> {
  const def = requireDef(id, scope);
  const key = requireEnv(def, env);
  const input = parseInput(buildSchema(def, scope, { blankSecretsAllowed: true, override: scope === 'app' }), body);
  const existing = (await configs().findOne({ _id: docId(scope, scopeId, id) }))?.envs?.[key];
  const doc = buildEnvDoc(def, scope, input, existing, user.email);
  await upsert(scope, scopeId, id, { [`envs.${key}`]: doc, ...(scope === 'app' ? { mode: 'override' } : {}) });
  return getState(scope, scopeId, id);
}

/**
 * One stored environment from validated input: secrets encrypted, blank secrets keep the saved value. Globally every
 * required secret must end up saved.
 */
export function buildEnvDoc(def: IntegrationDef, scope: Scope, input: Record<string, string>, existing: EnvDoc | undefined, by: string): EnvDoc {
  const values: Record<string, string> = {};
  const secrets: Record<string, SecretDoc> = {};
  for (const field of fieldsFor(def, scope)) {
    const value = input[field.key] ?? '';
    if (!isSecret(field)) values[field.key] = value;
    else if (value) secrets[field.key] = { enc: encryptSecret(value), hint: hintOf(value) };
    else {
      const saved = existing?.secrets[field.key];
      if (saved) secrets[field.key] = saved;
    }
  }
  if (scope === 'global') {
    const missing = fieldsFor(def, scope).filter((f) => isSecret(f) && f.required && !secrets[f.key]);
    if (missing.length) throw new HttpError(400, missing.map((f) => `${f.key}: Enter ${f.label.toLowerCase()}`).join('; '));
  }
  return { values, secrets, updatedAt: new Date(), updatedBy: by, lastTest: null };
}

export async function clearEnv(scope: Scope, scopeId: string, id: string, env: string): Promise<IntegrationState> {
  const def = requireDef(id, scope);
  await configs().updateOne({ _id: docId(scope, scopeId, id) }, { $unset: { [`envs.${requireEnv(def, env)}`]: '' } });
  return getState(scope, scopeId, id);
}

export async function recordTest(scope: Scope, scopeId: string, id: string, env: EnvKey, level: TestLevel, message: string): Promise<void> {
  await configs().updateOne({ _id: docId(scope, scopeId, id), [`envs.${env}`]: { $exists: true } }, { $set: { [`envs.${env}.lastTest`]: { level, message, at: new Date() } } });
}

function decrypt(env: EnvDoc | undefined): Record<string, string> {
  if (!env) return {};
  return { ...env.values, ...Object.fromEntries(Object.entries(env.secrets).map(([k, s]) => [k, decryptSecret(s.enc)])) };
}

const nonBlank = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));

/**
 * Effective settings with secrets decrypted (server only). For an app: its override fields over the global values,
 * or the global values when it inherits. Returns null when the integration is disabled or not configured.
 */
export async function resolve(id: string, env: EnvKey, appId?: string, options: { ignoreEnabled?: boolean } = {}): Promise<Record<string, string> | null> {
  const [globalDoc, appDoc] = await Promise.all([
    configs().findOne({ _id: docId('global', GLOBAL_ID, id) }),
    appId ? configs().findOne({ _id: docId('app', appId, id) }) : Promise.resolve(null),
  ]);
  const global = globalDoc && (globalDoc.enabled || options.ignoreEnabled) ? decrypt(globalDoc.envs?.[env]) : {};
  if (!appId) return Object.keys(global).length ? global : null;
  if (!appDoc || (!appDoc.enabled && !options.ignoreEnabled)) return null;
  const merged = appDoc.mode === 'override' ? { ...global, ...nonBlank(decrypt(appDoc.envs?.[env])) } : global;
  return Object.keys(merged).length ? merged : null;
}

export async function enabledAppIntegrations(appId: string): Promise<string[]> {
  return (await configs().find({ scope: 'app', scopeId: appId, enabled: true }).toArray()).map((doc) => doc.integrationId);
}

export async function removeAppIntegrations(appId: string): Promise<void> {
  await configs().deleteMany({ scope: 'app', scopeId: appId });
}

/** Shared store and tool accounts (Apple, Google Play, Expo, GitHub, Slack, Cloudflare). */
export async function maybeLoadIntegration(id: string): Promise<Record<string, string> | null> {
  return resolve(id, 'shared');
}

export async function loadIntegration(id: string): Promise<Record<string, string>> {
  const config = await maybeLoadIntegration(id);
  if (!config) throw new HttpError(400, `Set up and enable ${getDef(id)?.name ?? id} in Integrations first`);
  return config;
}

export async function isConfigured(id: string): Promise<boolean> {
  return (await maybeLoadIntegration(id)) !== null;
}
