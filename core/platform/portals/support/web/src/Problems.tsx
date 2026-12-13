/**
 * Reported problems: what people sent through Report a Problem. The list by status and category, a report taken
 * down for someone (with the categories and minimum length from Settings), and one report's page
 * (`?problem=<id>`): the message, the device it came from, the screenshots, its status and a follow-up ticket.
 */
import { Card, check, fileUrl, formatDateTime, FormDialog, KeyValues, recordApi, SectionHeader, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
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
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { listPath, openTicket, reportProblem, saveRecord, settingsPath, str, type SupportSettings } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField, useParam } from './common.tsx';
import { problemSchema } from './schemas.ts';

export const PROBLEM_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'in-review', label: 'In review' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];
const PLATFORMS = [
  { value: 'web', label: 'Web' },
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
  { value: 'email', label: 'Email' },
  { value: 'other', label: 'Other' },
];

type FileValue = { id: string; name?: string; mime?: string };
const files = (v: unknown): FileValue[] => (Array.isArray(v) ? v.filter((f): f is FileValue => typeof f === 'object' && f !== null && typeof (f as FileValue).id === 'string') : []);

export function Problems({ title }: Readonly<{ title: string }>) {
  const [open, setOpen] = useParam('problem');
  if (open) return <ProblemPage id={open} onBack={() => setOpen(null)} />;
  return <ProblemList title={title} onOpen={setOpen} />;
}

