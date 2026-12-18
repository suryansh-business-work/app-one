/**
 * API keys: make a key (shown once, with a copy button), rotate it (a new key takes over, the old one stops at once)
 * and revoke it. Only the first characters of a key are kept, so a lost key is rotated, never shown again.
 */
import {
  canManage, check, FormDialog, formatDate, formatDateTime, listQuery, moduleApi, ScrollBox, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import ContentCopy from '@mui/icons-material/ContentCopyOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createKey, localToday, revokeKey, rotateKey, str, type Issued } from './api.ts';
import { keySchema, SCOPES, type KeyDraft } from './schemas.ts';

export const SCOPE_LABELS: Record<string, string> = {
  read: 'Read records', write: 'Write records', delete: 'Delete records', files: 'Files', events: 'Events', webhooks: 'Webhooks', admin: 'Admin',
};

type Filter = 'active' | 'revoked' | '';
type Confirm = { kind: 'rotate' | 'revoke'; key: PortalRecord };

/** Expired: still active on paper, but its last day has passed. */
export const isExpired = (key: PortalRecord, today: string) => key.values.status === 'active' && str(key.values.expiresOn) !== '' && str(key.values.expiresOn) < today;

function KeyStatus({ keyRecord, today }: Readonly<{ keyRecord: PortalRecord; today: string }>) {
  if (keyRecord.values.status === 'revoked') return <StatusChip label="Revoked" />;
  if (isExpired(keyRecord, today)) return <StatusChip label="Expired" tone="warn" />;
  return <StatusChip label="Active" tone="good" />;
}

export function ApiKeys({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<{ title: string; secret: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const today = localToday();
  const keys = useApi<RecordPage>(withQuery(moduleApi(org.slug, 'api-keys'), listQuery({ filters: filter ? { status: filter } : {}, sort: { field: 'createdAt', dir: 'desc' }, page: 1, pageSize: 100 })));
  const items = keys.data?.items ?? [];

  const done = (result: Issued, heading: string) => {
    setIssued({ title: heading, secret: result.secret });
    keys.reload();
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Keys let your apps and partners call the organization's API. A key is shown once: copy it when you make it."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setCreating(true)}>Create key</Button>}
      />
      {!manager && <Alert severity="info">Only the organization's owners and admins can make, rotate or revoke keys.</Alert>}
      <Tabs value={filter} onChange={(_, v: Filter) => setFilter(v)} aria-label="Key status">
        <Tab value="active" label="Active" />
        <Tab value="revoked" label="Revoked" />
        <Tab value="" label="All" />
      </Tabs>
      {keys.loading && <LinearProgress aria-label="Loading" />}
      {keys.error && <Alert severity="error" action={<Button color="inherit" onClick={keys.reload}>Retry</Button>}>{keys.error.message}</Alert>}
      {!keys.loading && !keys.error && items.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
          {filter === 'revoked' ? 'No revoked keys.' : 'No API keys yet. Create one to call the API.'}
        </Typography>
      )}
      {items.length > 0 && (
        <ScrollBox label="API keys">
          <Table size="small" aria-label="API keys">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Key</TableCell>
                <TableCell>Scopes</TableCell>
                <TableCell>Created</TableCell>
                <TableCell>Last used</TableCell>
                <TableCell>Expires</TableCell>
                <TableCell>Status</TableCell>
                {manager && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((k) => {
                const scopes = Array.isArray(k.values.scopes) ? (k.values.scopes as string[]) : [];
                const client = k.refs?.client?.title;
                return (
                  <TableRow key={k.id}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(k.values.name)}</Typography>
                      {client && <Typography variant="caption" color="text.secondary">{client}</Typography>}
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{str(k.values.keyPrefix)}…</TableCell>
                    <TableCell>
                      <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>{scopes.map((s) => <Chip key={s} size="small" label={SCOPE_LABELS[s] ?? s} />)}</Stack>
                    </TableCell>
                    <TableCell>{formatDateTime(k.createdAt)}</TableCell>
                    <TableCell>{str(k.values.lastUsedAt) ? formatDateTime(str(k.values.lastUsedAt)) : 'Never'}</TableCell>
                    <TableCell>{str(k.values.expiresOn) ? formatDate(str(k.values.expiresOn)) : 'Never'}</TableCell>
                    <TableCell><KeyStatus keyRecord={k} today={today} /></TableCell>
                    {manager && (
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {k.values.status === 'active' && (
                          <>
                            <Button size="small" color="inherit" onClick={() => setConfirm({ kind: 'rotate', key: k })}>Rotate</Button>
                            <Button size="small" color="error" onClick={() => setConfirm({ kind: 'revoke', key: k })}>Revoke</Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
      {creating && <CreateKeyDialog today={today} onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); done(r, 'Key created'); }} />}
      {confirm && (
        <FormDialog
          title={confirm.kind === 'rotate' ? `Rotate “${str(confirm.key.values.name)}”?` : `Revoke “${str(confirm.key.values.name)}”?`}
          description={confirm.kind === 'rotate'
            ? 'A new key with the same name, scopes and expiry takes over. The old key stops working at once, so update every app that uses it.'
            : 'Apps that use this key stop working at once. This cannot be undone.'}
          submitLabel={confirm.kind === 'rotate' ? 'Rotate key' : 'Revoke key'}
          busyLabel={confirm.kind === 'rotate' ? 'Rotating…' : 'Revoking…'}
          danger
          onClose={() => setConfirm(null)}
          onSubmit={async () => {
            if (confirm.kind === 'rotate') {
              const r = await rotateKey(org.slug, confirm.key.id);
              setConfirm(null);
              done(r, 'Key rotated');
            } else {
              await revokeKey(org.slug, confirm.key.id);
              setConfirm(null);
              keys.reload();
            }
          }}
        >
          <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{str(confirm.key.values.keyPrefix)}…</Typography>
        </FormDialog>
      )}
      {issued && <SecretDialog title={issued.title} secret={issued.secret} onClose={() => setIssued(null)} />}
    </Stack>
  );
}

const EMPTY: KeyDraft = { name: '', client: '', scopes: [], expiresOn: '', notes: '' };

export function CreateKeyDialog({ today, onClose, onCreated }: Readonly<{ today: string; onClose: () => void; onCreated: (r: Issued) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<KeyDraft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clients = useApi<RecordPage>(withQuery(moduleApi(org.slug, 'api-clients'), listQuery({ sort: { field: 'name', dir: 'asc' }, page: 1, pageSize: 100 })));
  const set = (key: keyof KeyDraft, value: KeyDraft[keyof KeyDraft]) => setDraft((d) => ({ ...d, [key]: value }));
  const toggle = (scope: string) => set('scopes', draft.scopes.includes(scope) ? draft.scopes.filter((s) => s !== scope) : [...draft.scopes, scope]);

  return (
    <FormDialog
      title="Create API key"
      description="Name the key after what uses it. With no scopes picked, the key may only read."
      submitLabel="Create key"
      busyLabel="Creating…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(keySchema(today), draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        onCreated(await createKey(org.slug, checked.value));
      }}
    >
      <TextField label="Name" required value={draft.name} onChange={(e) => set('name', e.target.value)} error={Boolean(errors.name)} helperText={errors.name ?? 'Such as CI deploys or the billing sync.'} size="small" fullWidth autoFocus />
      <TextField select label="API client" value={draft.client} onChange={(e) => set('client', e.target.value)} error={Boolean(errors.client)} helperText={errors.client ?? 'Optional. A suspended client stops its keys.'} size="small" fullWidth>
        <MenuItem value="">None</MenuItem>
        {(clients.data?.items ?? []).map((c) => <MenuItem key={c.id} value={c.id}>{str(c.values.name)}</MenuItem>)}
      </TextField>
      <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}>
        <FormLabel component="legend">Scopes</FormLabel>
        <FormGroup row>
          {SCOPES.map((s) => <FormControlLabel key={s} control={<Checkbox size="small" checked={draft.scopes.includes(s)} onChange={() => toggle(s)} />} label={SCOPE_LABELS[s]} />)}
        </FormGroup>
        {errors.scopes && <FormHelperText error>{errors.scopes}</FormHelperText>}
      </Box>
      <TextField label="Expires" type="date" value={draft.expiresOn} onChange={(e) => set('expiresOn', e.target.value)} error={Boolean(errors.expiresOn)} helperText={errors.expiresOn ?? 'Leave empty for a key that does not expire.'} size="small" slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today } }} />
      <TextField label="Notes" value={draft.notes} onChange={(e) => set('notes', e.target.value)} error={Boolean(errors.notes)} helperText={errors.notes} size="small" multiline minRows={2} fullWidth />
    </FormDialog>
  );
}

/** The new key, once: a warning, the key with a copy button, and Done. */
export function SecretDialog({ title, secret, onClose }: Readonly<{ title: string; secret: string; onClose: () => void }>) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="secret-title">
      <DialogTitle id="secret-title">{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Alert severity="warning">Copy this key now. It is not stored and will not be shown again.</Alert>
          <TextField
            value={secret} fullWidth label="API key"
            slotProps={{ input: { readOnly: true, sx: { fontFamily: 'monospace' }, endAdornment: <InputAdornment position="end"><IconButton aria-label="Copy key" onClick={() => void copy()}><ContentCopy fontSize="small" /></IconButton></InputAdornment> } }}
          />
          {copied && <Typography role="status" variant="caption" color="success.main" sx={{ fontWeight: 700 }}>Copied to the clipboard.</Typography>}
          {failed && <Typography role="status" variant="caption" color="error">Could not copy. Select the key and copy it yourself.</Typography>}
          <Typography variant="body2" color="text.secondary">Send it in the <code>x-api-key</code> header. Check it with <code>GET /api/v1/whoami</code> (see API docs).</Typography>
        </Stack>
      </DialogContent>
      <DialogActions><Button variant="contained" color="inherit" onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
}
