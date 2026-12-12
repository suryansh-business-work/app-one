import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import { PORTALS } from '../../../server/portals/registry.ts';
import { useApi } from '../../api.ts';
import type { DatabaseInfo } from './api.ts';
import { DatabaseCard } from './DatabaseCard.tsx';

/** Tech portal: every portal database of this app at a glance. Each portal's Settings can move its database. */
export function DatabasesSection({ projectId }: Readonly<{ projectId: string }>) {
  const { data, error, reload } = useApi<DatabaseInfo[]>(`/projects/${projectId}/databases`);
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        Each portal keeps its records in its own MongoDB database, so one portal's data never mixes with another's. Change a portal's server in its Settings.
      </Typography>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={240} />}
      {data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 2 }}>
          {data.map((info) => <DatabaseCard key={info.portalId} info={info} title={PORTALS.find((p) => p.id === info.portalId)?.name ?? info.portalId} />)}
        </Box>
      )}
    </Stack>
  );
}
