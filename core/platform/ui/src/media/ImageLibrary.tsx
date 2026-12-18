import Close from '@mui/icons-material/Close';
import CloudUpload from '@mui/icons-material/CloudUploadOutlined';
import MoreVert from '@mui/icons-material/MoreVert';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { t, tn } from '../i18n/texts.ts';
import { useConfirmOrNative } from '../feedback/confirm.tsx';
import { notifyError, notifySuccess } from '../feedback/notify.tsx';
import { FormDialog } from '../kit/FormDialog.tsx';
import { tokens } from '../theme.ts';

export type LibraryImage = { id: string; url: string; name: string; group?: string | null; size?: number; width?: number; height?: number };

export const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

/** "1.4 MB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}

const typeNames = (types: readonly string[]) => types.map((type) => type.replace('image/', '').toUpperCase()).join(', ');

/** Why a file cannot be uploaded (wrong type, too big), or null when it can. */
export function uploadProblem(file: File, accept: string, maxSizeMb: number): string | null {
  const types = accept.split(',').map((type) => type.trim());
  if (!types.includes(file.type)) return t('{{file}} is not a supported image ({{types}}).', { file: file.name, types: typeNames(types) });
  if (file.size > maxSizeMb * 1024 * 1024) return t('{{file}} is larger than {{max}} MB.', { file: file.name, max: maxSizeMb });
  return null;
}

type Upload = { key: string; name: string; progress: number };

export type ImageLibraryProps = Readonly<{
  images: readonly LibraryImage[];
  /** Folders images can be moved between; "All" shows every image. */
  groups?: readonly string[];
  loading?: boolean;
  error?: string | null;
  /** Uploads one file into `group` (null outside folders); report progress 0–1. */
  onUpload?: (file: File, group: string | null, onProgress: (fraction: number) => void) => Promise<void>;
  onRename?: (image: LibraryImage, name: string) => Promise<void>;
  onMove?: (image: LibraryImage, group: string | null) => Promise<void>;
  onReplace?: (image: LibraryImage, file: File) => Promise<void>;
  onDelete?: (image: LibraryImage) => Promise<void>;
  /** Picker mode: a "Use" button on each image. */
  onSelect?: (image: LibraryImage) => void;
  accept?: string;
  maxSizeMb?: number;
  /** The most images the library may hold. */
  limit?: number;
}>;

/**
 * A grid of images with upload (type and size checked, progress shown), preview, rename, move between folders,
 * replace, copy link and delete (confirmed). In picker mode each image has "Use".
 */
