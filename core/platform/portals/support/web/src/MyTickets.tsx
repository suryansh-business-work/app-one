/**
 * A customer's own tickets, from a personal link (`/s/<token>`): the list of everything their address asked, or one
 * ticket. They read the conversation, answer it, rate it when it is done, and open a new one from the list.
 */
import { ApiError, check, errorMessage, formatDateTime, request } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Chip, Empty } from './common.tsx';
import { Bubble, RateBox, type Said } from './publicKit.tsx';
import { customerTicketSchema, replySchema } from './schemas.ts';

export type TicketLine = { id: string; ticketNo: string; subject: string | null; status: string; openedAt: string; lastMessageAt: string | null };
export type CustomerTicket = TicketLine & { messages: Said[]; mayReply: boolean; done: boolean; rating: number | null };
type Answer = { result: { ticket: CustomerTicket } };

/** Asks the link's page to do something; the answer is the ticket as it stands then. */
const ask = async (path: string, body: Record<string, unknown>) => (await request<Answer>(path, { method: 'POST', body })).result.ticket;

export function MyTickets({ path, org, email, tickets }: Readonly<{ path: string; org: string; email: string; tickets: TicketLine[] }>) {
  const [lines, setLines] = useState(tickets);
  const [open, setOpen] = useState<CustomerTicket | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** Shows a ticket, and keeps its line in the list as it is now. */
  const show = (ticket: CustomerTicket) => {
    setLines((old) => (old.some((l) => l.id === ticket.id) ? old.map((l) => (l.id === ticket.id ? ticket : l)) : [ticket, ...old]));
    setOpen(ticket);
    setStarting(false);
  };
  const pick = async (id: string) => {
    setProblem(null);
    try {
      show(await ask(path, { action: 'open', ticket: id }));
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  if (open) {
    return (
      <Stack spacing={1.5}>
        <Box><Button size="small" onClick={() => setOpen(null)}>← All my tickets</Button></Box>
        <TicketView key={open.id} path={path} ticket={open} onChange={show} />
      </Stack>
    );
  }
  return (
    <Stack spacing={2}>
      <Typography variant="subtitle1" component="p">{org}</Typography>
      <Typography variant="h5" component="h1">My tickets</Typography>
      <Typography variant="body2" color="text.secondary">Everything {email} asked us. Do not share this page&apos;s link: who has it can read your tickets.</Typography>
      {problem && <Alert severity="error">{problem}</Alert>}
      {starting ? <NewTicket path={path} onDone={show} onCancel={() => setStarting(false)} /> : <Box><Button variant="contained" color="inherit" onClick={() => setStarting(true)}>New ticket</Button></Box>}
      {lines.length === 0 ? <Empty>No tickets.</Empty> : (
        <List aria-label="My tickets">
          {lines.map((l) => (
            <ListItem key={l.id} disablePadding secondaryAction={<Chip value={l.status} />}>
              <ListItemButton onClick={() => void pick(l.id)}>
                <ListItemText primary={l.subject ?? l.ticketNo} secondary={`${l.ticketNo} · ${formatDateTime(l.lastMessageAt ?? l.openedAt)}`} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
    </Stack>
  );
}

/** One ticket from its own link. */
export function OneTicket({ path, org, ticket }: Readonly<{ path: string; org: string; ticket: CustomerTicket }>) {
  const [now, setNow] = useState(ticket);
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle1" component="p">{org}</Typography>
      <TicketView path={path} ticket={now} onChange={setNow} />
    </Stack>
  );
}

function TicketView({ path, ticket, onChange }: Readonly<{ path: string; ticket: CustomerTicket; onChange: (ticket: CustomerTicket) => void }>) {
  const [body, setBody] = useState('');
  const [bodyError, setBodyError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (what: Record<string, unknown>) => {
    setProblem(null);
    setBusy(true);
    try {
      onChange(await ask(path, { ...what, ticket: ticket.id }));
      setBody('');
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const send = () => {
    const checked = check(replySchema(0), { body });
    setBodyError(checked.errors.body);
    if (checked.ok) void act({ action: 'reply', body: checked.value.body });
  };
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1">{ticket.subject ?? ticket.ticketNo}</Typography>
        <Chip value={ticket.status} />
      </Stack>
      <Typography variant="body2" color="text.secondary">Ticket {ticket.ticketNo}, opened {formatDateTime(ticket.openedAt)}</Typography>
      <Stack spacing={1} aria-label="Conversation" role="log">
        {ticket.messages.map((m) => <Bubble key={m.id} said={m} />)}
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
      {ticket.rating !== null ? <Alert severity="success">You gave us {ticket.rating} of 5. Thank you!</Alert> : ticket.done && <RateBox busy={busy} onSend={(rating, comment) => void act({ action: 'rate', rating, comment })} />}
      {ticket.mayReply ? (
        <Stack spacing={1}>
          <TextField
            label="Your answer"
            value={body}
            disabled={busy}
            onChange={(e) => setBody(e.target.value)}
            multiline
            minRows={3}
            error={Boolean(bodyError)}
            helperText={bodyError ?? (ticket.done ? 'Answering opens this ticket again.' : undefined)}
          />
          <Box><Button variant="contained" color="inherit" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send answer'}</Button></Box>
        </Stack>
      ) : <Alert severity="info">This ticket is closed for new messages. Please open a new one.</Alert>}
    </Stack>
  );
}

function NewTicket({ path, onDone, onCancel }: Readonly<{ path: string; onDone: (ticket: CustomerTicket) => void; onCancel: () => void }>) {
  const [draft, setDraft] = useState({ subject: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const checked = check(customerTicketSchema, draft);
    setErrors(checked.errors);
    setProblem(null);
    if (!checked.ok) return;
    setBusy(true);
    try {
      onDone(await ask(path, { action: 'new', ...checked.value }));
    } catch (error) {
      setErrors(error instanceof ApiError ? { ...error.fields, message: error.fields.description ?? '' } : {});
      setProblem(errorMessage(error));
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1.5} role="group" aria-label="New ticket">
      <TextField label="What is it about" value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} size="small" error={Boolean(errors.subject)} helperText={errors.subject} />
      <TextField label="Your message" value={draft.message} onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))} size="small" multiline minRows={4} error={Boolean(errors.message)} helperText={errors.message} />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" spacing={1}>
        <Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send'}</Button>
        <Button color="inherit" disabled={busy} onClick={onCancel}>Cancel</Button>
      </Stack>
    </Stack>
  );
}
