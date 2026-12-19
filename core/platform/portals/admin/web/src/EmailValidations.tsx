/**
 * Email validations: check an address (syntax, mail server, mailbox, throwaway and role addresses), see how checks
 * went over the last days and by portal, and read the log of every check with what each test found.
 */
import { Card, check, formatDateTime, FormDialog, KeyValues, ScrollBox, SectionHeader, Stat, StatusChip, useApi, useDebounced, usePortal, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { bool, CHECK_LABELS, checkEmail, logPath, revalidate, statsPath, str, type Check, type EmailStats, type LogPage, type Validation } from './api.ts';
import { Empty, Loading, Problem, text, useManager } from './common.tsx';
import { usePortalNames } from './people.tsx';
import { emailSchema } from './schemas.ts';

const VERDICT: Record<string, { label: string; tone: Tone }> = {
  valid: { label: 'Valid', tone: 'good' },
  risky: { label: 'Risky', tone: 'warn' },
  invalid: { label: 'Invalid', tone: 'bad' },
};
export function Verdict({ value }: Readonly<{ value: unknown }>) {
  const v = VERDICT[str(value)];
  return v ? <StatusChip label={v.label} tone={v.tone} /> : <StatusChip label={str(value) || '—'} />;
}

/** Each test's outcome from a stored check; null when a test it depends on failed, so it did not run. */
export function checksOf(v: PortalRecord['values']): Check[] {
  const syntax = bool(v.validSyntax);
  const server = syntax && bool(v.acceptsMail);
  const smtp = server && bool(v.smtpConnected);
  const when = (ran: boolean, passed: boolean) => (ran ? passed : null);
  const outcomes: Array<[string, boolean | null]> = [
    ['syntax', syntax],
    ['mail-server', when(syntax, bool(v.acceptsMail))],
    ['smtp-connection', when(server, bool(v.smtpConnected))],
    ['mailbox-exists', when(smtp, bool(v.deliverable))],
    ['mailbox-enabled', when(smtp, !bool(v.disabled))],
    ['inbox-has-space', when(smtp, !bool(v.fullInbox))],
    ['not-catch-all', when(smtp, !bool(v.catchAll))],
    ['not-disposable', when(syntax, !bool(v.disposable))],
    ['not-role-account', when(syntax, !bool(v.roleAccount))],
  ];
  return outcomes.map(([key, passed]) => ({ key, passed }));
}

/** Share of a total as a whole percent; 0 of 0 is 0. */
export const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** "12 more than before", next to the period of the same length just before. */
export function moved(now: number, before: number): string {
  if (now === before) return 'Same as the period before';
  return `${Math.abs(now - before)} ${now > before ? 'more' : 'fewer'} than the period before`;
}

export function EmailValidations({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [view, setView] = useState<'dashboard' | 'log'>('dashboard');
  const [checking, setChecking] = useState(false);
  const [shown, setShown] = useState<{ record: PortalRecord; checks: Check[] } | null>(null);
  const [tick, setTick] = useState(0);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Check whether an address can receive mail before you write to it, and see how past checks went."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setChecking(true)}>Check an email</Button>}
      />
      <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v: 'dashboard' | 'log' | null) => v && setView(v)} aria-label="View">
        <ToggleButton value="dashboard">Dashboard</ToggleButton>
        <ToggleButton value="log">Log</ToggleButton>
      </ToggleButtonGroup>
      {view === 'dashboard' ? <Dashboard key={tick} /> : <Log key={tick} onOpen={(record) => setShown({ record, checks: checksOf(record.values) })} />}
      {checking && (
        <CheckDialog
          onClose={() => setChecking(false)}
          onDone={(v) => {
            setChecking(false);
            setShown(v);
            setTick((t) => t + 1);
          }}
        />
      )}
      {shown && (
        <ResultDialog
          result={shown}
          canRecheck={manager}
          onClose={() => setShown(null)}
          onDone={(v) => {
            setShown(v);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Stack>
  );
}

function Dashboard() {
  const { org } = usePortal();
  const names = usePortalNames();
  const [days, setDays] = useState(30);
  const stats = useApi<EmailStats>(statsPath(org.slug, days));
  if (stats.loading && !stats.data) return <Loading />;
  if (stats.error && !stats.data) return <Problem error={stats.error} retry={stats.reload} />;
  const s = stats.data;
  if (!s) return null;
  const was = s.previous;
  const share = (key: 'valid' | 'risky' | 'invalid') => `${percent(s.verdicts[key], s.total)}%, was ${percent(was.verdicts[key], was.total)}%`;
  const peak = Math.max(1, ...s.days.map((_, i) => s.trend.valid[i]! + s.trend.risky[i]! + s.trend.invalid[i]!));

  return (
    <Stack spacing={2}>
      <TextField select label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} size="small" sx={{ width: 200 }}>
        <MenuItem value={7}>Last 7 days</MenuItem>
        <MenuItem value={30}>Last 30 days</MenuItem>
        <MenuItem value={90}>Last 90 days</MenuItem>
      </TextField>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(5, 1fr)' } }}>
        <Stat label="Checks" value={s.total} hint={moved(s.total, was.total)} />
        <Stat label="Addresses" value={s.unique} hint={moved(s.unique, was.unique)} />
        <Stat label="Valid" value={s.verdicts.valid} hint={share('valid')} />
        <Stat label="Risky" value={s.verdicts.risky} hint={share('risky')} />
        <Stat label="Invalid" value={s.verdicts.invalid} hint={share('invalid')} />
      </Box>
      {s.total === 0 ? <Card><Empty>No checks in this period.</Empty></Card> : (
        <>
          <Card title="Checks per day">
            <Box role="img" aria-label={`Checks per day from ${s.from} to ${s.to}`} sx={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: 120 }}>
              {s.days.map((d, i) => {
                const parts: Array<[number, string]> = [[s.trend.invalid[i]!, 'error.main'], [s.trend.risky[i]!, 'warning.main'], [s.trend.valid[i]!, 'success.main']];
                return (
                  <Box key={d} title={`${d}: ${parts.reduce((n, [c]) => n + c, 0)}`} sx={{ flex: 1, display: 'flex', flexDirection: 'column-reverse', height: '100%' }}>
                    {parts.map(([count, color]) => count > 0 && <Box key={color} sx={{ height: `${(count / peak) * 100}%`, bgcolor: color }} />)}
                  </Box>
                );
              })}
            </Box>
          </Card>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
            <Box sx={{ flex: 1 }}>
              <Card title="By portal">
                <ScrollBox label="By portal">
                  <Table size="small" aria-label="By portal">
                    <TableHead>
                      <TableRow>
                        <TableCell>Portal</TableCell>
                        <TableCell align="right">Valid</TableCell>
                        <TableCell align="right">Risky</TableCell>
                        <TableCell align="right">Invalid</TableCell>
                        <TableCell align="right">Total</TableCell>
                        <TableCell align="right">Valid share</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {s.portals.map((p) => (
                        <TableRow key={p.portal}>
                          <TableCell>{names([p.portal])}</TableCell>
                          <TableCell align="right">{p.valid}</TableCell>
                          <TableCell align="right">{p.risky}</TableCell>
                          <TableCell align="right">{p.invalid}</TableCell>
                          <TableCell align="right">{p.total}</TableCell>
                          <TableCell align="right">{percent(p.valid, p.total)}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              </Card>
            </Box>
            <Box sx={{ flex: 1 }}>
              <Card title="Tests that failed">
                <KeyValues columns={1} items={s.failing.map((f) => [CHECK_LABELS[f.key] ?? f.key, String(f.count)])} />
              </Card>
            </Box>
          </Stack>
        </>
      )}
    </Stack>
  );
}

const PAGE = 25;
const NO_FILTER = { q: '', verdict: '', mode: '', portal: '', from: '', to: '' };
const MODES: Record<string, string> = { single: 'One by one', bulk: 'From a list' };

function Log({ onOpen }: Readonly<{ onOpen: (r: PortalRecord) => void }>) {
  const { org } = usePortal();
  const names = usePortalNames();
  const [filter, setFilter] = useState(NO_FILTER);
  const q = useDebounced(filter.q, 300);
  const [page, setPage] = useState(1);
  const list = useApi<LogPage>(logPath(org.slug, { ...filter, q }, page, PAGE));
  const set = (key: keyof typeof NO_FILTER) => text((value) => {
    setFilter((f) => ({ ...f, [key]: value }));
    setPage(1);
  });
  const choice = (key: 'verdict' | 'mode' | 'portal', label: string, options: Array<[string, string]>) => (
    <TextField select label={label} value={filter[key]} onChange={set(key)} size="small" sx={{ minWidth: 130 }}>
      <MenuItem value="">Any</MenuItem>
      {options.map(([value, name]) => <MenuItem key={value} value={value}>{name}</MenuItem>)}
    </TextField>
  );
  const day = (key: 'from' | 'to', label: string) => (
    <TextField type="date" label={label} value={filter[key]} onChange={set(key)} size="small" slotProps={{ inputLabel: { shrink: true } }} />
  );
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  return (
    <Card>
      <Stack direction="row" useFlexGap spacing={1} sx={{ mb: 1, flexWrap: 'wrap' }}>
        <TextField label="Search" value={filter.q} onChange={set('q')} size="small" />
        {choice('verdict', 'Verdict', Object.entries(VERDICT).map(([value, v]) => [value, v.label]))}
        {choice('mode', 'How', Object.entries(MODES))}
        {choice('portal', 'Portal', (list.data?.portals ?? []).map((p) => [p, names([p])]))}
        {day('from', 'From')}
        {day('to', 'To')}
      </Stack>
      {list.loading && !list.data ? <Loading /> : list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : items.length === 0 ? <Empty>No checks match.</Empty> : (
        <>
          <ScrollBox label="Checks">
            <Table size="small" aria-label="Checks">
              <TableHead>
                <TableRow>
                  <TableCell>Email</TableCell>
                  <TableCell>Verdict</TableCell>
                  <TableCell>Portal</TableCell>
                  <TableCell>Checked by</TableCell>
                  <TableCell>When</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell><Link component="button" type="button" underline="hover" onClick={() => onOpen(r)}>{str(r.values.email)}</Link></TableCell>
                    <TableCell><Verdict value={r.values.verdict} /></TableCell>
                    <TableCell>{names([str(r.values.portal)]) || '—'}</TableCell>
                    <TableCell>{str(r.values.checkedBy) || r.createdBy}</TableCell>
                    <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
          <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
            <Typography variant="caption" color="text.secondary">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total}</Typography>
            <Button size="small" color="inherit" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="small" color="inherit" disabled={page * PAGE >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </Stack>
        </>
      )}
    </Card>
  );
}

export function CheckDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (v: Validation) => void }>) {
  const { org } = usePortal();
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Check an email"
      description="Looks up the domain's mail server and asks it about the mailbox, without sending anything."
      submitLabel="Check"
      busyLabel="Checking…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(emailSchema, { email });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        onDone(await checkEmail(org.slug, checked.value.email));
      }}
    >
      <TextField label="Email" value={email} onChange={text(setEmail)} error={Boolean(errors.email)} helperText={errors.email} size="small" fullWidth autoFocus />
    </FormDialog>
  );
}

