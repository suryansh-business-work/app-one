/** Security: sign-in exceptions waiting for a decision, and database backups against their schedule. */
import { Card, check, FormDialog, formatDateTime, KeyValues, ScrollBox, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import type { PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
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
  backupSummaryPath, decideVerification, pruneBackups, str, verificationsPath,
  type BackupSummary, type Verifications,
} from './api.ts';
import { EmbeddedModule, Empty, Loading, message, Problem, Status } from './common.tsx';
import { decideSchema } from './schemas.ts';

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
      <SectionHeader title={title} description="When a sign-in check fails, the person can ask for an exception. Someone else decides it, once; it counts for the hours set under Settings." />
      {!manage && <Alert severity="info">Here are your own requests. Only the organization&apos;s owners and admins decide them.</Alert>}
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
                  <TableCell align="right">Change</TableCell>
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
                        <Status value={r.over ? 'over' : r.values.exceptionStatus} />
                        {str(r.values.validUntil) && <Typography variant="caption" color="text.secondary" component="div">until {formatDateTime(str(r.values.validUntil))}</Typography>}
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
