import { useEffect, useRef } from 'react';

export type PollingOptions = {
  /** Milliseconds between runs (at least 1000). */
  intervalMs: number;
  /** Polls only while true (for example "while a job is running"). */
  enabled?: boolean;
  /** Also run once as soon as polling starts. */
  immediate?: boolean;
  /** Keep polling while the tab is hidden; by default it pauses and runs once when the tab comes back. */
  whileHidden?: boolean;
};

/**
 * Runs `callback` every `intervalMs` while `enabled`. A run that is still going (an async callback) is never started
 * again on top of itself; the next one waits for it. Pauses while the tab is hidden, and catches up once when it is
 * shown again. The latest `callback` is always used, so it need not be memoised.
 */
export function usePolling(callback: () => unknown, { intervalMs, enabled = true, immediate = false, whileHidden = false }: PollingOptions): void {
  const latest = useRef(callback);
  latest.current = callback;

  useEffect(() => {
    if (!enabled) return undefined;
    const every = Math.max(1000, intervalMs);
    let running = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const hidden = () => !whileHidden && document.visibilityState === 'hidden';
    const run = async () => {
      if (running) return;
      running = true;
      try {
        await latest.current();
      } catch {
        // The callback reports its own errors; polling carries on.
      } finally {
        running = false;
      }
    };
    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(async () => {
        if (!hidden()) await run();
        schedule();
      }, every);
    };
    const onVisible = () => {
      if (!hidden()) void run();
    };

    if (immediate) void run();
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, intervalMs, immediate, whileHidden]);
}
