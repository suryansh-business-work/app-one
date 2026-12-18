/** Where a customer rates a closed ticket, from the link in its email: 1 to 5 and a comment, once. */
import { ApiError, errorMessage, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Rating from '@mui/material/Rating';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { stars } from './publicKit.tsx';

/** The ticket a rating link is about. */
export type Rated = { ticketNo: string; subject: string | null; rated: boolean; open: boolean };

const THANKS = 'Thank you! Your rating was sent.';

export function RatingPage({ path, org, page }: Readonly<{ path: string; org: string; page: Rated }>) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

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
      <Typography variant="subtitle1" component="p">{org}</Typography>
      <Typography variant="h5" component="h1">How did we do?</Typography>
      <Typography variant="body2" color="text.secondary">Ticket {page.ticketNo}{page.subject ? `: ${page.subject}` : ''}</Typography>
      {done ? <Alert severity="success">{THANKS}</Alert> : page.rated ? <Alert severity="info">This ticket is already rated. Thank you!</Alert> : page.open ? (
        <Alert severity="info">This ticket is open again. You can rate it when it is closed.</Alert>
      ) : (
        <>
          <Rating name="rating" size="large" value={rating} onChange={(_, v) => setRating(v)} getLabelText={stars} />
          <TextField label="Anything to add? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} multiline minRows={3} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          {problem && <Alert severity="error">{problem}</Alert>}
          <Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()} sx={{ alignSelf: 'flex-start' }}>{busy ? 'Sending…' : 'Send rating'}</Button>
        </>
      )}
    </Stack>
  );
}
