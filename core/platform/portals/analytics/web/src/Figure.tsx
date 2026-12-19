import { formatDate, PartsChart, ScrollBox, sectionPath, TrendChart, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { ChartKind, Compare, FigureFormat, Part, Reading, Window } from './api.ts';
import { changeLine, formatFigure } from './format.ts';
import { chartData } from './Shared.tsx';

/** Charts inside a card that has their title already: no second border and no second title. */
export const flat = {
  '& .MuiCard-root': { border: 0, boxShadow: 'none', bgcolor: 'transparent' },
  '& .MuiCardContent-root': { p: 0, '&:last-child': { pb: 0 } },
  '& .MuiCardContent-root h3, & h6': { display: 'none' },
} as const;

const STATES: Partial<Record<Reading['state'], string>> = {
  hidden: 'This figure comes from a portal that is not open to you.',
  gone: 'What this counted no longer exists. Choose another figure.',
  waiting: 'Nothing is counted yet. Counting began when this version of Analytics did, so the first records after it show here.',
};
const COURSE: Record<Window['granularity'], string> = { day: 'Day by day', week: 'Week by week', month: 'Month by month' };
/** A doughnut reads well up to six parts: the sixth is all the rest. */
const MOST_PARTS = 6;

const tones = { good: 'success.main', bad: 'error.main', neutral: 'text.secondary' } as const;

/** A figure in large type and how it moved. */
export function FigureValue({ reading, compare }: Readonly<{ reading: Reading; compare?: Compare }>) {
  const change = changeLine(reading, compare);
  return (
    <Box>
      <Typography sx={{ fontSize: '1.375rem', fontWeight: 650, lineHeight: 1.3 }}>{formatFigure(reading.value, reading.format)}</Typography>
      <Typography variant="caption" component="p" sx={{ color: tones[change.tone] }}>{change.text}</Typography>
    </Box>
  );
}

/** "+12", "-3.4%" of money, or "No change". */
function difference(p: Part, format: FigureFormat): string {
  const by = p.value - p.previous;
  if (by === 0) return 'No change';
  return `${by > 0 ? '+' : '−'}${formatFigure(Math.abs(by), format)}`;
}

/** The values of one field: each with its figure now, before, and the difference. */
export function PartsTable({ title, parts, format }: Readonly<{ title: string; parts: Part[]; format: FigureFormat }>) {
  if (parts.length === 0) return <Typography variant="body2" color="text.secondary">Nothing in this period or the one it is compared with.</Typography>;
  return (
    <ScrollBox label={title}>
      <Table size="small" aria-label={title}>
        <TableHead>
          <TableRow><TableCell>Part</TableCell><TableCell align="right">Now</TableCell><TableCell align="right">Before</TableCell><TableCell align="right">Difference</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {parts.map((p) => (
            <TableRow key={p.key}>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>{p.label}</TableCell>
              <TableCell align="right">{formatFigure(p.value, format)}</TableCell>
              <TableCell align="right">{formatFigure(p.previous, format)}</TableCell>
              <TableCell align="right">{difference(p, format)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

/** The course of a figure over the period, with the chart's own table as its text form. */
export function Course({ title, reading, window, type = 'line', height = 200 }: Readonly<{ title: string; reading: Reading; window: Window; type?: 'line' | 'bar'; height?: number }>) {
  const { data, format } = chartData(reading.series, reading.format);
  const unit = reading.format === 'duration' ? ' (minutes)' : '';
  return (
    <Box sx={flat}>
      <TrendChart
        title={title}
        description={`${COURSE[window.granularity]}${unit}`}
        type={type}
        labels={reading.buckets}
        series={[{ key: 'now', label: title, data }]}
        format={format}
        height={height}
      />
    </Box>
  );
}

/** At most six parts of a whole. */
function slices(parts: Part[]): Array<{ label: string; value: number }> {
  if (parts.length <= MOST_PARTS) return parts;
  const rest = parts.slice(MOST_PARTS - 1).reduce((sum, p) => sum + p.value, 0);
  return [...parts.slice(0, MOST_PARTS - 1), { label: 'The rest', value: rest }];
}

/** A link to the list, in its own portal, of the records a figure counts. */
function PlaceLink({ place }: Readonly<{ place: NonNullable<Reading['place']> }>) {
  const { org, session } = usePortal();
  const app = session.apps.find((a) => a.id === place.portal);
  if (!app || !org.portals.includes(app.id)) return null;
  return (
    <Link variant="caption" href={`${app.url.replace(/\/+$/, '')}${sectionPath(org.slug, place.section)}`} target="_blank" rel="noopener">
      {`Open ${place.label} in ${app.name}`}
    </Link>
  );
}

type Props = Readonly<{ title: string; reading: Reading; chart: ChartKind; window: Window }>;

/** A figure drawn the way its dashboard says, or why there is none. */
export function FigureBody({ title, reading, chart, window }: Props) {
  const why = STATES[reading.state];
  if (why) return <Alert severity="info">{why}</Alert>;
  return (
    <Stack spacing={1}>
      <FigureValue reading={reading} compare={window.compare} />
      {(chart === 'line' || chart === 'bar') && <Course title={title} reading={reading} window={window} type={chart} />}
      {chart === 'parts' && <Box sx={flat}><PartsChart title={title} parts={slices(reading.parts)} height={200} format={(v) => formatFigure(v, reading.format)} /></Box>}
      {chart === 'list' && <PartsTable title={title} parts={reading.parts} format={reading.format} />}
      {reading.since && <Typography variant="caption" color="text.secondary">{`Counted since ${formatDate(reading.since)}; days before it are not known.`}</Typography>}
      {reading.place && <PlaceLink place={reading.place} />}
    </Stack>
  );
}
