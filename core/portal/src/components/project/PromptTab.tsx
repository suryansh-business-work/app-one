import AutoAwesome from '@mui/icons-material/AutoAwesomeOutlined';
import CloudUpload from '@mui/icons-material/CloudUploadOutlined';
import { Alert, Box, Button, Card, CardContent, Chip, FormControlLabel, Link, Paper, Radio, RadioGroup, Skeleton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import type { PublishState } from '../../../server/jobs.ts';
import { api, useApi, type AgentKind, type JobDetail, type JobSummary, type Settings } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';
import { StatusChip } from '../StatusChip.tsx';
import { RunLog } from './RunLog.tsx';

const MAX_PROMPT = 8000;

function PublishChip({ publish }: Readonly<{ publish: PublishState | null }>) {
  if (!publish) return null;
  if (publish.status === 'pushed' && publish.sha) {
    const label = `Pushed ${publish.sha.slice(0, 7)}`;
    return publish.repo
      ? <Chip size="small" color="success" variant="outlined" label={label} component="a" href={`https://github.com/${publish.repo}/commit/${publish.sha}`} target="_blank" rel="noreferrer" clickable />
      : <Chip size="small" color="success" variant="outlined" label={label} />;
  }
  if (publish.status === 'failed') return <Tooltip title={publish.error ?? ''}><Chip size="small" color="error" variant="outlined" label="Publish failed" /></Tooltip>;
  return <Chip size="small" variant="outlined" label={publish.status === 'off' ? 'Not published' : 'No new changes'} />;
}

/**
 * Prompts for one app: send a change request to the agent (update-app skill) and see every run with its request,
 * status, publish result and log. The app's create run is the first entry.
 */
export function PromptTab({ projectId, projectExists }: Readonly<{ projectId: string; projectExists: boolean }>) {
  const runs = useApi<JobDetail[]>(`/projects/${projectId}/runs`);
  const settings = useApi<Settings>('/settings');
  const [prompt, setPrompt] = useState('');
  const [agent, setAgent] = useState<AgentKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const { reload } = runs;

  const active = runs.data?.find((run) => run.status === 'running') ?? null;
  const chosenAgent = agent ?? settings.data?.defaultAgent ?? 'claude';

  // Follow a run in progress.
  useEffect(() => {
    if (active) setOpenLog(active.id);
  }, [active?.id]);

  const onStatus = useCallback((job: JobSummary) => {
    if (job.status !== 'running') void reload();
  }, [reload]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const job = await api<JobSummary>(`/projects/${projectId}/prompts`, { method: 'POST', body: { prompt, agent: chosenAgent } });
      setPrompt('');
      setOpenLog(job.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the prompt');
    } finally {
      setBusy(false);
    }
  };

  const publish = async (runId: string) => {
    setPublishing(runId);
    setError(null);
    try {
      await api<PublishState>(`/jobs/${runId}/publish`, { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishing(null);
      await reload();
    }
  };

  const tooShort = prompt.trim().length < 10;

  return (
    <Stack spacing={2.5}>
      <Card>
        <CardContent>
          <Typography variant="h6" component="h3">Change this app with a prompt</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            The agent plans the change against the standards, then updates the code, tests and docs in this app only. When it finishes, the portal commits and pushes the app; CI checks it and sends test builds to Google Play internal testing and TestFlight when the UI changed.
          </Typography>
          <Stack spacing={2.5}>
            <TextField
              label="Describe the change" multiline minRows={4} maxRows={16} value={prompt} onChange={(event) => setPrompt(event.target.value.slice(0, MAX_PROMPT))}
              placeholder="Add appointment booking: a calendar screen, reminders by email a day before, and an admin list of bookings."
              helperText={`${prompt.length.toLocaleString()} / ${MAX_PROMPT.toLocaleString()} characters`}
              disabled={busy || !!active || !projectExists}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
              <RadioGroup row value={chosenAgent} onChange={(event) => setAgent(event.target.value as AgentKind)} aria-label="Agent">
                <FormControlLabel value="claude" control={<Radio size="small" />} label="Claude Code" />
                <FormControlLabel value="codex" control={<Radio size="small" />} label="Codex" />
              </RadioGroup>
              <Box sx={{ flexGrow: 1 }} />
              <Button variant="contained" startIcon={<AutoAwesome />} onClick={() => void submit()} disabled={busy || !!active || tooShort || !projectExists}>
                {busy ? 'Starting…' : 'Run prompt'}
              </Button>
            </Stack>
            {!projectExists && <Alert severity="warning">The app folder does not exist, so prompts cannot run.</Alert>}
            {active && <Alert severity="info">A run is in progress. Send the next prompt when it finishes.</Alert>}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </CardContent>
      </Card>

      {runs.error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{runs.error}</Alert>}
      {!runs.data && !runs.error && <Skeleton variant="rounded" height={160} />}
      {runs.data?.map((run) => {
        const canPublish = run.status === 'succeeded' && (!run.publish || run.publish.status === 'failed' || run.publish.status === 'off');
        return (
          <Paper key={run.id} variant="outlined" sx={{ p: 2 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Chip size="small" label={run.kind === 'create' ? 'Created' : 'Prompt'} color={run.kind === 'create' ? 'primary' : 'default'} />
              <Typography variant="body2" color="text.secondary">{formatDateTime(run.startedAt)} · {run.agent === 'claude' ? 'Claude Code' : 'Codex'}</Typography>
              <StatusChip status={run.status} />
              <PublishChip publish={run.publish} />
              <Box sx={{ flexGrow: 1 }} />
              {canPublish && (
                <Button size="small" variant="outlined" startIcon={<CloudUpload />} onClick={() => void publish(run.id)} disabled={publishing !== null}>
                  {publishing === run.id ? 'Publishing…' : 'Publish'}
                </Button>
              )}
              <Button size="small" onClick={() => setOpenLog(openLog === run.id ? null : run.id)}>{openLog === run.id ? 'Hide log' : 'Log'}</Button>
            </Stack>
            <Typography
              variant="body2"
              sx={{ mt: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word', display: '-webkit-box', WebkitLineClamp: openLog === run.id ? 'none' : 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
            >
              {run.prompt || <Box component="span" sx={{ color: 'text.secondary' }}>Created before prompts were saved.</Box>}
            </Typography>
            {run.publish?.status === 'failed' && run.publish.error && <Alert severity="error" sx={{ mt: 1 }}>{run.publish.error}</Alert>}
            {run.publish?.status === 'pushed' && run.publish.repo && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Track the checks and test builds in <Link href={`https://github.com/${run.publish.repo}/actions`} target="_blank" rel="noreferrer">GitHub Actions</Link>
                {run.publish.branch && <> on <Box component="span" sx={{ fontFamily: monoFont }}>{run.publish.branch}</Box></>}.
              </Typography>
            )}
            {openLog === run.id && <Box sx={{ mt: 1.5 }}><RunLog id={run.id} onStatus={onStatus} /></Box>}
          </Paper>
        );
      })}
    </Stack>
  );
}
