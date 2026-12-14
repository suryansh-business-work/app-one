import { useCallback, useEffect, useRef, useState } from 'react';
import { orgApi, request } from '../api.ts';
import { asError, useOrgSlug } from './org.ts';

/**
 * Per-person layouts kept by the engine (core/platform/README.md, "Dashboard layouts"): any JSON a board or screen
 * keeps for one person, mirrored in localStorage so the screen paints in its saved shape at once.
 *
 *   GET    /api/o/:org/layouts/:board   → { board, layout: unknown | null, updatedAt: string | null }
 *   PUT    /api/o/:org/layouts/:board   { layout } (at most 64 KB) → the same
 *   DELETE /api/o/:org/layouts/:board   → 204 (back to the default)
 *
 * Board ids are `a-z 0-9 . _ -`, at most 80 characters (`crm-home`, `crm.leads.cards`).
 */
export const layoutPath = (org: string, board: string) => `${orgApi(org)}/layouts/${encodeURIComponent(board)}`;

export type StoredLayout<T> = { board: string; layout: T | null; updatedAt: string | null };

const cacheKey = (org: string, board: string) => `dashapp.layout.${org}.${board}`;

export function readCachedLayout<T>(org: string, board: string): T | null {
  try {
    const raw = localStorage.getItem(cacheKey(org, board));
    return raw ? (JSON.parse(raw) as { layout: T }).layout : null;
  } catch {
    return null;
  }
}

export function writeCachedLayout<T>(org: string, board: string, layout: T | null): void {
  try {
    if (layout === null) localStorage.removeItem(cacheKey(org, board));
    else localStorage.setItem(cacheKey(org, board), JSON.stringify({ layout }));
  } catch {
    // Private mode or a full quota: the server copy is still the real one.
  }
}

/** Reads one saved layout; null when the person never saved one. */
export async function loadLayout<T>(org: string, board: string, signal?: AbortSignal): Promise<T | null> {
  const stored = await request<StoredLayout<T>>(layoutPath(org, board), { signal });
  return stored.layout ?? null;
}

export async function saveLayout<T>(org: string, board: string, layout: T): Promise<void> {
  writeCachedLayout(org, board, layout);
  await request(layoutPath(org, board), { method: 'PUT', body: { layout } });
}

/** Forgets the saved layout (the board goes back to its default). */
export async function resetLayout(org: string, board: string): Promise<void> {
  writeCachedLayout(org, board, null);
  await request(layoutPath(org, board), { method: 'DELETE' });
}

export type SavedLayout<T> = {
  /** The saved layout (this browser's copy until the server answers), or null. */
  value: T | null;
  /** True until the server has answered once. */
  loading: boolean;
  error: Error | null;
  save: (value: T) => Promise<void>;
  reset: () => Promise<void>;
};

/**
 * One saved layout of the open organization: `const layout = useSavedLayout<LayoutItem[]>('crm-home')`.
 * `validate` drops a stored value of the wrong shape (an older release's), so callers can trust `value`.
 */
export function useSavedLayout<T>(board: string, options: { org?: string; validate?: (value: unknown) => value is T } = {}): SavedLayout<T> {
  const org = useOrgSlug(options.org);
  const validate = useRef(options.validate);
  validate.current = options.validate;
  const check = useCallback((value: unknown): T | null => {
    if (value == null) return null;
    return !validate.current || validate.current(value) ? (value as T) : null;
  }, []);

  const [value, setValue] = useState<T | null>(() => (org ? check(readCachedLayout<unknown>(org, board)) : null));
  const [loading, setLoading] = useState(org !== null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!org) {
      setLoading(false);
      return undefined;
    }
    setValue(check(readCachedLayout<unknown>(org, board)));
    const controller = new AbortController();
    setLoading(true);
    loadLayout<unknown>(org, board, controller.signal)
      .then((stored) => {
        const next = check(stored);
        setValue(next);
        writeCachedLayout(org, board, next);
        setError(null);
      })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(asError(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [org, board, check]);

  const save = useCallback(async (next: T) => {
    setValue(next);
    if (org) await saveLayout(org, board, next);
  }, [org, board]);

  const reset = useCallback(async () => {
    setValue(null);
    if (org) await resetLayout(org, board);
  }, [org, board]);

  return { value, loading, error, save, reset };
}
