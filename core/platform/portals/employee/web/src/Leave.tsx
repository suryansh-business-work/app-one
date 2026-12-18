/**
 * Leave: my requests with my balances, asking for leave (the days it costs shown as you pick the dates), taking a
 * request back, and, for a manager, the team's leave.
 */
import { Card, check, dates, errorMessage, formatDate, FormDialog, ScrollBox, SectionHeader, useApi, useChoices, useDebounced, usePortal, UrlTabs } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type ReactNode } from 'react';
import type { FieldOption, PortalRecord } from '@dashapp/platform-ui';
import { applyLeave, cancelLeave, decideTeamLeave, mePath, minePath, num, previewLeave, str, teamPath, type LeaveInput, type Me, type Mine, type Preview, type Team } from './api.ts';
import { BalanceTable, daysText, Empty, HALF_DAYS, Loading, NoRecord, Problem, Status } from './common.tsx';
import { leaveSchema, teamDecisionSchema } from './schemas.ts';

/** Pending leave, and approved leave that has not started, can be taken back here; anything else only by HR. */
export const canCancel = (r: PortalRecord, today = dates.todayKey()): boolean =>
  r.values.status === 'pending' || (r.values.status === 'approved' && str(r.values.startDate) > today);

/** "1 Dec 2026 – 3 Dec 2026", with the half day. */
export const leaveRange = (r: PortalRecord): string => {
  const from = str(r.values.startDate);
  const to = str(r.values.endDate);
  const half = HALF_DAYS[str(r.values.halfDay)];
  return `${formatDate(from)}${to && to !== from ? ` – ${formatDate(to)}` : ''}${half ? ` (${half.toLowerCase()})` : ''}`;
};

/** Leave that is on or ahead and still stands, soonest first. */
export const comingUp = (rows: PortalRecord[], today = dates.todayKey()): PortalRecord[] =>
  rows
    .filter((r) => (r.values.status === 'pending' || r.values.status === 'approved') && str(r.values.endDate) >= today)
    .sort((a, b) => str(a.values.startDate).localeCompare(str(b.values.startDate)));

/** A team request that still waits for the manager's answer. */
const waits = (r: PortalRecord) => r.values.status === 'pending' && !str(r.values.managerDecision);

export function Leave({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const kinds = useChoices('leave-requests', 'leaveType');
  const me = useApi<Me>(mePath(org.slug));
  const mine = useApi<Mine>(minePath(org.slug, 'leave-requests'));
  const team = useApi<Team>(me.data && me.data.reports > 0 ? teamPath(org.slug) : null);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState<PortalRecord | null>(null);

  if (me.loading && !me.data) return <Loading />;
  if (me.error && !me.data) return <Problem error={me.error} retry={me.reload} />;
  const data = me.data!;
  const exited = data.profile?.values.status === 'exited';
  const coming = comingUp(mine.data?.items ?? []);
  const reload = () => {
    me.reload();
    mine.reload();
  };

  const myLeave = !data.profile ? (
    <NoRecord />
  ) : (
    <Stack spacing={2}>
      {exited && <Alert severity="info">Your employment has ended, so you cannot ask for leave.</Alert>}
      <Card title="Balances">
        <BalanceTable balances={data.balances?.balances ?? []} />
      </Card>
      {coming.length > 0 && (
        <Card title="Coming up">
          {coming.slice(0, 5).map((r) => (
            <Stack key={r.id} direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', py: 0.5 }}>
              <Typography variant="body2">{`${leaveRange(r)} · ${kinds.label(r.values.leaveType)}`}</Typography>
              <Status value={r.values.status} />
            </Stack>
          ))}
        </Card>
      )}
      <Card title="My requests">
        {mine.error && <Problem error={mine.error} retry={mine.reload} />}
        {mine.loading && !mine.data ? <Loading /> : (
          <RequestTable
            rows={mine.data?.items ?? []}
            empty="You have not asked for leave yet."
            action={(r) => canCancel(r) ? <Button size="small" color="inherit" onClick={() => setCancelling(r)}>Cancel</Button> : null}
          />
        )}
      </Card>
    </Stack>
  );

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Ask for time off; HR decides and the status updates here."
        actions={data.profile && !exited ? <Button variant="contained" color="inherit" onClick={() => setAsking(true)}>Ask for leave</Button> : undefined}
      />
      {data.reports > 0 ? (
        <UrlTabs
          label="Leave"
          items={[
            { value: 'mine', label: 'My leave', content: myLeave },
            { value: 'team', label: 'My team', count: team.data?.leave.filter(waits).length || null, content: <TeamLeave team={team} /> },
          ]}
        />
      ) : myLeave}
      {asking && (
        <ApplyLeaveDialog
          me={data}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            reload();
          }}
        />
      )}
      {cancelling && (
        <FormDialog
          title="Cancel this leave?"
          description={`${kinds.label(cancelling.values.leaveType)}, ${leaveRange(cancelling)}. HR sees it cancelled.`}
          submitLabel="Cancel leave"
          busyLabel="Cancelling…"
          danger
          onClose={() => setCancelling(null)}
          onSubmit={async () => {
            await cancelLeave(org.slug, cancelling.id);
            setCancelling(null);
            reload();
          }}
        >
          <span />
        </FormDialog>
      )}
    </Stack>
  );
}

