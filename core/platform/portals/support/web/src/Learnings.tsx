/**
 * Learnings: short help videos by topic. The table with how each one is doing; one learning in a player
 * (`?learning=<id>`), where it is published, taken back, changed, shared or deleted; and the form that adds or changes
 * one. The server checks it against the rules on the Settings page (length, formats, thumbnail, description).
 */
import {
  check, errorMessage, fileUrl, FormDialog, KeyValues, notifySuccess, recordApi, SectionHeader, uploadFile, useApi, useConfirm, usePortal,
  type ColumnFilter, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { createLearning, deleteLearning, listPath, num, publishLearning, str, updateLearning, type LearningInput } from './api.ts';
import { Chip, filesOf, Loading, Problem, SelectField, useParam, type Option } from './common.tsx';
import { QueueTable, type Cells } from './QueueTable.tsx';
import { learningSchema } from './schemas.ts';

export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'other', label: 'Other' },
];
const STATUSES = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
];
const SHOWN = ['title', 'topic', 'language', 'status', 'views', 'plays', 'likes', 'helpful'];
const ORDER = { field: 'sortOrder', dir: 'asc' } as const;

export function Learnings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [topic, setTopic] = useState('');
  const [open, setOpen] = useParam('learning');
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const topics = useApi<RecordPage>(listPath(org.slug, 'learning-topics', {}, '', { field: 'sortOrder', dir: 'asc' }));
  const options: Option[] = useMemo(() => (topics.data?.items ?? []).map((t) => ({ value: t.id, label: str(t.values.label) })), [topics.data]);
  const cells = useMemo<Cells>(() => ({
    topic: (l) => options.find((t) => t.value === l.values.topic)?.label ?? '—',
    status: (l) => <Chip value={l.values.status} />,
  }), [options]);
  const filters: ColumnFilter[] = topic ? [{ field: 'topic', op: 'eq', value: topic }] : [];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Short help videos, grouped by topic."
        actions={<Button variant="contained" color="inherit" disabled={options.length === 0} onClick={() => setEditing('new')}>New learning</Button>}
      />
      {topics.data && options.length === 0 && <Typography variant="body2" color="text.secondary">Add a topic under Learning topics first.</Typography>}
      <QueueTable
        module="learnings"
        ariaLabel="Learnings"
        shown={SHOWN}
        cells={cells}
        createdLabel="Added"
        statuses={STATUSES}
        filters={filters}
        sort={ORDER}
        onOpen={setOpen}
        emptyText="No learnings yet."
        searchPlaceholder="Title or description"
        reloadRef={reload}
        extra={<Box sx={{ width: { xs: '100%', sm: 220 } }}><SelectField label="Topic" value={topic} onChange={setTopic} options={options} all="All topics" /></Box>}
      />
      {open && !editing && <Preview id={open} topics={options} onClose={() => setOpen(null)} onEdit={setEditing} onChanged={() => reload.current?.()} />}
      {editing && (
        <LearningDialog
          learning={editing === 'new' ? null : editing}
          topics={options}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload.current?.();
          }}
        />
      )}
    </Stack>
  );
}

