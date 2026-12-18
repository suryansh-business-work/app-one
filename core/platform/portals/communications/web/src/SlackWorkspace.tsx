/**
 * Slack workspace: the channels the organization posts to on the left, the selected channel's messages and a
 * composer on the right. A message is queued here and posted by the organization's Slack connection in
 * Integrations, which writes back whether Slack took it and the link to it.
 */
import { check, errorMessage, FormDialog, formatDateTime, SectionHeader, Stat, StatusChip, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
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
  const [draft, setDraft] = useState({ name: '', channelId: '', purpose: '', private: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const c = check(slackChannelSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    onAdded(await createRecord(org, 'slack-channels', { ...c.value, private: draft.private, active: true }));
  };
  return (
    <FormDialog title="Add a channel" description="Invite the bot to the channel in Slack first (/invite), or it cannot post there." submitLabel="Add" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField label="Channel name" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value.replace(/^#/, '') }))} required error={!!errors.name} helperText={errors.name ?? 'Without the #, e.g. support-alerts'} />
      <TextField label="Channel ID" value={draft.channelId} onChange={(e) => setDraft((d) => ({ ...d, channelId: e.target.value }))} error={!!errors.channelId} helperText={errors.channelId ?? 'Optional: Slack → channel details → C0123…'} />
      <TextField label="Purpose" value={draft.purpose} onChange={(e) => setDraft((d) => ({ ...d, purpose: e.target.value }))} error={!!errors.purpose} helperText={errors.purpose} />
      <FormControlLabel control={<Switch checked={draft.private} onChange={(e) => setDraft((d) => ({ ...d, private: e.target.checked }))} />} label="Private channel" />
    </FormDialog>
  );
}

function Conversation({ org, channel }: Readonly<{ org: string; channel: PortalRecord }>) {
  const target = channelTarget(channel);
  const log = useApi<LogPage>(slackMessagesPath(org, target));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const messages = [...(log.data?.items ?? [])].reverse();
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const c = check(slackMessageSchema, { text });
    setError(c.errors.text);
    if (!c.ok) return;
    setBusy(true);
    setProblem(null);
    try {
      await createRecord(org, 'slack-messages', { title: titleOf(c.value.text), channel: target, text: c.value.text, origin: 'manual', status: 'queued' });
      setText('');
      log.reload();
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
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
      <Stack component="form" spacing={1} onSubmit={send} noValidate>
        <TextField label={`Message #${str(channel.values.name)}`} value={text} onChange={(e) => setText(e.target.value)} multiline minRows={2} error={!!error} helperText={error} />
        {problem && <Alert severity="error">{problem}</Alert>}
        <Box><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Queuing…' : 'Post'}</Button></Box>
      </Stack>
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
