/** Data that a portal's own routes make, for pages the plain module records cannot fill. */
import type { Db } from 'mongodb';
import type { Api } from '../api.ts';

export type SeedContext = { api: Api; db: Db; ids: Map<string, string[]>; owner: string; org: string };
export type ExtraSeed = {
  /** Modules this seed fills itself (their ids go into `ids`). */
  covers?: string[];
  run: (context: SeedContext) => Promise<void>;
};

export const extraSeeds: Readonly<Record<string, ExtraSeed | undefined>> = {
  // The list and the editor need a workflow with a drawing, which only the portal's own route makes.
  workflows: { run: async ({ api }) => { await api.must('POST', '/flows', { template: 'lead-follow-up' }); } },
};
