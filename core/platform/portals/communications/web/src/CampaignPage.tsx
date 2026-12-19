/**
 * One campaign: before it starts, the server's check (who gets it, who does not and why, the cost, how it looks) and a
 * test; while it runs, how far it is, with pause and cancel; afterwards how it went, and every message of it.
 */
import {
  Card, errorMessage, formatDateTime, formatMoney, FormDialog, KeyValues, notify, notifyError, SectionHeader, Stat, StatusChip, useApi, useConfirm, usePolling, usePortal,
  type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { actOnCampaign, campaignPath, deleteCampaign, testCampaign, type CampaignAction, type CampaignCheck, type CampaignDetail, type CampaignStatus, type ListPerson } from './campaignApi.ts';
import { categoryLabel, count, Loading, Problem } from './common.tsx';
import { people } from './Compose.tsx';
import { LogTable } from './LogTable.tsx';
import { MessageDetail } from './MessageDetail.tsx';
import { Preview } from './MessageFields.tsx';

export const CAMPAIGN_STATUS: Record<CampaignStatus, [string, Tone]> = {
  draft: ['Draft', 'neutral'], scheduled: ['Planned', 'info'], sending: ['Sending', 'info'], paused: ['Paused', 'warn'], sent: ['Sent', 'good'], cancelled: ['Cancelled', 'neutral'],
};

/** Messages by how far they got: one that was read was also delivered and sent. */
export function reached(counts: Record<string, number>) {
  const n = (...keys: string[]) => keys.reduce((sum, k) => sum + (counts[k] ?? 0), 0);
  return {
    written: Object.values(counts).reduce((a, b) => a + b, 0),
    sent: n('sent', 'delivered', 'read'),
    delivered: n('delivered', 'read'),
    read: n('read'),
    waiting: n('queued', 'held', 'scheduled'),
    skipped: n('skipped', 'cancelled'),
    failed: n('failed'),
  };
}
const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : undefined);

const some = (n: { count: number; some: string[] }) => `${n.some.slice(0, 5).join(', ')}${n.count > 5 ? ` and ${count(n.count - 5)} more` : ''}`;

function Check({ check, channel }: Readonly<{ check: CampaignCheck; channel: string }>) {
  return (
    <Stack spacing={1.5}>
      {Object.values(check.errors).map((e) => <Alert key={e} severity="error">{e}</Alert>)}
      {check.ready && <Alert severity={check.reach ? 'success' : 'warning'}>{check.reach ? `Ready for ${people(check.reach)} of ${count(check.people)}` : 'Nobody would get this'}</Alert>}
      {check.warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
      {check.optedOut.count > 0 && <Alert severity="info">{people(check.optedOut.count)} opted out and will not get it: {some(check.optedOut)}</Alert>}
      {check.missing.count > 0 && <Alert severity="info">A value is missing for {some(check.missing)}</Alert>}
      <Typography variant="body2" color="text.secondary">
        Sent as {categoryLabel(check.category)}
        {check.cost !== null && ` · Costs about ${formatMoney(check.cost)}`}
        {check.days > 1 && ` · Takes about ${count(check.days)} days with the daily limit`}
      </Typography>
      {check.sample && <Typography variant="caption" color="text.secondary">As {check.sample.to} sees it</Typography>}
      <Preview channel={channel} look={check.preview} />
    </Stack>
  );
}

function PeopleTable({ list, columns, total }: Readonly<{ list: ListPerson[]; columns: string[]; total: number }>) {
  const cell = { textAlign: 'left', p: 0.75, borderBottom: 1, borderColor: 'divider', whiteSpace: 'nowrap' };
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" aria-label="People" sx={{ borderCollapse: 'collapse', fontSize: '0.8125rem', width: '100%' }}>
        <thead><tr>{['To', ...columns].map((c) => <Box component="th" key={c} sx={cell}>{c}</Box>)}</tr></thead>
        <tbody>
          {list.map((p) => <tr key={p.to}>{[p.to, ...columns.map((c) => p.values[c] ?? '—')].map((v, i) => <Box component="td" key={i} sx={cell}>{v}</Box>)}</tr>)}
        </tbody>
      </Box>
      {total > list.length && <Typography variant="caption" color="text.secondary">The first {count(list.length)} of {count(total)}</Typography>}
    </Box>
  );
}

