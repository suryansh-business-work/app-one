/**
 * Discoveries (Duncit `DiscoveriesPanel.tsx`, `DiscoveryJobCard.tsx`, `DiscoveryJobDetails.tsx`, `DiscoveryDialog.tsx`,
 * the lead-discovery form): the last 20 discoveries, refreshed every 10 seconds while one runs, each with its progress,
 * stats, request, plan and failures, and the dialog that starts one.
 */
import { formatDateTime, FormDialog, StatusChip, usePolling, z, type Job, type Tone } from '@dashapp/platform-ui';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { useLeadTypes } from '../common.tsx';
import { cancelDiscovery, discoveryError, listDiscoveries, retryDiscovery, startDiscovery, type DiscoveryList, type DiscoveryParams, type DiscoveryRequest } from './api.ts';

const JOB_STATUS: Record<string, { label: string; tone: Tone }> = {
  running: { label: 'Running', tone: 'info' },
  completed: { label: 'Completed', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};
const SOURCE_NAMES: Record<string, string> = { maps: 'Maps search', social: 'Social profiles' };

const twoDecimals = (n: number) => Math.round(n * 100) === n * 100;
/** The lead-discovery form's rules (Duncit `lead-discovery.schema.ts`). */
export const discoverySchema = z.object({
  city: z.string().trim().min(1, 'Pick the city to search').min(2, 'Keep the city between 2 and 80 characters').max(80, 'Keep the city between 2 and 80 characters'),
  area: z.string().trim().max(80, 'Keep this under 80 characters'),
  category: z.string().trim().max(80, 'Keep this under 80 characters'),
  keywords: z.string().trim().max(200, 'Keep this under 200 characters'),
  targetCount: z.number({ message: 'Enter a whole number from 1 to 100' }).int('Enter a whole number from 1 to 100').min(1, 'Enter a whole number from 1 to 100').max(100, 'Enter a whole number from 1 to 100'),
  minScore: z.number().min(0, 'Enter a score from 0 to 100, with at most 2 decimals').max(100, 'Enter a score from 0 to 100, with at most 2 decimals')
    .refine(twoDecimals, 'Enter a score from 0 to 100, with at most 2 decimals').nullable(),
});

export function DiscoveryDialog({ org, data, onClose, onStarted }: Readonly<{ org: string; data: DiscoveryList; onClose: () => void; onStarted: (job: Job) => void }>) {
  const types = useLeadTypes();
  const [v, setV] = useState({ leadType: types[0]?.value ?? '', city: '', area: '', category: '', keywords: '', targetCount: '20', minScore: '', sources: [] as string[], aiEvidence: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (k: 'city' | 'area' | 'category' | 'keywords' | 'targetCount' | 'minScore') => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const defaults = data.defaults[v.leadType] ?? [];
  return (
    <FormDialog
      title="Discover leads"
      description="Searches maps and social profiles for this kind of lead and queues what it finds for review."
      submitLabel="Start discovery"
      busyLabel="Starting…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const parsed = discoverySchema.safeParse({
          city: v.city, area: v.area, category: v.category, keywords: v.keywords,
          targetCount: v.targetCount.trim() === '' ? Number.NaN : Number(v.targetCount),
          minScore: v.minScore.trim() === '' ? null : Number(v.minScore),
        });
        if (!parsed.success) {
          const fields: Record<string, string> = {};
          for (const i of parsed.error.issues) fields[String(i.path[0])] ??= i.message;
          setErrors(fields);
          return { fields };
        }
        setErrors({});
        const body: DiscoveryRequest = { ...parsed.data, leadType: v.leadType, sources: v.sources, aiEvidence: v.aiEvidence };
        const r = await startDiscovery(org, body).catch((e: unknown) => {
          throw new Error(discoveryError(e));
        });
        onStarted(r.job);
      }}
    >
      <Stack spacing={2}>
        <TextField select label="Lead type" value={v.leadType} onChange={(e) => setV({ ...v, leadType: e.target.value })}>
          {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
        </TextField>
        <Autocomplete
          freeSolo
          options={data.cities}
          inputValue={v.city}
          onInputChange={(_, city) => setV((cur) => ({ ...cur, city }))}
          renderInput={(p) => <TextField {...p} label="City" required error={Boolean(errors.city)} helperText={errors.city || 'Cities already in your leads are suggested'} />}
        />
        <TextField label="Area or locality" value={v.area} onChange={text('area')} error={Boolean(errors.area)} helperText={errors.area} />
        <TextField label="Category" value={v.category} onChange={text('category')} error={Boolean(errors.category)} helperText={errors.category || 'What kind of business, e.g. cafe'} />
        <TextField label="Keywords" value={v.keywords} onChange={text('keywords')} error={Boolean(errors.keywords)} helperText={errors.keywords || 'More words to search for, separated by commas'} />
        <Stack direction="row" spacing={1}>
          <TextField label="How many leads" required value={v.targetCount} onChange={text('targetCount')} error={Boolean(errors.targetCount)} helperText={errors.targetCount || '1 to 100'} fullWidth />
          <TextField label="Minimum score" value={v.minScore} onChange={text('minScore')} error={Boolean(errors.minScore)} helperText={errors.minScore || 'Optional; else only qualified ones count'} fullWidth />
        </Stack>
        <div>
          <FormGroup row>
            {Object.entries(SOURCE_NAMES).map(([key, label]) => (
              <FormControlLabel key={key} label={label} control={<Checkbox checked={v.sources.includes(key)} onChange={(e) => setV({ ...v, sources: e.target.checked ? [...v.sources, key] : v.sources.filter((s) => s !== key) })} />} />
            ))}
          </FormGroup>
          <FormHelperText>{`None ticked: this lead type's default (${defaults.map((d) => SOURCE_NAMES[d] ?? d).join(' and ') || 'social profiles'}).`}</FormHelperText>
        </div>
        <FormControlLabel control={<Switch checked={v.aiEvidence} onChange={(e) => setV({ ...v, aiEvidence: e.target.checked })} />} label="Read evidence with AI (quotes kept only when they are on the page)" />
      </Stack>
    </FormDialog>
  );
}

