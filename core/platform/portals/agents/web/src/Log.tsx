/** The bot event log (which message started what, what was not answered and why) and what AI assistants did through MCP. */
import {
  CodeBlock, DataTable, DetailDrawer, KeyValues, SectionHeader, sectionPath, StatusChip, UrlTabs, usePortal,
  type ColumnFilter, type DataColumn, type FetchRows,
} from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useCallback, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { listLog, listToolCalls, tableQuery, type LogRow, type ToolCall } from './api.ts';
import { EVENT, EventChip, plain, useIsAdmin, when } from './common.tsx';

const above = (field: string, value: string): ColumnFilter[] => [{ field, op: 'eq', value }];

function Events() {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const fetchRows = useCallback<FetchRows<LogRow>>(async (t, signal) => {
    const page = await listLog(org.slug, tableQuery(t, { type: t.filters[0]!.value! }), signal);
    return { rows: page.items, total: page.total };
  }, [org.slug]);
  const to = (section: string, key: string, id: string, label: string) => (
    <Link component={RouterLink} to={`${sectionPath(org.slug, section)}?${key}=${encodeURIComponent(id)}`} variant="body2">{label}</Link>
  );
  const columns: DataColumn<LogRow>[] = [
    { field: 'at', header: 'When', type: 'datetime' as const },
    { field: 'type', header: 'What', value: (r: LogRow) => EVENT[r.type]?.[0] ?? r.type, render: (r: LogRow) => <EventChip status={r.type} /> },
    { field: 'note', header: 'Details', minWidth: 220 },
    { field: 'botName', header: 'Bot', render: (r: LogRow) => (r.run ? to('runs', 'run', r.run, r.botName) : '—') },
    { field: 'name', header: 'Contact', value: (r: LogRow) => r.name || r.phone, render: (r: LogRow) => to('chats', 'chat', r.chat, r.name || r.phone || 'Chat') },
    { field: 'phone', header: 'Phone', hidden: true },
    { field: 'number', header: 'Number', hidden: true },
    { field: 'by', header: 'By' },
  ].map(plain);
  return (
    <Stack spacing={1.5}>
      <TextField select size="small" label="What happened" value={type} onChange={(e) => setType(e.target.value)} sx={{ maxWidth: 260 }}>
        <MenuItem value="">Everything</MenuItem>
        {Object.entries(EVENT).map(([v, [label]]) => <MenuItem key={v} value={v}>{label}</MenuItem>)}
      </TextField>
      <DataTable<LogRow>
        tableId="agents.log" ariaLabel="Bot events" columns={columns} fetchRows={fetchRows} externalFilters={above('type', type)} getRowId={(r) => r.id}
        searchPlaceholder="Contact, phone, bot or details" emptyText="Nothing happened yet."
      />
    </Stack>
  );
}

const worked = (c: ToolCall) => !c.outcome.startsWith('failed');
const TOOL_COLUMNS: DataColumn<ToolCall>[] = [
  { field: 'at', header: 'When', type: 'datetime' as const },
  { field: 'tool', header: 'Tool' },
  { field: 'outcome', header: 'Outcome', render: (c: ToolCall) => <StatusChip label={worked(c) ? 'Done' : 'Failed'} tone={worked(c) ? 'good' : 'bad'} /> },
  { field: 'reason', header: 'Reason', minWidth: 220 },
].map(plain);

function ToolCalls() {
  const { org } = usePortal();
  const [outcome, setOutcome] = useState('');
  const [open, setOpen] = useState<ToolCall | null>(null);
  const fetchRows = useCallback<FetchRows<ToolCall>>(async (t, signal) => {
    const page = await listToolCalls(org.slug, tableQuery(t, { outcome: t.filters[0]!.value! }), signal);
    return { rows: page.items, total: page.total };
  }, [org.slug]);
  return (
    <Stack spacing={1.5}>
      <TextField select size="small" label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} sx={{ maxWidth: 260 }}>
        <MenuItem value="">All</MenuItem>
        <MenuItem value="ok">Done</MenuItem>
        <MenuItem value="failed">Failed</MenuItem>
      </TextField>
      <DataTable<ToolCall>
        tableId="agents.tools" ariaLabel="AI tool calls" columns={TOOL_COLUMNS} fetchRows={fetchRows} externalFilters={above('outcome', outcome)} getRowId={(c) => c.id}
        rowLabel={(c) => c.tool} onRowClick={setOpen} searchPlaceholder="Tool or reason" emptyText="No AI assistant has used the tools of this portal here yet."
      />
      {open && (
        <DetailDrawer open onClose={() => setOpen(null)} title={open.tool} subtitle={when(open.at)}>
          <Stack spacing={2}>
            <KeyValues columns={1} items={[['Reason', open.reason], ['Outcome', open.outcome]]} />
            <CodeBlock label="What it worked on" text={JSON.stringify(open.args)} />
          </Stack>
        </DetailDrawer>
      )}
    </Stack>
  );
}

export function EventLog({ title }: Readonly<{ title: string }>) {
  const admin = useIsAdmin();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everything the bots did and why, kept for 180 days. Owners and admins also see what AI assistants did here." />
      {admin ? (
        <UrlTabs label="Logs" items={[{ value: 'bots', label: 'Bots', content: <Events /> }, { value: 'tools', label: 'AI tools (MCP)', content: <ToolCalls /> }]} />
      ) : <Events />}
    </Stack>
  );
}
