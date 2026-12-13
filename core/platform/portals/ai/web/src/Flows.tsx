import {
  ApiError, Card, check, errorMessage, FlowEditor, FormDialog, SectionHeader, StatusChip, useApi, usePortal,
  type FlowGraph, type FlowIssue, type PortalRecord, type RecordPage, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { listPath, num, saveGraph, saveRecord, setFlowStatus, str, testFlow, type TestRun } from './api.ts';
import { AdminsOnly, count, Empty, Loading, Problem, RunChip, useIsAdmin, when } from './common.tsx';
import { exitsOf, Inspector, kindsFor, parseGraph, starter, summaryOf, TRIGGERS, type Channel } from './flowKinds.tsx';
import { newFlowSchema, testSchema, type NewFlowForm, type TestForm } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  active: { label: 'On', tone: 'good' },
  paused: { label: 'Paused', tone: 'warn' },
};
const CHANNEL: Record<Channel, string> = { whatsapp: 'WhatsApp', email: 'Email' };

function FlowStatus({ value }: Readonly<{ value: unknown }>) {
  const s = STATUS[str(value)] ?? STATUS.draft!;
  return <StatusChip label={s.label} tone={s.tone} />;
}

const channelOf = (flow: PortalRecord): Channel => (flow.values.channel === 'email' ? 'email' : 'whatsapp');

function NewFlowDialog({ onDone, onClose }: Readonly<{ onDone: (flow: PortalRecord) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState<NewFlowForm>({ name: '', channel: 'whatsapp', description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="New flow"
      submitLabel="Create"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(newFlowSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const flow = await saveRecord(org.slug, 'flows', {
          name: c.value.name,
          channel: c.value.channel,
          description: c.value.description || null,
          status: 'draft',
          trigger: c.value.channel === 'email' ? 'inbound-email' : 'inbound-message',
          graph: JSON.stringify(starter()),
          testMode: true,
        });
        onDone(flow);
      }}
    >
      <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={!!errors.name} helperText={errors.name} required />
      <TextField select label="Channel" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as Channel })}>
        <MenuItem value="whatsapp">WhatsApp</MenuItem>
        <MenuItem value="email">Email</MenuItem>
      </TextField>
      <TextField label="What it is for" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} error={!!errors.description} helperText={errors.description} multiline minRows={2} />
    </FormDialog>
  );
}

/** Try the flow on a sample message: nothing is sent and no model is called. */
function TestDialog({ flow, onDone, onClose }: Readonly<{ flow: PortalRecord; onDone: (run: TestRun) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const email = channelOf(flow) === 'email';
  const [form, setForm] = useState<TestForm>({ contactName: '', contactEmail: '', contactPhone: '', subject: '', text: '', replies: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof TestForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <FormDialog
      title={`Test ${str(flow.values.name)}`}
      description="A test run walks the flow on this message. Nothing is sent and no model is called: AI steps write a marked placeholder."
      submitLabel="Run test"
      busyLabel="Running…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(testSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const res = await testFlow(org.slug, flow.id, { ...c.value, replies: c.value.replies.split('\n').map((l) => l.trim()).filter(Boolean) });
        onDone(res.run);
      }}
    >
      <TextField label="Contact name" value={form.contactName} onChange={set('contactName')} error={!!errors.contactName} helperText={errors.contactName} />
      {email
        ? <TextField label="Contact email" value={form.contactEmail} onChange={set('contactEmail')} error={!!errors.contactEmail} helperText={errors.contactEmail} />
        : <TextField label="Contact phone" value={form.contactPhone} onChange={set('contactPhone')} />}
      {email && <TextField label="Subject" value={form.subject} onChange={set('subject')} />}
      <TextField label="Message" value={form.text} onChange={set('text')} error={!!errors.text} helperText={errors.text} multiline minRows={2} required />
      {!email && <TextField label="Replies" value={form.replies} onChange={set('replies')} helperText="Optional: what the contact answers when the flow waits, one per line." multiline minRows={2} />}
    </FormDialog>
  );
}

