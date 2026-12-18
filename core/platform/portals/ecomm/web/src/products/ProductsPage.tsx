/** The Products section: the catalogue at `/o/:org/products`, a new product at `…/new`, one product at `…/:id` and its form at `…/:id/edit`. */
import { FieldInput, ModuleDataTable, notifySuccess, request, SectionHeader, usePortal, type BulkAction, type ColumnFilter, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { photosOf, text } from '../api.ts';
import { ChoiceChip, Missing, Photo, useSection, useShop } from '../common.tsx';
import { EditProduct, ProductEditor } from './ProductEditor.tsx';
import { ProductView } from './ProductView.tsx';

type Result = { id: string; name?: string; ok: boolean; error?: string };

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
  const actions = useMemo<BulkAction<PortalRecord>[]>(() => [['active', 'Put on sale'], ['draft', 'Take off sale'], ['archived', 'Archive']].map(([status, label]) => ({
    id: status!, label: label!, scopes: ['rows'], confirm: (count: number) => `${label}: ${count} ${count === 1 ? 'product' : 'products'}?`,
    run: async (selection) => {
      const { ids } = selection as Extract<typeof selection, { kind: 'rows' }>;
      const { results } = await request<{ results: Result[] }>(`${api}/products/status`, { method: 'POST', body: { ids, status } });
      const failed = results.filter((r) => !r.ok);
      if (results.length > failed.length) notifySuccess(`${label}: ${results.length - failed.length}`);
      refetch.current?.();
      if (failed.length) throw new Error(`${failed.length} not changed. ${[...new Set(failed.map((r) => r.error))].join(' ')}`);
    },
  })), [api]);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={module.description} actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={onNew}>New product</Button>} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {['category', 'brand'].map((key) => {
          const field = module.fields.find((f) => f.key === key)!;
          return <Box key={key} sx={{ width: { sm: 240 } }}><FieldInput field={{ ...field, required: true, help: undefined }} value={only[key]!} onChange={(id) => setOnly((now) => ({ ...now, [key]: String(id) }))} /></Box>;
        })}
      </Stack>
      <ModuleDataTable module={module} tableId="ecomm-products" columns={withPhotos} externalFilters={filters} bulkActions={actions} refetchRef={refetch} onRowClick={(r) => onOpen(r.id)}
        searchPlaceholder="Search name, SKU or barcode" emptyText="No products here." />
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
