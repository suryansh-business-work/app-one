import { Alert, Button, LinearProgress, Stack } from '@mui/material';
import { t } from '../../shared/texts.ts';
import { useAction, useApp, useCall } from '../bridge.tsx';

/** Where the newer version is: ready to download, on its way, or ready to install. Nothing when there is none. */
export function UpdateLine() {
  const { update: { status, version, required, inApp, progress } } = useApp();
  const call = useCall();
  const { busy, error, run } = useAction();
  if (status === 'none' || status === 'checking') return null;
  if (status === 'downloading') {
    return (
      <Alert severity="info">
        <Stack spacing={1}><span>{t('update.downloading', { progress })}</span><LinearProgress variant="determinate" value={progress} aria-label={t('settings.updates')} sx={{ minWidth: 180 }} /></Stack>
      </Alert>
    );
  }
  const names = { version: String(version) };
  const words = { available: t('update.available', names), ready: t('update.ready', names), failed: t('update.failed') }[status];
  const next = () => {
    if (status === 'ready') return { label: t('update.install'), work: () => call('update.install') };
    if (inApp) return { label: t(status === 'failed' ? 'app.retry' : 'update.download'), work: () => call('update.download') };
    return { label: t('update.page'), work: () => call('open', { what: 'downloads' }) };
  };
  const { label, work } = next();
  return (
    <Alert severity={required || status === 'failed' ? 'warning' : 'info'}>
      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <span>{[required && t('update.required'), words, error].filter(Boolean).join(' ')}</span>
        <Button size="small" variant="contained" loading={busy} onClick={() => void run(work)}>{label}</Button>
      </Stack>
    </Alert>
  );
}
