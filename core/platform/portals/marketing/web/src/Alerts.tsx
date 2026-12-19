/** Alerts: what happened in the last days that somebody should know about, each with the page to deal with it. */
import { Card, formatDateTime, orgApi, request, sectionPath, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Loading, Problem, useRun } from './common.tsx';

type Alert = { id: string; kind: string; title: string; detail: string; at: string; section: string; query: string; new: boolean };
export type AlertsAnswer = { items: Alert[]; new: number; days: number; kinds: Array<{ id: string; label: string; on: boolean }> };

const NAMES: Record<string, string> = {
  'post-failed': 'Not published', 'post-published': 'Published', approval: 'Needs your approval', account: 'Account problem', 'campaign-failed': 'Campaign failed',
  inbox: 'New message', 'web-lead': 'New lead', task: 'Task due', 'run-failed': 'Automation failed',
};
const BAD = new Set(['post-failed', 'account', 'campaign-failed', 'run-failed']);

export function Alerts({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const path = `${orgApi(org.slug)}/alerts`;
  const alerts = useApi<AlertsAnswer>(path);
  const [kind, setKind] = useState('');
  const [busy, run] = useRun();
  const a = alerts.data;
  if (!a) return <Stack spacing={2}><SectionHeader title={title} />{alerts.error ? <Problem error={alerts.error} retry={alerts.reload} /> : <Loading />}</Stack>;

  const put = async (body: { seenAt?: string; off?: string[] }) => {
    await run(() => request(path, { method: 'PUT', body }));
    alerts.reload();
  };
  const toggle = (id: string, on: boolean) => put({ off: a.kinds.filter((k) => (k.id === id ? !on : !k.on)).map((k) => k.id) });
  const shown = a.items.filter((i) => !kind || i.kind === kind);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={`What happened in the last ${a.days} days that needs somebody. ${a.new === 0 ? 'You have seen everything.' : `${a.new} new.`}`}
        actions={<Button variant="contained" disabled={busy || a.new === 0} onClick={() => void put({ seenAt: a.items[0]!.at })}>Mark all as seen</Button>}
      />
      <TextField select size="small" label="Show" value={kind} onChange={(e) => setKind(e.target.value)} sx={{ maxWidth: 320 }}>
        <MenuItem value="">Everything</MenuItem>
        {a.kinds.map((k) => <MenuItem key={k.id} value={k.id}>{k.label}</MenuItem>)}
      </TextField>
      <Card>
        {shown.length === 0 && <Empty>Nothing here. New alerts appear by themselves.</Empty>}
        <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {shown.map((i) => (
            <Box key={i.id} component="li" sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusChip label={NAMES[i.kind]!} tone={BAD.has(i.kind) ? 'bad' : 'info'} />
              <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                <Typography variant="body1" sx={{ fontWeight: i.new ? 600 : 400, overflowWrap: 'anywhere' }}>{i.title}{i.new && ' (new)'}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{[i.detail, formatDateTime(i.at)].filter(Boolean).join(' · ')}</Typography>
              </Box>
              <Button component={Link} to={`${sectionPath(org.slug, i.section)}${i.query}`} color="inherit" variant="outlined" aria-label={`Open ${i.title}`}>Open</Button>
            </Box>
          ))}
        </Stack>
      </Card>
      <Card title="What you want to hear about">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Only for you. Others keep their own choice.</Typography>
        {a.kinds.map((k) => (
          <FormControlLabel key={k.id} sx={{ display: 'flex' }} disabled={busy} control={<Switch checked={k.on} onChange={(e) => void toggle(k.id, e.target.checked)} />} label={k.label} />
        ))}
      </Card>
    </Stack>
  );
}
