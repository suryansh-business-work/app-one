/**
 * The visitor's side of live chat, on the help page. The chat button on an organization's own site (public/chat.js)
 * opens this page in a small window.
 *
 * Starting a chat answers a key, which only this browser keeps and sends with every call, so closing the window loses
 * nothing. While AI has the chat the page asks for its answer after each message.
 */
import { ApiError, check, errorMessage, Loading, request, usePolling } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { wasRead } from './common.tsx';
import { Bubble, RateBox, type Said } from './publicKit.tsx';
import { replySchema, startChatSchema } from './schemas.ts';

type VisitorView = {
  status: 'waiting' | 'active' | 'closed';
  agent: string | null;
  withAi: boolean;
  typing: boolean;
  readAt: string | null;
  rating: number | null;
  mayReply: boolean;
  welcome: string;
  messages: Said[];
};

const POLL_MS = 4_000;
/** "Typing" is said while a key was pressed this lately. */
const TYPING_MS = 5_000;

/** The key of this browser's chat with an organization. A browser that keeps nothing loses the chat on a reload. */
const slot = (org: string) => `dashapp.chat.${org}`;
function kept(org: string): string | null {
  try {
    return localStorage.getItem(slot(org));
  } catch {
    return null;
  }
}
function keep(org: string, key: string | null) {
  try {
    if (key) localStorage.setItem(slot(org), key);
    else localStorage.removeItem(slot(org));
  } catch { /* This page's memory does. */ }
}

export function VisitorChat({ org, base, welcome, from }: Readonly<{ org: string; base: string; welcome: string; from: string }>) {
  const [key, setKey] = useState(() => kept(org));
  const remember = (next: string | null) => {
    keep(org, next);
    setKey(next);
  };
  return key
    ? <Conversation key={key} base={base} chatKey={key} onGone={() => remember(null)} />
    : <StartChat base={base} welcome={welcome} from={from} onStarted={remember} />;
}

