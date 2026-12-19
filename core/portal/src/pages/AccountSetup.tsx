import { Alert, Button, Container, Stack, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import type { RuleFor } from '../../server/account/orgSecurity.ts';
import { safeNext, useAuth } from '../auth.tsx';
import { Brand } from '../components/Brand.tsx';
import { TwoFactorCard } from '../components/security/TwoFactorCard.tsx';

/** The only page that opens while an organization waits for this person's second step. */
export function AccountSetupPage({ setup }: Readonly<{ setup: RuleFor }>) {
  const { refresh, signOut } = useAuth();
  const [params] = useSearchParams();
  const done = () => {
    const target = safeNext(params.get('next'));
    if (target?.kind === 'server') window.location.assign(target.to);
    else void refresh();
  };
  const names = setup.orgs.join(', ');
  return (
    <Container component="main" maxWidth="sm" sx={{ py: { xs: 3, md: 6 } }}>
      <Stack spacing={3}>
        <Brand />
        <Typography variant="h4" component="h1">Make your account safer</Typography>
        <Typography color="text.secondary">
          {names} {setup.orgs.length === 1 ? 'asks' : 'ask'} everyone for {setup.rule === 'app' ? 'an authenticator app' : 'a second step'} when they sign in. Set it up once, then everything opens.
        </Typography>
        <TwoFactorCard onChanged={done} />
        <Alert severity="info" action={<Button onClick={() => void signOut()}>Sign out</Button>}>Not now? You can come back to this later.</Alert>
      </Stack>
    </Container>
  );
}
