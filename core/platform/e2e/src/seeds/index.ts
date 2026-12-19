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
  // The plan of an event and the rule of a repeating one are kept beside the record: only the portal's own routes write them.
  bookings: {
    covers: ['events', 'series'],
    run: async ({ api, ids }) => {
      const on = (days: number) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T18:00`;
      const plan = (title: string, days: number) => ({ title, description: 'Bring a mat.', start: on(days), minutes: 60, place: ids.get('places')![0], seats: 12, price: 15, public: true });
      const events: string[] = [];
      for (const [title, days] of [['Evening yoga', 3], ['A longer title that a real person could well type, with many words in it', 5], ['Open day', 8]] as const) {
        events.push((await api.must<{ record: { id: string } }>('POST', '/bookings/events', plan(title, days))).record.id);
      }
      await api.must('POST', `/bookings/events/${events[0]}/publish`, {});
      ids.set('events', events);
      const weekly = { plan: plan('Morning stretch', 4), rule: { every: 'week', interval: 1 }, publish: true };
      ids.set('series', [(await api.must<{ record: { id: string } }>('POST', '/bookings/series', weekly)).record.id]);
    },
  },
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
