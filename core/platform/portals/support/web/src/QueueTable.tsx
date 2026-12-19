/**
 * The table of a queue (tickets, callbacks, urgent alerts, learnings): every field as a column with its filter and sort, search,
 * saved views and export, answered by the server a page at a time, and up to date by itself.
 */
import { DataTable, moduleColumns, usePortal, type BulkAction, type ColumnFilter, type DataColumn, type FetchRows, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { tableBody, tableRows } from './api.ts';
import { SelectField, type Option } from './common.tsx';
import { useLiveReload } from './live.ts';

const NEWEST = { field: 'createdAt', dir: 'desc' } as const;

export type Cells = Record<string, (record: PortalRecord) => ReactNode>;

type Props = Readonly<{
  module: string;
  ariaLabel: string;
  /** The columns shown first, in order; every other field waits in the column chooser. */
  shown: readonly string[];
  cells?: Cells;
  /** What createdAt is called here ("Asked"). */
  createdLabel: string;
  /** The status select above the table, and the one it starts with. */
  statuses: readonly Option[];
  startStatus?: string;
  /** Controls next to the status select. */
  extra?: ReactNode;
  filters?: readonly ColumnFilter[];
  urgentFirst?: boolean;
  /** The order it starts in (default the newest first). */
  sort?: Readonly<{ field: string; dir: 'asc' | 'desc' }>;
  onOpen: (id: string) => void;
  emptyText: string;
  searchPlaceholder: string;
  bulkActions?: readonly BulkAction<PortalRecord>[];
  reloadRef?: { current: (() => void) | null };
}>;

/** A module's columns as a queue shows them: `shown` first, all of them filterable the way their type allows. */
export function useQueueColumns(module: string, shown: readonly string[], createdLabel: string, cells: Cells = {}): DataColumn<PortalRecord>[] {
  const found = usePortal().definition.modules.find((m) => m.id === module)!;
  return useMemo(() => {
    const rank = (field: string) => (shown.includes(field) ? shown.indexOf(field) : shown.length);
    const created: DataColumn<PortalRecord> = { field: 'createdAt', header: createdLabel, type: 'datetime', value: (r) => r.createdAt };
    return [...moduleColumns(found), created]
      .map((c) => ({
        ...c,
        hidden: !shown.includes(c.field),
        // The status has its select above the table; a link holds an id, which nobody types.
        filterable: c.field !== 'status' && found.fields.find((f) => f.key === c.field)?.type !== 'ref',
        ...(cells[c.field] ? { render: cells[c.field] } : {}),
      }))
      .sort((a, b) => rank(a.field) - rank(b.field));
  }, [found, shown, createdLabel, cells]);
}

export function QueueTable({
  module, ariaLabel, shown, cells, createdLabel, statuses, startStatus = '', extra, filters, urgentFirst = false, sort = NEWEST, onOpen, emptyText, searchPlaceholder, bulkActions, reloadRef,
}: Props) {
  const { org } = usePortal();
  const [status, setStatus] = useState(startStatus);
  const own = useRef<(() => void) | null>(null);
  const reload = reloadRef ?? own;
  const columns = useQueueColumns(module, shown, createdLabel, cells);
  const fetchRows = useCallback<FetchRows<PortalRecord>>(async (query, signal) => {
    const page = await tableRows(org.slug, module, tableBody(query, urgentFirst), signal);
    return { rows: page.items, total: page.total };
  }, [org.slug, module, urgentFirst]);
  useLiveReload([module], () => reload.current?.());
  const external: ColumnFilter[] = [...(filters ?? []), ...(status ? [{ field: 'status', op: 'eq', value: status } as const] : [])];

  return (
    <Stack spacing={1.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ width: { xs: '100%', sm: 220 } }}><SelectField label="Status" value={status} onChange={setStatus} options={statuses} all="All statuses" /></Box>
        {extra}
      </Stack>
      <DataTable<PortalRecord>
        tableId={`support.${module}`}
        ariaLabel={ariaLabel}
        columns={columns}
        fetchRows={fetchRows}
        getRowId={(r) => r.id}
        rowLabel={(r) => String(r.values[shown[1]!] ?? r.id)}
        onRowClick={(r) => onOpen(r.id)}
        externalFilters={external}
        defaultSort={sort}
        emptyText={emptyText}
        searchPlaceholder={searchPlaceholder}
        bulkActions={bulkActions}
        refetchRef={reload}
        exportName={module}
      />
    </Stack>
  );
}
