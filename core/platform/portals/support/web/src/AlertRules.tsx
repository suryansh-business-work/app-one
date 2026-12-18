/**
 * Alert rules: who is told, and where, when something lands in a Support queue. Each rule shows how its last message
 * went, and can send a test, so a wrong channel name is seen before the alert that matters.
 */
import {
  Card, check, errorMessage, formatDateTime, FormDialog, moduleApi, notifyError, notifySuccess, recordApi, request, ScrollBox, SectionHeader, useApi, useChoices,
  useConfirm, usePortal, withQuery, z, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { alertResultsPath, listPath, saveRecord, str, testAlert, type AlertResult } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField } from './common.tsx';
import { useLiveReload } from './live.ts';

type Channel = { label: string; help: string; example: string };
const CHANNELS: Record<string, Channel> = {
  slack: { label: 'Slack channel', help: 'In lower case, like #support. Slack is connected in Integrations.', example: '#support' },
  email: { label: 'Email address', help: 'One address; use a group address for many people.', example: 'team@example.com' },
  whatsapp: { label: 'WhatsApp number', help: 'With its country code.', example: '+91 98000 12345' },
  sms: { label: 'Phone number', help: 'With its country code.', example: '+91 98000 12345' },
};

const ruleSchema = z.object({
  name: z.string().trim().min(1, 'Name this rule').max(200, 'Use at most 200 characters'),
  event: z.string().min(1, 'Choose when it alerts'),
  channel: z.string(),
  destination: z.string().trim().min(1, 'Say where it goes'),
  active: z.boolean(),
});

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
  const [draft, setDraft] = useState({ name: str(v.name), event: str(v.event), channel: str(v.channel) || 'slack', destination: str(v.destination), active: v.active !== false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (part: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...part }));
  const channel = CHANNELS[draft.channel]!;
  return (
    <FormDialog
      title={rule ? 'Edit alert rule' : 'New alert rule'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(ruleSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (rule) await saveRecord(org.slug, 'alert-rules', rule, checked.value);
        else await request(moduleApi(org.slug, 'alert-rules'), { method: 'POST', body: { values: checked.value } });
        onDone();
      }}
    >
      <TextField label="Name" value={draft.name} onChange={(e) => set({ name: e.target.value })} size="small" error={Boolean(errors.name)} helperText={errors.name} />
      <SelectField label="When" value={draft.event} onChange={(event) => set({ event })} options={events} error={errors.event} />
      <SelectField label="Send by" value={draft.channel} onChange={(c) => set({ channel: c, destination: '' })} options={CHANNEL_OPTIONS} error={errors.channel} />
      <TextField label={channel.label} value={draft.destination} onChange={(e) => set({ destination: e.target.value })} size="small" placeholder={channel.example} error={Boolean(errors.destination)} helperText={errors.destination ?? channel.help} />
      <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />} label="On" />
    </FormDialog>
  );
}

const CHANNEL_OPTIONS = [
  { value: 'slack', label: 'Slack' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'sms', label: 'SMS' },
];
