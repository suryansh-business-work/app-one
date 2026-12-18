/** Pieces every HR page shares: who may act, loading and error states, form fields and in-section navigation. */
import { canManage, Problem, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import TablePagination from '@mui/material/TablePagination';
import TextField from '@mui/material/TextField';
import { useCallback, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Loading } from '@dashapp/platform-ui';

export { Loading };

/** HR managers (organization owners and admins) act; members only see that the desk is not theirs. */
export function useHr() {
  const { session, org } = usePortal();
  return { org: org.slug, canAct: canManage(session, org), me: session.user.email };
}

/** The no-access note a member gets instead of an HR page. */
export function NoAccess() {
  return <Alert severity="info">Only HR managers can open this. Ask an organization admin if you need access.</Alert>;
}

/** A load that failed (the kit's `Problem`), with a way to try again. */
export function LoadError({ error, onRetry }: Readonly<{ error: Error; onRetry?: () => void }>) {
  return <Problem error={error} retry={onRetry} />;
}

type ApiState<T> = { data: T | null; error: Error | null; loading: boolean; reload: () => void };

/** Loading, error or the page for an API state. A failed reload shows the error, not the stale page. */
export function Loaded<T>({ state, children }: Readonly<{ state: ApiState<T>; children: (data: T) => ReactNode }>) {
  if (state.error) return <LoadError error={state.error} onRetry={state.reload} />;
  if (state.data) return <>{children(state.data)}</>;
  return <Loading />;
}

/** One query parameter of the section's address, as state (`?employee=<id>`, `?run=<id>`). */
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
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  type?: string;
  required?: boolean;
  multiline?: boolean;
  maxLength?: number;
  disabled?: boolean;
}>;

/** A labelled text box with its error under it. */
export function Field({ label, value, onChange, error, help, type = 'text', required, multiline, maxLength, disabled }: FieldProps) {
  return (
    <TextField
      label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help}
      type={type} required={required} multiline={multiline} minRows={multiline ? 2 : undefined} size="small" fullWidth disabled={disabled}
      slotProps={{ inputLabel: type === 'date' || type === 'month' ? { shrink: true } : undefined, htmlInput: maxLength ? { maxLength } : undefined }}
    />
  );
}

/** A labelled drop-down of `[value, label]` options. */
export function Choice({ label, value, onChange, options, error, help, allowEmpty }: Readonly<{
  label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]>; error?: string; help?: string; allowEmpty?: string;
}>) {
  return (
    <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help} size="small" fullWidth>
      {allowEmpty !== undefined && <MenuItem value="">{allowEmpty}</MenuItem>}
      {options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
    </TextField>
  );
}

/** How many records the request lists show at a time. */
export const PAGE_SIZE = 50;

/** Page numbers under a list that does not fit on one page. */
export function Pager({ total, page, onPage }: Readonly<{ total: number; page: number; onPage: (page: number) => void }>) {
  if (total <= PAGE_SIZE) return null;
  return (
    <TablePagination component="div" count={total} page={page - 1} rowsPerPage={PAGE_SIZE} rowsPerPageOptions={[PAGE_SIZE]}
      onPageChange={(_, next) => onPage(next + 1)} />
  );
}

/** "Asha, Ravi and 3 more": the first `max` of a list of names. */
export const someNames = (names: string[], max: number): string =>
  names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', ');

/** Two fields side by side on wide screens. */
export function Row({ children }: Readonly<{ children: ReactNode }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>{children}</Box>;
}
