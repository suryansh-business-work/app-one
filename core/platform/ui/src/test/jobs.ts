import type { Job } from '../engine/jobs.ts';
import { session } from './fixtures.ts';

/** A job as the engine sends it (running, 4 of 10 done, started by the sample session's user). */
export const jobFixture = (extra: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'crm.recalc', label: 'Recalculate scores', url: '', status: 'running',
  total: 10, succeeded: 4, failed: 0, percent: 0.4, failures: [], stats: {}, params: null, result: null, errorMessage: '',
  startedBy: session.user.email, retryOf: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
  finishedAt: null, dismissed: false, mine: true, canCancel: true, ...extra,
});
