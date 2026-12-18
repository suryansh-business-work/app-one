/**
 * Approvals: requests from every portal waiting for an owner or admin. Open one to read its details and approve or
 * deny it; a denial needs a reason. Nobody decides their own request, and a request is decided once.
 */
import {
  check, fileUrl, formatDate, formatDateTime, FormDialog, KeyValues, ModuleDataTable, SectionHeader, StatusChip, useChoices, usePortal,
  type ColumnFilter, type DataColumn, type PortalRecord, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { decideApproval, details, files, list, str, type Decision } from './api.ts';
import { text, useManager } from './common.tsx';
import { useModule, usePortalNames } from './people.tsx';
import { decisionSchema } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  denied: { label: 'Denied', tone: 'bad' },
};

const askedBy = (r: PortalRecord) => str(r.values.requestedBy) || r.createdBy;

function Status({ value }: Readonly<{ value: unknown }>) {
  const s = STATUS[str(value) || 'pending'];
  return s ? <StatusChip label={s.label} tone={s.tone} /> : <StatusChip label={str(value)} />;
}

/** The table's own cells: the status is filtered by the buttons above, and a request always has someone who asked. */
const CELLS: Record<string, Partial<DataColumn<PortalRecord>>> = {
  status: { filterable: false, render: (r) => <Status value={r.values.status} /> },
  requestedBy: { render: (r) => askedBy(r) },
};
const columnsOf = (all: DataColumn<PortalRecord>[]): DataColumn<PortalRecord>[] => [
  ...all.filter((c) => c.field !== 'updatedAt').map((c) => ({ ...c, ...CELLS[c.field] })),
  { field: 'createdAt', header: 'Asked', type: 'datetime', filterable: false },
];

export function Approvals({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [status, setStatus] = useState('pending');
  const filters = useMemo<ColumnFilter[]>(() => (status === 'all' ? [] : [{ field: 'status', op: 'eq', value: status }]), [status]);
  const reload = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<PortalRecord | null>(null);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Requests from every portal that need an owner or admin to say yes or no." />
      {!manager && <Alert severity="info">You see the requests you made. An owner or admin answers them.</Alert>}
      <ToggleButtonGroup exclusive size="small" value={status} onChange={(_, v: string | null) => v && setStatus(v)} aria-label="Show">
        <ToggleButton value="pending">Pending</ToggleButton>
        <ToggleButton value="approved">Approved</ToggleButton>
        <ToggleButton value="denied">Denied</ToggleButton>
        <ToggleButton value="all">All</ToggleButton>
      </ToggleButtonGroup>
      <ModuleDataTable
        module={useModule('approvals')}
        tableId="admin-approvals"
        ariaLabel="Requests"
        columns={columnsOf}
        externalFilters={filters}
        refetchRef={reload}
        onRowClick={setOpen}
        searchPlaceholder="Search requests"
        emptyText={status === 'pending' ? 'Nothing is waiting for a decision.' : 'No requests here.'}
      />
      {open && (
        <ReviewDialog
          approval={open}
          canDecide={manager}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            reload.current!();
          }}
        />
      )}
    </Stack>
  );
}

export function ReviewDialog({ approval, canDecide, onClose, onDone }: Readonly<{ approval: PortalRecord; canDecide: boolean; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const types = useChoices('approvals', 'type');
  const portalNames = usePortalNames();
  const [decision, setDecision] = useState<Decision>('approve');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const v = approval.values;
  const pending = (str(v.status) || 'pending') === 'pending';
  const own = str(v.requestedBy).toLowerCase() === session.user.email.toLowerCase();
  const lines = details(v.details);
  const attachments = files(v.attachment);

  const facts: Array<[string, string]> = [
    ['Type', types.label(v.type)],
    ['Asked by', askedBy(approval)],
    ['Asked on', formatDateTime(approval.createdAt)],
  ];
  if (str(v.sourcePortal)) facts.push(['From portal', str(v.sourcePortal)]);
  if (str(v.subjectName) || str(v.subjectEmail)) facts.push(['About', [str(v.subjectName), str(v.subjectEmail)].filter(Boolean).join(' · ')]);
  if (list(v.portals).length > 0) facts.push(['Portals asked for', portalNames(list(v.portals))]);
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
