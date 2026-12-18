/** One test over its newest runs, in a drawer: when it failed, with which message, and the bug it has. */
import { DetailDrawer, Empty, formatDateTime, Loading, orgApi, Problem, useApi, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { duration, type HistoryAnswer } from './api.ts';
import { BugChip, Chip, Rows, To, useLink } from './common.tsx';

export function HistoryDrawer({ project, test, name, onClose }: Readonly<{ project: string; test: string; name: string; onClose: () => void }>) {
  const { org } = usePortal();
  const link = useLink();
  const { data, error, reload } = useApi<HistoryAnswer>(`${orgApi(org.slug)}/history/${encodeURIComponent(test)}?project=${encodeURIComponent(project)}`);
  return (
    <DetailDrawer open onClose={onClose} title={name} subtitle={data?.suite} width="md">
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <Stack spacing={1.5}>
          {data.file && <Typography variant="body2" color="text.secondary">{data.file}</Typography>}
          {data.bug && <div>Bug: <BugChip bug={data.bug} /></div>}
          {data.results.length === 0 ? <Empty>No results are kept for this test.</Empty> : (
            <Rows label="Results" heads={['Result', 'Run', 'Took', 'Message', 'When']}>
              {data.results.map((r) => (
                <TableRow key={r.run.id}>
                  <TableCell><Chip value={r.status} />{r.flaky && <Typography variant="caption" component="div">On a retry</Typography>}</TableCell>
                  <TableCell><To href={link('runs', { run: r.run.id })}>{r.run.title}</To></TableCell>
                  <TableCell>{duration(r.durationMs)}</TableCell>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>{r.message}</TableCell>
                  <TableCell>{formatDateTime(r.at)}</TableCell>
                </TableRow>
              ))}
            </Rows>
          )}
        </Stack>
      )}
    </DetailDrawer>
  );
}
