/** Approve and reject dialogs, and the approval outcomes (Duncit `DecisionDialogs.tsx`, `ApprovalOutcomes.tsx`). */
import { FormDialog, StatusChip } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { MAX_NOTE, OUTCOME, type Approval, type ApprovalOutcome } from './api.ts';

function NoteField({ value, onChange, error }: Readonly<{ value: string; onChange: (v: string) => void; error: string }>) {
  return (
    <TextField
      label="Reason (optional)"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      multiline
      minRows={2}
      error={Boolean(error)}
      helperText={error || `Up to ${MAX_NOTE} characters, saved with the decision.`}
    />
  );
}

const noteError = (note: string) => (note.trim().length > MAX_NOTE ? `Keep the reason under ${MAX_NOTE} characters.` : '');

export function ApproveDialog({ count, onClose, onApprove }: Readonly<{
  count: number;
  onClose: () => void;
  onApprove: (allowUnqualified: boolean, note: string) => Promise<void>;
}>) {
  const [allow, setAllow] = useState(false);
  const [note, setNote] = useState('');
  const error = noteError(note);
  return (
    <FormDialog
      title={`Add ${count} candidates to the CRM?`}
      description="Each one becomes a lead with its evidence. Candidates that are not qualified stay in the queue unless you add them anyway."
      submitLabel={`Add ${count} to CRM`}
      busyLabel="Adding…"
      disabled={Boolean(error)}
      onClose={onClose}
      onSubmit={async () => {
        await onApprove(allow, note.trim());
      }}
    >
      <Stack spacing={2}>
        <div>
          <FormControlLabel control={<Checkbox checked={allow} onChange={(e) => setAllow(e.target.checked)} />} label="Add even if not qualified" />
          <FormHelperText>Use this only when you have checked them yourself. Duplicates are never added.</FormHelperText>
        </div>
        <NoteField value={note} onChange={setNote} error={error} />
      </Stack>
    </FormDialog>
  );
}

export function RejectDialog({ count, onClose, onReject }: Readonly<{ count: number; onClose: () => void; onReject: (note: string) => Promise<void> }>) {
  const [note, setNote] = useState('');
  const error = noteError(note);
  return (
    <FormDialog
      title={`Reject ${count} candidates?`}
      description="They leave the queue and are not added to the CRM."
      submitLabel={`Reject ${count}`}
      busyLabel="Rejecting…"
      danger
      disabled={Boolean(error)}
      onClose={onClose}
      onSubmit={async () => {
        await onReject(note.trim());
      }}
    >
      <NoteField value={note} onChange={setNote} error={error} />
    </FormDialog>
  );
}

export function ApprovalOutcomes({ result, leadHref, onClose }: Readonly<{ result: Approval; leadHref: (id: string) => string; onClose: () => void }>) {
  const all = result.added === result.total;
  return (
    <Alert severity={all ? 'success' : 'warning'} onClose={onClose} aria-label="Approval outcomes">
      <AlertTitle>{`${result.added} of ${result.total} added to the CRM`}</AlertTitle>
      <List dense disablePadding>
        {result.outcomes.map((o: ApprovalOutcome) => (
          <ListItem key={o.id} disableGutters sx={{ gap: 1, flexWrap: 'wrap' }}>
            <StatusChip label={OUTCOME[o.outcome]?.label ?? o.outcome} tone={OUTCOME[o.outcome]?.tone ?? 'neutral'} />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{o.name || o.id}</Typography>
            <Typography variant="body2" color="text.secondary">{o.message}</Typography>
            {o.lead && <Link href={leadHref(o.lead)}>Open lead</Link>}
          </ListItem>
        ))}
      </List>
    </Alert>
  );
}
