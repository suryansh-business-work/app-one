/** Pieces every CRM page shares: loading and error states, the lead-type picker, stage chips, one query parameter. */
import { StatusChip, useChoices, usePortal, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useSearchParams } from 'react-router-dom';
import type { Option } from './api.ts';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** One query parameter of the page (`?type=…`), and a setter that keeps the others. */
export function useParam(name: string): [string, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(name) ?? '';
  const set = (next: string | null) =>
    setParams((old) => {
      const p = new URLSearchParams(old);
      if (next) p.set(name, next);
      else p.delete(name);
      return p;
    });
  return [value, set];
}

/** The lead types of the definition (the `leadType` select of the leads module). */
export function useLeadTypes(): Option[] {
  const { definition } = usePortal();
  const field = definition.modules.find((m) => m.id === 'leads')?.fields.find((f) => f.key === 'leadType');
  return (field?.options ?? []).map((o) => ({ value: o.value, label: o.label }));
}

/** The lead types a form offers: the ones that are switched on, and the one it already has. */
export function useOfferedLeadTypes(current = ''): Option[] {
  return useChoices('leads', 'leadType').offered(current);
}

export const labelOf = (options: Option[], value: string): string => options.find((o) => o.value === value)?.label ?? value;

/** "1 lead", "12 leads". */
export const leadCount = (n: number): string => `${n} ${n === 1 ? 'lead' : 'leads'}`;

/** A select of lead types; `all` adds "All lead types" (the empty value). */
export function LeadTypeSelect({ value, onChange, all, label = 'Lead type', error, helperText }: Readonly<{
  value: string;
  onChange: (value: string) => void;
  all?: boolean;
  label?: string;
  error?: boolean;
  helperText?: string;
}>) {
  const types = useLeadTypes();
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 180 }} error={error} helperText={helperText}>
      {all && <MenuItem value="">All lead types</MenuItem>}
      {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
    </TextField>
  );
}

/** Stage tones (the stage editor's palette) as chip tones. */
export const TONE_OF: Record<string, Tone> = {
  primary: 'info', info: 'info', accent: 'info', secondary: 'neutral', warning: 'warn', success: 'good', error: 'bad', neutral: 'neutral',
};

export function StageChip({ name, tone }: Readonly<{ name: string; tone: string }>) {
  return <StatusChip label={name} tone={TONE_OF[tone] ?? 'neutral'} />;
}

const QUALIFICATION: Record<string, { label: string; tone: Tone }> = {
  qualified: { label: 'Qualified', tone: 'good' },
  'not-qualified': { label: 'Not qualified', tone: 'bad' },
  'pending-verification': { label: 'Pending verification', tone: 'warn' },
};

export function QualificationChip({ value }: Readonly<{ value: unknown }>) {
  const q = typeof value === 'string' ? QUALIFICATION[value] : undefined;
  return q ? <StatusChip label={q.label} tone={q.tone} /> : <StatusChip label="Not scored" />;
}

/** Band tones of the quality model (success, warning, error) as chip tones. */
export const bandTone = (tone: string): Tone => (tone === 'success' ? 'good' : tone === 'warning' ? 'warn' : tone === 'error' ? 'bad' : 'neutral');

/** A bar with a label and a count, for small breakdowns (no chart library). */
export function Bars({ rows, label }: Readonly<{ rows: Array<{ key: string; label: string; count: number }>; label: string }>) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (rows.length === 0) return <Empty>Nothing to show yet.</Empty>;
  return (
    <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 0.75 }}>
      {rows.map((r) => (
        <Box component="li" key={r.key} sx={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 30%) 1fr 48px', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" noWrap title={r.label}>{r.label}</Typography>
          <Box sx={{ height: 8, borderRadius: 4, bgcolor: 'action.hover', overflow: 'hidden' }}>
            <Box sx={{ width: `${(r.count / max) * 100}%`, height: '100%', bgcolor: 'primary.main' }} />
          </Box>
          <Typography variant="body2" sx={{ textAlign: 'right' }}>{r.count}</Typography>
        </Box>
      ))}
    </Box>
  );
}
