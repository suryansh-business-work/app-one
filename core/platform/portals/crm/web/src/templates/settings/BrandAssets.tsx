/**
 * Logos & Images: the brand library's three shelves (logos, banners, images). The logo picked as the email logo
 * replaces the organization logo in the header of every CRM email; banners and images are handed to the AI writer.
 * Upload problems are listed in a warning and failed actions in an error alert; each change reloads the settings so
 * the page shows exactly what the server kept.
 */
import { Card, Form, FormDialog, FormSelect, FormSubmit, FormText, uploadFile, useConfirmOrNative, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import CloseIcon from '@mui/icons-material/Close';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { imageLinkSchema, imageNameSchema } from '../../schemas.ts';
import { addAssets, removeAsset, setEmailLogo, updateAsset, type Asset, type AssetKind, type EmailSettingsView, type NewAsset } from '../api.ts';
import { BrandAssetGroup, EMAIL_IMAGE_TYPES, imageMeta, MAX_IMAGE_MB, SHELVES } from './BrandAssetGroup.tsx';

export { SHELVES } from './BrandAssetGroup.tsx';

/** How long to wait for an image to decode before uploading it without its size. */
const SIZE_TIMEOUT_MS = 3000;

/** The pixel size of an image file, when the browser can read it in time. */
function sizeOf(file: File): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (typeof URL.createObjectURL !== 'function') return resolve({});
    const url = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;
    const done = (size: { width?: number; height?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(size);
    };
    const timer = setTimeout(() => done({}), SIZE_TIMEOUT_MS);
    img.onload = () => done(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : {});
    img.onerror = () => done({});
    img.src = url;
  });
}

