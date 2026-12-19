import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import type { PairingState } from '../../shared/state.ts';
import { t, type TextKey } from '../../shared/texts.ts';
import { useAction, useCall } from '../bridge.tsx';
import { ErrorLine, Waiting } from '../kit/layout.tsx';
import { timeOf } from '../format.ts';

type Ended = Exclude<PairingState['status'], 'starting' | 'waiting'>;
const ENDED: Readonly<Record<Ended, { title: TextKey; text?: TextKey }>> = {
  denied: { title: 'pair.denied', text: 'pair.deniedText' }, expired: { title: 'pair.expired', text: 'pair.expiredText' },
  'update-required': { title: 'pair.update', text: 'pair.updateText' }, failed: { title: 'pair.failed' },
};

/** From the press on the button to the answer in the browser. */
export function Pairing({ pairing }: Readonly<{ pairing: PairingState }>) {
  const call = useCall();
  const { busy, error, run } = useAction();
  const { status } = pairing;
  const cancel = <Button onClick={() => void run(() => call('signIn.cancel'))}>{t('app.cancel')}</Button>;
  if (status === 'starting') return <Waiting text={t('pair.starting')} />;
  if (status === 'waiting') {
    return (
      <Stack spacing={3}>
        <Code pairing={pairing} />
        <Waiting text={t('pair.waiting')} />
        <ErrorLine text={error} />
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button variant="contained" loading={busy} onClick={() => void run(() => call('signIn.openAgain'))}>{t('pair.again')}</Button>
          {cancel}
        </Stack>
      </Stack>
    );
  }
  const { title, text } = ENDED[status];
  return (
    <Stack spacing={3}>
      <Alert severity={status === 'denied' ? 'warning' : 'error'}><strong>{t(title)}.</strong> {text ? t(text) : pairing.message}</Alert>
      <ErrorLine text={error} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        {status === 'update-required'
          ? <Button variant="contained" onClick={() => void run(() => call('open', { what: 'downloads' }))}>{t('update.page')}</Button>
          : <Button variant="contained" loading={busy} onClick={() => void run(() => call('signIn.start'))}>{t('pair.restart')}</Button>}
        {cancel}
      </Stack>
    </Stack>
  );
}

function Code({ pairing: { userCode, portalUrl, expiresAt } }: Readonly<{ pairing: PairingState }>) {
  return (
    <Box>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('pair.code')}</Typography>
      <Typography
        component="p" aria-label={`${t('pair.code')}: ${[...userCode].join(' ')}`} role="group"
        sx={{ fontSize: 'clamp(1.75rem, 9vw, 2.75rem)', fontWeight: 700, letterSpacing: '0.08em', lineHeight: 1.3, fontVariantNumeric: 'tabular-nums', overflowWrap: 'normal', userSelect: 'text' }}
      >
        {userCode}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>{t('pair.until', { time: timeOf(expiresAt) })} {t('pair.byHand', { url: portalUrl })}</Typography>
    </Box>
  );
}
