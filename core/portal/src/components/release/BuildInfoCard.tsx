import Refresh from '@mui/icons-material/Refresh';
import { Alert, Box, Card, CardContent, Chip, IconButton, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import type { BuildInfo } from '../../../server/releases.ts';
import { useApi } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';

const humanize = (value: string) => value.toLowerCase().replaceAll('_', ' ');

function IosSection({ ios }: Readonly<{ ios: BuildInfo['ios'] }>) {
  if (ios.data === null) return <Alert severity="warning">{ios.error}</Alert>;
  if (!ios.data.app) return <Alert severity="info">No App Store Connect app uses this bundle ID yet. Create the app record in App Store Connect first.</Alert>;
  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
        {ios.data.versions.map((version) => <Chip key={version.version} size="small" variant="outlined" label={`${version.version} · ${humanize(version.state)}`} />)}
      </Stack>
      <Table>
        <TableHead><TableRow><TableCell>Version</TableCell><TableCell>Build</TableCell><TableCell>Processing</TableCell><TableCell>Uploaded</TableCell></TableRow></TableHead>
        <TableBody>
          {ios.data.builds.length === 0 && <TableRow><TableCell colSpan={4}>No builds uploaded yet.</TableCell></TableRow>}
          {ios.data.builds.map((build) => (
            <TableRow key={`${build.version}-${build.buildNumber}`}>
              <TableCell>{build.version}</TableCell>
              <TableCell>{build.buildNumber}{build.expired ? ' (expired)' : ''}</TableCell>
              <TableCell>{humanize(build.state)}</TableCell>
              <TableCell>{build.uploadedAt ? formatDateTime(new Date(build.uploadedAt)) : ''}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Stack>
  );
}

function AndroidSection({ android }: Readonly<{ android: BuildInfo['android'] }>) {
  if (android.data === null) return <Alert severity="warning">{android.error}</Alert>;
  if (!android.data.tracks) return <Alert severity="info">No Play Console app uses this package yet. Create the app in Play Console and upload the first build manually, as Google requires.</Alert>;
  return (
    <Table>
      <TableHead><TableRow><TableCell>Track</TableCell><TableCell>Release</TableCell><TableCell>Version codes</TableCell><TableCell>Status</TableCell></TableRow></TableHead>
      <TableBody>
        {android.data.tracks.flatMap((track) => (track.releases.length ? track.releases : [{ name: '—', versionCodes: [], status: 'empty', userFraction: null }]).map((release, index) => (
          <TableRow key={`${track.track}-${index}`}>
            <TableCell>{track.track}</TableCell>
            <TableCell>{release.name || '—'}</TableCell>
            <TableCell>{release.versionCodes.join(', ') || '—'}</TableCell>
            <TableCell>{release.status}{release.userFraction ? ` · ${Math.round(release.userFraction * 100)}%` : ''}</TableCell>
          </TableRow>
        )))}
      </TableBody>
    </Table>
  );
}

/** Live build and track status from App Store Connect and Google Play. */
export function BuildInfoCard({ projectId }: Readonly<{ projectId: string }>) {
  const { data, error, loading, reload } = useApi<BuildInfo>(`/projects/${projectId}/builds`);
  return (
    <Card>
      <CardContent>
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
          <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Store builds</Typography>
          <Tooltip title="Refresh"><IconButton onClick={() => void reload()} disabled={loading} aria-label="Refresh store builds"><Refresh fontSize="small" /></IconButton></Tooltip>
        </Stack>
        {error && <Alert severity="warning">{error}</Alert>}
        {!data && !error && <Skeleton variant="rounded" height={160} />}
        {data && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
            <Box><Typography variant="subtitle2" sx={{ mb: 0.5 }}>iOS · App Store Connect / TestFlight</Typography><IosSection ios={data.ios} /></Box>
            <Box><Typography variant="subtitle2" sx={{ mb: 0.5 }}>Android · Google Play tracks</Typography><AndroidSection android={data.android} /></Box>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
