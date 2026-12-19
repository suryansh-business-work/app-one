/** Small pieces the pages share. */
import { JobProgressCard, notifyError, notifySuccess, StatusChip, t, tn, usePortal, type Job } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { languageName, publishTexts, share, STATES, type Coverage, type Language, type Overview, type State } from './api.ts';

export const StateChip = ({ state }: Readonly<{ state: State }>) => <StatusChip label={t(STATES[state].label)} tone={STATES[state].tone} />;

/** How much of a language is approved, as a bar with the numbers under it. */
export function CoverageBar({ name, coverage }: Readonly<{ name: string; coverage: Coverage }>) {
  const percent = Math.floor(share(coverage) * 100);
  const left = (['review', 'outdated', 'missing'] as const).filter((s) => coverage[s] > 0);
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <LinearProgress variant="determinate" value={percent} aria-label={t('{{language}}: approved texts', { language: name })} sx={{ flexGrow: 1, height: 8, borderRadius: 1 }} />
        <Typography variant="body2" sx={{ fontWeight: 650, minWidth: 40, textAlign: 'right' }}>{t('{{percent}}%', { percent })}</Typography>
      </Stack>
      <Typography variant="caption" color="text.secondary">
        {[
          t('{{approved}} of {{total}} approved', { approved: coverage.approved, total: coverage.total }),
          ...left.map((s) => `${t(STATES[s].label)}: ${coverage[s]}`),
        ].join(' · ')}
      </Typography>
    </Box>
  );
}

/** Chooses one of the organization's languages. */
export function LanguagePick({ languages, value, onChange }: Readonly<{ languages: readonly Language[]; value: string; onChange: (code: string) => void }>) {
  return (
    <TextField select size="small" label={t('Language')} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 200 }}>
      {languages.map((l) => <MenuItem key={l.code} value={l.code}>{languageName(l)}</MenuItem>)}
    </TextField>
  );
}

/** Sends everything approved to the portals now. Shown while something waits. */
export function PublishButton({ overview, onDone }: Readonly<{ overview: Overview; onDone: () => void }>) {
  const { org } = usePortal();
  const [busy, setBusy] = useState(false);
  if (!overview.manages || !overview.unpublished) return null;
  const publish = async () => {
    setBusy(true);
    try {
      const done = await publishTexts(org.slug);
      notifySuccess(tn(done.texts, 'Published {{count}} text.', 'Published {{count}} texts.'));
      onDone();
    } catch (error) {
      notifyError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <Button variant="contained" disabled={busy} onClick={() => void publish()}>{t('Publish now')}</Button>;
}

/** The translations AI is working on. */
export function Running({ jobs, cancel }: Readonly<{ jobs: readonly Job[]; cancel: (id: string) => Promise<unknown> }>) {
  if (jobs.length === 0) return null;
  return <Stack spacing={1}>{jobs.map((job) => <JobProgressCard key={job.id} job={job} onCancel={cancel} />)}</Stack>;
}