function ResultDialog({ result, canRecheck, onClose, onDone }: Readonly<{ result: { record: PortalRecord; checks: Check[] }; canRecheck: boolean; onClose: () => void; onDone: (v: Validation) => void }>) {
  const { org } = usePortal();
  const v = result.record.values;
  return (
    <FormDialog
      title={str(v.email)}
      submitLabel={canRecheck ? 'Check again' : 'Close'}
      busyLabel="Checking…"
      onClose={onClose}
      onSubmit={async () => {
        if (!canRecheck) return onClose();
        onDone(await revalidate(org.slug, result.record.id));
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Verdict value={v.verdict} />
        <Typography variant="caption" color="text.secondary">{formatDateTime(result.record.createdAt)}</Typography>
      </Stack>
      {str(v.suggestion) && <Alert severity="info">Did you mean {str(v.suggestion)}?</Alert>}
      <ScrollBox label="Tests">
        <Table size="small" aria-label="Tests">
          <TableBody>
            {result.checks.map((c) => (
              <TableRow key={c.key}>
                <TableCell>{CHECK_LABELS[c.key] ?? c.key}</TableCell>
                <TableCell align="right">
                  {c.passed === null ? <StatusChip label="Not run" /> : c.passed ? <StatusChip label="Passed" tone="good" /> : <StatusChip label="Failed" tone="bad" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </FormDialog>
  );
}
