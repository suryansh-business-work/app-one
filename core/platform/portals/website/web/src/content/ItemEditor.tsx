/** The writing screen of one content item: its text on the left; when it goes live, how it is filed and found on the right. */
import { ApiError, errorMessage, FieldInput, notifySuccess, RichTextEditor, RichTextView, useConfirm, type Field, type Module } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, deleteRecord, txt, updateRecord, type Rec } from '../api.ts';
import { Field as TextBox, useAct, useSite } from '../common.tsx';
import { ImageField } from '../images/Images.tsx';
import { slugify } from '../schemas.ts';
import { formOf, valuesOf, type Form, type Value } from './form.ts';
import { safeSrc } from '../sites/blocks.ts';

const PICTURES = ['imageUrl', 'coverImageUrl', 'ogImageUrl'];
const SUMMARIES = ['excerpt', 'summary'];
const GROUPS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['When it shows', ['status', 'publishAt', 'publishDate', 'comingSoon', 'sortOrder']],
  ['Where it belongs', ['site', 'collection', 'kind', 'audience', 'category', 'tags', 'author', 'outlet', 'mediaContact', 'customFields']],
  ['What it offers', ['price', 'priceNote', 'features']],
  ['Picture', ['imageUrl', 'coverImageUrl']],
  ['Button', ['ctaLabel', 'ctaUrl', 'secondLabel', 'secondUrl']],
  ['Search engines', ['seoTitle', 'seoDescription', 'ogImageUrl', 'canonicalUrl', 'noindex']],
];

export function ItemEditor({ module, item, must, onClose, onCreated, onReload }: Readonly<{
  module: Module; item: Rec | null; must?: readonly string[]; onClose: () => void; onCreated: (rec: Rec) => void; onReload: () => void;
}>) {
  const { org } = useSite();
  const act = useAct();
  const confirm = useConfirm();
  const [rec, setRec] = useState(item);
  const [form, setForm] = useState<Form>(() => formOf(module, item));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ text: string; stale: boolean } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const what = module.singular.toLowerCase();
  const fields = new Map(module.fields.map((f) => [f.key, f]));
  const set = (key: string) => (value: Value) => { setDirty(true); setForm((f) => ({ ...f, [key]: value })); };
  const title = String(form.title);
  const summary = SUMMARIES.find((key) => fields.has(key))!;

  const save = async (over: Form = {}) => {
    const next = { ...form, ...over };
    const { values, errors: wrong } = valuesOf(module, next, must);
    setErrors(wrong);
    setProblem(null);
    if (Object.keys(wrong).length) {
      setProblem({ text: 'Correct the marked fields first.', stale: false });
      return;
    }
    setBusy(true);
    try {
      const saved = rec ? await updateRecord(org, module.id, rec, values) : await createRecord(org, module.id, values);
      notifySuccess(over.status === 'published' ? `${title} is live` : 'Saved');
      if (rec) {
        setRec(saved);
        setForm(formOf(module, saved));
        setDirty(false);
      } else onCreated(saved);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem({ text: errorMessage(error), stale: error instanceof ApiError && error.status === 409 });
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    if (!dirty || await confirm({ title: 'Leave without saving?', message: 'Your changes since the last save are lost.', confirmLabel: 'Leave', destructive: true })) onClose();
  };
  const remove = async (gone: Rec) => {
    const ask = { title: `Delete ${txt(gone, 'title')}?`, message: 'It disappears from the website too.', confirmLabel: 'Delete', destructive: true };
    if (await act(() => deleteRecord(org, module.id, gone), { ask, done: `${txt(gone, 'title')} is deleted` })) onClose();
  };

  const input = (field: Field) => {
    if (field.key === 'publishAt' && form.status !== 'scheduled') return null;
    if (PICTURES.includes(field.key)) return <ImageField key={field.key} label={field.label} value={String(form[field.key])} onChange={set(field.key)} error={errors[field.key]} help={field.help} />;
    return <FieldInput key={field.key} field={must?.includes(field.key) ? { ...field, required: true } : field} value={form[field.key]!} onChange={set(field.key)} error={errors[field.key]} module={module.id} link={rec?.refs?.[field.key]} />;
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Button color="inherit" onClick={() => void leave()}>← Back</Button>
        <Typography variant="h2" component="h1" sx={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{title || `New ${what}`}</Typography>
        {dirty && <Typography variant="caption" color="text.secondary">Unsaved changes</Typography>}
        {rec && <Button color="error" disabled={busy} onClick={() => void remove(rec)}>Delete</Button>}
        <Button onClick={() => setPreview(true)}>Preview</Button>
        {form.status !== 'published' && <Button variant="outlined" disabled={busy} onClick={() => void save({ status: 'published' })}>Publish now</Button>}
        <Button variant="contained" disabled={busy || (!dirty && !!rec)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
      </Stack>
      {problem && <Alert severity={problem.stale ? 'warning' : 'error'} action={problem.stale ? <Button color="inherit" size="small" onClick={onReload}>Load the latest</Button> : undefined}>{problem.text}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 360px' }, gap: 1.5, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={2}>
            <TextBox label="Title" value={title} error={errors.title} required
              onChange={(v) => { if (!rec && (!form.slug || form.slug === slugify(title))) set('slug')(slugify(v)); set('title')(v); }} />
            <TextBox label="Web address" value={String(form.slug)} onChange={set('slug')} error={errors.slug} help={rec ? 'Old links stop working when it changes' : 'The last part of its link; made from the title when blank'} />
            {input(fields.get(summary)!)}
            <RichTextEditor label="Text" value={String(form.body)} onChange={set('body')} minHeight={320} error={!!errors.body} helperText={errors.body} />
          </Stack>
        </Paper>
        <Stack spacing={1.5}>
          {GROUPS.map(([name, keys]) => {
            const shown = keys.flatMap((key) => fields.get(key) ?? []);
            if (!shown.length) return null;
            return (
              <Paper key={name} variant="outlined" component="section" aria-label={name} sx={{ p: 2 }}>
                <Typography variant="subtitle2" component="h2" sx={{ mb: 1.5 }}>{name}</Typography>
                <Stack spacing={2}>{shown.map(input)}</Stack>
              </Paper>
            );
          })}
        </Stack>
      </Box>
      {preview && <Preview form={form} picture={String(form.imageUrl ?? form.coverImageUrl)} summary={String(form[summary])} onClose={() => setPreview(false)} />}
    </Stack>
  );
}

/** How the item reads, without the site's own design. */
function Preview({ form, picture, summary, onClose }: Readonly<{ form: Form; picture: string; summary: string; onClose: () => void }>) {
  const src = safeSrc(picture);
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth aria-labelledby="item-preview-title">
      <DialogTitle id="item-preview-title">{String(form.title) || 'Untitled'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">Your site adds its own fonts and colours.</Typography>
          {src && <Box component="img" src={src} alt="" sx={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 1 }} />}
          {summary && <Typography variant="subtitle1" component="p">{summary}</Typography>}
          <RichTextView html={String(form.body)} />
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
