/**
 * Logos & Images: the brand library's three shelves (logos, banners, images). The logo picked as the email logo
 * replaces the organization logo in the header of every CRM email; banners and images are handed to the AI writer.
 * Upload problems are listed in a warning and failed actions in an error alert; each change reloads the settings so
 * the page shows exactly what the server kept. Duncit's `BrandAssetsPanel`, `useBrandAssets` and `useImageDialogs`.
 */
import { Card, FormDialog, uploadFile, useConfirmOrNative, usePortal } from '@dashapp/platform-ui';
import CloseIcon from '@mui/icons-material/Close';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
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

type Props = Readonly<{ view: EmailSettingsView; onChange: (view: EmailSettingsView) => void; reload: () => Promise<void> }>;

export function BrandAssets({ view, reload }: Props) {
  const { org } = usePortal();
  const confirm = useConfirmOrNative();
  const manage = view.canManage;
  const [busy, setBusy] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<Asset | null>(null);
  const [renaming, setRenaming] = useState<{ asset: Asset; name: string } | null>(null);
  const [link, setLink] = useState({ kind: 'banner' as AssetKind, url: '', name: '' });
  const [linkError, setLinkError] = useState<string | null>(null);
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
    rename: (asset: Asset) => { setActionError(null); setRenaming({ asset, name: asset.name }); },
    refile: (asset: Asset, kind: AssetKind) => void run(() => updateAsset(org.slug, asset.id, { kind })),
    remove: (asset: Asset) => {
      const name = asset.name || 'Untitled image';
      void confirm({ title: `Delete ${name}?`, message: `Delete "${name}" from the library? Templates that use it lose it.`, confirmLabel: 'Delete', destructive: true })
        .then((yes) => { if (yes) void run(() => removeAsset(org.slug, asset.id)); });
    },
  };

  const addLink = async () => {
    setLinkError(null);
    try {
      await addAssets(org.slug, [{ kind: link.kind, url: link.url.trim(), name: link.name.trim() || undefined }]);
      setLink({ ...link, url: '', name: '' });
      await reload();
    } catch (e) {
      setLinkError(message(e, 'Adding failed'));
    }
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
      {actionError && !renaming && <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>}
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

      {manage && (
        <Card title="Add an image by link">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField size="small" select label="Shelf" value={link.kind} onChange={(e) => setLink({ ...link, kind: e.target.value as AssetKind })} sx={{ minWidth: 140 }}>
              {SHELVES.map((s) => <MenuItem key={s.kind} value={s.kind}>{s.label}</MenuItem>)}
            </TextField>
            <TextField size="small" label="Image link (https)" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} sx={{ flexGrow: 1 }} error={Boolean(linkError)} helperText={linkError ?? undefined} />
            <TextField size="small" label="Name" value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} />
            <Button variant="outlined" onClick={() => void addLink()} disabled={!link.url.trim() || full}>Add</Button>
          </Stack>
        </Card>
      )}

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

      {renaming && (
        <FormDialog
          title="Rename image" submitLabel="Rename" onClose={() => { setRenaming(null); setActionError(null); }}
          onSubmit={async () => {
            const name = renaming.name.trim();
            if (!name) throw new Error('Enter a name.');
            await updateAsset(org.slug, renaming.asset.id, { name });
            await reload();
            setRenaming(null);
          }}
        >
          <TextField autoFocus label="Name" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} fullWidth />
        </FormDialog>
      )}
    </Stack>
  );
}
