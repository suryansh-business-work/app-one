/**
 * Lead stages: the pipeline every lead type shares, and the own pipelines of the types that need one (picked with
 * `?type=`). A type starts from a copy of the shared stages and can go back to them. Each stage has a phase (marketing or sales), an outcome (open,
 * won, lost), a colour, a win chance and target days. Problems show as you edit and Save waits until there are
 * none; Discard goes back to the saved list; the AI can suggest a pipeline; removing a stage that holds leads asks
 * where they go.
 */
import { Card, FormDialog, SectionHeader, useApi, usePortal, zodErrors } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { saveStages, shareStages, stagesPath, type Stage, type StagesAnswer } from './api.ts';
import { labelOf, Loading, Problem, StageChip, useParam } from './common.tsx';
import { suggestStages, type Suggestion } from './leads/api.ts';
import { stagesSchema } from './schemas.ts';

const TONES = ['primary', 'info', 'accent', 'secondary', 'warning', 'success', 'error', 'neutral'];
export const MAX_GOAL = 600;
const blank = (): Stage => ({ key: '', name: '', description: '', exitCriteria: '', tone: 'neutral', phase: 'sales', outcome: 'open', probability: null, targetDays: null });
const blankLost = (): Stage => ({ ...blank(), name: '', tone: 'error', outcome: 'lost' });
const numOrNull = (s: string): number | null => (s.trim() === '' ? null : Number(s));

/** Stages that were saved before, are gone from `next`, and still hold leads. */
export function removedWithLeads(saved: Stage[], next: Stage[], counts: Record<string, number>): Stage[] {
  const kept = new Set(next.map((s) => s.key).filter(Boolean));
  return saved.filter((s) => !kept.has(s.key) && (counts[s.key] ?? 0) > 0);
}

/** A changed outcome: closed stages sit on the sales half without target days; Won is 100 %, Lost 0 %. */
export function withOutcome(s: Stage, outcome: Stage['outcome']): Stage {
  if (outcome === 'open') return { ...s, outcome };
  return { ...s, outcome, phase: 'sales', targetDays: null, probability: outcome === 'won' ? 100 : 0 };
}

/** The whole-list rules the server checks (`stages::validate`), as live issues. */
export function listIssues(stages: Stage[]): string[] {
  const out: string[] = [];
  if (stages.length < 2) out.push('A pipeline needs at least 2 stages.');
  if (stages.length > 20) out.push('A pipeline can have at most 20 stages.');
  if (!stages.some((s) => s.outcome === 'open')) out.push('At least one stage must be an open (working) stage.');
  if (stages.filter((s) => s.outcome === 'won').length !== 1) out.push('Exactly one stage must be the Won stage.');
  const lastOpen = stages.map((s) => s.outcome).lastIndexOf('open');
  const firstClosed = stages.findIndex((s) => s.outcome !== 'open');
  if (firstClosed >= 0 && firstClosed < lastOpen) out.push('Won and Lost stages must come after every open stage.');
  return out;
}

function SuggestDialog({ leadType, onClose, onApply }: Readonly<{ leadType: string; onClose: () => void; onApply: (s: Suggestion) => void }>) {
  const { org } = usePortal();
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Suggestion | null>(null);
  const tooLong = goal.length > MAX_GOAL;
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setAnswer(await suggestStages(org.slug, leadType, goal));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The suggestion failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="suggest-title">
      <DialogTitle id="suggest-title">Suggest stages</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label="Goal (optional)"
            multiline
            minRows={3}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            error={tooLong}
            helperText={tooLong ? `Keep the goal under ${MAX_GOAL} characters` : `${goal.length}/${MAX_GOAL}. What should the pipeline help you do?`}
          />
          {error && <Alert severity="error">{error}</Alert>}
          {answer && (
            <Stack spacing={1}>
              <Typography variant="body2">{answer.reason}</Typography>
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} aria-label="Suggested stages">
                {answer.stages.map((s) => <StageChip key={s.name} name={s.name} tone={s.tone} />)}
              </Stack>
              <Typography variant="caption" color="text.secondary">Nothing is saved until you apply it and press Save stages.</Typography>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>Cancel</Button>
        {answer ? <Button variant="contained" onClick={() => onApply(answer)}>Apply</Button> : <Button variant="contained" disabled={busy || tooLong} onClick={() => void ask()}>{busy ? 'Thinking…' : 'Suggest'}</Button>}
      </DialogActions>
    </Dialog>
  );
}

/** Where the leads of each stage in `gone` move: one of `to`, the stages that stay. */
function Reassign({ gone, to, counts, value, onChange }: Readonly<{
  gone: readonly Stage[];
  to: readonly Stage[];
  counts: Record<string, number>;
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}>) {
  return gone.map((s) => (
    <TextField
      key={s.key}
      select
      size="small"
      label={`${counts[s.key]} leads in “${s.name}” move to`}
      value={value[s.key] ?? ''}
      onChange={(e) => onChange({ ...value, [s.key]: e.target.value })}
    >
      {to.filter((x) => x.key).map((x) => <MenuItem key={x.key} value={x.key}>{x.name}</MenuItem>)}
    </TextField>
  ));
}

