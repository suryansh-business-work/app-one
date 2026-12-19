/** Upload many files at once into a folder, or bring one in from a public https link. */
import { Card, fileSize, Form, FormScope, FormSubmit, FormText, notifySuccess, Problem, request, rules as checks, SectionHeader, useApi, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { KINDS, libraryApi, useLibrary, type Folders, type RulesView, type RuleValues, type SavedFile, type Visibility } from './api.ts';
import { FileDrawer } from './FileDrawer.tsx';
import { FolderSelect, visibility as place, VisibilitySelect } from './FormBits.tsx';
import { ImageEditor } from './ImageEditor.tsx';
import { canEdit, shrinkOnce } from './images.ts';
import { DropZone, QueueList } from './QueueList.tsx';
import { useQueue } from './queue.ts';
import { send, toLibrary } from './sender.ts';

type Sent = { file: SavedFile; saved: number };
const ADDRESS = y.object({ url: checks.text(2000).required('Enter a link.').matches(/^https:\/\/\S+$/i, 'The link must start with https://.'), name: checks.text() });
const PLACE = y.object({ folder: checks.textOrNull(), visibility: place() });

/** "Images up to 15 MB (JPG, PNG); Videos up to 100 MB (MP4)". */
export function rulesText(rules: RuleValues): string {
  return KINDS.map((k) => ({ k, formats: (rules[`${k.value}Formats`] ?? []) as string[] }))
    .filter(({ formats }) => formats.length > 0)
    .map(({ k, formats }) => `${k.many} up to ${String(rules[`${k.value}MaxMb`])} MB (${formats.join(', ').toUpperCase()})`)
    .join('; ');
}

function SentNote({ sent, onOpen, onCrop }: Readonly<{ sent: Sent; onOpen: (id: string) => void; onCrop?: (file: SavedFile) => void }>) {
  const { file, saved } = sent;
  return (
    <Typography variant="body2" color="text.secondary">
      <Link component="button" type="button" onClick={() => onOpen(file.id)}>Open {file.name}</Link>
      {onCrop && canEdit(file.mime) && <> · <Link component="button" type="button" onClick={() => onCrop(file)}>Crop {file.name}</Link></>}
      {saved > 0 && ` · made ${fileSize(saved)} smaller`}
      {file.sameAs && ` · the same file is already here as “${file.sameAs.name}”`}
    </Typography>
  );
}

function ImportCard({ folder, visibility, onOpen }: Readonly<{ folder: string | null; visibility: Visibility; onOpen: (id: string) => void }>) {
  const { org } = useLibrary();
  const [file, setFile] = useState<SavedFile | null>(null);
  const form = useSchemaForm(ADDRESS, {
    defaultValues: { url: '', name: '' },
    onSubmit: async (values) => {
      setFile(await request<SavedFile>(libraryApi(org, '/import'), { method: 'POST', body: { ...values, folder, visibility } }));
      form.reset();
      notifySuccess('File imported.');
    },
  });
  return (
    <Card title="Import from a link">
      <Form form={form} spacing={1.5} label="Import from a link">
        <Typography variant="body2" color="text.secondary">The server fetches the file, checks it against the same rules, and puts it in the folder chosen above.</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'flex-start' }}>
          <FormText name="url" size="small" label="Public link" placeholder="https://" required sx={{ flex: 2 }} />
          <FormText name="name" size="small" label="Name (optional)" sx={{ flex: 1 }} />
          <FormSubmit variant="outlined" busyLabel="Importing…">Import</FormSubmit>
        </Stack>
        {file && <SentNote sent={{ file, saved: 0 }} onOpen={onOpen} />}
      </Form>
    </Card>
  );
}

export function Upload({ title }: Readonly<{ title: string }>) {
  const { org } = useLibrary();
  const folders = useApi<Folders>(libraryApi(org, '/folders'));
  const rules = useApi<RulesView>(libraryApi(org, '/rules'));
  const form = useSchemaForm(PLACE, { defaultValues: { folder: '', visibility: 'team' as Visibility } });
  const { folder, visibility } = PLACE.cast(form.watch());
  const [smaller, setSmaller] = useState<boolean | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [cropping, setCropping] = useState<SavedFile | null>(null);
  const values = rules.data?.surfaces[0]!.values;
  const byRules = Boolean(values?.compressImages);
  const compress = smaller ?? byRules;

  const queue = useQueue<Sent>(async (chosen, options) => {
    const { file, saved } = await shrinkOnce(chosen, { ...values, compressImages: compress });
    return { file: await send<SavedFile>(file, toLibrary(org, { name: file.name, size: file.size, folder, visibility }), options), saved };
  });
  const count = (status: string) => queue.items.filter((i) => i.status === status).length;
  const error = folders.error ?? rules.error;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Put files into the organization’s library, many at once." />
      {error && <Problem error={error} retry={() => { folders.reload(); rules.reload(); }} />}
      <Card title="Where and how">
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
          <FormScope value={form}>
            <FolderSelect folders={folders.data?.items ?? []} />
            <VisibilitySelect />
          </FormScope>
          <FormControlLabel control={<Switch checked={compress} onChange={(e) => setSmaller(e.target.checked)} />} label="Make pictures smaller first" />
        </Stack>
      </Card>
      <DropZone onFiles={queue.add} disabled={!values} hint={values ? `${rulesText(values)}.` : 'Reading the upload rules…'} />
      {queue.items.length > 0 && (
        <Card title={`${count('done')} of ${queue.items.length} sent`} action={count('done') > 0 && <Button size="small" onClick={queue.clear}>Clear finished</Button>}>
          {count('waiting') + count('sending') > 0 && <Alert severity="info" sx={{ mb: 1 }}>Keep this page open until every file is sent.</Alert>}
          <QueueList items={queue.items} onRetry={queue.retry} onRemove={queue.remove} done={(sent) => <SentNote sent={sent} onOpen={setOpen} onCrop={setCropping} />} />
        </Card>
      )}
      <ImportCard folder={folder} visibility={visibility} onOpen={setOpen} />
      {open && <FileDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} onChanged={folders.reload} />}
      {cropping && <ImageEditor file={cropping} onClose={() => setCropping(null)} onSaved={() => setCropping(null)} />}
    </Stack>
  );
}
