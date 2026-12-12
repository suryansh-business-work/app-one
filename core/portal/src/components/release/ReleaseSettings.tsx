import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { releaseConfigSchema, type ReleaseConfigInput } from '../../../server/integrationSchemas.ts';
import type { ReleaseView } from '../../../server/releases.ts';
import { api, ApiError } from '../../api.ts';
import { SlackChannelField } from '../SlackChannelField.tsx';

type Props = Readonly<{ projectId: string; view: ReleaseView; onSaved: (view: ReleaseView) => void }>;

/** Per-app identifiers, repository and Slack channel. Credentials stay global in Integrations. */
export function ReleaseSettings({ projectId, view, onSaved }: Props) {
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const { register, control, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<ReleaseConfigInput>({
    resolver: zodResolver(releaseConfigSchema),
    values: view.config ?? view.defaults,
  });

  const save = handleSubmit(async (values) => {
    setStatus(null);
    try {
      onSaved(await api<ReleaseView>(`/projects/${projectId}/release`, { method: 'PUT', body: values }));
      setStatus({ ok: true, message: 'Release settings saved.' });
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        for (const [field, message] of Object.entries(error.fields)) setError(field as keyof ReleaseConfigInput, { message });
      } else setStatus({ ok: false, message: error instanceof Error ? error.message : 'Save failed' });
    }
  });

  const sync = async () => {
    setSyncing(true);
    setStatus(null);
    try {
      const result = await api<{ secrets: string[]; variables: string[] }>(`/projects/${projectId}/release/sync-secrets`, { method: 'POST' });
      setStatus({ ok: true, message: `Synced to GitHub. Secrets: ${result.secrets.join(', ')}. Variables: ${result.variables.join(', ')}.` });
    } catch (error) {
      setStatus({ ok: false, message: error instanceof Error ? error.message : 'Sync failed' });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3">App settings</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          This app's own identifiers. Builds and uploads use the shared accounts in Integrations.
        </Typography>
        <form onSubmit={(event) => void save(event)} noValidate>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            <TextField label="iOS bundle ID" {...register('iosBundleId')} error={!!errors.iosBundleId} helperText={errors.iosBundleId?.message ?? 'Must match the App Store Connect app.'} />
            <TextField label="Android package" {...register('androidPackage')} error={!!errors.androidPackage} helperText={errors.androidPackage?.message ?? 'Must match the Play Console app.'} />
            <TextField label="GitHub repository" {...register('githubRepo')} error={!!errors.githubRepo} helperText={errors.githubRepo?.message ?? 'The shared repository (owner/repository) that holds every app in apps/.'} />
            <TextField label="Release branch" {...register('branch')} error={!!errors.branch} helperText={errors.branch?.message ?? 'The portal commits the app here; pushes run CI and test builds.'} />
            <Box sx={{ gridColumn: '1 / -1' }}>
              <Controller name="slackChannelId" control={control} render={({ field }) => (
                <SlackChannelField value={field.value} onChange={field.onChange} error={errors.slackChannelId?.message} />
              )} />
            </Box>
          </Box>
          {status && <Alert severity={status.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{status.message}</Alert>}
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button type="submit" variant="contained" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save settings'}</Button>
            <Button variant="outlined" onClick={() => void sync()} disabled={!view.config || syncing}>{syncing ? 'Syncing…' : 'Sync secrets to GitHub'}</Button>
          </Stack>
        </form>
      </CardContent>
    </Card>
  );
}
