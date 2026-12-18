/**
 * Where a customer rates a closed ticket, from the link in its email: 1 to 5 and a comment, once. A used, expired or
 * wrong link says so.
 */
import { ApiError, errorMessage, Loading, request, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Rating from '@mui/material/Rating';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

type Answer = { org: { name: string; logo: string | null }; page: { ticketNo: string; subject: string | null; rated: boolean; open: boolean } };

const THANKS = 'Thank you! Your rating was sent.';

/** What a link that does not open says. */
function closedText(error: Error): string {
  if (!(error instanceof ApiError) || error.status >= 500) return 'This page could not be opened. Please try again in a moment.';
  const status = (error.body as { status?: string } | null)?.status;
  if (status === 'used') return 'This ticket is already rated. Thank you!';
  if (status === 'expired') return 'This link has expired.';
  return 'This link is not valid.';
}

export function RatingPage({ token }: Readonly<{ token: string }>) {
  const path = `/api/t/${encodeURIComponent(token)}`;
  const loaded = useApi<Answer>(path);
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (loaded.error) return <Alert severity="info">{closedText(loaded.error)}</Alert>;
  if (!loaded.data) return <Loading />;
  const { org, page } = loaded.data;

  const send = async () => {
    if (!rating) {
      setProblem('Pick 1 to 5 stars.');
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      await request(path, { method: 'POST', body: { rating, comment: comment.trim() } });
      setDone(true);
    } catch (error) {
      setProblem((error instanceof ApiError && error.fields.rating) || errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Typography variant="subtitle1" component="p">{org.name}</Typography>
      <Typography variant="h5" component="h1">How did we do?</Typography>
      <Typography variant="body2" color="text.secondary">Ticket {page.ticketNo}{page.subject ? `: ${page.subject}` : ''}</Typography>
      {done ? <Alert severity="success">{THANKS}</Alert> : page.rated ? <Alert severity="info">This ticket is already rated. Thank you!</Alert> : page.open ? (
        <Alert severity="info">This ticket is open again. You can rate it when it is closed.</Alert>
      ) : (
        <>
          <Rating name="rating" size="large" value={rating} onChange={(_, v) => setRating(v)} getLabelText={(v) => `${v} ${v === 1 ? 'star' : 'stars'}`} />
          <TextField label="Anything to add? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} multiline minRows={3} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          {problem && <Alert severity="error">{problem}</Alert>}
          <Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Sending…' : 'Send rating'}</Button>
        </>
      )}
    </Stack>
  );
}
