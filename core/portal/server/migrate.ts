import type { Db } from 'mongodb';
import { getDef, slotMembers, type Scope } from './catalog/index.ts';
import { repairSlot } from './integrationDefaults.ts';

type LegacyDoc = { _id: string; values: Record<string, string>; secrets: Record<string, { enc: string; hint: string }>; updatedAt: Date; updatedBy: string };

/** Moves settings saved by the earlier single-scope Integrations page into the global, environment-aware store. */
export async function migrateLegacyIntegrations(db: Db): Promise<void> {
  const legacy = await db.collection<LegacyDoc>('integrations').find().toArray();
  for (const doc of legacy) {
    const id = `global:portal:${doc._id}`;
    const exists = await db.collection('integrationConfigs').findOne({ _id: id as never });
    if (!exists) {
      await db.collection('integrationConfigs').insertOne({
        _id: id as never, scope: 'global', scopeId: 'portal', integrationId: doc._id, enabled: true, mode: 'override', updatedAt: new Date(),
        envs: { shared: { values: doc.values, secrets: doc.secrets, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy, lastTest: null } },
      });
    }
    await db.collection('integrations').deleteOne({ _id: doc._id as never });
  }
}

type DefaultDoc = { _id: string; scope: Scope; scopeId: string; integrationId: string; enabled: boolean; isDefault?: boolean; createdAt?: Date; updatedAt: Date };

/**
 * Gives every slot that has active integrations but no default one (the oldest), and keeps only the oldest default
 * where several are set. Safe to run on every start.
 */
export async function migrateIntegrationDefaults(db: Db): Promise<number> {
  const collection = db.collection<DefaultDoc>('integrationConfigs');
  const docs = await collection.find({}, { projection: { scope: 1, scopeId: 1, integrationId: 1, enabled: 1, isDefault: 1, createdAt: 1, updatedAt: 1 } }).toArray();
  const groups = new Map<string, DefaultDoc[]>();
  for (const doc of docs) {
    const def = getDef(doc.integrationId);
    if (!def) continue;
    const key = `${doc.scope}:${doc.scopeId}:${def.slot}`;
    groups.set(key, [...(groups.get(key) ?? []), doc]);
  }
  let changed = 0;
  for (const members of groups.values()) {
    const first = members[0];
    const slot = first ? getDef(first.integrationId)?.slot : undefined;
    if (!first || !slot) continue;
    const order = slotMembers(slot, first.scope).map((def) => def.id);
    const { set, clear } = repairSlot(members.map((doc) => ({ id: doc.integrationId, enabled: doc.enabled, isDefault: doc.isDefault ?? false, since: (doc.createdAt ?? doc.updatedAt).getTime() })), order);
    const ids = (list: string[]) => members.filter((doc) => list.includes(doc.integrationId)).map((doc) => doc._id);
    if (clear.length) changed += (await collection.updateMany({ _id: { $in: ids(clear) } }, { $set: { isDefault: false } })).modifiedCount;
    if (set) changed += (await collection.updateMany({ _id: { $in: ids([set]) } }, { $set: { isDefault: true } })).modifiedCount;
  }
  return changed;
}
