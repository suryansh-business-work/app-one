import { Alert, Box, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { api, ApiError } from '../../api.ts';
import type { Org } from './shared.tsx';

/** Danger zone: delete the organization and every membership after typing its name. */
export function DeleteOrgCard({ org, onDeleted }: Readonly<{ org: Org; onDeleted: () => void }>) {
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    if (busy) return;
    setOpen(false);
    setConfirmName('');
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/platform/orgs/${org.slug}`, { method: 'DELETE', body: { confirmName } });
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.confirmName ?? err.message) : 'Delete failed');
      setBusy(false);
    }
  };

  return (
    <Card sx={{ borderColor: 'error.main' }}>
      <CardContent>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
            <Typography variant="h6" component="h3">Delete organization</Typography>
            <Typography variant="body2" color="text.secondary">Removes the organization and all its members from every portal. This cannot be undone.</Typography>
          </Box>
          <Button variant="outlined" color="error" onClick={() => setOpen(true)}>Delete…</Button>
        </Stack>
      </CardContent>
      <Dialog open={open} onClose={close} fullWidth maxWidth="xs" aria-labelledby="delete-org-title">
        <DialogTitle id="delete-org-title">Delete “{org.name}”?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <DialogContentText variant="body2">Its {org.memberCount} member{org.memberCount === 1 ? '' : 's'} lose access to every portal of this organization.</DialogContentText>
            <TextField
              label={`Type ${org.name} to confirm`} value={confirmName} onChange={(event) => setConfirmName(event.target.value)} autoFocus
              error={!!error} helperText={error} slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>Cancel</Button>
          <Button variant="contained" color="error" onClick={() => void submit()} disabled={busy || confirmName !== org.name}>{busy ? 'Deleting…' : 'Delete'}</Button>
        </DialogActions>
      </Dialog>
      {error && !open && <Alert severity="error">{error}</Alert>}
    </Card>
  );
}
