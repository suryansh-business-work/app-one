/**
 * Rate limits: the rules (in the order the limiter asks them) with their editor, a tester that shows which rules
 * would count a request, a simulator that plays requests against one rule, the calling systems, and blocked clients.
 */
import { Card, check, FormDialog, formatDateTime, ScrollBox, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { PortalRecord } from '@dashapp/platform-ui';
import { useState } from 'react';
import {
  createRule, liftBlock, list, modulePage, num, simulateRule, str, systemsPath, testRequest, updateRule,
  type Page, type Simulation, type System, type TestAnswer,
} from './api.ts';
import { EmbeddedModule, Empty, Loading, message, Problem, Status } from './common.tsx';
import { ALGORITHMS, CHANNELS, KEYS, METHODS, ruleSchema, simulateSchema, SURFACES, type RuleDraft } from './schemas.ts';

const KEY_LABELS: Record<RuleDraft['keyBy'], string> = {
  ip: 'IP address', user: 'User', device: 'Device', 'ip-user': 'IP and user', 'api-key': 'API key', system: 'Calling system', global: 'Everyone together',
};
const ALGORITHM_LABELS: Record<RuleDraft['algorithm'], string> = { 'fixed-window': 'Fixed window', 'sliding-window': 'Sliding window', 'token-bucket': 'Token bucket' };

export const NEW_RULE: RuleDraft = {
  name: '', description: '', enabled: true, mode: 'enforce', priority: 100, surface: 'all', app: '*', channel: 'all', audience: 'all',
  operations: '', operationType: 'all', paths: '', methods: [], keyBy: 'ip', algorithm: 'sliding-window', limit: 100, windowSeconds: 60,
  burst: 0, blockSeconds: 0, exemptRoles: [], exemptIps: '', message: '', notifyTeam: false,
};

function draftOf(r: PortalRecord): RuleDraft {
  const v = r.values;
  const n = (k: string, d: number) => num(v[k]) ?? d;
  return {
    ...NEW_RULE,
    name: str(v.name), description: str(v.description), enabled: v.enabled !== false, mode: (str(v.mode) || 'enforce') as RuleDraft['mode'],
    priority: n('priority', 100), surface: (str(v.surface) || 'all') as RuleDraft['surface'], app: str(v.app) || '*',
    channel: (str(v.channel) || 'all') as RuleDraft['channel'], audience: (str(v.audience) || 'all') as RuleDraft['audience'],
    operations: str(v.operations), operationType: (str(v.operationType) || 'all') as RuleDraft['operationType'], paths: str(v.paths),
    methods: list(v.methods) as RuleDraft['methods'], keyBy: (str(v.keyBy) || 'ip') as RuleDraft['keyBy'],
    algorithm: (str(v.algorithm) || 'sliding-window') as RuleDraft['algorithm'], limit: n('limit', 100), windowSeconds: n('windowSeconds', 60),
    burst: n('burst', 0), blockSeconds: n('blockSeconds', 0), exemptRoles: list(v.exemptRoles), exemptIps: str(v.exemptIps),
    message: str(v.message), notifyTeam: v.notifyTeam === true,
  };
}

const rulesPath = (org: string) => modulePage(org, 'rate-limit-rules', '&sort=priority&dir=asc');

export function RateLimits({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const rules = useApi<Page>(rulesPath(org.slug));
  const [editing, setEditing] = useState<PortalRecord | 'new' | null>(null);
  if (rules.loading && !rules.data) return <Loading />;
  if (rules.error && !rules.data) return <Problem error={rules.error} retry={rules.reload} />;
  const items = rules.data!.items;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Lower priorities are asked first. A rule in monitor mode counts without blocking anyone."
        actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New rule</Button>}
      />
      <Card title="Rules">
        {items.length === 0 ? <Empty>No rules yet: nothing is limited.</Empty> : (
          <ScrollBox label="Rules">
            <Table size="small" aria-label="Rules">
              <TableHead>
                <TableRow>
                  <TableCell>Priority</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell>Applies to</TableCell>
                  <TableCell>Limit</TableCell>
                  <TableCell>Mode</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{num(r.values.priority) ?? '—'}</TableCell>
                    <TableCell>{str(r.values.name)}{r.values.enabled === false && <> <StatusChip label="Off" /></>}</TableCell>
                    <TableCell>{str(r.values.surface)} · {str(r.values.app) || '*'} · {str(r.values.channel)}</TableCell>
                    <TableCell>{num(r.values.limit)} per {num(r.values.windowSeconds)} s by {KEY_LABELS[str(r.values.keyBy) as RuleDraft['keyBy']] ?? str(r.values.keyBy)}</TableCell>
                    <TableCell>{r.values.mode === 'monitor' ? <StatusChip label="Monitor" tone="info" /> : <StatusChip label="Enforce" tone="warn" />}</TableCell>
                    <TableCell align="right"><Button size="small" color="inherit" onClick={() => setEditing(r)}>Edit</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <Tester />
      <Simulator rules={items} />
      {editing && (
        <RuleDialog
          rule={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            rules.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function RuleDialog({ rule, onClose, onDone }: Readonly<{ rule: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<RuleDraft>(() => (rule ? draftOf(rule) : NEW_RULE));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof RuleDraft>(key: K, value: RuleDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const text = (key: 'name' | 'description' | 'app' | 'operations' | 'paths' | 'exemptIps' | 'message', label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => set(key, e.target.value)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const number = (key: 'priority' | 'limit' | 'windowSeconds' | 'burst' | 'blockSeconds', label: string) => (
    <TextField
      label={label}
      type="number"
      value={Number.isNaN(draft[key]) ? '' : draft[key]}
      onChange={(e) => set(key, e.target.value === '' ? Number.NaN : Number(e.target.value))}
      error={Boolean(errors[key])}
      helperText={errors[key]}
      size="small"
      fullWidth
    />
  );
  const choice = <K extends 'mode' | 'surface' | 'channel' | 'audience' | 'operationType' | 'keyBy' | 'algorithm'>(key: K, label: string, options: Array<[string, string]>) => (
    <TextField select label={label} value={draft[key]} onChange={(e) => set(key, e.target.value as RuleDraft[K])} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth>
      {options.map(([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem>)}
    </TextField>
  );
  return (
    <FormDialog
      title={rule ? `Edit ${str(rule.values.name)}` : 'New rate-limit rule'}
      submitLabel={rule ? 'Save' : 'Create'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(ruleSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (rule) await updateRule(org.slug, rule.id, rule.version, checked.value);
        else await createRule(org.slug, checked.value);
        onDone();
      }}
    >
      {text('name', 'Name')}
      {text('description', 'Description', { multiline: true, minRows: 2 })}
      <Stack direction="row" spacing={2}>
        <FormControlLabel control={<Switch checked={draft.enabled} onChange={(_, v) => set('enabled', v)} />} label="On" />
        <FormControlLabel control={<Switch checked={draft.notifyTeam} onChange={(_, v) => set('notifyTeam', v)} />} label="Notify the team" />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {choice('mode', 'Mode', [['enforce', 'Enforce'], ['monitor', 'Monitor only']])}
        {number('priority', 'Priority')}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {choice('surface', 'Surface', [['all', 'All surfaces'], ...SURFACES.map((s): [string, string] => [s, s])])}
        {text('app', 'App')}
        {choice('channel', 'Channel', [['all', 'All channels'], ...CHANNELS.map((c): [string, string] => [c, c])])}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {choice('audience', 'Audience', [['all', 'Everyone'], ['anonymous', 'Signed out'], ['authenticated', 'Signed in']])}
        {choice('operationType', 'Operation type', [['all', 'All'], ['query', 'Query'], ['mutation', 'Mutation'], ['subscription', 'Subscription']])}
      </Stack>
      {text('operations', 'Operations', { multiline: true, minRows: 2, helperText: errors.operations ?? 'GraphQL operation names, one per line; * wildcards allowed.' })}
      {text('paths', 'Paths', { multiline: true, minRows: 2, helperText: errors.paths ?? 'REST paths, one per line; * wildcards allowed.' })}
      <TextField
        select
        label="Methods"
        value={draft.methods}
        // A multiple select always answers with the list of values.
        onChange={(e) => set('methods', e.target.value as unknown as RuleDraft['methods'])}
        slotProps={{ select: { multiple: true } }}
        helperText="Leave empty for every method."
        size="small"
        fullWidth
      >
        {METHODS.map((m) => <MenuItem key={m} value={m}>{m.toUpperCase()}</MenuItem>)}
      </TextField>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {choice('keyBy', 'Count per', KEYS.map((k): [string, string] => [k, KEY_LABELS[k]]))}
        {choice('algorithm', 'Algorithm', ALGORITHMS.map((a): [string, string] => [a, ALGORITHM_LABELS[a]]))}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        {number('limit', 'Requests')}
        {number('windowSeconds', 'Window (seconds)')}
        {number('burst', 'Burst')}
        {number('blockSeconds', 'Cool-off (seconds)')}
      </Stack>
      {text('exemptIps', 'Exempt addresses', { multiline: true, minRows: 2 })}
      {text('message', 'Message', { helperText: errors.message ?? 'What a blocked caller is told.' })}
    </FormDialog>
  );
}

const OUTCOMES: Record<TestAnswer['outcome'], 'success' | 'info' | 'warning' | 'error'> = {
  off: 'info', 'allow-listed': 'success', 'block-listed': 'error', counted: 'warning', unlimited: 'success',
};

/** Which rules would count one request. */
function Tester() {
  const { org } = usePortal();
  const [req, setReq] = useState({ channel: 'rest', surface: 'website', app: '', operation: '', path: '', method: 'GET', ip: '', userId: '' });
  const [answer, setAnswer] = useState<TestAnswer | null>(null);
  const [error, setError] = useState('');
  const field = (key: keyof typeof req, label: string) => (
    <TextField label={label} value={req[key]} onChange={(e) => setReq((r) => ({ ...r, [key]: e.target.value }))} size="small" />
  );
  const run = async () => {
    setError('');
    try {
      setAnswer(await testRequest(org.slug, { ...req, roles: [] }));
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <Card title="Test a request">
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, mb: 1 }}>
        {field('channel', 'Channel')}
        {field('surface', 'Surface')}
        {field('app', 'App')}
        {field('operation', 'Operation')}
        {field('path', 'Path')}
        {field('method', 'Method')}
        {field('ip', 'IP address')}
        {field('userId', 'User')}
        <Button variant="outlined" color="inherit" onClick={() => void run()}>Test</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {answer && (
        <Stack spacing={1}>
          <Alert severity={OUTCOMES[answer.outcome]}>{answer.message}</Alert>
          {answer.rules.length > 0 && (
            <ScrollBox label="Rule trace">
              <Table size="small" aria-label="Rule trace">
                <TableBody>
                  {answer.rules.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.name}</TableCell>
                      <TableCell>{r.skipped ? <StatusChip label="Skipped" /> : <StatusChip label={r.mode === 'monitor' ? 'Counts (monitor)' : 'Counts'} tone="warn" />}</TableCell>
                      <TableCell>{r.skipped ?? r.key}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </Stack>
      )}
    </Card>
  );
}

/** Requests at chosen times against one rule: which pass and which are refused. */
function Simulator({ rules }: Readonly<{ rules: PortalRecord[] }>) {
  const { org } = usePortal();
  const [ruleId, setRuleId] = useState('');
  const [offsets, setOffsets] = useState('0, 1000, 2000, 3000');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Simulation | null>(null);
  const run = async () => {
    const checked = check(simulateSchema, { offsets });
    if (!ruleId) {
      setError('Pick a rule.');
      return;
    }
    if (!checked.ok) {
      setError(Object.values(checked.errors)[0]);
      return;
    }
    setError('');
    try {
      setResult(await simulateRule(org.slug, { ruleId, offsets: checked.value.offsets }));
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <Card title="Simulate a rule">
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
        <TextField select label="Rule" value={ruleId} onChange={(e) => setRuleId(e.target.value)} size="small" sx={{ minWidth: 220 }}>
          {rules.map((r) => <MenuItem key={r.id} value={r.id}>{str(r.values.name)}</MenuItem>)}
        </TextField>
        <TextField label="Request times (ms after the first)" value={offsets} onChange={(e) => setOffsets(e.target.value)} size="small" sx={{ flexGrow: 1 }} />
        <Button variant="outlined" color="inherit" onClick={() => void run()}>Simulate</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {result && (
        <Stack spacing={1}>
          <Typography variant="body2">{result.allowed} allowed, {result.refused} refused{result.monitor ? ' (monitor mode: nobody is actually blocked)' : ''}.</Typography>
          <ScrollBox label="Simulation">
            <Table size="small" aria-label="Simulation">
              <TableHead>
                <TableRow>
                  <TableCell>At</TableCell>
                  <TableCell>Result</TableCell>
                  <TableCell>Count</TableCell>
                  <TableCell>Retry after</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {result.steps.map((s, i) => (
                  <TableRow key={`${s.at}-${i}`}>
                    <TableCell>{s.at} ms</TableCell>
                    <TableCell>{s.allowed ? <StatusChip label="Allowed" tone="good" /> : <StatusChip label={s.cooling ? 'Cooling off' : 'Refused'} tone="bad" />}</TableCell>
                    <TableCell>{s.count}</TableCell>
                    <TableCell>{s.allowed ? '—' : `${s.retryAfter} s`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        </Stack>
      )}
    </Card>
  );
}

/** Every calling system (surface and app) with its breaches, active blocks and the rules that govern it. */
export function Systems({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<{ systems: System[] }>(systemsPath(org.slug));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const systems = data.data!.systems;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The surfaces and apps that call in, from the rules that name them and the clients they blocked." />
      <Card>
        {systems.length === 0 ? <Empty>No system has a rule of its own or a blocked client yet.</Empty> : (
          <ScrollBox label="Systems">
            <Table size="small" aria-label="Systems">
              <TableHead>
                <TableRow>
                  <TableCell>Surface</TableCell>
                  <TableCell>App</TableCell>
                  <TableCell align="right">Rules</TableCell>
                  <TableCell align="right">Breaches</TableCell>
                  <TableCell align="right">Blocked now</TableCell>
                  <TableCell>Last block</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {systems.map((s) => (
                  <TableRow key={`${s.surface}/${s.app}`}>
                    <TableCell>{s.surface}</TableCell>
                    <TableCell>{s.app}</TableCell>
                    <TableCell align="right">{s.ruleCount}</TableCell>
                    <TableCell align="right">{s.breaches}</TableCell>
                    <TableCell align="right">{s.blocked}</TableCell>
                    <TableCell>{s.lastBlockedAt ? formatDateTime(s.lastBlockedAt) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
    </Stack>
  );
}

/** Clients blocked right now, with a way to lift a block early; the full history below. */
export function BlockedClients({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<Page>(modulePage(org.slug, 'blocked-clients', '&f.status=blocked'));
  const [error, setError] = useState('');
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const items = data.data!.items;
  const lift = async (r: PortalRecord) => {
    setError('');
    try {
      await liftBlock(org.slug, r.id);
    } catch (e) {
      setError(message(e));
    }
    data.reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Lifting a block lets the client in again at once; the rule still counts its next requests." />
      {error && <Alert severity="error">{error}</Alert>}
      <Card title="Blocked now">
        {items.length === 0 ? <Empty>Nobody is blocked.</Empty> : (
          <ScrollBox label="Blocked now">
            <Table size="small" aria-label="Blocked now">
              <TableBody>
                {items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{str(r.values.client)}</TableCell>
                    <TableCell>{str(r.values.surface)} · {str(r.values.app) || '—'}</TableCell>
                    <TableCell>{str(r.values.expiresAt) ? `Until ${formatDateTime(str(r.values.expiresAt))}` : 'Until lifted'}</TableCell>
                    <TableCell><Status value={r.values.status} /></TableCell>
                    <TableCell align="right"><Button size="small" color="inherit" onClick={() => void lift(r)}>Lift</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      <EmbeddedModule module="blocked-clients" title="All blocks" />
    </Stack>
  );
}
