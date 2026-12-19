import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n/texts.ts';
import { orgApi, request, withQuery } from '../api.ts';
import { usePolling } from '../feedback/usePolling.ts';
import { asError, useOrgSlug } from './org.ts';
import { useOrgStream } from './stream.ts';

/**
 * Background jobs the engine runs in steps (core/platform/README.md, "Background jobs"): recalculate every score,
 * verify a file of emails, discover leads. Members see their own jobs and the kinds the portal shares; admins see all.
 *
 *   GET  /api/o/:org/jobs?kind=&status=&mine=1&dismissed=1&page=1&pageSize=25 → { items: Job[], total, page, pageSize }
 *   GET  /api/o/:org/jobs/:id                → Job
 *   POST /api/o/:org/jobs/:id/cancel         → Job (cancelled); 409 when it is not running
 *   POST /api/o/:org/jobs/:id/retry          → 201 Job: a new job with the same kind, label, url and params
 *   POST /api/o/:org/jobs/:id/dismiss        → 204: hidden from the drawer; 409 while running
 *   POST /api/o/:org/jobs/dismiss-finished   → { dismissed }: the viewer's own finished jobs
 *   live event `job`                         → Job, on every change
 */
export type JobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export type JobFailure = { id: string; message: string };

export type Job = {
  id: string;
  /** What runs it, e.g. `lead-rescore`. */
  kind: string;
  /** "Recalculate scores of 240 creator leads". */
  label: string;
  /** The page it was started from (`/o/acme/leads`), or "". */
  url: string;
  status: JobStatus;
  /** Items to process (0 while not known). */
  total: number;
  succeeded: number;
  failed: number;
  /** 0..1 = (succeeded + failed) / total; null while the total is 0. */
  percent: number | null;
  /** The first 20 failed items. */
  failures: JobFailure[];
  /** The kind's own counters (found, saved, …). */
  stats: Record<string, number>;
  params: unknown;
  result: unknown;
  /** Why it failed or was cancelled, else "". */
  errorMessage: string;
  startedBy: string;
  retryOf: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  dismissed: boolean;
  /** Started by the viewer. */
  mine: boolean;
  /** The viewer may cancel it (running, and theirs or they are an admin). */
  canCancel: boolean;
};

export const isJobActive = (job: Pick<Job, 'status'>) => job.status === 'running';
/** Items done so far (succeeded and failed). */
export const jobProcessed = (job: Pick<Job, 'succeeded' | 'failed'>) => job.succeeded + job.failed;

export const jobsPath = (org: string) => `${orgApi(org)}/jobs`;
export const jobPath = (org: string, id: string) => `${jobsPath(org)}/${encodeURIComponent(id)}`;

export type JobsQuery = { mine?: boolean; kind?: string; status?: JobStatus; pageSize?: number };
export type JobsPage = { items: Job[]; total: number; page: number; pageSize: number };

export function listJobs(org: string, { mine = true, kind, status, pageSize = 20 }: JobsQuery = {}, signal?: AbortSignal): Promise<JobsPage> {
  const params = new URLSearchParams();
  if (kind) params.set('kind', kind);
  if (status) params.set('status', status);
  if (mine) params.set('mine', '1');
  params.set('pageSize', String(pageSize));
  return request<JobsPage>(withQuery(jobsPath(org), params.toString()), { signal });
}
export const getJob = (org: string, id: string, signal?: AbortSignal) => request<Job>(jobPath(org, id), { signal });
export const cancelJob = (org: string, id: string) => request<Job>(`${jobPath(org, id)}/cancel`, { method: 'POST', body: {} });
export const retryJob = (org: string, id: string) => request<Job>(`${jobPath(org, id)}/retry`, { method: 'POST', body: {} });
export const dismissJob = (org: string, id: string) => request<void>(`${jobPath(org, id)}/dismiss`, { method: 'POST', body: {} });
export const dismissFinishedJobs = (org: string) => request<{ dismissed: number }>(`${jobsPath(org)}/dismiss-finished`, { method: 'POST', body: {} });

const isJob = (value: unknown): value is Job => typeof value === 'object' && value !== null && typeof (value as Job).id === 'string' && typeof (value as Job).status === 'string';

/** Puts a changed job into a newest-first list (replacing the old copy; a dismissed job leaves it). */
export function mergeJob(items: readonly Job[], job: Job): Job[] {
  if (job.dismissed) return items.filter((item) => item.id !== job.id);
  const at = items.findIndex((item) => item.id === job.id);
  if (at === -1) return [job, ...items];
  const next = [...items];
  next[at] = job;
  return next;
}

