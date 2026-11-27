import { Alert, Box, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import type { Environment } from '../../../server/catalog/index.ts';
import type { Domains, WizardState } from './wizardState.ts';

type Props = Readonly<{ state: WizardState; update: (changes: Partial<WizardState>) => void; rootDomains: Record<Environment, string> }>;

export function StepDomains({ state, update, rootDomains }: Props) {
  const setDomain = (env: Environment, key: keyof Domains, value: string) => {
    update({ domainsTouched: true, domains: { ...state.domains, [env]: { ...state.domains[env], [key]: value.trim().toLowerCase() } } });
  };
  const hasRoot = rootDomains.staging || rootDomains.production;

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Each environment gets its own web and API host. Single-level names stay inside Cloudflare’s free certificate for *.your-domain. You can change these later in the app’s DNS integration.
      </Typography>
      {!hasRoot && <Alert severity="info">Set a root domain in <Link to="/integrations">Integrations → DNS configuration</Link> to get suggestions, or type the hosts. Leave blank to skip DNS for now.</Alert>}
      {(['staging', 'production'] as const).map((env) => (
        <Box key={env}>
          <Typography variant="subtitle2" sx={{ textTransform: 'capitalize', mb: 1 }}>{env}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            <TextField label="App domain" value={state.domains[env].appDomain} onChange={(event) => setDomain(env, 'appDomain', event.target.value)} placeholder={`app.${rootDomains[env] || 'example.com'}`} />
            <TextField label="API domain" value={state.domains[env].apiDomain} onChange={(event) => setDomain(env, 'apiDomain', event.target.value)} placeholder={`api.${rootDomains[env] || 'example.com'}`} />
          </Box>
        </Box>
      ))}
    </Stack>
  );
}
