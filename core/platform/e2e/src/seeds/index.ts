/** Data that a portal's own routes make, for pages the plain module records cannot fill. */
import type { Db } from 'mongodb';
import type { Api } from '../api.ts';
import { B, people } from '../people.ts';

export type SeedContext = { api: Api; db: Db; ids: Map<string, string[]>; owner: string; org: string };
export type ExtraSeed = {
  /** Modules this seed fills itself (their ids go into `ids`). */
  covers?: string[];
  run: (context: SeedContext) => Promise<void>;
};

export const extraSeeds: Readonly<Record<string, ExtraSeed | undefined>> = {
  // Goals, trainings and documents are only for people on record: organization B, where records.spec.ts works, has its owner.
  hr: {
    run: async ({ db }) => {
      const { email } = people.stranger;
      const now = new Date();
      await db.collection<{ _id: string }>('employees').insertOne({
        _id: 'employee-of-b', orgId: B.slug, values: { name: 'Owner of B', email, employeeCode: 'B-1', status: 'active' },
        createdAt: now, updatedAt: now, createdBy: email, updatedBy: email, version: 1, deletedAt: null, source: null,
      } as { _id: string });
    },
  },
  // The list and the editor need a workflow with a drawing, which only the portal's own route makes.
  workflows: { run: async ({ api }) => { await api.must('POST', '/flows', { template: 'lead-follow-up' }); } },
};