const STATS: Array<[string, string]> = [['found', 'Found'], ['saved', 'Queued'], ['qualifying', 'Qualifying'], ['duplicates', 'Duplicates'], ['alreadyQueued', 'Already queued'], ['refused', 'Refused']];

export function DiscoveryJobCard({ job, onShow, onCancel, onRetry }: Readonly<{ job: Job; onShow: () => void; onCancel: () => Promise<void>; onRetry: () => Promise<void> }>) {
  const [error, setError] = useState('');
  const p = (job.params ?? {}) as Partial<DiscoveryParams>;
  const r = p.request;
  const status = JOB_STATUS[job.status] ?? { label: job.status, tone: 'neutral' as Tone };
  const st = job.stats ?? {};
  const percent = job.total > 0 ? Math.min(100, (job.succeeded / job.total) * 100) : 0;
  const act = (fn: () => Promise<void>) => () => fn().catch((e: unknown) => setError(discoveryError(e)));
  return (
    <Card variant="outlined" aria-label={job.label}>
      <CardContent>
        <Stack spacing={1}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>{job.label}</Typography>
            <StatusChip label={status.label} tone={status.tone} />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {`Lead discovery · started ${formatDateTime(job.createdAt)}${job.finishedAt ? ` · finished ${formatDateTime(job.finishedAt)}` : ''}`}
          </Typography>
          <Typography variant="body2">{`${job.succeeded} of ${job.total} qualifying leads found`}</Typography>
          <LinearProgress variant="determinate" value={percent} aria-label="Progress" />
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
            {STATS.map(([k, label]) => <Chip key={k} size="small" variant="outlined" label={`${label}: ${st[k] ?? 0}`} />)}
            <Chip size="small" variant="outlined" label={`Searches: ${st.searchesRun ?? 0} of ${st.searchesTotal ?? p.searches?.length ?? 0}`} />
          </Stack>
          {r && (
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }} aria-label="Request">
              <Chip size="small" label={[r.area, r.city].filter(Boolean).join(', ')} />
              {r.category && <Chip size="small" label={r.category} />}
              {r.keywords && <Chip size="small" label={`Keywords: ${r.keywords}`} />}
              {r.minScore != null && <Chip size="small" label={`Score ${r.minScore}+`} />}
              {(p.sources ?? []).map((s) => <Chip key={s} size="small" label={SOURCE_NAMES[s] ?? s} />)}
            </Stack>
          )}
          {p.planNote && <Typography variant="body2" color="text.secondary">{p.planNote}</Typography>}
          {p.queries && p.queries.length > 0 && (
            <Accordion disableGutters variant="outlined">
              <AccordionSummary>{`${p.queries.length} planned searches`}</AccordionSummary>
              <AccordionDetails>{p.queries.map((q) => <Typography key={q} variant="body2">{q}</Typography>)}</AccordionDetails>
            </Accordion>
          )}
          {job.errorMessage && <Alert severity={job.status === 'failed' ? 'error' : 'info'}>{job.errorMessage}</Alert>}
          {job.failures.length > 0 && (
            <Alert severity="warning">
              {`${job.failed} searches failed`}
              {job.failures.map((f) => <div key={f.id}>{`${f.id}: ${f.message}`}</div>)}
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Stack direction="row" spacing={1}>
            <Button size="small" onClick={onShow}>Show candidates</Button>
            {job.status === 'running'
              ? <Button size="small" color="error" onClick={act(onCancel)}>Cancel</Button>
              : <Button size="small" onClick={act(onRetry)}>Run again</Button>}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

export function DiscoveriesPanel({ org, onShow, onLoaded }: Readonly<{ org: string; onShow: (job: string) => void; onLoaded?: (d: DiscoveryList) => void }>) {
  const [data, setData] = useState<DiscoveryList | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const load = useCallback(() => listDiscoveries(org).then((d) => {
    setData(d);
    onLoaded?.(d);
  }, (e: unknown) => setError(discoveryError(e))), [org, onLoaded]);
  useEffect(() => {
    void load();
  }, [load]);
  usePolling(() => load(), { intervalMs: 10_000, enabled: Boolean(data?.jobs.some((j) => j.status === 'running')) });
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
          A discovery searches the web for one kind of lead in a city and queues what it finds. Candidates are only added to the CRM when someone approves them.
        </Typography>
        <Button variant="contained" disabled={!data} onClick={() => setOpen(true)}>Discover leads</Button>
      </Stack>
      {data && !data.configured && (
        <Alert severity="warning">
          Lead discovery is not set up: an admin needs to add the web-search provider key (CRM_SERPER_API_KEY).
        </Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {data && data.jobs.length === 0 && <Typography color="text.secondary">No discoveries yet. Start one to fill the review queue.</Typography>}
      {data?.jobs.map((j) => (
        <DiscoveryJobCard
          key={j.id}
          job={j}
          onShow={() => onShow(j.id)}
          onCancel={async () => { await cancelDiscovery(org, j.id); await load(); }}
          onRetry={async () => { await retryDiscovery(org, j.id); await load(); }}
        />
      ))}
      {open && data && (
        <DiscoveryDialog
          org={org}
          data={data}
          onClose={() => setOpen(false)}
          onStarted={() => { setOpen(false); void load(); }}
        />
      )}
    </Stack>
  );
}
