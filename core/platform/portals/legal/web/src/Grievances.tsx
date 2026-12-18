/**
 * Grievance tickets: complaints raised with the grievance officer, logged with who raised them and how, and moved
 * from received to in review to resolved or rejected by an owner or admin, with the resolution on record.
 */
import { check, FormDialog, formatDateTime, KeyValues, LogView, StatusChip, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, str } from './api.ts';
import { OptionField, toneOf, useLabel, useManager, useModule } from './common.tsx';
import { grievanceSchema } from './schemas.ts';

export function Grievances({ title }: Readonly<{ title: string }>) {
  const module = useModule('grievances');
  const [logging, setLogging] = useState(false);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = () => setReloadKey((k) => k + 1);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      <LogView
        module={module}
        tabs={{ field: 'status', all: 'All tickets' }}
        filters={['raisedVia']}
        columns={['subject', 'grievanceNo', 'name', 'email', 'phone', 'supportTicketRef', 'raisedVia', 'status']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={setOpen}
        empty="No grievances raised."
        actions={<Button variant="contained" color="inherit" onClick={() => setLogging(true)}>Log grievance</Button>}
      />
      {logging && <GrievanceForm onClose={() => setLogging(false)} onSaved={() => { setLogging(false); refresh(); }} />}
      {open && <GrievanceDetail key={open.id} grievance={open} onClose={() => setOpen(null)} onChanged={(g) => { refresh(); setOpen(g); }} />}
    </Stack>
  );
}

type Draft = { name: string; email: string; phone: string; address: string; supportTicketRef: string; subject: string; description: string; raisedVia: string };

export function GrievanceForm({ onClose, onSaved }: Readonly<{ onClose: () => void; onSaved: (g: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>({ name: '', email: '', phone: '', address: '', supportTicketRef: '', subject: '', description: '', raisedVia: 'email' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const text = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  return (
    <FormDialog
      title="Log grievance"
      description="A grievance that reached the officer outside the product."
      submitLabel="Log grievance"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(grievanceSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        onSaved(await api.createGrievance(org.slug, checked.value));
      }}
    >
      <OptionField module="grievances" field="raisedVia" value={draft.raisedVia} onChange={(v) => setDraft((d) => ({ ...d, raisedVia: v }))} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('name', 'Name')}
        {text('email', 'Email')}
        {text('phone', 'Phone', { helperText: errors.phone ?? (draft.raisedVia === 'email' ? 'Optional for grievances that came by email.' : undefined) })}
      </Stack>
      {text('address', 'Address', { multiline: true, minRows: 2 })}
      {text('supportTicketRef', 'Support ticket reference')}
      {text('subject', 'Subject')}
      {text('description', 'Description', { multiline: true, minRows: 4 })}
    </FormDialog>
  );
}

export function GrievanceDetail({ grievance, onClose, onChanged }: Readonly<{ grievance: PortalRecord; onClose: () => void; onChanged: (g: PortalRecord) => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [g, setG] = useState(grievance);
  const [updating, setUpdating] = useState(false);
  const [status, setStatus] = useState(str(grievance.values.status) || 'received');
  const [resolution, setResolution] = useState(str(grievance.values.resolution));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const via = useLabel('grievances', 'raisedVia');
  const statusLabel = useLabel('grievances', 'status');

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="grievance-title">
      <DialogTitle id="grievance-title">{str(g.values.subject)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <StatusChip label={statusLabel(g.values.status)} tone={toneOf('status', str(g.values.status))} />
          <KeyValues
            items={[
              ['Ticket', str(g.values.grievanceNo) || '—'],
              ['Raised', formatDateTime(g.createdAt)],
              ['Name', str(g.values.name)],
              ['Email', str(g.values.email)],
              ['Phone', str(g.values.phone) || '—'],
              ['Raised via', via(g.values.raisedVia) || '—'],
              ['Support ticket', str(g.values.supportTicketRef) || '—'],
              ['Address', str(g.values.address) || '—'],
              ['Handled by', str(g.values.handledBy) || '—'],
              ['Closed', g.values.resolvedAt ? formatDateTime(str(g.values.resolvedAt)) : '—'],
            ]}
          />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{str(g.values.description)}</Typography>
          {str(g.values.resolution) && <Alert severity="info" icon={false}><strong>Resolution:</strong> {str(g.values.resolution)}</Alert>}
          {!manager && <Typography variant="caption" color="text.secondary">Only owners and admins can change a grievance's status.</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions>
        {manager && <Button variant="contained" color="inherit" onClick={() => setUpdating(true)}>Update status</Button>}
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {updating && (
        <FormDialog
          title="Update grievance status"
          submitLabel="Save"
          onClose={() => setUpdating(false)}
          onFieldErrors={setErrors}
          onSubmit={async () => {
            if (resolution.trim().length > 5000) return { fields: { resolution: 'At most 5000 characters' } };
            setErrors({});
            const next = await api.grievanceStatus(org.slug, g.id, { status, resolution, version: g.version });
            setG(next);
            setUpdating(false);
            onChanged(next);
          }}
        >
          <OptionField module="grievances" field="status" value={status} onChange={setStatus} error={errors.status} />
          <TextField label="Resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} error={Boolean(errors.resolution)} helperText={errors.resolution} size="small" fullWidth multiline minRows={3} />
        </FormDialog>
      )}
    </Dialog>
  );
}
