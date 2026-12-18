/**
 * Tickets: the queue as a table (any column's filter and sort, urgent first, many tickets changed at once), a new
 * ticket, and one ticket's page (`?ticket=<id>`): the conversation with files, replies and internal notes, status,
 * priority, category and assignee, the first-reply time, reopening within the window, the customer's rating and
 * history, and the transcript. Both keep themselves up to date, and a ticket given to you says so with a sound.
 */
import {
  Card, check, errorMessage, formatDateTime, FormDialog, KeyValues, notify, notifySuccess, notifyWarning, SectionHeader, StaffPicker, useApi, useChoices, useOrgStream, usePortal,
  type BulkAction, type ColumnFilter, type FileValue, type PortalRecord, type TableSelection,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  changeTickets, linkPayment, num, openTicket, rateTicket, ratingLink, reopenTicket, replyToTicket, setTicketStatus, str, ticketPath, triageTicket,
  type NewTicket, type TicketChange, type TicketDetail,
} from './api.ts';
import { Attach, CHANNELS, Chip, Empty, filesOf, labelOf, Loading, Message, PRIORITIES, Problem, SelectField, SLA_TEXT, TICKET_STATUSES, useParam, wasRead } from './common.tsx';
import { CustomerCard } from './Customers.tsx';
import { chime, useLiveReload } from './live.ts';
import { QueueTable, type Cells } from './QueueTable.tsx';
import { feedbackSchema, reasonSchema, replySchema, ticketSchema } from './schemas.ts';
import { TranscriptMenu } from './Transcript.tsx';

export function Tickets({ title }: Readonly<{ title: string }>) {
  const [open, setOpen] = useParam('ticket');
  useOrgStream({
    'support.assigned': (data) => {
      const a = data as { ticketNo: string; subject: string; by: string };
      notify(`${a.by} gave you ticket ${a.ticketNo}: ${a.subject}`);
      chime();
    },
  });
  if (open) return <TicketPage key={open} id={open} onBack={() => setOpen(null)} />;
  return <TicketQueue title={title} onOpen={setOpen} />;
}

const SHOWN = ['ticketNo', 'subject', 'customer', 'channel', 'priority', 'status', 'assignee', 'lastMessageAt', 'createdAt'];
const CELLS: Cells = {
  customer: (t) => str(t.values.customer) || str(t.values.email) || '—',
  priority: (t) => <Chip value={t.values.priority} />,
  status: (t) => <Chip value={t.values.status} />,
  assignee: (t) => str(t.values.assignee) || 'Unassigned',
};

const tickets = (n: number) => `${n} ${n === 1 ? 'ticket' : 'tickets'}`;

