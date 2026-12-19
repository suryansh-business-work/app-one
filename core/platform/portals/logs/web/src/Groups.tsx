/**
 * Error groups: errors that are the same one, with how often, when, how many people and where each stands. One opens
 * on its own page (`?error=<id>`). The same pages show DashApp's own errors to platform admins.
 */
import {
  Card, CodeBlock, DetailHero, DetailPage, Empty, FormDialog, formatDateTime, formatValue, KeyValues, Loading, notifySuccess, OpenRow, orgApi,
  Problem, relativeText, request, ScrollBox, SectionHeader, sectionPath, StatTile, StatusChip, TrendChart, useApi, useDebounced, useParam, usePortal,
  withQuery, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { ErrorDetail, ErrorGroup, ErrorList, ErrorState } from './api.ts';

const STATE: Record<ErrorState, { label: string; tone: Tone }> = {
  open: { label: 'Open', tone: 'bad' }, resolved: { label: 'Resolved', tone: 'good' }, ignored: { label: 'Ignored', tone: 'neutral' },
};
const STATES = Object.keys(STATE) as ErrorState[];
const ENVIRONMENTS = [['production', 'Production'], ['staging', 'Staging'], ['development', 'Development']] as const;
const ORDERS = [['last', 'Seen last'], ['count', 'Most often'], ['people', 'Most people'], ['first', 'Newest errors']] as const;
const SEVERITIES = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']] as const;
/** What each step says in its dialog and on its button. */
const STEP: Record<ErrorState, { button: string; title: string; about: string; done: string }> = {
  resolved: { button: 'Resolve', title: 'Resolve this error?', about: 'It opens again by itself when it happens again.', done: 'Resolved.' },
  ignored: { button: 'Ignore', title: 'Ignore this error?', about: 'It keeps counting, but no alert rule and no automatic bug minds it.', done: 'Ignored.' },
  open: { button: 'Open again', title: 'Open this error again?', about: 'It counts as not solved yet.', done: 'Open again.' },
};
const n = (value: number) => formatValue(value, 'number');
const nameOf = (group: Pick<ErrorGroup, 'title' | 'errorName' | 'message'>) => group.title ?? group.errorName ?? group.message ?? 'Error';
const placeOf = (group: ErrorGroup) => [group.app, group.page, group.component].filter(Boolean).join(' · ');

type Choice = readonly [string, string];
function Pick({ label, value, onChange, choices, all }: Readonly<{
  label: string; value: string; onChange: (value: string) => void; choices: readonly Choice[]; all?: string;
}>) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ width: 170 }}>
      {all && <MenuItem value="">{all}</MenuItem>}
      {choices.map(([key, text]) => <MenuItem key={key} value={key}>{text}</MenuItem>)}
    </TextField>
  );
}

