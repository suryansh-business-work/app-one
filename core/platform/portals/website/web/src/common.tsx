/** Pieces the Website pages share: who may act, loading and error states, form fields and in-section addresses. */
import { ApiError, asError, canManage, type ConfirmOptions, errorMessage, notifyError, notifySuccess, Problem, StatusChip, useConfirm, usePortal } from '@dashapp/platform-ui';
import ContentCopy from '@mui/icons-material/ContentCopy';
import MoreVert from '@mui/icons-material/MoreVert';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState, type FocusEvent, type ReactNode, type Ref } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Loading } from '@dashapp/platform-ui';
import { loadAll, type Rec } from './api.ts';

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

/** Every record of `module` that matches `filters` (null: nothing to load yet). Keeps the last list while reloading. */
export function useRecords(module: string | null, filters: Record<string, string> = {}): ApiState<Rec[]> {
  const { org } = useSite();
  const key = JSON.stringify(filters);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ data: Rec[] | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  useEffect(() => {
    if (module === null) return undefined;
    const stop = new AbortController();
    setState((s) => ({ ...s, loading: true }));
    loadAll(org, module, JSON.parse(key) as Record<string, string>, stop.signal)
      .then((data) => ({ data, error: null, loading: false }), (error: unknown) => ({ data: null, error: asError(error), loading: false }))
      .then((next) => { if (!stop.signal.aborted) setState(next); });
    return () => stop.abort();
  }, [org, module, key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}

/**
 * Runs something a button starts: asks first when there is `ask`, says `done` when it worked and why when it did
 * not. Answers whether it was done.
 */
export function useAct() {
  const confirm = useConfirm();
  return useCallback(async (work: () => Promise<unknown>, { ask, done }: { ask?: ConfirmOptions; done: string }): Promise<boolean> => {
    if (ask && !(await confirm(ask))) return false;
    try {
      await work();
      notifySuccess(done);
      return true;
    } catch (error) {
      notifyError(errorMessage(error));
      return false;
    }
  }, [confirm]);
}

export type MenuAction = { label: string; onClick: () => void; danger?: boolean };

/** The "⋮" button of a row or card, named after it ("About actions"), and what it offers. */
export function RowMenu({ name, actions }: Readonly<{ name: string; actions: readonly MenuAction[] }>) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <IconButton aria-label={`${name} actions`} aria-haspopup="menu" onClick={(e) => setAt(e.currentTarget)}><MoreVert fontSize="small" /></IconButton>
      {/* The menu is drawn elsewhere, but React still passes its clicks to the row it belongs to, which would open the row. */}
      <Menu open={at !== null} anchorEl={at} onClose={() => setAt(null)} onClick={(e) => e.stopPropagation()}>
        {actions.map((a) => <MenuItem key={a.label} sx={a.danger ? { color: 'error.main' } : undefined} onClick={() => { setAt(null); a.onClick(); }}>{a.label}</MenuItem>)}
      </Menu>
    </>
  );
}

/** A box that says a list is empty, and what to do about it. */
export function Nothing({ children }: Readonly<{ children: ReactNode }>) {
  return <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">{children}</Typography></Paper>;
}

/** An address to read and copy. */
export function CopyField({ label, value, help }: Readonly<{ label: string; value: string; help?: string }>) {
  const act = useAct();
  return (
    <TextField label={label} value={value} size="small" fullWidth helperText={help}
      slotProps={{ input: { readOnly: true, endAdornment: (
        <InputAdornment position="end">
          <IconButton edge="end" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void act(() => navigator.clipboard.writeText(value), { done: 'Copied' })}><ContentCopy fontSize="small" /></IconButton>
        </InputAdornment>
      ) } }} />
  );
}

const DESIGN_STATUS = { published: ['Published', 'good'], draft: ['Draft', 'neutral'], archived: ['Archived', 'warn'] } as const;

/** The status of a page or component. */
export function DesignStatus({ status }: Readonly<{ status: string }>) {
  const [label, tone] = DESIGN_STATUS[status as keyof typeof DESIGN_STATUS] ?? DESIGN_STATUS.draft;
  return <StatusChip label={label} tone={tone} />;
}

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
  multiline?: boolean; rows?: number; name?: string; onBlur?: (event: FocusEvent) => void; inputRef?: Ref<HTMLInputElement>;
}>;

/** A labelled text box with its error under it. */
export function Field({ value, onChange, error, help, multiline, rows = 2, ...input }: FieldProps) {
  return (
    <TextField
      {...input} value={value} onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error ?? help}
      multiline={multiline} minRows={multiline ? rows : undefined} fullWidth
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

/** `[value, label]` pairs as the options of a `FormSelect`. */
export const choices = (pairs: ReadonlyArray<readonly [string, string]>) => pairs.map(([value, label]) => ({ value, label }));

/** An input for code. */
export const MONO = { htmlInput: { style: { fontFamily: 'monospace', fontSize: 13 } } };

/** Waits for a save; `stale` is said when someone else saved first. */
export async function saving<T>(work: Promise<T>, stale = 'Someone else changed the settings. Reload to see their changes.'): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw error instanceof ApiError && error.status === 409 ? new ApiError(409, stale) : error;
  }
}

/** Two fields side by side on wide screens. */
export function Row({ children }: Readonly<{ children: ReactNode }>) {
  return <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>{children}</Box>;
}

/** "1 page", "3 pages". */
export const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** The texts of a list value. */
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** "12 Dec 2026" for an ISO time; '' for none. */
export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
