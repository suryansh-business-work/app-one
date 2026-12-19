import { Box, Button, Stack } from '@mui/material';
import type { ReactNode } from 'react';
import { t } from '../../shared/texts.ts';
import { useAction, useCall } from '../bridge.tsx';
import { Brand } from '../kit/Brand.tsx';
import { ErrorLine } from '../kit/layout.tsx';

/** The frame of the steps between signing in and the app itself. Signing out is always possible. */
export function GatePage({ children }: Readonly<{ children: ReactNode }>) {
  const call = useCall();
  const { busy, error, run } = useAction();
  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, sm: 4 } }}>
      <Stack component="header" direction="row" sx={{ flexWrap: 'wrap', gap: 2, alignItems: 'center', justifyContent: 'space-between', mb: 5 }}>
        <Brand />
        <Button loading={busy} onClick={() => void run(() => call('signOut'))}>{t('settings.signOut')}</Button>
      </Stack>
      <Box component="main" id="content" sx={{ display: 'grid', gap: 3 }}>
        <ErrorLine text={error} />
        {children}
      </Box>
    </Box>
  );
}
