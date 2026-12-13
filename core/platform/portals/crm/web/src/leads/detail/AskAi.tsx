/**
 * Ask AI about a lead (Duncit's lead assistant), shown in a right drawer that stays open beside the page: what the
 * assistant knows (sources with counts, tokens, size, trimmed), the conversation with starter suggestions and a
 * "Thinking…" line, a composer (at most 4000 characters, Enter sends, Shift+Enter a new line, voice input where the
 * browser has it) and each answer's proposals (at most three): an email draft (Review and send opens the compose
 * window), a new reminder (create, or edit first), a reminder change (apply). Any proposal can be dismissed.
 */
import { errorMessage, formatDateTime, notifyError, notifySuccess, Problem, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import MicNoneOutlined from '@mui/icons-material/MicNoneOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ReminderFormDialog } from '../reminders/ReminderForm.tsx';
import {
  addReminder, aiContextPath, aiPath, askAi, changeReminder, clearAi, kb, setAiAction,
  type AiAction, type AiContext, type AiMessage,
} from './tabsApi.ts';

export const MAX_QUESTION = 4000;
export const STARTERS = [
  'Summarise this lead and where we stand.',
  'Draft a follow-up email for this lead.',
  'Suggest a reminder for the next step.',
] as const;

type SpeechCtor = new () => { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };

function speechApi(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ACTION_LABEL: Record<AiAction['type'], string> = { EMAIL_DRAFT: 'Email draft', CREATE_REMINDER: 'New reminder', UPDATE_REMINDER: 'Reminder change' };

export function ContextPanel({ context }: Readonly<{ context: AiContext | null }>) {
  if (!context) return <Typography variant="caption" color="text.secondary">Building context…</Typography>;
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }}>
      <Typography variant="subtitle2">What the assistant knows</Typography>
      <Typography variant="caption" color="text.secondary">{`${context.tokens} tokens · ${kb(context.bytes)} KB from ${context.sources} sources`}</Typography>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
        {context.stats.map((s) => (
          <Chip key={s.key} size="small" variant={s.rows ? 'filled' : 'outlined'} label={`${s.label}: ${s.rows}${s.trimmed ? ' (trimmed)' : ''}`} />
        ))}
      </Stack>
    </Paper>
  );
}

