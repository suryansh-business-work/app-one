/**
 * Lead stages: the organization's pipeline, in order. Each stage has a phase (marketing or sales), an outcome (open,
 * won, lost), a colour, a win probability and target days. Removing a stage that holds leads asks where they go.
 */
import { Card, SectionHeader, useApi, usePortal, zodErrors } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { saveStages, stagesPath, type Stage, type StagesAnswer } from './api.ts';
import { Loading, Problem, StageChip } from './common.tsx';
import { stagesSchema } from './schemas.ts';

const TONES = ['primary', 'info', 'accent', 'secondary', 'warning', 'success', 'error', 'neutral'];
const blank = (): Stage => ({ key: '', name: '', description: '', exitCriteria: '', tone: 'neutral', phase: 'sales', outcome: 'open', probability: null, targetDays: null });
const numOrNull = (s: string): number | null => (s.trim() === '' ? null : Number(s));

/** Stages that were saved before, are gone from `next`, and still hold leads. */
export function removedWithLeads(saved: Stage[], next: Stage[], counts: Record<string, number>): Stage[] {
  const kept = new Set(next.map((s) => s.key).filter(Boolean));
  return saved.filter((s) => !kept.has(s.key) && (counts[s.key] ?? 0) > 0);
}

export function LeadStages({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const answer = useApi<StagesAnswer>(stagesPath(org.slug));
  const [stages, setStages] = useState<Stage[]>([]);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (answer.data) setStages(answer.data.stages);
  }, [answer.data]);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;
  const manage = a.canManage;
  const removed = removedWithLeads(a.stages, stages, a.counts);
  const update = (i: number, patch: Partial<Stage>) => setStages((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const swap = (i: number, j: number) => setStages((list) => {
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });

  const save = async () => {
    setNotice(null);
    const parsed = stagesSchema.safeParse(stages);
    if (!parsed.success) {
      const found = zodErrors(parsed.error);
      setErrors(found);
      setNotice({ severity: 'error', text: found._ ?? 'Check the highlighted stages.' });
      return;
    }
    const missing = removed.find((s) => !reassign[s.key] || !stages.some((x) => x.key === reassign[s.key]));
    if (missing) {
      setNotice({ severity: 'error', text: `Pick where the ${a.counts[missing.key]} leads in “${missing.name}” go.` });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const done = await saveStages(org.slug, { stages, revision: a.revision, reassign });
      setNotice({ severity: 'success', text: done.moved ? `Saved. ${done.moved} leads moved.` : 'Saved.' });
      setReassign({});
      answer.reload();
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Saving failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The stages every lead moves through, in order. Won and lost stages close a lead."
        actions={manage ? <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save stages'}</Button> : undefined}
      />
      {!manage && <Alert severity="info">Only owners and admins can change the stages.</Alert>}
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
              <TextField select size="small" label="Phase" value={s.phase} disabled={!manage} onChange={(e) => update(i, { phase: e.target.value as Stage['phase'] })}>
                <MenuItem value="marketing">Marketing</MenuItem>
                <MenuItem value="sales">Sales</MenuItem>
              </TextField>
              <TextField select size="small" label="Outcome" value={s.outcome} disabled={!manage} onChange={(e) => update(i, { outcome: e.target.value as Stage['outcome'] })}>
                <MenuItem value="open">Open</MenuItem>
                <MenuItem value="won">Won</MenuItem>
                <MenuItem value="lost">Lost</MenuItem>
              </TextField>
              <TextField select size="small" label="Colour" value={s.tone} disabled={!manage} onChange={(e) => update(i, { tone: e.target.value })}>
                {TONES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
              </TextField>
              <TextField size="small" type="number" label="Win probability %" value={s.probability ?? ''} disabled={!manage || s.outcome !== 'open'} onChange={(e) => update(i, { probability: numOrNull(e.target.value) })} error={Boolean(errors[`${i}.probability`])} helperText={errors[`${i}.probability`]} />
              <TextField size="small" type="number" label="Target days" value={s.targetDays ?? ''} disabled={!manage} onChange={(e) => update(i, { targetDays: numOrNull(e.target.value) })} error={Boolean(errors[`${i}.targetDays`])} helperText={errors[`${i}.targetDays`]} />
            </Box>
            <TextField size="small" label="Description" value={s.description} disabled={!manage} onChange={(e) => update(i, { description: e.target.value })} error={Boolean(errors[`${i}.description`])} helperText={errors[`${i}.description`]} />
            <TextField size="small" label="To move on (exit criteria)" value={s.exitCriteria} disabled={!manage} onChange={(e) => update(i, { exitCriteria: e.target.value })} error={Boolean(errors[`${i}.exitCriteria`])} helperText={errors[`${i}.exitCriteria`]} />
          </Stack>
        </Card>
      ))}
      {manage && <Button color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => setStages((l) => [...l, blank()])}>Add stage</Button>}
      {removed.length > 0 && (
        <Card title="Leads in removed stages">
          <Stack spacing={1.5}>
            {removed.map((s) => (
              <TextField
                key={s.key}
                select
                size="small"
                label={`${a.counts[s.key]} leads in “${s.name}” move to`}
                value={reassign[s.key] ?? ''}
                onChange={(e) => setReassign((r) => ({ ...r, [s.key]: e.target.value }))}
              >
                {stages.filter((x) => x.key).map((x) => <MenuItem key={x.key} value={x.key}>{x.name}</MenuItem>)}
              </TextField>
            ))}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
