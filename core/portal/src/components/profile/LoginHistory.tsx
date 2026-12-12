import { Alert, Box, Button, Card, CardContent, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useState } from 'react';
import type { LoginHistoryItem } from '../../../server/profile.ts';
import { api } from '../../api.ts';
import { formatDateTime, formatRelative } from '../../dates.tsx';

const OUTCOME: Record<LoginHistoryItem['outcome'], { label: string; color: 'success' | 'error' | 'info' }> = {
  success: { label: 'Signed in', color: 'success' },
  failed: { label: 'Wrong password', color: 'error' },
  signup: { label: 'Account created', color: 'info' },
};

type Props = Readonly<{ items: LoginHistoryItem[]; activeSessions: number; onChanged: () => void }>;

export function LoginHistory({ items, activeSessions, onChanged }: Props) {
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const failedRecently = items.some((item) => item.outcome === 'failed');

  const revokeOthers = async () => {
    setBusy(true);
    try {
      const result = await api<{ signedOut: number }>('/profile/sessions/revoke-others', { method: 'POST' });
      setStatus({ ok: true, message: `Signed out ${result.signedOut} other session${result.signedOut === 1 ? '' : 's'}.` });
      onChanged();
    } catch (error) {
      setStatus({ ok: false, message: error instanceof Error ? error.message : 'Could not sign out other sessions' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, mb: 2 }}>
          <Box sx={{ flexGrow: 1 }}>
            <Typography variant="h6" component="h3">Login history</Typography>
            <Typography variant="body2" color="text.secondary">
              Your last {items.length} sign-in events. {activeSessions} active session{activeSessions === 1 ? '' : 's'}. History is kept for 90 days.
            </Typography>
          </Box>
          <Button variant="outlined" onClick={() => void revokeOthers()} disabled={busy || activeSessions <= 1}>Sign out other sessions</Button>
        </Stack>
        {failedRecently && <Alert severity="warning" sx={{ mb: 2 }}>There were failed sign-in attempts on your account. If they were not you, sign out other sessions.</Alert>}
        {status && <Alert severity={status.ok ? 'success' : 'error'} sx={{ mb: 2 }}>{status.message}</Alert>}
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>When</TableCell>
                <TableCell>Event</TableCell>
                <TableCell>Device</TableCell>
                <TableCell>IP address</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.length === 0 && (
                <TableRow><TableCell colSpan={4}><Typography color="text.secondary">No sign-in activity yet.</Typography></TableCell></TableRow>
              )}
              {items.map((item) => (
                <TableRow key={`${item.at}-${item.outcome}`} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatRelative(item.at)}</Typography>
                    <Typography variant="caption" color="text.secondary">{formatDateTime(item.at)}</Typography>
                  </TableCell>
                  <TableCell><Chip size="small" variant="outlined" color={OUTCOME[item.outcome].color} label={OUTCOME[item.outcome].label} /></TableCell>
                  <TableCell>{item.device}</TableCell>
                  <TableCell>{item.ip.replace('::ffff:', '')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
