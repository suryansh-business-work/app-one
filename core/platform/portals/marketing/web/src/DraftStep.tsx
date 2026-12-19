/** AI for one step of a sequence: say what it is about, and it writes the email or direct message into the form. */
import { errorMessage, orgApi, request, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import type { Step } from './api.ts';

export type Written = { subject: string; body: string };

export function DraftStep({ n, kind, sequence, before, onWritten }: Readonly<{ n: number; kind: Step['kind']; sequence: string; before: string[]; onWritten: (w: Written) => void }>) {
  const { org } = usePortal();
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const write = async () => {
    setBusy(true);
    setProblem('');
    try {
      onWritten(await request<Written>(`${orgApi(org.slug)}/sequences/draft`, { method: 'POST', body: { kind, about, sequence, before } }));
      setOpen(false);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (!open) return <div><Button size="small" onClick={() => setOpen(true)} aria-label={`Write with AI: step ${n}`}>Write with AI</Button></div>;
  return (
    <Stack spacing={1}>
      <TextField label={`What step ${n} is about`} value={about} onChange={(e) => setAbout(e.target.value)} helperText="It replaces what is written in this step. Read it before you save." size="small" fullWidth multiline />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="contained" disabled={busy || !about.trim()} onClick={() => void write()}>{busy ? 'Writing…' : 'Write it'}</Button>
        <Button size="small" onClick={() => setOpen(false)} aria-label={`Close AI for step ${n}`}>Close</Button>
      </Stack>
    </Stack>
  );
}
