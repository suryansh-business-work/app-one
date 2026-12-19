/** The writing screen of one content item: its text on the left; when it goes live, how it is filed and found on the right. */
import {
  ApiError, type Field, FormField, FormRecordInput, FormScope, FormSubmit, FormText, type Module, notifySuccess, RichTextEditor, RichTextView, useConfirm, useSchemaForm,
} from '@dashapp/platform-ui';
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
import { useAct, useSite } from '../common.tsx';
import { FormImage } from '../images/Images.tsx';
import { slugify } from '../schemas.ts';
import { formOf, itemSchema, type Form } from './form.ts';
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
  const [stale, setStale] = useState(false);
  const [preview, setPreview] = useState(false);
  const what = module.singular.toLowerCase();
  const fields = new Map(module.fields.map((f) => [f.key, f]));
  const summary = SUMMARIES.find((key) => fields.has(key))!;
  const form = useSchemaForm(itemSchema(module, must), {
    defaultValues: formOf(module, item),
    onSubmit: async (values, intent) => {
      const body = intent === 'continue' ? { ...values, status: 'published' } : values;
      setStale(false);
      try {
        const saved = rec ? await updateRecord(org, module.id, rec, body) : await createRecord(org, module.id, body);
        notifySuccess(intent === 'continue' ? `${txt(saved, 'title')} is live` : 'Saved');
        if (!rec) onCreated(saved);
        setRec(saved);
        form.reset(formOf(module, saved));
      } catch (error) {
        setStale(error instanceof ApiError && error.status === 409);
        throw error;
      }
    },
  });
  const values = form.watch();
  const title = String(values.title);
  const leave = async () => {
    if (!form.changed || await confirm({ title: 'Leave without saving?', message: 'Your changes since the last save are lost.', confirmLabel: 'Leave', destructive: true })) onClose();
  };
  const remove = async (gone: Rec) => {
    const ask = { title: `Delete ${txt(gone, 'title')}?`, message: 'It disappears from the website too.', confirmLabel: 'Delete', destructive: true };
    if (await act(() => deleteRecord(org, module.id, gone), { ask, done: `${txt(gone, 'title')} is deleted` })) onClose();
  };

  const input = (field: Field) => {
    if (field.key === 'publishAt' && values.status !== 'scheduled') return null;
    if (PICTURES.includes(field.key)) return <FormImage key={field.key} name={field.key} label={field.label} help={field.help} />;
    return <FormRecordInput key={field.key} field={must?.includes(field.key) ? { ...field, required: true } : field} module={module.id} link={rec?.refs?.[field.key]} />;
  };

  return (
    <FormScope value={form}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Button color="inherit" onClick={() => void leave()}>← Back</Button>
          <Typography variant="h2" component="h1" sx={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{title || `New ${what}`}</Typography>
          {form.changed && <Typography variant="caption" color="text.secondary">Unsaved changes</Typography>}
          {rec && <Button color="error" disabled={form.busy} onClick={() => void remove(rec)}>Delete</Button>}
          <Button onClick={() => setPreview(true)}>Preview</Button>
          {values.status !== 'published' && <Button variant="outlined" disabled={form.busy} onClick={() => void form.submit(undefined, 'continue')}>Publish now</Button>}
          <FormSubmit type="button" disabled={!form.changed && !!rec} onClick={() => void form.submit()} />
        </Stack>
        {form.problem && <Alert severity={stale ? 'warning' : 'error'} action={stale && <Button color="inherit" size="small" onClick={onReload}>Load the latest</Button>}>{form.problem}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 360px' }, gap: 1.5, alignItems: 'start' }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <FormText name="title" label="Title" required onChange={(v) => {
                if (!rec && (!values.slug || values.slug === slugify(title))) form.setValue('slug', slugify(v), { shouldDirty: true });
              }} />
              <FormText name="slug" label="Web address" hint={rec ? 'Old links stop working when it changes' : 'The last part of its link; made from the title when blank'} />
              {input(fields.get(summary)!)}
              <FormField<string> name="body">
                {({ value, onChange, error }) => <RichTextEditor label="Text" value={value} onChange={onChange} minHeight={320} error={!!error} helperText={error} />}
              </FormField>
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
        {preview && <Preview form={values} picture={String(values.imageUrl ?? values.coverImageUrl)} summary={String(values[summary])} onClose={() => setPreview(false)} />}
      </Stack>
    </FormScope>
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
