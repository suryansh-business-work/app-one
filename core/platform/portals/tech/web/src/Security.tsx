/**
 * Security: sign-in exceptions waiting for a decision, account deletion requests with the days each has left, and
 * database backups against their schedule.
 */
import { Card, check, FormDialog, formatDateTime, KeyValues, ScrollBox, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import type { PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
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
import { useState } from 'react';
import {
  backupSummaryPath, closeDeletion, decideVerification, deletionsPath, pruneBackups, requestDeletion, str, verificationsPath,
  type BackupSummary, type DeletionRow, type Deletions, type Verifications,
} from './api.ts';
import { EmbeddedModule, Empty, Loading, message, Problem, Status } from './common.tsx';
import { completeSchema, decideSchema, deletionRequestSchema, rejectSchema } from './schemas.ts';

// ---- Verification requests ----

export function VerificationRequests({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<Verifications>(verificationsPath(org.slug));
  const [deciding, setDeciding] = useState<{ record: PortalRecord; approve: boolean } | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const { items, canManage: manage, me } = data.data!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="When a sign-in check fails, the person can ask for an exception. Someone else decides it, once." />
      {!manage && <Alert severity="info">Only the organization&apos;s owners and admins decide these requests.</Alert>}
      <Card>
        {items.length === 0 ? <Empty>No one has asked for an exception.</Empty> : (
          <ScrollBox label="Verification requests">
            <Table size="small" aria-label="Verification requests">
              <TableHead>
                <TableRow>
                  <TableCell>Person</TableCell>
                  <TableCell>Why it failed</TableCell>
                  <TableCell>Asked for</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((r) => {
                  const waiting = r.values.exceptionStatus === 'pending';
                  const own = str(r.values.email).toLowerCase() === me.toLowerCase();
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        {str(r.values.email)}
                        <Typography variant="caption" color="text.secondary" component="div">
                          {[str(r.values.location), str(r.values.ip), str(r.values.attemptedAt) && formatDateTime(str(r.values.attemptedAt))].filter(Boolean).join(' · ')}
                        </Typography>
                      </TableCell>
                      <TableCell>{str(r.values.locationError) || '—'}</TableCell>
                      <TableCell>{str(r.values.exceptionReason) || '—'}</TableCell>
                      <TableCell>
                        <Status value={r.values.exceptionStatus} />
                        {str(r.values.decidedBy) && <Typography variant="caption" color="text.secondary" component="div">by {str(r.values.decidedBy)}{str(r.values.decisionNote) && `: ${str(r.values.decisionNote)}`}</Typography>}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {waiting && manage && !own && (
                          <>
                            <Button size="small" color="inherit" onClick={() => setDeciding({ record: r, approve: true })}>Approve</Button>
                            <Button size="small" color="error" onClick={() => setDeciding({ record: r, approve: false })}>Reject</Button>
                          </>
                        )}
                        {waiting && own && <Typography variant="caption" color="text.secondary">Your own request</Typography>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {deciding && (
        <DecideDialog
          record={deciding.record}
          approve={deciding.approve}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            data.reload();
          }}
        />
      )}
    </Stack>
  );
}

function DecideDialog({ record, approve, onClose, onDone }: Readonly<{ record: PortalRecord; approve: boolean; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={approve ? 'Approve the exception' : 'Reject the exception'}
      description={`${str(record.values.email)} asked: ${str(record.values.exceptionReason) || 'no reason given'}`}
      submitLabel={approve ? 'Approve' : 'Reject'}
      danger={!approve}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(decideSchema, { approve, note });
        if (!checked.ok) return { fields: checked.errors };
        await decideVerification(org.slug, record.id, checked.value);
        onDone();
      }}
    >
      <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note ?? 'The person sees this with the decision.'} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}

// ---- Account deletions ----

const left = (d: DeletionRow) => (d.daysRemaining === null ? '—' : d.daysRemaining === 0 ? 'Due now' : `${d.daysRemaining} days`);

export function AccountDeletions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<Deletions>(deletionsPath(org.slug));
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<{ row: DeletionRow; action: 'complete' | 'reject' } | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const { items, retentionDays, canManage: manage } = data.data!;
  const waiting = items.filter((d) => d.values.status === 'pending').length;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={`A request waits ${retentionDays} days before the account is deleted, so the person can change their mind. The wait is set under Settings.`}
        actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Record a request</Button>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
        <Stat label="Waiting" value={waiting} />
        <Stat label="Due now" value={items.filter((d) => d.daysRemaining === 0).length} />
        <Stat label="Retention" value={`${retentionDays} days`} />
      </Box>
      <Card>
        {items.length === 0 ? <Empty>No one has asked for their account to be deleted.</Empty> : (
          <ScrollBox label="Deletion requests">
            <Table size="small" aria-label="Deletion requests">
              <TableHead>
                <TableRow>
                  <TableCell>Person</TableCell>
                  <TableCell>Requested</TableCell>
                  <TableCell>Deletes on</TableCell>
                  <TableCell>Left</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      {str(d.values.email)}
                      {str(d.values.reason) && <Typography variant="caption" color="text.secondary" component="div">{str(d.values.reason)}</Typography>}
                    </TableCell>
                    <TableCell>{str(d.values.requestedAt)}</TableCell>
                    <TableCell>{str(d.values.scheduledDeleteAt) || '—'}</TableCell>
                    <TableCell>{left(d)}</TableCell>
                    <TableCell><Status value={d.values.status} /></TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {manage && d.values.status === 'pending' && (
                        <>
                          <Button size="small" color="inherit" onClick={() => setClosing({ row: d, action: 'complete' })}>Mark deleted</Button>
                          <Button size="small" color="error" onClick={() => setClosing({ row: d, action: 'reject' })}>Reject</Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {adding && <NewDeletion onClose={() => setAdding(false)} onDone={() => { setAdding(false); data.reload(); }} />}
      {closing && (
        <CloseDeletion
          row={closing.row}
          action={closing.action}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            data.reload();
          }}
        />
      )}
    </Stack>
  );
}

function NewDeletion({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ email: '', name: '', reason: '', channel: 'app' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  return (
    <FormDialog
      title="Record a deletion request"
      submitLabel="Record"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(deletionRequestSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        await requestDeletion(org.slug, checked.value);
        onDone();
      }}
    >
      {field('email', 'Email')}
      {field('name', 'Name')}
      <TextField select label="Asked through" value={draft.channel} onChange={(e) => setDraft((d) => ({ ...d, channel: e.target.value }))} size="small" fullWidth>
        <MenuItem value="app">App</MenuItem>
        <MenuItem value="website">Website</MenuItem>
        <MenuItem value="email">Email</MenuItem>
        <MenuItem value="support">Support</MenuItem>
      </TextField>
      {field('reason', 'Reason', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}

function CloseDeletion({ row, action, onClose, onDone }: Readonly<{ row: DeletionRow; action: 'complete' | 'reject'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [note, setNote] = useState('');
  const [purgeLog, setPurgeLog] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reject = action === 'reject';
  return (
    <FormDialog
      title={reject ? 'Reject the request' : 'Mark the account deleted'}
      description={str(row.values.email)}
      submitLabel={reject ? 'Reject' : 'Mark deleted'}
      danger={reject}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = reject ? check(rejectSchema, { note }) : check(completeSchema, { note, purgeLog });
        if (!checked.ok) return { fields: checked.errors };
        await closeDeletion(org.slug, row.id, action, checked.value);
        onDone();
      }}
    >
      <TextField label={reject ? 'Why it is rejected' : 'Note'} value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} size="small" fullWidth />
      {!reject && <TextField label="What was removed" value={purgeLog} onChange={(e) => setPurgeLog(e.target.value)} error={Boolean(errors.purgeLog)} helperText={errors.purgeLog} multiline minRows={3} size="small" fullWidth />}
    </FormDialog>
  );
}

// ---- Backups ----

export function Backups({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<BackupSummary>(backupSummaryPath(org.slug));
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const s = data.data!;
  const when = (v: string | null) => (v ? formatDateTime(v) : '—');
  const prune = async () => {
    try {
      const r = await pruneBackups(org.slug);
      setNotice({ tone: 'success', text: `${r.expired} old scheduled backups marked expired.` });
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    }
    data.reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Scheduled backups beyond the newest ones you keep are marked expired; manual and uploaded backups are never touched."
        actions={s.canManage && <Button color="inherit" variant="outlined" disabled={s.toExpire === 0} onClick={() => void prune()}>Expire old backups</Button>}
      />
      {notice && <Alert severity={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {s.enabled && s.due && <Alert severity="warning">A scheduled backup is owed: none has run since {when(s.lastDueAt)}.</Alert>}
      <Card title="Schedule">
        {s.enabled ? (
          <KeyValues items={[['Last scheduled run', when(s.lastRunAt)], ['Next run', when(s.nextRunAt)], ['Keeps', `${s.keepLast} scheduled backups`], ['Waiting to expire', String(s.toExpire)]]} />
        ) : <Empty>Scheduled backups are off. Turn them on under Settings.</Empty>}
      </Card>
      <EmbeddedModule module="backups" />
    </Stack>
  );
}