function RequestTable({ rows, empty, who, action }: Readonly<{ rows: PortalRecord[]; empty: string; who?: boolean; action?: (r: PortalRecord) => ReactNode }>) {
  const kinds = useChoices('leave-requests', 'leaveType');
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ScrollBox label="Leave requests">
      <Table size="small" aria-label="Leave requests">
        <TableHead>
          <TableRow>
            {who && <TableCell>Who</TableCell>}
            <TableCell>Dates</TableCell>
            <TableCell>Type</TableCell>
            <TableCell align="right">Days</TableCell>
            <TableCell>Reason</TableCell>
            <TableCell>Status</TableCell>
            {action && <TableCell />}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              {who && <TableCell>{str(r.values.employeeName) || str(r.values.employee)}</TableCell>}
              <TableCell>{leaveRange(r)}</TableCell>
              <TableCell>{kinds.label(r.values.leaveType)}</TableCell>
              <TableCell align="right">{num(r.values.days) ?? '—'}</TableCell>
              <TableCell>
                {str(r.values.summary)}
                {str(r.values.managerDecision) && (
                  <Typography variant="caption" color="text.secondary" component="div">
                    {`${str(r.values.managerBy)} ${str(r.values.managerDecision)} it${str(r.values.managerNote) ? `: ${str(r.values.managerNote)}` : ''}`}
                  </Typography>
                )}
                {str(r.values.hrNote) && <Typography variant="caption" color="text.secondary" component="div">HR: {str(r.values.hrNote)}</Typography>}
              </TableCell>
              <TableCell><Status value={r.values.status} /></TableCell>
              {action && <TableCell align="right">{action(r)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

function TeamLeave({ team }: Readonly<{ team: { data: Team | null; error: Error | null; loading: boolean; reload: () => void } }>) {
  const [answering, setAnswering] = useState<{ request: PortalRecord; decision: 'approved' | 'declined' } | null>(null);
  if (team.error && !team.data) return <Problem error={team.error} retry={team.reload} />;
  if (!team.data) return <Loading />;
  const data = team.data;
  return (
    <Stack spacing={2}>
      <Card title="People who report to you">
        {data.members.length === 0 ? <Empty>Nobody reports to you.</Empty> : (
          <Typography variant="body2">{data.members.map((m) => [m.name ?? m.email, m.jobTitle].filter(Boolean).join(', ')).join(' · ')}</Typography>
        )}
      </Card>
      <Card title="Their leave">
        <RequestTable
          rows={data.leave}
          who
          empty="Nobody in your team has asked for leave."
          action={(r) => r.values.status === 'pending' ? (
            <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
              {r.values.managerDecision !== 'approved' && <Button size="small" onClick={() => setAnswering({ request: r, decision: 'approved' })}>Approve</Button>}
              {r.values.managerDecision !== 'declined' && <Button size="small" color="inherit" onClick={() => setAnswering({ request: r, decision: 'declined' })}>Decline</Button>}
            </Stack>
          ) : null}
        />
      </Card>
      {answering && (
        <DecisionDialog
          {...answering}
          onClose={() => setAnswering(null)}
          onDone={() => {
            setAnswering(null);
            team.reload();
          }}
        />
      )}
    </Stack>
  );
}

function DecisionDialog({ request, decision, onClose, onDone }: Readonly<{ request: PortalRecord; decision: 'approved' | 'declined'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const yes = decision === 'approved';
  return (
    <FormDialog
      title={yes ? 'Approve this leave?' : 'Decline this leave?'}
      description={`${str(request.values.employeeName) || str(request.values.employee)}, ${leaveRange(request)}. HR sees your answer and has the last word.`}
      submitLabel={yes ? 'Approve leave' : 'Decline leave'}
      busyLabel="Sending…"
      danger={!yes}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(teamDecisionSchema, { decision, note });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await decideTeamLeave(org.slug, request.id, checked.value);
        onDone();
      }}
    >
      <TextField label={yes ? 'Note (optional)' : 'Why'} value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note} size="small" fullWidth multiline minRows={2} />
    </FormDialog>
  );
}

type Draft = LeaveInput;

/** The leave types to offer: HR's active ones, or every kind until HR has set any up. */
function typeOptions(me: Me, kinds: FieldOption[]): Array<{ code: string; name: string; halfDay: boolean }> {
  if (me.leaveTypes.length === 0) return kinds.map((k) => ({ code: k.value, name: k.label, halfDay: true }));
  return me.leaveTypes.map((t) => ({ code: str(t.values.code), name: str(t.values.name), halfDay: t.values.allowHalfDay !== false }));
}

export function ApplyLeaveDialog({ me, onClose, onDone }: Readonly<{ me: Me; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const types = typeOptions(me, useChoices('leave-requests', 'leaveType').offered());
  const today = dates.todayKey();
  const [draft, setDraft] = useState<Draft>({ summary: '', leaveType: types[0]!.code, startDate: today, endDate: today, halfDay: null, handover: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // The select offers only these types, so the chosen one is always among them.
  const type = types.find((t) => t.code === draft.leaveType)!;
  const oneDay = draft.startDate === draft.endDate;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }));

  const dateKey = useDebounced(`${draft.leaveType}|${draft.startDate}|${draft.endDate}|${draft.halfDay ?? ''}`, 250);
  useEffect(() => {
    const [leaveType = '', startDate = '', endDate = '', half = ''] = dateKey.split('|');
    if (!leaveType || !dates.isDay(startDate) || !dates.isDay(endDate) || endDate < startDate) {
      setPreview(null);
      return;
    }
    let live = true;
    previewLeave(org.slug, { leaveType, startDate, endDate, halfDay: half || null })
      .then((p) => {
        if (!live) return;
        setPreview(p);
        setPreviewError(null);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setPreview(null);
        setPreviewError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [dateKey, org.slug]);

  const available = me.balances?.balances.find((b) => b.code === draft.leaveType)?.available;

  return (
    <FormDialog
      title="Ask for leave"
      description={`Leave can start at most ${me.rules.backdateDays} days back. Weekly days off and holidays are not counted.`}
      submitLabel="Send to HR"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(leaveSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await applyLeave(org.slug, checked.value);
        onDone();
      }}
    >
      <TextField select label="Leave type" value={draft.leaveType} onChange={(e) => set('leaveType', e.target.value)} error={Boolean(errors.leaveType)} helperText={errors.leaveType ?? (available === undefined ? undefined : available === null ? 'Unpaid leave' : `${daysText(available)} available`)} size="small" fullWidth>
        {types.map((t) => <MenuItem key={t.code} value={t.code}>{t.name}</MenuItem>)}
      </TextField>
      <Stack direction="row" spacing={1.5}>
        <TextField label="From" type="date" value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} error={Boolean(errors.startDate)} helperText={errors.startDate} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
        <TextField label="To" type="date" value={draft.endDate} onChange={(e) => set('endDate', e.target.value)} error={Boolean(errors.endDate)} helperText={errors.endDate} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
      </Stack>
      {type.halfDay && oneDay && (
        <TextField select label="Half day" value={draft.halfDay ?? ''} onChange={(e) => set('halfDay', e.target.value || null)} error={Boolean(errors.halfDay)} helperText={errors.halfDay} size="small" fullWidth>
          <MenuItem value="">The whole day</MenuItem>
          <MenuItem value="first-half">First half</MenuItem>
          <MenuItem value="second-half">Second half</MenuItem>
        </TextField>
      )}
      {errors.halfDay && !oneDay && <Alert severity="error">{errors.halfDay}</Alert>}
      {preview && (
        <Alert severity={preview.problem ? 'warning' : 'info'} role="status">
          {preview.problem ? `${preview.problem}.` : `This costs ${daysText(preview.days)}.`}
          {!preview.problem && preview.after !== null && ` ${daysText(preview.after)} left after it.`}
          {preview.holidays.length > 0 && ` Holidays inside: ${preview.holidays.map((h) => `${h.name} (${formatDate(h.date)})`).join(', ')}.`}
        </Alert>
      )}
      {previewError && <Alert severity="warning">{previewError}</Alert>}
      <TextField label="Reason" value={draft.summary} onChange={(e) => set('summary', e.target.value)} error={Boolean(errors.summary)} helperText={errors.summary ?? 'A few words, e.g. "Sister\'s wedding in Jaipur".'} size="small" fullWidth />
      <TextField label="Handover notes" value={draft.handover} onChange={(e) => set('handover', e.target.value)} error={Boolean(errors.handover)} helperText={errors.handover} size="small" fullWidth multiline minRows={2} />
    </FormDialog>
  );
}
