/**
 * One question with its answer: each statement with the numbers of the records it comes from, the records themselves,
 * and what a person can do with it (stop, ask again, change the question, copy, save, rate).
 */
import { notifyError, notifySuccess, StatusChip, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { askAgain, rate, save, stop, type Message, type RecordAt, type Source } from './api.ts';
import { count, useAct, when } from './common.tsx';
import { NoteForm } from './NoteForm.tsx';

/** A record that was found or quoted: its number, where it is from, its title and the words that matched. */
export function SourceCard({ source, number, onOpen }: Readonly<{ source: Omit<Source, 'n' | 'cited'>; number?: number; onOpen: (at: RecordAt) => void }>) {
  return (
    <ButtonBase onClick={() => onOpen(source)} sx={{ display: 'block', width: '100%', textAlign: 'left', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.25, py: 0.75 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, flexGrow: 1, minWidth: 0 }} noWrap>{number !== undefined && `[${number}] `}{source.title}</Typography>
        {source.flagged && <StatusChip label="Suspicious text" tone="warn" />}
        <StatusChip label={`${source.portalName} · ${source.kind}`} />
      </Stack>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>{source.snippet}</Typography>
      <Typography variant="caption" color="text.secondary">{when(source.at)}</Typography>
    </ButtonBase>
  );
}

const HIDDEN: Record<Exclude<Message['hidden'], ''>, string> = {
  access: 'This answer quotes a record you can no longer open, so it is not shown. Ask again for an answer from what you can open.',
  deleted: 'A record this answer quotes was deleted, so the answer is not shown. Ask again for a new one.',
};

/** The answer as plain text with its sources, for the clipboard. */
export const asText = (m: Message): string => [
  m.claims.map((c) => `${c.text} ${c.refs.map((r) => `[${r}]`).join('')}`).join('\n'),
  m.sources.filter((s) => s.cited).map((s) => `[${s.n}] ${s.title} (${s.portalName}, ${s.kind})`).join('\n'),
].join('\n\n');

function Claims({ message, onOpen }: Readonly<{ message: Message; onOpen: (at: RecordAt) => void }>) {
  return (
    <Stack spacing={1}>
      {message.claims.map((claim, i) => (
        <Typography key={i} variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {claim.text}
          {message.sources.filter((s) => claim.refs.includes(s.n)).map((s) => (
            <ButtonBase
              key={s.n} onClick={() => onOpen(s)} aria-label={`Source ${s.n}: ${s.title}`} title={`${s.title} (${s.portalName})`}
              sx={{ ml: 0.5, px: 0.5, borderRadius: 0.5, bgcolor: 'action.selected', fontSize: '0.8125rem', fontWeight: 600, verticalAlign: 'baseline' }}
            >{s.n}</ButtonBase>
          ))}
        </Typography>
      ))}
    </Stack>
  );
}

/** The quoted records first; the others that were read open on demand. */
function Sources({ message, onOpen }: Readonly<{ message: Message; onOpen: (at: RecordAt) => void }>) {
  const [all, setAll] = useState(false);
  const quoted = message.sources.filter((s) => s.cited);
  const rest = message.sources.filter((s) => !s.cited);
  const answered = message.status === 'answered';
  const shown = all || !answered ? [...quoted, ...rest] : quoted;
  if (!message.sources.length) return null;
  return (
    <Box component="section" aria-label="Sources">
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{answered ? 'Sources' : 'Records that fit your question'}</Typography>
      <Stack spacing={0.75}>
        {shown.map((s) => <SourceCard key={s.n} source={s} number={s.n} onOpen={onOpen} />)}
      </Stack>
      {answered && rest.length > 0 && (
        <Button size="small" color="inherit" onClick={() => setAll(!all)}>{all ? 'Show only quoted records' : `Show ${count(rest.length, 'more record', 'more records')} Intel read`}</Button>
      )}
    </Box>
  );
}

const listed = (names: string[]) => new Intl.ListFormat('en').format(names);
const isFile = (s: Source) => s.portal === 'intel' && s.module === 'files';

/** What was done to find the answer: where was looked, what was read and how much of it is quoted. */
function Steps({ message }: Readonly<{ message: Message }>) {
  const { sources, portals } = message;
  const records = sources.filter((s) => !isFile(s));
  const read: string[] = [];
  if (records.length) read.push(`${count(records.length, 'record', 'records')} from ${listed([...new Set(records.map((s) => s.portalName))])}`);
  if (records.length < sources.length) read.push(count(sources.length - records.length, 'file', 'files'));
  return (
    <Typography variant="caption" color="text.secondary">
      Looked in {portals.length ? count(portals.length, 'chosen source', 'chosen sources') : 'all your sources'}, read {listed(read)}, quoted {sources.filter((s) => s.cited).length}.
    </Typography>
  );
}

/** What happened, in words, when there is no answer to show. */
function Outcome({ message }: Readonly<{ message: Message }>) {
  if (message.hidden) return <Alert severity="info">{HIDDEN[message.hidden]}</Alert>;
  if (message.status === 'failed') return <Alert severity="warning">{message.error}</Alert>;
  if (message.status === 'stopped') return <Typography variant="body2" color="text.secondary">Stopped before there was an answer.</Typography>;
  if (message.status === 'no-match') {
    return (
      <Typography variant="body2">
        No record you can open answers this. Try other words or more sources, or write what is missing into the library.
      </Typography>
    );
  }
  return null;
}

type Props = Readonly<{
  message: Message;
  /** May the person ask again now? */
  mayAsk: boolean;
  /** The message as it is after an action; `restart` when the question was changed and what followed is gone. */
  onChange: (message: Message, restart?: boolean) => void;
  onOpen: (at: RecordAt) => void;
  /** Asks a follow-up question. */
  onAsk?: (question: string) => void;
  /** May the person write notes for everyone without approval? */
  mayPublish?: boolean;
}>;

export function Answer({ message, mayAsk, onChange, onOpen, onAsk, mayPublish = false }: Props) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const [edit, setEdit] = useState<string | null>(null);
  const [noting, setNoting] = useState(false);
  const change = (run: () => Promise<Message>, done?: string) => act(async () => onChange(await run()), done);
  const thinking = message.status === 'thinking';
  const answered = message.status === 'answered' && !message.hidden;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText(message));
      notifySuccess('Answer copied.');
    } catch {
      notifyError('Your browser did not allow copying.');
    }
  };
  const resend = async () => {
    const sent = await act(async () => onChange(await askAgain(org.slug, message.id, { question: edit!.trim() }), true));
    if (sent) setEdit(null);
  };

  return (
    <Stack component="article" spacing={1.25} aria-label={message.question}>
      {edit === null
        ? (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', alignItems: 'center' }}>
            {!thinking && mayAsk && <Button size="small" color="inherit" onClick={() => setEdit(message.question)}>Edit</Button>}
            <Paper variant="outlined" sx={{ px: 1.5, py: 1, maxWidth: '85%', bgcolor: 'action.selected' }}>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.question}</Typography>
            </Paper>
          </Stack>
        )
        : (
          <Stack spacing={1}>
            <TextField label="Change your question" multiline size="small" value={edit} onChange={(e) => setEdit(e.target.value)} helperText="The questions after this one are removed from the chat." />
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="contained" color="inherit" disabled={busy || edit.trim().length < 2} onClick={() => void resend()}>Ask</Button>
              <Button size="small" color="inherit" onClick={() => setEdit(null)}>Cancel</Button>
            </Stack>
          </Stack>
        )}
      {message.files.length > 0 && (
        <Stack direction="row" role="group" aria-label="Files of this question" sx={{ flexWrap: 'wrap', gap: 0.5, justifyContent: 'flex-end' }}>
          {message.files.map((f) => (
            <Chip key={f.record} size="small" variant="outlined" label={f.name} onClick={() => onOpen({ portal: 'intel', module: 'files', record: f.record, title: f.name })} />
          ))}
        </Stack>
      )}
      {thinking
        ? (
          <Box role="status">
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>Reading the records that fit…</Typography>
              <Button size="small" color="inherit" disabled={busy} onClick={() => void change(() => stop(org.slug, message.id))}>Stop</Button>
            </Stack>
            <LinearProgress aria-label="Answering" />
          </Box>
        )
        : (
          <>
            <Outcome message={message} />
            {answered && <Claims message={message} onOpen={onOpen} />}
            {answered && <Steps message={message} />}
            {message.leftOut > 0 && <Typography variant="caption" color="text.secondary">{count(message.leftOut, 'record was', 'records were')} left out: the text reads like orders to an AI.</Typography>}
            {message.dropped > 0 && <Typography variant="caption" color="text.secondary">{count(message.dropped, 'statement', 'statements')} without a source removed.</Typography>}
            <Sources message={message} onOpen={onOpen} />
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
              {mayAsk && <Button size="small" color="inherit" disabled={busy} onClick={() => void change(() => askAgain(org.slug, message.id, {}))}>Ask again</Button>}
              {mayAsk && message.depth === 'quick' && (
                <Button size="small" color="inherit" disabled={busy} onClick={() => void change(() => askAgain(org.slug, message.id, { depth: 'thorough' }))}>Look deeper</Button>
              )}
              {answered && (
                <>
                  <Button size="small" color="inherit" onClick={() => void copy()}>Copy</Button>
                  <Button size="small" color="inherit" disabled={busy} aria-pressed={message.saved} onClick={() => void change(() => save(org.slug, message.id, !message.saved), message.saved ? 'Removed from saved answers.' : 'Answer saved.')}>
                    {message.saved ? 'Saved' : 'Save'}
                  </Button>
                  <Button size="small" color="inherit" onClick={() => setNoting(true)}>Add to library</Button>
                  {(['helpful', 'not-helpful'] as const).map((r) => (
                    <Button key={r} size="small" color="inherit" variant={message.rating === r ? 'outlined' : 'text'} disabled={busy} aria-pressed={message.rating === r} onClick={() => void change(() => rate(org.slug, message.id, message.rating === r ? '' : r))}>
                      {r === 'helpful' ? 'Helpful' : 'Not helpful'}
                    </Button>
                  ))}
                  <Typography variant="caption" color="text.secondary">
                    {[message.model, count(message.tokens, 'token', 'tokens'), count(message.seconds, 'second', 'seconds'), when(message.askedAt)].filter(Boolean).join(' · ')}
                  </Typography>
                </>
              )}
            </Stack>
            {answered && onAsk && mayAsk && message.followUps.length > 0 && (
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }} role="group" aria-label="Ask next">
                {message.followUps.map((q) => <Button key={q} size="small" variant="outlined" color="inherit" onClick={() => onAsk(q)}>{q}</Button>)}
              </Stack>
            )}
            {noting && (
              <NoteForm
                note={null} draft={{ title: message.question.slice(0, 160), body: message.claims.map((c) => c.text).join('\n') }} mayPublish={mayPublish}
                onClose={() => setNoting(false)} onSaved={() => setNoting(false)}
              />
            )}
          </>
        )}
    </Stack>
  );
}
