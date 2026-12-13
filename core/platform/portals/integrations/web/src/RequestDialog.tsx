import { ApiError, errorMessage } from '@dashapp/platform-ui';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { requestIntegration, type IntegrationRequest } from './api.ts';
import type { Group } from './types.ts';

/** Asks the dashapp team for a provider that is not offered yet. The answer comes back under Requests. */
export function RequestDialog({ org, groups, initialGroup, onClose }: Readonly<{ org: string; groups: Group[]; initialGroup: string; onClose: () => void }>) {
  const [input, setInput] = useState<IntegrationRequest>({ title: '', group: initialGroup, website: '', details: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const set = (key: keyof IntegrationRequest) => (event: { target: { value: string } }) => setInput((v) => ({ ...v, [key]: event.target.value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestIntegration(org, input);
      setSent(true);
    } catch (err) {
      setErrors(err instanceof ApiError ? err.fields : {});
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle>Request an integration</DialogTitle>
      <DialogContent>
        {sent ? (
          <Alert severity="success">Sent to the dashapp team. Follow it, and their answer, under Requests.</Alert>
        ) : (
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Typography variant="body2" color="text.secondary">
              Missing a provider? Tell us which one and what it should do here.
            </Typography>
            <TextField label="Integration" value={input.title} onChange={set('title')} required placeholder="e.g. Zoho Mail" error={!!errors.title} helperText={errors.title} />
            <TextField select label="Kind" value={input.group} onChange={set('group')}>
              {groups.map((g) => (
                <MenuItem key={g.id} value={g.id}>
                  {g.name}
                </MenuItem>
              ))}
              <MenuItem value="other">Something else</MenuItem>
            </TextField>
            <TextField label="Website or API docs" value={input.website} onChange={set('website')} type="url" placeholder="https://" error={!!errors.website} helperText={errors.website} />
            <TextField label="What should it do?" value={input.details} onChange={set('details')} multiline minRows={3} error={!!errors.details} helperText={errors.details} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {sent ? 'Close' : 'Cancel'}
        </Button>
        {!sent && (
          <Button type="submit" variant="contained" disabled={busy}>
            {busy ? 'Sending…' : 'Send request'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
