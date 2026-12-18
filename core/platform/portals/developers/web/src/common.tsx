/** Parts the pages share: who may change things, table columns with their own cells, the scope picker and a secret shown once. */
import {
  canManage, errorMessage, formatDateTime, Loading, notifyError, Problem, StatusChip, useApi, usePortal,
  type DataColumn, type Module, type PortalRecord, type Tone,
} from '@dashapp/platform-ui';
import ContentCopy from '@mui/icons-material/ContentCopyOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { cataloguePath, type Catalogue } from './api.ts';

export const useModule = (id: string): Module => usePortal().definition.modules.find((m) => m.id === id)!;

/** Whether this person may change keys, clients and webhooks (the server checks it again). */
export function useManager(): boolean {
  const { org, session } = usePortal();
  return canManage(session, org);
}

export const ReadOnly = ({ what }: Readonly<{ what: string }>) => <Alert severity="info">{`Only the organization's owners and admins can ${what}.`}</Alert>;

type Column = DataColumn<PortalRecord>;

/** The module's columns in the order of `keys` (the rest after them, hidden), with the cells of `cells` drawn by them. */
export function arranged(all: Column[], keys: readonly string[], cells: Record<string, Column['render']>): Column[] {
  const place = (c: Column) => {
    const at = keys.indexOf(c.field);
    return at < 0 ? keys.length : at;
  };
  return [...all]
    .sort((a, b) => place(a) - place(b))
    .map((c) => ({ ...c, hidden: !keys.includes(c.field), render: cells[c.field] ?? c.render }));
}

export const when = (at: string | null | undefined, never = 'Never'): string => (at ? formatDateTime(at) : never);

/** Runs an action of a button; a failure is told in a toast. */
export async function tried(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    notifyError(errorMessage(error));
  }
}

const RESULT: Record<string, [string, Tone]> = {
  ok: ['Working', 'good'], warning: ['Last call failed', 'warn'], failing: ['Failing', 'bad'], idle: ['Nothing yet', 'neutral'], off: ['Off', 'neutral'],
  pass: ['Fine', 'good'], warn: ['Look at this', 'warn'], fail: ['Fix this', 'bad'],
  active: ['Active', 'good'], paused: ['Paused', 'neutral'], suspended: ['Suspended', 'warn'], revoked: ['Revoked', 'neutral'], expired: ['Expired', 'warn'],
};

/** The chip of a health state, a check result or a status. */
export function State({ value }: Readonly<{ value: string }>) {
  const [label, tone] = RESULT[value] ?? [value, 'neutral'];
  return <StatusChip label={label} tone={tone} />;
}

/** Loads what the API can do (scopes, events, endpoints) and shows `children` with it. */
export function WithCatalogue({ children }: Readonly<{ children: (c: Catalogue) => ReactNode }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Catalogue>(cataloguePath(org.slug));
  if (error) return <Problem error={error} retry={reload} />;
  return data ? children(data) : <Loading />;
}

export const toggled = (all: string[], one: string): string[] => (all.includes(one) ? all.filter((x) => x !== one) : [...all, one]);

/** A ticked box per scope, each with what it opens. */
export function ScopePicker({ picked, onChange, error }: Readonly<{ picked: string[]; onChange: (scopes: string[]) => void; error?: string }>) {
  return (
    <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}>
      <FormLabel component="legend">Scopes</FormLabel>
      <WithCatalogue>
        {(c) => (
          <Stack spacing={0.5}>
            {c.scopes.map((s) => (
              <Box key={s.id}>
                <FormControlLabel control={<Checkbox size="small" checked={picked.includes(s.id)} onChange={() => onChange(toggled(picked, s.id))} />} label={s.label} />
                <Typography variant="caption" color="text.secondary" component="div" sx={{ pl: 4 }}>{s.about}</Typography>
              </Box>
            ))}
          </Stack>
        )}
      </WithCatalogue>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Box>
  );
}

/** A new key or signing secret, once: a warning, the text with a copy button, and Done. */
export function SecretDialog({ title, label, secret, children, onClose }: Readonly<{ title: string; label: 'API key' | 'Signing secret'; secret: string; children: ReactNode; onClose: () => void }>) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const what = label === 'API key' ? 'key' : 'secret';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="secret-title">
      <DialogTitle id="secret-title">{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Alert severity="warning">{`Copy this ${what} now. It will not be shown again.`}</Alert>
          <TextField
            value={secret} fullWidth label={label}
            slotProps={{ input: { readOnly: true, sx: { fontFamily: 'monospace' }, endAdornment: <InputAdornment position="end"><IconButton aria-label={`Copy ${what}`} onClick={() => void copy()}><ContentCopy fontSize="small" /></IconButton></InputAdornment> } }}
          />
          {copied === true && <Typography role="status" variant="caption" color="success.main" sx={{ fontWeight: 700 }}>Copied to the clipboard.</Typography>}
          {copied === false && <Typography role="status" variant="caption" color="error">{`Could not copy. Select the ${what} and copy it yourself.`}</Typography>}
          <Typography variant="body2" color="text.secondary" component="div">{children}</Typography>
        </Stack>
      </DialogContent>
      <DialogActions><Button variant="contained" color="inherit" onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
}

/** What to do with a new key, for the secret dialog. */
export const KeyHint = () => <>Send it in the <code>x-api-key</code> header. Check it with <code>GET /api/v1/whoami</code> (see API docs).</>;