/** Sends what one person of the list would get to the writer. */
function TestDialog({ org, id, email, onClose }: Readonly<{ org: string; id: string; email: boolean; onClose: () => void }>) {
  const [to, setTo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    setErrors({});
    const r = await testCampaign(org, id, to);
    notify(r.error ? `The test waits or was not sent: ${r.error}` : 'The test is on its way.', r.error ? 'warning' : 'success');
    onClose();
  };
  return (
    <FormDialog title="Send a test" submitLabel="Send" busyLabel="Sending…" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose} description="You get the message of the first person on the list who has every value.">
      <TextField autoFocus label={email ? 'Your address' : 'Your number, with the country code'} value={to} onChange={(e) => setTo(e.target.value)} error={!!errors.to} helperText={errors.to} />
    </FormDialog>
  );
}

const ASK: Partial<Record<CampaignAction, { title: string; message: string; confirmLabel: string; destructive?: boolean }>> = {
  cancel: { title: 'Cancel this campaign?', message: 'It stops for good, and its messages that did not go out yet are cancelled.', confirmLabel: 'Cancel campaign', destructive: true },
  retry: { title: 'Send the failed ones again?', message: 'Up to 200 messages are queued again. Opt-outs and sending rules still hold.', confirmLabel: 'Send again' },
};

