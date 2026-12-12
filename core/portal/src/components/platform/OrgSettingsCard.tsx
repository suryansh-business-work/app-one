import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api.ts';
import type { Org, OrgStatus } from './shared.tsx';

type Props = Readonly<{ org: Org; onSaved: () => void; onReload: () => void }>;

/** Name and status. Sends the version it was loaded with; a 409 means someone else saved first. */
export function OrgSettingsCard({ org, onSaved, onReload }: Props) {
  const [name, setName] = useState(org.name);
  const [status, setStatus] = useState<OrgStatus>(org.status);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== org.name || status !== org.status;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      await api(`/platform/orgs/${org.slug}`, { method: 'PUT', body: { name, status, version: org.version } });
      onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setStale(true);
      else if (error instanceof ApiError && Object.keys(error.fields).length > 0) setErrors(error.fields);
      else setFormError(error instanceof Error ? error.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3" sx={{ mb: 1.5 }}>Details</Typography>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <Stack spacing={1.5}>
            {stale && (
              <Alert severity="warning" action={<Button onClick={onReload}>Reload</Button>}>Someone else changed this organization. Reload to see their changes.</Alert>
            )}
            {formError && <Alert severity="error">{formError}</Alert>}
            <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} error={!!errors.name} helperText={errors.name} />
            <TextField
              select label="Status" value={status} onChange={(event) => setStatus(event.target.value as OrgStatus)} error={!!errors.status}
              helperText={errors.status ?? (status === 'suspended' ? 'Members cannot open its portals while it is suspended.' : 'Members can open its portals.')}
            >
              <MenuItem value="active">Active</MenuItem>
              <MenuItem value="suspended">Suspended</MenuItem>
            </TextField>
            <Box>
              <Button type="submit" variant="contained" disabled={busy || stale || !changed}>{busy ? 'Saving…' : 'Save changes'}</Button>
            </Box>
          </Stack>
        </form>
      </CardContent>
    </Card>
  );
}
