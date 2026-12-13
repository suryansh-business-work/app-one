/** Pieces the Website pages share: who may act, loading and error states, form fields and in-section addresses. */
import { canManage, Problem, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useCallback, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Loading } from '@dashapp/platform-ui';

export { Loading };

/** The open organization, the signed-in person and whether they are one of its owners or admins. */
export function useSite() {
  const { session, org } = usePortal();
  return { org: org.slug, admin: canManage(session, org), me: session.user.email };
}

/** A load that failed (the kit's `Problem`), with a way to try again. */
export function LoadError({ error, onRetry }: Readonly<{ error: Error; onRetry?: () => void }>) {
  return <Problem error={error} retry={onRetry} />;
}

type ApiState<T> = { data: T | null; error: Error | null; loading: boolean; reload: () => void };

/** Loading, error or the page for an API state. */
export function Loaded<T>({ state, children }: Readonly<{ state: ApiState<T>; children: (data: T) => ReactNode }>) {
  if (state.error) return <LoadError error={state.error} onRetry={state.reload} />;
  if (state.data) return <>{children(state.data)}</>;
  return <Loading />;
}

/** One query parameter of the section's address, as state (`?job=<id>`, `?site=<id>`). */
export function useParam(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  const set = useCallback((next: string | null) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next === null) copy.delete(name);
      else copy.set(name, next);
      return copy;
    });
  }, [name, setParams]);
  return [value, set];
}

type FieldProps = Readonly<{
  label: string; value: string; onChange: (value: string) => void; error?: string; help?: string; type?: string;
  required?: boolean; multiline?: boolean; rows?: number; maxLength?: number; disabled?: boolean; mono?: boolean;
}>;

/** A labelled text box with its error under it. */
export function Field({ label, value, onChange, error, help, type = 'text', required, multiline, rows, maxLength, disabled, mono }: FieldProps) {
  return (
    <TextField
      label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help}
      type={type} required={required} multiline={multiline} minRows={multiline ? rows ?? 2 : undefined} size="small" fullWidth disabled={disabled}
      slotProps={{
        inputLabel: type === 'date' || type === 'datetime-local' ? { shrink: true } : undefined,
        htmlInput: { ...(maxLength ? { maxLength } : {}), ...(mono ? { style: { fontFamily: 'monospace', fontSize: 13 } } : {}) },
      }}
    />
  );
}

/** A labelled drop-down of `[value, label]` options. */
export function Choice({ label, value, onChange, options, error, help, allowEmpty, disabled }: Readonly<{
  label: string; value: string; onChange: (value: string) => void; options: ReadonlyArray<readonly [string, string]>; error?: string; help?: string;
  allowEmpty?: string; disabled?: boolean;
}>) {
  return (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help} size="small" fullWidth disabled={disabled}>
      {allowEmpty !== undefined && <MenuItem value="">{allowEmpty}</MenuItem>}
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
}

export function Toggle({ label, checked, onChange, disabled }: Readonly<{ label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }>) {
  return <FormControlLabel control={<Switch checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />} label={label} />;
}

/** Two fields side by side on wide screens. */
export function Row({ children }: Readonly<{ children: ReactNode }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>{children}</Box>;
}

/** The non-empty trimmed strings and the other set values of a form (what the API takes for optional fields). */
export function compact<T extends Record<string, unknown>>(values: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === 'string') {
      if (v.trim()) out[k] = v.trim();
    } else if (v !== null && v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}

/** "12 Dec 2026" for an ISO time; '' for none. */
export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