export function CampaignPage({ id, onEdit, onOpen, onBack }: Readonly<{ id: string; onEdit: (c: CampaignDetail) => void; onOpen: (id: string) => void; onBack: () => void }>) {
  const { org, definition } = usePortal();
  const confirm = useConfirm();
  const loaded = useApi<CampaignDetail>(campaignPath(org.slug, id));
  const c = loaded.data;
  const status = c?.values.status;
  const open = status === 'draft' || status === 'scheduled';
  const check = useApi<CampaignCheck>(open ? `${campaignPath(org.slug, id)}/check` : null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const r = reached(c?.counts ?? {});
  usePolling(loaded.reload, { intervalMs: 5000, enabled: status === 'sending' || (status !== undefined && r.waiting > 0) });

  if (!c) return loaded.error ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />;
  const v = c.values;
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      notifyError(errorMessage(e));
      loaded.reload();
    } finally {
      setBusy(false);
    }
  };
  const act = async (action: CampaignAction) => {
    const start = { title: v.sendAt ? `Plan it for ${formatDateTime(v.sendAt)}?` : `Send to ${people(check.data?.reach ?? 0)} now?`, message: 'You can pause or cancel it, but what went out cannot be taken back.', confirmLabel: v.sendAt ? 'Plan it' : 'Send' };
    const ask = action === 'start' ? start : ASK[action];
    if (ask && !(await confirm(ask))) return;
    await run(async () => {
      const next = await actOnCampaign(org.slug, id, action);
      if (next.retried) notify(`${count(next.retried.queued)} queued again${next.retried.left ? ` · ${count(next.retried.left)} failed ones left` : ''}`, 'success');
      if (next.id === id) loaded.reload();
      else onOpen(next.id);
    });
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${v.name}?`, message: 'Its list of people is deleted too. Its messages stay in the log.', confirmLabel: 'Delete', destructive: true }))) return;
    await run(async () => {
      await deleteCampaign(org.slug, id, c.version);
      onBack();
    });
  };
  const button = (label: string, action: CampaignAction, more: object = {}) => <Button key={action} disabled={busy} onClick={() => void act(action)} {...more}>{label}</Button>;
  const [label, tone] = CAMPAIGN_STATUS[v.status];
  const done = c.people.total - c.people.left;
  const over = v.status === 'sent' || v.status === 'cancelled';

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={v.name} description={`${v.channel === 'email' ? 'Email' : v.channel === 'sms' ? 'SMS' : 'WhatsApp'} to ${people(v.people)}, written by ${c.createdBy}`}
        actions={(
          <>
            <Button onClick={onBack}>All campaigns</Button>
            {open && <Button onClick={() => onEdit(c)}>Change</Button>}
            {open && <Button onClick={() => setTesting(true)}>Send a test</Button>}
            {button('Copy', 'copy')}
            {(v.status === 'scheduled' || v.status === 'sending') && button('Pause', 'pause')}
            {!over && v.status !== 'draft' && button('Cancel it', 'cancel', { color: 'error' })}
            {(over || v.status === 'draft' || v.status === 'paused') && <Button color="error" disabled={busy} onClick={() => void remove()}>Delete</Button>}
            {v.status === 'paused' && button('Go on', 'resume', { variant: 'contained' })}
            {v.status === 'draft' && button(v.sendAt ? 'Plan it' : 'Start', 'start', { variant: 'contained', disabled: busy || !check.data?.ready })}
          </>
        )}
      />
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <StatusChip label={label} tone={tone} />
        {v.sendAt && !over && <Typography variant="body2">{v.status === 'scheduled' ? 'Goes out' : 'Planned for'} {formatDateTime(v.sendAt)}</Typography>}
        {Boolean(v.repeatDays) && <Typography variant="body2" color="text.secondary">Again every {v.repeatDays === 1 ? 'day' : `${v.repeatDays} days`}{v.run ? ` · sent ${count(v.run)} times` : ''}</Typography>}
      </Stack>
      {v.error && <Alert severity="error">It stopped: {v.error}</Alert>}
      {v.status === 'sending' && (
        <Box>
          <Typography variant="body2" sx={{ mb: 0.5 }}>{count(done)} of {count(c.people.total)} written. This updates by itself.</Typography>
          <LinearProgress variant="determinate" value={(done / Math.max(1, c.people.total)) * 100} aria-label="How far it is" />
        </Box>
      )}
      {r.written > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 140px), 1fr))', gap: 1.5 }}>
          <Stat label="Sent" value={count(r.sent)} hint={share(r.sent, r.written)} />
          <Stat label="Delivered" value={count(r.delivered)} hint={share(r.delivered, r.sent)} />
          <Stat label="Read" value={count(r.read)} hint={share(r.read, r.sent)} />
          <Stat label="Waiting" value={count(r.waiting)} />
          <Stat label="Not sent" value={count(r.skipped)} hint="Opted out, over a limit, a value missing or cancelled" />
          <Stat label="Failed" value={count(r.failed)} />
          <Stat label="Cost" value={formatMoney(c.cost)} />
        </Box>
      )}
      {r.failed > 0 && <Box>{button('Send the failed ones again', 'retry', { variant: 'outlined' })}</Box>}
      {open && (
        <Card title="Before it goes">
          {check.error && <Problem error={check.error} retry={check.reload} />}
          {!check.data && !check.error && <Loading />}
          {check.data && <Check check={check.data} channel={v.channel} />}
        </Card>
      )}
      <Card title="About it">
        <Stack spacing={2}>
          <KeyValues
            columns={3}
            items={[
              ['Kind of message', categoryLabel(v.category)], ['Template', v.template], ['Created', formatDateTime(c.createdAt)],
              ['Started', v.startedAt && formatDateTime(v.startedAt)], ['Finished', v.finishedAt && formatDateTime(v.finishedAt)],
            ]}
          />
          {c.people.some.length > 0 && <PeopleTable list={c.people.some} columns={Object.keys(c.people.columns)} total={c.people.total} />}
        </Stack>
      </Card>
      {r.written > 0 && (
        <LogTable
          module={definition.modules.find((m) => m.id === 'messages')!} tableId="communications.campaign-messages" label="Messages of this campaign" pinned={{ campaign: id }}
          tabs={['queued', 'sending', 'held', 'sent', 'delivered', 'read', 'skipped', 'failed', 'cancelled']} columns={['recipient', 'subject', 'status', 'cost', 'sentAt', 'error']} retry
          detail={(m, refresh) => <MessageDetail key={m.id} record={m} onChanged={() => { refresh(); loaded.reload(); }} />} empty="No message of this campaign matches."
        />
      )}
      {testing && <TestDialog org={org.slug} id={id} email={v.channel === 'email'} onClose={() => setTesting(false)} />}
    </Stack>
  );
}
