/** A person's year: one square for every day they used DashApp. Only the day is known, not the time or the place. */
import { Card, formatDate, Loading, Problem, ScrollBox, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { activityPath, type Year } from './api.ts';
import { Lines } from './people.tsx';

const DAY = 86_400_000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** Every day from `from` to `to`, with as many empty places in front as it takes to start on a Monday. */
export function squares({ from, to, days }: Year): Array<{ day: string; here: boolean } | null> {
  const here = new Set(days);
  const before = (new Date(at(from)).getUTCDay() + 6) % 7;
  const all = Array.from({ length: (at(to) - at(from)) / DAY + 1 }, (_, i) => dayOf(at(from) + i * DAY));
  return [...Array.from({ length: before }, () => null), ...all.map((day) => ({ day, here: here.has(day) }))];
}

/** How many days of each month, the newest first; months without any are left out. */
export function months(days: readonly string[]): Array<{ month: string; count: number }> {
  const counts = new Map<string, number>();
  for (const day of days) counts.set(day.slice(0, 7), (counts.get(day.slice(0, 7)) ?? 0) + 1);
  return [...counts].map(([month, count]) => ({ month, count })).sort((a, b) => b.month.localeCompare(a.month));
}
const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function YearOf({ email }: Readonly<{ email: string }>) {
  const { org } = usePortal();
  const answer = useApi<Year>(activityPath(org.slug, email));
  if (answer.error) return <Problem error={answer.error} retry={answer.reload} />;
  if (!answer.data) return <Loading />;
  const { days, from, to } = answer.data;
  return (
    <Stack spacing={1.5}>
      <Card title="Days in DashApp">
        <Stack spacing={1.5}>
          <Typography variant="body2">{days.length === 0 ? 'Not here in the last year.' : `Here on ${days.length} ${days.length === 1 ? 'day' : 'days'} from ${formatDate(from)} to ${formatDate(to)}, the last time on ${formatDate(days.at(-1)!)}.`}</Typography>
          <ScrollBox label="The last year, day by day">
            <Box aria-hidden sx={{ display: 'grid', gridTemplateRows: 'repeat(7, 12px)', gridAutoColumns: '12px', gridAutoFlow: 'column', gap: '3px', width: 'max-content', py: 0.5 }}>
              {squares(answer.data).map((s, i) => (
                // The places before the first day have no day of their own.
                <Box key={s?.day ?? `before-${i}`} title={s ? formatDate(s.day) : undefined} data-here={s?.here} sx={{ borderRadius: '2px', ...(s && { border: 1, borderColor: s.here ? 'primary.main' : 'divider', bgcolor: s.here ? 'primary.main' : 'transparent' }) }} />
              ))}
            </Box>
          </ScrollBox>
          <Typography variant="caption" color="text.secondary">One square is a day, one column a week from Monday. Owners, admins and the person see this. It counts signing in to DashApp, not the hours worked.</Typography>
        </Stack>
      </Card>
      {days.length > 0 && (
        <Card title="By month">
          <Lines label="Days by month" heads={['Month', 'Days']} rows={months(days).map((m) => ({ id: m.month, cells: [monthName(m.month), m.count] }))} />
        </Card>
      )}
    </Stack>
  );
}
