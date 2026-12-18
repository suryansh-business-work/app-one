import { errorMessage } from '@dashapp/platform-ui';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { downloadJson, exportConnections, importConnections, previewImport, type ImportPreview, type ImportResult, type ImportSkipped } from './api.ts';
import type { Connection } from './types.ts';

/** Passphrases seal the secrets in the file; the server refuses shorter ones. */
const MIN_PASSPHRASE = 10;

const fileName = (org: string, only?: Connection) => {
  const day = new Date().toISOString().slice(0, 10);
  const what = only ? only.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'all';
  return `integrations-${org}-${what}-${day}.json`;
};

/** Downloads one connection, or all of them, as a file to upload into another organization or keep as a backup. */
export function ExportDialog({ org, only, count, onClose }: Readonly<{ org: string; only?: Connection; count: number; onClose: () => void }>) {
  const [withSecrets, setWithSecrets] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const short = withSecrets && passphrase.length < MIN_PASSPHRASE;
  const mismatch = withSecrets && again !== passphrase;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (short || mismatch) return;
    setBusy(true);
    setError(null);
    try {
      const file = await exportConnections(org, only ? [only.id] : [], withSecrets ? passphrase : '');
      downloadJson(fileName(org, only), file);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle>{only ? `Download ${only.name}` : `Download all ${count} connections`}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="body2" color="text.secondary">
            A JSON file with the settings, which portals may use each connection, and which one is the default. Upload it here or in another organization.
          </Typography>
          <FormControlLabel control={<Switch checked={withSecrets} onChange={(e) => setWithSecrets(e.target.checked)} />} label="Include keys and tokens" />
          {withSecrets ? (
            <>
              <TextField
                label="Passphrase"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                required
                autoComplete="new-password"
                error={passphrase.length > 0 && short}
                helperText={`At least ${MIN_PASSPHRASE} characters. The keys are encrypted with it; without it the file cannot restore them.`}
              />
              <TextField
                label="Passphrase again"
                type="password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                required
                autoComplete="new-password"
                error={again.length > 0 && mismatch}
                helperText={again.length > 0 && mismatch ? 'The two passphrases differ.' : ' '}
              />
            </>
          ) : (
            <Alert severity="info">Without keys, each uploaded connection asks for them again before it can send.</Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={busy || short || mismatch}>
          {busy ? 'Preparing…' : 'Download'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function summary(r: ImportResult): string {
  const parts = [`${r.created} added`, `${r.updated} updated`];
  if (r.skipped.length > 0) parts.push(`${r.skipped.length} skipped`);
  return `${parts.join(', ')}.`;
}

const SECRETS: Record<ImportResult['secrets'], string> = {
  restored: 'Keys and tokens were restored.',
  'left-out': 'The file had no keys: open each connection and enter them.',
  'passphrase-needed': 'The keys were not restored: upload again with the passphrase.',
};

function Skipped({ items }: Readonly<{ items: ImportSkipped[] }>) {
  return (
    <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
      {items.map((s) => (
        <li key={`${s.provider} ${s.name} ${s.reason}`}>
          {s.name}: {s.reason}
        </li>
      ))}
    </Box>
  );
}

/** What the chosen file would add and replace. */
function Preview({ plan }: Readonly<{ plan: ImportPreview }>) {
  const groups = [
    { label: 'Will be added', items: plan.planned.filter((p) => p.action === 'add') },
    { label: 'Will be replaced', items: plan.planned.filter((p) => p.action === 'replace') },
  ].filter((g) => g.items.length > 0);
  return (
    <Stack spacing={1}>
      {groups.map((g) => (
        <Box key={g.label}>
          <Typography variant="subtitle2">
            {g.label} ({g.items.length})
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {g.items.map((p) => `${p.name} (${p.providerName})`).join(', ')}
          </Typography>
        </Box>
      ))}
      {plan.planned.length === 0 && <Alert severity="warning">Nothing in this file can be uploaded.</Alert>}
      {plan.skipped.length > 0 && (
        <Alert severity="warning">
          Will be skipped:
          <Skipped items={plan.skipped} />
        </Alert>
      )}
      {plan.secrets === 'passphrase-needed' && <Alert severity="info">This file has keys: enter its passphrase to restore them too.</Alert>}
    </Stack>
  );
}

/** Uploads a downloaded file: connections with the same provider and name are updated, the rest are added. */
export function ImportDialog({ org, onClose, onDone }: Readonly<{ org: string; onClose: () => void; onDone: () => void }>) {
  const [file, setFile] = useState<{ name: string; data: unknown } | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [plan, setPlan] = useState<ImportPreview | null>(null);

  async function pick(picked: File | undefined) {
    setError(null);
    setResult(null);
    if (!picked) return;
    setPlan(null);
    setFile(null);
    let data: unknown;
    try {
      data = JSON.parse(await picked.text());
    } catch {
      setError(`${picked.name} is not a downloaded integrations file.`);
      return;
    }
    setBusy(true);
    try {
      setPlan(await previewImport(org, data));
      setFile({ name: picked.name, data });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await importConnections(org, file!.data, passphrase);
      setResult(res);
      setPlan(null);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle>Upload connections</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {result && (
            <Alert severity={result.skipped.length > 0 ? 'warning' : 'success'}>
              {summary(result)} {SECRETS[result.secrets]}
              {result.skipped.length > 0 && <Skipped items={result.skipped} />}
            </Alert>
          )}
          <Typography variant="body2" color="text.secondary">
            One connection or many, from a file downloaded here. A connection with the same provider and name is updated; the others are added.
          </Typography>
          <Button variant="outlined" component="label">
            {file ? file.name : 'Choose a file'}
            <input hidden type="file" accept="application/json,.json" aria-label="Integrations file" onChange={(e) => void pick(e.target.files?.[0])} />
          </Button>
          {plan && <Preview plan={plan} />}
          <TextField
            label="Passphrase"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoComplete="off"
            helperText="The one used to download it, if the file has keys."
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {result ? 'Done' : 'Cancel'}
        </Button>
        <Button type="submit" variant="contained" disabled={busy || !file}>
          {busy ? 'Working…' : 'Upload'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
