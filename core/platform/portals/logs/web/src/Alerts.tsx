/** Alerts: what every rule counts right now and when it last told somebody, a test of each, and the rules themselves. */
import {
  Empty, errorMessage, formatDateTime, formatValue, Loading, ModuleSection, notifyError, notifySuccess, Problem, ScrollBox, SectionHeader,
  StatusChip, useApi, useOrgStream, usePortal, canManage, type RecordEvent, type Tone,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { alertsPath, testAlert, type AlertNow } from './api.ts';

const STATE: Record<AlertNow['state'], { label: string; tone: Tone }> = {
  watching: { label: 'Watching', tone: 'good' }, quiet: { label: 'Quiet for now', tone: 'warn' }, off: { label: 'Off', tone: 'neutral' },
};
const SPAN: Record<number, string> = { 60: '1 hour', 1440: '1 day' };
const n = (v: number) => formatValue(v, 'number');

/** "10 in 5 minutes", or "50% more than usual in 1 hour". */
export function limitText(rule: Pick<AlertNow, 'rise' | 'threshold' | 'minutes'>): string {
  const span = SPAN[rule.minutes] ?? `${rule.minutes} minutes`;
  return rule.rise ? `${n(rule.threshold)}% more than usual in ${span}` : `${n(rule.threshold)} in ${span}`;
}

export function Alerts({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const rules = definition.modules.find((m) => m.id === 'alert-rules')!;
  const now = useApi<{ items: AlertNow[] }>(alertsPath(org.slug));
  const { reload } = now;
  useOrgStream({ record: (e) => { if ((e as RecordEvent).module.startsWith('alert-')) reload(); } }, { onResync: reload });
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description={`${rules.description} Every rule is checked once a minute; after it told somebody it stays quiet for a while.`}
        actions={<Button variant="outlined" color="inherit" onClick={reload}>Check again</Button>}
      />
      {now.data ? <Now rules={now.data.items} /> : now.error ? <Problem error={now.error} retry={reload} /> : <Loading />}
      <ModuleSection module={rules} title="Rules" />
    </Stack>
  );
}

function Now({ rules }: Readonly<{ rules: AlertNow[] }>) {
  const { org, session } = usePortal();
  const [testing, setTesting] = useState('');
  if (rules.length === 0) return <Empty>No rule yet. Add the first one below.</Empty>;
  const test = async (rule: AlertNow) => {
    setTesting(rule.id);
    try {
      const { to } = await testAlert(org.slug, rule.id);
      notifySuccess(`A test is on its way to ${to}.`);
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setTesting('');
    }
  };
  return (
    <ScrollBox label="Right now">
      <Table aria-label="Right now">
        <TableHead>
          <TableRow>{['Rule', 'State', 'Now', 'Tells at', 'Last told', 'Who'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow>
        </TableHead>
        <TableBody>
          {rules.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.name}<Typography variant="caption" color="text.secondary" component="div">{r.what}</Typography></TableCell>
              <TableCell><StatusChip label={STATE[r.state].label} tone={STATE[r.state].tone} /></TableCell>
              <TableCell>{n(r.count)}{r.usual !== null && <Typography variant="caption" color="text.secondary" component="div">Usually {n(r.usual)}</Typography>}</TableCell>
              <TableCell>{limitText(r)}</TableCell>
              <TableCell>{r.raisedAt ? formatDateTime(r.raisedAt) : 'Never'}</TableCell>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>
                {r.to || 'Nobody yet'}
                {canManage(session, org) && r.to && (
                  <Button color="inherit" disabled={testing === r.id} aria-label={`Send a test of ${r.name}`} onClick={() => void test(r)}>Send a test</Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}
