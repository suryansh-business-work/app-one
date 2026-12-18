import { Alert, Box, Button, Skeleton, Stack } from '@mui/material';
import { useState } from 'react';
import type { ReleaseView } from '../../../server/releases.ts';
import { useApi } from '../../api.ts';
import { BuildInfoCard } from './BuildInfoCard.tsx';
import { ReleaseActions } from './ReleaseActions.tsx';
import { ReleaseSettings } from './ReleaseSettings.tsx';
import { RunsList } from './RunsList.tsx';

export function ReleaseTab({ projectId, projectName }: Readonly<{ projectId: string; projectName: string }>) {
  const { data, error, reload, setData } = useApi<ReleaseView>(`/projects/${projectId}/release`);
  const [startedCount, setStartedCount] = useState(0);

  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={320} />;

  return (
    <Stack spacing={2.5}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
        <ReleaseSettings projectId={projectId} view={data} onSaved={setData} />
        <ReleaseActions projectId={projectId} projectName={projectName} view={data} onStarted={() => setStartedCount((n) => n + 1)} />
      </Box>
      {data.config && <RunsList projectId={projectId} refreshKey={startedCount} />}
      {data.config && <BuildInfoCard projectId={projectId} />}
    </Stack>
  );
}
