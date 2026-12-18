/**
 * Requests to legal: what the rest of the business (or, with the public form open, anyone) asks the legal team for.
 * Each is given to somebody, answered and closed; whoever asked is emailed along the way.
 */
import { FieldInput, FormDialog, formatDate, formatDateTime, KeyValues, LogView, StaffPicker, StatusChip, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, str } from './api.ts';
import { DAY, OptionField, Problem, toneOf, useDraft, useLabel, useModule, useOpened } from './common.tsx';

const ASKS = 'legal-requests';

export function Requests({ title }: Readonly<{ title: string }>) {
  const module = useModule(ASKS);
  const [asking, setAsking] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { opened, problem, open } = useOpened(ASKS);
  const refresh = () => setReloadKey((k) => k + 1);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {problem && <Problem error={problem} />}
      <LogView
        module={module}
        tabs={{ field: 'status', all: 'All requests' }}
        filters={['kind', 'priority']}
        columns={['subject', 'requestNo', 'kind', 'name', 'priority', 'neededBy', 'assignee', 'status']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={open}
        empty="Nobody has asked for anything yet."
        actions={<Button variant="contained" color="inherit" onClick={() => setAsking(true)}>New request</Button>}
      />
      {asking && <RequestForm onClose={() => setAsking(false)} onSaved={(r) => { setAsking(false); refresh(); open(r); }} />}
      {opened && <RequestView key={opened.id} ask={opened} onClose={() => open(null)} onChanged={(r) => { refresh(); open(r); }} />}
    </Stack>
  );
}

export function RequestForm({ onClose, onSaved }: Readonly<{ onClose: () => void; onSaved: (r: PortalRecord) => void }>) {
  const { org, session } = usePortal();
  const { draft, errors, setErrors, put, text } = useDraft({
    subject: '', kind: 'other', name: session.user.name, email: session.user.email, department: '', priority: 'normal', neededBy: '', description: '',
  });
  return (
    <FormDialog
      title="New request to legal"
      description="Whoever asks gets an email with its number, and one whenever it moves on."
      submitLabel="Send request"
      busyLabel="Sending…"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        onSaved(await api.createRequest(org.slug, draft));
      }}
    >
      {text('subject', 'What do you need?')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <OptionField module={ASKS} field="kind" value={draft.kind} onChange={(v) => put('kind', v)} error={errors.kind} />
        <OptionField module={ASKS} field="priority" value={draft.priority} onChange={(v) => put('priority', v)} error={errors.priority} />
        {text('neededBy', 'Needed by', DAY)}
      </Stack>
      {text('description', 'Details', { multiline: true, minRows: 4 })}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('name', 'Asked by')}
        {text('email', 'Email', { type: 'email' })}
        {text('department', 'Team')}
      </Stack>
    </FormDialog>
  );
}

function AnswerDialog({ ask, onClose, onSaved }: Readonly<{ ask: PortalRecord; onClose: () => void; onSaved: (r: PortalRecord) => void }>) {
  const { org } = usePortal();
  const module = useModule(ASKS);
  const v = ask.values;
  const { draft, errors, setErrors, put, text } = useDraft({
    status: str(v.status), priority: str(v.priority) || 'normal', assignee: str(v.assignee), answer: str(v.answer), contract: str(v.contract), document: str(v.document),
  });
  const link = (key: 'contract' | 'document') => {
    const field = module.fields.find((f) => f.key === key);
    return field && <FieldInput field={field} value={draft[key]} onChange={(x) => put(key, str(x))} error={errors[key]} link={ask.refs?.[key]} />;
  };
  return (
    <FormDialog
      title="Update request"
      description={`${str(v.email)} is emailed when the status or the answer changes.`}
      submitLabel="Save"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        onSaved(await api.changeRequest(org.slug, ask, draft));
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <OptionField module={ASKS} field="status" value={draft.status} onChange={(x) => put('status', x)} error={errors.status} />
        <OptionField module={ASKS} field="priority" value={draft.priority} onChange={(x) => put('priority', x)} error={errors.priority} />
      </Stack>
      <StaffPicker label="Handled by" value={draft.assignee || null} onChange={(m) => put('assignee', m?.email ?? '')} error={Boolean(errors.assignee)} helperText={errors.assignee} />
      {text('answer', 'Answer', { multiline: true, minRows: 4, helperText: 'What the person who asked will read.' })}
      {link('contract')}
      {link('document')}
    </FormDialog>
  );
}

function RequestView({ ask, onClose, onChanged }: Readonly<{ ask: PortalRecord; onClose: () => void; onChanged: (r: PortalRecord) => void }>) {
  const [editing, setEditing] = useState(false);
  const kind = useLabel(ASKS, 'kind');
  const status = useLabel(ASKS, 'status');
  const priority = useLabel(ASKS, 'priority');
  const via = useLabel(ASKS, 'raisedVia');
  const v = ask.values;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="request-title">
      <DialogTitle id="request-title">{str(v.subject)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <StatusChip label={status(v.status)} tone={toneOf('status', str(v.status))} />
            <StatusChip label={`Priority: ${priority(v.priority)}`} tone={toneOf('priority', str(v.priority))} />
          </Stack>
          <KeyValues
            items={[
              ['Reference', str(v.requestNo)],
              ['Kind', kind(v.kind)],
              ['Asked by', [str(v.name), str(v.email), str(v.department)].filter(Boolean).join(' · ')],
              ['Asked', `${formatDateTime(ask.createdAt)} (${via(v.raisedVia)})`],
              ['Needed by', str(v.neededBy) ? formatDate(str(v.neededBy)) : '—'],
              ['Handled by', str(v.assignee)],
              ['Contract', ask.refs?.contract?.title],
              ['Document', ask.refs?.document?.title],
              ['Closed', str(v.closedAt) ? formatDateTime(str(v.closedAt)) : '—'],
            ]}
          />
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{str(v.description)}</Typography>
          {str(v.answer) && <Alert severity="info" icon={false} sx={{ whiteSpace: 'pre-wrap' }}><strong>Answer:</strong> {str(v.answer)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" color="inherit" onClick={() => setEditing(true)}>Update</Button>
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {editing && <AnswerDialog ask={ask} onClose={() => setEditing(false)} onSaved={(r) => { setEditing(false); onChanged(r); }} />}
    </Dialog>
  );
}
