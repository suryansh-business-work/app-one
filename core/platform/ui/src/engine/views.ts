import { useCallback, useEffect, useState } from 'react';
import { orgApi, request } from '../api.ts';
import { asError, useOrgSlug } from './org.ts';

/**
 * Saved table views, per person and table (core/platform/README.md, "Saved table views"):
 *
 *   GET    /api/o/:org/views/:table                                          → { items: View[] }  the default first, then by name
 *   POST   /api/o/:org/views/:table       { name, state, isDefault? }        → 201 View; 422 { fields: { name } }
 *   PUT    /api/o/:org/views/:table/:id   { name?, state?, isDefault?, version } → View; 409 on a stale version
 *   DELETE /api/o/:org/views/:table/:id                                      → 204
 *
 * `state` is the table's own JSON (at most 16 KB); saving a view as the default clears the others'. Table ids are
 * `a-z 0-9 . _ -`, at most 80 characters.
 */
export type TableView<S = unknown> = {
  id: string;
  table: string;
  name: string;
  state: S;
  isDefault: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type TableViewPatch<S> = { name?: string; state?: S; isDefault?: boolean };

export const viewsPath = (org: string, table: string) => `${orgApi(org)}/views/${encodeURIComponent(table)}`;
export const viewPath = (org: string, table: string, id: string) => `${viewsPath(org, table)}/${encodeURIComponent(id)}`;

export const listViews = <S>(org: string, table: string, signal?: AbortSignal) =>
  request<{ items: TableView<S>[] }>(viewsPath(org, table), { signal }).then((page) => page.items);
export const createView = <S>(org: string, table: string, view: { name: string; state: S; isDefault?: boolean }) =>
  request<TableView<S>>(viewsPath(org, table), { method: 'POST', body: view });
export const updateView = <S>(org: string, table: string, view: Pick<TableView, 'id' | 'version'>, patch: TableViewPatch<S>) =>
  request<TableView<S>>(viewPath(org, table, view.id), { method: 'PUT', body: { ...patch, version: view.version } });
export const deleteView = (org: string, table: string, id: string) => request<void>(viewPath(org, table, id), { method: 'DELETE' });

export type TableViews<S> = {
  /** The person's views of this table, the default first. */
  views: TableView<S>[];
  loading: boolean;
  error: Error | null;
  create: (view: { name: string; state: S; isDefault?: boolean }) => Promise<TableView<S>>;
  update: (view: TableView<S>, patch: TableViewPatch<S>) => Promise<TableView<S>>;
  remove: (view: TableView<S>) => Promise<void>;
  reload: () => void;
};

/**
 * The signed-in person's saved views of one table. Every change re-reads the list, since saving a default changes
 * the others. Off (`enabled: false`) or outside an organization it holds no views.
 */
export function useTableViews<S>(table: string, options: { org?: string; enabled?: boolean } = {}): TableViews<S> {
  const org = useOrgSlug(options.org);
  const on = options.enabled !== false && org !== null;
  const [views, setViews] = useState<TableView<S>[]>([]);
  const [loading, setLoading] = useState(on);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!on) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    listViews<S>(org!, table, controller.signal)
      .then((items) => { setViews(items); setError(null); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(asError(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [on, org, table, tick]);

  // The hook is off without an organization, so these only run with one.
  const create = useCallback(async (view: { name: string; state: S; isDefault?: boolean }) => {
    const made = await createView(org!, table, view);
    reload();
    return made;
  }, [org, table, reload]);
  const update = useCallback(async (view: TableView<S>, patch: TableViewPatch<S>) => {
    const saved = await updateView(org!, table, view, patch);
    reload();
    return saved;
  }, [org, table, reload]);
  const remove = useCallback(async (view: TableView<S>) => {
    await deleteView(org!, table, view.id);
    reload();
  }, [org, table, reload]);

  return { views: on ? views : [], loading, error, create, update, remove, reload };
}
