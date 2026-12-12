import { HttpError } from '../validate.ts';

const TIMEOUT_MS = 15_000;

/** fetch with a timeout and a readable error naming the service, per standards/API_RELIABILITY.md. */
export async function fetchService(service: string, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'could not be reached';
    throw new HttpError(502, `${service} ${reason}. Check your network connection and try again.`);
  }
}

/** Runs async tasks with limited concurrency. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    const index = next++;
    if (index >= items.length) return;
    results[index] = await task(items[index] as T);
    return worker();
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** ISO dates (YYYY-MM-DD) for the `days` days ending `offset` days before today, oldest first. */
export function recentDates(days: number, offset: number): string[] {
  return Array.from({ length: days }, (_, i) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - offset - (days - 1 - i));
    return date.toISOString().slice(0, 10);
  });
}

/** Reads a string or number from untyped API JSON; anything else becomes ''. */
export function text(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' ? String(value) : '';
}
