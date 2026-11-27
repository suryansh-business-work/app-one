import Add from '@mui/icons-material/Add';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useState, type SyntheticEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, useApi, type FileEntry } from '../api.ts';
import { FileBrowser } from '../components/FileBrowser.tsx';

function NewStandardDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (file: FileEntry) => void }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const file = await api<FileEntry>('/standards', { method: 'POST', body: { title } });
      setTitle('');
      setError(null);
      onCreated(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the standard');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={(event) => void submit(event)}>
        <DialogTitle>New standard</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Creates <code>standards/&lt;NAME&gt;.md</code> and adds a link to it in <code>agent.md</code>.
          </DialogContentText>
          <TextField autoFocus fullWidth label="Title" placeholder="Notifications" value={title} onChange={(event) => setTitle(event.target.value)} error={error !== null} helperText={error ?? ' '} />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !title.trim()}>{busy ? 'Creating…' : 'Create'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function StandardsPage() {
  const { data, error, reload } = useApi<FileEntry[]>('/files');
  const [params, setParams] = useSearchParams();
  const dialogOpen = params.get('new') === '1';
  const setDialogOpen = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set('new', '1');
    else next.delete('new');
    setParams(next);
  };
  const standards = data ? data.filter((file) => file.group === 'Standards' || file.path === 'agent.md') : null;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="h4" component="h2" sx={{ fontWeight: 600, flexGrow: 1 }}>Standards</Typography>
        <Button variant="contained" startIcon={<Add />} onClick={() => setDialogOpen(true)}>New standard</Button>
      </Stack>
      <Alert severity="info">Changes save directly to the markdown files in this repository. Review them with Git before committing.</Alert>
      <FileBrowser files={standards} error={error} emptyMessage="No standards match the filter." onSaved={() => void reload()} />
      <NewStandardDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreated={(file) => {
          void reload();
          setParams({ file: file.path });
        }}
      />
    </Stack>
  );
}
