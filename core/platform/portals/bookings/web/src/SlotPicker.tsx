/** Choosing a free time: one week of days with their times. The team and visitors use the same. */
import { dates, Empty, Loading, Problem, useApi, useFormField } from '@dashapp/platform-ui';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { Slot, Slots } from './api.ts';
import { dayText, people } from './common.tsx';

type Props = Readonly<{
  /** Where the free times of the seven days from `from` are. */
  path: (from: string) => string;
  /** The start that is chosen. */
  value: string;
  onPick: (slot: Slot) => void;
  money: (amount: number) => string;
  /** Says how many places are left (a class) and what each time costs. */
  details?: boolean;
  /** The last day that can be booked. */
  until?: string;
  error?: string;
}>;

const WEEK = 7;

export function SlotPicker({ path, value, onPick, money, details = false, until, error }: Props) {
  const today = dates.todayKey();
  const [from, setFrom] = useState(today);
  const { data, error: failed, loading, reload } = useApi<Slots>(path(from));
  const slots = data?.slots ?? [];
  const days = [...new Set(slots.map((s) => s.day))];
  const end = dates.addDays(from, WEEK - 1);
  const last = until !== undefined && end >= until;
  const earlier = dates.addDays(from, -WEEK);
  return (
    <Stack component="fieldset" spacing={2} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
      <Typography component="legend" variant="subtitle2" sx={{ mb: 1 }}>Choose a time</Typography>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button color="inherit" variant="outlined" startIcon={<ChevronLeft />} disabled={from <= today} onClick={() => setFrom(earlier < today ? today : earlier)}>Earlier</Button>
        <TextField
          type="date" label="From" value={from} onChange={(e) => { if (dates.isDay(e.target.value) && e.target.value >= today) setFrom(e.target.value); }}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today, max: until } }}
        />
        <Button color="inherit" variant="outlined" endIcon={<ChevronRight />} disabled={last} onClick={() => setFrom(dates.addDays(from, WEEK))}>Later</Button>
      </Stack>
      {failed && <Problem error={failed} retry={reload} />}
      {loading && !failed && <Loading label="Looking for free times" />}
      {!loading && !failed && days.length === 0 && <Empty>No free time from {dayText(from)} to {dayText(end)}. Try later days.</Empty>}
      {!loading && days.map((day) => (
        <Box key={day} role="group" aria-label={dayText(day)}>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>{dayText(day)}</Typography>
          <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' }}>
            {slots.filter((s) => s.day === day).map((s) => (
              <Button
                key={s.start} variant={s.start === value ? 'contained' : 'outlined'} color="inherit" aria-pressed={s.start === value} onClick={() => onPick(s)}
                sx={{ flexDirection: 'column', minHeight: 44, lineHeight: 1.3 }}
              >
                {s.time}
                {details && <Typography component="span" variant="caption" sx={{ color: 'inherit' }}>{[s.price > 0 && money(s.price), s.left > 1 && `room for ${people(s.left)}`].filter(Boolean).join(', ')}</Typography>}
              </Button>
            ))}
          </Box>
        </Box>
      ))}
      {data && <Typography variant="caption" color="text.secondary">Times as the clock shows them in {data.timeZone}.</Typography>}
      {error && <Typography role="alert" variant="body2" color="error">{error}</Typography>}
    </Stack>
  );
}

/** The same as a field of a form, which holds the start. */
export function FormSlots({ name, ...props }: Omit<Props, 'value' | 'onPick' | 'error'> & Readonly<{ name: string }>) {
  const { value, onChange, error } = useFormField<string>(name);
  return <SlotPicker {...props} value={value} error={error} onPick={(slot) => onChange(slot.start)} />;
}
