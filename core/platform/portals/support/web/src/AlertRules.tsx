/**
 * Alert rules: who is told, and where, when something lands in a Support queue. Each rule shows how its last message
 * went, and can send a test, so a wrong channel name is seen before the alert that matters.
 */
import {
  Card, errorMessage, formatDateTime, FormDialog, FormSelect, FormSwitch, FormText, moduleApi, notifyError, notifySuccess, type PortalRecord, recordApi, type RecordPage, request,
  ScrollBox, SectionHeader, useApi, useChoices, useConfirm, usePortal, useSchemaForm, withQuery,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { alertResultsPath, listPath, saveRecord, str, testAlert, type AlertResult } from './api.ts';
import { Chip, Empty, Loading, Problem } from './common.tsx';
import { useLiveReload } from './live.ts';
import { ruleSchema } from './schemas.ts';

type Channel = { label: string; help: string; example: string };
const CHANNELS: Record<string, Channel> = {
  slack: { label: 'Slack channel', help: 'In lower case, like #support. Slack is connected in Integrations.', example: '#support' },
  email: { label: 'Email address', help: 'One address; use a group address for many people.', example: 'team@example.com' },
  whatsapp: { label: 'WhatsApp number', help: 'With its country code.', example: '+91 98000 12345' },
  sms: { label: 'Phone number', help: 'With its country code.', example: '+91 98000 12345' },
};

export function AlertRules({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const events = useChoices('alert-rules', 'event');
  const list = useApi<RecordPage>(listPath(org.slug, 'alert-rules', {}, '', { field: 'createdAt', dir: 'asc' }));
  const results = useApi<{ items: Record<string, AlertResult> }>(alertResultsPath(org.slug));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  // Communications answers later: the message's record says whether it went out.
  useLiveReload(['outbox', 'alert-rules'], () => { results.reload(); list.reload(); });
  const rules = list.data?.items ?? [];
  const broken = rules.filter((r) => r.values.active !== false && results.data?.items[r.id]?.status === 'failed');

  const test = async (rule: PortalRecord) => {
    setTesting(rule.id);
    try {
      await testAlert(org.slug, rule.id);
      notifySuccess(`A test is on its way to ${str(rule.values.destination)}.`);
      results.reload();
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setTesting(null);
    }
  };
  const remove = async (rule: PortalRecord) => {
    if (!await confirm({ title: `Delete “${str(rule.values.name)}”?`, message: 'Nobody is alerted by it any more.', destructive: true })) return;
    try {
      await request(withQuery(recordApi(org.slug, 'alert-rules', rule.id), `version=${rule.version}`), { method: 'DELETE' });
      list.reload();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Who is told, and where, when something lands in a Support queue."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New rule</Button>}
      />
      {broken.length > 0 && <Alert severity="warning">The last alert did not go out for: {broken.map((r) => str(r.values.name)).join(', ')}. Check where it goes, then send a test.</Alert>}
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : !list.data ? <Loading /> : rules.length === 0 ? (
          <Empty>No alert rules yet. Add one, so a colleague hears about new tickets and urgent alerts.</Empty>
        ) : (
          <ScrollBox label="Alert rules">
            <Table size="small" aria-label="Alert rules">
              <TableHead>
                <TableRow>
                  <TableCell>Rule</TableCell>
                  <TableCell>When</TableCell>
                  <TableCell>Goes to</TableCell>
                  <TableCell>On</TableCell>
                  <TableCell>Last alert</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {rules.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{str(r.values.name)}</TableCell>
                    <TableCell>{events.label(r.values.event)}</TableCell>
                    <TableCell>{str(r.values.destination)}<Typography variant="caption" color="text.secondary" component="div">{CHANNELS[str(r.values.channel)]?.label}</Typography></TableCell>
                    <TableCell>{r.values.active === false ? 'Off' : 'On'}</TableCell>
                    <TableCell><LastAlert result={results.data?.items[r.id]} /></TableCell>
                    <TableCell align="right">
                      <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
                        <Button size="small" disabled={testing !== null} onClick={() => void test(r)}>{testing === r.id ? 'Sending…' : 'Test'}</Button>
                        <Button size="small" onClick={() => setEditing(r)}>Edit</Button>
                        <Button size="small" color="error" onClick={() => void remove(r)}>Delete</Button>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {editing && <RuleDialog rule={editing === 'new' ? null : editing} events={events.offered(editing === 'new' ? '' : str(editing.values.event))} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); results.reload(); }} />}
    </Stack>
  );
}

function LastAlert({ result }: Readonly<{ result: AlertResult | undefined }>) {
  if (!result) return <>None yet</>;
  return (
    <>
      <Chip value={result.status} />
      <Typography variant="caption" color="text.secondary" component="div">{formatDateTime(result.at)}{result.error ? ` · ${result.error}` : ''}</Typography>
    </>
  );
}

function RuleDialog({ rule, events, onClose, onDone }: Readonly<{ rule: PortalRecord | null; events: Array<{ value: string; label: string }>; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const v = rule?.values ?? {};
  const form = useSchemaForm(ruleSchema, {
    defaultValues: { name: str(v.name), event: str(v.event), channel: str(v.channel) || 'slack', destination: str(v.destination), active: v.active !== false },
    onSubmit: async (values) => {
      if (rule) await saveRecord(org.slug, 'alert-rules', rule, values);
      else await request(moduleApi(org.slug, 'alert-rules'), { method: 'POST', body: { values } });
      onDone();
    },
  });
  const channel = CHANNELS[form.watch('channel')]!;
  const emptyDestination = () => {
    form.setValue('destination', '');
    form.clearErrors('destination');
  };
  return (
    <FormDialog form={form} title={rule ? 'Edit alert rule' : 'New alert rule'} onClose={onClose}>
      <FormText name="name" label="Name" size="small" />
      <FormSelect name="event" label="When" size="small" options={events} />
      <FormSelect name="channel" label="Send by" size="small" options={CHANNEL_OPTIONS} onChange={emptyDestination} />
      <FormText name="destination" label={channel.label} size="small" placeholder={channel.example} hint={channel.help} />
      <FormSwitch name="active" label="On" />
    </FormDialog>
  );
}

const CHANNEL_OPTIONS = [
  { value: 'slack', label: 'Slack' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'sms', label: 'SMS' },
];
