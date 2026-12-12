import { Alert, Box, Card, CardContent, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { useAuth } from '../auth.tsx';
import { Brand } from './Brand.tsx';

/** Centered card layout for the sign-in and sign-up pages, with the dashapp.cloud logo on top. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { state } = useAuth();
  const dbDown = state.status === 'signedOut' && state.db !== null && !state.db.connected;

  return (
    <Box component="main" sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Stack spacing={2} sx={{ width: '100%', maxWidth: 400, minWidth: 0 }}>
        <Stack spacing={0.5} sx={{ alignItems: 'center' }}>
          <Brand />
          <Typography variant="caption" color="text.secondary">Super-admin</Typography>
        </Stack>
        <Card>
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Typography variant="h5" component="h1">{title}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{subtitle}</Typography>
            {dbDown && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                The database is not connected. Run <code>npm run db:start</code> in <code>core/portal</code>, then reload this page.
              </Alert>
            )}
            {children}
          </CardContent>
        </Card>
      </Stack>
    </Box>
  );
}
