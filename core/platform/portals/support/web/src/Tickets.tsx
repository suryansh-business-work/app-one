/**
 * Tickets: the queue with its filters, a new ticket, and one ticket's page (`?ticket=<id>`): the conversation,
 * replies and internal notes, status, priority, category and assignee, the first-reply time, reopening within the
 * window, the customer's rating and the transcript.
 */
import { Card, check, errorMessage, formatDateTime, FormDialog, KeyValues, SectionHeader, useApi, useChoices, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  listPath, num, openTicket, rateTicket, reopenTicket, replyToTicket, setTicketStatus, str, ticketPath, ticketTranscript, triageTicket,
  type NewTicket, type TicketDetail,
} from './api.ts';
import { CHANNELS, Chip, Empty, labelOf, Loading, Message, PRIORITIES, Problem, SelectField, SLA_TEXT, TICKET_STATUSES, useParam } from './common.tsx';
import { feedbackSchema, reasonSchema, replySchema, ticketSchema } from './schemas.ts';

export function Tickets({ title }: Readonly<{ title: string }>) {
  const [open, setOpen] = useParam('ticket');
  if (open) return <TicketPage id={open} onBack={() => setOpen(null)} />;
  return <TicketQueue title={title} onOpen={setOpen} />;
}

function TicketQueue({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org, session } = usePortal();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const filters: Record<string, string> = { status, priority, ...(mine ? { assignee: session.user.email } : {}) };
  const list = useApi<RecordPage>(listPath(org.slug, 'tickets', filters, q, { field: 'createdAt', dir: 'desc' }));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Every customer conversation, with its first-reply time."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New ticket</Button>}
      />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr 1fr auto' }, alignItems: 'center' }}>
        <TextField label="Search" value={q} onChange={(e) => setQ(e.target.value)} size="small" placeholder="Subject, customer or email" />
        <SelectField label="Status" value={status} onChange={setStatus} options={TICKET_STATUSES} all="All statuses" />
        <SelectField label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} all="All priorities" />
        <ToggleButtonGroup size="small" exclusive value={mine ? 'mine' : 'all'} onChange={(_, v: string | null) => v && setMine(v === 'mine')} aria-label="Whose tickets">
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="mine">Assigned to me</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : !list.data?.items.length ? (
          <Empty>No tickets match.</Empty>
        ) : (
          <Table size="small" aria-label="Tickets">
            <TableHead>
              <TableRow>
                <TableCell>Ticket</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Customer</TableCell>
                <TableCell>Priority</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Assignee</TableCell>
                <TableCell>Last message</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data?.items.map((t) => (
                <TableRow key={t.id} hover sx={{ cursor: 'pointer' }} onClick={() => onOpen(t.id)}>
                  <TableCell>{str(t.values.ticketNo) || '—'}</TableCell>
                  <TableCell><Button size="small" onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>{str(t.values.subject)}</Button></TableCell>
                  <TableCell>{str(t.values.customer) || str(t.values.email) || '—'}</TableCell>
                  <TableCell><Chip value={t.values.priority} /></TableCell>
                  <TableCell><Chip value={t.values.status} /></TableCell>
                  <TableCell>{str(t.values.assignee) || 'Unassigned'}</TableCell>
                  <TableCell>{str(t.values.lastMessageAt) ? formatDateTime(str(t.values.lastMessageAt)) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {creating && (
        <NewTicketDialog
          onClose={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false);
            onOpen(id);
          }}
        />
      )}
    </Stack>
  );
}

const blank: NewTicket = { subject: '', customer: '', email: '', phone: '', channel: 'email', category: 'question', priority: 'medium', description: '', assignee: '' };

