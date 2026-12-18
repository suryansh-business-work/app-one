/** The Products section: the catalogue at `/o/:org/products`, a new product at `…/new`, one product at `…/:id` and its form at `…/:id/edit`. */
import { FieldInput, ModuleDataTable, notifySuccess, request, SectionHeader, usePortal, type BulkAction, type ColumnFilter, type DataColumn, type PortalRecord, type TableSelection } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { photosOf, text, type BulkResult } from '../api.ts';
import { ChoiceChip, Missing, Photo, useSection, useShop } from '../common.tsx';
import { FileProducts, ParcelFile, refusals } from './ManyProducts.tsx';
import { EditProduct, ProductEditor } from './ProductEditor.tsx';
import { ProductView } from './ProductView.tsx';

/** The photo beside the name, and statuses in colour. */
const withPhotos = (columns: DataColumn<PortalRecord>[]): DataColumn<PortalRecord>[] => columns.map((c) => {
  if (c.field === 'name') {
    return { ...c, minWidth: 240, render: (r) => <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Photo id={photosOf(r)[0]?.id} /><Typography variant="body2" sx={{ fontWeight: 600 }}>{text(r, 'name')}</Typography></Stack> };
  }
  if (c.field === 'status' || c.field === 'stockStatus') return { ...c, render: (r) => <ChoiceChip module="products" field={c.field} value={r.values[c.field]} /> };
  return c;
});

function ProductList({ title, onOpen, onNew }: Readonly<{ title: string; onOpen: (id: string) => void; onNew: () => void }>) {
  const { api } = useShop();
  const module = usePortal().definition.modules.find((m) => m.id === 'products')!;
  const refetch = useRef<(() => void) | null>(null);
  const [only, setOnly] = useState<Record<string, string>>({ category: '', brand: '' });
  const filters = useMemo<ColumnFilter[]>(() => Object.entries(only).filter(([, id]) => id).map(([field, value]) => ({ field, op: 'eq', value })), [only]);
  const [filing, setFiling] = useState<string[] | null>(null);
  const [parcels, setParcels] = useState(false);
  const reload = () => refetch.current?.();
  const actions = useMemo<BulkAction<PortalRecord>[]>(() => [...[['active', 'Put on sale'], ['draft', 'Take off sale'], ['archived', 'Archive']].map(([status, label]) => ({
    id: status!, label: label!, scopes: ['rows'] as const, confirm: (count: number) => `${label}: ${count} ${count === 1 ? 'product' : 'products'}?`,
    run: async (selection: TableSelection<PortalRecord>) => {
      const { ids } = selection as Extract<typeof selection, { kind: 'rows' }>;
      const { results } = await request<{ results: BulkResult[] }>(`${api}/products/status`, { method: 'POST', body: { ids, status } });
      const worked = results.filter((r) => r.ok).length;
      if (worked) notifySuccess(`${label}: ${worked}`);
      refetch.current?.();
      const problem = refusals(results);
      if (problem) throw new Error(problem);
    },
  })), {
    id: 'file', label: 'Category, brand, parcel', scopes: ['rows'],
    run: (selection) => setFiling((selection as Extract<typeof selection, { kind: 'rows' }>).ids),
  }], [api]);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={module.description} actions={<>
        <Button color="inherit" variant="outlined" onClick={() => setParcels(true)}>Parcel sizes</Button>
        <Button variant="contained" color="inherit" startIcon={<Add />} onClick={onNew}>New product</Button>
      </>} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {['category', 'brand'].map((key) => {
          const field = module.fields.find((f) => f.key === key)!;
          return <Box key={key} sx={{ width: { sm: 240 } }}><FieldInput field={{ ...field, required: true, help: undefined }} value={only[key]!} onChange={(id) => setOnly((now) => ({ ...now, [key]: String(id) }))} /></Box>;
        })}
      </Stack>
      <ModuleDataTable module={module} tableId="ecomm-products" columns={withPhotos} externalFilters={filters} bulkActions={actions} refetchRef={refetch} onRowClick={(r) => onOpen(r.id)}
        searchPlaceholder="Search name, SKU or barcode" emptyText="No products here." />
      {filing && <FileProducts ids={filing} onSaved={reload} onClose={() => setFiling(null)} />}
      {parcels && <ParcelFile onSaved={reload} onClose={() => setParcels(false)} />}
    </Stack>
  );
}

export function ProductsPage({ title }: Readonly<{ title: string }>) {
  const module = usePortal().definition.modules.find((m) => m.id === 'products')!;
  const { parts, go } = useSection('products');
  const [id, rest, ...more] = parts;
  const open = (to: string) => go(`/${to}`, true);
  if (!id) return <ProductList title={title} onOpen={(to) => go(`/${to}`)} onNew={() => go('/new')} />;
  if (!rest) return id === 'new' ? <ProductEditor module={module} onSaved={open} onCancel={() => go('')} /> : <ProductView key={id} id={id} />;
  if (rest === 'edit' && !more.length) return <EditProduct key={id} id={id} onSaved={open} onCancel={() => open(id)} />;
  return <Missing onBack={() => go('')} />;
}
