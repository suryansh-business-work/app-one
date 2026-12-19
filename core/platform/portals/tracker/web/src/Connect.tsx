/** `/connect?code=`: the desktop app sent somebody here to sign in. They see which computer asks, choose the organization and say yes or no; no password reaches the app. */
import { ApiError, errorMessage, Form, FormSubmit, FormText, KeyValues, Loading, msg, t, useApi, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { answerLink, linkPath, type Link } from './api.ts';
import { SYSTEMS } from './systems.ts';

const CODE = y.object({ code: y.string().trim().uppercase().required(msg('Enter the code the app shows')) });

function AskCode({ onCode }: Readonly<{ onCode: (code: string) => void }>) {
  const form = useSchemaForm(CODE, { defaultValues: { code: '' }, onSubmit: ({ code }) => onCode(code) });
  return (
    <Stack spacing={2}>
      <div>
        <Typography variant="h1">{t('Connect your computer')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('Start the sign-in in the Time Tracker app. It shows a code.')}</Typography>
      </div>
      <Form form={form} label={t('Connect your computer')}>
        <FormText name="code" label={t('Code')} autoComplete="one-time-code" autoFocus />
        <Box><FormSubmit>{t('Next')}</FormSubmit></Box>
      </Form>
    </Stack>
  );
}

const Done = ({ allowed }: Readonly<{ allowed: boolean }>) => (
  <Stack spacing={2}>
    <Typography variant="h1">{allowed ? t('Your computer is connected') : t('Nothing was connected')}</Typography>
    <Alert severity={allowed ? 'success' : 'info'}>{allowed ? t('Go back to the Time Tracker app. You can close this page.') : t('You can close this page. The app was told no.')}</Alert>
  </Stack>
);

function Ask({ link, onDone }: Readonly<{ link: Link; onDone: (allowed: boolean) => void }>) {
  const usable = link.orgs.filter((o) => o.access);
  const [org, setOrg] = useState(usable.length === 1 ? usable[0]!.slug : '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { device } = link;
  const answer = async (allow: boolean) => {
    setBusy(true);
    setProblem('');
    try {
      await answerLink(link.code, allow ? org : null);
      onDone(allow);
    } catch (e) {
      setProblem(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Stack spacing={2}>
      <div>
        <Typography variant="h1">{t('Connect this computer to the Time Tracker?')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('The app on it can then send your work time, after you accepted the consent text.')}</Typography>
      </div>
      <KeyValues items={[
        [t('Computer'), <strong key="name">{device.name}</strong>], [t('System'), device.osName || (SYSTEMS as Record<string, string>)[device.platform]],
        [t('You are'), link.email], [t('Code'), <strong key="code">{link.code}</strong>],
      ]} />
      <Alert severity="warning">{t('Only go on if you just started this in the app yourself, and the app shows the same code.')}</Alert>
      {usable.length === 0 ? <Alert severity="error">{t('You may not track time in any organization yet. Ask an owner or admin for access, then start again.')}</Alert> : (
        <FormControl>
          <FormLabel id="org-label">{t('For which organization?')}</FormLabel>
          <RadioGroup aria-labelledby="org-label" value={org} onChange={(_, next) => setOrg(next)}>
            {link.orgs.map((o) => (
              <div key={o.slug}>
                <FormControlLabel value={o.slug} disabled={!o.access} control={<Radio size="small" />} label={o.name} />
                {!o.access && <FormHelperText sx={{ mt: 0 }}>{t('You have no tracking access here.')}</FormHelperText>}
              </div>
            ))}
          </RadioGroup>
        </FormControl>
      )}
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
        <Button color="inherit" disabled={busy} onClick={() => void answer(false)}>{t('Do not connect')}</Button>
        <Button variant="contained" color="inherit" disabled={busy || !org} onClick={() => void answer(true)}>{t('Connect')}</Button>
      </Stack>
    </Stack>
  );
}

function Asked({ code, onAgain }: Readonly<{ code: string; onAgain: () => void }>) {
  const state = useApi<Link>(linkPath(code));
  const [allowed, setAllowed] = useState<boolean | null>(null);
  if (allowed !== null) return <Done allowed={allowed} />;
  if (state.data) return <Ask link={state.data} onDone={setAllowed} />;
  // Not signed in: `request` already opens the sign-in page, which comes back here.
  if (!state.error || (state.error instanceof ApiError && state.error.status === 401)) return <Loading />;
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{t('This computer cannot be connected')}</Typography>
      <Alert severity="error">{state.error.message}</Alert>
      <Box><Button variant="outlined" color="inherit" onClick={onAgain}>{t('Enter another code')}</Button></Box>
    </Stack>
  );
}

export function Connect({ query }: Readonly<{ query: string }>) {
  const [code, setCode] = useState(() => new URLSearchParams(query).get('code')?.trim() ?? '');
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" component="main" sx={{ maxWidth: 560, mx: 'auto', p: { xs: 2, sm: 4 } }}>
        {code ? <Asked key={code} code={code} onAgain={() => setCode('')} /> : <AskCode onCode={setCode} />}
      </Paper>
    </Box>
  );
}