function ProblemList({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useApi<RecordPage>(listPath(org.slug, 'problems', { status }, q, { field: 'createdAt', dir: 'desc' }));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="What people sent through Report a Problem."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>Report a problem</Button>}
      />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
        <TextField label="Search" value={q} onChange={(e) => setQ(e.target.value)} size="small" placeholder="Reporter, message or report number" />
        <SelectField label="Status" value={status} onChange={setStatus} options={PROBLEM_STATUSES} all="All statuses" />
      </Box>
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : (list.data?.items.length ?? 0) === 0 ? (
          <Empty>No reports here.</Empty>
        ) : (
          <Table size="small" aria-label="Reported problems">
            <TableHead>
              <TableRow>
                <TableCell>Report</TableCell>
                <TableCell>Reporter</TableCell>
                <TableCell>Category</TableCell>
                <TableCell>Message</TableCell>
                <TableCell>Platform</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Sent</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data?.items.map((p) => (
                <TableRow key={p.id} hover sx={{ cursor: 'pointer' }} onClick={() => onOpen(p.id)}>
                  <TableCell><Button size="small" onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{str(p.values.reportNo) || 'Report'}</Button></TableCell>
                  <TableCell>{str(p.values.reporter)}</TableCell>
                  <TableCell>{str(p.values.category) || '—'}</TableCell>
                  <TableCell sx={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{str(p.values.message)}</TableCell>
                  <TableCell>{PLATFORMS.find((x) => x.value === p.values.platform)?.label ?? '—'}</TableCell>
                  <TableCell><Chip value={p.values.status} /></TableCell>
                  <TableCell>{formatDateTime(p.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {creating && <ReportDialog onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); onOpen(id); }} />}
    </Stack>
  );
}

export function ReportDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const settings = useApi<SupportSettings>(settingsPath(org.slug));
  const [draft, setDraft] = useState({ reporter: '', email: '', category: '', message: '', platform: 'web' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = settings.data?.problem;
  const categories = (form?.categories ?? []).filter((c) => c.active).map((c) => ({ value: c.key, label: c.label }));
  const set = (key: keyof typeof draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  return (
    <FormDialog
      title="Report a problem"
      description={form?.question}
      submitLabel="Send report"
      disabled={!form}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(problemSchema(form?.minLength ?? 10), draft);
        if (!checked.ok) return { fields: checked.errors };
        const made = await reportProblem(org.slug, { ...checked.value, platform: draft.platform });
        onDone(made.problem.id);
      }}
    >
      {settings.error && <Alert severity="error">{settings.error.message}</Alert>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField label="Reporter" value={draft.reporter} onChange={(e) => set('reporter')(e.target.value)} size="small" fullWidth error={Boolean(errors.reporter)} helperText={errors.reporter} />
        <TextField label="Email" value={draft.email} onChange={(e) => set('email')(e.target.value)} size="small" fullWidth error={Boolean(errors.email)} helperText={errors.email} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <SelectField label="Category" value={draft.category} onChange={set('category')} options={categories} error={errors.category} />
        <SelectField label="Platform" value={draft.platform} onChange={set('platform')} options={PLATFORMS} />
      </Stack>
      <TextField label="What happened" value={draft.message} onChange={(e) => set('message')(e.target.value)} multiline minRows={4} size="small" error={Boolean(errors.message)} helperText={errors.message ?? form?.hint} />
    </FormDialog>
  );
}

export function ProblemPage({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const loaded = useApi<PortalRecord>(recordApi(org.slug, 'problems', id));
  const [fresh, setFresh] = useState<PortalRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = fresh ?? loaded.data;
  if (loaded.loading && !p) return <Loading />;
  if (loaded.error && !p) return <Problem error={loaded.error} retry={loaded.reload} />;
  if (!p) return null;
  const v = p.values;

  const run = async (work: () => Promise<PortalRecord>) => {
    setProblem(null);
    setBusy(true);
    try {
      setFresh(await work());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  const followUp = () =>
    run(async () => {
      const made = await openTicket(org.slug, {
        subject: `${str(v.reportNo)} ${str(v.category)}`.trim().slice(0, 200) || 'Reported problem',
        customer: str(v.reporter),
        email: str(v.email),
        phone: str(v.phone),
        channel: str(v.platform) === 'email' ? 'email' : 'app',
        category: str(v.category).toLowerCase() === 'bug' ? 'bug' : 'other',
        priority: 'medium',
        description: str(v.message),
        assignee: '',
      });
      return saveRecord(org.slug, 'problems', p, { ticket: made.ticket.id, status: str(v.status) === 'open' ? 'in-review' : str(v.status) });
    });

  const shots = files(v.screenshots);
  return (
    <Stack spacing={2}>
      <Box><Button size="small" onClick={onBack}>← All reports</Button></Box>
      <SectionHeader
        title={`${str(v.reportNo) || 'Report'} · ${str(v.category) || 'Problem'}`}
        description={`From ${str(v.reporter)} on ${formatDateTime(p.createdAt)}`}
        actions={!str(v.ticket) && <Button color="inherit" disabled={busy} onClick={() => void followUp()}>Open a ticket</Button>}
      />
      {problem && <Alert severity="error">{problem}</Alert>}
      {str(v.ticket) && <Alert severity="info">Followed up as a ticket.</Alert>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, alignItems: 'start' }}>
        <Stack spacing={2}>
          <Card title="Message">
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(v.message)}</Typography>
          </Card>
          <Card title="Screenshots">
            {shots.length === 0 ? <Empty>No screenshots.</Empty> : (
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                {shots.map((f) => (
                  <a key={f.id} href={fileUrl(org.slug, f.id)} target="_blank" rel="noreferrer">
                    <Box component="img" src={fileUrl(org.slug, f.id)} alt={f.name ?? 'Screenshot'} sx={{ width: 140, height: 140, objectFit: 'cover', borderRadius: 1, border: 1, borderColor: 'divider' }} />
                  </a>
                ))}
              </Box>
            )}
          </Card>
        </Stack>
        <Stack spacing={2}>
          <Card title="Status">
            <SelectField label="Status" value={str(v.status)} options={PROBLEM_STATUSES} disabled={busy} onChange={(s) => void run(() => saveRecord(org.slug, 'problems', p, { status: s }))} />
          </Card>
          <Card title="Device">
            <KeyValues
              columns={1}
              items={[
                ['Email', str(v.email) || '—'],
                ['Phone', str(v.phone) || '—'],
                ['Platform', PLATFORMS.find((x) => x.value === v.platform)?.label ?? '—'],
                ['App version', str(v.appVersion) || '—'],
                ['System', str(v.deviceOs) || '—'],
                ['Device', str(v.deviceModel) || '—'],
                ['Screen', str(v.sourceScreen) || '—'],
                ['City', str(v.city) || '—'],
              ]}
            />
          </Card>
        </Stack>
      </Box>
    </Stack>
  );
}
