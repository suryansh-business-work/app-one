import type { Job } from './jobs.ts';

/** What the pages of a portal tell each other: a job somebody started, records that changed behind a list. */
const STARTED = 'dashapp:job-started';
const CHANGED = 'dashapp:records-changed';

/** Shows a job a page just started in the header, before the server lists it. */
export const jobStarted = (job: Job) => void window.dispatchEvent(new CustomEvent<Job>(STARTED, { detail: job }));
/** Tells the lists of a module that its records changed behind them. */
export const recordsChanged = (module: string) => void window.dispatchEvent(new CustomEvent<string>(CHANGED, { detail: module }));

function listen<T>(name: string, hear: (detail: T) => void) {
  const on = (event: Event) => hear((event as CustomEvent<T>).detail);
  window.addEventListener(name, on);
  return () => window.removeEventListener(name, on);
}
export const onJobStarted = (hear: (job: Job) => void) => listen(STARTED, hear);
export const onRecordsChanged = (module: string, hear: () => void) => listen<string>(CHANGED, (changed) => { if (changed === module) hear(); });
