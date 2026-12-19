/**
 * Slack workspace: the channels the organization posts to on the left, the selected channel's messages and a
 * composer on the right. A message is queued here and posted by the organization's Slack connection in
 * Integrations, which writes back whether Slack took it and the link to it.
 */
import {
  Form, formatDateTime, FormDialog, FormSubmit, FormSwitch, FormText, type PortalRecord, type RecordPage, SectionHeader, Stat, StatusChip, useApi, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, listPath, slackSummaryPath, str, type SlackSummary } from './api.ts';
import { count, Empty, Loading, Problem, statusTone } from './common.tsx';
import { slackMessagesPath, type LogPage } from './deskApi.ts';
import { slackChannelSchema, slackMessageSchema } from './schemas.ts';

/** Where a channel's messages go: its Slack ID when known (survives a rename), else #name. */
export const channelTarget = (c: PortalRecord) => str(c.values.channelId) || `#${str(c.values.name)}`;

/** A log title for a message: its first line, shortened. */
export function titleOf(text: string): string {
  const line = text.trim().replace(/\n[\s\S]*/, '');
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

function AddChannel({ org, onClose, onAdded }: Readonly<{ org: string; onClose: () => void; onAdded: (r: PortalRecord) => void }>) {
  const form = useSchemaForm(slackChannelSchema, {
    defaultValues: { name: '', channelId: '', purpose: '', private: false },
    onSubmit: async (values) => onAdded(await createRecord(org, 'slack-channels', { ...values, active: true })),
  });
  return (
    <FormDialog title="Add a channel" description="Invite the bot to the channel in Slack first (/invite), or it cannot post there." submitLabel="Add" form={form} onClose={onClose}>
      <FormText name="name" label="Channel name" required hint="Without the #, e.g. support-alerts" />
      <FormText name="channelId" label="Channel ID" hint="Optional: Slack → channel details → C0123…" />
      <FormText name="purpose" label="Purpose" />
      <FormSwitch name="private" label="Private channel" />
    </FormDialog>
  );
}

function Conversation({ org, channel }: Readonly<{ org: string; channel: PortalRecord }>) {
  const target = channelTarget(channel);
  const log = useApi<LogPage>(slackMessagesPath(org, target));
  const form = useSchemaForm(slackMessageSchema, {
    defaultValues: { text: '' },
    onSubmit: async ({ text }) => {
      await createRecord(org, 'slack-messages', { title: titleOf(text), channel: target, text, origin: 'manual', status: 'queued' });
      form.reset();
      log.reload();
    },
  });
  const messages = [...(log.data?.items ?? [])].reverse();
  return (
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="h2" component="h2">#{str(channel.values.name)}</Typography>
        {str(channel.values.purpose) && <Typography variant="body2" color="text.secondary">{str(channel.values.purpose)}</Typography>}
      </Box>
      {channel.values.active === false && <Alert severity="warning">This channel is switched off: alerts do not go to it.</Alert>}
      {log.error && <Problem error={log.error} retry={log.reload} />}
      {log.loading && !log.data && <Loading />}
      {log.data && messages.length === 0 && <Empty>Nothing posted to this channel yet.</Empty>}
      <Stack spacing={1} role="list" aria-label="Messages">
        {messages.map((m) => (
          <Paper key={m.id} variant="outlined" sx={{ p: 1.25 }} role="listitem">
            <Stack direction="row" sx={{ gap: 1, alignItems: 'center', mb: 0.5 }}>
              <StatusChip label={str(m.values.status)} tone={statusTone('status', str(m.values.status))} />
              <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{formatDateTime(str(m.values.sentAt) || m.createdAt)}</Typography>
              {str(m.values.permalink) && <Link href={str(m.values.permalink)} target="_blank" rel="noopener noreferrer" variant="caption">Open in Slack</Link>}
            </Stack>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{str(m.values.text)}</Typography>
            {str(m.values.error) && <Typography variant="caption" color="error">{str(m.values.error)}</Typography>}
          </Paper>
        ))}
      </Stack>
      <Form form={form} spacing={1}>
        <FormText name="text" label={`Message #${str(channel.values.name)}`} multiline minRows={2} />
        <FormSubmit color="primary" busyLabel="Queuing…" sx={{ alignSelf: 'flex-start' }}>Post</FormSubmit>
      </Form>
    </Stack>
  );
}

export function SlackWorkspace({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const channels = useApi<RecordPage>(listPath(org.slug, 'slack-channels', {}, 'name'));
  const summary = useApi<SlackSummary>(slackSummaryPath(org.slug));
  const [added, setAdded] = useState<PortalRecord[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const all = [...(channels.data?.items ?? []), ...added.filter((a) => !channels.data?.items.some((c) => c.id === a.id))];
  const selected = all.find((c) => c.id === chosen) ?? all[0] ?? null;
  const s = summary.data;

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Post to the organization's Slack channels. Messages go out through the Slack connection in Integrations."
        actions={<Button variant="contained" onClick={() => setAdding(true)}>Add channel</Button>}
      />
      {s && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
          <Stat label="Messages" value={count(s.total)} />
          <Stat label="Posted" value={count(s.sent)} />
          <Stat label="Waiting" value={count(s.waiting)} hint="Queued for Integrations" />
          <Stat label="Failed" value={count(s.failed)} hint={s.failed ? 'Usually the bot is not in the channel' : undefined} />
        </Box>
      )}
      {channels.error && <Problem error={channels.error} retry={channels.reload} />}
      {channels.loading && !channels.data && <Loading />}
      {channels.data && all.length === 0 && <Alert severity="info">No channels yet. Add the channels the bot has been invited to.</Alert>}
      {selected && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '260px 1fr' }, gap: 2, alignItems: 'start' }}>
          <Paper variant="outlined">
            <List dense aria-label="Channels">
              {all.map((c) => (
                <ListItem key={c.id} disablePadding>
                  <ListItemButton selected={c.id === selected.id} onClick={() => setChosen(c.id)}>
                    <ListItemText primary={`#${str(c.values.name)}`} secondary={[c.values.private ? 'Private' : '', str(c.values.purpose)].filter(Boolean).join(' · ') || undefined} />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          </Paper>
          <Conversation key={selected.id} org={org.slug} channel={selected} />
        </Box>
      )}
      {adding && <AddChannel org={org.slug} onClose={() => setAdding(false)} onAdded={(r) => { setAdded((a) => [...a, r]); setChosen(r.id); setAdding(false); }} />}
    </Stack>
  );
}
