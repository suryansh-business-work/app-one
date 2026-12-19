import { errorMessage, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { Explained } from './api.ts';

type Props = Readonly<{ path: string; body?: unknown; label: string }>;

/**
 * Asks the AI to put the figures on this page into words. It is given those figures and nothing else, and numbers it
 * writes that are not among them are named under the text.
 */
export function Explain({ path, body, label }: Props) {
  const [answer, setAnswer] = useState<Explained | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setAnswer(await request<Explained>(path, { method: 'POST', body }));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1}>
      <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void ask()} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Thinking…' : label}</Button>
      <div aria-live="polite">
        {problem && <Alert severity="error">{problem}</Alert>}
        {answer && (
          <Stack spacing={1}>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{answer.text}</Typography>
            <Typography variant="caption" color="text.secondary">Written by AI from the figures shown here only. It can say what moved, not prove why.</Typography>
            {answer.unsupported.length > 0 && <Alert severity="warning">{`Check these numbers, they are not among the figures: ${answer.unsupported.join(', ')}.`}</Alert>}
          </Stack>
        )}
      </div>
    </Stack>
  );
}
