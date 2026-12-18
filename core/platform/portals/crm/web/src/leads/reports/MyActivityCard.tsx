/**
 * CRM home › Your recent activity (Duncit `MyActivityCard`): the calls you placed and to how many people, the lead
 * stages you moved and the manual logs you wrote, for the period you pick (Today first), with a chart and table per day
 * or month. Nobody sees another person's card.
 */
import { Stat, TrendChart, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, Loading, Problem } from '../../common.tsx';
import { activityPath, activityWindow, anchorText, canStepForward, dayOf, monthName, PERIODS, stepAnchor, type ActivityPeriod, type ActivityPick, type MyActivity } from './myActivity.ts';

const STEP: Partial<Record<ActivityPeriod, string>> = { date: 'day', month: 'month', year: 'year' };

function DayField({ label, value, max, onChange }: Readonly<{ label: string; value: string; max: string; onChange: (v: string) => void }>) {
  return <TextField size="small" type="date" label={label} value={value} onChange={(e) => onChange(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max } }} />;
}

function PeriodPicker({ pick, today, onPick }: Readonly<{ pick: ActivityPick; today: string; onPick: (p: ActivityPick) => void }>) {
  const unit = STEP[pick.period];
  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: { md: 'center' } }}>
      <ToggleButtonGroup size="small" exclusive value={pick.period} onChange={(_, v: ActivityPeriod | null) => v && onPick({ ...pick, period: v, anchor: today })} aria-label="Activity period" sx={{ flexWrap: 'wrap' }}>
        {PERIODS.map((p) => <ToggleButton key={p.value} value={p.value}>{p.label}</ToggleButton>)}
      </ToggleButtonGroup>
      {unit && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button size="small" aria-label={`Previous ${unit}`} onClick={() => onPick({ ...pick, anchor: stepAnchor(pick, -1) })}>‹</Button>
          {unit === 'day'
            ? <DayField label="Day" value={pick.anchor} max={today} onChange={(v) => v && onPick({ ...pick, anchor: v })} />
            : <Typography component="output" aria-live="polite" sx={{ minWidth: 120, textAlign: 'center' }}>{anchorText(pick)}</Typography>}
          <Button size="small" aria-label={`Next ${unit}`} disabled={!canStepForward(pick, today)} onClick={() => onPick({ ...pick, anchor: stepAnchor(pick, 1) })}>›</Button>
        </Stack>
      )}
      {pick.period === 'custom' && (
        <>
          <DayField label="Activity from" value={pick.from} max={today} onChange={(from) => onPick({ ...pick, from })} />
          <DayField label="Activity to" value={pick.to} max={today} onChange={(to) => onPick({ ...pick, to })} />
        </>
      )}
    </Stack>
  );
}

function Report({ d }: Readonly<{ d: MyActivity }>) {
  const daily = d.bucket === 'DAY';
  const empty = d.calls + d.statusChanges + d.manualLogs === 0;
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 1.5 }}>
        <Stat label="Calls made" value={d.calls} hint={`to ${d.peopleCalled} different ${d.peopleCalled === 1 ? 'person' : 'people'}`} />
        <Stat label="Lead stage changes" value={d.statusChanges} hint="leads moved to another stage" />
        <Stat label="Manual logs" value={d.manualLogs} hint={`${d.manualLogsAdded} added · ${d.manualLogsEdited} edited · ${d.manualLogsDeleted} deleted`} />
      </Box>
      {empty && <Empty>No activity in this period yet.</Empty>}
      {!empty && d.trend.length > 1 && (
        <TrendChart
          title={daily ? 'Day by day' : 'Month by month'}
          type="bar"
          axis={daily ? 'date' : 'category'}
          labels={d.trend.map((p) => (daily ? p.period : monthName(p.period)))}
          series={[
            { key: 'calls', label: 'Calls', data: d.trend.map((p) => p.calls) },
            { key: 'statusChanges', label: 'Stage changes', data: d.trend.map((p) => p.statusChanges) },
            { key: 'manualLogs', label: 'Manual logs', data: d.trend.map((p) => p.manualLogs) },
          ]}
        />
      )}
    </>
  );
}

export function MyActivityCard() {
  const { org } = usePortal();
  const today = dayOf(new Date());
  const [pick, setPick] = useState<ActivityPick>({ period: 'today', anchor: today, from: '', to: '' });
  const days = activityWindow(pick, today);
  const { data, error, loading, reload } = useApi<MyActivity>(days ? activityPath(org.slug, days) : null);
  // While another period loads, the last one's figures would stand under the wrong dates.
  const shown = data && data.from === days?.from && data.to === days.to ? data : null;
  return (
    <Paper variant="outlined" component="section" aria-labelledby="my-activity" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Box>
          <Typography id="my-activity" variant="subtitle1" component="h2">Your recent activity</Typography>
          <Typography variant="body2" color="text.secondary">The calls you placed, the lead stages you moved and the manual logs you wrote.</Typography>
        </Box>
        <PeriodPicker pick={pick} today={today} onPick={setPick} />
        {!days && <Empty>Pick a From and a To day, at most two years apart, to see your activity.</Empty>}
        {days && error && <Problem error={error} retry={reload} />}
        {days && loading && !shown && <Loading />}
        {!error && shown && <Report d={shown} />}
      </Stack>
    </Paper>
  );
}
