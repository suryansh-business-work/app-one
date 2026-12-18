/** Calls to models: the log with its filters, the short lists on other pages, and one call with everything kept about it. */
import {
  CodeBlock, DataTable, DetailDrawer, KeyValues, listQuery, moduleApi, StatusChip, useApi, usePortal, withQuery,
  type ColumnFilter, type DataColumn, type FetchRows, type RecordPage, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { callPath, readCalls, str, type CallDetail, type CallRow } from './api.ts';
import { CHANNELS, count, Loaded, ms, PROVIDERS, RangePage, Rows, usd, when, type Col } from './common.tsx';

const RESULT: Record<CallRow['status'], { label: string; tone: Tone }> = {
  success: { label: 'Worked', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  skipped: { label: 'Stopped', tone: 'warn' },
};
export function CallChip({ status }: Readonly<{ status: CallRow['status'] }>) {
  return <StatusChip label={RESULT[status].label} tone={RESULT[status].tone} />;
}

const about = (c: CallRow) => c.featureName ?? c.task;
const cost = (c: CallRow) => (c.priced ? usd(c.costUsd) : 'No price');

/** One call: who, where, what it used, why it failed, and the prompt and answer when the organization keeps them. */
export function CallDrawer({ id, onClose }: Readonly<{ id: string; onClose: () => void }>) {
  const { org } = usePortal();
  return (
    <DetailDrawer open onClose={onClose} title="Model call">
      <Loaded<CallDetail> path={callPath(org.slug, id)}>
        {(c) => {
          const texts: Array<[string, string | null]> = [['System prompt', c.system], ['Prompt', c.request], ['Answer', c.answer]];
          const kept = texts.filter(([, text]) => text);
          return (
            <Stack spacing={2}>
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                <CallChip status={c.status} />
                {c.reported && <StatusChip label="Reported by the app" />}
              </Stack>
              {c.error && <Alert severity={c.status === 'skipped' ? 'warning' : 'error'}>{c.error}</Alert>}
              <KeyValues
                items={[
                  ['When', when(c.at)],
                  ['AI feature', c.featureName],
                  ['Task', c.task],
                  ['Model', c.model],
                  ['Provider', PROVIDERS[c.provider] ?? c.provider],
                  ['Person', c.person],
                  ['Channel', CHANNELS[c.channel] ?? c.channel],
                  ['App', c.app],
                  ['Tokens in', count(c.tokensIn)],
                  ['Tokens out', count(c.tokensOut)],
                  ['Cost', cost(c)],
                  ['Time', ms(c.durationMs)],
                  ['Device', c.device],
                  ['AI app', c.agent],
                  ['Answer code', c.httpStatus],
                ]}
              />
              {kept.map(([label, text]) => <CodeBlock key={label} label={label} text={text!} />)}
              {kept.length === 0 && (
                <Alert severity="info">The prompt and the answer were not kept. Switch on &quot;Keep prompts and answers&quot; under Usage and limits › Settings to keep them from now on.</Alert>
              )}
            </Stack>
          );
        }}
      </Loaded>
    </DetailDrawer>
  );
}

const SHORT: Col<CallRow>[] = [
  { head: 'When', cell: (c) => when(c.at) },
  { head: 'Result', cell: (c) => <CallChip status={c.status} /> },
  { head: 'For', cell: about },
  { head: 'Model', cell: (c) => c.model || '—' },
  { head: 'Person', cell: (c) => c.person || '—' },
  { head: 'Cost', num: true, cell: cost },
];
const WHY: Col<CallRow> = { head: 'Why', maxWidth: 320, cell: (c) => c.error || 'No reason given' };

/** A short list of calls; one opens in a drawer. `failures` shows why each one failed instead of what it cost. */
export function CallList({ rows, label, empty = 'No calls in this period.', failures = false }: Readonly<{ rows: CallRow[]; label: string; empty?: string; failures?: boolean }>) {
  const [open, setOpen] = useState<string | null>(null);
  const cols = failures ? [SHORT[0]!, SHORT[2]!, SHORT[3]!, WHY] : SHORT;
  return (
    <>
      <Rows label={label} rows={rows} cols={cols} id={(c) => c.id} empty={empty} onOpen={(c) => setOpen(c.id)} />
      {open && <CallDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A column the server sorts by only where it says so; the filters are above the table. */
const column = (c: DataColumn<CallRow>): DataColumn<CallRow> => ({ sortable: false, filterable: false, ...c });
const COLUMNS: DataColumn<CallRow>[] = [
  { field: 'at', header: 'When', type: 'datetime' as const, sortable: true },
  { field: 'status', header: 'Result', value: (c: CallRow) => RESULT[c.status].label, render: (c: CallRow) => <CallChip status={c.status} /> },
  { field: 'feature', header: 'For', value: about },
  { field: 'model', header: 'Model' },
  { field: 'person', header: 'Person' },
  { field: 'channel', header: 'Channel', value: (c: CallRow) => CHANNELS[c.channel] ?? c.channel },
  { field: 'app', header: 'App' },
  { field: 'tokens', header: 'Tokens', type: 'number' as const, sortable: true },
  { field: 'cost', header: 'Cost', type: 'number' as const, sortable: true, value: (c: CallRow) => c.costUsd, render: cost },
  { field: 'duration', header: 'Time', type: 'number' as const, sortable: true, value: (c: CallRow) => c.durationMs, render: (c: CallRow) => ms(c.durationMs) },
  { field: 'provider', header: 'Provider', hidden: true, value: (c: CallRow) => PROVIDERS[c.provider] ?? c.provider },
  { field: 'task', header: 'Task', hidden: true },
  { field: 'error', header: 'Why it failed', hidden: true, minWidth: 220 },
].map(column);

/** The call log of a period, narrowed by `filters` (those of the API). */
export function CallLog({ days, filters, tableId }: Readonly<{ days: number; filters: Record<string, string>; tableId: string }>) {
  const { org } = usePortal();
  const [open, setOpen] = useState<string | null>(null);
  const fetchRows = useCallback<FetchRows<CallRow>>(async (t, signal) => {
    const above = Object.fromEntries(t.filters.map((f) => [f.field, f.value!]));
    // The log always has an order: the newest first until a column is picked.
    const { field: sort, dir } = t.sort!;
    const page = await readCalls(org.slug, { ...above, sort, dir, q: t.search, page: t.page - 1, pageSize: t.pageSize }, signal);
    return { rows: page.items, total: page.total };
  }, [org.slug]);
  const above: ColumnFilter[] = Object.entries({ days: String(days), ...filters }).map(([field, value]) => ({ field, op: 'eq', value }));
  return (
    <>
      <DataTable<CallRow>
        tableId={tableId} ariaLabel="Model calls" columns={COLUMNS} fetchRows={fetchRows} externalFilters={above} getRowId={(c) => c.id}
        rowLabel={(c) => `${about(c)}, ${when(c.at)}`} onRowClick={(c) => setOpen(c.id)} rowTone={(c) => (c.status === 'failed' ? 'bad' : undefined)}
        searchPlaceholder="Task, model, person, app or error" emptyText="No calls match." defaultSort={{ field: 'at', dir: 'desc' }}
      />
      {open && <CallDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

const FILTERS = ['status', 'feature', 'channel', 'provider', 'unpriced'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

function LogFilters({ value, onChange }: Readonly<{ value: Filters; onChange: (next: Filters) => void }>) {
  const { org } = usePortal();
  const features = useApi<RecordPage>(withQuery(moduleApi(org.slug, 'features'), listQuery({ pageSize: 100 }))).data?.items ?? [];
  const pick = (key: keyof Filters, label: string, all: string, options: Array<[string, string]>) => (
    <TextField select label={label} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} sx={{ minWidth: 160 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">{all}</MenuItem>
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
  const known = features.map((f): [string, string] => [f.id, str(f.values.name)]);
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
      {pick('status', 'Result', 'All results', Object.entries(RESULT).map(([k, r]) => [k, r.label]))}
      {pick('feature', 'AI feature', 'All features', value.feature && !known.some(([id]) => id === value.feature) ? [...known, [value.feature, 'This feature']] : known)}
      {pick('channel', 'Channel', 'All channels', Object.entries(CHANNELS))}
      {pick('provider', 'Provider', 'All providers', Object.entries(PROVIDERS))}
      <FormControlLabel control={<Switch checked={value.unpriced === 'true'} onChange={(e) => onChange({ ...value, unpriced: e.target.checked ? 'true' : '' })} />} label="Only calls with no price" />
    </Stack>
  );
}

/** Every call to a model: filters, search, sorting, export, and one call in a drawer. A link may carry the filters (`?status=failed`). */
export function Calls({ title }: Readonly<{ title: string }>) {
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Filters);
  return (
    <RangePage title={title} description="Every call to a model: what it was for, who made it, what it cost and why it failed." what="the call log">
      {(days) => (
        <Stack spacing={1.5}>
          <LogFilters value={filters} onChange={setFilters} />
          <CallLog days={days} filters={filters} tableId="ai.calls" />
        </Stack>
      )}
    </RangePage>
  );
}
