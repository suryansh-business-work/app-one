import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { getDef } from '../../../server/catalog/index.ts';
import { api } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';
import { ENV_LABEL, scopePath, type ImportResult, type Target, type TransferFile } from './api.ts';
import { BrandIcon } from './BrandIcon.tsx';
import { fileStamp, saveJson } from './download.ts';

const MIN_PASSPHRASE = 12;

/**
 * Downloads settings as a JSON file. Secrets stay out unless a passphrase is set; then they are sealed with it
 * (AES-256-GCM, scrypt key) and only that passphrase opens them again.
 */
export function ExportDialog({ target, ids, label, onClose }: Readonly<{ target: Target; ids?: string[]; label: string; onClose: () => void }>) {
  const [withSecrets, setWithSecrets] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = withSecrets && passphrase.length < MIN_PASSPHRASE;
  const mismatch = withSecrets && confirm !== passphrase;

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await api<TransferFile>(`${scopePath(target)}/export`, { method: 'POST', body: { ...(ids ? { ids } : {}), ...(withSecrets ? { passphrase } : {}) } });
      const scope = target.scope === 'app' ? 'app' : 'global';
      saveJson(`integrations-${scope}${ids?.length === 1 ? `-${ids[0] ?? ''}` : ''}-${fileStamp()}.json`, file);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="export-title">
      <DialogTitle id="export-title">{label}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          <Typography variant="body2" color="text.secondary">
            The file holds each integration’s settings, whether it is active and the default, and which secrets are saved. Without a passphrase it never contains secrets; uploading it keeps the secrets already saved.
          </Typography>
          <FormControlLabel control={<Switch checked={withSecrets} onChange={(event) => setWithSecrets(event.target.checked)} />} label="Include secrets, sealed with a passphrase" />
          {withSecrets && (
            <>
              <TextField label="Passphrase" type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="new-password"
                error={passphrase !== '' && tooShort} helperText={`At least ${MIN_PASSPHRASE} characters. It is not stored anywhere: without it the secrets cannot be opened.`} />
              <TextField label="Repeat the passphrase" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password"
                error={confirm !== '' && mismatch} helperText={confirm !== '' && mismatch ? 'The passphrases differ' : ' '} />
            </>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => void download()} disabled={busy || tooShort || mismatch}>{busy ? 'Preparing…' : 'Download'}</Button>
      </DialogActions>
    </Dialog>
  );
}

type Loaded = { name: string; file: TransferFile | null; error: string | null };

/** Reads a picked file in the browser so its contents can be reviewed before anything is sent. */
export async function readTransferFile(picked: File): Promise<Loaded> {
  try {
    const parsed: unknown = JSON.parse(await picked.text());
    const file = parsed as TransferFile;
    if (!parsed || typeof parsed !== 'object' || file.format !== 'dashapp.superadmin.integrations' || !Array.isArray(file.integrations)) {
      return { name: picked.name, file: null, error: 'This is not an integrations file downloaded from this portal.' };
    }
    return { name: picked.name, file, error: null };
  } catch {
    return { name: picked.name, file: null, error: 'The file is not valid JSON.' };
  }
}

/** Shows an uploaded file, asks for the passphrase when its secrets are sealed, imports it and reports the result. */
export function ImportDialog({ target, loaded, onClose, onImported }: Readonly<{ target: Target; loaded: Loaded; onClose: () => void; onImported: () => void }>) {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(loaded.error);
  const [result, setResult] = useState<ImportResult | null>(null);
  const file = loaded.file;
  const sealed = file?.secrets === 'sealed';
  const wrongScope = file && file.scope !== target.scope;

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api<ImportResult>(`${scopePath(target)}/import`, { method: 'POST', body: { file, ...(sealed ? { passphrase } : {}) } }));
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="import-title">
      <DialogTitle id="import-title">Upload settings <Typography component="span" sx={{ fontFamily: monoFont, fontSize: 13, color: 'text.secondary' }}>{loaded.name}</Typography></DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {file && !result && (
            <>
              <Typography variant="body2" color="text.secondary">
                {file.scope === 'global' ? 'Global' : 'App'} settings downloaded {file.exportedAt ? formatDateTime(new Date(file.exportedAt)) : ''}{file.exportedBy ? ` by ${file.exportedBy}` : ''}.{' '}
                {sealed ? 'Secrets are sealed with a passphrase.' : 'No secrets are included; saved secrets are kept.'}
              </Typography>
              {wrongScope && <Alert severity="warning">This file holds {file.scope} settings; upload it on the {file.scope === 'global' ? 'global Integrations page' : 'app’s Integrations tab'}.</Alert>}
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1 }}>
                {file.integrations.map((entry) => {
                  const def = getDef(entry.id);
                  const envs = Object.keys(entry.envs);
                  return (
                    <Stack key={entry.id} direction="row" spacing={1} sx={{ p: 1, border: 1, borderColor: 'divider', borderRadius: 1, alignItems: 'center' }}>
                      {def ? <BrandIcon def={def} size={28} /> : null}
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>{def?.name ?? `Unknown: ${entry.id}`}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {entry.enabled ? 'Active' : 'Off'}{entry.isDefault ? ' · Default' : ''}{envs.length ? ` · ${envs.map((env) => (env in ENV_LABEL ? ENV_LABEL[env as keyof typeof ENV_LABEL] : env)).join(', ')}` : ''}
                        </Typography>
                      </Box>
                    </Stack>
                  );
                })}
              </Box>
              {sealed && (
                <TextField label="Passphrase" type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="off"
                  helperText="The passphrase the file was downloaded with." />
              )}
            </>
          )}
          {result && (
            <>
              <Alert severity={result.skipped.length ? 'warning' : 'success'}>
                Imported {result.imported.length} integration{result.imported.length === 1 ? '' : 's'}{result.skipped.length ? `; skipped ${result.skipped.length}` : ''}.
              </Alert>
              <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                {result.imported.map((id) => <Chip key={id} size="small" color="success" variant="outlined" label={getDef(id)?.name ?? id} />)}
              </Stack>
              {result.skipped.map((item) => <Typography key={item.id} variant="body2"><b>{getDef(item.id)?.name ?? item.id}</b>: {item.reason}</Typography>)}
            </>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{result ? 'Done' : 'Cancel'}</Button>
        {!result && <Button variant="contained" onClick={() => void run()} disabled={busy || !file || !!wrongScope || (sealed && passphrase === '')}>{busy ? 'Importing…' : 'Import'}</Button>}
      </DialogActions>
    </Dialog>
  );
}

export type { Loaded as LoadedTransferFile };