function StartChat({ base, welcome, from, onStarted }: Readonly<{ base: string; welcome: string; from: string; onStarted: (key: string) => void }>) {
  const [draft, setDraft] = useState({ visitor: '', email: '', message: '' });
  // People never see this box; a program that fills every box gives itself away.
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = (name: keyof typeof draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[name]} onChange={(e) => setDraft((d) => ({ ...d, [name]: e.target.value }))} size="small" error={Boolean(errors[name])} helperText={errors[name]} {...extra} />
  );
  const start = async () => {
    const checked = check(startChatSchema, draft);
    setErrors(checked.errors);
    setProblem(null);
    if (!checked.ok) return;
    setBusy(true);
    try {
      const made = await request<{ key?: string; message?: string }>(`${base}/chats`, { method: 'POST', body: { ...checked.value, website, ...(from ? { pageUrl: from } : {}) } });
      if (made.key) onStarted(made.key);
      else setThanks(made.message!);
    } catch (error) {
      setErrors(error instanceof ApiError ? error.fields : {});
      setProblem(errorMessage(error));
      setBusy(false);
    }
  };
  if (thanks) return <Alert severity="success">{thanks}</Alert>;
  return (
    <Stack spacing={1.5}>
      <Typography variant="body1">{welcome}</Typography>
      {field('message', 'Your message', { multiline: true, minRows: 3 })}
      {field('visitor', 'Your name (optional)')}
      {field('email', 'Email (optional), so we can answer later too')}
      <Box aria-hidden sx={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
      </Box>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box><Button variant="contained" color="inherit" disabled={busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Start the chat'}</Button></Box>
    </Stack>
  );
}

/** Who answers now, in a line. */
function state(v: VisitorView): string {
  if (v.status === 'closed') return 'This chat is closed.';
  if (v.typing) return `${v.agent ?? 'Our team'} is typing…`;
  if (v.withAi) return 'An AI assistant answers first. You can ask for a person at any time.';
  return v.agent ? `You are chatting with ${v.agent}.` : 'A person from our team will answer you here.';
}

function Conversation({ base, chatKey, onGone }: Readonly<{ base: string; chatKey: string; onGone: () => void }>) {
  const [view, setView] = useState<VisitorView | null>(null);
  const [body, setBody] = useState('');
  const [bodyError, setBodyError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  // The chat could not be read. The next look that works clears it, and leaves what an action was refused for.
  const [lost, setLost] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const asking = useRef(false);
  const pressed = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  const call = (step: string, more: Record<string, unknown> = {}) =>
    request<VisitorView>(`${base}/chats/${step}`, { method: 'POST', body: { key: chatKey, ...more } });
  const failed = (error: unknown, say: (text: string) => void) => {
    if (error instanceof ApiError && error.status === 404) onGone();
    else say(errorMessage(error));
  };

  /** The assistant's turn, while AI has the chat and the visitor wrote last. */
  const turn = async (now: VisitorView) => {
    if (asking.current || !now.withAi || now.messages.at(-1)?.who !== 'you') return;
    asking.current = true;
    setThinking(true);
    try {
      setView(await call('assistant'));
    } catch (error) {
      failed(error, setLost);
    } finally {
      asking.current = false;
      setThinking(false);
    }
  };

  usePolling(async () => {
    try {
      const now = await call('look', { typing: Date.now() - pressed.current < TYPING_MS });
      setView(now);
      setLost(null);
      await turn(now);
    } catch (error) {
      failed(error, setLost);
    }
  }, { intervalMs: POLL_MS, immediate: !view, enabled: !busy });

  const count = view?.messages.length ?? 0;
  useEffect(() => end.current?.scrollIntoView?.({ block: 'nearest' }), [count]);

  const act = async (step: string, more?: Record<string, unknown>) => {
    setProblem(null);
    setBusy(true);
    try {
      const now = await call(step, more);
      setView(now);
      return now;
    } catch (error) {
      failed(error, setProblem);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const checked = check(replySchema(0), { body });
    setBodyError(checked.ok ? undefined : 'Write a message');
    if (!checked.ok) return;
    pressed.current = 0;
    const now = await act('messages', { message: checked.value.body });
    if (!now) return;
    setBody('');
    await turn(now);
  };

  if (!view) return lost ? <Alert severity="error">{lost}</Alert> : <Loading />;
  const closed = view.status === 'closed';
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary" role="status">{state(view)}</Typography>
      <Stack spacing={1} role="log" aria-label="Messages" sx={{ maxHeight: 420, overflowY: 'auto', py: 1 }}>
        <Bubble said={{ id: 'welcome', who: 'notice', name: null, body: view.welcome, files: 0, at: '' }} />
        {view.messages.map((m) => <Bubble key={m.id} said={m} read={m.who === 'you' && wasRead(m.at, view.readAt)} />)}
        {thinking && <Typography variant="caption" color="text.secondary">The assistant is writing…</Typography>}
        <Box ref={end} />
      </Stack>
      {(problem ?? lost) && <Alert severity="error">{problem ?? lost}</Alert>}
      {closed && (view.rating !== null
        ? <Alert severity="success">You gave us {view.rating} of 5. Thank you!</Alert>
        : <RateBox busy={busy} onSend={(rating, comment) => void act('rating', { rating, comment })} />)}
      {view.mayReply && (
        <TextField
          label="Message"
          value={body}
          onChange={(e) => {
            pressed.current = Date.now();
            setBody(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return;
            e.preventDefault();
            if (!busy && !thinking) void send();
          }}
          size="small"
          multiline
          maxRows={6}
          slotProps={{ htmlInput: { maxLength: 2000 } }}
          error={Boolean(bodyError)}
          helperText={bodyError ?? (closed ? 'Writing opens this chat again.' : undefined)}
        />
      )}
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
        {view.mayReply && <Button variant="contained" color="inherit" disabled={busy || thinking} onClick={() => void send()}>Send</Button>}
        {view.withAi && !closed && <Button color="inherit" disabled={busy} onClick={() => void act('person')}>Talk to a person</Button>}
        {closed
          ? <Button color="inherit" onClick={onGone}>New chat</Button>
          : <Button color="inherit" disabled={busy} onClick={() => void act('close')}>Close the chat</Button>}
      </Stack>
    </Stack>
  );
}
