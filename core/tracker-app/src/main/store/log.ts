import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

/** Facts a log line may hold: short codes and numbers. Texts people wrote, window titles and tokens have no place in it. */
export type Facts = Readonly<Record<string, string | number | boolean | null>>;
export type Log = (event: string, facts?: Facts) => void;

const MAX_BYTES = 1_000_000;

/** What could be a secret or an address of a person is left out, whatever the caller sends. */
const clean = (value: string | number | boolean | null) =>
  (typeof value === 'string' ? value.replace(/dtk_\S+/g, '[token]').replace(/\S+@\S+/g, '[email]').slice(0, 200) : value);

/** Appends lines to one file, and keeps the one before it. A disk that refuses must not stop the app. */
export function fileLog(path: string, now: () => number): Log {
  return (event, facts = {}) => {
    const safe = Object.fromEntries(Object.entries(facts).map(([key, value]) => [key, clean(value)]));
    try {
      mkdirSync(dirname(path), { recursive: true });
      if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(path, `${path}.old`);
      appendFileSync(path, `${JSON.stringify({ at: new Date(now()).toISOString(), event, ...safe })}\n`, { mode: 0o600 });
    } catch {
      // Nothing better to do than go on.
    }
  };
}

/** The code or the kind of an error, never its whole text: that may quote what was sent. */
export function reasonOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return error instanceof Error ? error.name : 'unknown';
}
