import { DataTable, ScoreRing, SectionHeader, StatusChip, usePortal, useTabParam, type ColumnFilter, type DataColumn, type FetchRows } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import { useCallback, useState } from 'react';
import { readPrompts, type PromptPage, type PromptRow } from './api.ts';
import { count, OpenName, useCategories, useOpened } from './common.tsx';
import { PromptDetail } from './PromptDetail.tsx';
import { PromptDialog } from './promptForm.tsx';
import { PromptStatus } from './promptParts.tsx';

const TABS = [{ value: 'all', label: 'All' }, { value: 'library', label: 'Library' }, { value: 'feature', label: 'Sent by AI features' }, { value: 'archived', label: 'Archived' }] as const;

function List({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const categories = useCategories();
  const tab = useTabParam(TABS, 'all', 'list');
  const [above, setAbove] = useState({ category: '', role: '', sort: '' });
  const [counts, setCounts] = useState<PromptPage['counts']>({ feature: 0, library: 0, archived: 0 });
  const [creating, setCreating] = useState(false);
  const fetchRows = useCallback<FetchRows<PromptRow>>(async (t, signal) => {
    const chosen = Object.fromEntries(t.filters.map((f) => [f.field, f.value!]));
    const page = await readPrompts(org.slug, { ...chosen, q: t.search, page: t.page - 1, pageSize: t.pageSize }, signal);
    setCounts(page.counts);
    return { rows: page.items, total: page.total };
  }, [org.slug]);
  const filters: ColumnFilter[] = Object.entries({ tab: tab.value, ...above }).map(([field, value]) => ({ field, op: 'eq', value }));
  const numbers = { ...counts, all: counts.feature + counts.library };
  const pick = (key: keyof typeof above, label: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <TextField select label={label} value={above[key]} onChange={(e) => setAbove({ ...above, [key]: e.target.value })} sx={{ minWidth: 160 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
  const columns: DataColumn<PromptRow>[] = [
    {
      field: 'title', header: 'Prompt', hideable: false, minWidth: 220,
      render: (p: PromptRow) => <><OpenName name={p.title} hint={p.description.slice(0, 140) || p.key || ''} onOpen={() => onOpen(p.id)} />{p.edited && <StatusChip label="Edited" tone="info" />}</>,
    },
    { field: 'category', header: 'Category', value: (p: PromptRow) => categories.label(p.category) },
    { field: 'role', header: 'Turn', value: (p: PromptRow) => (p.role === 'user' ? 'User' : 'System') },
    { field: 'model', header: 'Best with' },
    { field: 'status', header: 'Status', render: (p: PromptRow) => <PromptStatus value={p.status} /> },
    { field: 'score', header: 'Quality', type: 'number' as const, render: (p: PromptRow) => <ScoreRing score={p.score} size={32} label="Quality" /> },
    { field: 'hits', header: 'Times used', type: 'number' as const },
    { field: 'tokens', header: 'About tokens', type: 'number' as const, hidden: true },
    { field: 'owner', header: 'Owner', hidden: true },
    { field: 'updatedAt', header: 'Changed', type: 'datetime' as const },
  ].map((c): DataColumn<PromptRow> => ({ sortable: false, filterable: false, ...c }));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Prompts to copy and reuse, and the ones your AI features send. Open one to try it, improve it and see how it is used."
        actions={<Button variant="contained" onClick={() => setCreating(true)}>New prompt</Button>}
      />
      <Tabs value={tab.value} onChange={(_, v: string) => tab.onChange(v)} variant="scrollable" allowScrollButtonsMobile aria-label="Which prompts">
        {TABS.map((t) => <Tab key={t.value} value={t.value} label={`${t.label} (${count(numbers[t.value])})`} />)}
      </Tabs>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {pick('category', 'Category', [{ value: '', label: 'All categories' }, ...categories.options])}
        {pick('role', 'Turn', [{ value: '', label: 'System and user' }, { value: 'system', label: 'System' }, { value: 'user', label: 'User' }])}
        {pick('sort', 'Order', [{ value: '', label: 'Changed last' }, { value: 'title', label: 'Title' }])}
      </Stack>
      <DataTable<PromptRow>
        tableId="ai.prompts" ariaLabel="Prompts" columns={columns} fetchRows={fetchRows} externalFilters={filters} getRowId={(p) => p.id} rowLabel={(p) => p.title}
        onRowClick={(p) => onOpen(p.id)} searchPlaceholder="Title, text, key or tag" emptyText="No prompts here yet."
      />
      {creating && <PromptDialog record={null} onClose={() => setCreating(false)} onDone={(p) => { setCreating(false); onOpen(p.id); }} />}
    </Stack>
  );
}

/** The prompt library: what people reuse and what AI features send, searched on the server; one prompt opens on its own page. */
export function Prompts({ title }: Readonly<{ title: string }>) {
  const [open, setOpen] = useOpened('prompt');
  return open ? <PromptDetail key={open} id={open} onOpen={setOpen} /> : <List title={title} onOpen={setOpen} />;
}
