/**
 * Sources: the portals whose records Intel has, how fresh they are and what it never reads. Owners and admins switch a
 * source off, ask the portals for what existed before, write the index again and see whether everything works.
 */
import {
  Card, Empty, JobProgressCard, Loading, Problem, SectionHeader, sectionPath, StatTile, StatusChip, useApi, useConfirm, useJob, usePortal, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { askPortals, checkAi, healthPath, rebuildIndex, sourcesPath, switchSource, type Ai, type Health, type PortalSource, type SourceList } from './api.ts';
import { aiText, count, useAct, when } from './common.tsx';

const tiles = { display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' } as const;
const aiTone = (ai: Ai): Tone => (ai.state === 'ok' ? 'good' : ai.state === 'unknown' ? 'neutral' : 'bad');
const EVENTS: Record<Health['events'], { label: string; tone: Tone }> = {
  ok: { label: 'Connected', tone: 'good' },
  down: { label: 'No connection', tone: 'bad' },
  off: { label: 'Off', tone: 'bad' },
};

/** Is everything an answer needs working? (Owners and admins.) */
function Working({ onChanged }: Readonly<{ onChanged: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const health = useApi<Health>(healthPath(org.slug));
  const { busy, act } = useAct();
  const [jobId, setJobId] = useState<string | null>(null);
  const refresh = () => { health.reload(); onChanged(); };
  const { job } = useJob(jobId, { onDone: refresh });
  const rebuild = async () => {
    const yes = await confirm({ title: 'Write the search index again?', message: 'Every record Intel has is read again by today’s rules. Search keeps working meanwhile.', confirmLabel: 'Write again' });
    if (yes) await act(async () => setJobId((await rebuildIndex(org.slug)).id));
  };
  if (!health.data) return health.error ? <Problem error={health.error} retry={health.reload} /> : <Loading />;
  const h = health.data;
  return (
    <Card
      title="Is it working?"
      action={(
        <>
          <Button size="small" color="inherit" disabled={busy} onClick={() => void act(async () => { await checkAi(org.slug); health.reload(); })}>Check the AI</Button>
          <Button size="small" color="inherit" disabled={busy} onClick={() => void rebuild()}>Write the index again</Button>
        </>
      )}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Typography variant="body2">Events</Typography><StatusChip {...EVENTS[h.events]} />
          <Typography variant="body2">AI</Typography><StatusChip label={h.ai.state === 'ok' ? 'Answers' : h.ai.state === 'unknown' ? 'Not used yet' : 'No answer'} tone={aiTone(h.ai)} />
          <Typography variant="caption" color="text.secondary">{aiText(h.ai)} {h.ai.at !== null && `Last asked ${when(h.ai.at)}.`}</Typography>
        </Stack>
        <Box sx={tiles}>
          <StatTile label="Records" value={h.records.toLocaleString()} />
          <StatTile label="Passages" value={h.passages.toLocaleString()} hint="Pieces of text a search looks through" />
          <StatTile label="Suspicious text" value={<Link component={RouterLink} to={`${sectionPath(org.slug, 'records')}?flagged=true`} sx={TAPPABLE}>{h.suspicious.toLocaleString()}</Link>} hint="Reads like orders to an AI" />
          <StatTile label="Last change heard" value={when(h.lastEventAt)} />
        </Box>
        {h.outdated > 0 && <Alert severity="info">{count(h.outdated, 'record waits', 'records wait')} to be written by newer rules and cannot be found until then. Write the index again to do it now.</Alert>}
        {job && <JobProgressCard job={job} />}
      </Stack>
    </Card>
  );
}

/** A link on its own line: at least 24px high and wide, as WCAG asks of everything a finger must hit. */
const TAPPABLE = { display: 'inline-block', minWidth: 24, lineHeight: '28px' } as const;

function SourceCard({ source, manager, onChanged }: Readonly<{ source: PortalSource; manager: boolean; onChanged: () => void }>) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const own = source.modules.filter((m) => m.own && m.records > 0).map((m) => m.name);
  const toggle = async (on: boolean) => {
    if (await act(() => switchSource(org.slug, source.id, on), on ? `${source.name} is a source again.` : `Nobody finds records of ${source.name} now.`)) onChanged();
  };
  return (
    <Card
      title={source.name}
      action={manager
        ? <Switch checked={source.on} disabled={busy} slotProps={{ input: { 'aria-label': `${source.name} as a source` } }} onChange={(e) => void toggle(e.target.checked)} />
        : undefined}
    >
      <Typography variant="body2">
        {source.on
          ? <Link component={RouterLink} to={`${sectionPath(org.slug, 'records')}?portal=${encodeURIComponent(source.id)}`} sx={TAPPABLE}>{count(source.records, 'record', 'records')}</Link>
          : 'Switched off: nobody finds its records.'}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="div">Last change {when(source.lastEventAt)}</Typography>
      {source.lastSnapshotAt !== null && <Typography variant="caption" color="text.secondary" component="div">Older records sent {when(source.lastSnapshotAt)}</Typography>}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, my: 1 }}>
        {source.modules.filter((m) => m.records > 0).map((m) => <StatusChip key={m.id} label={`${m.name} ${m.records.toLocaleString()}`} />)}
      </Stack>
      {own.length > 0 && <Typography variant="caption" color="text.secondary" component="div">Only your own: {own.join(', ')}</Typography>}
      {source.leftOut.length > 0 && <Typography variant="caption" color="text.secondary" component="div">Never read: {source.leftOut.join(', ')}</Typography>}
      {source.url && <Link href={source.url} target="_blank" rel="noreferrer" variant="body2" sx={TAPPABLE}>Open {source.name}</Link>}
    </Card>
  );
}

export function Sources({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const sources = useApi<SourceList>(sourcesPath(org.slug));
  const { busy, act } = useAct();
  const { data } = sources;
  const ask = async () => {
    if (await act(() => askPortals(org.slug), 'The portals were asked. What they send appears here.')) sources.reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Intel hears every change in the portals and keeps its own copy of what may be read. It never opens another portal's database."
        actions={data?.manager && <Button color="inherit" variant="outlined" disabled={busy || !data.events} onClick={() => void ask()}>Ask for older records</Button>}
      />
      {sources.error && <Problem error={sources.error} retry={sources.reload} />}
      {!data && sources.loading && <Loading />}
      {data && !data.events && <Alert severity="warning">This portal runs without events, so no new records arrive.</Alert>}
      {data?.manager && (
        <Typography variant="body2" color="text.secondary">
          Records from before Intel listened arrive when they change, or when a portal sends them after you ask. {data.askedAt !== null && `Last asked ${when(data.askedAt)}.`}
        </Typography>
      )}
      {data?.manager && <Working onChanged={sources.reload} />}
      {data?.sources.length === 0 && <Empty>You cannot open a portal Intel reads from. Ask an owner or admin for access.</Empty>}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))' }}>
        {data?.sources.map((s) => <SourceCard key={s.id} source={s} manager={data.manager} onChanged={sources.reload} />)}
      </Box>
    </Stack>
  );
}
