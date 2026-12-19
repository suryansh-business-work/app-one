/**
 * The table every log page uses: tabs with the count of each status, a time window, filter menus, search, sorting,
 * saved views, a column chooser and export, rows that open in a side panel, and what can be done to many rows at
 * once (queue again, delete).
 */
import {
  type BulkAction, canManage, type ColumnFilter, type DataColumn, DataTable, dates, DetailDrawer, type FetchRows, FormDialog, FormSelect, LogDetail, type Module, moduleColumns,
  notify, notifySuccess, type PortalRecord, request, rules, StatusChip, type TableSelection, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { str } from './api.ts';
import { count, statusTone } from './common.tsx';
import { cancelMessages, deleteRows, logPath, onItsWay, retryMessages, type CancelAnswer, type LogPage, type LogScope, type RetryAnswer } from './deskApi.ts';

/** The start of a day in this browser's time, as an instant; '' for no day. */
const startOf = (day: string) => (dates.isDay(day) ? new Date(`${day}T00:00:00`).toISOString() : '');

const WINDOWS: Array<[string, string, number]> = [['all', 'All time', 0], ['today', 'Today', 1], ['week', '7 days', 7], ['month', '30 days', 30], ['custom', 'Choose dates', 0]];

/** The days a ready window covers today (both included); none for all time. */
export function windowDays(id: string, today: string): { from: string; to: string } {
  const days = WINDOWS.find(([w]) => w === id)?.[2] ?? 0;
  return days ? { from: dates.addDays(today, 1 - days), to: today } : { from: '', to: '' };
}

/** What became of messages queued again, in one line. */
export function retryLine(a: RetryAnswer): string {
  const parts = [`${a.queued} queued again`];
  if (a.held) parts.push(`${a.held} on hold`);
  if (a.refused) parts.push(`${a.refused} not sent: ${a.items.find((i) => i.status !== 'queued' && i.status !== 'held')?.reason ?? 'refused'}`);
  return parts.join(' · ');
}

/** What became of messages stopped before they went out, in one line. */
export const cancelLine = (a: CancelAnswer) =>
  `${a.cancelled} cancelled${a.refused ? ` · ${a.refused} not: ${a.items.find((i) => i.status === 'refused')?.reason ?? 'refused'}` : ''}`;

/** A queued message that Integrations is trying again, because the provider could not be reached, says so. */
const tryingAgain = (field: string, r: PortalRecord) => field === 'status' && onItsWay(r.values.status) && Boolean(r.values.nextTryAt);

/** What stands under the subject of a message that carries a code (secrets.rs). */
export const HIDDEN = 'Hidden: it carries a code';

function TextCell({ record: r, field }: Readonly<{ record: PortalRecord; field: string }>) {
  const text = str(r.values[field]) || '—';
  if (!r.values.secret) return text;
  return (
    <Box>
      {text}
      <Typography variant="caption" color="text.secondary" component="div">{HIDDEN}</Typography>
    </Box>
  );
}

const AGES = [{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '6 months' }, { value: '365', label: 'One year' }];
const AGE = y.object({ days: rules.whole(1, 365) });

/** Deletes everything finished that is older than an age, batch after batch. */
function CleanUpDialog({ org, module, channel, onClose, onDone }: Readonly<{ org: string; module: Module; channel?: string; onClose: () => void; onDone: () => void }>) {
  const submit = async ({ days }: { days: number }) => {
    const before = new Date(Date.now() - days * 86_400_000).toISOString();
    let deleted = 0;
    for (let left = 1; left > 0;) {
      const a = await deleteRows(org, module.id, { before, channel });
      deleted += a.deleted;
      // Nothing more could be deleted: stop instead of asking forever.
      left = a.deleted ? a.remaining : 0;
    }
    notifySuccess(`${count(deleted)} rows deleted.`);
    onDone();
  };
  const form = useSchemaForm(AGE, { defaultValues: { days: '90' }, onSubmit: submit });
  return (
    <FormDialog title="Delete old rows" submitLabel="Delete" busyLabel="Deleting…" danger form={form} onClose={onClose} description="Rows that are still on their way always stay.">
      <FormSelect name="days" label="Older than" options={AGES} />
    </FormDialog>
  );
}

/** What is chosen above the table travels in its query as one filter, so a change starts at page 1 again. */
const SCOPE = 'scope';

export type LogTableProps = Readonly<{
  module: Module;
  /** Its saved views and column choices are kept under this name. */
  tableId: string;
  label: string;
  /** Filters always applied ({ channel: 'email' }). */
  pinned?: Record<string, string>;
  /** Texts that must match exactly (the carrier chosen above the table). */
  exact?: Record<string, string>;
  /** The values of the tab field (status, or the level of call events), in order. */
  tabs: string[];
  tabField?: string;
  /** Select fields offered as menus. */
  filters?: string[];
  /** The columns shown first, in order; the others are in the column chooser. */
  columns: string[];
  /** More menus beside the filters. */
  extraFilters?: ReactNode;
  /** Failed and skipped rows can be queued again, and those still waiting can be cancelled. */
  retry?: boolean;
  /** The side panel's own part; `refresh` reloads the table and closes the panel. */
  detail?: (record: PortalRecord, refresh: () => void) => ReactNode;
  empty: string;
}>;

export function LogTable({ module: whole, tableId, label, pinned = {}, exact = {}, tabs, tabField = 'status', filters = [], columns, extraFilters, retry, detail, empty }: LogTableProps) {
  const { org, session } = usePortal();
  const today = dates.todayKey();
  // The key of a hidden text says nothing to anyone.
  const module = useMemo<Module>(() => ({ ...whole, fields: whole.fields.filter((f) => f.key !== 'secretRef') }), [whole]);
  const textField = columns.includes('subject') ? 'subject' : 'template';
  const [tab, setTab] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [range, setRange] = useState('all');
  const [custom, setCustom] = useState({ from: dates.addDays(today, -6), to: today });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const refetch = useRef<(() => void) | null>(null);
  const field = (key: string) => module.fields.find((f) => f.key === key)!;
  const days = range === 'custom' ? custom : windowDays(range, today);
  const wrongDays = range === 'custom' && Boolean(days.from && days.to) && days.from > days.to;
  const scope: LogScope = {
    filters: { ...chosen, [tabField]: tab, ...pinned },
    exact,
    from: startOf(days.from),
    to: days.to ? startOf(dates.addDays(days.to, 1)) : '',
  };
  const external: ColumnFilter[] = [{ field: SCOPE, op: 'eq', value: JSON.stringify(scope) }];

  const fetchRows = useCallback<FetchRows<PortalRecord>>(async (query, signal) => {
    const asked = JSON.parse(String(query.filters.find((f) => f.field === SCOPE)!.value)) as LogScope;
    const page = await request<LogPage>(logPath(org.slug, module.id, asked, { ...query, filters: [] }), { signal });
    setCounts(page.counts);
    return { rows: page.items, total: page.total };
  }, [org.slug, module.id]);

  const shown = useMemo<DataColumn<PortalRecord>[]>(() => {
    const all: DataColumn<PortalRecord>[] = [
      ...moduleColumns(module).filter((c) => c.field !== 'updatedAt'),
      { field: 'createdAt', header: 'Logged', type: 'datetime', value: (r) => r.createdAt, filterable: false },
    ];
    const order = [...columns, 'createdAt'];
    const at = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
    return all
      .map((c) => {
        const f = module.fields.find((x) => x.key === c.field);
        // The menus above the table filter; a chip says the status.
        const chip = f?.type === 'select' ? { render: (r: PortalRecord) => {
          const v = r.values[c.field];
          if (tryingAgain(c.field, r)) return <StatusChip label="Trying again" tone="warn" />;
          return typeof v === 'string' && v ? <StatusChip label={f.options?.find((o) => o.value === v)?.label ?? v} tone={statusTone(c.field, v) ?? 'neutral'} /> : '—';
        } } : f?.key === textField ? { render: (r: PortalRecord) => <TextCell record={r} field={textField} /> } : {};
        return { ...c, hidden: !order.includes(c.field), filterable: false, ...chip };
      })
      .sort((a, b) => at(a.field) - at(b.field));
  }, [module, columns.join()]);

  const refresh = () => refetch.current?.();
  const nameOf = (r: PortalRecord) => String(r.values[module.titleField] ?? r.id);
  const manager = canManage(session, org);
  const ids = (s: TableSelection<PortalRecord>) => (s as Extract<TableSelection<PortalRecord>, { kind: 'rows' }>).ids;
  const bulk: BulkAction<PortalRecord>[] = [];
  if (retry) {
    bulk.push({
      id: 'retry', label: 'Queue again', scopes: ['rows'],
      run: async (s) => {
        const a = await retryMessages(org.slug, ids(s));
        notify(retryLine(a), a.queued ? 'success' : 'warning');
      },
    }, {
      id: 'cancel', label: 'Cancel messages', destructive: true, scopes: ['rows'],
      confirm: (n) => `Cancel ${n} ${n === 1 ? 'message' : 'messages'}? Those that went out already are not changed.`,
      run: async (s) => {
        const a = await cancelMessages(org.slug, ids(s));
        notify(cancelLine(a), a.cancelled ? 'success' : 'warning');
      },
    });
  }
  if (manager) {
    bulk.push({
      id: 'delete', label: 'Delete', destructive: true, scopes: ['rows'], confirm: (n) => `Delete ${n} ${n === 1 ? 'row' : 'rows'} of this log?`,
      run: async (s) => {
        const a = await deleteRows(org.slug, module.id, { ids: ids(s) });
        notify(`${a.deleted} deleted${a.kept ? ` · ${a.kept} still on their way, kept` : ''}`, a.deleted ? 'success' : 'warning');
      },
    });
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabLabel = (v: string) => `${field(tabField).options!.find((o) => o.value === v)!.label} (${count(counts[v] ?? 0)})`;

  return (
    <Stack spacing={1.5}>
      <Tabs value={tab} onChange={(_, v: string) => setTab(v)} variant="scrollable" allowScrollButtonsMobile aria-label={field(tabField).label}>
        <Tab value="" label={`All (${count(total)})`} />
        {tabs.map((v) => <Tab key={v} value={v} label={tabLabel(v)} />)}
      </Tabs>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <ToggleButtonGroup size="small" exclusive value={range} onChange={(_, v: string | null) => v && setRange(v)} aria-label="Logged">
          {WINDOWS.map(([id, l]) => <ToggleButton key={id} value={id}>{l}</ToggleButton>)}
        </ToggleButtonGroup>
        {range === 'custom' && (['from', 'to'] as const).map((k) => (
          <TextField
            key={k} size="small" type="date" label={k === 'from' ? 'From' : 'To'} value={custom[k]}
            onChange={(e) => setCustom((c) => ({ ...c, [k]: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }}
          />
        ))}
        {filters.map((key) => (
          <TextField key={key} select size="small" label={field(key).label} value={chosen[key] ?? ''} onChange={(e) => setChosen((c) => ({ ...c, [key]: e.target.value }))} sx={{ minWidth: 150 }}>
            <MenuItem value="">Any</MenuItem>
            {field(key).options!.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
        ))}
        {extraFilters}
      </Stack>
      {wrongDays && <Alert severity="warning">The first day comes after the last, so nothing can match.</Alert>}
      <DataTable<PortalRecord>
        tableId={tableId}
        ariaLabel={label}
        columns={shown}
        fetchRows={fetchRows}
        externalFilters={external}
        getRowId={(r) => r.id}
        rowLabel={nameOf}
        onRowClick={setOpen}
        refetchRef={refetch}
        bulkActions={bulk}
        defaultSort={{ field: 'createdAt', dir: 'desc' }}
        toolbarActions={manager ? <Button color="error" onClick={() => setCleaning(true)}>Delete old rows</Button> : undefined}
        emptyText={empty}
      />
      {open && (
        <DetailDrawer open onClose={() => setOpen(null)} title={nameOf(open)} subtitle={label}>
          <Stack spacing={2}>
            {detail?.(open, () => { setOpen(null); refresh(); })}
            <LogDetail module={module} record={open} />
          </Stack>
        </DetailDrawer>
      )}
      {cleaning && <CleanUpDialog org={org.slug} module={module} channel={pinned.channel} onClose={() => setCleaning(false)} onDone={() => { setCleaning(false); refresh(); }} />}
    </Stack>
  );
}
