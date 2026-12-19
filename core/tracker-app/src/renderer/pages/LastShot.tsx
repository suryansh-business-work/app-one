import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack } from '@mui/material';
import { useId, useState } from 'react';
import type { LastShot as Shot } from '../../shared/commands.ts';
import { t } from '../../shared/texts.ts';
import { useAction, useApp, useCall } from '../bridge.tsx';
import { timeOf } from '../format.ts';
import { ErrorLine } from '../kit/layout.tsx';

/** Shows the person what the last screenshot holds. The pictures leave this window when it is closed. */
export function LastShot() {
  const { account } = useApp();
  const call = useCall();
  const { busy, error, run } = useAction();
  const [shown, setShown] = useState<{ shot: Shot | null } | null>(null);
  const heading = useId();
  const time = shown?.shot ? timeOf(shown.shot.takenAt, account!.person.timeZone) : '';
  return (
    <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <Button loading={busy} onClick={() => void run(async () => setShown({ shot: await call('shot.last') }))}>{t('record.seeShot')}</Button>
      <ErrorLine text={error} />
      {shown && (
        <Dialog open onClose={() => setShown(null)} aria-labelledby={heading} maxWidth="lg" fullWidth>
          <DialogTitle id={heading}>{t('record.shotTitle')}</DialogTitle>
          <DialogContent>
            <DialogContentText sx={{ mb: 2 }}>{shown.shot ? t('record.shotText', { time }) : t('record.shotGone')}</DialogContentText>
            <Stack spacing={2}>
              {shown.shot?.pictures.map((picture, index) => <Box component="img" key={picture} src={picture} alt={t('record.shotAlt', { screen: index + 1, time })} sx={{ width: '100%', height: 'auto', border: 1, borderColor: 'divider' }} />)}
            </Stack>
          </DialogContent>
          <DialogActions><Button variant="contained" autoFocus onClick={() => setShown(null)}>{t('app.close')}</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
