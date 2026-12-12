import { Alert, Box, Button, Card, CardContent, Skeleton, Stack, Step, StepLabel, Stepper, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { catalogFor, type Environment } from '../../server/catalog/index.ts';
import type { IntegrationState } from '../../server/integrations.ts';
import { api, toSlug, useApi, type JobSummary, type Overview, type Settings } from '../api.ts';
import { StepBasics } from '../components/create/StepBasics.tsx';
import { StepDomains } from '../components/create/StepDomains.tsx';
import { StepIntegrations } from '../components/create/StepIntegrations.tsx';
import { StepReview } from '../components/create/StepReview.tsx';
import { suggestDomains, type WizardState } from '../components/create/wizardState.ts';

const STEPS = ['Basics', 'Domains', 'Integrations', 'Review'];
const REQUIRED = catalogFor('app').filter((def) => def.requiredBy).map((def) => def.id);

/** Create-app wizard: everything the new app needs is chosen here and saved with the project. */
export function CreateAppPage() {
  const navigate = useNavigate();
  const overview = useApi<Overview>('/overview');
  const settings = useApi<Settings>('/settings');
  const globals = useApi<IntegrationState[]>('/integrations');
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<WizardState>({
    name: '', prompt: '', agent: 'claude', slackChannelId: '', domainsTouched: false, integrations: [...REQUIRED, 'dns'],
    domains: suggestDomains('', ''),
  });
  const update = (changes: Partial<WizardState>) => setState((current) => ({ ...current, ...changes }));

  const rootDomains = useMemo<Record<Environment, string>>(() => {
    const dns = globals.data?.find((s) => s.id === 'dns');
    return { staging: dns?.envs.staging?.values.rootDomain ?? '', production: dns?.envs.production?.values.rootDomain ?? '' };
  }, [globals.data]);

  useEffect(() => {
    if (settings.data) update({ agent: settings.data.defaultAgent });
  }, [settings.data]);

  // Pre-select services that are enabled globally, once the global settings load.
  useEffect(() => {
    if (!globals.data) return;
    const enabled = globals.data.filter((s) => s.enabled).map((s) => s.id).filter((id) => catalogFor('app').some((d) => d.id === id));
    setState((current) => ({ ...current, integrations: [...new Set([...current.integrations, ...enabled])] }));
  }, [globals.data]);

  // Keep domain suggestions in step with the name until the user edits them.
  useEffect(() => {
    if (state.domainsTouched) return;
    const slug = toSlug(state.name);
    const staging = suggestDomains(slug, rootDomains.staging).staging;
    const production = suggestDomains(slug, rootDomains.production).production;
    setState((current) => ({ ...current, domains: { staging, production } }));
  }, [state.name, state.domainsTouched, rootDomains]);

  const loadError = overview.error ?? settings.error ?? globals.error;
  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!overview.data || !settings.data || !globals.data) return <Skeleton variant="rounded" height={420} />;

  const agentStatus = overview.data.agents[state.agent];
  const canContinue = step === 0 ? toSlug(state.name) !== '' && state.prompt.trim().length >= 10 && !!agentStatus.binary && agentStatus.skillLinked : true;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const hasDomains = (['staging', 'production'] as const).some((env) => state.domains[env].appDomain || state.domains[env].apiDomain);
      const job = await api<JobSummary>('/jobs', {
        method: 'POST',
        body: { displayName: state.name, prompt: state.prompt, agent: state.agent, slackChannelId: state.slackChannelId, integrations: state.integrations, domains: hasDomains ? state.domains : undefined },
      });
      void navigate(`/projects/${job.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start create-app');
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 960 }}>
      <Box>
        <Typography variant="h4" component="h2">Create app</Typography>
        <Typography variant="body2" color="text.secondary">Describe the app and the agent plans and builds it in apps/ against the standards: website, mobile app, server and marketing, with staging and production environments and the services you choose. It is then committed and pushed, and CI sends test builds to Google Play internal testing and TestFlight.</Typography>
      </Box>
      <Stepper activeStep={step} alternativeLabel>{STEPS.map((label) => <Step key={label}><StepLabel>{label}</StepLabel></Step>)}</Stepper>
      <Card>
        <CardContent>
          {step === 0 && <StepBasics state={state} update={update} overview={overview.data} settings={settings.data} />}
          {step === 1 && <StepDomains state={state} update={update} rootDomains={rootDomains} />}
          {step === 2 && <StepIntegrations state={state} update={update} globalStates={globals.data} />}
          {step === 3 && <StepReview state={state} appsDir={overview.data.appsDir} requiredIds={REQUIRED} autoPublish={settings.data.autoPublish} />}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button onClick={() => setStep(step - 1)} disabled={step === 0 || busy}>Back</Button>
            <Box sx={{ flexGrow: 1 }} />
            {step < STEPS.length - 1 ? (
              <Button variant="contained" onClick={() => setStep(step + 1)} disabled={!canContinue}>Continue</Button>
            ) : (
              <Button variant="contained" onClick={() => void submit()} disabled={busy}>{busy ? 'Starting…' : 'Create app'}</Button>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