export function NewTicketDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const categories = useChoices('tickets', 'category');
  const [draft, setDraft] = useState<NewTicket>(() => ({ ...blank, category: categories.initial('question') }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof NewTicket) => (value: string) => setDraft((old) => ({ ...old, [key]: value }));
  const field = (key: keyof NewTicket, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => set(key)(e.target.value)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  return (
    <FormDialog
      title="New ticket"
      submitLabel="Open ticket"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(ticketSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const made = await openTicket(org.slug, checked.value);
        onDone(made.ticket.id);
      }}
    >
      {field('subject', 'Subject')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {field('customer', 'Customer name')}
        {field('email', 'Customer email')}
        {field('phone', 'Phone')}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <SelectField label="Channel" value={draft.channel} onChange={set('channel')} options={CHANNELS} />
        <SelectField label="Category" value={draft.category} onChange={set('category')} options={categories.offered(draft.category)} error={errors.category} />
        <SelectField label="Priority" value={draft.priority} onChange={set('priority')} options={PRIORITIES} error={errors.priority} />
      </Stack>
      {field('description', 'Message', { multiline: true, minRows: 4 })}
      {field('assignee', 'Assign to (email)', { helperText: errors.assignee ?? 'Leave empty to keep it in the queue.' })}
    </FormDialog>
  );
}

const isDone = (status: string) => status === 'resolved' || status === 'closed';

export function TicketPage({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org, session } = usePortal();
  const categories = useChoices('tickets', 'category');
  const loaded = useApi<TicketDetail>(ticketPath(org.slug, id));
  const [fresh, setFresh] = useState<TicketDetail | null>(null);
  const [mode, setMode] = useState<'agent' | 'note'>('agent');
  const [body, setBody] = useState('');
  const [bodyError, setBodyError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'reopen' | 'feedback' | null>(null);
  const [assignee, setAssignee] = useState<string | null>(null);

  const data = fresh ?? loaded.data;
  if (!data) return loaded.error && !loaded.loading ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />;
  const t = data.ticket;
  const v = t.values;
  const status = str(v.status);

  const act = async (run: () => Promise<TicketDetail>) => {
    setProblem(null);
    setBusy(true);
    try {
      setFresh(await run());
      return true;
    } catch (error) {
      setProblem(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const checked = check(replySchema, { body });
    if (!checked.ok) {
      setBodyError(checked.errors.body);
      return;
    }
    setBodyError(undefined);
    if (await act(() => replyToTicket(org.slug, id, { body: checked.value.body, role: mode }))) setBody('');
  };

  const who = (r: PortalRecord) => str(r.values.author) || 'Someone';
  const kindOf = (r: PortalRecord) => {
    const role = str(r.values.role);
    return role === 'note' ? 'note' : role === 'system' ? 'system' : role === 'customer' ? 'theirs' : 'mine';
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Button size="small" onClick={onBack}>← All tickets</Button>
      </Box>
      <SectionHeader
        title={`${data.ticketNo} · ${str(v.subject)}`}
        description={SLA_TEXT[data.sla.state]}
        actions={
          <Stack direction="row" spacing={1}>
            <Button href={ticketTranscript(org.slug, id)} color="inherit">Transcript</Button>
            {isDone(status) && !data.reopen.expired && <Button color="inherit" onClick={() => setDialog('reopen')}>Reopen</Button>}
            {isDone(status) && num(v.rating) === null && <Button color="inherit" onClick={() => setDialog('feedback')}>Record rating</Button>}
          </Stack>
        }
      />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, alignItems: 'start' }}>
        <Card title="Conversation">
          <Stack spacing={1} sx={{ mb: 2 }}>
            {data.replies.length === 0 ? <Empty>No messages yet.</Empty> : data.replies.map((r) => (
              <Message key={r.id} who={who(r)} when={formatDateTime(r.createdAt)} body={str(r.values.body)} kind={kindOf(r)} />
            ))}
          </Stack>
          <Stack spacing={1}>
            <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, m: 'agent' | 'note' | null) => m && setMode(m)} aria-label="Reply or note">
              <ToggleButton value="agent">Reply to customer</ToggleButton>
              <ToggleButton value="note">Internal note</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              label={mode === 'agent' ? 'Reply' : 'Note'}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              multiline
              minRows={3}
              size="small"
              error={Boolean(bodyError)}
              helperText={bodyError ?? (mode === 'note' ? 'Only your team sees notes.' : str(v.email) ? `Emailed to ${str(v.email)}.` : 'The customer has no email on file.')}
            />
            <Box>
              <Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()}>{mode === 'agent' ? 'Send reply' : 'Add note'}</Button>
            </Box>
          </Stack>
        </Card>
        <Stack spacing={2}>
          <Card title="Ticket">
            <Stack spacing={1.5}>
              <SelectField label="Status" value={status} options={TICKET_STATUSES} disabled={busy} onChange={(s) => void act(() => setTicketStatus(org.slug, id, s))} />
              <SelectField label="Priority" value={str(v.priority)} options={PRIORITIES} disabled={busy} onChange={(p) => void act(() => triageTicket(org.slug, id, { priority: p }))} />
              <SelectField label="Category" value={str(v.category)} options={categories.offered(str(v.category))} disabled={busy} onChange={(c) => void act(() => triageTicket(org.slug, id, { category: c }))} />
              <Stack direction="row" spacing={1}>
                <TextField label="Assignee" size="small" fullWidth value={assignee ?? str(v.assignee)} onChange={(e) => setAssignee(e.target.value)} />
                <Button size="small" disabled={busy} onClick={() => void act(() => triageTicket(org.slug, id, { assignee: assignee ?? str(v.assignee) })).then(() => setAssignee(null))}>Assign</Button>
              </Stack>
              {str(v.assignee) !== session.user.email && (
                <Button size="small" disabled={busy} onClick={() => void act(() => triageTicket(org.slug, id, { assignee: session.user.email }))}>Assign to me</Button>
              )}
            </Stack>
          </Card>
          <Card title="Details">
            <KeyValues
              columns={1}
              items={[
                ['Customer', str(v.customer) || '—'],
                ['Email', str(v.email) || '—'],
                ['Phone', str(v.phone) || '—'],
                ['Channel', labelOf(CHANNELS, v.channel)],
                ['Opened', formatDateTime(t.createdAt)],
                ['First reply due', data.sla.dueAt ? formatDateTime(data.sla.dueAt) : '—'],
                ['First replied', data.sla.firstResponseAt ? formatDateTime(data.sla.firstResponseAt) : 'Not yet'],
                ['Response time', <Chip key="sla" value={data.sla.state} />],
                ['Reopened', String(num(v.reopenCount) ?? 0)],
                ['Rating', num(v.rating) === null ? '—' : `${num(v.rating)}/5${str(v.feedback) ? ` · ${str(v.feedback)}` : ''}`],
                ...(data.reopen.deadline ? [['Can reopen until', formatDateTime(data.reopen.deadline)] as [string, string]] : []),
              ]}
            />
          </Card>
        </Stack>
      </Box>
      {dialog === 'reopen' && <ReopenDialog onClose={() => setDialog(null)} onSubmit={async (reason) => { setFresh(await reopenTicket(org.slug, id, reason)); setDialog(null); }} />}
      {dialog === 'feedback' && <FeedbackDialog onClose={() => setDialog(null)} onSubmit={async (b) => { setFresh(await rateTicket(org.slug, id, b)); setDialog(null); }} />}
      {data.reopen.expired && <Typography variant="body2" color="text.secondary">The {data.reopen.days}-day reopen window has passed: a new message needs a new ticket.</Typography>}
    </Stack>
  );
}

