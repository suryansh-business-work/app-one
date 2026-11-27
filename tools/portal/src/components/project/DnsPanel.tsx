import { Alert, Button, Card, CardContent, Chip, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useState } from 'react';
import type { Environment } from '../../../server/catalog/index.ts';
import type { DnsPlan } from '../../../server/dns.ts';
import { api } from '../../api.ts';
import { monoFont } from '../../theme.ts';

const ACTION_COLOR = { create: 'info', update: 'warning', unchanged: 'success' } as const;

/** Checks the app's DNS records in Cloudflare and applies missing or changed ones. Never deletes records. */
export function DnsPanel({ projectId, projectName }: Readonly<{ projectId: string; projectName: string }>) {
  const [env, setEnv] = useState<Environment>('staging');
  const [plan, setPlan] = useState<DnsPlan | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = plan?.records.filter((r) => r.action !== 'unchanged').length ?? 0;

  const call = async (apply: boolean) => {
    if (apply && env === 'production' && window.prompt(`Type ${projectName} to change production DNS`) !== projectName) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await api<DnsPlan & { applied?: number }>(`/projects/${projectId}/dns/${env}${apply ? '/apply' : ''}`, apply ? { method: 'POST' } : {});
      setPlan(result);
      if (apply) setStatus({ ok: true, message: `Applied ${result.applied ?? 0} change(s) in ${result.zone}. DNS can take a few minutes to propagate.` });
    } catch (error) {
      setPlan(null);
      setStatus({ ok: false, message: error instanceof Error ? error.message : 'DNS check failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, mb: 1 }}>
          <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>DNS</Typography>
          <ToggleButtonGroup exclusive size="small" value={env} onChange={(_, value: Environment | null) => { if (value) { setEnv(value); setPlan(null); } }}>
            <ToggleButton value="staging">Staging</ToggleButton>
            <ToggleButton value="production">Production</ToggleButton>
          </ToggleButtonGroup>
          <Button variant="outlined" onClick={() => void call(false)} disabled={busy}>Check records</Button>
          <Button variant="contained" onClick={() => void call(true)} disabled={busy || !plan || pending === 0}>Apply {pending || ''} change{pending === 1 ? '' : 's'}</Button>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          App and API hosts point at the server from the DNS integration, plus any additional records. Uses the app’s Cloudflare zone, or the global one.
        </Typography>
        {status && <Alert severity={status.ok ? 'success' : 'error'} sx={{ mb: 1.5 }}>{status.message}</Alert>}
        {plan && (
          <Table>
            <TableHead><TableRow><TableCell>Type</TableCell><TableCell>Name</TableCell><TableCell>Value</TableCell><TableCell>Proxy</TableCell><TableCell>Action</TableCell></TableRow></TableHead>
            <TableBody>
              {plan.records.map((record) => (
                <TableRow key={`${record.type}-${record.name}-${record.content}`}>
                  <TableCell>{record.type}</TableCell>
                  <TableCell sx={{ fontFamily: monoFont, fontSize: 12 }}>{record.name}</TableCell>
                  <TableCell sx={{ fontFamily: monoFont, fontSize: 12, wordBreak: 'break-all' }}>
                    {record.content}{record.current && record.action === 'update' ? ` (now ${record.current})` : ''}
                  </TableCell>
                  <TableCell>{record.proxied ? 'On' : 'Off'}</TableCell>
                  <TableCell><Chip size="small" variant="outlined" color={ACTION_COLOR[record.action]} label={record.action} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
