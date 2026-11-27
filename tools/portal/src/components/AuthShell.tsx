import { Alert, Box, Card, CardContent, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { accent } from '../theme.ts';
import { Brand } from './Brand.tsx';

/** Centered card layout for the sign-in and sign-up pages. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { state } = useAuth();
  const dbDown = state.status === 'signedOut' && state.db !== null && !state.db.connected;

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2,
        background: `radial-gradient(900px 500px at 15% 0%, ${accent.main}22, transparent 60%), radial-gradient(700px 500px at 100% 100%, ${accent.dark}1f, transparent 60%)`,
      }}
    >
      <Stack spacing={2} sx={{ width: '100%', maxWidth: 420 }}>
        <Box sx={{ display: 'flex', justifyContent: 'center' }}><Brand /></Box>
        <Card>
          <CardContent>
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>{title}</Typography>
            <Typography color="text.secondary" sx={{ mb: 2 }}>{subtitle}</Typography>
            {dbDown && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                The database is not connected. Run <code>npm run db:start</code> in <code>tools/portal</code>, then reload this page.
              </Alert>
            )}
            {children}
          </CardContent>
        </Card>
      </Stack>
    </Box>
  );
}
