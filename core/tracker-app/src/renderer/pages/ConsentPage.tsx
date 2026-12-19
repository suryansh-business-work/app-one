import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import type { ConsentReply, ConsentText } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { CallError, messageOf, useApp, useCall } from '../bridge.tsx';
import { ErrorLine, Page, Section, Waiting } from '../kit/layout.tsx';
import { GatePage } from './GatePage.tsx';

/** The organization's words about what is recorded. Until the person agrees to them, nothing is. */
export function ConsentPage() {
  const { consent } = useApp();
  return <GatePage>{consent ? <Question consent={consent} /> : <Waiting />}</GatePage>;
}

function Question({ consent: { version, title, text, facts } }: Readonly<{ consent: ConsentText }>) {
  const call = useCall();
  const [busy, setBusy] = useState<ConsentReply | null>(null);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (reply: ConsentReply) => {
    setBusy(reply);
    setError(null);
    try {
      await call('consent.answer', { version, answer: reply });
      setDeclined(reply === 'decline');
    } catch (failure) {
      setError(failure instanceof CallError && failure.code === 'consent-changed' ? t('consent.changed') : messageOf(failure));
    }
    setBusy(null);
  };
  return (
    <Page title={title} text={t('consent.lead')}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}><Typography sx={{ whiteSpace: 'pre-line' }}>{text}</Typography></Paper>
      <Section title={t('consent.facts')}>
        <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 1 }}>{facts.map((fact) => <Typography component="li" key={fact.key}>{fact.text}</Typography>)}</Box>
      </Section>
      <Box role="status">{declined && <Alert severity="info">{t('consent.declined')}</Alert>}</Box>
      <ErrorLine text={error} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
        <Button variant="contained" size="large" loading={busy === 'accept'} disabled={busy !== null} onClick={() => void answer('accept')}>{t('consent.accept')}</Button>
        <Button size="large" loading={busy === 'decline'} disabled={busy !== null} onClick={() => void answer('decline')}>{t('consent.decline')}</Button>
      </Stack>
    </Page>
  );
}
