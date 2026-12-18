/**
 * The library: what the records do not say (policies, prices, how things are done), written or read from a text file,
 * with folders, tags, who may find it, and a trash. Answers quote notes like any record.
 */
import {
  canManage, DetailDrawer, Empty, FormDialog, KeyValues, Loading, Problem, ScrollBox, SectionHeader, StatusChip, useApi, useConfirm, useDebounced, usePortal,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import { useState } from 'react';
import { deleteNote, notePath, notesPath, restoreNote, saveNote, type Note, type NoteInput, type NoteList, type Visibility } from './api.ts';
import { count, SelectField, useAct, useParam, when, type Option } from './common.tsx';

const VISIBILITY: Option[] = [
  { value: 'everyone', label: 'Everyone in this portal' },
  { value: 'admins', label: 'Owners and admins' },
  { value: 'me', label: 'Only me' },
];
const seenBy = (v: Visibility) => VISIBILITY.find((o) => o.value === v)!.label;
export const MAX_BODY = 40_000;
const EMPTY: NoteInput = { title: '', body: '', folder: '', tags: [], visibility: 'everyone', version: 0 };

function NoteForm({ note, onClose, onSaved }: Readonly<{ note: Note | null; onClose: () => void; onSaved: (note: Note) => void }>) {
  const { org, session } = usePortal();
  const [input, setInput] = useState<NoteInput>(note ?? EMPTY);
  const [tags, setTags] = useState(input.tags.join(', '));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (part: Partial<NoteInput>) => setInput((now) => ({ ...now, ...part }));
  const read = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    // A file that is not text (a PDF, a picture) has bytes no text has.
    if (text.includes('\u0000') || text.includes('\uFFFD')) {
      setErrors({ body: `${file.name} is not a text file. Copy its text into the box instead.` });
      return;
    }
    setErrors(text.length > MAX_BODY ? { body: `The file is longer than ${MAX_BODY.toLocaleString()} characters: only its start was read.` } : {});
    set({ body: text.slice(0, MAX_BODY), title: input.title || file.name.replace(/\.[^.]+$/, '') });
  };
  const options = canManage(session, org) ? VISIBILITY : VISIBILITY.filter((o) => o.value !== 'admins');
  return (
    <FormDialog
      title={note ? 'Change note' : 'New note'} maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const { title, body, folder, visibility, version } = input;
        onSaved(await saveNote(org.slug, note?.id ?? null, { title, body, folder, visibility, version, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) }));
      }}
    >
      <TextField autoFocus size="small" label="Title" value={input.title} onChange={(e) => set({ title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} />
      <TextField
        multiline minRows={8} maxRows={20} size="small" label="Text" value={input.body} onChange={(e) => set({ body: e.target.value })}
        error={Boolean(errors.body)} helperText={errors.body ?? 'Plain text. Passwords and keys in it are not kept in the index.'} slotProps={{ htmlInput: { maxLength: MAX_BODY } }}
      />
      <Button component="label" size="small" color="inherit" sx={{ alignSelf: 'flex-start' }}>
        Read a text file
        <input hidden type="file" accept=".txt,.md,.csv,text/plain,text/markdown,text/csv" aria-label="Text file" onChange={(e) => void read(e.target.files?.[0])} />
      </Button>
      <TextField size="small" label="Folder" value={input.folder} onChange={(e) => set({ folder: e.target.value })} error={Boolean(errors.folder)} helperText={errors.folder} />
      <TextField size="small" label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} error={Boolean(errors.tags)} helperText={errors.tags ?? 'Separate tags with commas.'} />
      <SelectField label="Who finds it" value={input.visibility} onChange={(v) => set({ visibility: v as Visibility })} options={options} />
      {errors.visibility && <Alert severity="error">{errors.visibility}</Alert>}
    </FormDialog>
  );
}

