/**
 * The website's pictures: the library page (upload, rename, move between folders, replace, delete), and the field
 * other forms use to pick one. Each picture has a public address, `/media/<org>/<id>`, that stays when it is replaced.
 */
import { type FileValue, FormField, ImageLibrary, type LibraryImage, SectionHeader, uploadFile, useChoices } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import { useState, type FocusEvent, type Ref } from 'react';
import { createRecord, deleteRecord, txt, updateRecord, type Rec } from '../api.ts';
import { Field, useRecords, useSite } from '../common.tsx';
import { safeSrc } from '../sites/blocks.ts';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

/** The public address of a picture. */
export const imageUrl = (org: string, id: string) => `${window.location.origin}/media/${encodeURIComponent(org)}/${encodeURIComponent(id)}`;

/** "team-photo_2026.jpg" → "team photo 2026": a first name for a new picture. */
export const nameOfFile = (file: string): string => file.replace(/\.[a-z0-9]+$/i, '').replace(/[-_\s]+/g, ' ').trim() || 'Image';

/** The pictures and what can be done with them, as the library component takes them. */
function useImages() {
  const { org } = useSite();
  const folders = useChoices('images', 'folder');
  const state = useRecords('images');
  const records = state.data ?? [];
  const recordOf = (image: LibraryImage): Rec => records.find((r) => r.id === image.id)!;
  // The library works with folder names, the records with their values.
  const valueOf = (name: string | null) => folders.options.find((o) => o.label === name)?.value ?? null;
  const upload = (file: File, onProgress?: (fraction: number) => void) => uploadFile(org, file, { module: 'images', field: 'file' }, onProgress);
  const change = async (image: LibraryImage, values: Record<string, unknown>) => {
    await updateRecord(org, 'images', recordOf(image), values);
    state.reload();
  };
  return {
    images: records.map<LibraryImage>((r) => ({
      id: r.id, name: txt(r, 'name'), url: imageUrl(org, r.id), group: folders.label(r.values.folder) || null, size: (r.values.file as FileValue | null)?.size,
    })),
    groups: folders.offered().map((o) => o.label),
    loading: state.loading,
    error: state.error?.message ?? null,
    accept: ACCEPT,
    onUpload: async (file: File, folder: string | null, onProgress: (fraction: number) => void) => {
      await createRecord(org, 'images', { name: nameOfFile(file.name), folder: valueOf(folder), file: await upload(file, onProgress) });
      state.reload();
    },
    onRename: (image: LibraryImage, name: string) => change(image, { name }),
    onMove: (image: LibraryImage, folder: string | null) => change(image, { folder: valueOf(folder) }),
    onReplace: async (image: LibraryImage, file: File) => change(image, { file: await upload(file) }),
    onDelete: async (image: LibraryImage) => {
      await deleteRecord(org, 'images', recordOf(image));
      state.reload();
    },
  };
}

export function Images({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Pictures for pages, posts and menus. Name each one after what it shows: the name is read out to people who cannot see it." />
      <ImageLibrary {...useImages()} />
    </Stack>
  );
}

function Picker({ onPick, onClose }: Readonly<{ onPick: (image: LibraryImage) => void; onClose: () => void }>) {
  const { images, groups, loading, error, accept, onUpload } = useImages();
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth aria-labelledby="image-picker-title">
      <DialogTitle id="image-picker-title">Choose an image</DialogTitle>
      <DialogContent dividers>
        <ImageLibrary images={images} groups={groups} loading={loading} error={error} accept={accept} onUpload={onUpload} onSelect={onPick} />
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** The address of a picture: typed, or picked from the library (`onPick` also gets its name, for the description). */
export function ImageField({ label, value, onChange, onPick, help, ...input }: Readonly<{
  label: string; value: string; onChange: (url: string) => void; onPick?: (image: LibraryImage) => void; error?: string; help?: string;
  onBlur?: (event: FocusEvent) => void; inputRef?: Ref<HTMLInputElement>;
}>) {
  const [picking, setPicking] = useState(false);
  const shown = safeSrc(value);
  return (
    <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      {shown && <Box component="img" src={shown} alt="" sx={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 1, border: 1, borderColor: 'divider' }} />}
      <Box sx={{ flex: '1 1 180px', minWidth: 0 }}><Field label={label} value={value} onChange={onChange} help={help} {...input} /></Box>
      <Button variant="outlined" onClick={() => setPicking(true)} aria-label={`Choose ${label.toLowerCase()}`}>Choose</Button>
      {picking && (
        <Picker onClose={() => setPicking(false)} onPick={(image) => {
          if (onPick) onPick(image);
          else onChange(image.url);
          setPicking(false);
        }} />
      )}
    </Stack>
  );
}

/** The same as a field of a form. */
export const FormImage = ({ name, ...props }: Readonly<{ name: string; label: string; help?: string }>) => (
  <FormField<string> name={name}>{(field) => <ImageField {...props} {...field} />}</FormField>
);
