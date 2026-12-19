/**
 * Lead stages: the pipeline every lead type shares, and the own pipelines of the types that need one (picked with
 * `?type=`). A type starts from a copy of the shared stages and can go back to them. Each stage has a phase (marketing or sales), an outcome (open,
 * won, lost), a colour, a win chance and target days. Problems show as you edit and Save waits until there are
 * none; Discard goes back to the saved list; the AI can suggest a pipeline; removing a stage that holds leads asks
 * where they go.
 */
import { Card, FormDialog, FormNumber, FormProblem, FormScope, FormSelect, FormText, notifySuccess, SectionHeader, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { saveStages, shareStages, stagesPath, type Stage, type StagesAnswer } from './api.ts';
import { labelOf, Loading, Problem, StageChip, useParam } from './common.tsx';
import { moved } from './CustomFields.tsx';
import { suggestStages, type Suggestion } from './leads/api.ts';
import { goalSchema, listIssues, MAX_GOAL, removedWithLeads, shareSchema, stagesSchema } from './schemas.ts';

const TONES = ['primary', 'info', 'accent', 'secondary', 'warning', 'success', 'error', 'neutral'];
const blank = (): Stage => ({ key: '', name: '', description: '', exitCriteria: '', tone: 'neutral', phase: 'sales', outcome: 'open', probability: null, targetDays: null });

/** A changed outcome: closed stages sit on the sales half without target days; Won is 100 %, Lost 0 %. */
export function withOutcome(s: Stage, outcome: Stage['outcome']): Stage {
  if (outcome === 'open') return { ...s, outcome };
  return { ...s, outcome, phase: 'sales', targetDays: null, probability: outcome === 'won' ? 100 : 0 };
}

/** The list as its inputs hold it. */
const valuesOf = (a: StagesAnswer) => ({ stages: a.stages.map((s) => withOutcome(s, s.outcome)), reassign: {} as Record<string, string> });

const blankLost = () => withOutcome({ ...blank(), tone: 'error' }, 'lost');

function SuggestDialog({ leadType, onClose, onApply }: Readonly<{ leadType: string; onClose: () => void; onApply: (s: Suggestion) => void }>) {
  const { org } = usePortal();
  const [answer, setAnswer] = useState<Suggestion | null>(null);
  const form = useSchemaForm(goalSchema, {
    defaultValues: { goal: '' },
    onSubmit: async ({ goal }) => (answer ? onApply(answer) : setAnswer(await suggestStages(org.slug, leadType, goal))),
  });
  return (
    <FormDialog title="Suggest stages" submitLabel={answer ? 'Apply' : 'Suggest'} busyLabel="Thinking…" form={form} onClose={onClose}>
      <FormText name="goal" label="Goal (optional)" multiline minRows={3} hint={`${form.watch('goal').length}/${MAX_GOAL}. What should the pipeline help you do?`} />
      {answer && (
        <Stack spacing={1}>
          <Typography variant="body2">{answer.reason}</Typography>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} aria-label="Suggested stages">
            {answer.stages.map((s) => <StageChip key={s.name} name={s.name} tone={s.tone} />)}
          </Stack>
          <Typography variant="caption" color="text.secondary">Nothing is saved until you apply it and press Save stages.</Typography>
        </Stack>
      )}
    </FormDialog>
  );
}

/** Where the leads of each stage in `gone` move: one of `to`, the stages that stay. */
function Reassign({ gone, to, counts }: Readonly<{ gone: readonly Stage[]; to: readonly Stage[]; counts: Record<string, number> }>) {
  return gone.map((s) => (
    <FormSelect key={s.key} name={`reassign.${s.key}`} label={`${counts[s.key]} leads in “${s.name}” move to`} options={to.filter((x) => x.key).map((x) => ({ value: x.key, label: x.name }))} />
  ));
}

