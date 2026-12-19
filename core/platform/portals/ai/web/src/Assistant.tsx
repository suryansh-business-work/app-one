/** The assistant's page for everybody: their own chats, what waits for them, what it remembers about them and what it can do. */
import {
  DetailDrawer, Form, FormDialog, FormSubmit, FormText, notifySuccess, SectionHeader, sectionPath, useApi, useConfirm, useDebounced, useOrgStream, useParam, usePolling, usePortal,
  useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { assistantPath, deleteChats, dismissAlert, forget, remember, renameChat, type Article, type Chat, type ChatDetail, type Fact, type Start, type Waiting } from './assistantApi.ts';
import { Thread } from './assistantChat.tsx';
import { Words } from './assistantParts.tsx';
import { factSchema, titleSchema } from './assistantSchemas.ts';
import { Empty, Loaded, Loading, Problem, useAct, when } from './common.tsx';

/** Who reads what: shown under every chat. */
const privacy = (s: Start) => [
  'Only you can read your chats.',
  'Owners and admins see when you asked, how it ended, which tools were used and what it cost.',
  s.readTexts ? 'In this organization they may also read what you ask and the answers.' : 'They read the words only of messages the guard stopped, of answers you rated, and of chats you send along to an admin.',
  s.features.history ? `Chats are deleted ${s.keepDays} days after the last question.` : 'Chats are deleted after a day.',
  'The assistant sees only what you may see yourself.',
].join(' ');

/** What waits for the person; each can be put away. */
function Alerts() {
  const { org } = usePortal();
  const { data, error, reload } = useApi<{ items: Waiting[] }>(assistantPath(org.slug, 'alerts'));
  const act = useAct();
  const dismiss = async (id: string) => {
    if (await act(() => dismissAlert(org.slug, id), 'Put away.')) reload();
  };
  if (error) return <Problem error={error} retry={reload} />;
  return (
    <>
      {(data?.items ?? []).map((a) => (
        <Alert
          key={a.id} severity={a.level}
          action={<><Button color="inherit" size="small" component={Link} to={sectionPath(org.slug, a.section)}>Open</Button><Button color="inherit" size="small" aria-label={`Put away: ${a.text}`} onClick={() => void dismiss(a.id)}>Put away</Button></>}
        >
          {a.text}
        </Alert>
      ))}
    </>
  );
}

function AddFact({ used, onAdded }: Readonly<{ used: string; onAdded: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(factSchema, {
    defaultValues: { text: '' },
    onSubmit: async ({ text }) => {
      await remember(org.slug, text);
      notifySuccess('Remembered.');
      form.reset();
      onAdded();
    },
  });
  return (
    <Form form={form} spacing={1}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start' }}>
        <FormText name="text" label="A fact about you" hint={`For example: I work from the Pune office. ${used}`} />
        <FormSubmit variant="outlined">Add</FormSubmit>
      </Stack>
    </Form>
  );
}

/** What the assistant remembers about the person: they add, read and delete it. */
function MemoryDrawer({ onClose }: Readonly<{ onClose: () => void }>) {
  const { org } = usePortal();
  const act = useAct();
  const drop = async (reload: () => void, id?: string) => {
    if (await act(() => forget(org.slug, id), 'Forgotten.')) reload();
  };
  return (
    <DetailDrawer open onClose={onClose} title="What it remembers about you" subtitle="Only you see this. It is used for your own questions.">
      <Loaded<{ items: Fact[]; most: number }> path={assistantPath(org.slug, 'memory')}>
        {({ items, most }, reload) => (
          <Stack spacing={2}>
            {items.length === 0 ? <Empty>Nothing yet. Add a fact, or ask the assistant to remember one.</Empty> : (
              <List dense disablePadding>
                {items.map((m) => (
                  <ListItem key={m.id} disableGutters secondaryAction={<Button size="small" color="inherit" aria-label={`Forget: ${m.text}`} onClick={() => void drop(reload, m.id)}>Forget</Button>}>
                    <ListItemText primary={m.text} secondary={`${m.noted ? 'Noted in a chat' : 'Added by you'}, ${when(m.at)}`} sx={{ pr: 6 }} />
                  </ListItem>
                ))}
              </List>
            )}
            <AddFact used={`${items.length} of ${most} used.`} onAdded={reload} />
            {items.length > 0 && <Button color="error" sx={{ alignSelf: 'flex-start' }} onClick={() => void drop(reload)}>Forget everything</Button>}
          </Stack>
        )}
      </Loaded>
    </DetailDrawer>
  );
}

function ToolsDrawer({ start, onClose }: Readonly<{ start: Start; onClose: () => void }>) {
  return (
    <DetailDrawer open onClose={onClose} title="What it can do for you" subtitle="It works with your own rights: what you may not see or do, it cannot either.">
      <Stack spacing={1.5}>
        {start.noChanges && <Alert severity="info">{start.noChanges}</Alert>}
        {start.tools.length === 0 ? <Empty>It can only answer, without looking anything up.</Empty> : start.tools.map((t) => (
          <Box key={t.id}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t.label}</Typography>
            <Typography variant="body2" color="text.secondary">{t.changes ? `${t.about} It asks you before it changes anything.` : t.about}</Typography>
          </Box>
        ))}
      </Stack>
    </DetailDrawer>
  );
}

/** An article an answer came from, as the person may read it. */
function ArticleDrawer({ id, onClose }: Readonly<{ id: string; onClose: () => void }>) {
  const { org } = usePortal();
  return (
    <DetailDrawer open onClose={onClose} title="Article">
      <Loaded<Article> path={assistantPath(org.slug, `read/${encodeURIComponent(id)}`)}>
        {(a) => (
          <Stack spacing={1.5}>
            <Typography variant="h2" component="h3">{a.title}</Typography>
            <Typography variant="caption" color="text.secondary">{[a.topic, `Changed ${when(a.updatedAt)}`].filter(Boolean).join(', ')}</Typography>
            <Words>{a.body}</Words>
          </Stack>
        )}
      </Loaded>
    </DetailDrawer>
  );
}

function RenameDialog({ chat, onDone, onClose }: Readonly<{ chat: Chat; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(titleSchema, {
    defaultValues: { title: chat.title },
    onSubmit: async ({ title }) => {
      await renameChat(org.slug, chat.id, title);
      onDone();
    },
  });
  return <FormDialog title="Rename the chat" onClose={onClose} form={form}><FormText name="title" label="Name" /></FormDialog>;
}

type Chats = { items: Chat[]; kept: boolean };
type ListProps = Readonly<{ chats: Chats; open: string | null; q: string; onQuery: (q: string) => void; onOpen: (id: string | null) => void; onDeleteAll: () => void }>;
function ChatList({ chats, open, q, onQuery, onOpen, onDeleteAll }: ListProps) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5 }} component="section" aria-label="Your chats">
      <Stack spacing={1}>
        <TextField label="Search your chats" value={q} onChange={(e) => onQuery(e.target.value)} size="small" />
        {!chats.kept && <Typography variant="body2" color="text.secondary">Old chats are not listed: an admin switched that off.</Typography>}
        {chats.kept && chats.items.length === 0 && <Typography variant="body2" color="text.secondary">{q ? 'No chat matches.' : 'No chats yet.'}</Typography>}
        <List dense disablePadding sx={{ maxHeight: 420, overflowY: 'auto' }}>
          {chats.items.map((c) => (
            <ListItem key={c.id} disablePadding>
              <ListItemButton selected={c.id === open} onClick={() => onOpen(c.id)}><ListItemText primary={c.title} secondary={when(c.updatedAt)} /></ListItemButton>
            </ListItem>
          ))}
        </List>
        {chats.items.length > 0 && <Button size="small" color="error" sx={{ alignSelf: 'flex-start' }} onClick={onDeleteAll}>Delete all chats</Button>}
      </Stack>
    </Paper>
  );
}

