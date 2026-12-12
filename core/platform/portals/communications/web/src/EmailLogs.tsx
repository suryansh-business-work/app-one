/**
 * Email logs: every email message, by status, with its rendered HTML, the values it was filled with, and a way to
 * queue a failed or skipped one again (Integrations then sends it).
 */
import { KeyValues, LogView, SectionHeader, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { str, updateRecord, varsOf } from './api.ts';
import { statusTone } from './common.tsx';

/** Only what did not go out can go again; a skip for an opt-out stays a skip unless the person opted back in. */
export const canRetry = (r: PortalRecord) => r.values.status === 'failed' || r.values.status === 'skipped';

function Detail({ org, record, onRetried }: Readonly<{ org: string; record: PortalRecord; onRetried: () => void }>) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const vars = Object.entries(varsOf(record.values.variables));
  const body = str(record.values.body);
  const retry = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await updateRecord(org, 'messages', record, { status: 'queued', error: '' });
      setDone(true);
      onRetried();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'It could not be queued');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1.5}>
      {canRetry(record) && !done && (
        <Button variant="outlined" onClick={() => void retry()} disabled={busy || !body}>
          {busy ? 'Queuing…' : 'Queue again'}
        </Button>
      )}
      {canRetry(record) && !body && <Typography variant="caption" color="text.secondary">Nothing was rendered for this one, so there is nothing to send again.</Typography>}
      {done && <Alert severity="success">Queued again; Integrations sends it now.</Alert>}
      {problem && <Alert severity="error">{problem}</Alert>}
      {vars.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.5 }}>Variables</Typography>
          <KeyValues items={vars.map(([k, v]) => [k, v])} />
        </Box>
      )}
      {body && (
        <Box>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.5 }}>Email preview</Typography>
          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box component="iframe" title="Email preview" sandbox="" srcDoc={body} sx={{ border: 0, width: '100%', height: 360, bgcolor: '#fff' }} />
          </Paper>
        </Box>
      )}
    </Stack>
  );
}

export function EmailLogs({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'messages')!;
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every email the organization sent or tried to send: what was skipped and why, what failed and the provider's reason." />
      <LogView
        module={module}
        pinned={{ channel: 'email' }}
        tabs={{ field: 'status', options: ['queued', 'sent', 'delivered', 'skipped', 'failed'] }}
        filters={['category', 'origin']}
        columns={['recipient', 'subject', 'template', 'status', 'category', 'sentAt']}
        tone={statusTone}
        detailExtra={(r) => <Detail key={`${r.id}/${r.version}`} org={org.slug} record={r} onRetried={() => setReloadKey((k) => k + 1)} />}
        reloadKey={reloadKey}
        empty="No emails yet."
      />
    </Stack>
  );
}
