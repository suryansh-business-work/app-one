/** The campaign dialogs: a test, asking for approval, and keeping a group of people as an audience. */
import { FormDialog, notifySuccess, usePortal } from '@dashapp/platform-ui';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { plural } from '../common.tsx';
import { keepAudience, sendTest, submit } from './api.ts';

export function TestDialog({ id, email, onClose }: Readonly<{ id: string; email: boolean; onClose: () => void }>) {
  const { org } = usePortal();
  const [to, setTo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Send a test"
      description={email ? 'Leave it empty to use the test addresses of the sending rules. Tests are not counted.' : 'Phone numbers with their country code. Tests are not counted.'}
      submitLabel="Send test"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const { sent } = await sendTest(org.slug, id, to.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean), '');
        notifySuccess(`Test sent to ${sent.join(', ')}.`);
        onClose();
      }}
    >
      <TextField label={email ? 'Email addresses' : 'Phone numbers'} value={to} onChange={(e) => setTo(e.target.value)} error={Boolean(errors.to)} helperText={errors.to ?? 'One a line, at most 10.'} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}

export function SubmitDialog({ id, onClose, onDone }: Readonly<{ id: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [reviewer, setReviewer] = useState('');
  const [note, setNote] = useState('');
  return (
    <FormDialog
      title="Ask for approval"
      description="The campaign cannot change while it waits. Approving it launches it."
      submitLabel="Ask"
      busyLabel="Asking…"
      onClose={onClose}
      onSubmit={async () => {
        await submit(org.slug, id, reviewer, note);
        notifySuccess('Waiting for approval.');
        onDone();
      }}
    >
      <TextField label="Reviewer's email (optional)" value={reviewer} onChange={(e) => setReviewer(e.target.value)} helperText="Empty: any manager." size="small" fullWidth />
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}

export function KeepDialog({ campaign, which, suggestion, onClose }: Readonly<{ campaign: string; which: string; suggestion: string; onClose: () => void }>) {
  const { org } = usePortal();
  const [name, setName] = useState(suggestion.slice(0, 120));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Keep these people as an audience"
      description="A fixed list for a follow-up: for example everyone who did not open."
      submitLabel="Make the audience"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const { people } = await keepAudience(org.slug, campaign, name, which);
        notifySuccess(`Audience made with ${plural(people, 'person', 'people')}.`);
        onClose();
      }}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.name)} helperText={errors.name} size="small" fullWidth />
    </FormDialog>
  );
}
