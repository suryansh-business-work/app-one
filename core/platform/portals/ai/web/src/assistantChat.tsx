/** One chat with the assistant: questions and answers, what it wants to change, what was handed to an admin, and the box to ask in. */
import {
  ApiError, Card, errorMessage, FormDialog, FormSwitch, FormText, KeyValues, notifyError, notifySuccess, StatusChip, type Tone, useConfirm, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type KeyboardEvent } from 'react';
import type { Refusal } from './api.ts';
import {
  ask, closeHandover, decideAction, handOver, rateAnswer, stopAnswer, undoAction, type Action, type ChatDetail, type ChatHandover, type Message, type Start,
} from './assistantApi.ts';
import { Backing, Bubble, OutcomeChip, Words } from './assistantParts.tsx';
import { Attachments, type Sent } from './attach.tsx';
import { useAct, when } from './common.tsx';
import { commentSchema, handoverSchema } from './assistantSchemas.ts';
import { LimitDialog, limitOf } from './LimitDialog.tsx';

type Changed = { onChanged: () => void };

/** "Not helpful", with a word about why. Managers read what is rated, so it says so first. */
function RateDialog({ message, onChanged, onClose }: Readonly<{ message: Message; onClose: () => void } & Changed>) {
  const { org } = usePortal();
  const form = useSchemaForm(commentSchema, {
    defaultValues: { comment: '' },
    onSubmit: async ({ comment }) => {
      await rateAnswer(org.slug, message.id, -1, comment);
      onClose();
      onChanged();
    },
  });
  return (
    <FormDialog
      title="What was wrong?" submitLabel="Send" onClose={onClose} form={form}
      description="Owners and admins can then read this question and its answer, so that they can put it right. Passwords and numbers in it are hidden."
    >
      <FormText name="comment" label="What should it have said? (optional)" multiline minRows={3} />
    </FormDialog>
  );
}

const ENDED = new Set(['thinking', 'stopped', 'blocked']);
function Rating({ message: m, onChanged }: Readonly<{ message: Message } & Changed>) {
  const { org } = usePortal();
  const act = useAct();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  if (ENDED.has(m.status)) return null;
  const helpful = async () => {
    const message = 'Owners and admins can then read this question and its answer. Passwords and numbers in it are hidden.';
    const yes = await confirm({ title: 'Say that this helped?', message, confirmLabel: 'Send' });
    if (yes && await act(() => rateAnswer(org.slug, m.id, 1, ''), 'Thank you.')) onChanged();
  };
  const back = async () => {
    if (await act(() => rateAnswer(org.slug, m.id, 0, ''), 'Taken back.')) onChanged();
  };
  return (
    <Stack direction="row" sx={{ gap: 1, alignItems: 'center', mt: 0.5, flexWrap: 'wrap' }}>
      {m.rating === 0 ? (
        <>
          <Button size="small" color="inherit" onClick={() => void helpful()}>Helpful</Button>
          <Button size="small" color="inherit" onClick={() => setOpen(true)}>Not helpful</Button>
        </>
      ) : (
        <>
          <Typography variant="caption" color="text.secondary">{m.rating > 0 ? 'You said that this helped.' : 'You said that this did not help.'}</Typography>
          <Button size="small" color="inherit" onClick={() => void back()}>Take back</Button>
        </>
      )}
      {open && <RateDialog message={m} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </Stack>
  );
}

const ACTION: Record<Action['status'], { label: string; tone: Tone }> = {
  pending: { label: 'Waits for your yes', tone: 'warn' },
  running: { label: 'Being done', tone: 'info' },
  done: { label: 'Done', tone: 'good' },
  failed: { label: 'Did not work', tone: 'bad' },
  refused: { label: 'You said no', tone: 'neutral' },
  expired: { label: 'Too old, ask again', tone: 'neutral' },
  undone: { label: 'Taken back', tone: 'neutral' },
};

/** A change the assistant wants to make: nothing happens before the person says yes. */
function Proposal({ action: a, onChanged }: Readonly<{ action: Action } & Changed>) {
  const { org } = usePortal();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const go = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    await act(what, done);
    setBusy(false);
    onChanged();
  };
  return (
    <Card title={a.label} action={<StatusChip label={ACTION[a.status].label} tone={ACTION[a.status].tone} />}>
      <Stack spacing={1.5}>
        <Words>{a.summary}</Words>
        <KeyValues items={a.details.map((d): [string, string] => [d.label, d.value])} />
        {a.result && <Words>{a.result}</Words>}
        {a.status === 'pending' && (
          <Stack direction="row" sx={{ gap: 1 }}>
            <Button variant="contained" size="small" disabled={busy} onClick={() => void go(() => decideAction(org.slug, a.id, true), 'Answered: yes.')}>Yes, do it</Button>
            <Button color="inherit" size="small" disabled={busy} onClick={() => void go(() => decideAction(org.slug, a.id, false), 'Nothing was changed.')}>No</Button>
          </Stack>
        )}
        {a.canUndo && <Button size="small" color="inherit" variant="outlined" disabled={busy} sx={{ alignSelf: 'flex-start' }} onClick={() => void go(() => undoAction(org.slug, a.id), 'Taken back.')}>Undo</Button>}
      </Stack>
    </Card>
  );
}

