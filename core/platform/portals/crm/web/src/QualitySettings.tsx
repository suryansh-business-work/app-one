/**
 * Lead quality score settings, one model per lead type: criteria with weightage (summing to 100), sub-criteria
 * with points, required items (gates), automatic checks, score bands and the minimum score to qualify. Changes are
 * a draft until published; publishing scores every lead of the type again and keeps the old version.
 */
import { Card, formatDateTime, FormDialog, SectionHeader, StatusChip, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import {
  discardDraft, modelsPath, publishDraft, saveDraft, validateModel,
  type Band, type Criterion, type Issue, type ModelsAnswer, type QualityConfig, type SubCriterion,
} from './api.ts';
import { bandTone, LeadTypeSelect, Loading, Problem, useLeadTypes, labelOf } from './common.tsx';

export const AUTO_CHECK_LABELS: Record<string, string> = {
  none: 'Checked by hand',
  'crm-uniqueness': 'Not a duplicate in the CRM',
  'email-deliverable': 'Email passes the verifier',
  'website-reachable': 'Website opens',
  'has-phone': 'Has a phone number',
  'has-social-profile': 'Has a social profile',
};

const newCriterion = (): Criterion => ({ key: '', name: '', weightage: 0, enabled: true, mandatory: false, autoCheck: 'none', threshold: null, guidance: '', subCriteria: [] });
const newSub = (): SubCriterion => ({ key: '', name: '', points: 0, mandatory: false, autoCheck: 'none', threshold: null, guidance: '' });
const toNumber = (s: string): number => (s.trim() === '' ? 0 : Number(s));

/** The enabled criteria's weightage, to two decimals (the score is out of 100). */
export const weightTotal = (c: QualityConfig): number => Math.round(c.criteria.filter((x) => x.enabled).reduce((t, x) => t + x.weightage, 0) * 100) / 100;

export function QualitySettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const types = useLeadTypes();
  const [type, setType] = useState(types[0]?.value ?? 'business');
  const answer = useApi<ModelsAnswer>(modelsPath(org.slug, type));
  const [config, setConfig] = useState<QualityConfig | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<{ severity: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState(false);
  const debounced = useDebounced(config, 400);

  useEffect(() => {
    const a = answer.data;
    if (a) {
      setConfig(structuredClone((a.draft ?? a.published).config));
      setNote(a.draft?.changeNote ?? '');
    }
  }, [answer.data]);

  useEffect(() => {
    if (!debounced) return;
    let live = true;
    validateModel(org.slug, debounced, 'publish').then((v) => { if (live) setIssues(v.issues); }).catch(() => undefined);
    return () => { live = false; };
  }, [debounced, org.slug]);

  if (answer.loading && !answer.data) return <Loading />;
  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  const a = answer.data!;
  if (!config) return <Loading />;
  const manage = a.canManage;
  const total = weightTotal(config);
  const setCriterion = (i: number, patch: Partial<Criterion>) => setConfig({ ...config, criteria: config.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setSub = (i: number, k: number, patch: Partial<SubCriterion>) =>
    setCriterion(i, { subCriteria: config.criteria[i]!.subCriteria.map((s, j) => (j === k ? { ...s, ...patch } : s)) });
  const setBand = (i: number, patch: Partial<Band>) => setConfig({ ...config, bands: config.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const issueAt = (path: string) => issues.find((x) => x.path === path)?.message;

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ severity: 'success', text: await fn() });
      answer.reload();
    } catch (e) {
      setNotice({ severity: 'error', text: e instanceof Error ? e.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="How leads of each type are scored out of 100. Edits stay a draft until you publish them."
        actions={<LeadTypeSelect value={type} onChange={(t) => { setType(t); setConfig(null); setNotice(null); }} />}
      />
      {!manage && <Alert severity="info">Only owners and admins can change the scoring model.</Alert>}
      {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <StatusChip label={`Published v${a.published.version}`} tone="good" />
        {a.draft && <StatusChip label={`Draft v${a.draft.version}`} tone="warn" />}
        <Typography variant="body2" aria-label="Weightage total" color={total === 100 ? 'text.primary' : 'error'}>Weightage {total} / 100</Typography>
      </Stack>
      {issues.length > 0 && (
        <Alert severity="warning">
          <Typography variant="body2">Before publishing:</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>{issues.slice(0, 8).map((x) => <li key={`${x.path}-${x.code}`}>{x.message}</li>)}</Box>
        </Alert>
      )}

      {config.criteria.map((c, i) => (
        <Card key={c.key || `new-${i}`} title={c.name || 'New criterion'} action={manage ? <Button size="small" color="error" onClick={() => setConfig({ ...config, criteria: config.criteria.filter((_, j) => j !== i) })}>Remove</Button> : undefined}>
          <Stack spacing={1.5}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr 2fr' }, gap: 1.5 }}>
              <TextField size="small" label="Name" value={c.name} disabled={!manage} onChange={(e) => setCriterion(i, { name: e.target.value })} error={Boolean(issueAt(`criteria.${i}.name`))} helperText={issueAt(`criteria.${i}.name`)} />
              <TextField size="small" type="number" label="Weightage" value={c.weightage} disabled={!manage} onChange={(e) => setCriterion(i, { weightage: toNumber(e.target.value) })} error={Boolean(issueAt(`criteria.${i}.weightage`))} helperText={issueAt(`criteria.${i}.weightage`)} />
              <TextField select size="small" label="Checked" value={c.autoCheck} disabled={!manage || c.subCriteria.length > 0} onChange={(e) => setCriterion(i, { autoCheck: e.target.value })}>
                {a.autoChecks.map((k) => <MenuItem key={k} value={k}>{AUTO_CHECK_LABELS[k] ?? k}</MenuItem>)}
              </TextField>
            </Box>
            <TextField size="small" label="Guidance" value={c.guidance} disabled={!manage} onChange={(e) => setCriterion(i, { guidance: e.target.value })} />
            <Stack direction="row" sx={{ gap: 2 }}>
              <FormControlLabel label="On" control={<Checkbox checked={c.enabled} disabled={!manage} onChange={(e) => setCriterion(i, { enabled: e.target.checked })} />} />
              <FormControlLabel label="Required to qualify" control={<Checkbox checked={c.mandatory} disabled={!manage} onChange={(e) => setCriterion(i, { mandatory: e.target.checked })} />} />
            </Stack>
            {c.subCriteria.map((s, k) => (
              <Box key={s.key || `sub-${k}`} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr 2fr auto auto' }, gap: 1, alignItems: 'center', pl: 2 }}>
                <TextField size="small" label="Sub-criterion" value={s.name} disabled={!manage} onChange={(e) => setSub(i, k, { name: e.target.value })} error={Boolean(issueAt(`criteria.${i}.subCriteria.${k}.name`))} helperText={issueAt(`criteria.${i}.subCriteria.${k}.name`)} />
                <TextField size="small" type="number" label="Points" value={s.points} disabled={!manage} onChange={(e) => setSub(i, k, { points: toNumber(e.target.value) })} error={Boolean(issueAt(`criteria.${i}.subCriteria.${k}.points`))} helperText={issueAt(`criteria.${i}.subCriteria.${k}.points`)} />
                <TextField select size="small" label="Checked" value={s.autoCheck} disabled={!manage} onChange={(e) => setSub(i, k, { autoCheck: e.target.value })}>
                  {a.autoChecks.map((x) => <MenuItem key={x} value={x}>{AUTO_CHECK_LABELS[x] ?? x}</MenuItem>)}
                </TextField>
                <FormControlLabel label="Required" control={<Checkbox checked={s.mandatory} disabled={!manage} onChange={(e) => setSub(i, k, { mandatory: e.target.checked })} />} />
                {manage && <Button size="small" color="inherit" onClick={() => setCriterion(i, { subCriteria: c.subCriteria.filter((_, j) => j !== k) })}>Remove</Button>}
              </Box>
            ))}
            {issueAt(`criteria.${i}.subCriteria`) && <Typography variant="caption" color="error">{issueAt(`criteria.${i}.subCriteria`)}</Typography>}
            {manage && <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => setCriterion(i, { subCriteria: [...c.subCriteria, newSub()], autoCheck: 'none' })}>Add sub-criterion</Button>}
          </Stack>
        </Card>
      ))}
      {manage && <Button color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => setConfig({ ...config, criteria: [...config.criteria, newCriterion()] })}>Add criterion</Button>}

      <Card title="Bands and qualification">
        <Stack spacing={1.5}>
          <TextField
            size="small"
            type="number"
            label="Minimum score to qualify"
            value={config.minQualificationScore ?? ''}
            disabled={!manage}
            onChange={(e) => setConfig({ ...config, minQualificationScore: e.target.value === '' ? null : Number(e.target.value) })}
            error={Boolean(issueAt('minQualificationScore'))}
            helperText={issueAt('minQualificationScore') ?? 'Leave empty to qualify on the required items alone.'}
            sx={{ maxWidth: 280 }}
          />
          {config.bands.map((b, i) => (
            <Stack key={b.key || `band-${i}`} direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusChip label={b.label || 'Band'} tone={bandTone(b.tone)} />
              <TextField size="small" label="Label" value={b.label} disabled={!manage} onChange={(e) => setBand(i, { label: e.target.value })} />
              <TextField size="small" type="number" label="From score" value={b.min} disabled={!manage} onChange={(e) => setBand(i, { min: toNumber(e.target.value) })} sx={{ width: 120 }} />
              <TextField select size="small" label="Colour" value={b.tone} disabled={!manage} onChange={(e) => setBand(i, { tone: e.target.value })} sx={{ width: 140 }}>
                <MenuItem value="success">Green</MenuItem>
                <MenuItem value="warning">Amber</MenuItem>
                <MenuItem value="error">Red</MenuItem>
              </TextField>
              {manage && <Button size="small" color="inherit" onClick={() => setConfig({ ...config, bands: config.bands.filter((_, j) => j !== i) })}>Remove</Button>}
            </Stack>
          ))}
          {issueAt('bands') && <Typography variant="caption" color="error">{issueAt('bands')}</Typography>}
          {manage && <Button size="small" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => setConfig({ ...config, bands: [...config.bands, { key: '', label: '', min: 0, tone: 'warning' }] })}>Add band</Button>}
        </Stack>
      </Card>

      {manage && (
        <Card title="Save">
          <Stack spacing={1.5}>
            <TextField size="small" label="What changed (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void act(async () => { await saveDraft(org.slug, type, { config, revision: a.draft?.revision, changeNote: note }); return 'Draft saved.'; })}>Save draft</Button>
              <Button variant="contained" color="inherit" disabled={busy || !a.draft || issues.length > 0} onClick={() => setPublishing(true)}>Publish draft</Button>
              {a.draft && <Button color="error" disabled={busy} onClick={() => void act(async () => { await discardDraft(org.slug, type); return 'Draft discarded.'; })}>Discard draft</Button>}
            </Stack>
            {!a.draft && <Typography variant="caption" color="text.secondary">Save a draft first, then publish it. Publishing saves your latest edits too.</Typography>}
          </Stack>
        </Card>
      )}

      <Card title="Versions">
        <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label="Versions">
          {a.versions.map((m) => (
            <Typography component="li" variant="body2" key={m.id}>
              v{m.version} · {m.status}{m.publishedAt ? ` · ${formatDateTime(m.publishedAt)}` : ''}{m.publishedBy ? ` by ${m.publishedBy}` : ''}{m.changeNote ? ` — ${m.changeNote}` : ''}
            </Typography>
          ))}
        </Stack>
      </Card>

      {publishing && a.draft && (
        <FormDialog
          title={`Publish version ${a.draft.version}?`}
          description={`Every ${labelOf(types, type).toLowerCase()} lead is scored again with it. The current version is kept in the history.`}
          submitLabel="Publish"
          busyLabel="Publishing…"
          onClose={() => setPublishing(false)}
          onSubmit={async () => {
            const saved = await saveDraft(org.slug, type, { config, revision: a.draft!.revision, changeNote: note });
            const done = await publishDraft(org.slug, type, saved.draft.revision);
            setPublishing(false);
            setNotice({ severity: 'success', text: `Published. ${done.rescored} leads scored again.` });
            answer.reload();
          }}
        >
          <Typography variant="body2">Weightage {total} / 100.</Typography>
        </FormDialog>
      )}
    </Stack>
  );
}
