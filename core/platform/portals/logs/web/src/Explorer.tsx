/**
 * The logs explorer and the error logs: every telemetry log by level, searched and filtered by any field, each one
 * opening on its own page (`?log=<id>`, so it can be linked). New logs say so as they arrive. Owners and admins can
 * load a logs file and delete logs; anyone can save the logs found as a file.
 */
import {
  canManage, CodeBlock, displayValue, downloadBlob, errorMessage, fetchAllRows, formatDateTime, KeyValues, recordApi, SectionHeader, sectionPath, StatusChip,
  useApi, useOrgStream, usePortal, withQuery, type ColumnFilter, type DataColumn, type Module, type PortalRecord, type TableQuery,
} from '@dashapp/platform-ui';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Download from '@mui/icons-material/Download';
import Upload from '@mui/icons-material/Upload';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { importLogs, openLogId, searchLogs, str, tone } from './api.ts';
import { batches, buildLogExport, logExportFilename, parseIssueData, parseLogImport, type IssueData } from './logFile.ts';
import { EXPORT_LIMIT, LogsTable } from './LogsTable.tsx';

const COLUMNS = ['summary', 'level', 'environment', 'app', 'page', 'occurredAt'];
/** What the app said about the issue, as columns of the error logs. */
const ISSUE: DataColumn<PortalRecord>[] = ([['kind', 'Kind'], ['code', 'Code'], ['operation', 'Operation']] as Array<[keyof IssueData, string]>).map(([key, header]) => ({
  field: key, header, sortable: false, filterable: false, value: (log) => parseIssueData(log.values.data)[key] ?? '',
}));
const ERROR_COLUMNS = ['summary', 'environment', 'app', 'errorName', 'occurredAt'];

const GROUPS: Array<{ title: string; keys: string[] }> = [
  { title: 'What happened', keys: ['app', 'page', 'component', 'errorName', 'message', 'url', 'host', 'occurredAt'] },
  { title: 'Who', keys: ['userEmail', 'userName', 'sessionId', 'deviceId', 'ip'] },
  { title: 'Device', keys: ['appVersion', 'device', 'os', 'locale', 'timezone', 'network', 'userAgent'] },
];

function setLogInAddress(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('log', id);
  else url.searchParams.delete('log');
  window.history.replaceState(window.history.state, '', url);
}

function Group({ title, items }: Readonly<{ title: string; items: Array<[string, ReactNode]> }>) {
  if (items.length === 0) return null;
  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1.5 }}>{title}</Typography>
        <KeyValues items={items} />
      </CardContent>
    </Card>
  );
}

