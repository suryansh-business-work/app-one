/**
 * Logos & Images: the email logo and the brand library's three shelves (logos, banners, images), with upload,
 * links, rename, move between shelves, replace and delete. Duncit's `BrandAssetsPanel` and `BrandAssetGroup`.
 */
import { Card, ImageLibrary, notifyError, notifySuccess, uploadFile, usePortal, type LibraryImage } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { addAssets, removeAsset, setEmailLogo, updateAsset, type Asset, type AssetKind, type EmailSettingsView } from '../api.ts';

export const SHELVES: { kind: AssetKind; label: string; hint: string }[] = [
  { kind: 'logo', label: 'Logos', hint: 'A wide logo on a transparent background, about 300 px wide.' },
  { kind: 'banner', label: 'Banners', hint: 'Full-width header images, ideally 1200 × 400 px.' },
  { kind: 'image', label: 'Images', hint: 'Photos and illustrations to place inside an email.' },
];
const kindOf = (label: string | null): AssetKind => SHELVES.find((s) => s.label === label)?.kind ?? 'image';
const labelOf = (kind: AssetKind) => SHELVES.find((s) => s.kind === kind)!.label;

/** The pixel size of an image file, when the browser can read it within two seconds. */
function sizeOf(file: File): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (typeof URL.createObjectURL !== 'function') return resolve({});
    const url = URL.createObjectURL(file);
    const img = new Image();
    const timer = setTimeout(() => { resolve({}); URL.revokeObjectURL(url); }, 2000);
    img.onload = () => { clearTimeout(timer); resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { clearTimeout(timer); resolve({}); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

type Props = Readonly<{ view: EmailSettingsView; onChange: (view: EmailSettingsView) => void; reload: () => Promise<void> }>;

export function BrandAssets({ view, onChange, reload }: Props) {
  const { org } = usePortal();
  const manage = view.canManage;
  const [link, setLink] = useState({ kind: 'banner' as AssetKind, url: '', name: '' });
  const [linkError, setLinkError] = useState<string | null>(null);
  const logos = view.assets.filter((a) => a.kind === 'logo');
  const images: LibraryImage[] = view.assets.map((a) => ({
    id: a.id, url: a.url, name: a.name, group: labelOf(a.kind), size: a.size ?? undefined, width: a.width ?? undefined, height: a.height ?? undefined,
  }));
  const replace = (asset: Asset) => onChange({ ...view, assets: view.assets.map((a) => (a.id === asset.id ? asset : a)) });

  const pickLogo = async (id: string | null) => {
    try {
      await setEmailLogo(org.slug, id);
      onChange({ ...view, emailLogo: id, assets: view.assets.map((a) => ({ ...a, isEmailLogo: a.id === id })) });
      notifySuccess(id ? 'Email logo set' : 'Emails use the organization logo');
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    }
  };

  const addLink = async () => {
    setLinkError(null);
    try {
      const r = await addAssets(org.slug, [{ kind: link.kind, url: link.url.trim(), name: link.name.trim() || undefined }]);
      onChange({ ...view, assets: [...r.added, ...view.assets] });
      setLink({ ...link, url: '', name: '' });
      notifySuccess('Image added');
    } catch (e) {
      setLinkError(e instanceof Error ? e.message : 'Adding failed');
    }
  };

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Pick an email logo to replace the organization logo in the header of every CRM email. Banners and images are offered to the AI writer. PNG, JPG or GIF only, so they show in every mail app.
      </Typography>

      <Card title="Email logo">
        <RadioGroup
          aria-label="Email logo"
          value={view.emailLogo ?? ''}
          onChange={(e) => void pickLogo(e.target.value || null)}
        >
          <FormControlLabel value="" disabled={!manage} control={<Radio />} label={view.orgLogoUrl ? 'Use the organization logo instead' : 'The organization name (no logo uploaded)'} />
          {logos.map((l) => (
            <FormControlLabel
              key={l.id} value={l.id} disabled={!manage} control={<Radio />}
              label={(
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Box component="img" src={l.url} alt="" sx={{ height: 28, maxWidth: 140, objectFit: 'contain', bgcolor: 'action.hover', borderRadius: 0.5 }} />
                  <span>{l.name}</span>
                </Stack>
              )}
            />
          ))}
        </RadioGroup>
        {logos.length === 0 && <Typography variant="body2" color="text.secondary">No logos yet. Emails use the organization logo.</Typography>}
      </Card>

      <Card title="Brand library">
        <Box component="ul" sx={{ m: 0, mb: 1.5, pl: 2 }}>
          {SHELVES.map((s) => <li key={s.kind}><Typography variant="body2"><strong>{s.label}</strong>: {s.hint}</Typography></li>)}
        </Box>
        <ImageLibrary
          images={images}
          groups={SHELVES.map((s) => s.label)}
          accept="image/png,image/jpeg,image/gif"
          maxSizeMb={10}
          limit={view.maxAssets}
          onUpload={manage ? async (file, group, onProgress) => {
            const f = await uploadFile(org.slug, file, { module: 'email-assets', field: 'file' }, onProgress);
            const size = await sizeOf(file);
            await addAssets(org.slug, [{ kind: kindOf(group), fileId: f.id, name: file.name.replace(/\.[^.]+$/, ''), ...size }]);
            await reload();
          } : undefined}
          onRename={manage ? async (image, name) => { replace(await updateAsset(org.slug, image.id, { name })); } : undefined}
          onMove={manage ? async (image, group) => { await updateAsset(org.slug, image.id, { kind: kindOf(group) }); await reload(); } : undefined}
          onReplace={manage ? async (image, file) => {
            const f = await uploadFile(org.slug, file, { module: 'email-assets', field: 'file' });
            replace(await updateAsset(org.slug, image.id, { fileId: f.id, ...(await sizeOf(file)) }));
          } : undefined}
          onDelete={manage ? async (image) => { await removeAsset(org.slug, image.id); await reload(); } : undefined}
        />
      </Card>

      {manage && (
        <Card title="Add an image by link">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField size="small" select label="Shelf" value={link.kind} onChange={(e) => setLink({ ...link, kind: e.target.value as AssetKind })} sx={{ minWidth: 140 }}>
              {SHELVES.map((s) => <MenuItem key={s.kind} value={s.kind}>{s.label}</MenuItem>)}
            </TextField>
            <TextField size="small" label="Image link (https)" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} sx={{ flexGrow: 1 }} error={Boolean(linkError)} helperText={linkError ?? undefined} />
            <TextField size="small" label="Name" value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} />
            <Button variant="outlined" onClick={() => void addLink()} disabled={!link.url.trim()}>Add</Button>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
