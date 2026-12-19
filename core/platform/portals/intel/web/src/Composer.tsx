/** Where a question is written: the text (typed or spoken), files it is about, how deep to look and in which portals. */
import { notifyError } from '@dashapp/platform-ui';
import MicNoneOutlined from '@mui/icons-material/MicNoneOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type KeyboardEvent } from 'react';
import type { Depth, FileInput, Home } from './api.ts';
import { Attach } from './Attach.tsx';
import { count, DEPTHS, PickMany, SelectField } from './common.tsx';

export const MAX_QUESTION = 2000;

type Speech = {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
};

/** The browser's speech recognition, where it has one. */
function speechApi(): (new () => Speech) | undefined {
  const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** A button that writes what is said; nothing in a browser without speech recognition. */
function Mic({ disabled, onText }: Readonly<{ disabled: boolean; onText: (said: string) => void }>) {
  const [listening, setListening] = useState(false);
  const Api = speechApi();
  if (!Api) return null;
  const listen = () => {
    const speech = new Api();
    speech.lang = navigator.language;
    speech.interimResults = false;
    speech.onresult = (e) => onText(Array.from(e.results).map((r) => r[0]!.transcript).join(' '));
    speech.onerror = () => notifyError('Nothing was heard. Check that the browser may use the microphone.');
    speech.onend = () => setListening(false);
    setListening(true);
    speech.start();
  };
  return <IconButton aria-label={listening ? 'Listening…' : 'Speak your question'} disabled={disabled || listening} onClick={listen}><MicNoneOutlined /></IconButton>;
}

export type Choice = { depth: Depth; portals: string[] };

export function Composer({ home, text, onText, files, onFiles, choice, onChoice, busy, onSend }: Readonly<{
  home: Home;
  text: string;
  onText: (change: (now: string) => string) => void;
  files: FileInput[];
  onFiles: (files: FileInput[]) => void;
  choice: Choice;
  onChoice: (choice: Choice) => void;
  /** An answer is being written: one question at a time. */
  busy: boolean;
  onSend: (question: string) => void;
}>) {
  const none = home.leftToday === 0;
  const locked = !home.mayAsk || none;
  const ready = !busy && !locked && text.trim().length >= 2;
  const send = () => { if (ready) onSend(text.trim()); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    send();
  };
  let hint = 'Enter sends, Shift + Enter starts a new line.';
  if (!home.mayAsk) hint = 'In your organization only owners and admins ask questions. You can search.';
  else if (none) hint = 'You asked as many questions as one person may today. You can still search.';
  else if (home.leftToday !== null) hint = `${count(home.leftToday, 'question', 'questions')} left today.`;
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }}>
      <TextField
        fullWidth multiline maxRows={8} size="small" label={`Ask ${home.assistantName}`} value={text} disabled={locked}
        onChange={(e) => onText(() => e.target.value)} onKeyDown={onKey} slotProps={{ htmlInput: { maxLength: MAX_QUESTION } }}
      />
      {files.length > 0 && (
        <Stack direction="row" role="group" aria-label="Files for this question" sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
          {files.map((f, i) => <Chip key={`${i} ${f.name}`} size="small" label={f.name} onDelete={() => onFiles(files.filter((x) => x !== f))} />)}
        </Stack>
      )}
      <Stack direction="row" sx={{ mt: 1, flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <SelectField label="Depth" value={choice.depth} onChange={(v) => onChoice({ ...choice, depth: v as Depth })} options={DEPTHS} width={120} />
        <PickMany
          label="Sources" none="All sources" value={choice.portals} onChange={(portals) => onChoice({ ...choice, portals })}
          options={home.sources.map((s) => ({ value: s.id, label: `${s.name} (${s.records.toLocaleString()})` }))}
        />
        <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>{hint}</Typography>
        <Attach disabled={locked} files={files} onFiles={onFiles} />
        <Mic disabled={locked} onText={(said) => onText((now) => `${now}${now ? ' ' : ''}${said}`.slice(0, MAX_QUESTION))} />
        <IconButton aria-label="Ask" disabled={!ready} onClick={send}><SendOutlined /></IconButton>
      </Stack>
    </Paper>
  );
}
