/** A fixed-window request limit per key (an IP address), in memory like the sign-in limits in auth.ts. */
import { HttpError } from './validate.ts';

const MAX_KEYS = 10_000;

export function requestLimit(max: number, windowMs: number, message = 'Too many requests. Wait a minute and try again.'): (key: string, now?: number) => void {
  const windows = new Map<string, { count: number; until: number }>();
  return (key, now = Date.now()) => {
    let current = windows.get(key);
    if (!current || current.until <= now) {
      if (windows.size >= MAX_KEYS) for (const [k, w] of windows) if (w.until <= now) windows.delete(k);
      // Still full of live windows: start over instead of growing without end.
      if (windows.size >= MAX_KEYS) windows.clear();
      current = { count: 0, until: now + windowMs };
      windows.set(key, current);
    }
    current.count += 1;
    if (current.count > max) throw new HttpError(429, message);
  };
}