/** Back to the shared stages: shows them, and asks where the leads of the stages they do not have go. */
function ShareDialog({ own, label, onClose, onDone }: Readonly<{ own: StagesAnswer; label: string; onClose: () => void; onDone: (moved: number) => void }>) {
  const { org } = usePortal();
  const shared = useApi<StagesAnswer>(stagesPath(org.slug));
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const next = shared.data?.stages ?? [];
  const gone = shared.data ? removedWithLeads(own.stages, next, own.counts) : [];
  return (
    <FormDialog
      title={`Use the shared stages for ${label}`}
      description={`The stages made for ${label} are removed. Its leads stay in the stages both lists have.`}
      submitLabel="Use shared stages"
      danger
      disabled={!shared.data || gone.some((s) => !reassign[s.key])}
      onSubmit={async () => {
        const done = await shareStages(org.slug, { leadType: own.leadType!, revision: own.revision, reassign });
        onDone(done.moved);
      }}
      onClose={onClose}
    >
      {shared.error ? <Problem error={shared.error} retry={shared.reload} /> : !shared.data ? <Loading /> : (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} aria-label="Shared stages">
          {next.map((s) => <StageChip key={s.key} name={s.name} tone={s.tone} />)}
        </Stack>
      )}
      <Reassign gone={gone} to={next} counts={own.counts} value={reassign} onChange={setReassign} />
    </FormDialog>
  );
}

export function LeadStages({ title }: Readonly<{ title: string }>) {
  const [type, setType] = useParam('type');
  // A fresh editor per pipeline: edits of one never carry into another.
  return <StagesEditor key={type} title={title} type={type} onType={setType} />;
}

