import { Box, Paper, Stack, Typography } from '@mui/material';
import type { Day } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { addDays, clockTime, weekStart } from '../../shared/time.ts';
import { longDay, weekday } from '../format.ts';
import { hidden } from '../theme.ts';

const MARKS: Readonly<Record<Day['status'], string>> = {
  done: 'success.main', short: 'warning.main', today: 'secondary.main', leave: 'text.disabled', holiday: 'text.disabled', weekly: 'transparent', none: 'error.main', future: 'transparent',
};

type Props = Readonly<{ days: readonly Day[]; chosen: string; today: string; label: string; onChoose: (day: string) => void }>;

/** Seven days in a row, Monday first. Each day is a button that says its date, how it went and the time. */
export function Calendar({ days, chosen, today, label, onChoose }: Props) {
  const monday = weekStart(days[0]?.day ?? today);
  const names = Array.from({ length: 7 }, (_, n) => weekday(addDays(monday, n)));
  const weeks: string[][] = [];
  const last = days.at(-1)?.day ?? '';
  for (let start = monday; start <= last; start = addDays(start, 7)) weeks.push(Array.from({ length: 7 }, (_, n) => addDays(start, n)));
  const byDay = new Map(days.map((day) => [day.day, day]));
  return (
    <Box component="table" aria-label={label} sx={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: { xs: '2px', sm: '6px' } }}>
      <thead>
        <tr>{names.map((name) => <Typography key={name} component="th" scope="col" variant="caption" sx={{ textAlign: 'left', fontWeight: 600, pl: 0.5 }}>{name}</Typography>)}</tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((date) => {
              const day = byDay.get(date);
              return <Box component="td" key={date} sx={{ p: 0 }}>{day && <DayButton day={day} chosen={date === chosen} today={date === today} onChoose={onChoose} />}</Box>;
            })}
          </tr>
        ))}
      </tbody>
    </Box>
  );
}

function DayButton({ day: { day, status, workedMs, name }, chosen, today, onChoose }: Readonly<{ day: Day; chosen: boolean; today: boolean; onChoose: (day: string) => void }>) {
  const how = name ? `${t(`time.status.${status}`)} (${name})` : t(`time.status.${status}`);
  const worked = workedMs > 0 ? clockTime(workedMs) : '';
  const label = worked ? t('time.cellWorked', { day: longDay(day), status: how, time: worked }) : t('time.cell', { day: longDay(day), status: how });
  return (
    <Paper
      component="button" type="button" variant="outlined" aria-pressed={chosen} aria-current={today ? 'date' : undefined} onClick={() => onChoose(day)}
      sx={{
        width: '100%', minHeight: { xs: 52, sm: 68 }, p: { xs: 0.5, sm: 1 }, font: 'inherit', color: 'text.primary', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', position: 'relative',
        justifyContent: 'space-between', overflow: 'hidden', borderColor: 'divider', '&:hover': { borderColor: 'text.secondary' },
        '&[aria-pressed="true"]': { borderColor: 'text.primary', borderWidth: 2 },
      }}
    >
      <Box component="span" sx={hidden}>{label}</Box>
      <Stack direction="row" component="span" aria-hidden="true" sx={{ justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
        <Typography component="span" variant="body2" sx={{ fontWeight: 500, 'button[aria-current] &': { fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 } }}>{Number(day.slice(8))}</Typography>
        <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: MARKS[status] }} />
      </Stack>
      <Typography component="span" aria-hidden="true" sx={{ minHeight: '1.5em', fontSize: { xs: '0.75rem', sm: '0.875rem' }, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', overflowWrap: 'normal' }}>{worked}</Typography>
    </Paper>
  );
}
