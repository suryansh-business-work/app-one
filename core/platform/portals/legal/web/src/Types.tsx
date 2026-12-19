/** The archive by type: how many documents and policies there are of each kind, how many are done, and which ones. */
import { OpenRow, ScrollBox, sectionPath, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { api, type TypeCount } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';

const WHAT = { documents: { name: 'Documents', done: 'signed' }, policies: { name: 'Policies', done: 'published' } };

export function Types({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const loaded = useApi<{ types: TypeCount[] }>(api.types(org.slug));
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<TypeCount | null>(null);
  const all = loaded.data?.types ?? [];
  const wanted = query.trim().toLowerCase();
  const shown = all.filter((t) => t.type.toLowerCase().includes(wanted));
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {loaded.error && <Problem error={loaded.error} retry={loaded.reload} />}
      {!loaded.data && !loaded.error && <Loading />}
      {loaded.data && all.length === 0 && <Empty>No documents or policies yet.</Empty>}
      {all.length > 0 && (
        <>
          <TextField label="Search types" value={query} onChange={(e) => setQuery(e.target.value)} sx={{ maxWidth: 420 }} />
          {shown.length === 0 && <Empty>No type has that name.</Empty>}
          {shown.length > 0 && (
            <ScrollBox label={title}>
              <Table size="small" aria-label={title}>
                <TableHead>
                  <TableRow>
                    <TableCell>Type</TableCell><TableCell>Kept in</TableCell><TableCell align="right">How many</TableCell><TableCell align="right">Signed or published</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((t) => (
                    <OpenRow key={t.module + t.type} onOpen={() => setOpen(t)}>
                      <TableCell sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{t.type}</TableCell>
                      <TableCell>{WHAT[t.module].name}</TableCell>
                      <TableCell align="right">{t.count}</TableCell>
                      <TableCell align="right">{t.done}</TableCell>
                    </OpenRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </>
      )}
      {open && (
        <Dialog open onClose={() => setOpen(null)} fullWidth maxWidth="sm" aria-labelledby="type-title">
          <DialogTitle id="type-title">{open.type}</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{open.count} in {WHAT[open.module].name}, {open.done} {WHAT[open.module].done}</Typography>
            {open.items.map((i) => (
              <Typography key={i.id} variant="body2" sx={{ py: 0.5, overflowWrap: 'anywhere' }}>
                <Link component={RouterLink} to={`${sectionPath(org.slug, open.module)}?open=${encodeURIComponent(i.id)}`}>{i.title}</Link>{i.number && ` · ${i.number}`}
              </Typography>
            ))}
            {open.count > open.items.length && <Typography variant="caption" color="text.secondary">The first {open.items.length} are shown.</Typography>}
          </DialogContent>
          <DialogActions><Button color="inherit" onClick={() => setOpen(null)}>Close</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