export function ImageLibrary({ images, groups = [], loading, error, onUpload, onRename, onMove, onReplace, onDelete, onSelect, accept = IMAGE_TYPES, maxSizeMb = 5, limit }: ImageLibraryProps) {
  const confirm = useConfirmOrNative();
  const [group, setGroup] = useState<string>('');
  const [query, setQuery] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [menu, setMenu] = useState<{ image: LibraryImage; anchor: HTMLElement } | null>(null);
  const [preview, setPreview] = useState<LibraryImage | null>(null);
  const [renaming, setRenaming] = useState<{ image: LibraryImage; name: string } | null>(null);
  const [moving, setMoving] = useState<{ image: LibraryImage; group: string } | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replacing = useRef<LibraryImage | null>(null);

  const shown = images.filter((i) => (!group || i.group === group) && i.name.toLowerCase().includes(query.trim().toLowerCase()));
  const full = limit !== undefined && images.length + uploads.length >= limit;

  const upload = async (files: File[]) => {
    const room = limit === undefined ? files.length : Math.max(0, limit - images.length - uploads.length);
    if (files.length > room) notifyError(tn(room, 'Only {{count}} more image fit in the library (limit {{limit}}).', 'Only {{count}} more images fit in the library (limit {{limit}}).', { limit: limit! }));
    for (const file of files.slice(0, room)) {
      const problem = uploadProblem(file, accept, maxSizeMb);
      if (problem) { notifyError(problem); continue; }
      const key = `${file.name}-${Date.now()}-${Math.random()}`;
      setUploads((u) => [...u, { key, name: file.name, progress: 0 }]);
      try {
        await onUpload!(file, group || null, (progress) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress } : x))));
        notifySuccess(t('Uploaded {{file}}', { file: file.name }));
      } catch (err) {
        notifyError(t('Could not upload {{file}}: {{message}}', { file: file.name, message: (err as Error).message }));
      } finally {
        setUploads((u) => u.filter((x) => x.key !== key));
      }
    }
  };
  const act = async (label: string, work: () => Promise<void>) => {
    try {
      await work();
      notifySuccess(label);
    } catch (err) {
      notifyError((err as Error).message);
    }
  };
  const close = () => setMenu(null);
  const image = menu?.image;

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1, mb: 1.5, alignItems: { sm: 'center' } }}>
        {groups.length > 0 && (
          <TextField select label={t('Folder')} value={group} onChange={(e) => setGroup(e.target.value)} sx={{ minWidth: 180 }}>
            <MenuItem value="">{t('All images')}</MenuItem>
            {groups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
          </TextField>
        )}
        <TextField label={t('Search images')} value={query} onChange={(e) => setQuery(e.target.value)} sx={{ flexGrow: 1 }} />
        {limit !== undefined && <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{images.length} / {limit}</Typography>}
        {onUpload && (
          <>
            <Button variant="contained" startIcon={<CloudUpload />} disabled={full} onClick={() => uploadInput.current!.click()}>{t('Upload')}</Button>
            <input ref={uploadInput} type="file" accept={accept} multiple hidden data-testid="image-upload"
              onChange={(e) => { const files = [...e.target.files!]; e.target.value = ''; void upload(files); }} />
          </>
        )}
      </Stack>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
        {t('{{types}} up to {{max}} MB each.', { types: typeNames(accept.split(',')), max: maxSizeMb })}
      </Typography>
      {uploads.map((u) => (
        <Box key={u.key} sx={{ mb: 1 }}>
          <Typography variant="caption">{t('Uploading {{file}}…', { file: u.name })}</Typography>
          <LinearProgress variant="determinate" value={u.progress * 100} aria-label={t('Uploading {{file}}', { file: u.name })} />
        </Box>
      ))}
      {loading && <LinearProgress aria-label={t('Loading images')} sx={{ mb: 1 }} />}
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {!loading && shown.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>{images.length ? t('No images match.') : t('No images yet.')}</Typography>}
      <Box component="ul" aria-label={t('Images')} sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))', gap: 1.5 }}>
        {shown.map((img) => (
          <Paper key={img.id} component="li" variant="outlined" sx={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <Box component="button" type="button" onClick={() => setPreview(img)} aria-label={t('Preview {{image}}', { image: img.name })}
              sx={{ all: 'unset', cursor: 'zoom-in', aspectRatio: '4 / 3', bgcolor: tokens.sunken, display: 'grid', placeItems: 'center', '&:focus-visible': { outline: `2px solid ${tokens.focus}`, outlineOffset: -2 } }}>
              <Box component="img" src={img.url} alt={img.name} loading="lazy" sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }} />
            </Box>
            <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5, gap: 0.5 }}>
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap title={img.name}>{img.name}</Typography>
                {img.size !== undefined && <Typography variant="caption" color="text.secondary">{fileSize(img.size)}</Typography>}
              </Box>
              {onSelect && <Button size="small" onClick={() => onSelect(img)}>{t('Use')}</Button>}
              <IconButton size="small" aria-label={t('{{image}} actions', { image: img.name })} onClick={(e) => setMenu({ image: img, anchor: e.currentTarget })}><MoreVert fontSize="small" /></IconButton>
            </Stack>
          </Paper>
        ))}
      </Box>

      <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={close}>
        <MenuItem onClick={() => { setPreview(image!); close(); }}>{t('Preview')}</MenuItem>
        <MenuItem onClick={() => { void act(t('Link copied'), () => navigator.clipboard.writeText(image!.url)); close(); }}>{t('Copy link')}</MenuItem>
        {onRename && <MenuItem onClick={() => { setRenaming({ image: image!, name: image!.name }); close(); }}>{t('Rename')}</MenuItem>}
        {onMove && groups.length > 0 && <MenuItem onClick={() => { setMoving({ image: image!, group: image!.group ?? '' }); close(); }}>{t('Move to folder')}</MenuItem>}
        {onReplace && <MenuItem onClick={() => { replacing.current = image!; close(); replaceInput.current!.click(); }}>{t('Replace')}</MenuItem>}
        {onDelete && (
          <MenuItem sx={{ color: 'error.main' }} onClick={() => {
            const target = image!;
            close();
            void confirm({ title: t('Delete {{image}}?', { image: target.name }), message: t('Pages and emails that use this image will show a broken image.'), confirmLabel: t('Delete'), destructive: true })
              .then((yes) => { if (yes) void act(t('Deleted {{image}}', { image: target.name }), () => onDelete(target)); });
          }}>{t('Delete')}</MenuItem>
        )}
      </Menu>
      <input ref={replaceInput} type="file" accept={accept} hidden data-testid="image-replace"
        onChange={(e) => {
          const file = e.target.files![0]!;
          e.target.value = '';
          const target = replacing.current!;
          const problem = uploadProblem(file, accept, maxSizeMb);
          if (problem) { notifyError(problem); return; }
          void act(t('Replaced {{image}}', { image: target.name }), () => onReplace!(target, file));
        }} />

      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} maxWidth="md" fullWidth aria-labelledby="image-preview-title">
        {preview && (
          <>
            <DialogTitle id="image-preview-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box component="span" sx={{ flexGrow: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{preview.name}</Box>
              <IconButton aria-label={t('Close preview')} onClick={() => setPreview(null)}><Close /></IconButton>
            </DialogTitle>
            <DialogContent>
              <Box component="img" src={preview.url} alt={preview.name} sx={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', mx: 'auto', bgcolor: tokens.sunken }} />
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {[preview.width && preview.height ? `${preview.width} × ${preview.height}` : null, preview.size !== undefined ? fileSize(preview.size) : null, preview.group].filter(Boolean).join(' · ')}
              </Typography>
            </DialogContent>
          </>
        )}
      </Dialog>

      {renaming && (
        <FormDialog title={t('Rename image')} submitLabel={t('Rename')} onClose={() => setRenaming(null)}
          onSubmit={async () => {
            const name = renaming.name.trim();
            if (!name) throw new Error(t('Enter a name.'));
            await onRename!(renaming.image, name);
            notifySuccess(t('Image renamed'));
            setRenaming(null);
          }}>
          <TextField autoFocus label={t('Name')} value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} fullWidth />
        </FormDialog>
      )}
      {moving && (
        <FormDialog title={t('Move {{image}}', { image: moving.image.name })} submitLabel={t('Move')} onClose={() => setMoving(null)}
          onSubmit={async () => {
            await onMove!(moving.image, moving.group || null);
            notifySuccess(t('Image moved'));
            setMoving(null);
          }}>
          <TextField select label={t('Folder')} value={moving.group} onChange={(e) => setMoving({ ...moving, group: e.target.value })} fullWidth>
            <MenuItem value="">{t('No folder')}</MenuItem>
            {groups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
          </TextField>
        </FormDialog>
      )}
    </Box>
  );
}
