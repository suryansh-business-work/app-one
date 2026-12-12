/**
 * Move leads: file leads under the lead type they really are. Pick leads of one type, the type they move to and a
 * reason; custom values the new type has no field for are kept in the lead's notes.
 */
import { Card, check, FormDialog, listQuery, moduleApi, SectionHeader, StatusChip, useApi, useDebounced, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { moveLeads, str, type MoveAnswer } from './api.ts';
import { Empty, LeadTypeSelect, labelOf, Loading, Problem, useLeadTypes } from './common.tsx';
import { moveSchema } from './schemas.ts';

type List = { items: PortalRecord[]; total: number };
const OUTCOME = { moved: { label: 'Moved', tone: 'good' }, skipped: { label: 'Skipped', tone: 'warn' }, failed: { label: 'Failed', tone: 'bad' } } as const;

export function MoveLeads({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const types = useLeadTypes();
  const [from, setFrom] = useState(types[0]?.value ?? 'business');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const [picked, setPicked] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<MoveAnswer | null>(null);
  const leads = useApi<List>(withQuery(moduleApi(org.slug, 'leads'), listQuery({ q: search, filters: { leadType: from }, pageSize: 100 })));
  const items = leads.data?.items ?? [];

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const review = () => {
    const c = check(moveSchema, { ids: picked, from, to, reason });
    setErrors(c.ok ? {} : c.errors);
    if (c.ok) setConfirming(true);
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="File leads under the lead type they really are." />
      <Card>
        <Stack spacing={1.5}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <LeadTypeSelect label="From" value={from} onChange={(v) => { setFrom(v); setPicked([]); setResult(null); }} />
            <LeadTypeSelect label="To" value={to} onChange={setTo} error={Boolean(errors.to)} helperText={errors.to} />
            <TextField size="small" label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          </Stack>
          <TextField size="small" label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} error={Boolean(errors.reason)} helperText={errors.reason} />
          {errors.ids && <Alert severity="error">{errors.ids}</Alert>}
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
            <Button variant="contained" color="inherit" onClick={review}>Move {picked.length} leads</Button>
            <Typography variant="body2" color="text.secondary">{picked.length} picked · at most 100 at a time</Typography>
          </Stack>
        </Stack>
      </Card>
      {result && (
        <Card title="How the move went">
          <Typography variant="body2" sx={{ mb: 1 }}>{result.moved} moved, {result.skipped} skipped, {result.failed} failed.</Typography>
          <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label="Move results">
            {result.rows.map((r) => (
              <Stack component="li" key={r.id} direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <StatusChip label={OUTCOME[r.outcome].label} tone={OUTCOME[r.outcome].tone} />
                <Typography variant="body2">{r.name || r.id}{r.reason ? ` — ${r.reason}` : ''}{r.carried.length ? ` · kept in notes: ${r.carried.join(', ')}` : ''}</Typography>
              </Stack>
            ))}
          </Stack>
        </Card>
      )}
      {leads.error && !leads.data && <Problem error={leads.error} retry={leads.reload} />}
      {leads.loading && !leads.data && <Loading />}
      {leads.data && items.length === 0 && <Empty>No {labelOf(types, from).toLowerCase()} leads.</Empty>}
      {items.length > 0 && (
        <Table size="small" aria-label="Leads to move">
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox
                  checked={items.every((l) => picked.includes(l.id))}
                  onChange={(e) => setPicked(e.target.checked ? items.map((l) => l.id) : [])}
                  slotProps={{ input: { 'aria-label': 'Pick all' } }}
                />
              </TableCell>
              <TableCell>Lead</TableCell>
              <TableCell>Company</TableCell>
              <TableCell>City</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((l) => (
              <TableRow key={l.id} hover onClick={() => toggle(l.id)} sx={{ cursor: 'pointer' }}>
                <TableCell padding="checkbox"><Checkbox checked={picked.includes(l.id)} slotProps={{ input: { 'aria-label': `Pick ${str(l.values.name)}` } }} /></TableCell>
                <TableCell>{str(l.values.name)}</TableCell>
                <TableCell>{str(l.values.company) || '—'}</TableCell>
                <TableCell>{str(l.values.city) || '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {confirming && (
        <FormDialog
          title={`Move ${picked.length} leads?`}
          description={`From ${labelOf(types, from)} to ${labelOf(types, to)}. Values the new type has no field for are kept in each lead's notes.`}
          submitLabel="Move"
          busyLabel="Moving…"
          onClose={() => setConfirming(false)}
          onSubmit={async () => {
            const answer = await moveLeads(org.slug, { ids: picked, to, reason: reason.trim() || undefined });
            setResult(answer);
            setPicked([]);
            setConfirming(false);
            leads.reload();
          }}
        >
          <Typography variant="body2">The leads keep their stage, score evidence and history.</Typography>
        </FormDialog>
      )}
    </Stack>
  );
}
