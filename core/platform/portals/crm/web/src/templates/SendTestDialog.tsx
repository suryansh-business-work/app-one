/**
 * "Send test email": one address and the values to use (the template's defaults filled in). Sends the saved
 * template, so unsaved changes are flagged first. Duncit's `SendTestDialog`.
 */
import { notifySuccess, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { sendTest } from './api.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = Readonly<{ templateId: string; dirty: boolean; variables: readonly { key: string; sample: string }[]; onClose: () => void }>;

export function SendTestDialog({ templateId, dirty, variables, onClose }: Props) {
  const { org, session } = usePortal();
  const [to, setTo] = useState(session.user.email);
  const [vars, setVars] = useState<Record<string, string>>(() => Object.fromEntries(variables.map((v) => [v.key, v.sample])));
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setFailure(null);
    if (!EMAIL.test(to.trim())) return setError('Enter a valid email.');
    setError(null);
    setBusy(true);
    try {
      const r = await sendTest(org.slug, templateId, to.trim(), vars);
      notifySuccess(r.message || 'Sent');
      onClose();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="send-test-title">
      <DialogTitle id="send-test-title">Send test email</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          {dirty && <Alert severity="warning">You have unsaved changes. The test uses the saved template: save the template first to test them.</Alert>}
          {failure && <Alert severity="error">{failure}</Alert>}
          <TextField label="To" type="email" value={to} onChange={(e) => setTo(e.target.value)} error={Boolean(error)} helperText={error ?? 'The test goes out with "[Test]" before the subject and the attachments.'} autoFocus />
          {variables.length > 0 && (
            <>
              <Typography variant="subtitle2">Values</Typography>
              {variables.map((v) => (
                <TextField key={v.key} size="small" label={`Value for ${v.key}`} value={vars[v.key] ?? ''} onChange={(e) => setVars({ ...vars, [v.key]: e.target.value })} />
              ))}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void send()} disabled={busy}>{busy ? 'Sending…' : 'Send'}</Button>
      </DialogActions>
    </Dialog>
  );
}
