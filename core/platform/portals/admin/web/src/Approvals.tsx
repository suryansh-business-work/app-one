/**
 * Approvals: requests from every portal waiting for an owner or admin. Open one to read its details and approve or
 * deny it; a denial needs a reason. Nobody decides their own request, and a request is decided once.
 */
import { Card, check, fileUrl, formatDate, formatDateTime, FormDialog, KeyValues, listQuery, moduleApi, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';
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
import { decideApproval, details, files, str, type Decision, type Page } from './api.ts';
import { Empty, Loading, Problem, ReadOnly, text, useManager } from './common.tsx';
import { decisionSchema } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  denied: { label: 'Denied', tone: 'bad' },
};
export const TYPES: Record<string, string> = {
  access: 'Access', purchase: 'Purchase', expense: 'Expense', change: 'Change', document: 'Document', other: 'Other',
};

function Status({ value }: Readonly<{ value: unknown }>) {
  const s = STATUS[str(value) || 'pending'];
  return s ? <StatusChip label={s.label} tone={s.tone} /> : <StatusChip label={str(value)} />;
}

export function Approvals({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [status, setStatus] = useState('pending');
  const query = listQuery({ filters: status === 'all' ? {} : { status }, sort: { field: 'createdAt', dir: 'desc' }, page: 1, pageSize: 100 });
  const list = useApi<Page>(withQuery(moduleApi(org.slug, 'approvals'), query));
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const items = list.data?.items ?? [];

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Requests from every portal that need an owner or admin to say yes or no." />
      {!manager && <ReadOnly />}
      <ToggleButtonGroup exclusive size="small" value={status} onChange={(_, v: string | null) => v && setStatus(v)} aria-label="Show">
        <ToggleButton value="pending">Pending</ToggleButton>
        <ToggleButton value="approved">Approved</ToggleButton>
        <ToggleButton value="denied">Denied</ToggleButton>
        <ToggleButton value="all">All</ToggleButton>
      </ToggleButtonGroup>
      <Card>
        {list.loading && !list.data ? <Loading /> : list.error && !list.data ? <Problem error={list.error} retry={list.reload} /> : items.length === 0 ? (
          <Empty>{status === 'pending' ? 'Nothing is waiting for a decision.' : 'No requests here.'}</Empty>
        ) : (
          <Table size="small" aria-label="Requests">
            <TableHead>
              <TableRow>
                <TableCell>Request</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>From</TableCell>
                <TableCell>Asked</TableCell>
                <TableCell>Due</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => (
                <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(r)}>
                  <TableCell>
                    <Link component="button" type="button" underline="hover" onClick={() => setOpen(r)}>{str(r.values.title)}</Link>
                    {str(r.values.sourcePortal) && <Typography variant="caption" color="text.secondary" component="div">{str(r.values.sourcePortal)}</Typography>}
                  </TableCell>
                  <TableCell>{TYPES[str(r.values.type)] ?? str(r.values.type)}</TableCell>
                  <TableCell>{str(r.values.requestedBy) || r.createdBy}</TableCell>
                  <TableCell>{formatDate(r.createdAt.slice(0, 10))}</TableCell>
                  <TableCell>{str(r.values.dueDate) ? formatDate(str(r.values.dueDate)) : '—'}</TableCell>
                  <TableCell><Status value={r.values.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {open && (
        <ReviewDialog
          approval={open}
          canDecide={manager}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            list.reload();
          }}
        />
      )}
    </Stack>
  );
}

export function ReviewDialog({ approval, canDecide, onClose, onDone }: Readonly<{ approval: PortalRecord; canDecide: boolean; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const [decision, setDecision] = useState<Decision>('approve');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const v = approval.values;
  const pending = (str(v.status) || 'pending') === 'pending';
  const own = str(v.requestedBy).toLowerCase() === session.user.email.toLowerCase();
  const lines = details(v.details);
  const attachments = files(v.attachment);

  const facts: Array<[string, string]> = [
    ['Type', TYPES[str(v.type)] ?? str(v.type)],
    ['Asked by', str(v.requestedBy) || approval.createdBy],
    ['Asked on', formatDateTime(approval.createdAt)],
  ];
  if (str(v.sourcePortal)) facts.push(['From portal', str(v.sourcePortal)]);
  if (str(v.subjectName) || str(v.subjectEmail)) facts.push(['About', [str(v.subjectName), str(v.subjectEmail)].filter(Boolean).join(' · ')]);
  if (str(v.dueDate)) facts.push(['Due', formatDate(str(v.dueDate))]);
  if (!pending) {
    facts.push(['Reviewed by', str(v.reviewedBy)]);
    if (str(v.reviewedAt)) facts.push(['Reviewed on', formatDateTime(str(v.reviewedAt))]);
  }

  const body = (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Status value={v.status} />
      </Stack>
      <KeyValues items={facts} />
      {str(v.summary) && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(v.summary)}</Typography>}
      {lines.length > 0 && <KeyValues columns={1} items={lines.map(([label, value]) => [label || 'Note', value])} />}
      {attachments.length > 0 && (
        <Stack spacing={0.5}>
          {attachments.map((f) => <Link key={f.id} href={fileUrl(org.slug, f.id)} target="_blank" rel="noreferrer">{f.name}</Link>)}
        </Stack>
      )}
      {!pending && str(v.reviewNotes) && <Alert severity={v.status === 'denied' ? 'warning' : 'success'}>{str(v.reviewNotes)}</Alert>}
    </>
  );

  if (!pending || !canDecide || own) {
    return (
      <FormDialog title={str(v.title)} submitLabel="Close" onClose={onClose} onSubmit={onClose}>
        {body}
        {pending && own && canDecide && <Alert severity="info">You cannot approve your own request. Another admin has to review it.</Alert>}
      </FormDialog>
    );
  }

  return (
    <FormDialog
      title={str(v.title)}
      submitLabel={decision === 'approve' ? 'Approve request' : 'Deny request'}
      busyLabel={decision === 'approve' ? 'Approving…' : 'Denying…'}
      danger={decision === 'deny'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(decisionSchema, { decision, notes });
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await decideApproval(org.slug, approval, checked.value.decision, checked.value.notes);
        onDone();
      }}
    >
      {body}
      <ToggleButtonGroup exclusive size="small" value={decision} onChange={(_, d: Decision | null) => d && setDecision(d)} aria-label="Decision">
        <ToggleButton value="approve">Approve</ToggleButton>
        <ToggleButton value="deny">Deny</ToggleButton>
      </ToggleButtonGroup>
      <TextField
        label={decision === 'deny' ? 'Reason' : 'Notes (optional)'}
        value={notes}
        onChange={text(setNotes)}
        error={Boolean(errors.notes)}
        helperText={errors.notes ?? (decision === 'deny' ? 'The requester sees this.' : undefined)}
        size="small"
        fullWidth
        multiline
        minRows={2}
      />
    </FormDialog>
  );
}
