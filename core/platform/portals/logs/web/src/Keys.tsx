/** API keys of the logs: one kind sends them from an app, the other reads them from another tool. A key shows once. */
import {
  canManage, Card, CodeBlock, Empty, errorMessage, FormDialog, formatDateTime, formatValue, Loading, notifyError, notifySuccess, OpenRow, Problem,
  SectionHeader, StatusChip, useApi, useConfirm, usePortal, DetailDrawer, KeyValues,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { keysPath, makeKey, revokeKey, type LogKey } from './api.ts';

const MAY = { write: 'Send logs', read: 'Read logs' };

/** What to paste into an app: send an error the moment it happens. */
const sendExample = () => `await fetch('${window.location.origin}/api/logs/v1/ingest', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-api-key': 'YOUR_KEY' },
  body: JSON.stringify({ logs: [{
    level: 'error', app: 'shop', page: '/checkout', component: 'PayButton',
    errorName: error.name, message: error.message, stack: error.stack,
  }] }),
});`;
const readExample = () => `GET ${window.location.origin}/api/logs/v1/logs?level=error&since=2026-12-01&limit=100
Authorization: Bearer YOUR_KEY

Pass "next" of the answer as &after= to go on from there.`;

export function Keys({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="An app sends its logs with a key; another tool reads them with one. A key that sends opens nothing else, so it may sit in a web page. Keep a key that reads on a server." />
      {canManage(session, org) ? <KeyList /> : <Alert severity="info">Only the organization&apos;s owners and admins make and see keys.</Alert>}
      <Card title="How to use them">
        <Stack spacing={2}>
          <CodeBlock label="Send a log" text={sendExample()} />
          <CodeBlock label="Read logs" text={readExample()} />
        </Stack>
      </Card>
    </Stack>
  );
}

function KeyList() {
  const { org } = usePortal();
  const { data, error, reload } = useApi<{ items: LogKey[] }>(keysPath(org.slug));
  const [making, setMaking] = useState(false);
  const [opened, setOpened] = useState<LogKey | null>(null);
  const [made, setMade] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made);
      notifySuccess('Copied.');
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  return (
    <Card title="Keys" action={<Button variant="contained" onClick={() => setMaking(true)}>New key</Button>}>
      {made && (
        <Alert severity="success" onClose={() => setMade('')} sx={{ mb: 2, overflowWrap: 'anywhere' }}>
          This is the only time the key is shown. Copy it now: <code>{made}</code>
          <div><Button color="inherit" onClick={() => void copy()}>Copy</Button></div>
        </Alert>
      )}
      {!data && (error ? <Problem error={error} retry={reload} /> : <Loading />)}
      {data?.items.length === 0 && <Empty>No key yet. Make one and your apps can send their logs.</Empty>}
      {data && data.items.length > 0 && (
        <Table aria-label="Keys">
          <TableHead><TableRow><TableCell>Name</TableCell><TableCell>May</TableCell><TableCell>State</TableCell></TableRow></TableHead>
          <TableBody>
            {data.items.map((k) => (
              <OpenRow key={k.id} aria-label={k.name} onOpen={() => setOpened(k)}>
                <TableCell sx={{ overflowWrap: 'anywhere' }}>{k.name}</TableCell>
                <TableCell>{MAY[k.may]}</TableCell>
                <TableCell>{k.revokedAt ? <StatusChip label="Revoked" /> : <StatusChip label="Works" tone="good" />}</TableCell>
              </OpenRow>
            ))}
          </TableBody>
        </Table>
      )}
      <DetailDrawer open={opened !== null} onClose={() => setOpened(null)} title={opened?.name ?? ''} subtitle={opened && MAY[opened.may]}>
        {opened && <KeyPanel shown={opened} onRevoked={() => { setOpened(null); reload(); }} />}
      </DetailDrawer>
      {making && <NewKey onClose={() => setMaking(false)} onMade={(key) => { setMaking(false); setMade(key); reload(); }} />}
    </Card>
  );
}

function KeyPanel({ shown: k, onRevoked }: Readonly<{ shown: LogKey; onRevoked: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const revoke = async () => {
    if (!(await confirm({ title: `Revoke ${k.name}?`, message: 'Whatever uses this key stops at once. A revoked key never works again.', confirmLabel: 'Revoke', destructive: true }))) return;
    try {
      await revokeKey(org.slug, k.id);
      notifySuccess('The key is revoked.');
      onRevoked();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  return (
    <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
      <KeyValues
        items={[
          ['Ends with', k.ends], ['Made by', k.by], ['Made', formatDateTime(k.createdAt)], ['Last used', k.usedAt ? formatDateTime(k.usedAt) : 'Never'],
          ['Logs sent', k.may === 'write' && formatValue(k.logs, 'number')], ['Works on', k.may === 'write' && (k.sites.join(', ') || 'Every website and server')],
          ['Revoked', k.revokedAt && formatDateTime(k.revokedAt)],
        ]}
      />
      {!k.revokedAt && <Button color="error" variant="outlined" onClick={() => void revoke()}>Revoke this key</Button>}
    </Stack>
  );
}

function NewKey({ onClose, onMade }: Readonly<{ onClose: () => void; onMade: (key: string) => void }>) {
  const { org } = usePortal();
  const [name, setName] = useState('');
  const [may, setMay] = useState('write');
  const [sites, setSites] = useState('');
  const [wrong, setWrong] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="New key" submitLabel="Make the key" onClose={onClose} onFieldErrors={setWrong}
      onSubmit={async () => {
        if (!name.trim()) return { fields: { name: 'Say what uses it.' } };
        onMade((await makeKey(org.slug, { name: name.trim(), may, sites: may === 'write' ? sites.split(/\s+/).filter(Boolean) : [] })).key);
      }}
    >
      <TextField label="What uses it" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(wrong.name)} helperText={wrong.name ?? 'Such as "Web shop". Logs without an app get this name.'} slotProps={{ htmlInput: { maxLength: 80 } }} fullWidth autoFocus />
      <RadioGroup aria-label="What it may do" value={may} onChange={(e) => setMay(e.target.value)}>
        {Object.entries(MAY).map(([value, label]) => <FormControlLabel key={value} value={value} control={<Radio />} label={label} />)}
      </RadioGroup>
      {may === 'write' && (
        <TextField
          label="Websites it works on (optional)" value={sites} onChange={(e) => setSites(e.target.value)} multiline minRows={2} fullWidth
          error={Boolean(wrong.sites)} helperText={wrong.sites ?? 'One on each line, such as https://shop.example. Leave it empty for an app or a server.'}
        />
      )}
    </FormDialog>
  );
}
