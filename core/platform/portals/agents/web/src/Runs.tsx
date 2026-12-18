/** What the bots did: each walk with a person, the answers it kept, its part of the conversation, and stopping one. */
import {
  DataTable, DetailDrawer, errorMessage, KeyValues, Loading, notifyError, notifySuccess, Problem, SectionHeader, sectionPath, StatusChip, useApi, useConfirm, usePortal,
  type ColumnFilter, type DataColumn, type FetchRows,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { cancelRun, listRuns, paths, tableQuery, type Bot, type Run, type RunDetail } from './api.ts';
import { count, plain, RUN, RunChip, str, Transcript, when } from './common.tsx';

const ACTIVE = ['running', 'waiting-reply', 'waiting-delay'];
const TABS: Array<[string, string, string[]]> = [
  ['', 'All', Object.keys(RUN)], ['active', 'Going on', ACTIVE], ['completed', 'Completed', ['completed']], ['failed', 'Failed', ['failed']], ['cancelled', 'Stopped', ['cancelled']],
];

const startedBy = (r: Run) => (r.startedBy === 'person' ? r.starter : 'Their message');

function RunDrawer({ id, onClose, onChanged }: Readonly<{ id: string; onClose: () => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { data, error, reload } = useApi<RunDetail>(paths.run(org.slug, id));
  const stop = async () => {
    if (!await confirm({ title: 'Stop this run?', message: 'The bot says nothing more in this run.', confirmLabel: 'Stop', destructive: true })) return;
    try {
      await cancelRun(org.slug, id);
      notifySuccess('The run is stopped.');
      reload();
      onChanged();
    } catch (err) {
      notifyError(errorMessage(err));
    }
  };
  const run = data?.run;
  return (
    <DetailDrawer
      open onClose={onClose} title={run ? run.botName : 'Run'} subtitle={run && (run.name || run.phone)}
      footer={run && (
        <Stack direction="row" sx={{ gap: 1 }}>
          <Button size="small" color="inherit" component={RouterLink} to={`${sectionPath(org.slug, 'chats')}?chat=${encodeURIComponent(run.chat)}`}>Open the chat</Button>
          {ACTIVE.includes(run.status) && <Button size="small" color="error" onClick={() => void stop()}>Stop the run</Button>}
        </Stack>
      )}
    >
      {error ? <Problem error={error} retry={reload} /> : !run ? <Loading /> : (
        <Stack spacing={2}>
          <Stack direction="row" sx={{ gap: 0.5 }}><RunChip status={run.status} />{run.test && <StatusChip label="Test" tone="info" />}</Stack>
          {run.error && <Alert severity="error">{run.error}</Alert>}
          <KeyValues
            items={[
              ['Started', when(run.startedAt)], ['Started by', startedBy(run)], ['Ended', when(run.endedAt)], ['Goes on at', when(run.dueAt)],
              ['Why it ended', run.result], ['Steps', count(run.steps)], ['Phone', run.phone], ['Number', run.number],
            ]}
          />
          {data.answers.length > 0 && (
            <div>
              <Typography variant="h2" component="h3" gutterBottom>Answers</Typography>
              <KeyValues items={data.answers.map((a) => [a.name, a.value])} />
            </div>
          )}
          <div>
            <Typography variant="h2" component="h3" gutterBottom>Conversation</Typography>
            <Transcript lines={data.lines} label="Conversation of the run" />
          </div>
        </Stack>
      )}
    </DetailDrawer>
  );
}

const ALL: DataColumn<Run>[] = [
  { field: 'botName', header: 'Bot', hideable: false },
  { field: 'name', header: 'Contact', value: (r) => r.name || r.phone },
  { field: 'phone', header: 'Phone', hidden: true },
  { field: 'status', header: 'Status', render: (r) => <RunChip status={r.status} />, value: (r) => RUN[r.status]![0] },
  { field: 'result', header: 'How it ended', value: (r) => r.error || r.result },
  { field: 'startedBy', header: 'Started by', value: startedBy },
  { field: 'steps', header: 'Steps', type: 'number', align: 'right' },
  { field: 'startedAt', header: 'Started', type: 'datetime' },
  { field: 'endedAt', header: 'Ended', type: 'datetime', hidden: true },
];
const COLUMNS = ALL.map(plain);

export function Runs({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [params, setParams] = useSearchParams();
  const open = params.get('run');
  const [status, setStatus] = useState('');
  const [bot, setBot] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const refetch = useRef<(() => void) | null>(null);
  const bots = useApi<{ items: Bot[] }>(paths.bots(org.slug)).data?.items ?? [];
  const fetchRows = useCallback<FetchRows<Run>>(async (t, signal) => {
    const above = Object.fromEntries(t.filters.map((f) => [f.field, f.value!]));
    const page = await listRuns(org.slug, tableQuery(t, above), signal);
    setCounts(page.counts!);
    return { rows: page.items, total: page.total };
  }, [org.slug]);
  const above: ColumnFilter[] = [{ field: 'status', op: 'eq', value: status }, { field: 'bot', op: 'eq', value: bot }];
  const show = (run: string | null) => setParams(run ? { run } : {});

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Each time a bot talked with a person: where it is, the answers it kept and how it ended." />
      <Tabs value={status} onChange={(_, v: string) => setStatus(v)} variant="scrollable" allowScrollButtonsMobile aria-label="Status">
        {TABS.map(([id, label, of]) => <Tab key={id} value={id} label={`${label} (${count(of.reduce((n, s) => n + (counts[s] ?? 0), 0))})`} />)}
      </Tabs>
      <TextField select size="small" label="Bot" value={bot} onChange={(e) => setBot(e.target.value)} sx={{ maxWidth: 260 }}>
        <MenuItem value="">All bots</MenuItem>
        {bots.map((b) => <MenuItem key={b.id} value={b.id}>{str(b.values.name)}</MenuItem>)}
      </TextField>
      <DataTable<Run>
        tableId="agents.runs" ariaLabel="Runs" columns={COLUMNS} fetchRows={fetchRows} externalFilters={above} getRowId={(r) => r.id} rowLabel={(r) => `${r.botName} with ${r.name || r.phone}`}
        onRowClick={(r) => show(r.id)} refetchRef={refetch} searchPlaceholder="Contact, phone or bot" emptyText="No runs yet."
      />
      {open && <RunDrawer key={open} id={open} onClose={() => show(null)} onChanged={() => refetch.current?.()} />}
    </Stack>
  );
}
