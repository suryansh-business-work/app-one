/**
 * The public survey page (`/s/:token`, no sign-in): the organization's logo and name, the survey as a stepper (one
 * step per section; text, long text, single and multiple choice; "Please answer <label>"; Back / Next / Submit) and
 * a thank-you state. An unknown or revoked link says "This survey link is invalid or has been revoked."; an answered
 * one says it was already submitted.
 */
import { ColorModeProvider, errorMessage, request, SurveyStepper, type SurveyAnswers, type SurveySection } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import type { StepperSection } from '../detail/tabsApi.ts';

type Page = { kind: string; org: { name: string; logo: string | null }; page: { title: string; description: string; sections: StepperSection[]; submitted: boolean } };
type State =
  | { at: 'loading' }
  | { at: 'invalid'; message: string; org?: Page['org'] }
  | { at: 'done'; org: Page['org']; title: string; already: boolean }
  | { at: 'open'; data: Page };

export const INVALID = 'This survey link is invalid or has been revoked.';

/** The token of a `/s/<token>` path, or null. */
export function surveyToken(pathname: string): string | null {
  const m = /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return m ? m[1]! : null;
}

const toSections = (list: StepperSection[]): SurveySection[] =>
  list.map((s) => ({ key: s.key, title: s.title, questions: s.questions.map((q) => ({ key: q.key, label: q.label, kind: q.kind, required: q.required, options: q.options, hint: q.hint ?? undefined })) }));

function Brand({ org }: Readonly<{ org: Page['org'] }>) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2 }}>
      {org.logo ? <Avatar src={org.logo} alt={org.name} variant="rounded" /> : <Avatar variant="rounded">{org.name.slice(0, 1).toUpperCase()}</Avatar>}
      <Typography variant="subtitle1" component="p">{org.name}</Typography>
    </Stack>
  );
}

export function PublicSurveyPage({ token }: Readonly<{ token: string }>) {
  const [state, setState] = useState<State>({ at: 'loading' });
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/api/t/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    request<Page>(path)
      .then((d) => {
        if (!live) return;
        if (d.page.submitted) setState({ at: 'done', org: d.org, title: d.page.title, already: true });
        else setState({ at: 'open', data: d });
      })
      .catch((e: unknown) => {
        if (!live) return;
        const body = (e as { body?: { status?: string; org?: Page['org'] } }).body;
        if (body?.status === 'used' && body.org) setState({ at: 'done', org: body.org, title: '', already: true });
        else setState({ at: 'invalid', message: INVALID, org: body?.org });
      });
    return () => { live = false; };
  }, [path]);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
      <Paper variant="outlined" sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, sm: 4 } }} component="main">
        {state.at === 'loading' && <Stack sx={{ alignItems: 'center', py: 6 }}><CircularProgress aria-label="Loading the survey" /></Stack>}
        {state.at === 'invalid' && (
          <>
            {state.org && <Brand org={state.org} />}
            <Alert severity="error">{state.message}</Alert>
          </>
        )}
        {state.at === 'done' && (
          <>
            <Brand org={state.org} />
            {state.title && <Typography variant="h5" component="h1" sx={{ mb: 1 }}>{state.title}</Typography>}
            <Alert severity="success">{state.already ? 'This survey has already been submitted. Thank you!' : 'Thank you! Your answers were sent.'}</Alert>
          </>
        )}
        {state.at === 'open' && (
          <>
            <Brand org={state.data.org} />
            <Typography variant="h5" component="h1">{state.data.page.title}</Typography>
            {state.data.page.description && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{state.data.page.description}</Typography>}
            <Box sx={{ mt: 3 }}>
              <SurveyStepper
                sections={toSections(state.data.page.sections)}
                answers={answers}
                onChange={setAnswers}
                disabled={busy}
                onSubmit={async (a) => {
                  setBusy(true);
                  setProblem(null);
                  try {
                    await request(path, { method: 'POST', body: { answers: a } });
                    setState({ at: 'done', org: state.data.org, title: state.data.page.title, already: false });
                  } catch (e) {
                    setProblem(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </Box>
            {problem && <Alert severity="error" sx={{ mt: 2 }}>{problem}</Alert>}
          </>
        )}
      </Paper>
    </Box>
  );
}

/** The page with the dashapp theme (light or dark, as the visitor's system prefers). */
export function PublicSurvey({ token }: Readonly<{ token: string }>) {
  return (
    <ColorModeProvider>
      <PublicSurveyPage token={token} />
    </ColorModeProvider>
  );
}
