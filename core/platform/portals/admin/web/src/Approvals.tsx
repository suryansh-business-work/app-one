/**
 * Approvals: requests from people and portals waiting for an owner or admin. Anyone may ask and take back what still
 * waits. Open one to read its details and approve or deny it; a denial needs a reason. Nobody decides their own
 * request, and a request is decided once.
 */
import {
  check, FieldInput, fileUrl, formatDate, formatDateTime, FormDialog, KeyValues, ModuleDataTable, notifySuccess, SectionHeader, StatusChip, useChoices, usePortal,
  type ColumnFilter, type DataColumn, type FileValue, type PortalRecord, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { decideApproval, details, files, list, raiseApproval, str, withdrawApproval, type Decision } from './api.ts';
import { text, useManager } from './common.tsx';
import { useModule, usePortalNames } from './people.tsx';
import { decisionSchema, requestSchema } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  denied: { label: 'Denied', tone: 'bad' },
  withdrawn: { label: 'Taken back', tone: 'neutral' },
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
  const [asking, setAsking] = useState(false);
  const done = () => {
    setOpen(null);
    setAsking(false);
    reload.current!();
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Requests that need an owner or admin to say yes or no."
        actions={<Button variant="contained" color="inherit" onClick={() => setAsking(true)}>New request</Button>}
      />
      {!manager && <Alert severity="info">You see the requests you made. An owner or admin answers them.</Alert>}
      <ToggleButtonGroup exclusive size="small" value={status} onChange={(_, v: string | null) => v && setStatus(v)} aria-label="Show">
        <ToggleButton value="pending">Pending</ToggleButton>
        <ToggleButton value="approved">Approved</ToggleButton>
        <ToggleButton value="denied">Denied</ToggleButton>
        <ToggleButton value="withdrawn">Taken back</ToggleButton>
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
      {open && <ReviewDialog approval={open} canDecide={manager} onClose={() => setOpen(null)} onDone={done} />}
      {asking && <RequestDialog onClose={() => setAsking(false)} onDone={done} />}
    </Stack>
  );
}

/** What someone fills in to ask; the server adds who asked and that it waits. */
const ASKED = ['title', 'type', 'summary', 'details', 'dueDate', 'attachment'];
type Form = Record<string, string | FileValue[]>;

/** Asks the owners and admins for something. Access to portals has its own form, on the Members page. */
function RequestDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const types = useChoices('approvals', 'type');
  const fields = useModule('approvals').fields.filter((f) => ASKED.includes(f.key));
  const [form, setForm] = useState<Form>(() => Object.fromEntries(fields.map((f) => [f.key, f.type === 'file' ? [] : f.key === 'type' ? types.initial('other') : ''])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="New request"
      description="An owner or admin answers it, and you get an email. To open more portals, ask on the Members page."
      submitLabel="Send request"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(requestSchema, form);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        const filled = Object.entries(form).map(([key, v]) => [key, typeof v === 'string' ? v.trim() : v] as const);
        await raiseApproval(org.slug, Object.fromEntries(filled.filter(([, v]) => v.length > 0)));
        notifySuccess('Request sent.');
        onDone();
      }}
    >
      {fields.map((f) => (
        <FieldInput key={f.key} field={f} value={form[f.key]!} onChange={(v) => setForm((d) => ({ ...d, [f.key]: v as string | FileValue[] }))} error={errors[f.key]} module="approvals" />
      ))}
    </FormDialog>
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
    if (str(v.reviewedBy)) facts.push(['Reviewed by', str(v.reviewedBy)]);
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

  if (pending && own) {
    return (
      <FormDialog
        title={str(v.title)}
        submitLabel="Take it back"
        busyLabel="Taking it back…"
        danger
        onClose={onClose}
        onSubmit={async () => {
          await withdrawApproval(org.slug, approval);
          notifySuccess('Request taken back.');
          onDone();
        }}
      >
        {body}
        {canDecide && <Alert severity="info">You cannot approve your own request. Another admin has to review it.</Alert>}
      </FormDialog>
    );
  }

  if (!pending || !canDecide) {
    return <FormDialog title={str(v.title)} submitLabel="Close" onClose={onClose} onSubmit={onClose}>{body}</FormDialog>;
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
