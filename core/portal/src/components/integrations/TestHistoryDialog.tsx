import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import {
  Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { getDef } from '../../../server/catalog/index.ts';
import { useApi } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';
import { ENV_LABEL, type TestRunView } from './api.ts';
import { fileStamp, saveFile, saveJson, toCsv } from './download.ts';

type Props = Readonly<{ title: string; path: string; fileName: string; showIntegration?: boolean; onClose: () => void }>;

const COLUMNS = {
  When: (run: TestRunView) => new Date(run.at).toISOString(),
  Scope: (run: TestRunView) => (run.scope === 'app' ? `app ${run.scopeId}` : 'global'),
  Integration: (run: TestRunView) => run.integrationId,
  Environment: (run: TestRunView) => run.env,
  Result: (run: TestRunView) => run.level,
  Message: (run: TestRunView) => run.message,
  'Duration (ms)': (run: TestRunView) => run.ms,
  'Run by': (run: TestRunView) => run.by,
};

/** Connection test runs (kept 180 days), newest first, with CSV and JSON downloads. */
export function TestHistoryDialog({ title, path, fileName, showIntegration = false, onClose }: Props) {
  const { data, error } = useApi<TestRunView[]>(`${path}?limit=1000`);
  const runs = data ?? [];
  const name = `${fileName}-${fileStamp()}`;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="test-history-title">
      <DialogTitle id="test-history-title">{title}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error">{error}</Alert>}
        {!data && !error && <Skeleton variant="rounded" height={240} />}
        {data && runs.length === 0 && <Typography color="text.secondary">No connection tests in the last 180 days.</Typography>}
        {runs.length > 0 && (
          <TableContainer sx={{ maxHeight: 480 }}>
            <Table size="small" stickyHeader aria-label={title}>
              <TableHead>
                <TableRow>
                  <TableCell>When</TableCell>
                  {showIntegration && <TableCell>Integration</TableCell>}
                  <TableCell>Environment</TableCell>
                  <TableCell>Result</TableCell>
                  <TableCell>Message</TableCell>
                  <TableCell align="right">Time</TableCell>
                  <TableCell>Run by</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {runs.map((run) => (
                  <TableRow key={run.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(run.at)}</TableCell>
                    {showIntegration && <TableCell>{getDef(run.integrationId)?.name ?? run.integrationId}{run.scope === 'app' ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>app</Typography> : null}</TableCell>}
                    <TableCell>{ENV_LABEL[run.env]}</TableCell>
                    <TableCell><Chip size="small" color={run.level} label={run.level === 'success' ? 'Passed' : run.level === 'warning' ? 'Warning' : 'Failed'} /></TableCell>
                    <TableCell sx={{ minWidth: 260, wordBreak: 'break-word' }}>{run.message}</TableCell>
                    <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12, whiteSpace: 'nowrap' }}>{run.ms} ms</TableCell>
                    <TableCell sx={{ fontSize: 12.5 }}>{run.by}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </DialogContent>
      <DialogActions>
        <Button startIcon={<FileDownloadOutlined />} disabled={runs.length === 0} onClick={() => saveFile(`${name}.csv`, toCsv(runs, COLUMNS), 'text/csv')}>Download CSV</Button>
        <Button startIcon={<FileDownloadOutlined />} disabled={runs.length === 0} onClick={() => saveJson(`${name}.json`, runs)}>Download JSON</Button>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
