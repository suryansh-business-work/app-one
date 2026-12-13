import { randomUUID } from 'node:crypto';
import type { EnvKey, Scope } from './catalog/index.ts';
import { getDb } from './db.ts';
import type { TestLevel } from './integrations.ts';

/** Every connection test run, kept 180 days (TTL index on `at`, see db.ts). */
export type TestRun = { _id: string; scope: Scope; scopeId: string; integrationId: string; env: EnvKey; level: TestLevel; message: string; ms: number; by: string; at: Date };
export type TestRunView = Omit<TestRun, '_id' | 'at'> & { id: string; at: number };

export const TEST_LOG_DAYS = 180;
export const MAX_TEST_RUNS = 1000;
const runs = () => getDb().collection<TestRun>('integrationTests');

export async function logTest(run: Omit<TestRun, '_id' | 'at'>): Promise<void> {
  await runs().insertOne({ _id: randomUUID(), ...run, at: new Date() });
}

/** Newest first. Without a scope: every run of every scope (super-admin download). */
export async function listTests(filter: { scope?: Scope; scopeId?: string; integrationId?: string }, limit: number): Promise<TestRunView[]> {
  const query: Partial<Pick<TestRun, 'scope' | 'scopeId' | 'integrationId'>> = {};
  if (filter.scope) query.scope = filter.scope;
  if (filter.scopeId) query.scopeId = filter.scopeId;
  if (filter.integrationId) query.integrationId = filter.integrationId;
  const docs = await runs().find(query).sort({ at: -1 }).limit(Math.min(Math.max(limit, 1), MAX_TEST_RUNS)).toArray();
  return docs.map(({ _id, at, ...rest }) => ({ id: _id, ...rest, at: at.getTime() }));
}
