/** The change history of the money records: who changed what, when, and what it was before. Bank details only say that they changed. */
import { DataTable, formatMoney, request, SectionHeader, usePortal, type DataColumn, type FetchRows } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useState } from 'react';
import { financeApi } from './api.ts';
import { queryPath, type Change, type HistoryLine } from './billing.ts';
import { RangePicker } from './common.tsx';
import { Field } from './Field.tsx';

const AREAS = [{ value: '', label: 'Everything' }, { value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }, { value: 'expenses', label: 'Expenses' }, { value: 'settings', label: 'Settings' }];
const ACTIONS: Record<string, string> = { created: 'Added', updated: 'Changed', deleted: 'Deleted', restored: 'Restored' };

const said = (v: unknown, money?: boolean): string => {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return money ? formatMoney(Number(v)) : String(v);
};
export const changeText = (c: Change): string => (c.hidden ? `${c.label} changed` : `${c.label}: ${said(c.from, c.money)} → ${said(c.to, c.money)}`);

export const COLUMNS: DataColumn<HistoryLine>[] = [
  { field: 'at', header: 'When', type: 'datetime', sortable: false, filterable: false },
  { field: 'title', header: 'Record', sortable: false, filterable: false, value: (l) => `${l.moduleName}${l.title ? `: ${l.title}` : ''}` },
  { field: 'action', header: 'What', sortable: false, filterable: false, value: (l) => ACTIONS[l.action] ?? l.action },
  {
    field: 'changes', header: 'Changes', sortable: false, filterable: false, value: (l) => l.changes.map(changeText).join('; '),
    render: (l) => <>{l.changes.map((c) => <Typography key={c.label} variant="body2" sx={{ overflowWrap: 'anywhere' }}>{changeText(c)}</Typography>)}</>,
  },
  { field: 'by', header: 'By', sortable: false, filterable: false },
];

export function History({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [area, setArea] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const fetchRows = useCallback<FetchRows<HistoryLine>>(async (query, signal) => {
    const path = queryPath(`${financeApi(org.slug)}/history`, { area, ...range, q: query.search, page: String(query.page), pageSize: String(query.pageSize) });
    const page = await request<{ items: HistoryLine[]; total: number }>(path, { signal });
    return { rows: page.items, total: page.total };
  }, [org.slug, area, range]);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every change to payments, payouts, invoices, expenses and settings. Nothing here can be changed." />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ maxWidth: 560 }}>
        <Field label="Show" value={area} onChange={setArea} options={AREAS} />
        <RangePicker {...range} onChange={setRange} />
      </Stack>
      <DataTable tableId="finance.history" ariaLabel={title} columns={COLUMNS} fetchRows={fetchRows} getRowId={(l) => l.id} savedViews={false} searchPlaceholder="Record or person" emptyText="No change in this view." />
    </Stack>
  );
}
