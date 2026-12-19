/**
 * `/authorize`: an AI app asks to work as the signed-in person. Says who asks, where its answer goes, for which portal
 * and organization, and what it may do. Reading is the default: a person switches changes on themselves.
 */
import { ApiError, errorMessage, KeyValues, Loading, t, useApi } from '@dashapp/platform-ui';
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
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { decide, type Asking } from './api.ts';

const PARTS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

/** What the app put on the address, as the decision sends it back to the server (which checks all of it again). */
export function requestOf(query: string): Record<string, string> {
  const params = new URLSearchParams(query);
  return Object.fromEntries(PARTS.flatMap((k): Array<[string, string]> => { const v = params.get(k); return v === null ? [] : [[k, v]]; }));
}

function Ask({ asking, query, go }: Readonly<{ asking: Asking; query: string; go: (url: string) => void }>) {
  const { app, portal, person, orgs } = asking;
  const usable = orgs.filter((o) => !o.problem);
  const [slug, setSlug] = useState(usable.length === 1 ? usable[0]!.slug : '');
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const org = orgs.find((o) => o.slug === slug);

  const answer = async (allow: boolean) => {
    setBusy(true);
    setProblem('');
    try {
      const { redirect } = await decide({ request: requestOf(query), allow, org: slug, write: allow && write && !org?.readOnly });
      go(redirect);
    } catch (e) {
      setProblem(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <div>
        <Typography variant="h1">{t('Let “{{app}}” work in {{portal}}?', { app: app.name, portal: portal.name })}</Typography>
        <Typography variant="body2" color="text.secondary">{portal.summary}</Typography>
      </div>
      <KeyValues items={[
        [t('You are'), person.name && person.name !== person.email ? `${person.name} (${person.email})` : person.email],
        [t('The answer goes to'), <strong key="place">{app.place}</strong>],
      ]} />
      <Alert severity="warning">{t('The app chose its name itself. Only go on if you just started this in an AI app you trust, and “{{place}}” belongs to it.', { place: app.place })}</Alert>
      {orgs.length === 0 ? <Alert severity="error">{t('You are in no organization with {{portal}}, so there is nothing to connect.', { portal: portal.name })}</Alert> : (
        <FormControl>
          <FormLabel id="org-label">{t('In which organization?')}</FormLabel>
          <RadioGroup aria-labelledby="org-label" value={slug} onChange={(_, next) => setSlug(next)}>
            {orgs.map((o) => (
              <Box key={o.slug} sx={{ mb: 0.5 }}>
                <FormControlLabel value={o.slug} disabled={Boolean(o.problem)} control={<Radio size="small" />} label={o.name} />
                {o.problem && <FormHelperText sx={{ mt: 0 }}>{o.problem}</FormHelperText>}
              </Box>
            ))}
          </RadioGroup>
        </FormControl>
      )}
      <div>
        <Typography variant="h2">{t('It may')}</Typography>
        <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.5 }}>
          <Typography component="li" variant="body2">{t('See what you see in {{portal}}, in this organization only.', { portal: portal.name })}</Typography>
          {write && !org?.readOnly
            ? <Typography component="li" variant="body2">{t('Add and change what you may add and change there. It has to ask you before it deletes anything.')}</Typography>
            : <Typography component="li" variant="body2">{t('Not change anything.')}</Typography>}
        </Box>
        {asking.write && (
          <>
            <FormControlLabel control={<Switch checked={write && !org?.readOnly} disabled={org?.readOnly} onChange={(_, on) => setWrite(on)} />} label={t('Also let it change data')} />
            <FormHelperText>{org?.readOnly ? t('{{org}} lets AI apps only read.', { org: org.name }) : t('The app asked for this. Leave it off when it only has to read.')}</FormHelperText>
          </>
        )}
      </div>
      <Typography variant="caption" color="text.secondary">
        {t('This lasts up to {{days}} days. You can stop it at any time on the “Connected apps” page. Your organization sees which tools were used.', { days: asking.days })}
      </Typography>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
        <Button color="inherit" disabled={busy} onClick={() => void answer(false)}>{t('Do not allow')}</Button>
        <Button variant="contained" color="inherit" disabled={busy || !slug} onClick={() => void answer(true)}>{t('Allow')}</Button>
      </Stack>
    </Stack>
  );
}

/** Why the request cannot be shown, with a way back to the app when the app itself is known to be real. */
function Refused({ error, go }: Readonly<{ error: Error; go: (url: string) => void }>) {
  const back = error instanceof ApiError ? (error.body as { back?: string } | null)?.back : undefined;
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{t('This app cannot be connected')}</Typography>
      <Alert severity="error">{error.message}</Alert>
      <Typography variant="body2" color="text.secondary">{t('Nothing was allowed. Start again in your AI app; if it fails again, remove the connection there and add it once more.')}</Typography>
      {back && <Button variant="contained" color="inherit" sx={{ alignSelf: 'flex-start' }} onClick={() => go(back)}>{t('Back to the app')}</Button>}
    </Stack>
  );
}

export function Consent({ query, go }: Readonly<{ query: string; go: (url: string) => void }>) {
  const asking = useApi<Asking>(`/api/oauth/request${query}`);
  // Not signed in: `request` already opens the sign-in page, which comes back here.
  const away = asking.error instanceof ApiError && asking.error.status === 401;
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" component="main" sx={{ maxWidth: 560, mx: 'auto', p: { xs: 2, sm: 4 } }}>
        {(asking.loading || away) && <Loading />}
        {!asking.loading && !away && asking.error && <Refused error={asking.error} go={go} />}
        {asking.data && <Ask asking={asking.data} query={query} go={go} />}
      </Paper>
    </Box>
  );
}
