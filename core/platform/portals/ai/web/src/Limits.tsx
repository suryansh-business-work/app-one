import { Card, check, FormDialog, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import LinearProgress from '@mui/material/LinearProgress';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  askForMore, blockLimit, giveExtra, limitsPath, myLimitPath, resetLimit, setLimit, str,
  type Allowance, type LimitsOverview, type MyLimit, type Scope,
} from './api.ts';
import { CHANNELS, count, Empty, Figures, Loading, Problem, StateChip, usd, useIsAdmin, when } from './common.tsx';
import { extraSchema, limitSchema, requestSchema, targetSchema, toNumber, type ExtraForm, type LimitForm, type RequestForm } from './schemas.ts';

const nameOf = (a: Pick<Allowance, 'scope' | 'key'>) => (a.scope === 'channel' ? CHANNELS[a.key] ?? a.key : a.key);
const limitText = (a: Allowance) =>
  a.limitUsd === null && a.limitTokens === null ? 'No limit'
    : [a.limitUsd !== null ? usd(a.limitUsd) : null, a.limitTokens !== null ? `${count(a.limitTokens)} tokens` : null].filter(Boolean).join(' / ');

/** How much of an allowance is used, as a bar and in words. */
function Usage({ a }: Readonly<{ a: Allowance }>) {
  return (
    <Box sx={{ minWidth: 140 }}>
      <Typography variant="body2">{`${usd(a.usedUsd)} of ${limitText(a)}`}</Typography>
      {a.state !== 'unlimited' && <LinearProgress variant="determinate" value={Math.min(100, a.percent)} color={a.percent >= 100 ? 'error' : a.percent >= 80 ? 'warning' : 'primary'} aria-label={`${a.percent}% used`} />}
    </Box>
  );
}

/** Ask an admin for more AI usage: an amount and what it is for. */
export function RequestDialog({ onDone, onClose }: Readonly<{ onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState<RequestForm>({ amountUsd: '', reason: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Ask for more AI usage"
      description="An admin sees your request with what you used so far, and answers it."
      submitLabel="Send request"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(requestSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        await askForMore(org.slug, { amountUsd: Number(c.value.amountUsd), reason: c.value.reason });
        onDone();
      }}
    >
      <TextField label="Extra USD" value={form.amountUsd} onChange={(e) => setForm({ ...form, amountUsd: e.target.value })} error={!!errors.amountUsd} helperText={errors.amountUsd} inputMode="decimal" required />
      <TextField label="What it is for" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} error={!!errors.reason} helperText={errors.reason ?? '10 to 500 characters'} multiline minRows={3} required />
    </FormDialog>
  );
}

/** The signed-in person's own allowance this period, and asking for more. */
export function MyAllowance() {
  const { org } = usePortal();
  const { data, error, reload } = useApi<MyLimit>(myLimitPath(org.slug));
  const [asking, setAsking] = useState(false);
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const waiting = data.requests.some((r) => r.values.status === 'pending');
  const latest = data.requests.at(-1);
  return (
    <Card
      title="Your AI usage"
      action={<Button size="small" variant="outlined" color="inherit" disabled={waiting} onClick={() => setAsking(true)}>Ask for more</Button>}
    >
      <Stack spacing={1}>
        {!data.enabled && <Alert severity="info">Limits are switched off: nobody is stopped.</Alert>}
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Usage a={data.allowance} />
          <StateChip state={data.allowance.state} />
        </Stack>
        <Typography variant="caption" color="text.secondary">{`Starts again ${when(data.resetsAt)}.`}</Typography>
        {waiting && <Alert severity="info">You already have a request waiting for an answer.</Alert>}
        {!waiting && latest?.values.status === 'rejected' && <Alert severity="warning">{`Your last request was declined: ${str(latest.values.decisionNote) || 'no reason given'}`}</Alert>}
      </Stack>
      {asking && <RequestDialog onClose={() => setAsking(false)} onDone={() => { setAsking(false); reload(); }} />}
    </Card>
  );
}

type Action = 'set' | 'extra' | 'block' | 'reset';
type Open = { action: Action; row: Allowance | null };

