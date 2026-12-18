/** Push notifications and pop-ups: the list, how many people one would reach, and a test to a few of them first. */
import { Card, listQuery, moduleApi, ModuleSection, SectionHeader, Stat, useApi, usePortal, withQuery } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { str, type Page } from './api.ts';
import { RecordSelect, useModule, useRun } from './common.tsx';
import { addresses } from './campaigns/api.ts';
import { estimateReach, testNotification, type Reach, type TestAnswer } from './engagementApi.ts';

const PLATFORMS: Array<[string, string]> = [['all', 'Every device'], ['ios', 'iPhones and iPads'], ['android', 'Android phones'], ['web', 'Browsers']];
const two = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } } as const;

export function Notifications({ title }: Readonly<{ title: string }>) {
  const module = useModule('notifications');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Push notifications, in-app messages and pop-ups for the people who use your app or site." />
      <Box sx={two}>
        <ReachCard />
        <TestCard />
      </Box>
      <ModuleSection module={module} title="All notifications" />
    </Stack>
  );
}

function ReachCard() {
  const { org } = usePortal();
  const [audience, setAudience] = useState('');
  const [platform, setPlatform] = useState('all');
  const [reach, setReach] = useState<Reach | null>(null);
  const [busy, run] = useRun();
  const forget = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setReach(null);
  };
  return (
    <Card title="How many would get it">
      <Stack spacing={2}>
        <RecordSelect module="audiences" label="Audience" none="Everyone" value={audience} onChange={forget(setAudience)} />
        <TextField select label="Device" value={platform} onChange={(e) => forget(setPlatform)(e.target.value)}>
          {PLATFORMS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
        <div><Button variant="outlined" disabled={busy} onClick={() => void run(async () => setReach(await estimateReach(org.slug, audience, platform)))}>Count them</Button></div>
        {reach && (
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }} role="status">
            <Stat label="People" value={reach.people} hint={`${reach.leftOut} left out by their own choice`} />
            <Stat label="With a device" value={reach.withDevice} hint={reach.devices.map((d) => `${d.count} ${d.platform}`).join(', ')} />
          </Box>
        )}
      </Stack>
    </Card>
  );
}

function TestCard() {
  const { org } = usePortal();
  const pushes = useApi<Page>(withQuery(moduleApi(org.slug, 'notifications'), listQuery({ filters: { kind: 'push' }, pageSize: 100, sort: { field: 'createdAt', dir: 'desc' } })));
  const items = pushes.data?.items ?? [];
  const [id, setId] = useState('');
  const [to, setTo] = useState('');
  const [answer, setAnswer] = useState<TestAnswer | null>(null);
  const [busy, run] = useRun();
  const names = (who: string[]) => who.join(', ');
  return (
    <Card title="Test it first">
      <Stack spacing={2}>
        <TextField select label="Push notification" value={id} onChange={(e) => setId(e.target.value)} error={Boolean(pushes.error)} helperText={pushes.error?.message ?? (items.length === 0 ? 'Make a push notification below first.' : undefined)}>
          {items.map((n) => <MenuItem key={n.id} value={n.id}>{str(n.values.title)}</MenuItem>)}
        </TextField>
        <TextField label="Send it to" value={to} onChange={(e) => setTo(e.target.value)} multiline helperText="Email addresses, at most 10. Empty sends it to you." />
        <div><Button variant="outlined" disabled={busy || !id} onClick={() => void run(async () => setAnswer(await testNotification(org.slug, id, addresses(to))))}>Send a test</Button></div>
        {answer && answer.sent.length > 0 && <Alert severity="success">Sent to {names(answer.sent)}.</Alert>}
        {answer && answer.withoutDevice.length > 0 && <Alert severity="warning">No device yet, so it shows only in their inbox: {names(answer.withoutDevice)}.</Alert>}
        {answer && answer.leftOut.length > 0 && <Alert severity="info">Left out, they turned notifications off: {names(answer.leftOut)}.</Alert>}
      </Stack>
    </Card>
  );
}
