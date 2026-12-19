/** Pieces every Legal page shares: loading and error states, the module of a page, labels, tones and confirmations. */
import { canManage, FormDialog, FormSelect, recordApi, useApi, usePortal, type Module, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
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

/** One of a module field's options; it is named after the field unless `name` says otherwise. */
export function OptionField({ module, field, ...props }: Readonly<{ module: string; field: string; label?: string }>) {
  const f = useModule(module).fields.find((x) => x.key === field);
  return <FormSelect name={field} label={f?.label ?? field} options={f?.options} {...props} />;
}

/** Fields side by side, one under the other on a phone. */
export const Row = ({ children }: Readonly<{ children: ReactNode }>) => <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>{children}</Stack>;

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

