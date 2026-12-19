import { Form, FormDate, FormSubmit, rules, useSchemaForm, y } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import type { Compare } from './api.ts';

export const PRESETS = [7, 30, 90, 365] as const;
export const PLATFORMS = [
  ['all', 'All platforms'],
  ['web', 'Web'],
  ['mweb', 'Mobile web'],
  ['ios', 'iOS'],
  ['android', 'Android'],
  ['desktop', 'Desktop'],
  ['server', 'Server'],
] as const;

/** The named periods, as the server knows them. */
const NAMED = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['this-month', 'This month'],
  ['last-month', 'Last month'],
] as const;
const MONTHS_BACK = 24;

/** What a dashboard reports on: a length ending now, a named period or month, or a calendar range. */
export type Period = { days: number; preset?: string; from?: string; to?: string; platform: string; compare?: Compare };

export const DEFAULT_PERIOD: Period = { days: 30, platform: 'all' };

/** Minutes east of UTC, so the server cuts days where the viewer does. */
export const viewerOffset = () => -new Date().getTimezoneOffset();

/** The query string a period is sent as. */
export function periodQuery(p: Period, offset = viewerOffset()): string {
  const q = new URLSearchParams();
  if (p.preset) {
    q.set('preset', p.preset);
  } else if (p.from && p.to) {
    q.set('from', p.from);
    q.set('to', p.to);
  } else {
    q.set('days', String(p.days));
  }
  q.set('offset', String(offset));
  if (p.platform !== 'all') q.set('platform', p.platform);
  if (p.compare === 'year') q.set('compare', 'year');
  return q.toString();
}

const DAY_MS = 86_400_000;
const date = rules.day().required('Use a date like 2026-12-31');
/** A calendar range: both dates, in order, not in the future, at most a year. */
export const rangeSchema = y.object({
  from: date.test('past', 'The start cannot be in the future', (from) => from <= new Date().toISOString().slice(0, 10)),
  to: date
    .test('order', 'The start must be on or before the end', (to, { parent }) => parent.from <= to)
    .test('year', 'A range can cover at most a year', (to, { parent }) => !(Date.parse(to) - Date.parse(parent.from) >= 366 * DAY_MS)),
});

/** The last two years' months, newest first: `2026-11` and "November 2026". */
export function pastMonths(now = new Date()): Array<[string, string]> {
  return Array.from({ length: MONTHS_BACK }, (_, i) => {
    const first = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`;
    return [key, new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(first)];
  });
}

const isMonth = (preset: string | undefined) => /^\d{4}-\d{2}$/.test(preset ?? '');

type Props = Readonly<{ value: Period; onChange: (next: Period) => void; platforms?: boolean; compares?: boolean }>;

/** The period picker every dashboard shares, and the platform filter of the product views. */
export function PeriodBar({ value, onChange, platforms = false, compares = false }: Props) {
  const custom = Boolean(value.from && value.to);
  const range = useSchemaForm(rangeSchema, {
    defaultValues: { from: value.from ?? '', to: value.to ?? '' },
    onSubmit: (dates) => onChange({ ...value, preset: undefined, ...dates }),
  });
  const [editing, setEditing] = useState(custom);

  const choose = (choice: string) => {
    if (choice === 'custom') {
      setEditing(true);
      return;
    }
    setEditing(false);
    range.clearErrors();
    const rest = { days: value.days, platform: value.platform, compare: value.compare };
    if (choice === 'month') onChange({ ...rest, preset: pastMonths()[0]![0] });
    else if (NAMED.some(([key]) => key === choice)) onChange({ ...rest, preset: choice });
    else onChange({ ...rest, days: Number(choice) });
  };
  const chosen = isMonth(value.preset) ? 'month' : value.preset ?? String(value.days);

  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'flex-start' }}>
      <TextField select size="small" label="Period" value={editing ? 'custom' : chosen} onChange={(e) => choose(e.target.value)} sx={{ minWidth: 150 }}>
        {NAMED.slice(0, 2).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        {!PRESETS.some((d) => d === value.days) && <MenuItem value={String(value.days)}>{`Last ${value.days} days`}</MenuItem>}
        {PRESETS.map((d) => <MenuItem key={d} value={String(d)}>{`Last ${d} days`}</MenuItem>)}
        {NAMED.slice(2).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        <MenuItem value="month">A month…</MenuItem>
        <MenuItem value="custom">Dates…</MenuItem>
      </TextField>
      {!editing && chosen === 'month' && (
        <TextField select size="small" label="Month" value={value.preset} onChange={(e) => onChange({ ...value, preset: e.target.value })} sx={{ minWidth: 170 }}>
          {pastMonths().map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        </TextField>
      )}
      {editing && (
        <Form form={range} label="Dates" spacing={0} sx={{ flexDirection: 'row', flexWrap: 'wrap', gap: 1, alignItems: 'flex-start' }}>
          <FormDate name="from" label="From" fullWidth={false} />
          <FormDate name="to" label="To" fullWidth={false} />
          <FormSubmit variant="outlined" busyLabel="Apply">Apply</FormSubmit>
        </Form>
      )}
      {platforms && (
        <TextField select size="small" label="Platform" value={value.platform} onChange={(e) => onChange({ ...value, platform: e.target.value })} sx={{ minWidth: 150 }}>
          {PLATFORMS.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        </TextField>
      )}
      {compares && (
        <TextField select size="small" label="Compare with" value={value.compare ?? 'previous'} onChange={(e) => onChange({ ...value, compare: e.target.value as Compare })} sx={{ minWidth: 190 }}>
          <MenuItem value="previous">The period before</MenuItem>
          <MenuItem value="year">The same time last year</MenuItem>
        </TextField>
      )}
    </Stack>
  );
}

/** A period kept by a page. */
export function usePeriod(initial: Period = DEFAULT_PERIOD) {
  const [period, setPeriod] = useState<Period>(initial);
  return { period, setPeriod, query: periodQuery(period) };
}
