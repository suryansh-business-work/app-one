import type { Db } from 'mongodb';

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