/** Back to the shared stages: shows them, and asks where the leads of the stages they do not have go. */
function ShareDialog({ own, label, onClose, onDone }: Readonly<{ own: StagesAnswer; label: string; onClose: () => void; onDone: (moved: number) => void }>) {
  const { org } = usePortal();
  const shared = useApi<StagesAnswer>(stagesPath(org.slug));
  const next = shared.data?.stages ?? [];
  const form = useSchemaForm(shareSchema(own, next), {
    defaultValues: { reassign: {} as Record<string, string> },
    onSubmit: async ({ reassign }) => onDone((await shareStages(org.slug, { leadType: own.leadType!, revision: own.revision, reassign })).moved),
  });
  const gone = shared.data ? removedWithLeads(own.stages, next, own.counts) : [];
  return (
    <FormDialog
      title={`Use the shared stages for ${label}`}
      description={`The stages made for ${label} are removed. Its leads stay in the stages both lists have.`}
      submitLabel="Use shared stages"
      danger
      disabled={!shared.data}
      form={form}
      onClose={onClose}
    >
      {shared.error ? <Problem error={shared.error} retry={shared.reload} /> : !shared.data ? <Loading /> : (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} aria-label="Shared stages">
          {next.map((s) => <StageChip key={s.key} name={s.name} tone={s.tone} />)}
        </Stack>
      )}
      <Reassign gone={gone} to={next} counts={own.counts} />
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
  const [suggesting, setSuggesting] = useState(false);
  const saved = answer.data;
  const form = useSchemaForm(stagesSchema(saved), {
    defaultValues: { stages: [] as Stage[], reassign: {} as Record<string, string> },
    onSubmit: async (values) => {
      const done = await saveStages(org.slug, { leadType: type, revision: saved!.revision, ...values });
      notifySuccess(done.moved ? `Saved. ${done.moved} leads moved.` : 'Saved.');
      setSeparate(false);
      answer.reload();
    },
  });
  const { reset, trigger } = form;
  const stages = form.watch('stages');
  const typed = JSON.stringify(stages);

  useEffect(() => {
    if (saved) reset(valuesOf(saved));
  }, [saved, reset]);
  // Problems show as someone edits: a name can clash with one further down.
  useEffect(() => {
    void trigger('stages');
  }, [typed, trigger]);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = saved!;
  const label = labelOf(a.leadTypes, type);
  const manage = a.canManage && (a.own || separate);
  const ownTypes = a.leadTypes.filter((t) => t.own);
  const removed = removedWithLeads(a.stages, stages, a.counts);
  const issues = listIssues(stages);
  const highlighted = Object.keys(form.errors).some((k) => k.startsWith('stages.'));
  const blocked = issues.length > 0 || highlighted;
  const put = (next: Stage[]) => form.setValue('stages', next, { shouldDirty: true });
  const swap = (i: number, j: number) => put(moved(stages, i, j));

  return (
    <FormScope value={form}>
      <Stack spacing={2}>
        <SectionHeader
          title={title}
          description="The stages a lead moves through, in order. A lead only moves forward; won and lost stages close it."
          actions={manage ? (
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              {type && a.own && <Button color="inherit" onClick={() => setSharing(true)}>Use the shared stages</Button>}
              <Button color="inherit" onClick={() => setSuggesting(true)}>Suggest stages</Button>
              <Button color="inherit" disabled={!(form.changed || separate) || form.busy} onClick={() => { reset(valuesOf(a)); setSeparate(false); }}>Discard</Button>
              <Button variant="contained" color="inherit" disabled={form.busy || blocked} onClick={() => void form.submit()}>{form.busy ? 'Saving…' : 'Save stages'}</Button>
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
            action={a.canManage && !separate ? <Button color="inherit" size="small" onClick={() => setSeparate(true)}>Give it its own stages</Button> : undefined}
          >
            {separate ? `Starting from the shared stages. Change them for ${label}, then save.` : `${label} uses the shared stages.`}
          </Alert>
        )}
        {manage && blocked && (
          <Alert severity="warning" role="status">
            <Typography variant="subtitle2">Fix these before saving</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
              {issues.map((i) => <li key={i}>{i}</li>)}
              {highlighted && <li>Check the highlighted stages.</li>}
            </Box>
          </Alert>
        )}
        <FormProblem problem={form.problem} />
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
                    <Button size="small" color="error" onClick={() => put(stages.filter((_, j) => j !== i))}>Remove</Button>
                  </>
                )}
              </Stack>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
                <FormText name={`stages.${i}.name`} label="Name" disabled={!manage} />
                <FormSelect name={`stages.${i}.phase`} label="Phase" disabled={!manage || s.outcome !== 'open'} options={[{ value: 'marketing', label: 'Marketing' }, { value: 'sales', label: 'Sales' }]} />
                <FormSelect
                  name={`stages.${i}.outcome`} label="Outcome" disabled={!manage} options={[{ value: 'open', label: 'Open' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }]}
                  onChange={(outcome) => put(stages.map((x, j) => (j === i ? withOutcome(x, outcome as Stage['outcome']) : x)))}
                />
                <FormSelect name={`stages.${i}.tone`} label="Colour" disabled={!manage} options={TONES.map((t) => ({ value: t, label: t }))} />
                <FormNumber name={`stages.${i}.probability`} label="Win probability %" disabled={!manage || s.outcome !== 'open'} />
                <FormNumber name={`stages.${i}.targetDays`} label="Target days" disabled={!manage || s.outcome !== 'open'} />
              </Box>
              <FormText name={`stages.${i}.description`} label="Description" disabled={!manage} />
              <FormText name={`stages.${i}.exitCriteria`} label="To move on (exit criteria)" disabled={!manage} />
            </Stack>
          </Card>
        ))}
        {manage && (
          <Stack direction="row" spacing={1}>
            <Button
              color="inherit"
              onClick={() => {
                const at = stages.findIndex((x) => x.outcome !== 'open');
                put(at < 0 ? [...stages, blank()] : [...stages.slice(0, at), blank(), ...stages.slice(at)]);
              }}
            >
              Add stage
            </Button>
            <Button color="inherit" onClick={() => put([...stages, blankLost()])}>Add lost stage</Button>
          </Stack>
        )}
        {removed.length > 0 && (
          <Card title="Leads in removed stages">
            <Stack spacing={1.5}>
              <Reassign gone={removed} to={stages} counts={a.counts} />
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
              notifySuccess(moved ? `${label} uses the shared stages again. ${moved} leads moved.` : `${label} uses the shared stages again.`);
              answer.reload();
            }}
          />
        )}
        {suggesting && <SuggestDialog leadType={type} onClose={() => setSuggesting(false)} onApply={(s) => { put(s.stages); setSuggesting(false); }} />}
      </Stack>
    </FormScope>
  );
}
