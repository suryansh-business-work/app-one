/**
 * Learnings: short help videos by topic. The table with how each one is doing, and the form that adds or changes
 * one; the server checks it against the rules on the Settings page (length, formats, thumbnail, description).
 */
import { Card, check, errorMessage, FormDialog, ScrollBox, SectionHeader, uploadFile, useApi, usePortal, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createLearning, listPath, num, str, updateLearning, type LearningInput } from './api.ts';
import { Chip, Empty, Loading, Problem, SelectField } from './common.tsx';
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

export function Learnings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState('');
  const [topic, setTopic] = useState('');
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  const topics = useApi<RecordPage>(listPath(org.slug, 'learning-topics', {}, '', { field: 'sortOrder', dir: 'asc' }));
  const list = useApi<RecordPage>(listPath(org.slug, 'learnings', { status, topic }, '', { field: 'sortOrder', dir: 'asc' }));
  const topicOptions = (topics.data?.items ?? []).map((t) => ({ value: t.id, label: str(t.values.label) }));
  const topicLabel = (id: unknown) => topicOptions.find((t) => t.value === id)?.label ?? '—';

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Short help videos, grouped by topic."
        actions={<Button variant="contained" color="inherit" disabled={topicOptions.length === 0} onClick={() => setEditing('new')}>New learning</Button>}
      />
      {topics.data && topicOptions.length === 0 && <Typography variant="body2" color="text.secondary">Add a topic under Learning topics first.</Typography>}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, maxWidth: 560 }}>
        <SelectField label="Topic" value={topic} onChange={setTopic} options={topicOptions} all="All topics" />
        <SelectField label="Status" value={status} onChange={setStatus} options={STATUSES} all="All" />
      </Box>
      <Card>
        {list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Loading /> : !list.data?.items.length ? (
          <Empty>No learnings yet.</Empty>
        ) : (
          <ScrollBox label="Learnings">
            <Table size="small" aria-label="Learnings">
              <TableHead>
                <TableRow>
                  <TableCell>Title</TableCell>
                  <TableCell>Topic</TableCell>
                  <TableCell>Language</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Views</TableCell>
                  <TableCell align="right">Plays</TableCell>
                  <TableCell align="right">Likes</TableCell>
                  <TableCell align="right">Helpful</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.items.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{str(l.values.title)}</TableCell>
                    <TableCell>{topicLabel(l.values.topic)}</TableCell>
                    <TableCell>{LANGUAGES.find((x) => x.value === l.values.language)?.label ?? '—'}</TableCell>
                    <TableCell><Chip value={l.values.status} /></TableCell>
                    <TableCell align="right">{num(l.values.views) ?? 0}</TableCell>
                    <TableCell align="right">{num(l.values.plays) ?? 0}</TableCell>
                    <TableCell align="right">{num(l.values.likes) ?? 0}</TableCell>
                    <TableCell align="right">{num(l.values.helpful) ?? 0}</TableCell>
                    <TableCell align="right"><Button size="small" onClick={() => setEditing(l)}>Edit</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {editing && (
        <LearningDialog
          learning={editing === 'new' ? null : editing}
          topics={topicOptions}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </Stack>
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
