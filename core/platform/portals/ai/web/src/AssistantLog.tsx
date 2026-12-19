/** What managers see of everybody's questions, of the guard's warnings, and the sealed audit. */
import { Card, DetailDrawer, KeyValues, SectionHeader, StatusChip, UrlTabs, useApi, useDebounced, useParam, usePortal, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { assistantPath, type AuditRow, type ChatRow, type LoggedMessage, type OpenedChat, type ToolRow, type Verified } from './assistantApi.ts';
import { LoggedQuestion, OUTCOMES, OutcomeChip, Paged, Pick } from './assistantParts.tsx';
import { AdminsOnly, count, Loaded, ms, RANGES, Rows, useIsAdmin, when, type Col } from './common.tsx';

const RANGE = RANGES.map((d): [string, string] => [String(d), `Last ${d} days`]);

const QUESTIONS: Col<LoggedMessage>[] = [
  { head: 'Asked', cell: (m) => when(m.askedAt) },
  { head: 'Person', cell: (m) => m.person },
  { head: 'Result', cell: (m) => <OutcomeChip status={m.status} /> },
  { head: 'Question', maxWidth: 320, cell: (m) => (m.readable ? m.question : 'Private') },
  { head: 'Looked up', cell: (m) => m.tools.map((t) => t.label).join(', ') || '—' },
  { head: 'Tokens', num: true, cell: (m) => count(m.tokens) },
  { head: 'Time', num: true, cell: (m) => ms(m.tookMs) },
];

function Questions() {
  const { org } = usePortal();
  const [status, setStatus] = useParam('status');
  const [days, setDays] = useState('30');
  const [tool, setTool] = useState('');
  const [person, setPerson] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<LoggedMessage | null>(null);
  const tools = useApi<{ items: ToolRow[] }>(assistantPath(org.slug, 'tools')).data?.items ?? [];
  const values = { status: status ?? '', days, tool, person: useDebounced(person, 300).toLowerCase(), q: useDebounced(q, 300) };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Pick label="Period" value={days} onChange={setDays} options={RANGE} />
        <Pick label="Result" value={status ?? ''} onChange={(v) => setStatus(v || null)} options={OUTCOMES} all="Every result" />
        <Pick label="Looked up" value={tool} onChange={setTool} options={tools.map((t): [string, string] => [t.id, t.label])} all="Anything" />
        <TextField label="Email of a person" value={person} onChange={(e) => setPerson(e.target.value)} />
        <TextField label="Words" value={q} onChange={(e) => setQ(e.target.value)} helperText="Only in questions you may read." />
      </Stack>
      <Paged<LoggedMessage> part="log/questions" values={values}>
        {(page) => <Rows label="Questions" rows={page.items} cols={QUESTIONS} id={(m) => m.id} empty="No questions match." onOpen={setOpen} />}
      </Paged>
      {open && <DetailDrawer open onClose={() => setOpen(null)} title="Question" subtitle={`${open.person}, ${when(open.askedAt)}`}><LoggedQuestion message={open} /></DetailDrawer>}
    </Stack>
  );
}

const CHATS: Col<ChatRow>[] = [
  { head: 'Person', cell: (c) => c.person },
  { head: 'Started', cell: (c) => when(c.createdAt) },
  { head: 'Last question', cell: (c) => when(c.updatedAt) },
  { head: 'Questions', num: true, cell: (c) => count(c.questions) },
  { head: 'Tokens', num: true, cell: (c) => count(c.tokens) },
  { head: 'Last result', cell: (c) => c.last && <OutcomeChip status={c.last} /> },
  { head: 'Now', cell: (c) => c.live && <StatusChip label="Going on now" tone="info" /> },
];

function Chats() {
  const { org } = usePortal();
  const [live, setLive] = useState(false);
  const [person, setPerson] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField label="Email of a person" value={person} onChange={(e) => setPerson(e.target.value)} />
        <FormControlLabel control={<Switch checked={live} onChange={(e) => setLive(e.target.checked)} />} label="Only chats going on now" />
        <Button color="inherit" variant="outlined" onClick={() => setTick((n) => n + 1)}>Refresh</Button>
      </Stack>
      <Paged<ChatRow, { live: number }> key={tick} part="log/chats" values={{ person: useDebounced(person, 300).toLowerCase(), live: live ? 'true' : '' }}>
        {(page) => (
          <>
            <Typography variant="caption" color="text.secondary">{`${count(page.live)} going on in the last five minutes`}</Typography>
            <Rows label="Chats" rows={page.items} cols={CHATS} id={(c) => c.id} empty="No chats match." onOpen={(c) => setOpen(c.id)} />
          </>
        )}
      </Paged>
      {open && (
        <DetailDrawer open onClose={() => setOpen(null)} title="Chat" subtitle="That you opened it is written into the audit." width="md">
          <Loaded<OpenedChat> path={assistantPath(org.slug, `log/chats/${encodeURIComponent(open)}`)}>
            {(c) => <Stack spacing={4}>{c.messages.map((m) => <LoggedQuestion key={m.id} message={m} />)}</Stack>}
          </Loaded>
        </DetailDrawer>
      )}
    </Stack>
  );
}

