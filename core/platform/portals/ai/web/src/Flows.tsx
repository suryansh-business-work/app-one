import {
  ApiError, Card, check, CodeBlock, DataTable, DetailDrawer, errorMessage, FlowEditor, FormDialog, KeyValues, SectionHeader, StatusChip, useApi, useConfirm, usePortal,
  type DataColumn, type FlowGraph, type FlowIssue, type PortalRecord, type RecordPage, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { deleteRecord, listPath, num, runsPath, saveGraph, saveRecord, setFlowStatus, str, testFlow, type TestRun } from './api.ts';
import { AdminsOnly, count, Loaded, Loading, OpenName, Problem, Rows, RunChip, useAct, useIsAdmin, when } from './common.tsx';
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

/** A new flow, or a new name and description for one. */
function FlowDialog({ flow, onDone, onClose }: Readonly<{ flow?: PortalRecord; onDone: (flow: PortalRecord) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState<NewFlowForm>({ name: str(flow?.values.name), channel: flow ? channelOf(flow) : 'whatsapp', description: str(flow?.values.description) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={flow ? `Rename ${str(flow.values.name)}` : 'New flow'}
      submitLabel={flow ? 'Save' : 'Create'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(newFlowSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const named = { name: c.value.name, description: c.value.description || null };
        onDone(await saveRecord(org.slug, 'flows', flow ? named : {
          ...named,
          channel: c.value.channel,
          status: 'draft',
          trigger: c.value.channel === 'email' ? 'inbound-email' : 'inbound-message',
          graph: JSON.stringify(starter()),
          testMode: true,
        }, flow));
      }}
    >
      <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={!!errors.name} helperText={errors.name} required />
      {!flow && (
        <TextField select label="Channel" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as Channel })}>
          {Object.entries(CHANNEL).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
        </TextField>
      )}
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

/** What a run did, step by step, and who it was with. */
function RunDrawer({ run, onClose }: Readonly<{ run: PortalRecord; onClose: () => void }>) {
  const v = run.values;
  return (
    <DetailDrawer open onClose={onClose} title={str(v.title)} subtitle={when(run.createdAt)}>
      <Stack spacing={2}>
        <Stack direction="row" sx={{ gap: 1 }}><RunChip status={str(v.status)} />{v.mode === 'test' && <StatusChip label="Test" />}</Stack>
        {str(v.error) && <Alert severity="error">{str(v.error)}</Alert>}
        <KeyValues items={[['Contact', str(v.contactName)], ['Email', str(v.contactEmail)], ['Phone', str(v.contactPhone)], ['Steps', count(num(v.steps))], ['Ended', when(str(v.finishedAt) || null)], ['Message', str(v.message)]]} />
        {str(v.transcript) && <CodeBlock label="Step by step" text={str(v.transcript)} />}
      </Stack>
    </DetailDrawer>
  );
}

/** The latest runs of one flow, kept fresh while it is open. */
function Runs({ flow }: Readonly<{ flow: string }>) {
  const { org } = usePortal();
  const [open, setOpen] = useState<PortalRecord | null>(null);
  return (
    <Card title="Latest runs">
      <Loaded<RecordPage> path={runsPath(org.slug, flow)} everySeconds={20}>
        {({ items }) => (
          <Rows
            label="Latest runs" rows={items} id={(r) => r.id} empty="This flow has not run yet." onOpen={setOpen}
            cols={[
              { head: 'Started', cell: (r) => when(r.createdAt) },
              { head: 'Result', cell: (r) => <RunChip status={str(r.values.status)} /> },
              { head: 'Contact', cell: (r) => str(r.values.contactName) || str(r.values.contactEmail) || str(r.values.contactPhone) || '—' },
              { head: 'Kind', cell: (r) => (r.values.mode === 'test' ? 'Test' : 'Live') },
              { head: 'Steps', num: true, cell: (r) => count(num(r.values.steps)) },
            ]}
          />
        )}
      </Loaded>
      {open && <RunDrawer run={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

/** The browser asks before the page closes or reloads while `unsaved` is true. */
function useLeaveGuard(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);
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
  const [tests, setTests] = useState(0);
  const confirm = useConfirm();
  useLeaveGuard(dirty);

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
  const leave = async () => {
    if (!dirty || await confirm({ title: 'Leave without saving?', message: 'The changes you made to this flow are lost.', confirmLabel: 'Leave', destructive: true })) onBack();
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" color="inherit" onClick={() => void leave()}>All flows</Button>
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
      <Runs key={tests} flow={flow.id} />
      {testing && (
        <TestDialog
          flow={flow}
          onClose={() => setTesting(false)}
          onDone={(r) => { setTesting(false); setRun(r); setTests(tests + 1); }}
        />
      )}
    </Stack>
  );
}

const NO_FLOWS = 'No flows yet. Create one to answer messages automatically.';

/** Open, copy, rename or delete a flow. */
function FlowActions({ flow, onChanged, onRename }: Readonly<{ flow: PortalRecord; onChanged: () => void; onRename: () => void }>) {
  const { org } = usePortal();
  const act = useAct();
  const confirm = useConfirm();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const name = str(flow.values.name);
  const copy = async () => {
    const { description, channel, trigger, graph, issues, tags } = flow.values;
    const values = { name: `${name.slice(0, 110)} (copy)`, description, channel, trigger, graph, issues, tags, status: 'draft', testMode: true };
    if (await act(() => saveRecord(org.slug, 'flows', values), 'The flow is copied as a draft.')) onChanged();
  };
  const remove = async () => {
    const yes = await confirm({ title: `Delete ${name}?`, message: 'It stops answering messages. Its past runs stay in the run history.', confirmLabel: 'Delete', destructive: true });
    if (yes && await act(() => deleteRecord(org.slug, 'flows', flow.id), 'Flow deleted.')) onChanged();
  };
  const pick = (what: () => void) => () => { setAnchor(null); what(); };
  return (
    <>
      <Button color="inherit" aria-haspopup="menu" aria-expanded={!!anchor} aria-label={`Change ${name}`} onClick={(e) => setAnchor(e.currentTarget)}>Change</Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem onClick={pick(onRename)}>Rename</MenuItem>
        <MenuItem onClick={pick(() => void copy())}>Duplicate</MenuItem>
        <MenuItem onClick={pick(() => void remove())}>Delete</MenuItem>
      </Menu>
    </>
  );
}

/** Email and WhatsApp automation flows: the list, a new flow, and the builder. */
export function Flows({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<RecordPage>(admin ? listPath(org.slug, 'flows') : null);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [naming, setNaming] = useState<{ flow?: PortalRecord } | null>(null);
  const columns: DataColumn<PortalRecord>[] = [
    { field: 'values.name', header: 'Flow', hideable: false, render: (f) => <OpenName name={str(f.values.name)} hint={str(f.values.description)} onOpen={() => setOpen(f)} /> },
    { field: 'values.channel', header: 'Channel', type: 'enum', options: Object.entries(CHANNEL).map(([value, label]) => ({ value, label })), value: channelOf },
    { field: 'values.status', header: 'Status', type: 'enum', options: Object.entries(STATUS).map(([value, { label }]) => ({ value, label })), render: (f) => <FlowStatus value={f.values.status} /> },
    { field: 'values.issues', header: 'Problems', type: 'number', value: (f) => num(f.values.issues) ?? 0 },
    { field: 'values.runCount', header: 'Runs', type: 'number', value: (f) => num(f.values.runCount) ?? 0 },
    { field: 'values.lastRunAt', header: 'Last run', type: 'datetime' },
    { field: 'actions', header: '', type: 'actions', render: (f) => <FlowActions flow={f} onChanged={reload} onRename={() => setNaming({ flow: f })} /> },
  ];

  if (open) return <FlowBuilder key={open.id} flow={open} onBack={() => { setOpen(null); reload(); }} />;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Answer WhatsApp messages and emails automatically: draw the steps, test them on a sample message, then switch the flow on."
        actions={admin && <Button variant="contained" onClick={() => setNaming({})}>New flow</Button>}
      />
      {!admin ? <AdminsOnly what="automation flows" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <DataTable<PortalRecord> tableId="ai.flows" ariaLabel="Flows" columns={columns} rows={data.items} getRowId={(f) => f.id} emptyText={NO_FLOWS} />
      )}
      {naming && (
        <FlowDialog
          flow={naming.flow}
          onClose={() => setNaming(null)}
          onDone={(flow) => {
            setNaming(null);
            if (naming.flow) reload();
            else setOpen(flow);
          }}
        />
      )}
    </Stack>
  );
}
