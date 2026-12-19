import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useId, type FocusEventHandler, type Ref } from 'react';
import { t } from '../i18n/texts.ts';

/** `#abc` or `#aabbcc`. */
export const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "#abc" to "#aabbcc" (what a native colour input takes); other values unchanged. */
export function longHex(hex: string): string {
  return /^#[0-9a-f]{3}$/i.test(hex) ? `#${[...hex.slice(1)].map((c) => c + c).join('')}`.toLowerCase() : hex.toLowerCase();
}

/** A colour as a swatch (the browser's colour picker) beside its hex code; a wrong code shows "Must be a hex colour". */
export function ColorField({ label, value, onChange, hint, error, ...input }: Readonly<{ label: string; value: string; onChange: (hex: string) => void; hint?: string; error?: string; name?: string; required?: boolean; disabled?: boolean; inputRef?: Ref<HTMLInputElement>; onBlur?: FocusEventHandler }>) {
  const valid = HEX_COLOR.test(value);
  const wrong = error ?? (valid ? undefined : t('Must be a hex colour, like #d10f49'));
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Box
        component="input"
        type="color"
        aria-label={t('{{label}} swatch', { label })}
        value={valid ? longHex(value) : '#000000'}
        disabled={input.disabled}
        onChange={(e) => onChange((e.target as HTMLInputElement).value)}
        sx={{ width: 40, height: 40, p: 0.25, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', cursor: 'pointer', flexShrink: 0 }}
      />
      <TextField {...input} label={label} value={value} onChange={(e) => onChange(e.target.value.trim())} error={Boolean(wrong)} helperText={wrong ?? hint ?? ' '} slotProps={{ htmlInput: { maxLength: 7, spellCheck: false } }} fullWidth />
    </Stack>
  );
}

/** A number on a slider with its value in pixels (or `unit`) beside the label. */
export function SliderField({ label, value, onChange, min, max, step = 1, unit = 'px', hint, disabled }: Readonly<{ label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit?: string; hint?: string; disabled?: boolean }>) {
  const id = useId();
  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
        <Typography id={id} variant="body2">{label}</Typography>
        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{value}{unit}</Typography>
      </Stack>
      <Slider aria-labelledby={id} value={value} min={min} max={max} step={step} disabled={disabled} onChange={(_, v) => onChange(v as number)} valueLabelDisplay="auto" getAriaValueText={(v) => `${v}${unit}`} />
      {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
    </Box>
  );
}
