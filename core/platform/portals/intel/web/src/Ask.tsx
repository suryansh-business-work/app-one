/**
 * Ask (the portal's first page): questions in plain words, answers from the organization's records with their sources.
 * The open chat is in the address (`?chat=`); `?ask=` puts a question into the box (from Search).
 */
import { Loading, Problem, SectionHeader, sectionPath, useApi, useDebounced, useOrgStream, usePolling, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { Answer } from './Answer.tsx';
import { ask, chatPath, chatsPath, homePath, type Chat, type FileInput, type Home, type Message, type OpenChat, type RecordAt } from './api.ts';
import { Chats } from './Chats.tsx';
import { AiNotice, count, RecordDrawer, useAct, useParam } from './common.tsx';
import { Composer, type Choice } from './Composer.tsx';

/** How often to look for an answer while one is being written (the live stream is usually faster). */
const LOOK_MS = 3000;

/** The empty chat: what Intel can do, what it knows, and questions to start with. */
function Start({ home, onAsk }: Readonly<{ home: Home; onAsk: (question: string) => void }>) {
  const { org } = usePortal();
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h2">What do you want to know?</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {home.assistantName} answers from the records and notes you can open, and names the record behind every statement.
      </Typography>
      {home.records === 0
        ? (
          <Typography variant="body2">
            Intel has no records for you yet. They arrive as people work in the portals.{' '}
            {home.manager
              ? <Link component={RouterLink} to={sectionPath(org.slug, 'sources')}>Look at the sources</Link>
              : <Link component={RouterLink} to={sectionPath(org.slug, 'library')}>Write a first note in the library</Link>}
          </Typography>
        )
        : (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mb: 1.5 }} aria-label="What Intel knows" role="group">
            {home.sources.filter((s) => s.records > 0).map((s) => <Chip key={s.id} size="small" variant="outlined" label={`${s.name}: ${count(s.records, 'record', 'records')}`} />)}
          </Stack>
        )}
      {home.mayAsk && home.leftToday !== 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }} role="group" aria-label="Questions to start with">
          {home.suggestions.map((q) => <Button key={q} size="small" variant="outlined" color="inherit" onClick={() => onAsk(q)}>{q}</Button>)}
        </Stack>
      )}
    </Paper>
  );
}

/** The messages of the open chat, kept up to date while an answer is written. */
function useConversation(org: string, chat: string, onSettled: () => void) {
  const { data, error, loading, reload } = useApi<OpenChat>(chat ? chatPath(org, chat) : null);
  const [messages, setMessages] = useState<Message[]>([]);
  const thinking = useRef(false);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  useEffect(() => { if (data) setMessages(data.messages); }, [data]);
  const shown = messages.filter((m) => m.chat === chat);
  const busy = shown.some((m) => m.status === 'thinking');
  useEffect(() => {
    if (thinking.current && !busy) settled.current();
    thinking.current = busy;
  }, [busy]);
  useOrgStream({ 'intel.answer': (event) => { if ((event as { chat?: string }).chat === chat) reload(); } }, { onResync: reload });
  usePolling(reload, { intervalMs: LOOK_MS, enabled: busy });
  /** Puts a message in its place; `restart` drops what came after it. */
  const put = (message: Message, restart = false) => setMessages((list) => {
    const at = list.findIndex((m) => m.id === message.id);
    if (at < 0) return [...list, message];
    return [...list.slice(0, at), message, ...(restart ? [] : list.slice(at + 1))];
  });
  return { messages: shown, error, loading, reload, busy, put };
}

function Conversation({ home, onSettled, onAsked }: Readonly<{ home: Home; onSettled: () => void; onAsked: () => void }>) {
  const { org } = usePortal();
  const [params, setParams] = useSearchParams();
  const chat = params.get('chat') ?? '';
  const [text, setText] = useState(params.get('ask') ?? '');
  const [choice, setChoice] = useState<Choice>({ depth: home.depth, portals: [] });
  const [files, setFiles] = useState<FileInput[]>([]);
  const [record, setRecord] = useState<RecordAt | null>(null);
  const { busy, act } = useAct();
  const talk = useConversation(org.slug, chat, onSettled);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (talk.messages.length) end.current?.scrollIntoView?.({ block: 'end' }); }, [talk.messages.length]);

  const send = async (question: string) => {
    await act(async () => {
      const message = await ask(org.slug, { question, chat: chat || undefined, ...choice, files });
      talk.put(message);
      setText('');
      setFiles([]);
      if (message.chat !== chat) setParams({ chat: message.chat });
      onAsked();
    });
  };
  const mayAsk = home.mayAsk && home.leftToday !== 0 && !talk.busy && !busy;

  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <AiNotice ai={home.ai} manager={home.manager} integrationsUrl={home.integrationsUrl} />
      {!chat && <Start home={home} onAsk={(q) => void send(q)} />}
      {talk.error && chat && <Problem error={talk.error} retry={talk.reload} />}
      {chat && talk.loading && talk.messages.length === 0 && <Loading />}
      <Stack spacing={3} role="log" aria-label="Conversation">
        {talk.messages.map((m) => (
          <Answer key={m.id} message={m} mayAsk={mayAsk} mayPublish={home.mayPublish} onOpen={setRecord} onAsk={(q) => void send(q)} onChange={talk.put} />
        ))}
        <div ref={end} />
      </Stack>
      <Composer home={home} text={text} onText={setText} files={files} onFiles={setFiles} choice={choice} onChoice={setChoice} busy={talk.busy || busy} onSend={(q) => void send(q)} />
      <Typography variant="caption" color="text.secondary">
        Answers are written by an AI from the records found, not from all records. Open the source before you rely on one.
      </Typography>
      <RecordDrawer at={record} onClose={() => setRecord(null)} />
    </Stack>
  );
}

export function Ask({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [chat, setChat] = useParam('chat');
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const home = useApi<Home>(homePath(org.slug));
  const chats = useApi<Chat[]>(chatsPath(org.slug, useDebounced(q, 300), archived));
  if (!home.data) return home.error ? <Problem error={home.error} retry={home.reload} /> : <Loading />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Ask in your own words. The answer comes from your organization's records and says which ones." />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '240px minmax(0, 1fr)' }, alignItems: 'start' }}>
        <Box>
          <Button size="small" color="inherit" sx={{ display: { md: 'none' } }} aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>{listOpen ? 'Hide chats' : 'Show chats'}</Button>
          <Box sx={{ display: { xs: listOpen ? 'block' : 'none', md: 'block' } }}>
            <Chats chats={chats} open={chat} onOpen={(id) => { setChat(id); setListOpen(false); }} q={q} onSearch={setQ} archived={archived} onArchived={setArchived} />
          </Box>
        </Box>
        <Conversation home={home.data} onSettled={home.reload} onAsked={chats.reload} />
      </Box>
    </Stack>
  );
}
