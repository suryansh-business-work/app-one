import { Alert } from '@mui/material';
import { t } from '../../shared/texts.ts';
import { useApp } from '../bridge.tsx';
import { Page, Waiting } from '../kit/layout.tsx';
import { GatePage } from './GatePage.tsx';

/** Signed in, but the server has not said yet what holds for this person. */
export function WaitPage() {
  const { online } = useApp();
  return (
    <GatePage>
      <Page title={t('wait.title')} text={t('wait.text')}>
        {online ? <Waiting /> : <Alert severity="warning">{t('wait.offline')}</Alert>}
      </Page>
    </GatePage>
  );
}
