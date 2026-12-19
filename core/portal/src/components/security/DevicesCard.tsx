import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Skeleton, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import type { DeviceView } from '../../../server/account/sessions.ts';
import { api, useApi } from '../../api.ts';
import { useAuth } from '../../auth.tsx';
import { formatRelative } from '../../dates.tsx';

/** Every browser and phone that is signed in, with a way to end each of them, the others, or all. */
export function DevicesCard() {
  const { data, error, reload } = useApi<DeviceView[]>('/profile/sessions');
  const { refresh } = useAuth();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  const run = async (path: string, method: string, text: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await api(`/profile/sessions${path}`, { method });
      setMessage({ ok: true, text });
      await reload();
    } catch (problem) {
      setMessage({ ok: false, text: problem instanceof Error ? problem.message : 'This did not work. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, mb: 2 }}>
          <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
            <Typography variant="h6" component="h3">My devices</Typography>
            <Typography variant="body2" color="text.secondary">Where your account is signed in now. See one you do not know? Sign it out and change your password.</Typography>
          </Box>
          <Button variant="outlined" disabled={busy || (data?.length ?? 0) <= 1} onClick={() => void run('/revoke-others', 'POST', 'The other devices are signed out.')}>Sign out the others</Button>
          <Button color="error" disabled={busy} onClick={() => setAsking(true)}>Sign out everywhere</Button>
        </Box>
        {message && <Alert severity={message.ok ? 'success' : 'error'} role={message.ok ? 'status' : 'alert'} sx={{ mb: 2 }}>{message.text}</Alert>}
        {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
        {!data && !error && <Skeleton variant="rounded" height={120} />}
        <Stack component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {data?.map((device) => (
            <Box component="li" key={device.id} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
              <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600 }}>{device.app ? `Mobile app (${device.device})` : device.device}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  {device.ip ? `${device.ip.replace('::ffff:', '')} · ` : ''}signed in {formatRelative(device.since)}{device.app ? '' : ` · used ${formatRelative(device.lastSeenAt)}`}
                </Typography>
              </Box>
              {device.current
                ? <Chip size="small" color="success" variant="outlined" label="This device" />
                : <Button variant="outlined" disabled={busy} aria-label={`Sign out ${device.device}`} onClick={() => void run(`/${device.id}`, 'DELETE', 'That device is signed out.')}>Sign out</Button>}
            </Box>
          ))}
        </Stack>
      </CardContent>
      <Dialog open={asking} onClose={() => setAsking(false)} aria-labelledby="everywhere-title">
        <DialogTitle id="everywhere-title">Sign out everywhere?</DialogTitle>
        <DialogContent><DialogContentText>Every device is signed out, this one too. You then sign in again.</DialogContentText></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={() => void api('/profile/sessions/revoke-all', { method: 'POST' }).then(refresh, () => { setAsking(false); setMessage({ ok: false, text: 'This did not work. Try again.' }); })}>Sign out everywhere</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
