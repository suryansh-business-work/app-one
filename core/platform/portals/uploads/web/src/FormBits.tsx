/** Small parts the pages share: choosing a folder or who sees a file, an address to copy, why something is deleted, and file pictures. */
import { check, FormDialog, notifyError, notifySuccess, z } from '@dashapp/platform-ui';
import AudioFile from '@mui/icons-material/AudioFile';
import FolderZip from '@mui/icons-material/FolderZip';
import ImageIcon from '@mui/icons-material/Image';
import InsertDriveFile from '@mui/icons-material/InsertDriveFile';
import Movie from '@mui/icons-material/Movie';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { contentUrl, useLibrary, VISIBILITIES, type FileRow, type Folder, type Kind, type Visibility } from './api.ts';

export type Choice = { value: string; label: string };
type SelectProps = Readonly<{ label: string; value: string; onChange: (value: string) => void; choices: readonly Choice[]; helperText?: string; disabled?: boolean; minWidth?: number }>;

export function Select({ label, value, onChange, choices, helperText, disabled, minWidth }: SelectProps) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} helperText={helperText} disabled={disabled} sx={{ minWidth }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      {choices.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
    </TextField>
  );
}

export type TreeRow = { folder: Folder; depth: number; path: string };
/** The folders in the order a tree shows them, each with its depth and path. */
export function treeRows(folders: readonly Folder[], parent: string | null = null, depth = 0, above = ''): TreeRow[] {
  return folders
    .filter((f) => f.parent === parent)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((folder) => {
      const path = `${above}${folder.name}`;
      return [{ folder, depth, path }, ...treeRows(folders, folder.id, depth + 1, `${path} / `)];
    });
}

/** "" is the top level. `without` leaves a folder and everything in it out (a folder cannot move into itself). */
export function FolderSelect({ folders, value, onChange, label = 'Folder', without }: Readonly<{ folders: readonly Folder[]; value: string; onChange: (id: string) => void; label?: string; without?: string }>) {
  const rows = treeRows(folders.filter((f) => f.id !== without));
  return <Select label={label} value={value} onChange={onChange} choices={[{ value: '', label: 'No folder (top level)' }, ...rows.map((r) => ({ value: r.folder.id, label: r.path }))]} />;
}

export function VisibilitySelect({ value, onChange, without }: Readonly<{ value: Visibility; onChange: (v: Visibility) => void; without?: Visibility }>) {
  return (
    <Select
      label="Who can see it"
      value={value}
      onChange={(v) => onChange(v as Visibility)}
      choices={VISIBILITIES.filter((v) => v.value !== without)}
      helperText={VISIBILITIES.find((v) => v.value === value)!.hint}
    />
  );
}

export const whole = (low: number, high: number) => {
  const say = `Enter a whole number from ${low} to ${high}.`;
  return z.coerce.number().int(say).min(low, say).max(high, say);
};
const DAYS = z.object({ days: whole(1, 365) });
/** The days a public link works as a person typed them: the number, or what is wrong with it. */
export const readDays = (days: string): { days: number; problem: string } => {
  const checked = check(DAYS, { days });
  return checked.ok ? { days: checked.value.days, problem: '' } : { days: 0, problem: checked.errors.days! };
};
export function DaysField({ value, onChange, problem, hint }: Readonly<{ value: string; onChange: (v: string) => void; problem: string; hint: string }>) {
  return <TextField type="number" label="Days the public link works" value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(problem)} helperText={problem || hint} />;
}

/** An address to copy: by its button, or by hand (a click selects all of it). */
export function CopyLine({ label, value, helperText }: Readonly<{ label: string; value: string; helperText?: string }>) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      notifySuccess('Link copied.');
    } catch {
      notifyError('The link could not be copied. Select it and copy it yourself.');
    }
  };
  return (
    <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'flex-start' }}>
      <TextField size="small" label={label} value={value} helperText={helperText} fullWidth slotProps={{ input: { readOnly: true }, htmlInput: { onFocus: (e: { target: HTMLInputElement }) => e.target.select() } }} />
      <Button variant="outlined" color="inherit" onClick={() => void copy()}>Copy</Button>
    </Stack>
  );
}

/** Asks why, then does it. The reason is kept in the file's history. */
export function ReasonDialog({ title, description, submitLabel, onSubmit, onClose }: Readonly<{ title: string; description: string; submitLabel: string; onSubmit: (reason: string) => Promise<void>; onClose: () => void }>) {
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  return (
    <FormDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      danger
      maxWidth="xs"
      onClose={onClose}
      onSubmit={async () => {
        if (reason.trim().length < 3) return setProblem('Say why, in a few words.');
        await onSubmit(reason.trim());
      }}
    >
      <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} error={Boolean(problem)} helperText={problem || 'Kept in the history.'} required autoFocus multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
    </FormDialog>
  );
}

const ICONS: Record<Kind, typeof Movie> = { image: ImageIcon, video: Movie, audio: AudioFile, document: InsertDriveFile, archive: FolderZip };

/** A picture of the file when it is one, else the icon of its kind. */
export function Thumb({ file, size }: Readonly<{ file: FileRow; size: number | string }>) {
  const [broken, setBroken] = useState(false);
  const { org } = useLibrary();
  const Icon = ICONS[file.kind];
  return (
    <Box sx={{ width: size, height: typeof size === 'number' ? size : 130, flexShrink: 0, display: 'grid', placeItems: 'center', overflow: 'hidden', bgcolor: 'action.hover', borderRadius: 1, color: 'text.secondary' }}>
      {file.kind === 'image' && !broken
        ? <Box component="img" src={contentUrl(org, file)} alt="" loading="lazy" onError={() => setBroken(true)} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <Icon fontSize={typeof size === 'number' ? 'small' : 'large'} />}
    </Box>
  );
}
