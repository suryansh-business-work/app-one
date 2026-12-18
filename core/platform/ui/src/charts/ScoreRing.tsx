import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import LinearProgress from '@mui/material/LinearProgress';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';

export type ScoreBand = 'high' | 'medium' | 'low' | 'none';

/** High at 70 and over, medium at 40 and over (out of `max`); `none` when there is no score yet. */
export function scoreBand(score: number | null | undefined, max = 100, cuts: readonly [number, number] = [70, 40]): ScoreBand {
  if (!Number.isFinite(score)) return 'none';
  const pctScore = ((score as number) / max) * 100;
  return pctScore >= cuts[0] ? 'high' : pctScore >= cuts[1] ? 'medium' : 'low';
}

const BAND_COLOR: Readonly<Record<ScoreBand, string>> = { high: tokens.success, medium: tokens.warning, low: tokens.error, none: tokens.textMuted };

/** A score as a ring filled to its share of `max`, coloured by band (green, amber, red). */
export function ScoreRing({ score, max = 100, size = 36, label = t('Score') }: Readonly<{ score: number | null | undefined; max?: number; size?: number; label?: string }>) {
  const band = scoreBand(score, max);
  const value = band === 'none' ? 0 : Math.min(1, Math.max(0, score! / max));
  const stroke = Math.max(3, size / 10);
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const text = band === 'none' ? '—' : String(Math.round(score!));
  return (
    <Box role="img" aria-label={band === 'none' ? t('{{label}}: not scored', { label }) : t('{{label}}: {{score}} out of {{max}}', { label, score: text, max })} sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tokens.border} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={BAND_COLOR[band]} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${circumference * value} ${circumference}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: Math.max(10, size / 3.2), fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: tokens.text }}>{text}</Box>
    </Box>
  );
}

/** One line of a score breakdown: a factor, its points and the most it can give. */
export type ScoreFactor = { label: string; points: number; max: number; note?: string };

export type ScoreQuickViewProps = Readonly<{
  score: number | null | undefined;
  max?: number;
  /** "Qualified", "Warm" — the score's class. */
  classification?: string | null;
  factors?: readonly ScoreFactor[];
  /** More detail (evidence, last checked) under the factors. */
  footer?: ReactNode;
  label?: string;
  size?: number;
}>;

/**
 * A score ring that opens a quick view on click: the score, its class and each factor's points as a bar. Use it in
 * table cells and detail heroes.
 */
export function ScoreQuickView({ score, max = 100, classification, factors = [], footer, label = t('Score'), size = 36 }: ScoreQuickViewProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const band = scoreBand(score, max);
  return (
    <>
      <Box component="button" type="button" aria-haspopup="dialog" aria-expanded={Boolean(anchor)} aria-label={t('{{label}} details', { label })}
        onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget); }}
        sx={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 0.75, borderRadius: 1, '&:focus-visible': { outline: `2px solid ${tokens.focus}`, outlineOffset: 2 } }}>
        <ScoreRing score={score} max={max} size={size} label={label} />
        {classification && <Chip label={classification} size="small" variant="outlined" />}
      </Box>
      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        onClick={(e) => e.stopPropagation()} slotProps={{ paper: { role: 'dialog', 'aria-label': t('{{label}} details', { label }), sx: { p: 2, width: 320, maxWidth: 'calc(100vw - 32px)' } } }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <ScoreRing score={score} max={max} size={56} label={label} />
          <Box>
            <Typography variant="subtitle2">{label}</Typography>
            <Typography variant="body2" color="text.secondary">{band === 'none' ? t('Not scored yet') : t('{{score}} out of {{max}}', { score: Math.round(score!), max })}{classification ? ` · ${classification}` : ''}</Typography>
          </Box>
        </Stack>
        {factors.length > 0 && <Divider sx={{ my: 1.5 }} />}
        <Stack spacing={1}>
          {factors.map((f) => (
            <Box key={f.label}>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2">{f.label}</Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{f.points} / {f.max}</Typography>
              </Stack>
              <LinearProgress variant="determinate" value={f.max > 0 ? Math.min(100, (f.points / f.max) * 100) : 0} aria-label={t('{{factor}}: {{points}} of {{max}}', { factor: f.label, points: f.points, max: f.max })} sx={{ height: 6, borderRadius: 3 }} />
              {f.note && <Typography variant="caption" color="text.secondary">{f.note}</Typography>}
            </Box>
          ))}
        </Stack>
        {footer && <Box sx={{ mt: 1.5 }}>{footer}</Box>}
      </Popover>
    </>
  );
}
