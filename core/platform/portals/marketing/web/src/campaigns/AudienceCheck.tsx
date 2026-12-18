/** Who a campaign reaches and who not, with the reason; single people are added or taken out by hand. */
import { errorMessage, notifyError, ScrollBox, Stat, StatusChip, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, Loading, Problem } from '../common.tsx';
import { peoplePath, saveHand, type AudienceCheck as Check, type Hand, type Reached } from './api.ts';
import { Pager } from './parts.tsx';

/** The reasons a person can get it in spite of; an opt-out or a missing address always counts. */
const FORCEABLE = ['Left out by hand', 'In an excluded list', 'Got enough campaign messages lately'];

/** The choices by hand with `person` on the other side: taken out, put back, or added whatever the lists say. */
export function moved(hand: Hand, person: Pick<Reached, 'id' | 'reason'>): Hand {
  const without = (l: string[]) => l.filter((x) => x !== person.id);
  if (!person.reason) return { ...hand, include: without(hand.include), leaveOut: [...hand.leaveOut, person.id] };
  if (hand.leaveOut.includes(person.id)) return { ...hand, leaveOut: without(hand.leaveOut) };
  return { ...hand, include: [...hand.include, person.id] };
}

export function AudienceCheck({ campaign, editable }: Readonly<{ campaign: string; editable: boolean }>) {
  const { org } = usePortal();
  const [show, setShow] = useState('reached');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const search = useDebounced(q.trim(), 300);
  const check = useApi<Check>(peoplePath(org.slug, campaign, show, search, page));
  if (!check.data) return check.error ? <Problem error={check.error} retry={check.reload} /> : <Loading />;
  const c = check.data;

  const move = async (p: Reached) => {
    setBusy(true);
    try {
      await saveHand(org.slug, campaign, moved(c.hand, p));
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setBusy(false);
      check.reload();
    }
  };
  const tab = (value: string, label: string) => <Button size="small" variant={show === value ? 'contained' : 'outlined'} aria-pressed={show === value} onClick={() => { setShow(value); setPage(1); }}>{label}</Button>;

  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
        <Stat label="Reached" value={c.reached} hint={`${c.hand.include.length} added by hand`} />
        <Stat label="Not reached" value={c.leftOut} hint={c.reasons.map((r) => `${r.reason}: ${r.count}`).join(' · ')} />
      </Box>
      <Stack direction="row" spacing={1}>
        {tab('reached', 'Who gets it')}
        {tab('left-out', 'Who is left out')}
        <TextField label="Search people" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} size="small" sx={{ flexGrow: 1 }} />
      </Stack>
      {c.items.length === 0 ? <Empty>Nobody here.</Empty> : (
        <ScrollBox label="People of this campaign">
          <Table size="small" aria-label="People of this campaign">
            <TableHead><TableRow><TableCell>Person</TableCell><TableCell>Address</TableCell><TableCell>Note</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {c.items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.name ?? '—'}{p.company && <Typography variant="caption" color="text.secondary" component="div">{p.company}</Typography>}</TableCell>
                  <TableCell>{p.email ?? p.phone ?? '—'}</TableCell>
                  <TableCell>{p.reason}{p.added && <StatusChip label="Added by hand" tone="info" />}</TableCell>
                  <TableCell align="right">
                    {editable && (!p.reason || FORCEABLE.includes(p.reason)) && <Button size="small" disabled={busy} onClick={() => void move(p)}>{p.reason ? 'Send it anyway' : 'Leave out'}</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
      <Pager page={c.page} pageSize={c.pageSize} total={c.total} onPage={setPage} />
    </Stack>
  );
}
