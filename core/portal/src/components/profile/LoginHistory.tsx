import { Alert, Box, Card, CardContent, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import type { LoginHistoryItem } from '../../../server/profile.ts';
import { formatDateTime, formatRelative } from '../../dates.tsx';

const OUTCOME: Record<LoginHistoryItem['outcome'], { label: string; color: 'success' | 'error' | 'info' }> = {
  success: { label: 'Signed in', color: 'success' },
  'code-needed': { label: 'Code not entered', color: 'info' },
  'code-failed': { label: 'Wrong code', color: 'error' },
  failed: { label: 'Wrong password', color: 'error' },
  signup: { label: 'Account created', color: 'info' },
};

export function LoginHistory({ items }: Readonly<{ items: LoginHistoryItem[] }>) {
  const guessed = items.some((item) => item.outcome === 'code-needed' || item.outcome === 'code-failed');
  const failedRecently = guessed || items.some((item) => item.outcome === 'failed');

  return (
    <Card>
      <CardContent>
        <Box sx={{ mb: 2 }}>
          <Typography variant="h6" component="h3">Sign-in activity</Typography>
          <Typography variant="body2" color="text.secondary">Your last {items.length} sign-ins and tries. They are kept for 90 days.</Typography>
        </Box>
        {failedRecently && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {guessed ? 'Someone entered your password but not the code. If that was not you, change your password now.' : 'There were sign-in tries with a wrong password. If they were not you, sign out your other devices.'}
          </Alert>
        )}
        <TableContainer>
          <Table>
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