/** Set a limit (new target, or a row), give extra, switch off and on, or go back to the default. */
function ActionDialog({ open, onDone, onClose }: Readonly<{ open: Open; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const row = open.row;
  const [target, setTarget] = useState<{ scope: Scope; target: string }>({ scope: row?.scope ?? 'person', target: row?.key ?? '' });
  const [limit, setLimitForm] = useState<LimitForm>({
    limitUsd: row?.custom && row.limitUsd !== null ? String(row.limitUsd - row.bonusUsd) : '',
    limitTokens: row?.custom && row.limitTokens !== null ? String(row.limitTokens) : '',
    unlimited: row?.state === 'unlimited' && row.custom,
    note: row?.note ?? '',
  });
  const [extra, setExtra] = useState<ExtraForm>({ amountUsd: '', note: '' });
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const who = row ? nameOf(row) : '';
  const base = () => {
    const c = check(targetSchema, target);
    return c;
  };

  const titles: Record<Action, string> = {
    set: row ? `Limit for ${who}` : 'Set a limit',
    extra: `Give ${who} extra this period`,
    block: row?.state === 'blocked' ? `Switch AI back on for ${who}?` : `Switch off AI for ${who}?`,
    reset: `Back to the default for ${who}?`,
  };
  const submit = async () => {
    const t = base();
    if (!t.ok) {
      setErrors(t.errors);
      return;
    }
    const body = { scope: t.value.scope, target: t.value.target };
    if (open.action === 'set') {
      const c = check(limitSchema, limit);
      setErrors(c.errors);
      if (!c.ok) return;
      await setLimit(org.slug, { ...body, limitUsd: c.value.unlimited ? null : toNumber(c.value.limitUsd), limitTokens: c.value.unlimited ? null : toNumber(c.value.limitTokens), unlimited: c.value.unlimited, note: c.value.note });
    } else if (open.action === 'extra') {
      const c = check(extraSchema, extra);
      setErrors(c.errors);
      if (!c.ok) return;
      await giveExtra(org.slug, { ...body, amountUsd: Number(c.value.amountUsd), note: c.value.note });
    } else if (open.action === 'block') {
      await blockLimit(org.slug, { ...body, blocked: row?.state !== 'blocked', note });
    } else {
      await resetLimit(org.slug, body);
    }
    onDone();
  };

  return (
    <FormDialog
      title={titles[open.action]}
      submitLabel={open.action === 'block' ? (row?.state === 'blocked' ? 'Switch on' : 'Switch off') : open.action === 'reset' ? 'Use the default' : 'Save'}
      danger={open.action === 'block' && row?.state !== 'blocked'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={submit}
    >
      {!row && (
        <Stack direction="row" sx={{ gap: 1 }}>
          <TextField select label="For" value={target.scope} onChange={(e) => setTarget({ scope: e.target.value as Scope, target: '' })} sx={{ minWidth: 140 }}>
            <MenuItem value="person">A person</MenuItem>
            <MenuItem value="channel">A channel</MenuItem>
            <MenuItem value="app">An app</MenuItem>
          </TextField>
          {target.scope === 'channel' ? (
            <TextField select label="Channel" value={target.target} onChange={(e) => setTarget({ ...target, target: e.target.value })} error={!!errors.target} helperText={errors.target} sx={{ flexGrow: 1 }}>
              {Object.entries(CHANNELS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
          ) : (
            <TextField label={target.scope === 'person' ? 'Email' : 'App or portal id'} value={target.target} onChange={(e) => setTarget({ ...target, target: e.target.value })} error={!!errors.target} helperText={errors.target} sx={{ flexGrow: 1 }} />
          )}
        </Stack>
      )}
      {open.action === 'set' && (
        <>
          <FormControlLabel control={<Switch checked={limit.unlimited} onChange={(e) => setLimitForm({ ...limit, unlimited: e.target.checked })} />} label="No limit" />
          {!limit.unlimited && (
            <>
              <TextField label="USD per period" value={limit.limitUsd} onChange={(e) => setLimitForm({ ...limit, limitUsd: e.target.value })} error={!!errors.limitUsd} helperText={errors.limitUsd ?? 'Empty follows the default.'} inputMode="decimal" />
              <TextField label="Tokens per period" value={limit.limitTokens} onChange={(e) => setLimitForm({ ...limit, limitTokens: e.target.value })} error={!!errors.limitTokens} helperText={errors.limitTokens ?? 'Empty: no token limit.'} inputMode="numeric" />
            </>
          )}
          <TextField label="Note" value={limit.note} onChange={(e) => setLimitForm({ ...limit, note: e.target.value })} error={!!errors.note} helperText={errors.note} />
        </>
      )}
      {open.action === 'extra' && (
        <>
          <Typography variant="body2" color="text.secondary">Extra counts for this period only, on top of the limit.</Typography>
          <TextField label="Extra USD" value={extra.amountUsd} onChange={(e) => setExtra({ ...extra, amountUsd: e.target.value })} error={!!errors.amountUsd} helperText={errors.amountUsd} inputMode="decimal" required />
          <TextField label="Note" value={extra.note} onChange={(e) => setExtra({ ...extra, note: e.target.value })} error={!!errors.note} helperText={errors.note} />
        </>
      )}
      {open.action === 'block' && (
        <>
          <Typography variant="body2" color="text.secondary">
            {row?.state === 'blocked' ? 'Calls run again, within the limit.' : 'Every call is refused until it is switched on again, whatever is left of the limit.'}
          </Typography>
          <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      )}
      {open.action === 'reset' && <Typography variant="body2" color="text.secondary">The custom limit and this period&apos;s extra go. A switch-off stays until it is lifted.</Typography>}
    </FormDialog>
  );
}

function RowActions({ row, own, onPick }: Readonly<{ row: Allowance; own: boolean; onPick: (a: Action) => void }>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pick = (a: Action) => { setAnchor(null); onPick(a); };
  if (own) return <Typography variant="caption" color="text.secondary">Your own</Typography>;
  return (
    <>
      <Button size="small" color="inherit" onClick={(e) => setAnchor(e.currentTarget)} aria-label={`Change ${nameOf(row)}`}>Change</Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem onClick={() => pick('set')}>Set limit</MenuItem>
        <MenuItem onClick={() => pick('extra')} disabled={row.limitUsd === null}>Give extra this period</MenuItem>
        <MenuItem onClick={() => pick('block')}>{row.state === 'blocked' ? 'Switch AI on' : 'Switch AI off'}</MenuItem>
        <MenuItem onClick={() => pick('reset')} disabled={!row.custom && row.bonusUsd === 0}>Back to the default</MenuItem>
      </Menu>
    </>
  );
}

function AllowanceTable({ rows, label, first, me, platformAdmin, onPick }: Readonly<{ rows: Allowance[]; label: string; first: string; me: string; platformAdmin: boolean; onPick: (row: Allowance, a: Action) => void }>) {
  if (rows.length === 0) return <Empty>Nobody has used AI in this period yet.</Empty>;
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" aria-label={label}>
        <TableHead>
          <TableRow>
            <TableCell>{first}</TableCell><TableCell>Used</TableCell><TableCell>State</TableCell>
            <TableCell align="right">Calls</TableCell><TableCell align="right">Stopped</TableCell><TableCell>Last call</TableCell><TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.scope}:${r.key}`}>
              <TableCell>
                {nameOf(r)}
                {r.note && <Typography variant="caption" color="text.secondary" component="div">{r.note}</Typography>}
              </TableCell>
              <TableCell><Usage a={r} /></TableCell>
              <TableCell><StateChip state={r.state} /></TableCell>
              <TableCell align="right">{count(r.calls)}</TableCell>
              <TableCell align="right">{count(r.blockedCalls)}</TableCell>
              <TableCell>{when(r.lastAt)}</TableCell>
              <TableCell align="right">
                <RowActions row={r} own={r.scope === 'person' && r.key === me.toLowerCase() && !platformAdmin} onPick={(a) => onPick(r, a)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

/** Usage and limits: the period's allowances for people, channels and apps, with every change an admin can make; every member sees their own. */
export function Limits({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const admin = useIsAdmin();
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState<Open | null>(null);
  const { data, error, reload } = useApi<LimitsOverview>(admin ? limitsPath(org.slug) : null);
  const pick = (row: Allowance | null, action: Action) => setOpen({ action, row });

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Each person, channel and app has an allowance per period. The first one used up stops the next call."
        actions={admin && <Button variant="contained" size="small" onClick={() => pick(null, 'set')}>Set a limit</Button>}
      />
      <MyAllowance />
      {admin && (error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {!data.settings.enabled && <Alert severity="info">Limits are switched off in Settings: usage is counted but nobody is stopped.</Alert>}
          <Figures>
            <Stat label="This period" value={data.period} hint={`Starts again ${when(data.resetsAt)}`} />
            <Stat label="Spent" value={usd(data.totals.costUsd)} hint={`${count(data.totals.calls)} calls`} />
            <Stat label="Nearly used" value={count(data.counts.near)} />
            <Stat label="Used up" value={count(data.counts.reached)} />
            <Stat label="Switched off" value={count(data.counts.blocked)} />
            <Stat label="Requests waiting" value={count(data.pendingRequests)} />
            <Stat label="Own subscriptions" value={usd(data.subscriptions.costUsd)} hint="Counted, never limited" />
          </Figures>
          <Card>
            <Tabs value={tab} onChange={(_, v: number) => setTab(v)} aria-label="Allowances">
              <Tab label={`People (${data.people.length})`} />
              <Tab label="Channels" />
              <Tab label={`Apps (${data.apps.length})`} />
            </Tabs>
            <Box sx={{ pt: 1 }}>
              {tab === 0 && <AllowanceTable rows={data.people} label="People" first="Person" me={session.user.email} platformAdmin={session.user.admin} onPick={pick} />}
              {tab === 1 && <AllowanceTable rows={data.channels} label="Channels" first="Channel" me={session.user.email} platformAdmin={session.user.admin} onPick={pick} />}
              {tab === 2 && <AllowanceTable rows={data.apps} label="Apps" first="App" me={session.user.email} platformAdmin={session.user.admin} onPick={pick} />}
            </Box>
          </Card>
        </>
      ))}
      {open && <ActionDialog open={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </Stack>
  );
}
