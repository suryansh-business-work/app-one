/** Outreach sequences: the steps, switching them on, enrolling contacts, and the DMs to send by hand. */
import { canManage, Card, check, FormDialog, listQuery, moduleApi, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useState } from 'react';
import {
  completeTask, createRecord, enroll, num, sequencesPath, str, switchSequence, tzOffset, updateRecord,
  type EnrollInput, type EnrollResult, type Page, type SequenceOverview, type Step,
} from './api.ts';
import { Empty, Loading, Problem, RecordSelect, Status } from './common.tsx';
import { DraftStep } from './DraftStep.tsx';
import { MAX_STEPS, noteSchema, sequenceSchema } from './schemas.ts';
import { TemplateField } from './WhatsApp.tsx';

const STEP_KINDS: Array<[Step['kind'], string]> = [['email', 'Email'], ['whatsapp', 'WhatsApp'], ['task', 'DM by hand'], ['wait', 'Wait']];
const STAGES: Array<[string, string]> = [['new', 'New'], ['contacted', 'Contacted'], ['replied', 'Replied'], ['qualified', 'Qualified']];

export function parseSteps(raw: unknown): Step[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as Step[]) : [];
  } catch {
    return [];
  }
}

export function stepSummary(s: Step): string {
  switch (s.kind) {
    case 'email': return `Email: ${s.subject ?? ''}`;
    case 'whatsapp': return `WhatsApp: ${s.template ?? ''}`;
    case 'task': return 'DM by hand';
    default: return `Wait ${s.waitDays ?? 0} day${s.waitDays === 1 ? '' : 's'}`;
  }
}

export function Sequences({ title }: Readonly<{ title: string }>) {
  const [tab, setTab] = useState<'sequences' | 'dms'>('sequences');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Sends go out every few minutes within each sequence's daily limit, never in its quiet hours." />
      <Tabs value={tab} onChange={(_, v: 'sequences' | 'dms') => setTab(v)} aria-label="Outreach">
        <Tab value="sequences" label="Sequences" />
        <Tab value="dms" label="DM tasks" />
      </Tabs>
      {tab === 'sequences' ? <SequenceList /> : <DmTasks />}
    </Stack>
  );
}

