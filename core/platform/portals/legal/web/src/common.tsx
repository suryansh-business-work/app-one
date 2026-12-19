/** Pieces every Legal page shares: loading and error states, the module of a page, labels, tones and confirmations. */
import { canManage, FormDialog, recordApi, useApi, usePortal, type Module, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** The module of the portal definition a page works on. */
export function useModule(id: string): Module {
  const { definition } = usePortal();
  const found = definition.modules.find((m) => m.id === id);
  if (!found) throw new Error(`The Legal portal has no ${id} module`);
  return found;
}

/** Owners and admins: they decide appeals, close grievances, publish the officer and send notices. */
export function useManager(): boolean {
  const { session, org } = usePortal();
  return canManage(session, org);
}

/** The options of a select field, as `{ value, label }`. */
export function useOptions(module: string, field: string): Array<{ value: string; label: string }> {
  return useModule(module).fields.find((f) => f.key === field)?.options ?? [];
}

export function useLabel(module: string, field: string): (value: unknown) => string {
  const options = useOptions(module, field);
  return (value) => options.find((o) => o.value === value)?.label ?? (typeof value === 'string' ? value : '');
}

const TONES: Record<string, Tone> = {
  // Contracts
  draft: 'neutral', 'in-review': 'info', 'sent-for-signature': 'warn', active: 'good', expired: 'bad', terminated: 'bad', archived: 'neutral',
  // Policies
  published: 'good', retired: 'neutral',
  // Signing
  unsigned: 'warn', signed: 'good',
  // Grievances
  received: 'warn', resolved: 'good', rejected: 'bad',
  // Appeals
  pending: 'warn', accepted: 'good', denied: 'bad',
  // Reported content
  'taken-down': 'bad', dismissed: 'good',
  // Notices
  queued: 'info', sent: 'good', failed: 'bad',
  // Signature requests
  opened: 'info', declined: 'bad', cancelled: 'neutral',
  // Requests to legal
  new: 'warn', 'in-progress': 'info', waiting: 'warn', done: 'good',
  low: 'neutral', normal: 'neutral', high: 'warn', urgent: 'bad',
};

export const toneOf = (_field: string, value: string): Tone | undefined => TONES[value];

/** A select over a module field's options. */
export function OptionField({ module, field, value, onChange, error, label, ...rest }: Readonly<
  { module: string; field: string; value: string; onChange: (v: string) => void; error?: string; label?: string } & Omit<TextFieldProps, 'onChange' | 'value' | 'error'>
>) {
  const m = useModule(module);
  const f = m.fields.find((x) => x.key === field);
  return (
    <TextField
      select size="small" fullWidth label={label ?? f?.label ?? field} value={value}
      onChange={(e) => onChange(e.target.value)} error={Boolean(error)} helperText={error} {...rest}
    >
      {(f?.options ?? []).map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

/** The draft of a form, its errors, and a text box for one of its values. */
export function useDraft<D extends object>(start: D | (() => D)) {
  const [draft, setDraft] = useState<D>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const put = (key: keyof D, value: D[keyof D]) => setDraft((d) => ({ ...d, [key]: value }));
  const text = (key: keyof D & string, label: string, { helperText, ...rest }: Omit<TextFieldProps, 'label' | 'value' | 'onChange' | 'error'> = {}) => (
    <TextField
      fullWidth label={label} value={draft[key]} onChange={(e) => put(key, e.target.value as D[keyof D])}
      error={Boolean(errors[key])} helperText={errors[key] ?? helperText} {...rest}
    />
  );
  return { draft, errors, setErrors, put, text };
}

export const DAY: Pick<TextFieldProps, 'type' | 'slotProps'> = { type: 'date', slotProps: { inputLabel: { shrink: true } } };

/** A button that picks one file; the input lies over it, so the keyboard and screen readers reach it. */
export function FilePick({ label, name, accept, disabled, onPick }: Readonly<{ label: string; name: string; accept: string; disabled?: boolean; onPick: (file: File) => void }>) {
  return (
    <Button component="label" role={undefined} tabIndex={-1} variant="outlined" color="inherit" disabled={disabled} sx={{ '&:focus-within': { outline: 2, outlineOffset: 2 } }}>
      {label}
      <Box
        component="input" type="file" accept={accept} aria-label={name} disabled={disabled}
        onChange={(e: { target: HTMLInputElement }) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
        }}
        sx={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, cursor: 'pointer' }}
      />
    </Button>
  );
}

/** The record a page shows: picked in its list, or named in the address (`?open=<id>`), which is a link to share. */
export function useOpened(module: string) {
  const { org } = usePortal();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<PortalRecord | null>(null);
  const id = params.get('open');
  const here = picked?.id === id ? picked : null;
  const found = useApi<PortalRecord>(id && !here ? recordApi(org.slug, module, id) : null);
  const open = (next: PortalRecord | null) => {
    setPicked(next);
    setParams(next ? { open: next.id } : {}, { replace: true });
  };
  return { opened: id ? here ?? found.data : null, problem: id && !here ? found.error : null, open };
}

/** "Are you sure?" with the consequence spelled out. */
export function Confirm({ title, children, confirmLabel, danger, onConfirm, onClose }: Readonly<{
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}>) {
  return (
    <FormDialog title={title} submitLabel={confirmLabel} busyLabel="Working…" danger={danger} maxWidth="xs" onClose={onClose} onSubmit={async () => { await onConfirm(); }}>
      <Typography variant="body2" component="div">{children}</Typography>
    </FormDialog>
  );
}

