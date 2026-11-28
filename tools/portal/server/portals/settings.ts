import type { PublicUser } from '../auth.ts';
import { getDb } from '../db.ts';
import { HttpError, parseInput } from '../validate.ts';
import { customizationProblems, customizationSchema, effectiveModule, EMPTY_CUSTOMIZATION, type ModuleCustomization } from './customize.ts';
import type { ModuleDef, ModuleField, PortalDef } from './types.ts';

export type SecretDoc = { enc: string; hint: string };
/** Where a portal's records live. No uri: the portal's own MongoDB server. No dbName: the derived per-app name. */
export type DatabaseBinding = { uri?: SecretDoc | null; dbName?: string | null };

/** Stored in the portal database (not the app database), so a custom connection string can always be found. */
type PortalSettingsDoc = {
  _id: string; appId: string; portalId: string;
  modules?: Record<string, ModuleCustomization>;
  database?: DatabaseBinding;
  updatedAt: Date; updatedBy: string;
};

const collection = () => getDb().collection<PortalSettingsDoc>('portalSettings');
const docId = (appId: string, portalId: string) => `${appId}:${portalId}`;

export async function readPortalSettings(appId: string, portalId: string): Promise<PortalSettingsDoc | null> {
  return collection().findOne({ _id: docId(appId, portalId) });
}

export function customizationOf(settings: PortalSettingsDoc | null, moduleId: string): ModuleCustomization {
  const saved = settings?.modules?.[moduleId];
  return saved ? { fields: saved.fields ?? [], options: saved.options ?? {} } : EMPTY_CUSTOMIZATION;
}

/** The portal's modules as this app sees them (built-in definition plus the app's custom fields and options). */
export function modulesFor(portal: PortalDef, settings: PortalSettingsDoc | null): ModuleDef[] {
  return portal.modules.map((module) => (module.customizable ? effectiveModule(module, customizationOf(settings, module.id)) : module));
}

export async function updatePortalSettings(appId: string, portalId: string, set: Record<string, unknown>, user: PublicUser): Promise<void> {
  await collection().updateOne(
    { _id: docId(appId, portalId) },
    { $set: { ...set, updatedAt: new Date(), updatedBy: user.email }, $setOnInsert: { appId, portalId } },
    { upsert: true },
  );
}

/** Saves one module's custom fields and edited options after checking them against the built-in definition. */
export async function saveCustomization(appId: string, portal: PortalDef, moduleId: string, body: unknown, user: PublicUser): Promise<void> {
  const module = portal.modules.find((item) => item.id === moduleId);
  if (!module) throw new HttpError(404, 'Unknown module');
  if (!module.customizable) throw new HttpError(400, `${module.name} cannot be customized`);
  const input: ModuleCustomization = parseInput(customizationSchema, body);
  const problems = customizationProblems(module, input);
  if (problems.length) throw new HttpError(400, problems.join('; '));
  const fields: ModuleField[] = input.fields.map((field) => ({ ...field, custom: true }));
  await updatePortalSettings(appId, portal.id, { [`modules.${moduleId}`]: { fields, options: input.options } }, user);
}

export async function removeAppSettings(appId: string): Promise<void> {
  await collection().deleteMany({ appId });
}
