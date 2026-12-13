import { errorMessage } from '@dashapp/platform-ui';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Link, Stack, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { uploadTo, type Result } from './api.ts';
import type { Connection } from './types.ts';

/** Uploads one file through a storage connection: proof that it stores and serves files. Logged under Deliveries. */
export function UploadDialog({ org, connection, onClose, onDone }: Readonly<{ org: string; connection: Connection; onClose: () => void; onDone: () => void }>) {
  const [file, setFile] = useState<File | null>(null);
  const [folder, setFolder] = useState('dashapp-test');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<(Result & { url?: string | null }) | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setResult(null);
    setProgress(0);
    try {
      const res = await uploadTo(org, connection.id, file!, folder.trim(), setProgress);
      setResult(res);
      onDone();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle>Upload · {connection.name}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          {result && (
            <Alert severity={result.ok ? 'success' : 'error'} sx={{ overflowWrap: 'anywhere' }}>
              {result.message}{' '}
              {result.url && (
                <Link href={result.url} target="_blank" rel="noopener noreferrer">
                  {result.url}
                </Link>
              )}
            </Alert>
          )}
          <Typography variant="body2" color="text.secondary">
            Up to 25 MB. The file goes to the provider and comes back with its public link.
          </Typography>
          <Button variant="outlined" component="label" disabled={busy}>
            {file ? file.name : 'Choose a file'}
            <input hidden type="file" aria-label="File to upload" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Button>
          <TextField label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)} helperText="Inside the storage; leave blank for the top." />
          {busy && <LinearProgress variant="determinate" value={progress * 100} aria-label="Upload progress" />}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        <Button type="submit" variant="contained" disabled={busy || !file}>
          {busy ? 'Uploading…' : 'Upload'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
