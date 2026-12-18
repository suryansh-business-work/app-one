/**
 * Learning insights: how the learnings did over a window of days (at most 366): views, plays, people, completion
 * and helpfulness, day by day, the top learnings, and views by topic and by language.
 */
import { Card, check, dates, DayBars, ScrollBox, SectionHeader, Stat, useApi, usePortal, z, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { insightsPath, listPath, settingsPath, str, type Insights, type Metrics, type SupportSettings } from './api.ts';
import { Empty, Loading, Problem, SelectField } from './common.tsx';

const day = z.string().refine((v) => dates.isDay(v), 'Pick the first and last day');
export const windowSchema = z
  .object({ from: day, to: day })
  .refine((v) => v.to >= v.from, { message: 'The window ends before it starts.', path: ['to'] })
  .refine((v) => v.to < v.from || dates.calendarDays(v.from, v.to) <= 366, { message: 'Pick at most 366 days.', path: ['to'] });

const PRESETS: Array<[string, number]> = [['7 days', 7], ['30 days', 30], ['90 days', 90], ['1 year', 365]];

/** What the chart by day can show. */
const METRICS: Array<{ value: keyof Metrics; label: string }> = [
  { value: 'views', label: 'Views' },
  { value: 'plays', label: 'Plays' },
  { value: 'likes', label: 'Likes' },
  { value: 'comments', label: 'Comments' },
  { value: 'saves', label: 'Saves' },
  { value: 'shares', label: 'Shares' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'helpful', label: 'Found it helpful' },
  { value: 'notHelpful', label: 'Not helpful' },
];

const pct = (n: number) => `${n}%`;

export function LearningInsights({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const today = dates.todayKey();
  const [draft, setDraft] = useState({ from: dates.addDays(today, -29), to: today });
  const [applied, setApplied] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [learning, setLearning] = useState('');
  const settings = useApi<SupportSettings>(settingsPath(org.slug));
  const learnings = useApi<RecordPage>(listPath(org.slug, 'learnings', {}, '', { field: 'sortOrder', dir: 'asc' }));
  const off = settings.data?.learning.insights === false;
  const data = useApi<Insights>(off ? null : insightsPath(org.slug, applied.from, applied.to, learning));

  const apply = () => {
    const checked = check(windowSchema, draft);
    setErrors(checked.errors);
    if (checked.ok) setApplied(checked.value);
  };
  const last = (days: number) => {
    const next = { from: dates.addDays(today, 1 - days), to: today };
    setErrors({});
    setDraft(next);
    setApplied(next);
  };
  const options = (learnings.data?.items ?? []).map((l) => ({ value: l.id, label: str(l.values.title) }));

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the learnings did, day by day." />
      {off ? <Alert severity="info">Insights are switched off on the Settings page.</Alert> : (
        <>
          <Stack direction="row" spacing={1} role="group" aria-label="Last days" sx={{ flexWrap: 'wrap' }}>
            {PRESETS.map(([label, days]) => {
              const on = applied.to === today && applied.from === dates.addDays(today, 1 - days);
              return <Chip key={days} label={label} variant={on ? 'filled' : 'outlined'} aria-pressed={on} onClick={() => last(days)} />;
            })}
          </Stack>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 2fr auto' }, alignItems: 'start' }}>
            <TextField label="From" type="date" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} size="small" error={Boolean(errors.from)} helperText={errors.from} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField label="To" type="date" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} size="small" error={Boolean(errors.to)} helperText={errors.to} slotProps={{ inputLabel: { shrink: true } }} />
            <SelectField label="Learning" value={learning} onChange={setLearning} options={options} all="All learnings" />
            <Button variant="contained" color="inherit" onClick={apply}>Show</Button>
          </Box>
          {data.error && !data.data ? <Problem error={data.error} retry={data.reload} /> : data.loading && !data.data ? <Loading /> : data.data && <Report data={data.data} />}
        </>
      )}
    </Stack>
  );
}

function Breakdown({ title, rows }: Readonly<{ title: string; rows: Array<{ key: string; label: string; views: number; plays: number }> }>) {
  return (
    <Card title={title}>
      {rows.length === 0 ? <Empty>Nothing yet.</Empty> : (
        <ScrollBox label={title}>
          <Table size="small" aria-label={title}>
            <TableHead><TableRow><TableCell /><TableCell align="right">Views</TableCell><TableCell align="right">Plays</TableCell></TableRow></TableHead>
            <TableBody>
              {rows.map((r) => <TableRow key={r.key}><TableCell>{r.label}</TableCell><TableCell align="right">{r.views}</TableCell><TableCell align="right">{r.plays}</TableCell></TableRow>)}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}

export function Report({ data }: Readonly<{ data: Insights }>) {
  const [metric, setMetric] = useState<keyof Metrics>('views');
  const name = METRICS.find((m) => m.value === metric)!.label;
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(6, 1fr)' } }}>
        <Stat label="Views" value={data.views} />
        <Stat label="Plays" value={data.plays} />
        <Stat label="People" value={data.uniqueViewers} hint="Different viewers" />
        <Stat label="Completion" value={pct(data.completionRate)} hint="Views watched to the end" />
        <Stat label="Found it helpful" value={pct(data.helpfulRate)} />
        <Stat label="Published" value={`${data.published} of ${data.total}`} />
      </Box>
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' } }}>
        <Stat label="Likes" value={data.likes} />
        <Stat label="Comments" value={data.comments} />
        <Stat label="Saves" value={data.saves} />
        <Stat label="Shares" value={data.shares} />
        <Stat label="Downloads" value={data.downloads} />
      </Box>
      <Card title="Day by day" action={<Box sx={{ width: 180 }}><SelectField label="Show" value={metric} onChange={(m) => setMetric(m as keyof Metrics)} options={METRICS} /></Box>}>
        <DayBars
          label={`${name} per day from ${data.from} to ${data.to}`} height={120}
          bars={data.daily.map((d) => ({ key: d.date, text: `${d.date}: ${d[metric]} ${name.toLowerCase()}`, parts: [{ value: d[metric], color: 'primary.main' }] }))}
        />
      </Card>
      <Card title="Top learnings">
        {data.top.length === 0 ? <Empty>No views in this window.</Empty> : (
          <ScrollBox label="Top learnings">
            <Table size="small" aria-label="Top learnings">
              <TableHead>
                <TableRow>
                  <TableCell>Learning</TableCell>
                  <TableCell align="right">Views</TableCell>
                  <TableCell align="right">Plays</TableCell>
                  <TableCell align="right">Likes</TableCell>
                  <TableCell align="right">Helpful</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.top.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.title}</TableCell>
                    <TableCell align="right">{t.views}</TableCell>
                    <TableCell align="right">{t.plays}</TableCell>
                    <TableCell align="right">{t.likes}</TableCell>
                    <TableCell align="right">{t.helpful}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <Breakdown title="By topic" rows={data.byTopic} />
        <Breakdown title="By language" rows={data.byLanguage} />
      </Box>
    </Stack>
  );
}
