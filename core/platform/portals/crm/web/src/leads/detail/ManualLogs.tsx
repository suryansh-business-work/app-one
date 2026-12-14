/**
 * The Manual Logs tab: notes the team writes on a lead (rich text, @mentions email the tagged teammate), grouped by
 * day, newest first, with a date range; edit and delete for the author or an admin; deleted logs stay as a
 * placeholder; each log's history. Also the user details dialog that author links open.
 */
import {
  Card, Empty, errorMessage, FormDialog, formatDateTime, Loading, mentionsOf, notifyError, notifySuccess, plainTextOf, Problem,
  RichTextEditor, RichTextView, searchStaff, staffByEmails, StatusChip, useApi, useConfirm, usePortal, type MentionItem, type StaffMember,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { addNote, byDay, changeNote, deleteNote, inRange, notesPath, type ActivityEntry, type Note, type Notes, type Range } from './api.ts';

export const SUMMARY_MAX = 200;
export const BODY_MAX = 100_000;

const RANGES: Array<[Range, string]> = [['all', 'All time'], ['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']];

/** The people matching what was typed after "@" (CRM staff). */
export function staffMentions(org: string) {
  return (q: string, signal: AbortSignal): Promise<MentionItem[]> =>
    searchStaff(org, q, { limit: 8, signal }).then((list) => list.map((s) => ({ id: s.email, label: s.name || s.email, hint: s.email })));
}

export function UserDetailsDialog({ email, onClose }: Readonly<{ email: string; onClose: () => void }>) {
  const { org } = usePortal();
  const [person, setPerson] = useState<StaffMember | null | undefined>(undefined);
  useEffect(() => {
    const c = new AbortController();
    staffByEmails(org.slug, [email], c.signal).then((list) => setPerson(list[0] ?? null)).catch(() => setPerson(null));
    return () => c.abort();
  }, [org.slug, email]);
  const roles: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="user-details-title">
      <DialogTitle id="user-details-title">{person?.name || (person === null ? 'Unknown user' : email)}</DialogTitle>
      <DialogContent dividers>
        {person === undefined && <Loading />}
        {person === null && <Typography variant="body2" color="text.secondary">This person is no longer on the CRM team, so their contact details are hidden.</Typography>}
        {person && (
          <Stack spacing={1}>
            <Typography variant="body2"><strong>Email: </strong><Link href={`mailto:${person.email}`}>{person.email}</Link></Typography>
            <Typography variant="body2"><strong>Roles: </strong>{roles[person.role] ?? person.role}</Typography>
          </Stack>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

function Composer({ leadId, note, onClose, onSaved }: Readonly<{ leadId: string; note: Note | null; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [summary, setSummary] = useState(note?.summary ?? '');
  const [body, setBody] = useState(note?.bodyHtml ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mentions = useMemo(() => staffMentions(org.slug), [org.slug]);
  const submit = async () => {
    const text = plainTextOf(body).trim();
    if (!text && mentionsOf(body).length === 0) {
      setErrors({ bodyHtml: 'Write something in the log before saving.' });
      return;
    }
    if (summary.length > SUMMARY_MAX) {
      setErrors({ summary: `At most ${SUMMARY_MAX} characters.` });
      return;
    }
    const input = { summary: summary.trim(), bodyHtml: body, bodyText: text };
    if (note) await changeNote(org.slug, leadId, note.id, input);
    else await addNote(org.slug, leadId, input);
    notifySuccess(note ? 'Log updated.' : 'Log saved.');
    onSaved();
    onClose();
  };
  return (
    <FormDialog
      title={note ? 'Edit manual log' : 'New manual log'}
      submitLabel={note ? 'Save changes' : 'Save log'}
      busyLabel="Saving…"
      maxWidth="md"
      onSubmit={submit}
      onFieldErrors={setErrors}
      onClose={onClose}
    >
      <TextField
        label="Title (optional)"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        size="small"
        error={Boolean(errors.summary)}
        helperText={errors.summary ?? `${summary.length}/${SUMMARY_MAX}`}
        slotProps={{ htmlInput: { maxLength: SUMMARY_MAX } }}
      />
      <RichTextEditor
        label="Log"
        value={body}
        onChange={setBody}
        placeholder="Write what happened, what was agreed, what comes next…"
        mentions={mentions}
        maxLength={BODY_MAX}
        minHeight={180}
        error={Boolean(errors.bodyHtml)}
        helperText={errors.bodyHtml ?? 'Type @ and pick a teammate to tag them. They get an email when you save.'}
      />
    </FormDialog>
  );
}

const HISTORY_LABEL: Record<string, string> = { NOTE_CREATED: 'Created', NOTE_UPDATED: 'Updated', NOTE_DELETED: 'Deleted' };

function LogCard({ note, history, onEdit, onDelete, onOpenUser }: Readonly<{
  note: Note;
  history: ActivityEntry[];
  onEdit: () => void;
  onDelete: () => void;
  onOpenUser: (email: string) => void;
}>) {
  const [showHistory, setShowHistory] = useState(false);
  const edited = !note.deleted && note.updatedAt && note.updatedAt !== note.createdAt;
  return (
    <Card
      title={note.deleted ? undefined : note.summary || undefined}
      action={note.canChange ? (
        <Stack direction="row" spacing={0.5}>
          <Button size="small" onClick={onEdit}>Edit</Button>
          <Button size="small" color="error" onClick={onDelete}>Delete</Button>
        </Stack>
      ) : undefined}
    >
      <Stack spacing={1}>
        {note.deleted
          ? <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>This log was deleted</Typography>
          : <RichTextView html={note.bodyHtml} />}
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">
            by <Link component="button" type="button" variant="caption" onClick={() => onOpenUser(note.createdBy)}>{note.createdBy}</Link> · {formatDateTime(note.createdAt)}
          </Typography>
          {edited && <StatusChip label={`Edited ${formatDateTime(note.updatedAt!)}`} />}
          {history.length > 0 && (
            <Link component="button" type="button" variant="caption" onClick={() => setShowHistory((s) => !s)}>
              {showHistory ? 'Hide log activity' : 'Log activity'}
            </Link>
          )}
        </Stack>
        {showHistory && (
          <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2 }}>
            {history.map((h) => (
              <Stack component="li" direction="row" spacing={1} key={h.id} sx={{ alignItems: 'center' }}>
                <StatusChip label={HISTORY_LABEL[h.type] ?? h.type} tone={h.type === 'NOTE_DELETED' ? 'bad' : h.type === 'NOTE_CREATED' ? 'good' : 'info'} />
                <Typography variant="caption">{h.createdBy} · {formatDateTime(h.createdAt)}</Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(y!, m! - 1, d!));
}

export function ManualLogsTab({ leadId, onOpenUser, onChanged }: Readonly<{ leadId: string; onOpenUser: (email: string) => void; onChanged?: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const data = useApi<Notes>(notesPath(org.slug, leadId));
  const [range, setRange] = useState<Range>('all');
  const [editing, setEditing] = useState<Note | 'new' | null>(null);

  const reload = () => {
    data.reload();
    onChanged?.();
  };
  const remove = async (note: Note) => {
    const ok = await confirm({
      title: 'Delete this log?',
      message: 'The log is removed for everyone. A "This log was deleted" note stays in its place.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteNote(org.slug, leadId, note.id);
      notifySuccess('Log deleted.');
      reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };

  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const all = data.data!;
  const shown = all.logs.filter((n) => inRange(n.createdAt, range));
  const groups = byDay(shown);
  const historyOf = (id: string) => all.history.filter((h) => h.target === id);

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
          Notes captured by the team. Rich text · grouped by day · newest first. Type @ to tag a teammate.
        </Typography>
        <TextField select size="small" label="Range" value={range} onChange={(e) => setRange(e.target.value as Range)} sx={{ minWidth: 150 }}>
          {RANGES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
        <Button variant="contained" onClick={() => setEditing('new')}>New log</Button>
      </Stack>
      {groups.length === 0 && <Empty>No manual logs in this window. Capture conversations, follow-ups, or decisions here.</Empty>}
      {groups.map((g) => (
        <Stack key={g.day} spacing={1}>
          <Typography variant="subtitle2" component="h3">{dayLabel(g.day)} · {g.items.length} {g.items.length === 1 ? 'log' : 'logs'}</Typography>
          {g.items.map((n) => (
            <LogCard key={n.id} note={n} history={historyOf(n.id)} onEdit={() => setEditing(n)} onDelete={() => void remove(n)} onOpenUser={onOpenUser} />
          ))}
        </Stack>
      ))}
      {editing && <Composer leadId={leadId} note={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </Stack>
  );
}
