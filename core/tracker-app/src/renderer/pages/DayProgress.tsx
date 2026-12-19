import { Box, CircularProgress, LinearProgress, Typography } from '@mui/material';
import { t } from '../../shared/texts.ts';
import { clockTime } from '../../shared/time.ts';
import { useApp } from '../bridge.tsx';

/** How far the day is, as the bar or the ring the person chose. Without a target only the time. */
export function DayProgress({ worked, target }: Readonly<{ worked: number; target: number }>) {
  const ring = useApp().prefs.progress === 'ring' && target > 0;
  const drawn = { variant: 'determinate', color: worked < target ? 'secondary' : 'success', value: Math.min(100, (worked / target) * 100), 'aria-label': t('today.progress') } as const;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2.5 }}>
      {ring && (
        <Box sx={{ position: 'relative', display: 'inline-flex', width: 96, height: 96 }}>
          <Box aria-hidden="true" sx={{ position: 'absolute', inset: 0, borderRadius: '50%', border: 10, borderColor: 'divider' }} />
          <CircularProgress {...drawn} size={96} thickness={4.6} />
        </Box>
      )}
      <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
        <Typography component="p" sx={{ fontSize: '2.25rem', lineHeight: 1.2, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{clockTime(worked)}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{target > 0 ? t('today.target', { done: clockTime(worked), target: clockTime(target) }) : t('today.noTarget')}</Typography>
        {target > 0 && !ring && <LinearProgress {...drawn} sx={{ mt: 1.5 }} />}
      </Box>
    </Box>
  );
}
