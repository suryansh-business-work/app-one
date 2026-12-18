/**
 * The public page behind "Unsubscribe" in an email (`/s/<token>`, no sign-in): the person sees which kinds of email
 * they get, switches any of them off or on, may say why, and saves.
 */
import { ColorModeProvider, errorMessage, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

type Choice = { category: string; label: string; about: string };
type Page = { kind: string; org: { name: string; logo: string | null }; page: { email: string; categories: Array<Choice & { subscribed: boolean }>; always: Choice[] } };
type Choices = Record<string, boolean>;

export const INVALID = 'This link is invalid or has run out. Use the link in a newer email.';
const REASONS: Array<[string, string]> = [['too-many', 'Too many emails'], ['not-relevant', 'Not relevant to me'], ['never-asked', 'I never asked for them'], ['privacy', 'Privacy'], ['other', 'Something else']];

/** The token of a `/s/<token>` path, or null. */
export function preferenceToken(pathname: string): string | null {
  const m = /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return m ? m[1]! : null;
}

const choicesOf = (p: Page): Choices => Object.fromEntries(p.page.categories.map((c) => [c.category, c.subscribed]));

export function PublicPreferencesPage({ token }: Readonly<{ token: string }>) {
  const path = `/api/t/${encodeURIComponent(token)}`;
  const [data, setData] = useState<Page | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [saved, setSaved] = useState<Choices>({});
  const [choices, setChoices] = useState<Choices>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    request<Page>(path).then(
      (d) => { if (live) { setData(d); setSaved(choicesOf(d)); setChoices(choicesOf(d)); } },
      () => { if (live) setInvalid(true); },
    );
    return () => { live = false; };
  }, [path]);

  const change = (next: Choices) => { setChoices(next); setDone(false); };
  const keys = Object.keys(choices);
  const dirty = keys.some((k) => choices[k] !== saved[k]);
  const leaving = keys.some((k) => saved[k] && !choices[k]);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await request(path, { method: 'POST', body: { choices, reason: leaving ? reason : '' } });
      setSaved(choices);
      setReason('');
      setDone(true);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" sx={{ maxWidth: 560, mx: 'auto', p: { xs: 2, sm: 4 } }} component="main">
        {!data && !invalid && <Stack sx={{ alignItems: 'center', py: 6 }}><CircularProgress aria-label="Loading your preferences" /></Stack>}
        {invalid && <Alert severity="error">{INVALID}</Alert>}
        {data && (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              {data.org.logo ? <Avatar src={data.org.logo} alt={data.org.name} variant="rounded" /> : <Avatar variant="rounded">{data.org.name.slice(0, 1).toUpperCase()}</Avatar>}
              <Typography variant="subtitle1" component="p">{data.org.name}</Typography>
            </Stack>
            <Box>
              <Typography variant="h5" component="h1">Your email preferences</Typography>
              <Typography variant="body2" color="text.secondary">Choose what {data.org.name} may send to {data.page.email}.</Typography>
            </Box>
            {data.page.categories.map((c) => (
              <Box key={c.category}>
                <FormControlLabel control={<Switch checked={choices[c.category] === true} onChange={(e) => change({ ...choices, [c.category]: e.target.checked })} />} label={c.label} />
                <Typography variant="caption" color="text.secondary" component="div">{c.about}</Typography>
              </Box>
            ))}
            <Button variant="outlined" onClick={() => change(Object.fromEntries(keys.map((k) => [k, false])))} disabled={keys.every((k) => !choices[k])} sx={{ alignSelf: 'flex-start' }}>Switch everything off</Button>
            {leaving && (
              <TextField select label="Why? (you need not say)" value={reason} onChange={(e) => setReason(e.target.value)}>
                <MenuItem value="">I would rather not say</MenuItem>
                {REASONS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
              </TextField>
            )}
            {problem && <Alert severity="error">{problem}</Alert>}
            {done && <Alert severity="success">Your choice is saved.</Alert>}
            <Button variant="contained" onClick={() => void save()} disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</Button>
            {data.page.always.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                You always get: {data.page.always.map((c) => c.label).join(', ')}. These are about your account and cannot be switched off.
              </Typography>
            )}
          </Stack>
        )}
      </Paper>
    </Box>
  );
}

/** The page with the dashapp theme (light or dark, as the visitor's system prefers). */
export function PublicPreferences({ token }: Readonly<{ token: string }>) {
  return (
    <ColorModeProvider>
      <PublicPreferencesPage token={token} />
    </ColorModeProvider>
  );
}
