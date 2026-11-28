import { Alert, Box, Button, Card, CardContent, Chip, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useState } from 'react';
import type { AppEnvSummary } from '../../../server/appEnv.ts';
import { api, useApi } from '../../api.ts';
import { monoFont } from '../../theme.ts';

type Status = { ok: boolean; message: string } | null;

/** What each environment receives from the app's enabled integrations, and how to deliver it. */
export function EnvironmentPanel({ projectId, refreshKey }: Readonly<{ projectId: string; refreshKey: string }>) {
  const { data, error, reload } = useApi<AppEnvSummary[]>(`/projects/${projectId}/env?k=${refreshKey}`);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);

  const run = async (label: string, action: () => Promise<string>) => {
    setBusy(true);
    setStatus(null);
    try {
      setStatus({ ok: true, message: await action() });
      void reload();
    } catch (err) {
      setStatus({ ok: false, message: `${label}: ${err instanceof Error ? err.message : 'failed'}` });
    } finally {
      setBusy(false);
    }
  };

  const write = (env: 'staging' | 'production') => run('Write .env', async () => {
    const result = await api<{ path: string; count: number; gitignoreUpdated: boolean }>(`/projects/${projectId}/env/${env}/write`, { method: 'POST' });
    return `Wrote ${result.count} variables to ${result.path}.${result.gitignoreUpdated ? ' Added .env* to .gitignore.' : ''}`;
  });
  const sync = () => run('Sync to GitHub', async () => {
    const results = await api<Array<{ environment: string; githubEnvironment: string; secrets: string[]; variables: string[] }>>(`/projects/${projectId}/env/sync-github`, { method: 'POST' });
    return results.map((r) => `${r.githubEnvironment}: ${r.secrets.length} secrets, ${r.variables.length} variables`).join(' · ');
  });

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3">Environments</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Built from the enabled integrations. Secrets go to GitHub environment secrets; other values to environment variables. Values marked public are also exported as EXPO_PUBLIC_* for the web and mobile apps.
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {!data && !error && <Skeleton variant="rounded" height={160} />}
        {data && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
            {data.map((env) => (
              <Box key={env.environment}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ textTransform: 'capitalize', flexGrow: 1 }}>{env.environment}</Typography>
                  <Chip size="small" variant="outlined" label={`${Object.keys(env.variables).length} variables · ${env.secretNames.length} secrets`} />
                </Stack>
                {env.missing.length > 0 && (
                  <Alert severity="warning" sx={{ mb: 1 }}>Missing: {env.missing.map((m) => `${m.integration} → ${m.field}`).join(', ')}</Alert>
                )}
                <Box sx={{ maxHeight: 220, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
                  <Table stickyHeader>
                    <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Value</TableCell></TableRow></TableHead>
                    <TableBody>
                      {Object.entries(env.variables).map(([name, value]) => (
                        <TableRow key={name}><TableCell sx={{ fontFamily: monoFont, fontSize: 12 }}>{name}</TableCell><TableCell sx={{ fontFamily: monoFont, fontSize: 12, wordBreak: 'break-all' }}>{value}</TableCell></TableRow>
                      ))}
                      {env.secretNames.map((name) => (
                        <TableRow key={name}><TableCell sx={{ fontFamily: monoFont, fontSize: 12 }}>{name}</TableCell><TableCell><Chip size="small" label="secret" /></TableCell></TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
                <Button sx={{ mt: 1 }} variant="outlined" disabled={busy} onClick={() => void write(env.environment)}>Write server/.env.{env.environment}</Button>
              </Box>
            ))}
          </Box>
        )}
        {status && <Alert severity={status.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{status.message}</Alert>}
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="contained" disabled={busy || !data} onClick={() => void sync()}>Sync to GitHub environments</Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
