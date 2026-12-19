/** Where a customer rates a closed ticket, from the link in its email: 1 to 5 and a comment, once. */
import { Form, FormSubmit, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { RatingComment, Stars, useRating } from './publicKit.tsx';

/** The ticket a rating link is about. */
export type Rated = { ticketNo: string; subject: string | null; rated: boolean; open: boolean };

const THANKS = 'Thank you! Your rating was sent.';

export function RatingPage({ path, org, page }: Readonly<{ path: string; org: string; page: Rated }>) {
  const [done, setDone] = useState(false);
  const form = useRating(async (rating, comment) => {
    await request(path, { method: 'POST', body: { rating, comment } });
    setDone(true);
  });

  return (
    <Stack spacing={2}>
      <Typography variant="subtitle1" component="p">{org}</Typography>
      <Typography variant="h5" component="h1">How did we do?</Typography>
      <Typography variant="body2" color="text.secondary">Ticket {page.ticketNo}{page.subject ? `: ${page.subject}` : ''}</Typography>
      {done ? <Alert severity="success">{THANKS}</Alert> : page.rated ? <Alert severity="info">This ticket is already rated. Thank you!</Alert> : page.open ? (
        <Alert severity="info">This ticket is open again. You can rate it when it is closed.</Alert>
      ) : (
        <Form form={form}>
          <Stars size="large" />
          <RatingComment minRows={3} />
          <FormSubmit busyLabel="Sending…" sx={{ alignSelf: 'flex-start' }}>Send rating</FormSubmit>
        </Form>
      )}
    </Stack>
  );
}