const HANDED: Record<string, { label: string; tone: Tone }> = {
  open: { label: 'Waiting for an admin', tone: 'warn' }, answered: { label: 'Answered by an admin', tone: 'good' }, closed: { label: 'Closed', tone: 'neutral' },
};
function Handed({ handover: h, onChanged }: Readonly<{ handover: ChatHandover } & Changed>) {
  const { org } = usePortal();
  const act = useAct();
  const status = HANDED[h.status]!;
  const close = async () => {
    if (await act(() => closeHandover(org.slug, h.id), 'Closed.')) onChanged();
  };
  return (
    <Card title="Handed to an admin" action={<StatusChip label={status.label} tone={status.tone} />}>
      <Stack spacing={1}>
        <Words>{h.need}</Words>
        <Typography variant="caption" color="text.secondary">{`Sent ${when(h.at)}${h.withChat ? ', with this chat' : ', without this chat'}`}</Typography>
        {h.answer && <Bubble who={`${h.answeredBy}, ${when(h.answeredAt)}`}><Words>{h.answer}</Words></Bubble>}
        {h.status === 'open' && <Button size="small" color="inherit" variant="outlined" sx={{ alignSelf: 'flex-start' }} onClick={() => void close()}>I no longer need this</Button>}
      </Stack>
    </Card>
  );
}

function HandoverDialog({ chat, onChanged, onClose }: Readonly<{ chat: string; onClose: () => void } & Changed>) {
  const { org } = usePortal();
  const form = useSchemaForm(handoverSchema, {
    defaultValues: { need: '', withChat: true },
    onSubmit: async (body) => {
      await handOver(org.slug, { chat, ...body });
      notifySuccess('Sent. The answer appears in this chat.');
      onClose();
      onChanged();
    },
  });
  return (
    <FormDialog title="Ask an admin" submitLabel="Send" onClose={onClose} form={form} description="The owners and admins of this organization get an email and answer you here.">
      <FormText name="need" label="What do you need?" multiline minRows={4} />
      <FormSwitch name="withChat" label="Send this chat along, so that they can read it" />
    </FormDialog>
  );
}