function Rows({ items, onOpen }: Readonly<{ items: readonly ErrorGroup[]; onOpen: (id: string) => void }>) {
  return (
    <ScrollBox label="Errors">
      <Table size="small" aria-label="Errors">
        <TableHead><TableRow>{['Error', 'State', 'Times', 'People', 'First seen', 'Last seen'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {items.map((group) => (
            <OpenRow key={group.id} aria-label={nameOf(group)} onOpen={() => onOpen(group.id)}>
              <TableCell sx={{ minWidth: 220, overflowWrap: 'anywhere' }}>
                {nameOf(group)}<Typography variant="caption" color="text.secondary" component="div">{placeOf(group)}</Typography>
              </TableCell>
              <TableCell>
                <StatusChip label={STATE[group.status].label} tone={STATE[group.status].tone} />
                {group.status === 'open' && group.returns > 0 && <Typography variant="caption" color="text.secondary" component="div">Came back</Typography>}
              </TableCell>
              <TableCell>{n(group.count)}</TableCell>
              <TableCell>{n(group.people)}</TableCell>
              <TableCell>{formatDateTime(group.firstSeenAt)}</TableCell>
              <TableCell>{relativeText(new Date(group.lastSeenAt))}</TableCell>
            </OpenRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

type View = { status: string; q: string; app: string; environment: string; sort: string; page: number };

function List({ api, view, show, onOpen }: Readonly<{ api: string; view: View; show: (next: Partial<View>) => void; onOpen: (id: string) => void }>) {
  const q = useDebounced(view.q, 300);
  const query = new URLSearchParams({ ...view, q, page: String(view.page) });
  const { data, error, reload } = useApi<ErrorList>(withQuery(api, query.toString()));
  const states = STATES.map((s): Choice => [s, data ? `${STATE[s].label} (${n(data.states[s])})` : STATE[s].label]);
  const apps = [...new Set([...(data?.apps ?? []), view.app])].filter(Boolean).map((app): Choice => [app, app]);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <TextField size="small" label="Search" value={view.q} onChange={(e) => show({ q: e.target.value })} sx={{ width: 220 }} />
        <Pick label="State" all="All" choices={states} value={view.status} onChange={(status) => show({ status })} />
        <Pick label="App" all="All apps" choices={apps} value={view.app} onChange={(app) => show({ app })} />
        <Pick label="Environment" all="All" choices={ENVIRONMENTS} value={view.environment} onChange={(environment) => show({ environment })} />
        <Pick label="Order" choices={ORDERS} value={view.sort} onChange={(sort) => show({ sort })} />
        <Button color="inherit" variant="outlined" onClick={reload}>Refresh</Button>
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.total === 0 && <Empty>No errors here. Good.</Empty>}
      {data && data.total > 0 && <Rows items={data.items} onOpen={onOpen} />}
      {data && data.total > data.pageSize && <Pagination count={Math.ceil(data.total / data.pageSize)} page={view.page} onChange={(_, page) => show({ page })} />}
    </Stack>
  );
}

/** Asks for a note and sets where the error stands. */
function StepDialog({ path, to, onDone, onClose }: Readonly<{ path: string; to: ErrorState; onDone: () => void; onClose: () => void }>) {
  const [note, setNote] = useState('');
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const step = STEP[to];
  return (
    <FormDialog
      title={step.title} description={step.about} submitLabel={step.button} onClose={onClose} onFieldErrors={setWrong}
      onSubmit={async () => {
        await request(path, { method: 'PUT', body: { status: to, note } });
        notifySuccess(step.done);
        onDone();
        onClose();
      }}
    >
      <TextField size="small" label="Note (optional)" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(wrong.note)} helperText={wrong.note ?? 'Why, or what fixed it.'} />
    </FormDialog>
  );
}

function BugDialog({ path, group, onDone, onClose }: Readonly<{ path: string; group: ErrorGroup; onDone: () => void; onClose: () => void }>) {
  const [form, setForm] = useState({ title: nameOf(group).slice(0, 180), severity: 'medium', description: '' });
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const set = (next: Partial<typeof form>) => setForm((now) => ({ ...now, ...next }));
  return (
    <FormDialog
      title="Open a bug" submitLabel="Open bug" onClose={onClose} onFieldErrors={setWrong}
      description="It appears in the Tests portal with the page, the release and the stack trace. Later errors of this kind are counted on it."
      onSubmit={async () => {
        await request(`${path}/bug`, { method: 'POST', body: form });
        notifySuccess('The Tests portal opens the bug.');
        onDone();
        onClose();
      }}
    >
      <TextField size="small" label="Title" value={form.title} onChange={(e) => set({ title: e.target.value })} error={Boolean(wrong.title)} helperText={wrong.title} />
      <Pick label="Severity" choices={SEVERITIES} value={form.severity} onChange={(severity) => set({ severity })} />
      <TextField size="small" label="What happens (optional)" multiline minRows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} error={Boolean(wrong.description)} helperText={wrong.description} />
    </FormDialog>
  );
}

function Newest({ logs }: Readonly<{ logs: ErrorDetail['logs'] }>) {
  const { org } = usePortal();
  return (
    <Card title="Newest logs">
      <Box component="ul" aria-label="Newest logs" sx={{ m: 0, pl: 2 }}>
        {logs.map((log) => (
          <li key={log.id}>
            <Link href={withQuery(sectionPath(org.slug, 'explorer'), `log=${encodeURIComponent(log.id)}`)}>{formatDateTime(log.at)}</Link>{' '}
            <Typography variant="caption" color="text.secondary">{[log.page, log.environment, log.release].filter(Boolean).join(' · ')}</Typography>
          </li>
        ))}
      </Box>
    </Card>
  );
}

function Detail({ api, id, back }: Readonly<{ api: string; id: string; back: string }>) {
  const path = `${api}/${encodeURIComponent(id)}`;
  const { data, error, reload } = useApi<ErrorDetail>(path);
  const [step, setStep] = useState<ErrorState | null>(null);
  const [bug, setBug] = useState(false);
  if (!data) return <DetailPage backTo={back} backLabel="All errors" hero={null} loading={!error} error={error} onRetry={reload} />;
  const said = data.statusBy && `${STATE[data.status].label} by ${data.statusBy}, ${formatDateTime(data.statusAt!)}`;
  return (
    <DetailPage
      backTo={back} backLabel="All errors"
      hero={
        <DetailHero
          title={nameOf(data)} subtitle={placeOf(data)} chips={<StatusChip label={STATE[data.status].label} tone={STATE[data.status].tone} />}
          actions={
            <>
              {STATES.filter((s) => s !== data.status).map((s) => <Button key={s} color="inherit" variant="outlined" onClick={() => setStep(s)}>{STEP[s].button}</Button>)}
              {!data.bugAt && <Button variant="contained" onClick={() => setBug(true)}>Open a bug</Button>}
            </>
          }
          stats={
            <>
              <StatTile label="Times" value={n(data.count)} />
              <StatTile label="People" value={n(data.people)} />
              <StatTile label="First seen" value={formatDateTime(data.firstSeenAt)} />
              <StatTile label="Last seen" value={formatDateTime(data.lastSeenAt)} />
              <StatTile label="Came back" value={n(data.returns)} hint={data.againAt && `Last ${formatDateTime(data.againAt)}`} />
            </>
          }
        />
      }
      side={
        <Card title="About this error">
          <KeyValues columns={1} items={[
            ['Error', data.errorName], ['Platform', data.platform], ['Environments', data.environments.join(', ')], ['Releases', data.releases.join(', ')],
            ['Bug', data.bugAt && `Opened by ${data.bugBy}, ${formatDateTime(data.bugAt)}`],
          ]} />
        </Card>
      }
    >
      {(said || data.note) && <Alert severity="info">{said}{data.note && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{data.note}</Typography>}</Alert>}
      <Card title="How often">
        <TrendChart title="The last 30 days" type="bar" labels={data.days.map((d) => d.day)} series={[{ key: 'count', label: 'Times', data: data.days.map((d) => d.count) }]} height={200} />
      </Card>
      {data.message && <CodeBlock label="Message" text={data.message} />}
      {data.stack && <CodeBlock label="Stack trace" text={data.stack} />}
      {data.logs.length > 0 && <Newest logs={data.logs} />}
      {step && <StepDialog path={path} to={step} onDone={reload} onClose={() => setStep(null)} />}
      {bug && <BugDialog path={path} group={data} onDone={reload} onClose={() => setBug(false)} />}
    </DetailPage>
  );
}

function Groups({ title, about, kind }: Readonly<{ title: string; about: string; kind: 'error-groups' | 'own-errors' }>) {
  const { org } = usePortal();
  const [open, setOpen] = useParam('error');
  const [view, setView] = useState<View>({ status: 'open', q: '', app: '', environment: '', sort: 'last', page: 1 });
  const api = `${orgApi(org.slug)}/${kind}`;
  if (open) return <Detail key={open} api={api} id={open} back={sectionPath(org.slug, kind)} />;
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={about} />
      <List api={api} view={view} show={(next) => setView((now) => ({ ...now, page: 1, ...next }))} onOpen={setOpen} />
    </Stack>
  );
}

export const ErrorGroups = ({ title }: Readonly<{ title: string }>) => (
  <Groups kind="error-groups" title={title} about="Errors your apps reported, the same ones together. A resolved error opens again by itself when it happens again." />
);
export const OwnErrors = ({ title }: Readonly<{ title: string }>) => (
  <Groups kind="own-errors" title={title} about="What broke in the pages of DashApp's own portals, for platform admins only. Nobody who met an error is named." />
);
