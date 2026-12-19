/** What the assistant is told with a question: which sources, the notes of the admins, and a look at the whole text. */
import { Card, CodeBlock, errorMessage, FormDialog, StatusChip, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { assistantPath, deleteNote, previewPrompt, saveNote, type Note, type Preview } from './assistantApi.ts';
import { AUDIENCE_HELP, audienceText, fromLocal, toLocal, useAudiences, useFields } from './assistantParts.tsx';
import { noteSchema, type NoteForm } from './assistantSchemas.ts';
import { SettingsCard, type PartProps, type SettingField } from './assistantSettingsForm.tsx';
import { count, Loaded, Rows, useAct, when, type Col } from './common.tsx';

const CONTEXT: SettingField[] = [
  ['context.person', 'Tell it who asks: name, role and portals'],
  ['context.guide', 'Tell it which pages there are'],
  ['context.notes', 'Send the notes below along'],
  ['context.passages', 'Passages of articles sent along', '0 to 10. With 0 it has to search for them.'],
  ['context.maxChars', 'Most characters in all', '2000 to 40000. What does not fit is left out, the least important first.'],
];

const noteForm = (n: Note | null): NoteForm => (n
  ? { ...n, priority: String(n.priority), startsAt: toLocal(n.startsAt), endsAt: toLocal(n.endsAt) }
  : { title: '', body: '', enabled: true, priority: '50', audience: [], startsAt: '', endsAt: '' });

function NoteDialog({ note, onDone, onClose }: Readonly<{ note: Note | null; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const audiences = useAudiences();
  const f = useFields<NoteForm>(noteForm(note), noteSchema);
  return (
    <FormDialog
      title={note ? 'Change the note' : 'New note'} maxWidth="md" onClose={onClose} onFieldErrors={f.setErrors}
      onSubmit={async () => {
        const v = f.checked();
        if (!v) return;
        const { title, body, enabled, audience } = v;
        await saveNote(org.slug, note && note.id, { title, body, enabled, audience, priority: Number(v.priority), startsAt: fromLocal(v.startsAt), endsAt: fromLocal(v.endsAt) });
        onDone();
      }}
    >
      {f.text('title', 'Title')}
      {f.text('body', 'What the assistant should know or do', { rows: 5 })}
      {f.many('audience', 'For questions of', audiences, AUDIENCE_HELP)}
      {f.text('priority', 'Priority', { number: true, help: '0 to 100. The highest stays when there is too much to send.' })}
      {f.text('startsAt', 'From', { type: 'datetime-local' })}
      {f.text('endsAt', 'Until', { type: 'datetime-local' })}
      {f.toggle('enabled', 'In use')}
    </FormDialog>
  );
}

function Notes({ notes, reload }: Readonly<{ notes: Note[]; reload: () => void }>) {
  const { org } = usePortal();
  const act = useAct();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<{ note: Note | null } | null>(null);
  const remove = async (n: Note) => {
    const yes = await confirm({ title: `Delete ${n.title}?`, message: 'The assistant no longer gets this note.', confirmLabel: 'Delete', destructive: true });
    if (yes && await act(() => deleteNote(org.slug, n.id), 'Deleted.')) reload();
  };
  const cols: Col<Note>[] = [
    {
      head: 'Note', maxWidth: 320,
      cell: (n) => <><Typography variant="body2" sx={{ fontWeight: 600 }}>{n.title}</Typography><Typography variant="caption" color="text.secondary">{n.body.slice(0, 120)}</Typography></>,
    },
    { head: 'For', cell: (n) => audienceText(n.audience) },
    { head: 'When', cell: (n) => [n.startsAt && `From ${when(n.startsAt)}`, n.endsAt && `until ${when(n.endsAt)}`].filter(Boolean).join(' ') || 'Always' },
    { head: 'Priority', num: true, cell: (n) => n.priority },
    { head: 'Sent', num: true, cell: (n) => count(n.used) },
    { head: 'In use', cell: (n) => <StatusChip label={n.enabled ? 'In use' : 'Off'} tone={n.enabled ? 'good' : 'neutral'} /> },
    {
      head: '',
      cell: (n) => (
        <Stack direction="row">
          <Button size="small" color="inherit" aria-label={`Change ${n.title}`} onClick={() => setEditing({ note: n })}>Change</Button>
          <Button size="small" color="error" aria-label={`Delete ${n.title}`} onClick={() => void remove(n)}>Delete</Button>
        </Stack>
      ),
    },
  ];
  return (
    <Card title="Notes for the assistant" action={<Button size="small" variant="outlined" color="inherit" onClick={() => setEditing({ note: null })}>New note</Button>}>
      <Rows label="Notes for the assistant" rows={notes} cols={cols} id={(n) => n.id} empty="No notes. Use them for what changes: opening hours in a holiday week, a delay, a new price." />
      {editing && <NoteDialog note={editing.note} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </Card>
  );
}

export function Context({ view, reload }: PartProps) {
  const { org } = usePortal();
  return (
    <Stack spacing={1.5}>
      <SettingsCard title="What it is told with every question" view={view} fields={CONTEXT} onSaved={reload} />
      <Loaded<{ items: Note[] }> path={assistantPath(org.slug, 'notes')}>{(n, again) => <Notes notes={n.items} reload={again} />}</Loaded>
    </Stack>
  );
}

/** Exactly what would be sent for a question, part by part. */
export function PromptPreview() {
  const { org } = usePortal();
  const f = useFields({ role: 'member', question: 'How do I ask for leave?', portals: [] as string[] });
  const [shown, setShown] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const look = async () => {
    try {
      setShown(await previewPrompt(org.slug, f.form));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Stack spacing={1.5}>
      <Card title="For whom, and what is asked">
        <Stack spacing={1.5}>
          {f.pick('role', 'Role', [['member', 'A member'], ['manager', 'An owner or admin']])}
          {f.many('portals', 'Portals they use', org.portals.map((p): [string, string] => [p, p]))}
          {f.text('question', 'Question', { rows: 2 })}
          <Typography variant="caption" color="text.secondary">No model is called and nothing is kept. What it remembers about a real person is never shown here.</Typography>
          <Button variant="contained" sx={{ alignSelf: 'flex-start' }} onClick={() => void look()}>Show what is sent</Button>
        </Stack>
      </Card>
      {error && <Alert severity="error">{error}</Alert>}
      {shown && (
        <>
          <Typography variant="body2" role="status">{`${count(shown.chars)} characters, about ${count(shown.tokens)} tokens`}</Typography>
          {shown.parts.map((p) => (p.leftOut
            ? <Alert key={p.key} severity="info">{`${p.label}: ${p.leftOut}`}</Alert>
            : <CodeBlock key={p.key} label={`${p.label} (${count(p.chars)} characters)`} text={p.text} />))}
        </>
      )}
    </Stack>
  );
}