/** One learning as a viewer sees it, with what can be done with it. */
function Preview({ id, topics, onClose, onEdit, onChanged }: Readonly<{ id: string; topics: Option[]; onClose: () => void; onEdit: (learning: PortalRecord) => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const loaded = useApi<PortalRecord>(recordApi(org.slug, 'learnings', id));
  const [fresh, setFresh] = useState<PortalRecord | null>(null);
  const [broken, setBroken] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const learning = fresh ?? loaded.data;

  const act = async (run: () => Promise<void>) => {
    setProblem(null);
    setBusy(true);
    try {
      await run();
      onChanged();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (!learning) {
    return (
      <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { 'aria-label': 'Learning' } }}>
        <DialogContent>{loaded.error && !loaded.loading ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />}</DialogContent>
        <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
      </Dialog>
    );
  }
  const v = learning.values;
  const published = v.status === 'published';
  const cover = filesOf([v.thumbnail])[0];
  const remove = async () => {
    if (!await confirm({ title: `Delete “${str(v.title)}”?`, message: 'Nobody can watch it any more. What people watched stays in the insights.', destructive: true })) return;
    await act(async () => {
      await deleteLearning(org.slug, id);
      onClose();
    });
  };
  const copy = async () => {
    await navigator.clipboard.writeText(str(v.videoUrl));
    notifySuccess('The video link is copied.');
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="learning-title">
      <DialogTitle id="learning-title">{str(v.title)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          {broken ? <Alert severity="warning">This video does not play here. Check that its link opens the video file itself, for everyone.</Alert> : (
            <Box
              component="video"
              controls
              playsInline
              preload="metadata"
              src={str(v.videoUrl)}
              poster={cover ? fileUrl(org.slug, cover.id) : undefined}
              onError={() => setBroken(true)}
              aria-label={`Video: ${str(v.title)}`}
              sx={{ width: '100%', maxHeight: 420, bgcolor: 'common.black', borderRadius: 1 }}
            />
          )}
          {str(v.description) && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(v.description)}</Typography>}
          <KeyValues
            items={[
              ['Status', <Chip key="status" value={v.status} />],
              ['Topic', topics.find((t) => t.value === v.topic)?.label ?? '—'],
              ['Length', `${num(v.durationSec) ?? 0} seconds`],
              ['Views', String(num(v.views) ?? 0)],
            ]}
          />
          {problem && <Alert severity="error">{problem}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button color="error" disabled={busy} onClick={() => void remove()}>Delete</Button>
        <Button color="inherit" onClick={() => void copy()}>Copy video link</Button>
        <Button color="inherit" disabled={busy} onClick={() => onEdit(learning)}>Edit</Button>
        <Button color="inherit" onClick={onClose}>Close</Button>
        <Button variant="contained" color="inherit" disabled={busy} onClick={() => void act(async () => setFresh((await publishLearning(org.slug, id, published ? 'draft' : 'published')).learning))}>
          {published ? 'Take back to draft' : 'Publish'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

type Draft = { title: string; description: string; topic: string; language: string; videoUrl: string; durationSec: string; status: 'draft' | 'published'; sortOrder: string };

const draftOf = (l: PortalRecord | null, topic: string): Draft => ({
  title: str(l?.values.title),
  description: str(l?.values.description),
  topic: str(l?.values.topic) || topic,
  language: str(l?.values.language) || 'en',
  videoUrl: str(l?.values.videoUrl),
  durationSec: l ? String(num(l.values.durationSec) ?? '') : '',
  status: str(l?.values.status) === 'published' ? 'published' : 'draft',
  sortOrder: l ? String(num(l.values.sortOrder) ?? 0) : '0',
});

export function LearningDialog({ learning, topics, onClose, onDone }: Readonly<{
  learning: PortalRecord | null;
  topics: Array<{ value: string; label: string }>;
  onClose: () => void;
  onDone: () => void;
}>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>(() => draftOf(learning, topics[0]?.value ?? ''));
  const [thumbnail, setThumbnail] = useState<unknown>(learning?.values.thumbnail ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => set(key)(e.target.value)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      setThumbnail(await uploadFile(org.slug, file, { module: 'learnings', field: 'thumbnail' }));
      setErrors((e) => ({ ...e, thumbnail: '' }));
    } catch (error) {
      setErrors((e) => ({ ...e, thumbnail: errorMessage(error) }));
    } finally {
      setUploading(false);
    }
  };
  const thumbName = typeof thumbnail === 'object' && thumbnail !== null && 'name' in thumbnail ? String((thumbnail as { name: unknown }).name) : '';

  return (
    <FormDialog
      title={learning ? 'Edit learning' : 'New learning'}
      submitLabel={learning ? 'Save' : 'Add learning'}
      disabled={uploading}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(learningSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const v = checked.value;
        const body: LearningInput = {
          ...v,
          durationSec: v.durationSec === '' ? 0 : Number(v.durationSec),
          sortOrder: v.sortOrder === '' ? 0 : Number(v.sortOrder),
          thumbnail,
        };
        if (learning) await updateLearning(org.slug, learning.id, { ...body, version: learning.version });
        else await createLearning(org.slug, body);
        onDone();
      }}
    >
      {field('title', 'Title')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <SelectField label="Topic" value={draft.topic} onChange={set('topic')} options={topics} error={errors.topic} />
        <SelectField label="Language" value={draft.language} onChange={set('language')} options={LANGUAGES} />
      </Stack>
      {field('videoUrl', 'Video link', { helperText: errors.videoUrl ?? 'An https link to the video file.' })}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {field('durationSec', 'Length (seconds)', { type: 'number' })}
        {field('sortOrder', 'Order', { type: 'number' })}
        <SelectField label="Status" value={draft.status} onChange={set('status')} options={STATUSES} />
      </Stack>
      {field('description', 'Description', { multiline: true, minRows: 2 })}
      <Box>
        <Button component="label" size="small" disabled={uploading}>
          {uploading ? 'Uploading…' : thumbName ? 'Change thumbnail' : 'Add thumbnail'}
          <input hidden type="file" accept="image/*" aria-label="Thumbnail" onChange={(e) => void pick(e.target.files?.[0])} />
        </Button>
        {thumbName && <Typography variant="caption" sx={{ ml: 1 }}>{thumbName}</Typography>}
        {errors.thumbnail && <Typography variant="caption" color="error" component="div">{errors.thumbnail}</Typography>}
      </Box>
    </FormDialog>
  );
}