function Proposal({ action, busy, onAct, onDismiss }: Readonly<{ action: AiAction; busy: boolean; onAct: (edit?: boolean) => void; onDismiss: () => void }>) {
  const p = action.payload;
  const open = action.status === 'PROPOSED';
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }} role="group" aria-label={ACTION_LABEL[action.type]}>
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{ACTION_LABEL[action.type]}</Typography>
          {!open && <Chip size="small" label={action.status === 'DONE' ? 'Done' : 'Dismissed'} />}
        </Stack>
        {action.type === 'EMAIL_DRAFT' && (
          <>
            {p.to && <Typography variant="caption" color="text.secondary">To {p.to}</Typography>}
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.subject}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>{p.body}</Typography>
          </>
        )}
        {action.type !== 'EMAIL_DRAFT' && (
          <>
            {p.title && <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.title}</Typography>}
            {p.dueAt && <Typography variant="caption" color="text.secondary">Due {formatDateTime(p.dueAt)}</Typography>}
            {p.status && <Typography variant="caption" color="text.secondary">Status: {p.status}</Typography>}
            {p.notes && <Typography variant="body2" color="text.secondary">{p.notes}</Typography>}
          </>
        )}
        {action.resultMessage && <Typography variant="caption" color="text.secondary">{action.resultMessage}</Typography>}
        {open && (
          <Stack direction="row" spacing={1} sx={{ pt: 0.5, flexWrap: 'wrap', gap: 1 }}>
            {action.type === 'EMAIL_DRAFT' && <Button size="small" variant="contained" color="inherit" disabled={busy} onClick={() => onAct()}>Review and send</Button>}
            {action.type === 'CREATE_REMINDER' && (
              <>
                <Button size="small" variant="contained" color="inherit" disabled={busy} onClick={() => onAct()}>Create reminder</Button>
                <Button size="small" color="inherit" disabled={busy} onClick={() => onAct(true)}>Edit first</Button>
              </>
            )}
            {action.type === 'UPDATE_REMINDER' && <Button size="small" variant="contained" color="inherit" disabled={busy} onClick={() => onAct()}>Apply change</Button>}
            <Button size="small" color="inherit" disabled={busy} onClick={onDismiss}>Dismiss</Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

export function AskAiPanel({ leadId, leadName, onEmailDraft, onChanged }: Readonly<{
  leadId: string;
  leadName: string;
  /** Opens the compose window with the draft. */
  onEmailDraft: (draft: { to: string; subject: string; body: string }) => void;
  /** A reminder was made or changed. */
  onChanged?: () => void;
}>) {
  const { org } = usePortal();
  const thread = useApi<{ messages: AiMessage[] }>(aiPath(org.slug, leadId));
  const ctx = useApi<AiContext>(aiContextPath(org.slug, leadId));
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [context, setContext] = useState<AiContext | null>(null);
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ message: string; action: AiAction } | null>(null);
  const [listening, setListening] = useState(false);
  const end = useRef<HTMLDivElement | null>(null);

  useEffect(() => { if (thread.data) setMessages(thread.data.messages); }, [thread.data]);
  useEffect(() => { if (ctx.data) setContext(ctx.data); }, [ctx.data]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [messages.length, thinking]);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q) { setProblem('A message is required'); return; }
    if (q.length > MAX_QUESTION) { setProblem(`Keep the message under ${MAX_QUESTION} characters`); return; }
    setProblem(null);
    setThinking(true);
    setMessages((m) => [...m, { id: `pending-${Date.now()}`, role: 'USER', content: q, actions: [], createdAt: new Date().toISOString() }]);
    setText('');
    try {
      const a = await askAi(org.slug, leadId, q);
      setMessages(a.messages);
      setContext(a.context);
    } catch (e) {
      setProblem(errorMessage(e));
      setMessages((m) => m.filter((x) => !x.id.startsWith('pending-')));
      setText(q);
    } finally {
      setThinking(false);
    }
  };

  const mark = async (message: string, action: AiAction, status: 'DONE' | 'DISMISSED', result?: string) => {
    const saved = await setAiAction(org.slug, leadId, message, action.id, status, result);
    setMessages((list) => list.map((m) => (m.id === message ? { ...m, actions: m.actions.map((a) => (a.id === action.id ? saved : a)) } : m)));
  };

  const act = async (message: string, action: AiAction, edit = false) => {
    const p = action.payload;
    if (action.type === 'EMAIL_DRAFT') {
      onEmailDraft({ to: p.to ?? '', subject: p.subject ?? '', body: p.body ?? '' });
      await mark(message, action, 'DONE', 'Opened in the compose window.').catch(() => undefined);
      return;
    }
    if (action.type === 'CREATE_REMINDER' && edit) { setEditing({ message, action }); return; }
    setBusy(action.id);
    try {
      if (action.type === 'CREATE_REMINDER') {
        await addReminder(org.slug, { title: p.title, dueAt: p.dueAt, notes: p.notes ?? '', lead: leadId });
        await mark(message, action, 'DONE', 'Reminder created.');
        notifySuccess('Reminder created.');
      } else {
        await changeReminder(org.slug, p.reminderId ?? '', { title: p.title, dueAt: p.dueAt, notes: p.notes, status: p.status });
        await mark(message, action, 'DONE', 'Reminder updated.');
        notifySuccess('Reminder updated.');
      }
      onChanged?.();
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const listen = () => {
    const Api = speechApi();
    if (!Api) return;
    const rec = new Api();
    rec.lang = navigator.language || 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = Array.from(e.results).map((r) => r[0]?.transcript ?? '').join(' ');
      setText((t) => `${t}${t ? ' ' : ''}${said}`.slice(0, MAX_QUESTION));
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!thinking) void send(text); }
  };

  return (
    <Stack spacing={1.5} sx={{ height: '100%' }}>
      <ContextPanel context={context} />
      {thread.error && !thread.data && <Problem error={thread.error} retry={thread.reload} />}
      <Stack spacing={1.25} sx={{ flexGrow: 1, overflowY: 'auto' }} aria-label="Conversation" role="log">
        {messages.length === 0 && !thinking && (
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">Ask anything about this lead. Try:</Typography>
            {STARTERS.map((s) => <Button key={s} variant="outlined" color="inherit" size="small" sx={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => void send(s)}>{s}</Button>)}
          </Stack>
        )}
        {messages.map((m) => (
          <Box key={m.id} sx={{ alignSelf: m.role === 'USER' ? 'flex-end' : 'stretch', maxWidth: m.role === 'USER' ? '85%' : '100%' }}>
            <Paper variant="outlined" sx={{ p: 1.25, bgcolor: m.role === 'USER' ? 'action.selected' : 'background.paper' }}>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{m.content}</Typography>
            </Paper>
            {m.actions.length > 0 && (
              <Stack spacing={1} sx={{ mt: 1 }}>
                {m.actions.map((a) => (
                  <Proposal key={a.id} action={a} busy={busy === a.id}
                    onAct={(edit) => void act(m.id, a, edit)}
                    onDismiss={() => void mark(m.id, a, 'DISMISSED').catch((e: unknown) => notifyError(errorMessage(e)))} />
                ))}
              </Stack>
            )}
          </Box>
        ))}
        {thinking && <Typography variant="body2" color="text.secondary" role="status">Thinking…</Typography>}
        <div ref={end} />
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
        <TextField
          fullWidth multiline maxRows={6} size="small" label={`Ask about ${leadName}…`} value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
          helperText={`${text.length} / ${MAX_QUESTION}`} error={text.length > MAX_QUESTION}
        />
        {speechApi() && (
          <Tooltip title={listening ? 'Listening…' : 'Speak'}>
            <span><IconButton aria-label="Voice input" onClick={listen} disabled={listening || thinking}><MicNoneOutlined /></IconButton></span>
          </Tooltip>
        )}
        <IconButton aria-label="Send" onClick={() => void send(text)} disabled={thinking || !text.trim()}><SendOutlined /></IconButton>
      </Stack>
      {editing && (
        <ReminderFormDialog
          title="Create reminder"
          initial={{ title: editing.action.payload.title ?? '', dueAt: editing.action.payload.dueAt ?? '', notes: editing.action.payload.notes ?? '' }}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            await addReminder(org.slug, { ...input, lead: leadId });
            await mark(editing.message, editing.action, 'DONE', 'Reminder created.');
            notifySuccess('Reminder created.');
            setEditing(null);
            onChanged?.();
          }}
        />
      )}
    </Stack>
  );
}

/** "New conversation" for the drawer header. */
export function NewConversation({ leadId, onCleared }: Readonly<{ leadId: string; onCleared: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  return (
    <Button size="small" color="inherit" startIcon={<AutoAwesomeOutlined />} onClick={() => {
      void (async () => {
        if (!(await confirm({ title: 'Start a new conversation?', message: 'The current conversation about this lead is removed.', confirmLabel: 'Start new' }))) return;
        try { await clearAi(org.slug, leadId); onCleared(); } catch (e) { notifyError(errorMessage(e)); }
      })();
    }}>New conversation</Button>
  );
}
