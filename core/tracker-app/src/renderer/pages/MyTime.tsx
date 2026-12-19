import { Alert, Button, IconButton, Stack, ToggleButton, ToggleButtonGroup } from '@mui/material';
import LeftIcon from '@mui/icons-material/ChevronLeft';
import RightIcon from '@mui/icons-material/ChevronRight';
import { useCallback, useState } from 'react';
import type { Days } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { addDays, addMonths, clockTime, monthOf, weekStart } from '../../shared/time.ts';
import { useAction, useApp, useCall, useLoad } from '../bridge.tsx';
import { monthName, shortDay } from '../format.ts';
import { ErrorLine, Facts, Loading, Page, Section } from '../kit/layout.tsx';
import { Calendar } from './Calendar.tsx';
import { DayChart } from './DayChart.tsx';
import { DaySection } from './DaySection.tsx';

type View = 'month' | 'week';

const range = (day: string, view: View) => (view === 'month' ? monthOf(day) : { from: weekStart(day), to: addDays(weekStart(day), 6) });

/** The person's own days: a month or a week, the sums of it, and one day in detail. */
export function MyTime() {
  const { today } = useApp();
  const call = useCall();
  const now = today!.day;
  const [view, setView] = useState<View>('month');
  const [day, setDay] = useState(now);
  const month = view === 'month';
  const { from, to } = range(day, view);
  const before = range(addDays(from, -1), view);
  const days = useLoad(useCallback(() => call('time.days', { from, to }), [call, from, to]));
  // Only to compare with: without it the page is complete all the same.
  const { data: earlier } = useLoad(useCallback(() => call('time.days', { from: before.from, to: before.to }), [call, before.from, before.to]));
  const move = (step: number) => setDay(month ? addMonths(day, step) : addDays(day, step * 7));
  return (
    <Page
      title={t('nav.time')}
      actions={(
        <ToggleButtonGroup exclusive value={view} onChange={(_, next: View | null) => next && setView(next)} aria-label={t('time.view')}>
          <ToggleButton value="month">{t('time.month')}</ToggleButton>
          <ToggleButton value="week">{t('time.week')}</ToggleButton>
        </ToggleButtonGroup>
      )}
    >
      <Section title={month ? monthName(day) : t('time.sessionRange', { from: shortDay(from), to: shortDay(to) })}>
        <Stack spacing={2.5}>
          <Stack direction="row" spacing={1}>
            <IconButton aria-label={t('time.previous')} onClick={() => move(-1)}><LeftIcon /></IconButton>
            <Button onClick={() => setDay(now)}>{t('time.thisMonth')}</Button>
            <IconButton aria-label={t('time.next')} onClick={() => move(1)}><RightIcon /></IconButton>
          </Stack>
          <Loading from={days}>
            {(data) => (
              <Stack spacing={2.5}>
                <Calendar days={data.days} chosen={day} today={now} onChoose={setDay} label={month ? t('time.calendar', { month: monthName(day) }) : t('time.days')} />
                <DayChart days={data.days} />
                <Totals total={data.total} before={earlier?.total.workedMs} view={view} />
                <SaveButton key={from} from={from} to={to} />
              </Stack>
            )}
          </Loading>
        </Stack>
      </Section>
      <DaySection day={day} />
    </Page>
  );
}

function Totals({ total: { workedMs, targetMs, missingMs, overMs, offComputerMs, activity }, before, view }: Readonly<{ total: Days['total']; before: number | undefined; view: View }>) {
  return (
    <Facts
      items={[
        { label: t('time.worked'), value: clockTime(workedMs) }, { label: t('time.target'), value: clockTime(targetMs) }, { label: t('time.missing'), value: clockTime(missingMs) },
        { label: t('time.over'), value: clockTime(overMs) }, { label: t('today.away'), value: clockTime(offComputerMs) },
        ...(before === undefined ? [] : [{ label: t(`time.change.${view}`), value: `${workedMs < before ? '\u2212' : '+'}${clockTime(Math.abs(workedMs - before))}` }]),
        ...(activity === null ? [] : [{ label: t('time.activity'), value: t('time.percent', { value: activity }) }]),
      ]}
    />
  );
}

/** The days that are shown, as a file for a spreadsheet. */
function SaveButton({ from, to }: Readonly<{ from: string; to: string }>) {
  const call = useCall();
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const save = async () => setSaved(await call('time.save', { from, to }));
  return (
    <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <Button loading={busy} onClick={() => void run(save)}>{t('time.save')}</Button>
      <ErrorLine text={error} />
      {saved && !busy && <Alert severity="success">{t('time.saved')}</Alert>}
    </Stack>
  );
}
