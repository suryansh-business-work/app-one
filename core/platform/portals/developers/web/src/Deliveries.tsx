/**
 * Webhook deliveries: every event that went out, how often it was tried, what the address answered and when it is tried
 * again. One that was given up can be sent again from its side panel.
 */
import { listQuery, LogView, moduleApi, notifySuccess, SectionHeader, useApi, usePortal, withQuery, type PortalRecord, type RecordPage, type Tone } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { retryDelivery, str } from './api.ts';
import { tried, useManager, useModule } from './common.tsx';

const TONES: Record<string, Tone> = { pending: 'info', retrying: 'warn', delivered: 'good', dead: 'bad' };
const tone = (_field: string, value: string): Tone | undefined => TONES[value];

export function Deliveries({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const module = useModule('webhook-deliveries');
  const [params, setParams] = useSearchParams();
  const webhook = params.get('webhook') ?? '';
  const hooks = useApi<RecordPage>(withQuery(moduleApi(org.slug, 'webhooks'), listQuery({ sort: { field: 'name', dir: 'asc' }, page: 1, pageSize: 100 })));
  const [again, setAgain] = useState<string[]>([]);
  const names = hooks.data?.items ?? [];

  const retry = (id: string) => tried(async () => {
    await retryDelivery(org.slug, id);
    setAgain((ids) => [...ids, id]);
    notifySuccess('It goes out again within seconds.');
  });
  const extra = (r: PortalRecord) => {
    if (!manager || r.values.status !== 'dead') return null;
    if (again.includes(r.id)) return <Typography variant="body2">It is in line again. Look at the list in a moment to see how it went.</Typography>;
    return <Button variant="contained" color="inherit" onClick={() => void retry(r.id)} sx={{ alignSelf: 'flex-start' }}>Send it again</Button>;
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What was sent to your webhooks. A failure is tried 8 times over about two hours; then it waits here until you send it again." />
      <LogView
        key={webhook}
        module={module}
        pinned={webhook ? { webhook } : {}}
        tabs={{ field: 'status' }}
        columns={['summary', 'webhook', 'status', 'attempts', 'statusCode', 'lastAttemptAt', 'nextAttemptAt']}
        tone={tone}
        detailExtra={extra}
        reloadKey={again.length}
        actions={(
          <TextField
            select size="small" label="Webhook" value={names.some((h) => h.id === webhook) ? webhook : ''} sx={{ minWidth: 180 }}
            onChange={(e) => setParams(e.target.value ? { webhook: e.target.value } : {}, { replace: true })}
          >
            <MenuItem value="">Any</MenuItem>
            {names.map((h) => <MenuItem key={h.id} value={h.id}>{str(h.values.name)}</MenuItem>)}
          </TextField>
        )}
        empty="Nothing was sent yet."
      />
    </Stack>
  );
}