const EMPTY: Chats = { items: [], kept: true };

function Desk({ start }: Readonly<{ start: Start }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const act = useAct();
  const [chat, setChat] = useParam('chat');
  const [q, setQ] = useState('');
  const asked = useDebounced(q, 300);
  const chats = useApi<Chats>(assistantPath(org.slug, 'chats', { q: asked }));
  const detail = useApi<ChatDetail>(chat ? assistantPath(org.slug, `chats/${encodeURIComponent(chat)}`) : null);
  const [article, setArticle] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Chat | null>(null);
  const reload = () => {
    detail.reload();
    chats.reload();
  };
  // The live stream says when an answer is there; asking now and then covers a page without one.
  useOrgStream({ 'ai.assistant': reload }, { onResync: reload });
  const open = detail.data?.chat.id === chat ? detail.data : null;
  usePolling(reload, { intervalMs: 3000, enabled: (open?.messages ?? []).some((m) => m.status === 'thinking') });

  const remove = async (id?: string) => {
    const title = id ? 'Delete this chat?' : 'Delete all your chats?';
    if (!await confirm({ title, message: 'The questions and answers are gone for good.', confirmLabel: 'Delete', destructive: true })) return;
    if (await act(() => deleteChats(org.slug, id), 'Deleted.')) {
      setChat(null);
      chats.reload();
    }
  };

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '280px minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
      {chats.error ? <Problem error={chats.error} retry={chats.reload} /> : <ChatList chats={chats.data ?? EMPTY} open={chat} q={q} onQuery={setQ} onOpen={setChat} onDeleteAll={() => void remove()} />}
      <Stack spacing={2} sx={{ minWidth: 0 }}>
        {open && (
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="h2" component="h2" sx={{ flexGrow: 1, overflowWrap: 'anywhere' }}>{open.chat.title}</Typography>
            <Button size="small" color="inherit" onClick={() => setChat(null)}>New chat</Button>
            <Button size="small" color="inherit" onClick={() => setRenaming(open.chat)}>Rename</Button>
            <Button size="small" color="error" onClick={() => void remove(open.chat.id)}>Delete</Button>
          </Stack>
        )}
        {detail.error && chat ? <Problem error={detail.error} retry={detail.reload} /> : chat && !open ? <Loading /> : (
          <Thread
            key={chat ?? 'new'} start={start} chat={chat} detail={open} onSource={setArticle} onChanged={reload}
            onAsked={(id) => {
              setChat(id);
              reload();
            }}
          />
        )}
        <Typography variant="caption" color="text.secondary">{privacy(start)}</Typography>
      </Stack>
      {article && <ArticleDrawer id={article} onClose={() => setArticle(null)} />}
      {renaming && <RenameDialog chat={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); reload(); }} />}
    </Box>
  );
}

/** Ask the assistant. */
export function Assistant({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [drawer, setDrawer] = useState<'memory' | 'tools' | null>(null);
  const { data: start, error, reload } = useApi<Start>(assistantPath(org.slug, 'start'));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Ask about how things work here, or have the assistant look something up or prepare a change for you."
        actions={start && (
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" color="inherit" variant="outlined" onClick={() => setDrawer('tools')}>What it can do</Button>
            {start.features.memory && <Button size="small" color="inherit" variant="outlined" onClick={() => setDrawer('memory')}>What it remembers</Button>}
          </Stack>
        )}
      />
      {error ? <Problem error={error} retry={reload} /> : !start ? <Loading /> : (
        <>
          {start.features.alerts && <Alerts />}
          <Desk start={start} />
          {drawer === 'tools' && <ToolsDrawer start={start} onClose={() => setDrawer(null)} />}
          {drawer === 'memory' && <MemoryDrawer onClose={() => setDrawer(null)} />}
        </>
      )}
    </Stack>
  );
}
