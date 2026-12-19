import { Box, Tooltip, Typography } from '@mui/material';
import type { Day } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { clockTime, HOUR } from '../../shared/time.ts';
import { longDay } from '../format.ts';

const HEIGHT = 140;
const STEP = 2 * HOUR;

/** Worked hours of each day as columns. The calendar above says the same in words, so this is a picture for the eyes only. */
export function DayChart({ days }: Readonly<{ days: readonly Day[] }>) {
  const most = Math.max(...days.map(({ workedMs }) => workedMs));
  if (most <= 0) return null;
  const top = Math.ceil(most / STEP) * STEP;
  const line = (ms: number) => ({ position: 'absolute', insetInline: 0, bottom: `${(ms / top) * 100}%`, borderTop: 1, borderColor: 'divider' }) as const;
  return (
    <Box component="figure" aria-hidden="true" sx={{ m: 0 }}>
      <Typography component="figcaption" variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>{t('time.chart')}</Typography>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={{ position: 'relative', width: 38, flexShrink: 0, height: HEIGHT }}>
          {[0, top / 2, top].map((ms) => <Typography key={ms} variant="caption" sx={{ position: 'absolute', right: 0, whiteSpace: 'nowrap', bottom: `calc(${(ms / top) * 100}% - 0.6rem)`, lineHeight: '1.2rem', fontVariantNumeric: 'tabular-nums' }}>{clockTime(ms)}</Typography>)}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ position: 'relative', height: HEIGHT, display: 'flex', alignItems: 'flex-end', gap: '2px' }}>
            {[0, top / 2, top].map((ms) => <Box key={ms} sx={line(ms)} />)}
            {days.map(({ day, workedMs }) => (
              <Tooltip key={day} title={`${longDay(day)}: ${clockTime(workedMs)}`} placement="top">
                <Box sx={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', position: 'relative', '&:hover': { bgcolor: 'action.hover' } }}>
                  <Box sx={{ width: '100%', maxWidth: 24, height: `${(workedMs / top) * 100}%`, bgcolor: 'secondary.main', borderRadius: '4px 4px 0 0' }} />
                </Box>
              </Tooltip>
            ))}
          </Box>
          <Box sx={{ display: 'flex', gap: '2px', mt: 0.5 }}>
            {days.map(({ day }, index) => <Typography key={day} variant="caption" sx={{ flex: 1, textAlign: 'center', whiteSpace: 'nowrap', width: 0 }}>{days.length <= 7 || index % 5 === 0 ? Number(day.slice(8)) : ''}</Typography>)}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
