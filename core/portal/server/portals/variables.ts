import type { Environment } from '../catalog/index.ts';
import { decryptSecret } from '../secrets.ts';
import { ensureModules, openPortalDb } from './database.ts';
import { TECH_PORTAL } from './defs/tech.ts';

export type CustomVariable = { name: string; value: string; sensitive: boolean };
type VariableDoc = { name: string; environment: string; value: { enc: string } | null; sensitive: boolean };

/**
 * The Tech portal's custom variables for one environment, decrypted (server only). A value set for this environment
 * replaces the "all environments" value with the same name.
 */
export async function customVariables(appId: string, environment: Environment): Promise<CustomVariable[]> {
  const module = TECH_PORTAL.modules.find((item) => item.id === 'variables');
  if (!module) return [];
  const target = await openPortalDb(appId, TECH_PORTAL.id);
  await ensureModules(target, [module]);
  const docs = await target.db.collection<VariableDoc>(module.id)
    .find({ deletedAt: null, environment: { $in: ['all', environment] } })
    .toArray();
  const byName = new Map<string, CustomVariable>();
  for (const doc of docs.sort((a, b) => Number(a.environment !== 'all') - Number(b.environment !== 'all'))) {
    if (doc.value) byName.set(doc.name, { name: doc.name, value: decryptSecret(doc.value.enc), sensitive: doc.sensitive });
  }
  return [...byName.values()];
}
