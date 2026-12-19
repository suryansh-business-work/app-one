import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { t } from '../i18n/texts.ts';
import { formatMonth, monthGrid, monthOf, shiftMonth, todayKey, weekdayNames, weekdayOf } from '../dates.ts';
import { tokens } from '../theme.ts';

/** Something on the calendar: one day or a range of days. */
export type CalendarEvent = { id: string; from: string; to: string; title: string; tone?: 'accent' | 'violet' | 'success' | 'warning' | 'muted' };

// Mixed with the card's colour, not see-through: the text stays readable on a shaded day too.
const TONES: Record<NonNullable<CalendarEvent['tone']>, { bg: string; fg: string }> = {
  accent: { bg: tokens.accentSoft, fg: tokens.accentText },
  violet: { bg: tokens.violetSoft, fg: tokens.violet },
  success: { bg: 'color-mix(in srgb, var(--dash-success) 10%, var(--dash-card))', fg: tokens.success },
  warning: { bg: 'color-mix(in srgb, var(--dash-warning) 10%, var(--dash-card))', fg: tokens.warning },
  muted: { bg: tokens.raised, fg: tokens.textSecondary },
};

/** A week: a row for assistive technology, while its days sit in the grid's own columns. */
const ROW = { display: 'contents' } as const;
const CELL = { xs: 76, sm: 104 };

type Props = Readonly<{
  month: string;
  onMonth: (month: string) => void;
  events: readonly CalendarEvent[];
  /** Weekdays that are off (0 = Sunday … 6 = Saturday): shaded. */
  weeklyOffs?: readonly number[];
  /** Most event chips per day before "+n more". */
  perDay?: number;
}>;

/** A month as a grid, Monday first: each day lists what is on it; weekly offs are shaded. Prev, next and today. */
export function MonthCalendar({ month, onMonth, events, weeklyOffs = [], perDay = 3 }: Props) {
  const today = todayKey();
  const weeks = monthGrid(month);
  const on = (day: string) => events.filter((e) => e.from <= day && day <= e.to);

  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
        <IconButton aria-label={t('Previous month')} onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeft fontSize="small" /></IconButton>
        <Typography variant="h2" component="h2" aria-live="polite" sx={{ minWidth: 150, textAlign: 'center' }}>{formatMonth(month)}</Typography>
        <IconButton aria-label={t('Next month')} onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRight fontSize="small" /></IconButton>
        {month !== monthOf(today) && <Button size="small" color="inherit" onClick={() => onMonth(monthOf(today))}>{t('Today')}</Button>}
      </Stack>
      <Box role="grid" aria-label={formatMonth(month)} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
        <Box role="row" sx={ROW}>
          {weekdayNames().map((name) => (
            <Box key={name} role="columnheader" sx={{ px: 0.75, py: 0.75, bgcolor: tokens.raised, fontSize: '0.8125rem', fontWeight: 600, color: 'text.secondary', overflow: 'hidden' }}>{name}</Box>
          ))}
        </Box>
        {weeks.map((week, row) => <Box key={week.find(Boolean)} role="row" sx={ROW}>{week.map((day, index) => {
          if (!day) return <Box key={`pad-${row}-${index}`} role="gridcell" sx={{ minHeight: CELL, borderTop: 1, borderColor: 'divider', bgcolor: tokens.page }} />;
          const items = on(day);
          const off = weeklyOffs.includes(weekdayOf(day));
          return (
            <Box key={day} role="gridcell" data-day={day} sx={{ minHeight: CELL, p: { xs: 0.5, sm: 0.75 }, borderTop: 1, borderLeft: index ? 1 : 0, borderColor: 'divider', bgcolor: off ? tokens.sunken : 'background.paper', minWidth: 0 }}>
              <Typography variant="caption" sx={{ fontWeight: day === today ? 700 : 500, color: day === today ? tokens.accentText : 'text.secondary' }}><time dateTime={day}>{Number(day.slice(8))}</time></Typography>
              <Stack spacing={0.5}>
                {items.slice(0, perDay).map((e) => {
                  const tone = TONES[e.tone ?? 'accent'];
                  return (
                    <Tooltip key={e.id} title={e.title}>
                      <Box sx={{ px: 0.5, borderRadius: 0.5, bgcolor: tone.bg, color: tone.fg, fontSize: '0.8125rem', lineHeight: 1.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.title}</Box>
                    </Tooltip>
                  );
                })}
                {items.length > perDay && <Typography variant="caption" color="text.secondary">{t('+{{count}} more', { count: items.length - perDay })}</Typography>}
              </Stack>
            </Box>
          );
        })}</Box>)}
      </Box>
    </Stack>
  );
}
