/**
 * Live chat: the agents' inbox. Chats waiting for someone, the ones being answered and the closed ones on the left,
 * with a search; the open chat (`?chat=<id>`) on the right with its messages and files, a reply box and the actions:
 * pick it up, close, reopen with a reason, turn it into a ticket, get the transcript. New messages appear by
 * themselves, and a visitor who starts waiting is heard.
 */
import { Card, check, errorMessage, formatDateTime, SectionHeader, useApi, useDebounced, useOrgStream, usePortal, type FileValue, type RecordEvent, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';
import { chatAction, chatPath, listPath, num, reopenChat, sendChatMessage, str, type ChatDetail } from './api.ts';
import { Attach, Chip, Empty, filesOf, Loading, Message, Problem, useParam } from './common.tsx';
import { chime, useLiveReload } from './live.ts';
import { replySchema } from './schemas.ts';
import { ReopenDialog } from './Tickets.tsx';
import { TranscriptMenu } from './Transcript.tsx';

/** Live updates do the work; this only covers a browser whose live connection is blocked. */
const REFRESH_MS = 60_000;

/** Reloads `reload` every `ms` while the page is open. */
function useEvery(reload: () => void, ms: number) {
  useEffect(() => {
    const timer = setInterval(reload, ms);
    return () => clearInterval(timer);
  }, [reload, ms]);
}

export function LiveChat({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState<'waiting' | 'active' | 'closed'>('waiting');
  const [open, setOpen] = useParam('chat');
  const [q, setQ] = useState('');
  const list = useApi<RecordPage>(listPath(org.slug, 'chats', { status }, useDebounced(q), { field: 'lastMessageAt', dir: 'desc' }));
  useLiveReload(['chats'], list.reload);
  useOrgStream({
    record: (data) => {
      const e = data as RecordEvent;
      if (e.module === 'chats' && e.action === 'created') chime();
    },
  });
  useEvery(list.reload, REFRESH_MS);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Visitors chatting with the team right now." />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '320px 1fr' }, alignItems: 'start' }}>
        <Card>
          <Tabs value={status} onChange={(_, s: 'waiting' | 'active' | 'closed') => setStatus(s)} variant="fullWidth" aria-label="Chats by status">
            <Tab value="waiting" label="Waiting" />
            <Tab value="active" label="Active" />
            <Tab value="closed" label="Closed" />
          </Tabs>
          <TextField label="Search chats" value={q} onChange={(e) => setQ(e.target.value)} size="small" fullWidth sx={{ mt: 1.5 }} placeholder="Visitor, email or chat number" />
          {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : !list.data?.items.length ? (
            <Empty>No {status} chats.</Empty>
          ) : (
            <List dense aria-label="Chats">
              {list.data?.items.map((c) => (
                <ListItem key={c.id} disablePadding>
                  <ListItemButton selected={c.id === open} onClick={() => setOpen(c.id)}>
                    <ListItemText
                      primary={
                        <Badge color="error" badgeContent={num(c.values.unread) ?? 0} max={99}>
                          <span>{str(c.values.visitor)}</span>
                        </Badge>
                      }
                      secondary={`${str(c.values.lastMessage)}${str(c.values.agent) ? ` · ${str(c.values.agent)}` : ''}`}
                    />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          )}
        </Card>
        {open ? <ChatPane key={open} id={open} onChanged={list.reload} /> : <Card><Empty>Pick a chat to answer it.</Empty></Card>}
      </Box>
    </Stack>
  );
}

export function ChatPane({ id, onChanged }: Readonly<{ id: string; onChanged: () => void }>) {
  const { org, session } = usePortal();
  const loaded = useApi<ChatDetail>(chatPath(org.slug, id));
  const [fresh, setFresh] = useState<ChatDetail | null>(null);
  const [body, setBody] = useState('');
  const [bodyError, setBodyError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [files, setFiles] = useState<FileValue[]>([]);
  useEvery(loaded.reload, REFRESH_MS);
  useLiveReload(['chats', 'chat-messages'], loaded.reload, (e) => e.module === 'chat-messages' || e.id === id);
  useEffect(() => setFresh(null), [loaded.data]);

  const data = fresh ?? loaded.data;
  const unread = num(data?.chat.values.unread) ?? 0;
  useEffect(() => {
    if (unread > 0) void chatAction(org.slug, id, 'read').then(onChanged, () => undefined);
  }, [unread, org.slug, id, onChanged]);

  if (!data) return <Card>{loaded.error && !loaded.loading ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />}</Card>;
  const v = data.chat.values;
  const status = str(v.status);

  const act = async (run: () => Promise<ChatDetail>) => {
    setProblem(null);
    setBusy(true);
    try {
      setFresh(await run());
      onChanged();
      return true;
    } catch (error) {
      setProblem(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const checked = check(replySchema(files.length), { body });
    if (!checked.ok) {
      setBodyError('Message text or attachment required');
      return;
    }
    setBodyError(undefined);
    if (await act(() => sendChatMessage(org.slug, id, checked.value.body, files))) {
      setBody('');
      setFiles([]);
    }
  };

  return (
    <Card
      title={`${str(v.chatNo) || 'Chat'} · ${str(v.visitor)}`}
      action={
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Chip value={status} />
          {!str(v.agent) && status !== 'closed' && <Button size="small" disabled={busy} onClick={() => void act(() => chatAction(org.slug, id, 'claim'))}>Pick up</Button>}
          {status !== 'closed' && <Button size="small" disabled={busy} onClick={() => void act(() => chatAction(org.slug, id, 'close'))}>Close</Button>}
          {status === 'closed' && <Button size="small" disabled={busy} onClick={() => setReopening(true)}>Reopen</Button>}
          {!str(v.ticket) && <Button size="small" disabled={busy} onClick={() => void act(() => chatAction(org.slug, id, 'ticket'))}>Make a ticket</Button>}
          <TranscriptMenu path={chatPath(org.slug, id)} email={str(v.email)} />
        </Stack>
      }
    >
      <Stack spacing={1}>
        {problem && <Alert severity="error">{problem}</Alert>}
        {str(v.ticket) && <Alert severity="info">Followed up as a ticket{data.ticket ? ` (${str(data.ticket.values.ticketNo)})` : ''}.</Alert>}
        {[str(v.email), str(v.phone), str(v.pageUrl)].filter(Boolean).length > 0 && (
          <Box sx={{ typography: 'caption', color: 'text.secondary' }}>{[str(v.email), str(v.phone), str(v.pageUrl)].filter(Boolean).join(' · ')}</Box>
        )}
        <Stack spacing={1} sx={{ maxHeight: 480, overflowY: 'auto', py: 1 }} aria-label="Messages">
          {data.messages.length === 0 ? <Empty>No messages yet.</Empty> : data.messages.map((m) => {
            const role = str(m.values.role);
            const kind = role === 'system' ? 'system' : role === 'visitor' ? 'theirs' : 'mine';
            const who = role === 'agent' && str(m.values.authorEmail) === session.user.email ? 'You' : str(m.values.author);
            return <Message key={m.id} who={who} when={formatDateTime(m.createdAt)} body={str(m.values.body) || 'Attachment'} kind={kind} files={filesOf(m.values.attachments)} />;
          })}
        </Stack>
        <TextField
          label="Message"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          multiline
          minRows={2}
          size="small"
          error={Boolean(bodyError)}
          helperText={bodyError ?? (str(v.agent) ? undefined : 'Answering picks the chat up for you.')}
        />
        <Attach module="chat-messages" files={files} onChange={setFiles} />
        <Box><Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()}>Send</Button></Box>
      </Stack>
      {reopening && (
        <ReopenDialog
          title="Reopen chat"
          onClose={() => setReopening(false)}
          onSubmit={async (reason) => {
            setFresh(await reopenChat(org.slug, id, reason));
            onChanged();
            setReopening(false);
          }}
        />
      )}
    </Card>
  );
}
