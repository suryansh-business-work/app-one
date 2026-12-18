import RocketLaunch from '@mui/icons-material/RocketLaunchOutlined';
import Science from '@mui/icons-material/ScienceOutlined';
import { Alert, Box, Button, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Slider, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import type { ReleaseView } from '../../../server/releases.ts';
import { api } from '../../api.ts';

type Platform = 'all' | 'android' | 'ios';
type Props = Readonly<{ projectId: string; projectName: string; view: ReleaseView; onStarted: () => void }>;

const PLATFORM_LABEL: Record<Platform, string> = { all: 'Android and iOS', android: 'Android', ios: 'iOS' };

/** Starts the release workflow: test (internal testing + TestFlight) or production with a confirmation step. */
export function ReleaseActions({ projectId, projectName, view, onStarted }: Props) {
  const [platform, setPlatform] = useState<Platform>('all');
  const [dialog, setDialog] = useState(false);
  const [rollout, setRollout] = useState(10);
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const missing = [
    !view.config && 'release settings',
    !view.integrations.expo && 'Expo',
    !view.integrations.github && 'GitHub',
    platform !== 'android' && !view.integrations.apple && 'App Store Connect',
    platform !== 'ios' && !view.integrations.google && 'Google Play',
  ].filter(Boolean) as string[];

  const start = async (track: 'test' | 'production') => {
    setBusy(true);
    setStatus(null);
    try {
      const result = await api<{ repo: string }>(`/projects/${projectId}/release/trigger`, {
        method: 'POST',
        body: { platform, track, rolloutPercent: track === 'production' ? rollout : 100, confirmName: track === 'production' ? confirmName : undefined },
      });
      setDialog(false);
      setConfirmName('');
      setStatus({ ok: true, message: `Started the ${track} release in ${result.repo}. Progress appears under Workflow runs.` });
      onStarted();
    } catch (error) {
      setStatus({ ok: false, message: error instanceof Error ? error.message : 'Could not start the release' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3">Release</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Runs the app's release workflow on GitHub Actions: EAS Build, then EAS Submit to the shared store accounts. Version numbers increase automatically.
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
          <TextField select label="Platform" value={platform} onChange={(event) => setPlatform(event.target.value as Platform)} sx={{ minWidth: 180 }}>
            {(Object.keys(PLATFORM_LABEL) as Platform[]).map((key) => <MenuItem key={key} value={key}>{PLATFORM_LABEL[key]}</MenuItem>)}
          </TextField>
          <Button variant="outlined" startIcon={<Science />} onClick={() => void start('test')} disabled={busy || missing.length > 0}>
            Push to test (Internal + TestFlight)
          </Button>
          <Button variant="contained" startIcon={<RocketLaunch />} onClick={() => setDialog(true)} disabled={busy || missing.length > 0}>
            Release to production
          </Button>
        </Stack>
        {missing.length > 0 && <Alert severity="info" sx={{ mt: 2 }}>Set up first: {missing.join(', ')}.</Alert>}
        {status && <Alert severity={status.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{status.message}</Alert>}
      </CardContent>
      <Dialog open={dialog} onClose={busy ? undefined : () => setDialog(false)} fullWidth maxWidth="sm">
        <DialogTitle>Release {projectName} to production</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5}>
            <Typography variant="body2">Platforms: <strong>{PLATFORM_LABEL[platform]}</strong></Typography>
            {platform !== 'ios' && (
              <Box>
                <Typography variant="body2" gutterBottom>Android staged rollout: <strong>{rollout}%</strong> of users</Typography>
                <Slider value={rollout} onChange={(_, value) => setRollout(value)} min={1} max={100} step={null}
                  marks={[1, 5, 10, 20, 50, 100].map((v) => ({ value: v, label: `${v}%` }))} aria-label="Android rollout percentage" />
                <Typography variant="caption" color="text.secondary">Increase the rollout in Play Console once crash and error rates look healthy (standards/RELEASE.md).</Typography>
              </Box>
            )}
            {platform !== 'android' && (
              <Alert severity="info">iOS builds are uploaded to App Store Connect. Submit the build for review there; Apple reviews every production release.</Alert>
            )}
            <TextField label={`Type ${projectName} to confirm`} value={confirmName} onChange={(event) => setConfirmName(event.target.value)} autoFocus slotProps={{ htmlInput: { autoComplete: 'off' } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(false)} disabled={busy}>Cancel</Button>
          <Button variant="contained" onClick={() => void start('production')} disabled={busy || confirmName !== projectName}>{busy ? 'Starting…' : 'Start production release'}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