/** One log on its own page: what happened, who it happened to, on what, and the stack and data in full. */
export function LogPage({ module, id, onBack }: Readonly<{ module: Module; id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const log = useApi<PortalRecord>(recordApi(org.slug, module.id, id));
  const back = <Button startIcon={<ArrowBack />} onClick={onBack} sx={{ alignSelf: 'flex-start' }}>Back to the logs</Button>;
  if (log.error) return <Stack spacing={2}>{back}<Alert severity="error">{log.error.message}</Alert></Stack>;
  const record = log.data;
  if (!record) return <Stack spacing={2}>{back}<Typography color="text.secondary">Loading the log…</Typography></Stack>;
  const v = record.values;
  const field = (key: string) => module.fields.find((f) => f.key === key);
  const rows = (keys: string[]) => keys.flatMap((key): Array<[string, ReactNode]> => {
    const f = field(key);
    const value = v[key];
    if (!f || value === null || value === undefined || value === '') return [];
    return [[f.label, f.type === 'datetime' ? formatDateTime(String(value)) : displayValue(f, value)]];
  });
  const issue = parseIssueData(v.data);
  const issueRows = (Object.entries(issue) as Array<[string, string | undefined]>)
    .filter((e): e is [string, string] => Boolean(e[1]))
    .map(([k, value]): [string, ReactNode] => [k[0]!.toUpperCase() + k.slice(1), value]);
  const chip = (key: string) => {
    const value = str(v[key]);
    const f = field(key);
    return value && f ? <StatusChip key={key} label={displayValue(f, value)} tone={tone(key, value) ?? 'neutral'} /> : null;
  };

  return (
    <Stack spacing={2}>
      {back}
      <Stack spacing={1}>
        <Typography variant="h5" component="h2" sx={{ overflowWrap: 'anywhere' }}>{str(v.summary) || 'Log'}</Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          {chip('level')}{chip('environment')}{chip('platform')}
          <Typography variant="body2" color="text.secondary">{formatDateTime(str(v.occurredAt) || record.createdAt)}</Typography>
          {str(v.group) && <Link variant="body2" href={withQuery(sectionPath(org.slug, 'error-groups'), `error=${str(v.group)}`)}>All errors of this kind</Link>}
        </Stack>
      </Stack>
      {GROUPS.map((g) => <Group key={g.title} title={g.title} items={rows(g.keys)} />)}
      <Group title="The issue" items={issueRows} />
      {str(v.stack) && <CodeBlock label="Stack trace" text={str(v.stack)} />}
      {str(v.data) && <CodeBlock label="Data" text={str(v.data)} />}
      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>Log id {str(v.logId) || record.id}</Typography>
    </Stack>
  );
}

type Props = Readonly<{ title: string; level?: string; description?: string }>;

/** The explorer (every level, as tabs) or one level's slice of it (the error logs). */
export function LogsExplorer({ title, level, description }: Props) {
  const { org, session, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'telemetry')!;
  const [openId, setOpenId] = useState<string | null>(() => openLogId());
  const [arrived, setArrived] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const manager = canManage(session, org);
  const reload = useRef<(() => void) | null>(null);
  const query = useRef<TableQuery | null>(null);
  const pinned = useMemo<ColumnFilter[]>(() => (level ? [{ field: 'level', op: 'eq', value: level }] : []), [level]);
  useOrgStream({ 'logs.arrived': (data) => setArrived((n) => n + (data as { saved: number }).saved) });
  const showNew = () => {
    setArrived(0);
    reload.current?.();
  };

  const open = (id: string | null) => {
    setLogInAddress(id);
    setOpenId(id);
  };

  if (openId) return <LogPage module={module} id={openId} onBack={() => open(null)} />;

  const exportLogs = async () => {
    setBusy(true);
    setNote(null);
    try {
      const read = async (q: TableQuery, signal: AbortSignal) => {
        const found = await searchLogs(org.slug, module.id, q, signal);
        return { rows: found.items, total: found.total };
      };
      const { rows, truncated } = await fetchAllRows(read, query.current!, EXPORT_LIMIT, new AbortController().signal);
      const now = new Date().toISOString();
      const shown = query.current!.filters.find((f) => f.field === 'level' && f.op === 'eq')?.value ?? 'all';
      if (rows.length) downloadBlob(new Blob([JSON.stringify(buildLogExport(rows, shown, now), null, 2)], { type: 'application/json' }), logExportFilename(shown, now));
      setNote({ severity: 'success', text: rows.length === 0 ? 'There are no logs to save.' : `Saved ${truncated ? 'the first ' : ''}${rows.length} logs.` });
    } catch (e) {
      setNote({ severity: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setNote(null);
    try {
      const parsed = parseLogImport(await file.text());
      if ('error' in parsed) {
        setNote({ severity: 'error', text: parsed.error });
        return;
      }
      let created = 0;
      let skipped = 0;
      for (const part of batches(parsed.logs)) {
        const answer = await importLogs(org.slug, part);
        created += answer.created;
        skipped += answer.skipped;
      }
      setNote({ severity: 'success', text: `Imported ${created} logs${skipped ? `; ${skipped} were already here` : ''}.` });
      showNew();
    } catch (e) {
      setNote({ severity: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const actions = (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      <Button variant="outlined" startIcon={<Download />} disabled={busy} onClick={() => void exportLogs()}>Save logs file</Button>
      {manager && (
        <>
          <Button variant="outlined" startIcon={<Upload />} disabled={busy} onClick={() => picker.current?.click()}>Import</Button>
          <input
            ref={picker}
            type="file"
            accept="application/json,.json"
            aria-label="Logs file"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // so the same file can be picked again
              if (file) void importFile(file);
            }}
          />
        </>
      )}
    </Stack>
  );

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={description ?? module.description} />
      {arrived > 0 && (
        <Alert severity="info" action={<Button color="inherit" onClick={showNew}>Show them</Button>}>{arrived === 1 ? '1 new log' : `${arrived} new logs`}</Alert>
      )}
      {note && <Alert severity={note.severity} onClose={() => setNote(null)}>{note.text}</Alert>}
      <LogsTable
        module={module} pinned={pinned} tabs={level ? undefined : { field: 'level', all: 'All' }}
        columns={level ? ERROR_COLUMNS : COLUMNS} extra={level ? ISSUE : undefined}
        onOpen={(record) => open(record.id)} actions={actions} refetchRef={reload} onQuery={(q) => { query.current = q; }}
        empty={level ? 'No error logs. Good.' : 'No logs yet. Apps send them with a key, or import a logs file.'}
      />
    </Stack>
  );
}

export function ErrorLogs({ title }: Readonly<{ title: string }>) {
  return <LogsExplorer title={title} level="error" description="Every error an app reported, newest first. Open one for its stack trace, data and the device it happened on." />;
}
