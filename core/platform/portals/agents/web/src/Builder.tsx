/** One bot: its steps on a canvas, its settings, what keeps it from going live, a test run, and the switch. */
import {
  ApiError, Card, check, errorMessage, FormDialog, Loading, Problem, StatusChip, UrlTabs, useApi, useConfirm, useDebounced, usePortal, z,
  type FlowGraph, type FlowIssue,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { checkBot, paths, saveBot, setBotStatus, testBot, type BotDetail, type BusinessNumber, type TestRun, type Values } from './api.ts';
import { Canvas } from './Canvas.tsx';
import { BotChip, NumbersInput, settingsOf, str, tags, useIsAdmin, WordsInput } from './common.tsx';
import { exitsOf, stepName } from './flowKinds.tsx';
import { StartDialog } from './StartDialog.tsx';

const OUTCOME: Record<TestRun['status'], [string, 'good' | 'warn' | 'bad' | 'info']> = {
  completed: ['Finished', 'good'], waiting: ['Waits for an answer', 'warn'], handover: ['Given to a person', 'info'], failed: ['Failed', 'bad'],
};
const testSchema = z.object({ text: z.string().trim().min(1, 'Write the first message.') });

function TestDialog({ bot, graph, onDone, onClose }: Readonly<{ bot: string; graph: FlowGraph; onDone: (run: TestRun) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState({ text: '', name: '', phone: '', replies: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <FormDialog
      title="Test the bot" submitLabel="Run" busyLabel="Running…" onClose={onClose}
      description="Walks the steps as they are drawn now. Nothing is sent, waits are skipped and no model is asked."
      onSubmit={async () => {
        const c = check(testSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const replies = form.replies.split('\n').map((r) => r.trim()).filter(Boolean);
        onDone(await testBot(org.slug, bot, graph, { text: c.value.text, name: form.name.trim(), phone: form.phone.trim(), replies }));
      }}
    >
      <TextField size="small" label="First message" value={form.text} onChange={set('text')} error={!!errors.text} helperText={errors.text} required />
      <TextField size="small" label="Answers" value={form.replies} onChange={set('replies')} multiline minRows={3} helperText="What the person answers when the bot waits, one a line. A button is its title or its number." />
      <TextField size="small" label="Name of the contact" value={form.name} onChange={set('name')} />
      <TextField size="small" label="Phone of the contact" value={form.phone} onChange={set('phone')} />
    </FormDialog>
  );
}

/** What a test run did, step by step, and the answers it kept. */
function TestResult({ run, graph, onClose }: Readonly<{ run: TestRun; graph: FlowGraph; onClose: () => void }>) {
  const [label, tone] = OUTCOME[run.status];
  const way = (s: TestRun['steps'][number]) => {
    const node = graph.nodes.find((n) => n.id === s.node);
    return (node && exitsOf(node).find((x) => x.id === s.exit)?.label) ?? s.exit;
  };
  return (
    <Card title="Test run" action={<><StatusChip label={label} tone={tone} /><Button size="small" color="inherit" onClick={onClose}>Close</Button></>}>
      {run.error && <Alert severity="error">{run.error}</Alert>}
      <List dense disablePadding aria-label="Steps of the test run">
        {run.steps.map((s, i) => (
          <ListItem key={`${s.node}-${i}`} disableGutters>
            <ListItemText
              primary={`${i + 1}. ${stepName(s.kind)}${s.exit && s.exit !== 'next' ? ` → ${way(s)}` : ''}`}
              secondary={s.notes.map((n, k) => <span key={k} style={{ display: 'block', overflowWrap: 'anywhere' }}>{n}</span>)}
            />
          </ListItem>
        ))}
      </List>
    </Card>
  );
}

type SettingsProps = Readonly<{ values: Values; errors: Record<string, string>; numbers: BusinessNumber[]; readOnly: boolean; onChange: (values: Values) => void }>;

/** When the bot answers, on which numbers and to whom. */
function SettingsForm({ values, errors, numbers, readOnly, onChange }: SettingsProps) {
  const set = (key: string, value: unknown) => onChange({ ...values, [key]: value });
  const test = values.testMode === true;
  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <TextField size="small" label="Name" value={str(values.name)} disabled={readOnly} onChange={(e) => set('name', e.target.value)} error={!!errors.name} helperText={errors.name} required />
      <TextField size="small" label="What it is for" value={str(values.description)} disabled={readOnly} onChange={(e) => set('description', e.target.value)} multiline minRows={2} />
      <NumbersInput label="Answers on" all={numbers} value={tags(values.numbers)} disabled={readOnly} onChange={(v) => set('numbers', v)} error={errors.numbers} />
      <WordsInput
        label="Trigger words" value={tags(values.keywords)} disabled={readOnly} onChange={(v) => set('keywords', v)} error={errors.keywords}
        help="A message with one of these starts the bot. Without words it answers every message no other bot of the number takes."
      />
      <TextField select size="small" label="A word fits when" value={str(values.match)} disabled={readOnly} onChange={(e) => set('match', e.target.value)}>
        <MenuItem value="contains">it is in the message</MenuItem>
        <MenuItem value="exact">it is the whole message</MenuItem>
      </TextField>
      <FormControlLabel
        label="Its words start it even while another bot waits for an answer" disabled={readOnly}
        control={<Switch size="small" checked={values.interrupts === true} onChange={(e) => set('interrupts', e.target.checked)} />}
      />
      <FormControlLabel
        label="Test mode: answer only the test contacts" disabled={readOnly}
        control={<Switch size="small" checked={test} onChange={(e) => set('testMode', e.target.checked)} />}
      />
      {test && (
        <WordsInput
          label="Test contacts" value={tags(values.testContacts)} disabled={readOnly} onChange={(v) => set('testContacts', v)} error={errors.testContacts}
          help="Phone numbers with their country code, like +91 98765 43210."
        />
      )}
      <TextField
        size="small" type="number" label="Quiet after a person answers (hours)" value={str(values.takeoverHours)} disabled={readOnly}
        onChange={(e) => set('takeoverHours', e.target.value === '' ? null : Number(e.target.value))} error={!!errors.takeoverHours}
        helperText={errors.takeoverHours ?? 'Empty: as the settings of all bots say. 0: until the chat is given back.'}
      />
    </Stack>
  );
}

function Builder({ detail, numbers, onBack }: Readonly<{ detail: BotDetail; numbers: BusinessNumber[]; onBack: () => void }>) {
  const { org } = usePortal();
  const readOnly = !useIsAdmin();
  const confirm = useConfirm();
  const [bot, setBot] = useState(detail.bot);
  const [graph, setGraph] = useState(detail.graph);
  const [values, setValues] = useState(() => settingsOf(detail.bot.values));
  const [issues, setIssues] = useState<FlowIssue[]>(detail.issues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [dialog, setDialog] = useState<'test' | 'start' | null>(null);
  const [run, setRun] = useState<TestRun | null>(null);
  const live = bot.values.status === 'live';

  // The problems follow the drawing while it changes.
  const drawn = useDebounced(dirty ? { graph, values } : null, 600);
  useEffect(() => {
    if (!drawn) return undefined;
    const asking = new AbortController();
    checkBot(org.slug, drawn.values, drawn.graph, asking.signal).then((a) => setIssues(a.issues), () => {});
    return () => asking.abort();
  }, [drawn, org.slug]);

  const act = async (what: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      setMessage({ ok: true, text: await what() });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        const found = (err.body as { issues?: FlowIssue[] } | null)?.issues;
        if (found) setIssues(found);
      }
      const fields = err instanceof ApiError ? Object.values(err.fields) : [];
      setMessage({ ok: false, text: [errorMessage(err), ...fields].join(' ') });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const saved = await saveBot(org.slug, bot.id, { version: bot.version, values, graph });
    setBot(saved.bot);
    setValues(settingsOf(saved.bot.values));
    setIssues(saved.issues);
    setDirty(false);
    return saved;
  };
  const onSave = () => act(async () => {
    const saved = await save();
    if (saved.paused) return 'Saved. The bot has problems now, so it is paused.';
    return saved.issues.length ? 'Saved. Fix the problems before it goes live.' : 'Saved.';
  });
  const onSwitch = () => act(async () => {
    if (dirty) await save();
    setBot(await setBotStatus(org.slug, bot.id, live ? 'paused' : 'live'));
    return live ? 'The bot is paused and its runs have ended.' : 'The bot is live.';
  });
  const leave = async () => {
    if (!dirty || await confirm({ title: 'Leave without saving?', message: 'What you changed since the last save is lost.', confirmLabel: 'Leave', destructive: true })) onBack();
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" color="inherit" onClick={() => void leave()}>All bots</Button>
        <Typography variant="h1" sx={{ flexGrow: 1 }}>{str(bot.values.name)}</Typography>
        <BotChip status={str(bot.values.status)} />
        {live && <Button size="small" color="inherit" onClick={() => setDialog('start')}>Start for a contact</Button>}
        <Button size="small" variant="outlined" color="inherit" onClick={() => setDialog('test')}>Test</Button>
        {!readOnly && <Button size="small" variant="outlined" color={live ? 'warning' : 'inherit'} disabled={busy} onClick={() => void onSwitch()}>{live ? 'Pause' : 'Go live'}</Button>}
        {!readOnly && <Button size="small" variant="contained" disabled={busy || !dirty} onClick={() => void onSave()}>{dirty ? 'Save' : 'Saved'}</Button>}
      </Stack>
      {readOnly && <Alert severity="info">Only owners and admins can change bots.</Alert>}
      {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)}>{message.text}</Alert>}
      {run && <TestResult run={run} graph={graph} onClose={() => setRun(null)} />}
      <UrlTabs label="Parts of the bot" items={[{ value: 'steps', label: 'Steps', count: issues.length || null }, { value: 'settings', label: 'When it answers' }]}>
        {(tab) => (tab === 'settings' ? (
          <Stack spacing={1.5}>
            {issues.filter((i) => !i.node).map((i) => <Alert key={i.message} severity="warning">{i.message}</Alert>)}
            <SettingsForm values={values} errors={errors} numbers={numbers} readOnly={readOnly} onChange={(v) => { setValues(v); setDirty(true); }} />
          </Stack>
        ) : (
          <Canvas graph={graph} issues={issues} readOnly={readOnly} onChange={(g) => { setGraph(g); setDirty(true); }} />
        ))}
      </UrlTabs>
      {dialog === 'test' && <TestDialog bot={bot.id} graph={graph} onClose={() => setDialog(null)} onDone={(r) => { setRun(r); setDialog(null); }} />}
      {dialog === 'start' && <StartDialog bot={bot} onClose={() => setDialog(null)} />}
    </Stack>
  );
}

export function BotBuilder({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const bot = useApi<BotDetail>(paths.bot(org.slug, id));
  const numbers = useApi<{ items: BusinessNumber[] }>(paths.numbers(org.slug));
  if (bot.error) {
    return (
      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <Button size="small" color="inherit" onClick={onBack}>All bots</Button>
        <Problem error={bot.error} retry={bot.reload} />
      </Stack>
    );
  }
  if (!bot.data) return <Loading />;
  return <Builder detail={bot.data} numbers={numbers.data?.items ?? []} onBack={onBack} />;
}
