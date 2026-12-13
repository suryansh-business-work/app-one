import { z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';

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

/** What a dashboard reports on: a preset length ending now, or a calendar range. */
export type Period = { days: number; from?: string; to?: string; platform: string };

export const DEFAULT_PERIOD: Period = { days: 30, platform: 'all' };

/** Minutes east of UTC, so the server cuts days where the viewer does. */
export const viewerOffset = () => -new Date().getTimezoneOffset();

/** The query string a period is sent as. */
export function periodQuery(p: Period, offset = viewerOffset()): string {
  const q = new URLSearchParams();
  if (p.from && p.to) {
    q.set('from', p.from);
    q.set('to', p.to);
  } else {
    q.set('days', String(p.days));
  }
  q.set('offset', String(offset));
  if (p.platform !== 'all') q.set('platform', p.platform);
  return q.toString();
}

const DAY_MS = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');

/** A calendar range: both dates, in order, not in the future, at most a year. */
export const rangeSchema = z
  .object({ from: date, to: date })
  .refine((r) => r.from <= r.to, { message: 'The start must be on or before the end', path: ['to'] })
  .refine((r) => r.from <= new Date().toISOString().slice(0, 10), { message: 'The start cannot be in the future', path: ['from'] })
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / DAY_MS < 366, { message: 'A range can cover at most a year', path: ['to'] });

type Props = Readonly<{ value: Period; onChange: (next: Period) => void; platforms?: boolean }>;

/** The period picker every dashboard shares, and the platform filter of the product views. */
export function PeriodBar({ value, onChange, platforms = false }: Props) {
  const custom = Boolean(value.from && value.to);
  const [range, setRange] = useState({ from: value.from ?? '', to: value.to ?? '' });
  const [editing, setEditing] = useState(custom);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const choose = (choice: string) => {
    if (choice === 'custom') {
      setEditing(true);
      return;
    }
    setEditing(false);
    setErrors({});
    onChange({ days: Number(choice), platform: value.platform });
  };
  const apply = () => {
    const parsed = rangeSchema.safeParse(range);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? 'to')] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    onChange({ ...value, from: parsed.data.from, to: parsed.data.to });
  };

  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'flex-start' }}>
      <TextField select size="small" label="Period" value={editing ? 'custom' : String(value.days)} onChange={(e) => choose(e.target.value)} sx={{ minWidth: 150 }}>
        {PRESETS.map((d) => <MenuItem key={d} value={String(d)}>{d === 365 ? 'Last year' : `Last ${d} days`}</MenuItem>)}
        <MenuItem value="custom">Dates…</MenuItem>
      </TextField>
      {editing && (
        <>
          <TextField size="small" type="date" label="From" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} error={!!errors.from} helperText={errors.from} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField size="small" type="date" label="To" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} error={!!errors.to} helperText={errors.to} slotProps={{ inputLabel: { shrink: true } }} />
          <Button variant="outlined" color="inherit" onClick={apply}>Apply</Button>
        </>
      )}
      {platforms && (
        <TextField select size="small" label="Platform" value={value.platform} onChange={(e) => onChange({ ...value, platform: e.target.value })} sx={{ minWidth: 150 }}>
          {PLATFORMS.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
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