function SequenceList() {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const seqs = useApi<Page>(withQuery(moduleApi(org.slug, 'sequences'), listQuery({ pageSize: 100 })));
  const overview = useApi<SequenceOverview>(`${sequencesPath(org.slug)}/overview`);
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [enrolling, setEnrolling] = useState<PortalRecord | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = () => {
    seqs.reload();
    overview.reload();
  };

  if (seqs.loading && !seqs.data) return <Loading />;
  if (seqs.error && !seqs.data) return <Problem error={seqs.error} retry={seqs.reload} />;
  const items = seqs.data?.items ?? [];
  return (
    <Stack spacing={2}>
      {manager && <div><Button variant="contained" onClick={() => setEditing('new')}>New sequence</Button></div>}
      {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
      {items.length === 0 && <Empty>No sequences yet. Create one to start reaching your contacts.</Empty>}
      {items.map((s) => {
        const v = s.values;
        const o = overview.data?.items.find((x) => x.id === s.id);
        const steps = parseSteps(v.steps);
        return (
          <Card
            key={s.id}
            title={str(v.name)}
            action={manager ? (
              <FormControlLabel
                control={<Switch checked={v.active === true} onChange={(e) => switchSequence(org.slug, s.id, e.target.checked).then(reload, (err: Error) => setProblem(err.message))} />}
                label={v.active === true ? 'On' : 'Off'}
              />
            ) : <StatusChip label={v.active === true ? 'On' : 'Off'} tone={v.active === true ? 'good' : 'neutral'} />}
          >
            <Stack spacing={1}>
              {str(v.description) && <Typography variant="body2">{str(v.description)}</Typography>}
              <Typography variant="caption" color="text.secondary">
                {steps.length} step{steps.length === 1 ? '' : 's'} · {o?.sentToday ?? 0} of {num(v.dailyLimit) ?? 50} sends today · quiet {num(v.quietStart) ?? 21}:00 to {num(v.quietEnd) ?? 9}:00
              </Typography>
              <Typography variant="body2">{steps.map(stepSummary).join(' → ')}</Typography>
              {o && Object.keys(o.counts).length > 0 && (
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                  {Object.entries(o.counts).map(([k, n]) => <Stack key={k} direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><Status value={k} /><Typography variant="caption">{n}</Typography></Stack>)}
                </Stack>
              )}
              {manager && (
                <Stack direction="row" spacing={1}>
                  <Button size="small" onClick={() => setEditing(s)}>Edit</Button>
                  <Button size="small" onClick={() => setEnrolling(s)}>Enroll contacts</Button>
                </Stack>
              )}
            </Stack>
          </Card>
        );
      })}
      {editing && (
        <SequenceDialog
          sequence={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {enrolling && <EnrollDialog sequence={enrolling} onClose={() => setEnrolling(null)} onDone={reload} />}
    </Stack>
  );
}

const blank = (kind: Step['kind']): Step =>
  kind === 'email' ? { kind, subject: '', body: '' } : kind === 'whatsapp' ? { kind, template: '', params: [] } : kind === 'task' ? { kind, body: '' } : { kind, waitDays: 2 };

export function SequenceDialog({ sequence, onClose, onDone }: Readonly<{ sequence: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const v = sequence?.values ?? {};
  const [name, setName] = useState(str(v.name));
  const [description, setDescription] = useState(str(v.description));
  const [steps, setSteps] = useState<Step[]>(parseSteps(v.steps));
  const [dailyLimit, setDailyLimit] = useState(String(num(v.dailyLimit) ?? 50));
  const [quietStart, setQuietStart] = useState(num(v.quietStart) ?? 21);
  const [quietEnd, setQuietEnd] = useState(num(v.quietEnd) ?? 9);
  const [stopOnReply, setStopOnReply] = useState(v.stopOnReply !== false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const put = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  /** Swaps a step with the one after it. The messages about what is wrong no longer stand beside the right step. */
  const swap = (i: number) => {
    setSteps(steps.map((s, j) => (j === i ? steps[i + 1]! : j === i + 1 ? steps[i]! : s)));
    setErrors({});
  };
  const hours = Array.from({ length: 24 }, (_, h) => h);

  return (
    <FormDialog
      title={sequence ? `Edit ${str(v.name)}` : 'New sequence'}
      submitLabel={sequence ? 'Save' : 'Create sequence'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const input = { name, description, steps, dailyLimit: dailyLimit.trim() === '' ? Number.NaN : Number(dailyLimit), quietStart, quietEnd, stopOnReply };
        const checked = check(sequenceSchema, input);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const c = checked.value;
        const values = { name: c.name, description: c.description || null, steps: JSON.stringify(c.steps), dailyLimit: c.dailyLimit, quietStart: c.quietStart, quietEnd: c.quietEnd, stopOnReply: c.stopOnReply, utcOffsetMinutes: tzOffset() };
        if (sequence) await updateRecord(org.slug, 'sequences', sequence, values);
        else await createRecord(org.slug, 'sequences', { ...values, active: false });
        onDone();
      }}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
      <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} size="small" fullWidth />
      <Typography variant="h3" component="h3">Steps</Typography>
      {errors.steps && <Alert severity="error">{errors.steps}</Alert>}
      {steps.map((s, i) => (
        <Paper key={i} variant="outlined" sx={{ p: 1.5 }}>
          <Stack spacing={1}>
            <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>Step {i + 1}</Typography>
              <TextField select label={`Step ${i + 1} kind`} value={s.kind} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? blank(e.target.value as Step['kind']) : x)))} size="small" sx={{ minWidth: 160 }}>
                {STEP_KINDS.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
              </TextField>
              <IconButton aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => swap(i - 1)}><ArrowUpward fontSize="small" /></IconButton>
              <IconButton aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => swap(i)}><ArrowDownward fontSize="small" /></IconButton>
              <IconButton aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}><DeleteOutline fontSize="small" /></IconButton>
            </Stack>
            {s.kind === 'email' && (
              <TextField label={`Step ${i + 1} subject`} value={s.subject ?? ''} onChange={(e) => put(i, { subject: e.target.value })} error={Boolean(errors[`steps.${i}.subject`])} helperText={errors[`steps.${i}.subject`] ?? 'Use {name} and {company} to fill in the contact.'} size="small" fullWidth />
            )}
            {(s.kind === 'email' || s.kind === 'task') && (
              <TextField label={`Step ${i + 1} message`} value={s.body ?? ''} onChange={(e) => put(i, { body: e.target.value })} error={Boolean(errors[`steps.${i}.body`])} helperText={errors[`steps.${i}.body`]} size="small" fullWidth multiline minRows={2} />
            )}
            {(s.kind === 'email' || s.kind === 'task') && (
              <DraftStep n={i + 1} kind={s.kind} sequence={name} before={steps.slice(0, i).flatMap((x) => (x.body ? [`${x.subject ?? ''}\n${x.body}`.trim()] : []))} onWritten={(w) => put(i, s.kind === 'email' ? w : { body: w.body })} />
            )}
            {s.kind === 'whatsapp' && (
              <>
                <TemplateField label={`Step ${i + 1} template`} value={s.template ?? ''} given={(s.params ?? []).length} onChange={(template) => put(i, { template })} error={errors[`steps.${i}.template`]} helperText="Pick an approved WhatsApp template, or type its name." />
                <TextField label={`Step ${i + 1} values`} value={(s.params ?? []).join('\n')} onChange={(e) => put(i, { params: e.target.value ? e.target.value.split('\n') : [] })} helperText="One value per line, in the template's order." size="small" fullWidth multiline minRows={2} />
              </>
            )}
            {s.kind === 'wait' && (
              <TextField label={`Step ${i + 1} days`} type="number" value={Number.isNaN(s.waitDays) ? '' : (s.waitDays ?? '')} onChange={(e) => put(i, { waitDays: e.target.value === '' ? Number.NaN : Number(e.target.value) })} error={Boolean(errors[`steps.${i}.waitDays`])} helperText={errors[`steps.${i}.waitDays`]} size="small" />
            )}
          </Stack>
        </Paper>
      ))}
      <Stack direction="row" spacing={1}>
        {STEP_KINDS.map(([k, l]) => <Button key={k} size="small" disabled={steps.length >= MAX_STEPS} onClick={() => setSteps([...steps, blank(k)])}>Add {l.toLowerCase()}</Button>)}
      </Stack>
      <Stack direction="row" spacing={1}>
        <TextField label="Sends a day" type="number" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} error={Boolean(errors.dailyLimit)} helperText={errors.dailyLimit} size="small" />
        <TextField select label="Quiet from" value={quietStart} onChange={(e) => setQuietStart(Number(e.target.value))} size="small" sx={{ minWidth: 120 }}>
          {hours.map((h) => <MenuItem key={h} value={h}>{h}:00</MenuItem>)}
        </TextField>
        <TextField select label="Quiet until" value={quietEnd} onChange={(e) => setQuietEnd(Number(e.target.value))} size="small" sx={{ minWidth: 120 }}>
          {hours.map((h) => <MenuItem key={h} value={h}>{h}:00</MenuItem>)}
        </TextField>
      </Stack>
      <FormControlLabel control={<Switch checked={stopOnReply} onChange={(e) => setStopOnReply(e.target.checked)} />} label="Stop when the contact replies" />
    </FormDialog>
  );
}

