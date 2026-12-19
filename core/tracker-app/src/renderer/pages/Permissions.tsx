import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import HelpIcon from '@mui/icons-material/HelpOutlined';
import WarningIcon from '@mui/icons-material/WarningAmber';
import { useEffect } from 'react';
import type { Permission } from '../../shared/state.ts';
import { t } from '../../shared/texts.ts';
import { useAction, useApp, useCall } from '../bridge.tsx';
import { ErrorLine, Page } from '../kit/layout.tsx';
import { GatePage } from './GatePage.tsx';

const ICONS = { granted: CheckIcon, missing: WarningIcon, unknown: HelpIcon };
const COLORS = { granted: 'success.main', missing: 'warning.main', unknown: 'text.secondary' };

/** What the system must allow, each with its reason, its state and the way to its setting. */
export function PermissionList() {
  const { permissions, platform } = useApp();
  const call = useCall();
  const { error, run } = useAction();
  // Back from the settings of the system: what did the person change there?
  useEffect(() => {
    const look = () => void call('permission.check').catch(() => {});
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [call]);
  const open = (kind: Permission['kind']) => void run(() => call('permission.open', { kind }));
  return (
    <Stack spacing={2}>
      <Typography sx={{ color: 'text.secondary' }}>{t(`permissions.text.${platform}`)}</Typography>
      <ErrorLine text={error} />
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5 }}>
        {permissions.map(({ kind, state }) => {
          const Icon = ICONS[state];
          return (
            <Paper component="li" key={kind} variant="outlined" sx={{ p: 2, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                <Typography variant="h3" component="p">{t(`permissions.${kind}`)}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t(`permissions.${kind}Why`)}</Typography>
                <Stack direction="row" spacing={0.75} sx={{ mt: 1, alignItems: 'center', color: COLORS[state] }}>
                  <Icon fontSize="small" aria-hidden="true" />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{t(`permissions.${state}`)}</Typography>
                </Stack>
              </Box>
              {state !== 'granted' && platform !== 'linux' && <Button onClick={() => open(kind)} aria-label={`${t('permissions.open')}: ${t(`permissions.${kind}`)}`}>{t('permissions.open')}</Button>}
            </Paper>
          );
        })}
      </Box>
    </Stack>
  );
}

/** Between the consent and the app when the system does not allow something yet. */
export function PermissionsPage({ onContinue }: Readonly<{ onContinue: () => void }>) {
  const call = useCall();
  return (
    <GatePage>
      <Page title={t('permissions.title')}>
        <PermissionList />
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
          <Button variant="contained" onClick={onContinue}>{t('permissions.later')}</Button>
          <Button onClick={() => void call('permission.check').catch(() => {})}>{t('permissions.check')}</Button>
        </Stack>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('permissions.laterHint')}</Typography>
      </Page>
    </GatePage>
  );
}
