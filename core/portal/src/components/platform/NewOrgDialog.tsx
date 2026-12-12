import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api.ts';
import { monoFont } from '../../theme.ts';
import { slugFromName, type Org } from './shared.tsx';

type Props = Readonly<{ open: boolean; onClose: () => void; onCreated: (org: Org) => void }>;

/** Name plus the address (slug), derived from the name until the person edits it. */
export function NewOrgDialog({ open, onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setName('');
    setSlug('');
    setSlugEdited(false);
    setErrors({});
    setFormError(null);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const org = await api<Org>('/platform/orgs', { method: 'POST', body: { name, slug } });
      reset();
      onCreated(org);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) setErrors(error.fields);
      else setFormError(error instanceof Error ? error.message : 'Could not create the organization');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="xs" aria-labelledby="new-org-title">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <DialogTitle id="new-org-title">New organization</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            {formError && <Alert severity="error">{formError}</Alert>}
            <TextField
              label="Name" autoFocus required value={name} error={!!errors.name} helperText={errors.name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) setSlug(slugFromName(event.target.value));
              }}
            />
            <TextField
              label="Address" required value={slug} error={!!errors.slug}
              helperText={errors.slug ?? `Portals open it at <portal>.dashapp.cloud/o/${slug || 'address'}. Lowercase letters, digits and dashes.`}
              onChange={(event) => {
                setSlug(event.target.value.toLowerCase());
                setSlugEdited(true);
              }}
              slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', maxLength: 40, style: { fontFamily: monoFont } } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !name.trim() || !slug}>{busy ? 'Creating…' : 'Create'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