export type JobsState = {
  items: Job[];
  /** Running jobs. */
  active: Job[];
  loading: boolean;
  error: Error | null;
  reload: () => void;
  cancel: (id: string) => Promise<Job>;
  /** Starts the job again (a new job); resolves to it. */
  retry: (id: string) => Promise<Job>;
  dismiss: (id: string) => Promise<void>;
  /** Hides the viewer's own finished jobs; resolves to how many. */
  dismissFinished: () => Promise<number>;
  /** Shows a job the page just started, before the server lists it. */
  track: (job: Job) => void;
};

const noOrg = () => new Error(t('No organization is open.'));

/**
 * The signed-in person's jobs (or every job they may see with `mine: false`), kept live: `job` events update the list
 * in place, a resync or reconnect re-reads it, and while a job runs it is also re-read every `pollMs` (5 s) in case the
 * stream is down.
 */
export function useJobs(query: JobsQuery & { org?: string; pollMs?: number; enabled?: boolean } = {}): JobsState {
  const org = useOrgSlug(query.org);
  const { mine = true, kind, status, pageSize = 20, pollMs = 5000, enabled = true } = query;
  const [items, setItems] = useState<Job[]>([]);
  const [loading, setLoading] = useState(enabled && org !== null);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!org || !enabled) return undefined;
    const controller = new AbortController();
    setLoading(true);
    listJobs(org, { mine, kind, status, pageSize }, controller.signal)
      .then((page) => { setItems(page.items ?? []); setError(null); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(asError(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [org, mine, kind, status, pageSize, tick, enabled]);

  useOrgStream({
    job: (data) => {
      // The stream carries every job the person may read; the list keeps the ones its query asks for.
      if (!isJob(data) || (kind && data.kind !== kind) || (status && data.status !== status) || (mine && !data.mine)) return;
      setItems((current) => mergeJob(current, data).slice(0, pageSize));
    },
  }, { org: org ?? undefined, enabled, onResync: reload });

  const active = useMemo(() => items.filter(isJobActive), [items]);
  usePolling(reload, { intervalMs: pollMs, enabled: enabled && active.length > 0 });

  const cancel = useCallback(async (id: string) => {
    if (!org) throw noOrg();
    const job = await cancelJob(org, id);
    setItems((current) => mergeJob(current, job));
    return job;
  }, [org]);
  const retry = useCallback(async (id: string) => {
    if (!org) throw noOrg();
    const job = await retryJob(org, id);
    setItems((current) => mergeJob(current, job));
    return job;
  }, [org]);
  const dismiss = useCallback(async (id: string) => {
    if (!org) throw noOrg();
    await dismissJob(org, id);
    setItems((current) => current.filter((job) => job.id !== id));
  }, [org]);
  const dismissFinished = useCallback(async () => {
    if (!org) throw noOrg();
    const { dismissed } = await dismissFinishedJobs(org);
    setItems((current) => current.filter((job) => !job.mine || isJobActive(job)));
    return dismissed;
  }, [org]);
  const track = useCallback((job: Job) => setItems((current) => mergeJob(current, job)), []);

  return { items, active, loading, error, reload, cancel, retry, dismiss, dismissFinished, track };
}

/** One job, live (stream events, plus a 3 s re-read while it runs). `null` id = nothing to follow. */
export function useJob(id: string | null, options: { org?: string; pollMs?: number; onDone?: (job: Job) => void } = {}) {
  const org = useOrgSlug(options.org);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const onDone = useRef(options.onDone);
  onDone.current = options.onDone;
  const wasActive = useRef(false);

  const apply = useCallback((next: Job) => {
    setJob(next);
    if (isJobActive(next)) wasActive.current = true;
    else if (wasActive.current) {
      wasActive.current = false;
      onDone.current?.(next);
    }
  }, []);

  const read = useCallback(async () => {
    if (!org || !id) return;
    try {
      apply(await getJob(org, id));
      setError(null);
    } catch (err) {
      setError(asError(err));
    }
  }, [org, id, apply]);

  useEffect(() => {
    setJob(null);
    wasActive.current = false;
    void read();
  }, [read]);

  useOrgStream({ job: (data) => { if (isJob(data) && data.id === id) apply(data); } }, { org: org ?? undefined, enabled: id !== null, onResync: () => void read() });
  usePolling(read, { intervalMs: options.pollMs ?? 3000, enabled: id !== null && (job === null || isJobActive(job)) });

  return { job, error, reload: read };
}