/** One note with its whole text. */
function NoteDrawer({ id, onClose, onEdit, onChanged }: Readonly<{ id: string; onClose: () => void; onEdit: (note: Note) => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { busy, act } = useAct();
  const { data: note, error, reload } = useApi<Note>(notePath(org.slug, id));
  const done = () => { onClose(); onChanged(); };
  const remove = async () => {
    const yes = await confirm({ title: 'Move this note to the trash?', message: 'Nobody finds it any more. It can be restored for 30 days.', confirmLabel: 'Move to trash', destructive: true });
    if (yes && await act(() => deleteNote(org.slug, id), 'Note moved to the trash.')) done();
  };
  const restore = async () => { if (await act(() => restoreNote(org.slug, id), 'Note restored.')) done(); };
  return (
    <DetailDrawer
      open onClose={onClose} title={note?.title ?? 'Note'}
      footer={note?.mayChange && (note.deletedAt
        ? <Button disabled={busy} onClick={() => void restore()}>Restore</Button>
        : (
          <>
            <Button color="error" disabled={busy} onClick={() => void remove()}>Move to trash</Button>
            <Button onClick={() => onEdit(note)}>Change</Button>
          </>
        ))}
    >
      {error && <Problem error={error} retry={reload} />}
      {!note && !error && <Loading />}
      {note && (
        <Stack spacing={2}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.body}</Typography>
          <KeyValues items={[
            ['Folder', note.folder], ['Tags', note.tags.join(', ')], ['Who finds it', seenBy(note.visibility)], ['Written by', note.by],
            ['Last changed', `${when(note.updatedAt)} by ${note.updatedBy}`], ...(note.deletedAt ? [['Moved to trash', when(note.deletedAt)] as [string, string]] : []),
          ]} />
        </Stack>
      )}
    </DetailDrawer>
  );
}

export function Library({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [open, setOpen] = useParam('note');
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [tag, setTag] = useState('');
  const [trash, setTrash] = useState(false);
  const [editing, setEditing] = useState<Note | 'new' | null>(null);
  const notes = useApi<NoteList>(notesPath(org.slug, { q: useDebounced(q, 300), folder, tag, trash: trash ? 'true' : '' }));
  const { data } = notes;
  const filtered = Boolean(q || folder || tag);
  const choices = (list: string[]) => list.map((value) => ({ value, label: value }));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Write down what the records do not say: policies, prices, how things are done. Answers quote it like any record."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New note</Button>}
      />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField size="small" type="search" label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField label="Folder" all="All folders" value={folder} onChange={setFolder} options={choices(data?.folders ?? [])} width={150} />
        <SelectField label="Tag" all="All tags" value={tag} onChange={setTag} options={choices(data?.tags ?? [])} width={150} />
        <FormControlLabel control={<Switch checked={trash} onChange={(e) => setTrash(e.target.checked)} />} label="Trash" />
      </Stack>
      {notes.error && <Problem error={notes.error} retry={notes.reload} />}
      {!data && notes.loading && <Loading />}
      {data?.items.length === 0 && (
        <Empty>{filtered ? 'No note fits.' : trash ? 'The trash is empty.' : 'No notes yet. A good first one: what your business does and the words you use for it.'}</Empty>
      )}
      {data && data.items.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <ScrollBox label={count(data.items.length, 'note', 'notes')}>
            <Table size="small" aria-label={count(data.items.length, 'note', 'notes')}>
              <TableHead><TableRow><TableCell>Note</TableCell><TableCell>Folder</TableCell><TableCell>Who finds it</TableCell><TableCell>Last changed</TableCell></TableRow></TableHead>
              <TableBody>
                {data.items.map((n) => (
                  <TableRow key={n.id} hover>
                    <TableCell>
                      <Link component="button" type="button" onClick={() => setOpen(n.id)} sx={{ fontWeight: 600, textAlign: 'left' }}>{n.title}</Link>
                      <Typography variant="caption" color="text.secondary" component="div">{n.body}</Typography>
                      {n.tags.map((t) => <StatusChip key={t} label={t} />)}
                    </TableCell>
                    <TableCell>{n.folder || '—'}</TableCell>
                    <TableCell>{seenBy(n.visibility)}</TableCell>
                    <TableCell>{when(n.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        </TableContainer>
      )}
      {open && !editing && <NoteDrawer key={open} id={open} onClose={() => setOpen('')} onChanged={notes.reload} onEdit={setEditing} />}
      {editing && (
        <NoteForm
          note={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(note) => { setEditing(null); setOpen(note.id); notes.reload(); }}
        />
      )}
    </Stack>
  );
}
