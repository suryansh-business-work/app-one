import { Alert, Box, LinearProgress, Paper, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import type { JobSummary, LogLine } from '../../api.ts';
import { formatTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';

const LOG_COLOR: Record<LogLine['kind'], string> = {
  info: 'text.secondary',
  text: 'text.primary',
  tool: 'primary.main',
  error: 'error.main',
  result: 'success.main',
};

/** Streams a create-app run's log over server-sent events and reports status changes. */
export function RunLog({ id, onStatus }: Readonly<{ id: string; onStatus: (job: JobSummary) => void }>) {
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  useEffect(() => {
    setLogs([]);
    const source = new EventSource(`/api/jobs/${id}/events`);
    source.addEventListener('status', (event) => {
      const job = JSON.parse((event as MessageEvent<string>).data) as JobSummary;
      setRunning(job.status === 'running');
      statusRef.current(job);
      if (job.status !== 'running') source.close();
    });
    source.addEventListener('log', (event) => {
      setLogs((current) => [...current, JSON.parse((event as MessageEvent<string>).data) as LogLine]);
    });
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) setError('Lost connection to the portal. Reload the page.');
    };
    return () => source.close();
  }, [id]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: 'end' });
  }, [logs.length]);

  return (
    <Box>
      {running && <LinearProgress aria-label="Create-app run in progress" sx={{ mb: 1 }} />}
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      <Paper variant="outlined" sx={{ p: 2, maxHeight: 'calc(100vh - 280px)', minHeight: 220, overflowY: 'auto' }} role="log" aria-live="polite">
        {logs.length === 0 && <Typography color="text.secondary">Waiting for output…</Typography>}
        {logs.map((line, index) => (
          <Box key={`${line.t}-${index}`} sx={{ display: 'flex', gap: 2, fontFamily: monoFont, fontSize: 13, py: 0.25 }}>
            <Box component="span" sx={{ color: 'text.disabled', flexShrink: 0 }}>{formatTime(line.t)}</Box>
            <Box component="span" sx={{ color: LOG_COLOR[line.kind], whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {line.kind === 'tool' ? `▸ ${line.text}` : line.text}
            </Box>
          </Box>
        ))}
        <div ref={logEnd} />
      </Paper>
    </Box>
  );
}