export function ReopenDialog({ onClose, onSubmit, title = 'Reopen ticket' }: Readonly<{ onClose: () => void; onSubmit: (reason: string) => Promise<void>; title?: string }>) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={title}
      submitLabel="Reopen"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(reasonSchema, { reason });
        if (!checked.ok) return { fields: checked.errors };
        await onSubmit(checked.value.reason);
      }}
    >
      <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} size="small" error={Boolean(errors.reason)} helperText={errors.reason ?? 'Shown in the conversation.'} />
    </FormDialog>
  );
}

function FeedbackDialog({ onClose, onSubmit }: Readonly<{ onClose: () => void; onSubmit: (b: { rating: number; comment: string }) => Promise<void> }>) {
  const [rating, setRating] = useState('');
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Customer rating"
      description="What the customer said when asked how we did."
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(feedbackSchema, { rating: rating === '' ? Number.NaN : Number(rating), comment });
        if (!checked.ok) return { fields: checked.errors };
        await onSubmit(checked.value);
      }}
    >
      <TextField label="Rating (1-5)" type="number" value={rating} onChange={(e) => setRating(e.target.value)} size="small" error={Boolean(errors.rating)} helperText={errors.rating} />
      <TextField label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} multiline minRows={2} size="small" error={Boolean(errors.comment)} helperText={errors.comment} />
    </FormDialog>
  );
}
