/** Translating with the organization's AI: starts the job, follows it, and says when it is done. */
import { notifyError, notifySuccess, t, tn, useJobs, usePortal, type Job } from '@dashapp/platform-ui';
import { useEffect, useRef, useState } from 'react';
import { translateTexts } from './api.ts';

/** The kind of the portal's AI jobs. */
export const JOB = 'translate';

export type Order = Parameters<typeof translateTexts>[1];

/** The running translations, and `start` for one more. `onDone` runs when the last one ends: the texts changed. */
export function useTranslating(onDone: () => void): { running: Job[]; start: (order: Order) => Promise<void>; starting: boolean; cancel: (id: string) => Promise<Job> } {
  const { org } = usePortal();
  const jobs = useJobs({ kind: JOB, pageSize: 5 });
  const [starting, setStarting] = useState(false);
  const before = useRef(0);
  const done = useRef(onDone);
  done.current = onDone;
  const running = jobs.active.length;

  useEffect(() => {
    if (before.current > 0 && running === 0) done.current();
    before.current = running;
  }, [running]);

  const start = async (order: Order) => {
    setStarting(true);
    try {
      const job = await translateTexts(org.slug, order);
      jobs.track(job);
      notifySuccess(tn(job.total, 'AI translates {{count}} text. It then waits for review.', 'AI translates {{count}} texts. They then wait for review.'));
    } catch (error) {
      notifyError(t('The translation did not start: {{message}}', { message: (error as Error).message }));
    } finally {
      setStarting(false);
    }
  };
  return { running: jobs.active, start, starting, cancel: jobs.cancel };
}
