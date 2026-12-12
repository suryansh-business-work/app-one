import { Alert, Button, LinearProgress, Skeleton, Stack, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import type { ModuleDef } from '../../../server/portals/types.ts';
import { api, useApi } from '../../api.ts';
import { moduleApi, type BoardColumn, type RecordPage, type RecordView } from './api.ts';
import { RecordBoard } from './RecordBoard.tsx';
import { RecordDialog } from './RecordDialog.tsx';
import { RecordTable, type Sort } from './RecordTable.tsx';
import { ModuleToolbar, type ModuleView } from './ModuleToolbar.tsx';

type Props = Readonly<{ projectId: string; portalId: string; module: ModuleDef }>;

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** A module's records: search, filters, table or board, create, edit, delete and restore. */
export function ModuleSection({ projectId, portalId, module }: Props) {
  const base = moduleApi(projectId, portalId, module.id);
  const [view, setView] = useState<ModuleView>('table');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [deleted, setDeleted] = useState(false);
  const [paging, setPaging] = useState({ page: 1, pageSize: 25 });
  const [sort, setSort] = useState<Sort>(module.defaultSort);
  const [editing, setEditing] = useState<RecordView | 'new' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const search = useDebounced(query, 300);

  const params = useMemo(() => {
    const next = new URLSearchParams({ q: search, page: String(paging.page), pageSize: String(paging.pageSize), sort: sort.field, dir: sort.dir });
    for (const [key, value] of Object.entries(filters)) if (value) next.set(`f.${key}`, value);
    if (deleted) next.set('deleted', '1');
    return next.toString();
  }, [search, paging, sort, filters, deleted]);
  const board = view === 'board' && !!module.boardField;
  const table = useApi<RecordPage>(board ? null : `${base}?${params}`);
  const columns = useApi<{ field: string; columns: BoardColumn[] }>(board ? `${base}/board?${params}` : null);
  const active = board ? columns : table;
  const reload = () => void active.reload();

  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
      reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Action failed');
    }
  };
  const remove = (record: RecordView) => {
    const name = String(record.values[module.titleField] ?? module.singular);
    if (window.confirm(`Delete “${name}”? You can restore it from Deleted.`)) void run(() => api(`${base}/${record.id}`, { method: 'DELETE' }));
  };
  const move = (record: RecordView, value: string) => void run(() => api(`${base}/${record.id}`, { method: 'PUT', body: { version: record.version, values: { [module.boardField ?? '']: value } } }));
  const resetPage = () => setPaging((current) => ({ ...current, page: 1 }));

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">{module.description}</Typography>
      <ModuleToolbar
        module={module} query={query} onQuery={(value) => { setQuery(value); resetPage(); }}
        filters={filters} onFilter={(key, value) => { setFilters((current) => ({ ...current, [key]: value })); resetPage(); }}
        deleted={deleted} onDeleted={(value) => { setDeleted(value); resetPage(); }}
        view={view} onView={setView} onCreate={() => setEditing('new')}
      />
      {actionError && <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>}
      {active.error && <Alert severity="error" action={<Button onClick={reload}>Retry</Button>}>{active.error}</Alert>}
      {active.loading && active.data && <LinearProgress aria-label={`Loading ${module.name}`} />}
      {!active.data && !active.error && <Skeleton variant="rounded" height={320} />}
      {!board && table.data && (
        <RecordTable
          module={module} page={table.data} sort={sort} onSort={(next) => { setSort(next); resetPage(); }} deleted={deleted}
          onPage={(page, pageSize) => setPaging({ page, pageSize })} onOpen={setEditing} onDelete={remove}
          onRestore={(record) => void run(() => api(`${base}/${record.id}/restore`, { method: 'POST' }))}
        />
      )}
      {board && columns.data && <RecordBoard module={module} columns={columns.data.columns} onOpen={setEditing} onMove={move} />}
      {editing && (
        <RecordDialog module={module} basePath={base} record={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />
      )}
    </Stack>
  );
}
