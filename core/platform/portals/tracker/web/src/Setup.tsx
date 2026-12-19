/** The first steps of a new organization: settings, consent text, people, app. They go away when they are done or hidden. */
import { Card, errorMessage, FormDialog, notifyError, sectionPath, t, tn, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import CheckCircle from '@mui/icons-material/CheckCircleOutlined';
import RadioButtonUnchecked from '@mui/icons-material/RadioButtonUnchecked';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, setupStep, type Setup as Steps } from './api.ts';
import { ConsentWords } from './Consent.tsx';

type Step = { title: string; text: string; action: ReactNode };

function ReadConsent({ steps, onClose, onDone }: Readonly<{ steps: Steps; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(y.object(), { defaultValues: {}, onSubmit: async () => { await setupStep(org.slug, { consent: steps.consent.version }); onDone(); } });
  return (
    <FormDialog title={t('What your people will read')} submitLabel={t('This is right')} form={form} onClose={onClose}>
      <ConsentWords consent={steps.consent} />
    </FormDialog>
  );
}

export function SetupSteps() {
  const { org } = usePortal();
  const state = useApi<Steps>(api(org.slug, 'setup'));
  const [reading, setReading] = useState(false);
  const steps = state.data;
  const left = steps?.steps.filter((s) => !s.done).length ?? 0;
  if (!steps || steps.hidden || left === 0) return null;

  const hide = async () => {
    try {
      await setupStep(org.slug, { hidden: true });
      state.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const go = (section: string, label: string) => <Button component={Link} to={sectionPath(org.slug, section)} variant="outlined" color="inherit">{label}</Button>;
  const all: Record<string, Step> = {
    settings: {
      title: t('Look at the settings'), action: go('settings', t('Open settings')),
      text: t('Screenshots, idle time, working hours, billing, how long things are kept, and your own login page. You start with little: one screenshot in ten minutes, no camera, no places, no window titles. Save once, also when you change nothing.'),
    },
    consent: {
      title: t('Read the consent text'), action: <Button variant="outlined" color="inherit" onClick={() => setReading(true)}>{t('Read it')}</Button>,
      text: t('Every person accepts it before anything is recorded. Your own words are in the settings; the facts come by themselves.'),
    },
    people: { title: t('Choose who tracks time'), action: go('people', t('Choose people')), text: t('Each person gets an email with the next steps. Choose who manages their time too.') },
    app: {
      title: t('Connect the first computer'), action: go('downloads', t('Get the app')),
      text: steps.releases > 0 ? t('Install the app and sign in with your organization’s own login page.') : t('The app will be ready to download soon.'),
    },
  };
  return (
    <Card title={t('Set up the Time Tracker for {{org}}', { org: org.name })} action={<Button color="inherit" onClick={() => void hide()}>{t('Hide')}</Button>}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{tn(left, '{{count}} step left.', '{{count}} steps left.')}</Typography>
      <Box component="ol" aria-label={t('Steps')} sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 2 }}>
        {steps.steps.map(({ id, done }) => {
          const step = all[id]!;
          return (
            <Stack key={id} component="li" direction={{ sm: 'row' }} useFlexGap sx={{ gap: 1.5, alignItems: { sm: 'center' } }}>
              {done ? <CheckCircle color="success" titleAccess={t('Done')} /> : <RadioButtonUnchecked color="disabled" titleAccess={t('To do')} />}
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography variant="h3">{step.title}</Typography>
                {!done && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: '75ch' }}>{step.text}</Typography>}
              </Box>
              {!done && <Box sx={{ flexShrink: 0 }}>{step.action}</Box>}
            </Stack>
          );
        })}
      </Box>
      {reading && <ReadConsent steps={steps} onClose={() => setReading(false)} onDone={() => { setReading(false); state.reload(); }} />}
    </Card>
  );
}
