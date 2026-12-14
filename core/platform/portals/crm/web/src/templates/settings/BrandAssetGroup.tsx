/**
 * One shelf of the brand library (Logos, Banners or Images): a title, a hint, an upload button that takes several PNG,
 * JPG or GIF files, and a grid of tiles (image, name, a meta line "PNG · 300×80 · 1.2 KB", the "Email logo" badge on
 * the chosen logo and an actions menu), or a dashed empty box. Duncit's `BrandAssetGroup`, `ImageTile`, `ImageGrid`
 * and `ImageUploadButton`.
 */
import { fileSize, tokens } from '@dashapp/platform-ui';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import FindReplaceIcon from '@mui/icons-material/FindReplace';
import ImageIcon from '@mui/icons-material/Image';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import UploadIcon from '@mui/icons-material/Upload';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ReactNode } from 'react';
import type { Asset, AssetKind } from '../api.ts';

/** Image types every mail app shows; the server refuses SVG and WebP for the same reason. */
export const EMAIL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif'] as const;
/** The largest brand image (the `email-assets` file field). */
export const MAX_IMAGE_MB = 10;

export type Shelf = Readonly<{ kind: AssetKind; label: string; hint: string; empty: string; upload: string; move: string; fit: 'contain' | 'cover' }>;

/** The three shelves, in order. */
export const SHELVES: readonly Shelf[] = [
  { kind: 'logo', label: 'Logos', hint: 'A wide logo on a transparent background, about 300 px wide.', empty: 'No logos yet. Emails use the organization logo.', upload: 'Upload logos', move: 'Move to Logos', fit: 'contain' },
  { kind: 'banner', label: 'Banners', hint: 'Full-width header images, ideally 1200 × 400 px.', empty: 'No banners yet.', upload: 'Upload banners', move: 'Move to Banners', fit: 'cover' },
  { kind: 'image', label: 'Images', hint: 'Photos and illustrations to place inside an email.', empty: 'No images yet.', upload: 'Upload images', move: 'Move to Images', fit: 'cover' },
];

/** "PNG · 300×80 · 1.2 KB": whichever of the type, the pixel size and the file size are known. */
export function imageMeta(a: Pick<Asset, 'mime' | 'width' | 'height' | 'size'>): string {
  const type = a.mime ? a.mime.replace('image/', '').replace('+xml', '').toUpperCase() : '';
  const dims = a.width && a.height ? `${a.width}×${a.height}` : '';
  const bytes = a.size ? fileSize(a.size) : '';
  return [type, dims, bytes].filter(Boolean).join(' · ');
}

export type BrandAssetActions = Readonly<{
  preview: (asset: Asset) => void;
  toggleLogo: (asset: Asset) => void;
  replace: (asset: Asset) => void;
  rename: (asset: Asset) => void;
  refile: (asset: Asset, kind: AssetKind) => void;
  remove: (asset: Asset) => void;
}>;

type TileAction = { key: string; label: string; icon: ReactNode; onClick: () => void; disabled?: boolean; destructive?: boolean };

/** A checkerboard so a transparent logo's edges show. */
const checkerboard = {
  backgroundColor: 'action.hover',
  backgroundImage: (t: { palette: { divider: string } }) =>
    `linear-gradient(45deg, ${t.palette.divider} 25%, transparent 25%), linear-gradient(-45deg, ${t.palette.divider} 25%, transparent 25%)`,
  backgroundSize: '16px 16px',
};

