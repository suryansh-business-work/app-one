/**
 * The logs explorer and the error logs: every telemetry log by level, filtered by environment and platform, each one
 * opening on its own page (`?log=<id>`, so it can be linked). Owners and admins can load a logs file; anyone can save
 * the logs shown as one.
 */
import {
  canManage, CodeBlock, displayValue, formatDateTime, KeyValues, listQuery, LogView, moduleApi, recordApi, request, SectionHeader,
  StatusChip, useApi, usePortal, withQuery, type Module, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Download from '@mui/icons-material/Download';
import Upload from '@mui/icons-material/Upload';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ReactNode } from 'react';
import { importLogs, openLogId, str, tone } from './api.ts';
import { batches, buildLogExport, logExportFilename, parseIssueData, parseLogImport } from './logFile.ts';

/** The most logs one export saves. */
export const EXPORT_LIMIT = 2000;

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

/** Saves a file through the browser. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

type Props = Readonly<{ title: string; level?: string; description?: string }>;

/** The explorer (every level, as tabs) or one level's slice of it (the error logs). */
export function LogsExplorer({ title, level, description }: Props) {
  const { org, session, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'telemetry')!;
  const [openId, setOpenId] = useState<string | null>(() => openLogId());
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const manager = canManage(session, org);

  const open = (id: string | null) => {
    setLogInAddress(id);
    setOpenId(id);
  };

  if (openId) return <LogPage module={module} id={openId} onBack={() => open(null)} />;

  const exportLogs = async () => {
    setBusy(true);
    setNote(null);
    try {
      const rows: PortalRecord[] = [];
      for (let page = 1; rows.length < EXPORT_LIMIT; page += 1) {
        const query = listQuery({ filters: level ? { level } : {}, sort: module.defaultSort, page, pageSize: 100 });
        const part = await request<RecordPage>(withQuery(moduleApi(org.slug, module.id), query));
        rows.push(...part.items);
        if (part.items.length < 100 || rows.length >= part.total) break;
      }
      const now = new Date().toISOString();
      download(logExportFilename(level ?? 'all', now), JSON.stringify(buildLogExport(rows.slice(0, EXPORT_LIMIT), level ?? 'all', now), null, 2));
      setNote({ severity: 'success', text: rows.length === 0 ? 'There are no logs to save.' : `Saved ${rows.length} logs.` });
    } catch (e) {
      setNote({ severity: 'error', text: e instanceof Error ? e.message : 'The logs could not be saved.' });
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
      setReloadKey((k) => k + 1);
    } catch (e) {
      setNote({ severity: 'error', text: e instanceof Error ? e.message : 'The file could not be imported.' });
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = '';
    }
  };

  const actions = (
    <Stack direction="row" spacing={1}>
      <Button variant="outlined" startIcon={<Download />} disabled={busy} onClick={() => void exportLogs()}>Export</Button>
      {manager && (
        <>
          <Button variant="outlined" startIcon={<Upload />} disabled={busy} onClick={() => picker.current?.click()}>Import</Button>
          <input
            ref={picker}
            type="file"
            accept="application/json,.json"
            aria-label="Logs file"
            hidden
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void importFile(file); }}
          />
        </>
      )}
    </Stack>
  );

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={description ?? module.description} />
      {note && <Alert severity={note.severity} onClose={() => setNote(null)}>{note.text}</Alert>}
      <LogView
        module={module}
        pinned={level ? { level } : undefined}
        tabs={level ? undefined : { field: 'level' }}
        filters={['environment', 'platform']}
        columns={['summary', 'level', 'environment', 'platform', 'app', 'page', 'occurredAt']}
        tone={tone}
        onOpen={(record) => open(record.id)}
        actions={actions}
        reloadKey={reloadKey}
        empty={level ? 'No error logs. Good.' : 'No logs yet. Apps send them here, or import a logs file.'}
      />
    </Stack>
  );
}

export function ErrorLogs({ title }: Readonly<{ title: string }>) {
  return <LogsExplorer title={title} level="error" description="Every error an app reported, newest first. Open one for its stack trace, data and the device it happened on." />;
}
