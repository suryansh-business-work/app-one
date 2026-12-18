/** Pieces the pages without sign-in share: one line of a conversation and the stars of a rating. */
import { formatDateTime } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Rating from '@mui/material/Rating';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

/** A message as the server gives it to a customer: the team by name, never by address. */
export type Said = { id: string; who: 'you' | 'team' | 'ai' | 'notice'; name: string | null; body: string | null; files: number; at: string };

const nameOf = (said: Said) => (said.who === 'you' ? 'You' : said.who === 'ai' ? `${said.name} (AI)` : said.name);

export function Bubble({ said, read = false }: Readonly<{ said: Said; read?: boolean }>) {
  if (said.who === 'notice') return <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center', textAlign: 'center' }}>{said.body}</Typography>;
  const mine = said.who === 'you';
  return (
    <Box sx={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', bgcolor: mine ? 'action.selected' : 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1 }}>
      <Typography variant="caption" color="text.secondary" component="div">{nameOf(said)} · {formatDateTime(said.at)}{read ? ' · Read' : ''}</Typography>
      {said.body && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{said.body}</Typography>}
      {said.files > 0 && <Typography variant="caption" color="text.secondary" component="div">{said.files === 1 ? '1 file' : `${said.files} files`} added</Typography>}
    </Box>
  );
}

export const stars = (n: number) => `${n} ${n === 1 ? 'star' : 'stars'}`;

/** 1 to 5 stars and a comment, once. */
export function RateBox({ busy, onSend }: Readonly<{ busy: boolean; onSend: (rating: number, comment: string) => void }>) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  return (
    <Stack spacing={1} role="group" aria-label="How did we do?">
      <Typography variant="subtitle2">How did we do?</Typography>
      <Rating name="rating" value={rating} onChange={(_, v) => setRating(v)} getLabelText={stars} />
      {rating !== null && (
        <>
          <TextField label="Anything to add? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} size="small" multiline minRows={2} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          <Box><Button size="small" disabled={busy} onClick={() => onSend(rating, comment.trim())}>Send rating</Button></Box>
        </>
      )}
    </Stack>
  );
}