/** Draw a flow, check it, switch it on, and test it. */
export function FlowBuilder({ flow: initial, onBack }: Readonly<{ flow: PortalRecord; onBack: () => void }>) {
  const { org } = usePortal();
  const [flow, setFlow] = useState(initial);
  const channel = channelOf(flow);
  const [graph, setGraph] = useState<FlowGraph>(() => parseGraph(flow.values.graph));
  const [trigger, setTrigger] = useState(str(flow.values.trigger) || TRIGGERS[channel][0]![0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [issues, setIssues] = useState<FlowIssue[]>([]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [run, setRun] = useState<TestRun | null>(null);

  const change = (g: FlowGraph) => { setGraph(g); setDirty(true); };
  const save = async () => {
    const res = await saveGraph(org.slug, flow.id, graph, trigger);
    setFlow(res.flow);
    setIssues(res.issues);
    setDirty(false);
    return res;
  };
  const act = async (what: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await what();
    } catch (err) {
      if (err instanceof ApiError && typeof err.body === 'object' && err.body && Array.isArray((err.body as { issues?: unknown }).issues)) {
        setIssues((err.body as { issues: FlowIssue[] }).issues);
      }
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  const onSave = () => act(async () => {
    const res = await save();
    const n = res.issues.length;
    setMessage({ ok: n === 0, text: n === 0 ? 'Saved. The flow is ready to switch on.' : `Saved. Fix ${n} problem${n > 1 ? 's' : ''} before it can go on.` });
  });
  const onStatus = (status: 'active' | 'paused') => act(async () => {
    if (dirty) await save();
    setFlow(await setFlowStatus(org.slug, flow.id, status));
    setMessage({ ok: true, text: status === 'active' ? 'The flow is on.' : 'The flow is paused.' });
  });
  const on = flow.values.status === 'active';

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" color="inherit" onClick={onBack}>All flows</Button>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{`${str(flow.values.name)} · ${CHANNEL[channel]}`}</Typography>
        <FlowStatus value={flow.values.status} />
        <TextField select size="small" label="Starts when" value={trigger} onChange={(e) => { setTrigger(e.target.value); setDirty(true); }} sx={{ minWidth: 200 }}>
          {TRIGGERS[channel].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
        <Button size="small" variant="contained" disabled={busy || !dirty} onClick={() => void onSave()}>{dirty ? 'Save' : 'Saved'}</Button>
        <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={() => setTesting(true)}>Test</Button>
        <Button size="small" variant="outlined" color={on ? 'warning' : 'inherit'} disabled={busy} onClick={() => void onStatus(on ? 'paused' : 'active')}>{on ? 'Pause' : 'Switch on'}</Button>
      </Stack>
      {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)}>{message.text}</Alert>}
      <FlowEditor
        graph={graph}
        kinds={kindsFor(channel)}
        exitsOf={exitsOf}
        summaryOf={summaryOf}
        selected={selected}
        onSelect={setSelected}
        onChange={change}
        issues={issues}
        inspector={(node, update) => <Inspector node={node} trigger={trigger} update={update} />}
      />
      {run && (
        <Card title="Test run" action={<RunChip status={run.status} />}>
          {run.error && <Alert severity="error" sx={{ mb: 1 }}>{run.error}</Alert>}
          <List dense disablePadding aria-label="Test run steps">
            {run.steps.map((s, i) => (
              <ListItem key={`${s.node}-${i}`} disableGutters>
                <ListItemText primary={s.note || s.kind} secondary={`${i + 1}. ${s.node}${s.exit && s.exit !== 'next' ? ` → ${s.exit}` : ''}`} />
              </ListItem>
            ))}
          </List>
        </Card>
      )}
      {testing && (
        <TestDialog
          flow={flow}
          onClose={() => setTesting(false)}
          onDone={(r) => { setTesting(false); setRun(r); }}
        />
      )}
    </Stack>
  );
}

/** Email and WhatsApp automation flows: the list, a new flow, and the builder. */
export function Flows({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<RecordPage>(admin ? listPath(org.slug, 'flows') : null);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (open) return <FlowBuilder key={open.id} flow={open} onBack={() => { setOpen(null); reload(); }} />;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Answer WhatsApp messages and emails automatically: draw the steps, test them on a sample message, then switch the flow on."
        actions={admin && <Button variant="contained" size="small" onClick={() => setCreating(true)}>New flow</Button>}
      />
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      {!admin ? <AdminsOnly what="automation flows" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : data.items.length === 0 ? (
        <Empty>No flows yet. Create one to answer messages automatically.</Empty>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" aria-label="Flows">
            <TableHead>
              <TableRow>
                <TableCell>Flow</TableCell><TableCell>Channel</TableCell><TableCell>Status</TableCell>
                <TableCell align="right">Problems</TableCell><TableCell align="right">Runs</TableCell><TableCell>Last run</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.items.map((f) => (
                <TableRow key={f.id} hover>
                  <TableCell>
                    <Button size="small" color="inherit" onClick={() => setOpen(f)} sx={{ textTransform: 'none', fontWeight: 600, p: 0 }}>{str(f.values.name)}</Button>
                    {str(f.values.description) && <Typography variant="caption" color="text.secondary" component="div">{str(f.values.description)}</Typography>}
                  </TableCell>
                  <TableCell>{CHANNEL[channelOf(f)]}</TableCell>
                  <TableCell><FlowStatus value={f.values.status} /></TableCell>
                  <TableCell align="right">{count(num(f.values.issues) ?? 0)}</TableCell>
                  <TableCell align="right">{count(num(f.values.runCount) ?? 0)}</TableCell>
                  <TableCell>{when(str(f.values.lastRunAt) || null)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
      {creating && (
        <NewFlowDialog
          onClose={() => setCreating(false)}
          onDone={(flow) => { setCreating(false); setProblem(null); setOpen(flow); }}
        />
      )}
    </Stack>
  );
}