const LEVEL: Record<AuditRow['level'], { label: string; tone: Tone }> = { info: { label: 'Note', tone: 'neutral' }, warning: { label: 'Warning', tone: 'warn' }, serious: { label: 'Serious', tone: 'bad' } };
const VIOLATION: Record<string, string> = { orders: 'Orders to the assistant', content: 'Orders in text it found', role: 'Another role', tool: 'A tool it may not use', limit: 'Too many questions' };
const CHANGES = {
  proposed: 'Change proposed', approved: 'Change approved', 'refused-change': 'Change refused', failed: 'Change did not work', undone: 'Change taken back',
};
const KIND: Record<string, string> = {
  asked: 'Asked', answered: 'Answered', stopped: 'Answer stopped', blocked: 'Stopped by the guard', flagged: 'Noted by the guard', 'odd-content': 'Orders in found text', refused: 'Too many questions',
  suspended: 'Suspended', tool: 'Looked something up', 'tool-refused': 'Tool not allowed', ...CHANGES, rated: 'Answer rated', reviewed: 'Rating reviewed', handover: 'Handed over', 'chat-deleted': 'Chats deleted',
  opened: 'Chat opened by an admin', settings: 'Settings changed', stop: 'Stop button', access: 'Access of a person', article: 'Article', note: 'Note for the assistant',
};

const AUDIT: Col<AuditRow>[] = [
  { head: 'No.', num: true, cell: (r) => r.seq },
  { head: 'When', cell: (r) => when(r.at) },
  { head: 'What', cell: (r) => KIND[r.kind] },
  { head: 'Person', cell: (r) => r.person },
  { head: 'Level', cell: (r) => <StatusChip label={LEVEL[r.level].label} tone={LEVEL[r.level].tone} /> },
  { head: 'Details', maxWidth: 360, cell: (r) => [VIOLATION[r.violation], r.tool, r.note].filter(Boolean).join(': ') || '—' },
  { head: 'Seal', cell: (r) => (r.intact ? 'Whole' : <StatusChip label="Broken" tone="bad" />) },
];

/** Entries of the audit, narrowed to `show`. */
function Entries({ show, kinds }: Readonly<{ show: string; kinds: [string, string][] }>) {
  const [violation, setViolation] = useState('');
  const [person, setPerson] = useState('');
  const key = show === 'violations' ? 'violation' : 'kind';
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Pick label="What" value={violation} onChange={setViolation} options={kinds} all="Everything" />
        <TextField label="Email of a person" value={person} onChange={(e) => setPerson(e.target.value)} />
      </Stack>
      <Paged<AuditRow> part="audit" values={{ show, [key]: violation, person: useDebounced(person, 300).toLowerCase() }}>
        {(page) => <Rows label="Entries" rows={page.items} cols={AUDIT} id={(r) => r.id} empty="Nothing here." />}
      </Paged>
    </Stack>
  );
}

/** Reads the whole audit and says whether an entry was changed or taken out. */
function Verify() {
  const { org } = usePortal();
  const [asked, setAsked] = useState(0);
  return (
    <Card title="Is the audit whole?" action={<Button size="small" variant="outlined" color="inherit" onClick={() => setAsked((n) => n + 1)}>Check it now</Button>}>
      {asked === 0 ? <Typography variant="body2" color="text.secondary">Every entry carries a seal made from the one before it. A check finds entries that were changed or taken out.</Typography> : (
        <Loaded<Verified> key={asked} path={assistantPath(org.slug, 'audit/verify')}>
          {(v) => (v.intact
            ? <Alert severity="success">{`All ${count(v.checked)} entries are whole.`}</Alert>
            : <Alert severity="error"><KeyValues items={[['Checked', count(v.checked)], ['Broken', count(v.brokenCount)], ['First broken entries', v.broken.join(', ')]]} /></Alert>)}
        </Loaded>
      )}
    </Card>
  );
}

export function AssistantLog({ title }: Readonly<{ title: string }>) {
  const kinds = Object.entries(KIND);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who asked when, how it ended and what it used. The words stay private, except where people were told that you may read them." />
      {useIsAdmin() ? (
        <UrlTabs
          label="Log of the assistant"
          items={[
            { value: 'questions', label: 'Questions', content: <Questions /> },
            { value: 'chats', label: 'Chats', content: <Chats /> },
            { value: 'warnings', label: 'Warnings', content: <Entries key="w" show="violations" kinds={Object.entries(VIOLATION)} /> },
            { value: 'changes', label: 'Changes', content: <Entries key="c" show="changes" kinds={Object.entries(CHANGES)} /> },
            { value: 'audit', label: 'Audit', content: <Stack spacing={1.5}><Verify /><Entries key="a" show="" kinds={kinds} /></Stack> },
          ]}
        />
      ) : <AdminsOnly what="the log of the assistant" />}
    </Stack>
  );
}
