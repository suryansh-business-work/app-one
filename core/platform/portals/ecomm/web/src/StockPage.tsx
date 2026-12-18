/** The Stock section: what is left of every variant, what runs low or is gone, and every movement with who made it and why. */
import { DataTable, ModuleDataTable, request, SectionHeader, StatusChip, UrlTabs, useApi, usePortal, withQuery, type BulkAction, type DataColumn, type FetchRows } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { AdjustStock } from './AdjustStock.tsx';
import type { Level, Levels } from './api.ts';
import { nameOf, Photo, RecordLink, useShop } from './common.tsx';
import { STOCK_LABELS, toneOf } from './labels.ts';

const CELLS: DataColumn<Level>[] = [
  {
    field: 'name', header: 'Product', value: nameOf, hideable: false, minWidth: 220,
    render: (l) => <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Photo id={l.image} size={32} /><RecordLink section="products" id={l.product}>{nameOf(l)}</RecordLink></Stack>,
  },
  { field: 'sku', header: 'SKU' },
  { field: 'barcode', header: 'Barcode', hidden: true },
  { field: 'stock', header: 'In stock', type: 'number', align: 'right' },
  { field: 'lowStockAt', header: 'Low at', type: 'number', align: 'right' },
  { field: 'state', header: 'State', type: 'enum', options: Object.entries(STOCK_LABELS).map(([value, label]) => ({ value, label })), render: (l) => <StatusChip label={STOCK_LABELS[l.state]!} tone={toneOf(l.state)} /> },
  { field: 'backorder', header: 'Sold when out', type: 'boolean', hidden: true },
];
// The server searches and pages; it neither sorts nor filters by column.
const COLUMNS = CELLS.map((c) => ({ ...c, sortable: false, filterable: false }));

function LevelTable({ only, onChange, reloadRef }: Readonly<{ only: string; onChange: (lines: Level[]) => void; reloadRef: RefObject<(() => void) | null> }>) {
  const { api } = useShop();
  const fetchRows = useCallback<FetchRows<Level>>(async ({ search, page, pageSize }, signal) => {
    const query = new URLSearchParams({ q: search, only, page: String(page), pageSize: String(pageSize) }).toString();
    const found = await request<Levels>(withQuery(`${api}/stock`, query), { signal });
    return { rows: found.items, total: found.total };
  }, [api, only]);
  const bulk = useMemo<BulkAction<Level>[]>(() => [{
    id: 'change', label: 'Change stock', scopes: ['rows'], keepSelection: true,
    run: (selection) => onChange((selection as Extract<typeof selection, { kind: 'rows' }>).rows),
  }], [onChange]);
  return (
    <DataTable<Level> tableId={`ecomm-stock-${only || 'all'}`} ariaLabel="Stock" columns={COLUMNS} fetchRows={fetchRows} getRowId={(l) => l.variant} rowLabel={nameOf}
      bulkActions={bulk} refetchRef={reloadRef} searchPlaceholder="Search name, SKU or barcode" emptyText={only ? 'Nothing here. Good.' : 'No products yet.'} />
  );
}

export function StockPage({ title }: Readonly<{ title: string }>) {
  const { api } = useShop();
  const { definition } = usePortal();
  const movements = definition.modules.find((m) => m.id === 'stock-movements')!;
  const [lines, setLines] = useState<Level[] | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const low = useApi<Levels>(`${api}/stock?only=low&pageSize=10`);
  const out = useApi<Levels>(`${api}/stock?only=out&pageSize=10`);
  const refresh = () => {
    reload.current?.();
    low.reload();
    out.reload();
  };
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="What is left, what runs low, and every change with who made it." actions={<Button variant="contained" color="inherit" onClick={() => setLines([])}>Change stock</Button>} />
      <UrlTabs label="Stock" items={[
        { value: 'all', label: 'All products' }, { value: 'low', label: 'Running low', count: low.data?.total }, { value: 'out', label: 'Out of stock', count: out.data?.total }, { value: 'movements', label: 'Movements' },
      ]}>
        {(tab) => (tab === 'movements'
          ? <ModuleDataTable module={movements} tableId="ecomm-stock-movements" refetchRef={reload} searchPlaceholder="Search SKU, note or order" emptyText="Nothing moved yet." />
          : <LevelTable key={tab} only={tab === 'all' ? '' : tab} onChange={setLines} reloadRef={reload} />)}
      </UrlTabs>
      {lines && <AdjustStock start={lines} onSaved={refresh} onClose={() => setLines(null)} />}
    </Stack>
  );
}
