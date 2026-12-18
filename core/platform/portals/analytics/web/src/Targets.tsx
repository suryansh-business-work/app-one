import { canManage, check, FormDialog, notifySuccess, request, usePortal, z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type Tile } from './api.ts';
import { formatFigure } from './format.ts';

/** What a figure is typed in: the server keeps durations in milliseconds, people think in minutes. */
const UNITS: Partial<Record<Tile['format'], { label: string; scale: number }>> = {
  duration: { label: 'minutes', scale: 60_000 },
  percent: { label: '%', scale: 1 },
  seconds: { label: 'seconds', scale: 1 },
  days: { label: 'days', scale: 1 },
};
const scaleOf = (tile: Tile) => UNITS[tile.format]?.scale ?? 1;

/** Empty takes the target away. */
export const targetSchema = z.object({
  value: z.string().trim().refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), 'Use a number from 0 up, or leave it empty for no target'),
});

/** "Target at least 700: met" under a figure: it reads without its colour. */
export function TargetLine({ tile }: Readonly<{ tile: Tile }>) {
  if (!tile.target) return null;
  const { line, met } = tile.target;
  const words = `Target ${tile.higherIsBetter ? 'at least' : 'at most'} ${formatFigure(line, tile.format)}`;
  if (met === null) return <Typography variant="caption" component="p" color="text.secondary">{words}</Typography>;
  return <Typography variant="caption" component="p" sx={{ color: met ? 'success.main' : 'error.main' }}>{`${words}: ${met ? 'met' : 'missed'}`}</Typography>;
}

function TargetDialog({ tile, onClose, onSaved }: Readonly<{ tile: Tile; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const scale = scaleOf(tile);
  const [value, setValue] = useState(tile.target ? String(tile.target.goal / scale) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const unit = UNITS[tile.format]?.label;
  const save = async () => {
    const parsed = check(targetSchema, { value });
    setErrors(parsed.errors);
    if (!parsed.ok) return;
    const next = parsed.value.value === '' ? null : Number(parsed.value.value) * scale;
    await request(analyticsApi(org.slug, `targets/${encodeURIComponent(tile.key)}`), { method: 'PUT', body: { value: next } });
    notifySuccess(next === null ? 'Target removed.' : 'Target saved.');
    onClose();
    onSaved();
  };
  return (
    <FormDialog
      title={`Target for ${tile.label}`}
      description={tile.monthly
        ? 'Set it for a month of 30 days; a shorter or longer period is measured against its share.'
        : 'The same for every period.'}
      maxWidth="xs"
      onSubmit={save}
      onFieldErrors={setErrors}
      onClose={onClose}
    >
      <TextField
        autoFocus
        label={[tile.monthly ? 'Target a month' : 'Target', unit && `(${unit})`].filter(Boolean).join(' ')}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={!!errors.value}
        helperText={errors.value ?? `${tile.higherIsBetter ? 'Met at this figure or above' : 'Met at this figure or below'}. Leave empty for no target.`}
        slotProps={{ htmlInput: { inputMode: 'decimal' } }}
      />
    </FormDialog>
  );
}

/** The button on a tile that sets its target, for owners and admins. */
export function TargetButton({ tile, onSaved }: Readonly<{ tile: Tile; onSaved: () => void }>) {
  const { org, session } = usePortal();
  const [open, setOpen] = useState(false);
  if (!canManage(session, org)) return null;
  const words = `${tile.target ? 'Change' : 'Set'} target`;
  return (
    <>
      <Button size="small" color="inherit" aria-label={`${words}: ${tile.label}`} onClick={() => setOpen(true)} sx={{ ml: -0.75 }}>{words}</Button>
      {open && <TargetDialog tile={tile} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}