function TicketQueue({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { org, session } = usePortal();
  const [mine, setMine] = useState(false);
  const [urgentFirst, setUrgentFirst] = useState(false);
  const [creating, setCreating] = useState(false);
  const [changing, setChanging] = useState<TableSelection<PortalRecord> | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const me = session.user.email;

  const change = useCallback(async (selection: TableSelection<PortalRecord>, to: TicketChange) => {
    const { changed, failed } = await changeTickets(org.slug, selection, to, urgentFirst);
    const done = `${tickets(changed)} changed`;
    if (failed.length) notifyWarning(`${done}, ${failed.length} could not be: ${failed[0]!.error}`);
    else notifySuccess(`${done}.`);
    reload.current?.();
  }, [org.slug, urgentFirst]);
  const actions = useMemo<BulkAction<PortalRecord>[]>(() => [
    { id: 'change', label: 'Change…', keepSelection: true, run: setChanging },
    { id: 'mine', label: 'Assign to me', confirm: (n) => `Assign ${tickets(n)} to you?`, run: (s) => change(s, { assignee: me }) },
  ], [change, me]);

  const filters: ColumnFilter[] = mine ? [{ field: 'assignee', op: 'eq', value: me }] : [];
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Every customer conversation, with its first-reply time."
        actions={<Button variant="contained" color="inherit" onClick={() => setCreating(true)}>New ticket</Button>}
      />
      <QueueTable
        module="tickets"
        ariaLabel="Tickets"
        shown={SHOWN}
        cells={CELLS}
        createdLabel="Opened"
        statuses={TICKET_STATUSES}
        filters={filters}
        urgentFirst={urgentFirst}
        onOpen={onOpen}
        emptyText="No tickets match."
        searchPlaceholder="Subject, customer or email"
        bulkActions={actions}
        reloadRef={reload}
        extra={
          <>
            <ToggleButtonGroup size="small" exclusive value={mine ? 'mine' : 'all'} onChange={(_, v: string | null) => v && setMine(v === 'mine')} aria-label="Whose tickets">
              <ToggleButton value="all">All</ToggleButton>
              <ToggleButton value="mine">Assigned to me</ToggleButton>
            </ToggleButtonGroup>
            <FormControlLabel control={<Switch checked={urgentFirst} onChange={(e) => setUrgentFirst(e.target.checked)} />} label="Urgent and overdue first" />
          </>
        }
      />
      {changing && (
        <ChangeDialog
          selection={changing}
          onClose={() => setChanging(null)}
          onSubmit={async (to) => {
            await change(changing, to);
            setChanging(null);
          }}
        />
      )}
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

/** One change for every chosen ticket. Each customer and new assignee is told as if it was done on the ticket's page. */
function ChangeDialog({ selection, onClose, onSubmit }: Readonly<{ selection: TableSelection<PortalRecord>; onClose: () => void; onSubmit: (change: TicketChange) => Promise<void> }>) {
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  return (
    <FormDialog
      title={`Change ${tickets(selection.count)}`}
      description="Customers are told when their ticket is resolved or closed."
      submitLabel="Change"
      disabled={!status && !priority && !assignee}
      onClose={onClose}
      onSubmit={() => onSubmit({ ...(status ? { status } : {}), ...(priority ? { priority } : {}), ...(assignee ? { assignee } : {}) })}
    >
      <SelectField label="Status" value={status} onChange={setStatus} options={TICKET_STATUSES} all="Leave as it is" />
      <SelectField label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} all="Leave as it is" />
      <StaffPicker label="Assign to" value={assignee} onChange={(m) => setAssignee(m?.email ?? null)} helperText="Leave empty to keep each one." />
    </FormDialog>
  );
}

const blank: NewTicket = { subject: '', customer: '', email: '', phone: '', channel: 'email', category: 'question', priority: 'medium', description: '', assignee: '' };

type TextKey = Exclude<keyof NewTicket, 'attachments'>;

export function NewTicketDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const categories = useChoices('tickets', 'category');
  const [draft, setDraft] = useState<NewTicket>(() => ({ ...blank, category: categories.initial('question') }));
  const [files, setFiles] = useState<FileValue[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: TextKey) => (value: string) => setDraft((old) => ({ ...old, [key]: value }));
  const field = (key: TextKey, label: string, extra: object = {}) => (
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
        const made = await openTicket(org.slug, { ...checked.value, attachments: files });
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
      <Attach module="ticket-replies" files={files} onChange={setFiles} />
      <StaffPicker label="Assign to" value={draft.assignee || null} onChange={(m) => set('assignee')(m?.email ?? '')} error={Boolean(errors.assignee)} helperText={errors.assignee ?? 'Leave empty to keep it in the queue.'} />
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
  const [files, setFiles] = useState<FileValue[]>([]);
  useLiveReload(['tickets', 'ticket-replies'], loaded.reload, (e) => e.module === 'ticket-replies' || e.id === id);
  useEffect(() => setFresh(null), [loaded.data]);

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
    const checked = check(replySchema(files.length), { body });
    if (!checked.ok) {
      setBodyError(checked.errors.body);
      return;
    }
    setBodyError(undefined);
    if (await act(() => replyToTicket(org.slug, id, { body: checked.value.body, role: mode, attachments: files }))) {
      setBody('');
      setFiles([]);
    }
  };

  const copyLink = async () => {
    try {
      const { url } = await ratingLink(org.slug, id);
      await navigator.clipboard.writeText(url);
      notifySuccess('The rating link is copied. The customer can use it once.');
    } catch (error) {
      setProblem(errorMessage(error));
    }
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
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
            <TranscriptMenu path={ticketPath(org.slug, id)} email={str(v.email)} />
            {isDone(status) && !data.reopen.expired && <Button color="inherit" onClick={() => setDialog('reopen')}>Reopen</Button>}
            {isDone(status) && num(v.rating) === null && <Button color="inherit" onClick={() => setDialog('feedback')}>Record rating</Button>}
            {isDone(status) && num(v.rating) === null && <Button color="inherit" onClick={() => void copyLink()}>Copy rating link</Button>}
          </Stack>
        }
      />
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, alignItems: 'start' }}>
        <Card title="Conversation">
          <Stack spacing={1} sx={{ mb: 2 }}>
            {data.replies.length === 0 ? <Empty>No messages yet.</Empty> : data.replies.map((r) => (
              <Message key={r.id} who={who(r)} when={formatDateTime(r.createdAt)} body={str(r.values.body)} kind={kindOf(r)} files={filesOf(r.values.attachments)} read={str(r.values.role) === 'agent' && wasRead(r.createdAt, v.customerReadAt)} />
            ))}
          </Stack>
          <Stack spacing={1}>
            <ToggleButtonGroup size="small" exclusive disabled={busy} value={mode} onChange={(_, m: 'agent' | 'note' | null) => m && setMode(m)} aria-label="Reply or note">
              <ToggleButton value="agent">Reply to customer</ToggleButton>
              <ToggleButton value="note">Internal note</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              label={mode === 'agent' ? 'Reply' : 'Note'}
              value={body}
              disabled={busy}
              onChange={(e) => setBody(e.target.value)}
              multiline
              minRows={3}
              size="small"
              error={Boolean(bodyError)}
              helperText={bodyError ?? (mode === 'note' ? 'Only your team sees notes.' : str(v.email) ? `Emailed to ${str(v.email)}.` : 'The customer has no email on file.')}
            />
            <Attach module="ticket-replies" files={files} onChange={setFiles} />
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
              <StaffPicker label="Assignee" value={str(v.assignee) || null} disabled={busy} onChange={(m) => void act(() => triageTicket(org.slug, id, { assignee: m?.email ?? '' }))} />
              {str(v.assignee) !== session.user.email && (
                <Button size="small" disabled={busy} onClick={() => void act(() => triageTicket(org.slug, id, { assignee: session.user.email }))}>Assign to me</Button>
              )}
            </Stack>
          </Card>
          <PaymentCard key={str(v.paymentRef)} ticket={t} busy={busy} onSave={(reference) => void act(() => linkPayment(org.slug, id, reference))} />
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
          <CustomerCard email={str(v.email)} phone={str(v.phone)} ticket={id} />
        </Stack>
      </Box>
      {dialog === 'reopen' && <ReopenDialog onClose={() => setDialog(null)} onSubmit={async (reason) => { setFresh(await reopenTicket(org.slug, id, reason)); setDialog(null); }} />}
      {dialog === 'feedback' && <FeedbackDialog onClose={() => setDialog(null)} onSubmit={async (b) => { setFresh(await rateTicket(org.slug, id, b)); setDialog(null); }} />}
      {data.reopen.expired && <Typography variant="body2" color="text.secondary">The {data.reopen.days}-day reopen window has passed: a new message needs a new ticket.</Typography>}
    </Stack>
  );
}

/** The payment, refund or order a ticket is about. Finance and the shop keep its status, and a finished refund resolves the ticket. */
function PaymentCard({ ticket, busy, onSave }: Readonly<{ ticket: PortalRecord; busy: boolean; onSave: (reference: string) => void }>) {
  const kept = str(ticket.values.paymentRef);
  const status = str(ticket.values.paymentStatus);
  const [reference, setReference] = useState(kept);
  return (
    <Card title="Payment" action={kept ? <Chip value={status || 'Not heard yet'} /> : undefined}>
      <Stack spacing={1}>
        <TextField
          label="Payment, refund or order"
          value={reference}
          disabled={busy}
          onChange={(e) => setReference(e.target.value)}
          size="small"
          slotProps={{ htmlInput: { maxLength: 120 } }}
          helperText="Its reference. The customer hears when a refund is done, and the ticket is resolved."
        />
        {reference.trim() !== kept && <Box><Button size="small" disabled={busy} onClick={() => onSave(reference.trim())}>{reference.trim() ? 'Follow this payment' : 'Take it off'}</Button></Box>}
      </Stack>
    </Card>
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