function Tile({ asset, fit, badge, actions }: Readonly<{ asset: Asset; fit: Shelf['fit']; badge?: ReactNode; actions: TileAction[] }>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = asset.name || 'Untitled image';
  const meta = imageMeta(asset);
  const preview = actions.find((a) => a.key === 'preview');
  return (
    <Paper component="li" variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
      <Box sx={{ position: 'relative' }}>
        <Box
          component="button" type="button" onClick={preview?.onClick} aria-label={`Preview ${label}`}
          sx={{
            display: 'block', width: '100%', aspectRatio: '4 / 3', p: fit === 'contain' ? 1.5 : 0, border: 0, cursor: 'zoom-in',
            ...(fit === 'contain' ? checkerboard : { bgcolor: tokens.sunken }),
            '&:focus-visible': { outline: `2px solid ${tokens.focus}`, outlineOffset: -2 },
          }}
        >
          <Box component="img" src={asset.url} alt={label} loading="lazy" sx={{ width: '100%', height: '100%', objectFit: fit, display: 'block' }} />
        </Box>
        {badge && <Box sx={{ position: 'absolute', top: 8, left: 8 }}>{badge}</Box>}
      </Box>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', p: 1, pl: 1.5 }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="p" variant="body2" noWrap title={label} sx={{ fontWeight: 700 }}>{label}</Typography>
          {meta && <Typography component="p" variant="caption" noWrap color="text.secondary">{meta}</Typography>}
        </Box>
        <IconButton size="small" aria-label={`Actions for ${label}`} onClick={(e) => setAnchor(e.currentTarget)}><MoreVertIcon fontSize="small" /></IconButton>
      </Stack>
      <Menu open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)}>
        {actions.map((a) => (
          <MenuItem key={a.key} disabled={a.disabled} sx={a.destructive ? { color: 'error.main' } : undefined} onClick={() => { setAnchor(null); a.onClick(); }}>
            <ListItemIcon sx={a.destructive ? { color: 'error.main' } : undefined}>{a.icon}</ListItemIcon>
            <ListItemText>{a.label}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
    </Paper>
  );
}

type Props = Readonly<{
  shelf: Shelf;
  assets: readonly Asset[];
  primaryLogoId: string | null;
  orgLogoLabel: string;
  busy: boolean;
  /** Read-only for members: no upload and only Preview in the menu. */
  manage: boolean;
  /** No room left in the library. */
  full: boolean;
  onUpload: (files: File[]) => void;
  actions: BrandAssetActions;
}>;

export function BrandAssetGroup({ shelf, assets, primaryLogoId, orgLogoLabel, busy, manage, full, onUpload, actions }: Props) {
  const input = useRef<HTMLInputElement>(null);

  const tileActions = (asset: Asset): TileAction[] => {
    const isPrimary = asset.id === primaryLogoId;
    const list: TileAction[] = [{ key: 'preview', label: 'Preview', icon: <ZoomInIcon fontSize="small" />, onClick: () => actions.preview(asset) }];
    if (!manage) return list;
    if (shelf.kind === 'logo') {
      list.push({
        key: 'logo', label: isPrimary ? orgLogoLabel : 'Use as email logo',
        icon: isPrimary ? <StarBorderIcon fontSize="small" /> : <StarIcon fontSize="small" />, onClick: () => actions.toggleLogo(asset), disabled: busy,
      });
    }
    list.push(
      { key: 'replace', label: 'Replace file', icon: <FindReplaceIcon fontSize="small" />, onClick: () => actions.replace(asset), disabled: busy },
      { key: 'rename', label: 'Rename', icon: <DriveFileRenameOutlineIcon fontSize="small" />, onClick: () => actions.rename(asset), disabled: busy },
      ...SHELVES.filter((s) => s.kind !== shelf.kind).map((s) => ({
        key: `move-${s.kind}`, label: s.move, icon: <SwapHorizIcon fontSize="small" />, onClick: () => actions.refile(asset, s.kind), disabled: busy,
      })),
      { key: 'delete', label: 'Delete', icon: <DeleteIcon fontSize="small" />, onClick: () => actions.remove(asset), disabled: busy, destructive: true },
    );
    return list;
  };

  return (
    <Stack component="section" spacing={1.5} aria-label={shelf.label}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 800 }}>{shelf.label}</Typography>
          <Typography variant="body2" color="text.secondary">{shelf.hint}</Typography>
        </Box>
        {manage && (
          <>
            <input
              ref={input} type="file" hidden multiple accept={EMAIL_IMAGE_TYPES.join(',')} data-testid={`brand-upload-${shelf.kind}`}
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onUpload(files); }}
            />
            <Button size="small" variant="contained" startIcon={<UploadIcon />} loading={busy} disabled={full} onClick={() => input.current?.click()}>
              {shelf.upload}
            </Button>
          </>
        )}
      </Stack>
      {assets.length === 0 ? (
        <Stack spacing={1} sx={{ alignItems: 'center', py: 4, border: 1, borderStyle: 'dashed', borderColor: 'divider', borderRadius: 2 }}>
          <ImageIcon color="disabled" />
          <Typography variant="body2" color="text.secondary">{shelf.empty}</Typography>
        </Stack>
      ) : (
        <Box
          component="ul" aria-label={`${shelf.label} images`}
          sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' } }}
        >
          {assets.map((a) => (
            <Tile
              key={a.id} asset={a} fit={shelf.fit} actions={tileActions(a)}
              badge={a.id === primaryLogoId ? <Chip size="small" color="primary" icon={<StarIcon />} label="Email logo" /> : undefined}
            />
          ))}
        </Box>
      )}
    </Stack>
  );
}