export function EnrollDialog({ sequence, onClose, onDone }: Readonly<{ sequence: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [audience, setAudience] = useState('');
  const [stage, setStage] = useState('new');
  const [city, setCity] = useState('');
  const [preview, setPreview] = useState<number | null>(null);
  const [result, setResult] = useState<EnrollResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const body = (): EnrollInput => (audience ? { audience } : { stage, ...(city.trim() ? { city: city.trim() } : {}) });

  return (
    <FormDialog
      title={`Enroll contacts in ${str(sequence.values.name)}`}
      description="Contacts who are converted or lost are never enrolled; contacts already in the sequence stay where they are."
      submitLabel={result ? 'Done' : 'Enroll'}
      busyLabel="Enrolling…"
      onClose={onClose}
      onSubmit={async () => {
        if (result) {
          onClose();
          return;
        }
        setResult(await enroll(org.slug, sequence.id, body()));
        onDone();
      }}
    >
      <RecordSelect module="audiences" label="Audience" none="No audience: pick by stage and city" value={audience} onChange={(id) => { setAudience(id); setPreview(null); }} helperText="Everyone on the list now." />
      {!audience && <TextField select label="Stage" value={stage} onChange={(e) => { setStage(e.target.value); setPreview(null); }} size="small" fullWidth>
        {STAGES.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>}
      {!audience && <TextField label="City (optional)" value={city} onChange={(e) => { setCity(e.target.value); setPreview(null); }} size="small" fullWidth />}
      <div>
        <Button size="small" onClick={() => enroll(org.slug, sequence.id, { ...body(), dryRun: true }).then((r) => setPreview(r.enrolled), (e: Error) => setProblem(e.message))}>Count them</Button>
      </div>
      {preview !== null && <Typography variant="body2">{preview} contact{preview === 1 ? '' : 's'} would be enrolled now.</Typography>}
      {problem && <Alert severity="error">{problem}</Alert>}
      {result && <Alert severity="success">{result.enrolled} enrolled, {result.already} already in the sequence, {result.skipped} not taken.</Alert>}
    </FormDialog>
  );
}

function DmTasks() {
  const { org } = usePortal();
  const tasks = useApi<Page>(withQuery(moduleApi(org.slug, 'tasks'), listQuery({ filters: { kind: 'dm', status: 'open' }, pageSize: 100 })));
  const [doing, setDoing] = useState<PortalRecord | null>(null);
  if (tasks.loading && !tasks.data) return <Loading />;
  if (tasks.error && !tasks.data) return <Problem error={tasks.error} retry={tasks.reload} />;
  const items = tasks.data?.items ?? [];
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">Send each DM from the account yourself, then mark it done. The sequence moves on once it is done.</Typography>
      {items.length === 0 && <Empty>No DMs to send right now.</Empty>}
      {items.map((t) => (
        <Paper key={t.id} variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(t.values.title)}</Typography>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(t.values.body)}</Typography>
            <Stack direction="row" spacing={1}>
              {str(t.values.link) && <Button size="small" href={str(t.values.link)} target="_blank" rel="noreferrer">Open profile</Button>}
              <Button size="small" variant="contained" onClick={() => setDoing(t)}>Mark done</Button>
            </Stack>
          </Stack>
        </Paper>
      ))}
      {doing && (
        <DoneDialog
          task={doing}
          onClose={() => setDoing(null)}
          onDone={() => {
            setDoing(null);
            tasks.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function DoneDialog({ task, onClose, onDone }: Readonly<{ task: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Mark the DM sent"
      description={str(task.values.title)}
      submitLabel="Mark done"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(noteSchema, note);
        if (!checked.ok) return { fields: { note: checked.errors._! } };
        setErrors({});
        await completeTask(org.slug, task.id, checked.value);
        onDone();
      }}
    >
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note} size="small" fullWidth multiline minRows={2} />
    </FormDialog>
  );
}