/** One question with its answer, and what came out of it. */
function Turn({ message: m, name, actions, onSource, onChanged }: Readonly<{ message: Message; name: string; actions: Action[]; onSource: (id: string) => void } & Changed>) {
  const { org } = usePortal();
  const act = useAct();
  const stop = async () => {
    if (await act(() => stopAnswer(org.slug, m.id), 'Stopped.')) onChanged();
  };
  return (
    <>
      <Bubble who={`You, ${when(m.askedAt)}`} mine>
        <Words>{m.question}</Words>
        {m.files.length > 0 && <Typography variant="caption" color="text.secondary">{`Sent along: ${m.files.map((f) => (f.cut ? `${f.name} (first part)` : f.name)).join(', ')}`}</Typography>}
      </Bubble>
      <Bubble who={name}>
        {m.status === 'thinking' ? (
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
            <CircularProgress size={16} aria-hidden />
            <Typography variant="body2">Working on it…</Typography>
            <Button size="small" color="inherit" onClick={() => void stop()}>Stop</Button>
          </Stack>
        ) : (
          <>
            {m.status !== 'answered' && <Box sx={{ mb: 0.5 }}><OutcomeChip status={m.status} /></Box>}
            <Words>{m.answer}</Words>
            <Backing message={m} onSource={onSource} />
            {m.remembered.length > 0 && <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>{`Remembered: ${m.remembered.join(' ')}`}</Typography>}
            <Rating message={m} onChanged={onChanged} />
          </>
        )}
      </Bubble>
      {actions.map((a) => <Proposal key={a.id} action={a} onChanged={onChanged} />)}
    </>
  );
}

const LONGEST = 2000;
const NOTHING: Pick<ChatDetail, 'messages' | 'actions' | 'handovers'> = { messages: [], actions: [], handovers: [] };
type ThreadProps = Readonly<{ start: Start; chat: string | null; detail: ChatDetail | null; onAsked: (chat: string) => void; onSource: (id: string) => void } & Changed>;

/** The open chat, or an empty one, with the box to ask in. */
export function Thread({ start, chat, detail, onAsked, onSource, onChanged }: ThreadProps) {
  const { org } = usePortal();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [handing, setHanding] = useState(false);
  const [files, setFiles] = useState<Sent[]>([]);
  const [wrongFile, setWrongFile] = useState<string | null>(null);
  const [limit, setLimit] = useState<Refusal | null>(null);
  const { messages, actions, handovers } = detail ?? NOTHING;
  const thinking = messages.some((m) => m.status === 'thinking');
  const stopped = start.shut !== null || busy || thinking || !text.trim();
  const send = async () => {
    if (stopped) return;
    setBusy(true);
    try {
      const asked = await ask(org.slug, text.trim(), chat, files.map((f) => f.id));
      setText('');
      setFiles([]);
      setWrongFile(null);
      onAsked(asked.chat);
    } catch (err) {
      const why = err instanceof ApiError ? err.fields.files : undefined;
      const refused = limitOf(err);
      if (why) setWrongFile(why);
      else if (refused) setLimit(refused);
      else notifyError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    void send();
  };
  return (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      <Stack spacing={1.5} role="log" aria-label="Chat" aria-live="polite">
        {messages.length === 0 && <Bubble who={start.name}><Words>{start.greeting}</Words></Bubble>}
        {messages.map((m) => (
          <Turn key={m.id} message={m} name={start.name} actions={actions.filter((a) => a.message === m.id)} onSource={onSource} onChanged={onChanged} />
        ))}
        {handovers.map((h) => <Handed key={h.id} handover={h} onChanged={onChanged} />)}
      </Stack>
      {start.shut && <Alert severity="warning">{start.shut}</Alert>}
      <Stack spacing={1}>
        <TextField
          label="Your question" value={text} multiline minRows={2} maxRows={10} disabled={start.shut !== null} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown}
          helperText={`Enter sends, Shift and Enter starts a new line. ${text.length} of ${LONGEST} characters.`} slotProps={{ htmlInput: { maxLength: LONGEST } }}
        />
        {start.features.files && <Attachments files={files} onChange={setFiles} problem={wrongFile} onProblem={setWrongFile} disabled={start.shut !== null || busy} />}
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" disabled={stopped} onClick={() => void send()}>Ask</Button>
          {chat && start.features.handover && <Button color="inherit" variant="outlined" onClick={() => setHanding(true)}>Ask an admin instead</Button>}
        </Stack>
      </Stack>
      {limit && <LimitDialog refusal={limit} onClose={() => setLimit(null)} />}
      {handing && <HandoverDialog chat={chat!} onClose={() => setHanding(false)} onChanged={onChanged} />}
    </Stack>
  );
}
