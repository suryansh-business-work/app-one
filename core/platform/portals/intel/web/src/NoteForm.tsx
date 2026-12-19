/**
 * Writes a note, or changes one. A note for other people can wait for an owner or admin; it has to when the
 * organization wants that, or when somebody changes a note that is not theirs.
 */
import { canManage, errorMessage, FormDialog, notifySuccess, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { saveNote, suggestNote, type Note, type NoteInput, type Visibility } from './api.ts';
import { SelectField, type Option } from './common.tsx';
import { fileText, READS } from './fileText.ts';

const VISIBILITY: Option[] = [
  { value: 'everyone', label: 'Everyone in this portal' },
  { value: 'admins', label: 'Owners and admins' },
  { value: 'me', label: 'Only me' },
];
export const seenBy = (v: Visibility) => VISIBILITY.find((o) => o.value === v)!.label;
const MAX_BODY = 40_000;
const EMPTY: NoteInput = { title: '', body: '', folder: '', tags: [], visibility: 'everyone', version: 0 };

export function NoteForm({ note, draft, mayPublish, onClose, onSaved }: Readonly<{
  /** The note to change; a new one when null. */
  note: Note | null;
  /** What a new note starts with. */
  draft?: Partial<NoteInput>;
  /** May the person write for everyone without approval? */
  mayPublish: boolean;
  onClose: () => void;
  /** The note as written, or null when it waits for an owner or admin. */
  onSaved: (note: Note | null) => void;
}>) {
  const { org, session } = usePortal();
  const [input, setInput] = useState<NoteInput>(note ?? { ...EMPTY, ...draft });
  const [tags, setTags] = useState(input.tags.join(', '));
  const [asks, setAsks] = useState(false);
  const [why, setWhy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (part: Partial<NoteInput>) => setInput((now) => ({ ...now, ...part }));
  const notMine = note !== null && !note.mayChange;
  const must = notMine || (!mayPublish && input.visibility === 'everyone');
  const shared = input.visibility !== 'me';
  const waits = shared && (must || asks);
  const read = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await fileText(file);
      setErrors(text.length > MAX_BODY ? { body: `The file is longer than ${MAX_BODY.toLocaleString()} characters: only its start was read.` } : {});
      set({ body: text.slice(0, MAX_BODY), title: input.title || file.name.replace(/\.[^.]+$/, '') });
    } catch (e) {
      setErrors({ body: errorMessage(e) });
    }
  };
  const submit = async () => {
    const { title, body, folder, visibility, version } = input;
    const sent = { title, body, folder, visibility, version, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) };
    if (waits) {
      await suggestNote(org.slug, { id: note?.id, note: sent, why });
      notifySuccess('Suggested. An owner or admin decides about it.');
      onSaved(null);
    } else {
      onSaved(await saveNote(org.slug, note?.id ?? null, sent));
    }
  };
  const options = VISIBILITY.filter((o) => (o.value !== 'admins' || canManage(session, org)) && (o.value !== 'me' || !notMine));
  return (
    <FormDialog title={note ? 'Change note' : 'New note'} maxWidth="md" onClose={onClose} onFieldErrors={setErrors} submitLabel={waits ? 'Suggest' : 'Save'} onSubmit={submit}>
      <TextField autoFocus size="small" label="Title" value={input.title} onChange={(e) => set({ title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} />
      <TextField
        multiline minRows={8} maxRows={20} size="small" label="Text" value={input.body} onChange={(e) => set({ body: e.target.value })}
        error={Boolean(errors.body)} helperText={errors.body ?? 'Plain text. Passwords and keys in it are not kept in the index.'} slotProps={{ htmlInput: { maxLength: MAX_BODY } }}
      />
      <Button component="label" size="small" color="inherit" sx={{ alignSelf: 'flex-start' }}>
        Read a file (text, Word, Excel, PowerPoint, PDF)
        <input hidden type="file" accept={READS} aria-label="File to read" onChange={(e) => void read(e.target.files?.[0])} />
      </Button>
      <TextField size="small" label="Folder" value={input.folder} onChange={(e) => set({ folder: e.target.value })} error={Boolean(errors.folder)} helperText={errors.folder} />
      <TextField size="small" label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} error={Boolean(errors.tags)} helperText={errors.tags ?? 'Separate tags with commas.'} />
      <SelectField label="Who finds it" value={input.visibility} onChange={(v) => set({ visibility: v as Visibility })} options={options} />
      {errors.visibility && <Alert severity="error">{errors.visibility}</Alert>}
      {shared && (
        <FormControlLabel control={<Switch checked={waits} disabled={must} onChange={(e) => setAsks(e.target.checked)} />} label="Another owner or admin approves it first" />
      )}
      {waits && <TextField size="small" label="Why" value={why} onChange={(e) => setWhy(e.target.value)} helperText="For the person who decides." slotProps={{ htmlInput: { maxLength: 500 } }} />}
    </FormDialog>
  );
}
