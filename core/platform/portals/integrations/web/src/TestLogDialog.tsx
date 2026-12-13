import { errorMessage, formatDateTime, orgApi, useApi } from '@dashapp/platform-ui';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { downloadJson } from './api.ts';
import type { Connection, TestEntry } from './types.ts';

/** The last 50 tests of one connection: what the provider said each time, how long it took, who ran it. */
export function TestLogDialog({ org, connection, onClose }: Readonly<{ org: string; connection: Connection; onClose: () => void }>) {
  const { data, error } = useApi<{ tests: TestEntry[] }>(`${orgApi(org)}/tests?connection=${encodeURIComponent(connection.id)}&limit=50`);
  const tests = data?.tests ?? [];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Test log · {connection.name}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        {!data && !error && (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
            <CircularProgress size={22} />
          </Box>
        )}
        {data && tests.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            Not tested yet.
          </Typography>
        )}
        <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
          {tests.map((t) => (
            <Box key={t.id} sx={{ py: 0.75 }}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                <Chip size="small" label={t.values.result === 'passed' ? 'Passed' : 'Failed'} color={t.values.result === 'passed' ? 'success' : 'error'} variant="outlined" sx={{ height: 20 }} />
                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(t.createdAt)} · {t.values.durationMs} ms · {t.values.testedBy}
                </Typography>
              </Stack>
              <Typography variant="body2" sx={{ mt: 0.25, overflowWrap: 'anywhere' }}>
                {t.values.message}
              </Typography>
            </Box>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => downloadJson(`test-log-${connection.id}.json`, tests)} disabled={tests.length === 0}>
          Download
        </Button>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
