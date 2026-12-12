/**
 * Callback requests: people who asked to be called. The list by status, a new request taken over the phone or
 * chat, and one request's page (`?callback=<id>`) where the agent records the call: how long it took, what was
 * agreed, then marks it contacted or closes it.
 */
import { Card, check, formatDateTime, FormDialog, KeyValues, recordApi, SectionHeader, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { callbackOutcome, listPath, num, requestCallback, str } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField, useParam } from './common.tsx';
import { callbackSchema, outcomeSchema } from './schemas.ts';

const STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'closed', label: 'Closed' },
];

/** "4 min 30 s" from whole seconds. */
export function durationText(seconds: number | null): string {
  if (seconds === null) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? (s ? `${m} min ${s} s` : `${m} min`) : `${s} s`;
}

export function Callbacks({ title }: Readonly<{ title: string }>) {
  const [open, setOpen] = useParam('callback');
  if (open) return <CallbackPage id={open} onBack={() => setOpen(null)} />;
  return <CallbackList title={title} onOpen={setOpen} />;
}

function CallbackList({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState('pending');
  const [creating, setCreating] = useState(false);
  const list = useApi<RecordPage>(listPath(org.slug, 'callbacks', { status }, '', { field: 'createdAt', dir: 'desc' }));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="People who asked us to call them back."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New request</Button>}
      />
      <Box sx={{ maxWidth: 260 }}>
        <SelectField label="Status" value={status} onChange={setStatus} options={STATUSES} all="All" />
      </Box>
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : (list.data?.items.length ?? 0) === 0 ? (
          <Empty>No callback requests here.</Empty>
        ) : (
          <Table size="small" aria-label="Callback requests">
            <TableHead>
              <TableRow>
                <TableCell>Request</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Phone</TableCell>
                <TableCell>Preferred time</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Asked</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data?.items.map((c) => (
                <TableRow key={c.id} hover sx={{ cursor: 'pointer' }} onClick={() => onOpen(c.id)}>
                  <TableCell>{str(c.values.requestNo) || '—'}</TableCell>
                  <TableCell><Button size="small" onClick={(e) => { e.stopPropagation(); onOpen(c.id); }}>{str(c.values.name)}</Button></TableCell>
                  <TableCell>{str(c.values.phone)}</TableCell>
                  <TableCell>{str(c.values.preferredTime) ? formatDateTime(str(c.values.preferredTime)) : 'Any time'}</TableCell>
                  <TableCell><Chip value={c.values.status} /></TableCell>
                  <TableCell>{formatDateTime(c.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {creating && <NewCallbackDialog onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); onOpen(id); }} />}
    </Stack>
  );
}

function NewCallbackDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ name: '', phone: '', email: '', reason: '', preferredTime: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  return (
    <FormDialog
      title="New callback request"
      submitLabel="Add request"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(callbackSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        const v = checked.value;
        const made = await requestCallback(org.slug, { ...v, preferredTime: v.preferredTime ? new Date(v.preferredTime).toISOString() : null });
        onDone(made.callback.id);
      }}
    >
      {field('name', 'Name')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {field('phone', 'Phone')}
        {field('email', 'Email')}
      </Stack>
      {field('preferredTime', 'Preferred time', { type: 'datetime-local', slotProps: { inputLabel: { shrink: true } } })}
      {field('reason', 'Reason', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}

export function CallbackPage({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const loaded = useApi<PortalRecord>(recordApi(org.slug, 'callbacks', id));
  const [fresh, setFresh] = useState<PortalRecord | null>(null);
  const [minutes, setMinutes] = useState('');
  const [conclusion, setConclusion] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cb = fresh ?? loaded.data;
  if (loaded.loading && !cb) return <Loading />;
  if (loaded.error && !cb) return <Problem error={loaded.error} retry={loaded.reload} />;
  if (!cb) return null;
  const v = cb.values;
  const status = str(v.status);

  const record = async (action: 'contacted' | 'close') => {
    const checked = check(outcomeSchema, { durationMinutes: minutes, conclusion });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setProblem(null);
    setBusy(true);
    try {
      const made = await callbackOutcome(org.slug, id, {
        action,
        durationMinutes: checked.value.durationMinutes ? Number(checked.value.durationMinutes) : null,
        conclusion: checked.value.conclusion,
      });
      setFresh(made.callback);
      setMinutes('');
      setConclusion('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Box><Button size="small" onClick={onBack}>← All callback requests</Button></Box>
      <SectionHeader title={`${str(v.requestNo) || 'Callback'} · ${str(v.name)}`} description={str(v.reason) || 'No reason given.'} actions={<Chip value={status} />} />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, alignItems: 'start' }}>
        <Card title="Request">
          <KeyValues
            columns={1}
            items={[
              ['Phone', str(v.phone) ? <a key="tel" href={`tel:${str(v.phone)}`}>{str(v.phone)}</a> : '—'],
              ['Email', str(v.email) || '—'],
              ['Preferred time', str(v.preferredTime) ? formatDateTime(str(v.preferredTime)) : 'Any time'],
              ['Asked', formatDateTime(cb.createdAt)],
              ['Called by', str(v.contactedBy) || '—'],
              ['Called at', str(v.contactedAt) ? formatDateTime(str(v.contactedAt)) : '—'],
              ['Call length', durationText(num(v.durationSeconds))],
              ['Outcome', str(v.conclusion) || '—'],
            ]}
          />
        </Card>
        <Card title="Record the call">
          {status === 'closed' ? <Empty>This request is closed.</Empty> : (
            <Stack spacing={1.5}>
              <TextField label="Call length (minutes)" type="number" value={minutes} onChange={(e) => setMinutes(e.target.value)} size="small" error={Boolean(errors.durationMinutes)} helperText={errors.durationMinutes} />
              <TextField label="What was agreed" value={conclusion} onChange={(e) => setConclusion(e.target.value)} multiline minRows={3} size="small" error={Boolean(errors.conclusion)} helperText={errors.conclusion} />
              <Stack direction="row" spacing={1}>
                {status === 'pending' && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void record('contacted')}>Mark contacted</Button>}
                <Button color="inherit" disabled={busy} onClick={() => void record('close')}>Close request</Button>
              </Stack>
            </Stack>
          )}
        </Card>
      </Box>
    </Stack>
  );
}
