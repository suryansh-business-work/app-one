/** Newsletter subscribers: how many are subscribed, who they are, and unsubscribing one by hand. */
import { errorMessage, SectionHeader, Stat, StatusChip, useApi, useDebounced } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { listPath, txt, updateRecord, type Page, type Rec } from '../api.ts';
import { day, Loaded, useSite } from '../common.tsx';

export const SOURCES: Record<string, string> = { 'website-footer': 'Website footer', 'website-page': 'Website page', 'mobile-web': 'Mobile web', admin: 'Added by staff', other: 'Other' };

export function Newsletter({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const state = useApi<Page<Rec>>(listPath(org, 'subscribers', {}, search));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const unsubscribe = async (s: Rec) => {
    setBusy(s.id);
    setProblem(null);
    try {
      await updateRecord(org, 'subscribers', s, { status: 'unsubscribed', unsubscribedAt: new Date().toISOString() });
      state.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="People who asked for the newsletter on the website." />
      <TextField size="small" label="Search by email or name" value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 360 }} />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Loaded state={state}>
        {(data) => {
          const active = data.items.filter((s) => txt(s, 'status') === 'subscribed').length;
          return (
            <>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' }, gap: 1.5 }}>
                <Stat label="Subscribers" value={data.total} />
                <Stat label="Subscribed" value={active} />
                <Stat label="Unsubscribed" value={data.items.length - active} hint={data.total > data.items.length ? 'Of the latest 200' : undefined} />
              </Box>
              {data.items.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">{search ? 'No subscriber matches.' : 'No subscribers yet.'}</Typography></Paper>
              ) : (
                <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
                  <Table size="small">
                    <TableHead><TableRow><TableCell>Email</TableCell><TableCell>Name</TableCell><TableCell>Signed up from</TableCell><TableCell>Since</TableCell><TableCell>Status</TableCell><TableCell /></TableRow></TableHead>
                    <TableBody>
                      {data.items.map((s) => {
                        const subscribed = txt(s, 'status') === 'subscribed';
                        return (
                          <TableRow key={s.id}>
                            <TableCell>{txt(s, 'email')}</TableCell>
                            <TableCell>{txt(s, 'name') || '—'}</TableCell>
                            <TableCell>{SOURCES[txt(s, 'signupSource')] ?? '—'}</TableCell>
                            <TableCell>{day(s.createdAt)}</TableCell>
                            <TableCell><StatusChip label={subscribed ? 'Subscribed' : `Unsubscribed ${day(txt(s, 'unsubscribedAt'))}`.trim()} tone={subscribed ? 'good' : 'neutral'} /></TableCell>
                            <TableCell align="right">
                              {subscribed && <Button size="small" color="inherit" disabled={busy === s.id} onClick={() => void unsubscribe(s)} aria-label={`Unsubscribe ${txt(s, 'email')}`}>Unsubscribe</Button>}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Paper>
              )}
            </>
          );
        }}
      </Loaded>
    </Stack>
  );
}