/** Why a file cannot go into the brand library, or null. */
export function brandFileProblem(file: File): string | null {
  if (!(EMAIL_IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name}: this file type is not supported here.`;
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) return `${file.name} is over ${MAX_IMAGE_MB} MB. Compress it and try again.`;
  return null;
}

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function RenameDialog({ asset, onClose, onSaved }: Readonly<{ asset: Asset; onClose: () => void; onSaved: () => Promise<void> }>) {
  const { org } = usePortal();
  const form = useSchemaForm(imageNameSchema, {
    defaultValues: { name: asset.name },
    onSubmit: async (values) => {
      await updateAsset(org.slug, asset.id, values);
      await onSaved();
      onClose();
    },
  });
  return (
    <FormDialog title="Rename image" submitLabel="Rename" form={form} onClose={onClose}>
      <FormText name="name" label="Name" autoFocus slotProps={{ htmlInput: { maxLength: 120 } }} />
    </FormDialog>
  );
}

/** An image from the web, onto one of the shelves. */
function AddLink({ full, onSaved }: Readonly<{ full: boolean; onSaved: () => Promise<void> }>) {
  const { org } = usePortal();
  const form = useSchemaForm(imageLinkSchema, {
    defaultValues: { kind: 'banner' as AssetKind, url: '', name: '' },
    onSubmit: async ({ kind, url, name }) => {
      await addAssets(org.slug, [{ kind, url, name: name || undefined }]);
      form.reset({ kind, url: '', name: '' });
      await onSaved();
    },
  });
  return (
    <Card title="Add an image by link">
      <Form form={form}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
          <FormSelect name="kind" size="small" label="Shelf" options={SHELVES.map((s) => ({ value: s.kind, label: s.label }))} sx={{ width: { sm: 160 }, flexShrink: 0 }} />
          <FormText name="url" size="small" label="Image link (https)" />
          <FormText name="name" size="small" label="Name" sx={{ width: { sm: 220 }, flexShrink: 0 }} />
          <FormSubmit variant="outlined" busyLabel="Adding…" disabled={full}>Add</FormSubmit>
        </Stack>
      </Form>
    </Card>
  );
}

type Props = Readonly<{ view: EmailSettingsView; onChange: (view: EmailSettingsView) => void; reload: () => Promise<void> }>;

export function BrandAssets({ view, reload }: Props) {
  const { org } = usePortal();
  const confirm = useConfirmOrNative();
  const manage = view.canManage;
  const [busy, setBusy] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<Asset | null>(null);
  const [renaming, setRenaming] = useState<Asset | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replacing = useRef<Asset | null>(null);
  const primaryLogoId = view.emailLogo ?? null;
  const full = view.assets.length >= view.maxAssets;
  const orgLogoLabel = view.orgLogoUrl ? 'Use the organization logo instead' : 'Use the organization name instead';

  /** Runs one change and reloads; a failure goes to the error alert. Resolves whether it worked. */
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      await work();
      await reload();
      return true;
    } catch (e) {
      setActionError(message(e, 'That did not work. Try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Checks and uploads files one by one; those that fail are listed and do not stop the others. */
  const uploadAll = async (files: readonly File[]) => {
    const problems: string[] = [];
    const done: { fileId: string; name: string; width?: number; height?: number }[] = [];
    for (const file of files) {
      const problem = brandFileProblem(file);
      if (problem) { problems.push(problem); continue; }
      try {
        const [f, size] = await Promise.all([uploadFile(org.slug, file, { module: 'email-assets', field: 'file' }), sizeOf(file)]);
        done.push({ fileId: f.id, name: file.name, ...size });
      } catch (e) {
        problems.push(`${file.name}: ${message(e, 'Uploading failed')}`);
      }
    }
    setUploadErrors(problems);
    return done;
  };

  const add = async (kind: AssetKind, files: File[]) => {
    const room = Math.max(0, view.maxAssets - view.assets.length);
    setBusy(true);
    const uploaded = await uploadAll(files.slice(0, room));
    if (files.length > room) setUploadErrors((p) => [...p, `Only ${room} more image${room === 1 ? '' : 's'} fit in the library (limit ${view.maxAssets}).`]);
    setBusy(false);
    if (uploaded.length === 0) return;
    const items: NewAsset[] = uploaded.map((u) => ({ kind, ...u, name: u.name.replace(/\.[^.]+$/, '') }));
    await run(() => addAssets(org.slug, items));
  };

  const replace = async (asset: Asset, file: File) => {
    setBusy(true);
    const [uploaded] = await uploadAll([file]);
    setBusy(false);
    if (!uploaded) return;
    const { name: _name, ...change } = uploaded;
    await run(() => updateAsset(org.slug, asset.id, change));
  };

  const actions = {
    preview: (asset: Asset) => setPreviewing(asset),
    toggleLogo: (asset: Asset) => void run(() => setEmailLogo(org.slug, asset.id === primaryLogoId ? null : asset.id)),
    replace: (asset: Asset) => { replacing.current = asset; replaceInput.current?.click(); },
    rename: (asset: Asset) => { setActionError(null); setRenaming(asset); },
    refile: (asset: Asset, kind: AssetKind) => void run(() => updateAsset(org.slug, asset.id, { kind })),
    remove: (asset: Asset) => {
      const name = asset.name || 'Untitled image';
      void confirm({ title: `Delete ${name}?`, message: `Delete "${name}" from the library? Templates that use it lose it.`, confirmLabel: 'Delete', destructive: true })
        .then((yes) => { if (yes) void run(() => removeAsset(org.slug, asset.id)); });
    },
  };

  return (
    <Stack spacing={2.5}>
      <Alert severity="info">
        Pick an email logo to replace the organization logo in the header of every CRM email. Banners and images are offered to the AI writer. PNG, JPG or GIF only, so they show in every mail app.
      </Alert>
      {uploadErrors.length > 0 && (
        <Alert severity="warning" onClose={() => setUploadErrors([])}>
          {uploadErrors.map((m, i) => <div key={`${i}-${m}`}>{m}</div>)}
        </Alert>
      )}
      {actionError && <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>}
      {full && <Typography variant="body2" color="text.secondary">The library is full ({view.maxAssets} images). Delete one to upload more.</Typography>}

      {SHELVES.map((shelf, i) => (
        <Stack key={shelf.kind} spacing={2.5}>
          {i > 0 && <Divider />}
          <BrandAssetGroup
            shelf={shelf} assets={view.assets.filter((a) => a.kind === shelf.kind)} primaryLogoId={primaryLogoId} orgLogoLabel={orgLogoLabel}
            busy={busy} manage={manage} full={full} onUpload={(files) => void add(shelf.kind, files)} actions={actions}
          />
        </Stack>
      ))}

      {manage && <AddLink full={full} onSaved={reload} />}

      <input
        ref={replaceInput} type="file" hidden accept={EMAIL_IMAGE_TYPES.join(',')} data-testid="brand-replace-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const target = replacing.current;
          e.target.value = '';
          replacing.current = null;
          if (file && target) void replace(target, file);
        }}
      />

      <Dialog open={Boolean(previewing)} onClose={() => setPreviewing(null)} maxWidth="md" fullWidth aria-labelledby="brand-preview-title">
        {previewing && (
          <>
            <DialogTitle id="brand-preview-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box component="span" sx={{ flexGrow: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{previewing.name || 'Untitled image'}</Box>
              <IconButton aria-label="Close preview" onClick={() => setPreviewing(null)}><CloseIcon /></IconButton>
            </DialogTitle>
            <DialogContent>
              <Box component="img" src={previewing.url} alt={previewing.name} sx={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', mx: 'auto' }} />
              {imageMeta(previewing) && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{imageMeta(previewing)}</Typography>}
            </DialogContent>
          </>
        )}
      </Dialog>

      {renaming && <RenameDialog asset={renaming} onClose={() => setRenaming(null)} onSaved={reload} />}
    </Stack>
  );
}
