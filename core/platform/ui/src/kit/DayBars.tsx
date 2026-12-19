import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import { hiddenText } from '../theme.ts';

export type DayBar = Readonly<{
  /** What the bar is for, such as a date. */
  key: string;
  /** The figures in words: shown on hover, and read out instead of the bar. */
  text: string;
  /** From top to bottom, each with a palette colour such as `error.main`. */
  parts: ReadonlyArray<Readonly<{ value: number; color: string }>>;
}>;

/** One small bar for each day, stacked from its parts. A list for screen readers, so every figure can be read. */
export function DayBars({ label, bars, height = 96 }: Readonly<{ label: string; bars: readonly DayBar[]; height?: number }>) {
  const total = (bar: DayBar) => bar.parts.reduce((sum, part) => sum + part.value, 0);
  const most = Math.max(...bars.map(total)) || 1;
  return (
    <Box component="ul" aria-label={label} sx={{ display: 'flex', gap: bars.length > 45 ? '1px' : '2px', height, m: 0, p: 0, listStyle: 'none', borderBottom: 1, borderColor: 'divider' }}>
      {bars.map((bar) => (
        <Tooltip key={bar.key} title={bar.text} describeChild>
          <Box component="li" sx={{ position: 'relative', flex: 1, minWidth: '1px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', '&:hover': { bgcolor: 'action.hover' } }}>
            <Box component="span" sx={hiddenText}>{bar.text}</Box>
            {bar.parts.filter((part) => part.value > 0).map((part) => (
              <Box key={part.color} aria-hidden sx={{ height: `${(part.value / most) * 100}%`, minHeight: 2, width: '100%', maxWidth: 48, alignSelf: 'center', flexShrink: 0, bgcolor: part.color, '&:nth-of-type(1)': { borderRadius: '2px 2px 0 0' } }} />
            ))}
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}