function StagesEditor({ title, type, onType }: Readonly<{ title: string; type: string; onType: (type: string | null) => void }>) {
  const { org } = usePortal();
  const answer = useApi<StagesAnswer>(stagesPath(org.slug, type));
  // A lead type that still uses the shared stages can be given its own.
  const [separate, setSeparate] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [stages, setStages] = useState<Stage[]>([]);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  useEffect(() => {
    if (answer.data) setStages(answer.data.stages);
  }, [answer.data]);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;
  const label = labelOf(a.leadTypes, type);
  const manage = a.canManage && (a.own || separate);
  const ownTypes = a.leadTypes.filter((t) => t.own);
  const removed = removedWithLeads(a.stages, stages, a.counts);
  const parsed = stagesSchema.safeParse(stages);
  const errors = parsed.success ? {} : zodErrors(parsed.error);
  const issues = [...new Set([...listIssues(stages), ...Object.entries(errors).filter(([k]) => k === '_').map(([, v]) => v)])];
  const fieldIssues = Object.keys(errors).filter((k) => k !== '_').length;
  const dirty = JSON.stringify(stages) !== JSON.stringify(a.stages);
  const update = (i: number, patch: Partial<Stage>) => setStages((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const swap = (i: number, j: number) => setStages((list) => {
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });

  const save = async () => {
    setNotice(null);
    const missing = removed.find((s) => !reassign[s.key] || !stages.some((x) => x.key === reassign[s.key]));
    if (missing) {
      setNotice({ severity: 'error', text: `Pick where the ${a.counts[missing.key]} leads in “${missing.name}” go.` });
      return;
    }
    setBusy(true);
    try {
      const done = await saveStages(org.slug, { leadType: type, stages, revision: a.revision, reassign });
      setNotice({ severity: 'success', text: done.moved ? `Saved. ${done.moved} leads moved.` : 'Saved.' });
      setReassign({});
      setSeparate(false);
      answer.reload();
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Saving failed' });
    } finally {
      setBusy(false);
    }
  };

  const blocked = issues.length > 0 || fieldIssues > 0;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The stages a lead moves through, in order. A lead only moves forward; won and lost stages close it."
        actions={manage ? (
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {type && a.own && <Button color="inherit" onClick={() => setSharing(true)}>Use the shared stages</Button>}
            <Button color="inherit" onClick={() => setSuggesting(true)}>Suggest stages</Button>
            <Button color="inherit" disabled={!(dirty || separate) || busy} onClick={() => { setStages(a.stages); setReassign({}); setNotice(null); setSeparate(false); }}>Discard</Button>
            <Button variant="contained" color="inherit" disabled={busy || blocked} onClick={() => void save()}>{busy ? 'Saving…' : 'Save stages'}</Button>
          </Stack>
        ) : undefined}
      />
      <TextField
        select
        size="small"
        label="Stages for"
        value={type}
        onChange={(e) => onType(e.target.value || null)}
        slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
        sx={{ maxWidth: 360 }}
        helperText={type || ownTypes.length === 0 ? undefined : `${ownTypes.map((t) => t.label).join(', ')}: own stages, not changed here.`}
      >
        <MenuItem value="">Every lead type (shared)</MenuItem>
        {a.leadTypes.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}{t.own ? ' · own stages' : ''}</MenuItem>)}
      </TextField>
      {!a.canManage && <Alert severity="info">Only owners and admins can change the stages.</Alert>}
      {!a.own && (
        <Alert
          severity="info"
          action={a.canManage && !separate ? <Button color="inherit" size="small" onClick={() => { setSeparate(true); setNotice(null); }}>Give it its own stages</Button> : undefined}
        >
          {separate ? `Starting from the shared stages. Change them for ${label}, then save.` : `${label} uses the shared stages.`}
        </Alert>
      )}
      {manage && blocked && (
        <Alert severity="warning" role="status">
          <Typography variant="subtitle2">Fix these before saving</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {issues.map((i) => <li key={i}>{i}</li>)}
            {fieldIssues > 0 && <li>Check the highlighted stages.</li>}
          </Box>
        </Alert>
      )}
      {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {stages.map((s, i) => (
        <Card key={s.key || `new-${i}`}>
          <Stack spacing={1.5}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <StageChip name={s.name || 'New stage'} tone={s.tone} />
              <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{s.key ? `${a.counts[s.key] ?? 0} leads` : 'New'}</Typography>
              {manage && (
                <>
                  <IconButton size="small" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}>↑</IconButton>
                  <IconButton size="small" aria-label={`Move ${s.name} down`} disabled={i === stages.length - 1} onClick={() => swap(i, i + 1)}>↓</IconButton>
                  <Button size="small" color="error" onClick={() => setStages((l) => l.filter((_, j) => j !== i))}>Remove</Button>
                </>
              )}
            </Stack>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
              <TextField size="small" label="Name" value={s.name} disabled={!manage} onChange={(e) => update(i, { name: e.target.value })} error={Boolean(errors[`${i}.name`])} helperText={errors[`${i}.name`]} />
              <TextField select size="small" label="Phase" value={s.phase} disabled={!manage || s.outcome !== 'open'} onChange={(e) => update(i, { phase: e.target.value as Stage['phase'] })}>
                <MenuItem value="marketing">Marketing</MenuItem>
                <MenuItem value="sales">Sales</MenuItem>
              </TextField>
              <TextField select size="small" label="Outcome" value={s.outcome} disabled={!manage} onChange={(e) => setStages((list) => list.map((x, j) => (j === i ? withOutcome(x, e.target.value as Stage['outcome']) : x)))}>
                <MenuItem value="open">Open</MenuItem>
                <MenuItem value="won">Won</MenuItem>
                <MenuItem value="lost">Lost</MenuItem>
              </TextField>
              <TextField select size="small" label="Colour" value={s.tone} disabled={!manage} onChange={(e) => update(i, { tone: e.target.value })}>
                {TONES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
              </TextField>
              <TextField size="small" type="number" label="Win probability %" value={s.outcome === 'won' ? 100 : s.outcome === 'lost' ? 0 : s.probability ?? ''} disabled={!manage || s.outcome !== 'open'} onChange={(e) => update(i, { probability: numOrNull(e.target.value) })} error={Boolean(errors[`${i}.probability`])} helperText={errors[`${i}.probability`]} />
              <TextField size="small" type="number" label="Target days" value={s.targetDays ?? ''} disabled={!manage || s.outcome !== 'open'} onChange={(e) => update(i, { targetDays: numOrNull(e.target.value) })} error={Boolean(errors[`${i}.targetDays`])} helperText={errors[`${i}.targetDays`]} />
            </Box>
            <TextField size="small" label="Description" value={s.description} disabled={!manage} onChange={(e) => update(i, { description: e.target.value })} error={Boolean(errors[`${i}.description`])} helperText={errors[`${i}.description`]} />
            <TextField size="small" label="To move on (exit criteria)" value={s.exitCriteria} disabled={!manage} onChange={(e) => update(i, { exitCriteria: e.target.value })} error={Boolean(errors[`${i}.exitCriteria`])} helperText={errors[`${i}.exitCriteria`]} />
          </Stack>
        </Card>
      ))}
      {manage && (
        <Stack direction="row" spacing={1}>
          <Button color="inherit" onClick={() => setStages((l) => {
            const at = l.findIndex((x) => x.outcome !== 'open');
            return at < 0 ? [...l, blank()] : [...l.slice(0, at), blank(), ...l.slice(at)];
          })}>Add stage</Button>
          <Button color="inherit" onClick={() => setStages((l) => [...l, blankLost()])}>Add lost stage</Button>
        </Stack>
      )}
      {removed.length > 0 && (
        <Card title="Leads in removed stages">
          <Stack spacing={1.5}>
            <Reassign gone={removed} to={stages} counts={a.counts} value={reassign} onChange={setReassign} />
          </Stack>
        </Card>
      )}
      {sharing && (
        <ShareDialog
          own={a}
          label={label}
          onClose={() => setSharing(false)}
          onDone={(moved) => {
            setSharing(false);
            setNotice({ severity: 'success', text: moved ? `${label} uses the shared stages again. ${moved} leads moved.` : `${label} uses the shared stages again.` });
            answer.reload();
          }}
        />
      )}
      {suggesting && <SuggestDialog leadType={type} onClose={() => setSuggesting(false)} onApply={(s) => { setStages(s.stages); setSuggesting(false); setNotice(null); }} />}
    </Stack>
  );
}
