/** Pieces every Legal page shares: loading and error states, the module of a page, labels, tones and confirmations. */
import { canManage, FormDialog, usePortal, type Module, type Tone } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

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
  // Notices
  queued: 'info', sent: 'good', failed: 'bad',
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

/** Field errors on a draft: a TextField's props for one key. */
export function fieldProps<D extends Record<string, unknown>>(draft: D, errors: Record<string, string>, set: (key: keyof D, value: string) => void, key: keyof D & string) {
  return {
    value: (draft[key] as string | undefined) ?? '',
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
    error: Boolean(errors[key]),
    helperText: errors[key],
    size: 'small' as const,
    fullWidth: true,
  };
}
