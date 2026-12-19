/** Release confidence: a score per project from its newest tests, coverage, manual run and bugs, and what stands in the way. */
import {
  Card, DetailHero, DetailPage, Empty, formatDateTime, Loading, orgApi, Problem, SectionHeader, StatTile, StatusChip, useApi, useChoices, usePortal, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { percent, type Brief, type Level, type SignalId, type Verdict, type Verdicts } from './api.ts';
import { Chip, Rows, To, useLink, useUrl } from './common.tsx';
import { RunTrend } from './Trend.tsx';

const LEVEL: Record<Level, { label: string; tone: Tone }> = {
  high: { label: 'High confidence', tone: 'good' },
  medium: { label: 'Medium confidence', tone: 'warn' },
  low: { label: 'Low confidence', tone: 'bad' },
  unknown: { label: 'Nothing to go by yet', tone: 'neutral' },
};
export const SIGNALS: Record<SignalId, string> = {
  automated: 'Automated tests', coverage: 'Coverage', manual: 'Manual tests', bugs: 'Open bugs', stability: 'Stable tests', regression: 'Nothing new broke',
};

export function Verdicted({ verdict }: Readonly<{ verdict: Verdict }>) {
  const level = LEVEL[verdict.level];
  return (
    <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
      <StatusChip label={level.label} tone={level.tone} />
      {verdict.ready && <StatusChip label="Ready to release" tone="good" />}
      {verdict.blockers.length > 0 && <StatusChip label={`${verdict.blockers.length} in the way`} tone="bad" />}
    </Stack>
  );
}

const Score = ({ value }: Readonly<{ value: number | null }>) => (
  <Typography component="p" aria-label="Confidence score" sx={{ fontSize: '2rem', fontWeight: 700, lineHeight: 1.1 }}>{value === null ? '—' : Math.round(value)}</Typography>
);

function Blockers({ items }: Readonly<{ items: readonly string[] }>) {
  return (
    <Alert severity="error">
      <Box component="ul" aria-label="In the way" sx={{ m: 0, pl: 2 }}>{items.map((text) => <li key={text}>{text}</li>)}</Box>
    </Alert>
  );
}

function Runs({ runs }: Readonly<{ runs: readonly Brief[] }>) {
  const link = useLink();
  const kinds = useChoices('test-runs', 'kind');
  if (runs.length === 0) return <Empty>No run on the main branch yet. <To inText href={link('ci')}>Connect your CI</To> to send results.</Empty>;
  return (
    <Rows label="Newest runs" heads={['Kind', 'Run', 'Status', 'Pass rate', 'When']}>
      {runs.map((run) => (
        <TableRow key={run.id}>
          <TableCell>{kinds.label(run.kind)}</TableCell>
          <TableCell><To href={link('runs', { run: run.id })}>{run.title}</To></TableCell>
          <TableCell><Chip value={run.status} /></TableCell>
          <TableCell>{percent(run.passRate)}</TableCell>
          <TableCell>{formatDateTime(run.at)}</TableCell>
        </TableRow>
      ))}
    </Rows>
  );
}

function Detail({ id }: Readonly<{ id: string }>) {
  const { org } = usePortal();
  const link = useLink();
  const severities = useChoices('bugs', 'severity');
  const { data, error, reload } = useApi<Verdict>(`${orgApi(org.slug)}/quality?project=${encodeURIComponent(id)}`);
  return (
    <DetailPage
      backTo={link('quality')} backLabel="All projects" loading={!data && !error} error={error} onRetry={reload}
      hero={data && (
        <DetailHero
          title={data.project.name} subtitle={`Main branch: ${data.project.mainBranch}`} chips={<Verdicted verdict={data} />} aside={<Score value={data.score} />}
          stats={
            <>
              <StatTile label="Lines covered" value={percent(data.coverage)} />
              {severities.options.map((s) => <StatTile key={s.value} label={`${s.label} bugs open`} value={data.openBugs[s.value] ?? 0} />)}
            </>
          }
        />
      )}
    >
      {data && (
        <>
          {data.blockers.length > 0 && <Blockers items={data.blockers} />}
          <Card title="What the score is made of" action={<To href={link('settings')}>Change the weights</To>}>
            <Rows label="Signals" heads={['Signal', 'Score', 'Weight', 'Why']}>
              {data.signals.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{SIGNALS[s.id]}</TableCell>
                  <TableCell sx={{ minWidth: 120 }}>
                    {s.score === null ? 'Not counted' : (
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <span>{Math.round(s.score)}</span>
                        <LinearProgress variant="determinate" value={s.score} aria-label={SIGNALS[s.id]} sx={{ flexGrow: 1 }} />
                      </Stack>
                    )}
                  </TableCell>
                  <TableCell>{s.weight}</TableCell>
                  <TableCell>{s.note}</TableCell>
                </TableRow>
              ))}
            </Rows>
          </Card>
          <Card title="Newest runs on the main branch"><Runs runs={data.runs} /></Card>
          <Card title="Over time"><RunTrend project={id} /></Card>
        </>
      )}
    </DetailPage>
  );
}

function All({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const url = useUrl();
  const link = useLink();
  const { data, error, reload } = useApi<Verdicts>(`${orgApi(org.slug)}/quality`);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="How ready each project is, from its newest tests, coverage, manual run and open bugs." />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.items.length === 0 && <Empty>Add the first project under <To inText href={link('projects')}>Projects</To>, then connect your CI.</Empty>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.5 }}>
        {data?.items.map((v) => (
          <Card key={v.project.id} title={v.project.name} action={<Button onClick={() => url.set({ project: v.project.id })} aria-label={`Open ${v.project.name}`}>Open</Button>}>
            <Stack spacing={1}>
              <Score value={v.score} />
              <Verdicted verdict={v} />
              {v.blockers.slice(0, 3).map((text) => <Typography key={text} variant="body2" color="text.secondary">{text}</Typography>)}
            </Stack>
          </Card>
        ))}
      </Box>
      {data && data.more > 0 && <Typography variant="body2" color="text.secondary">{data.more} more projects are not shown. Archive the ones you no longer test.</Typography>}
    </Stack>
  );
}

export function Quality({ title }: Readonly<{ title: string }>) {
  const project = useUrl().get('project');
  return project ? <Detail id={project} /> : <All title={title} />;
}
