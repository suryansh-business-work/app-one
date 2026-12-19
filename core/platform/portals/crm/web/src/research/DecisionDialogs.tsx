/** Approve and reject dialogs, and the approval outcomes. */
import { FormCheckbox, FormDialog, FormText, StatusChip, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import Typography from '@mui/material/Typography';
import { decisionSchema } from '../schemas.ts';
import { MAX_NOTE, OUTCOME, type Approval, type ApprovalOutcome } from './api.ts';

const note = <FormText name="note" label="Reason (optional)" multiline minRows={2} hint={`Up to ${MAX_NOTE} characters, saved with the decision.`} />;

export function ApproveDialog({ count, onClose, onApprove }: Readonly<{
  count: number;
  onClose: () => void;
  onApprove: (allowUnqualified: boolean, note: string) => Promise<void>;
}>) {
  const form = useSchemaForm(decisionSchema, { defaultValues: { allow: false, note: '' }, onSubmit: (d) => onApprove(d.allow, d.note) });
  return (
    <FormDialog
      title={`Add ${count} candidates to the CRM?`}
      description="Each one becomes a lead with its evidence. Candidates that are not qualified stay in the queue unless you add them anyway."
      submitLabel={`Add ${count} to CRM`}
      busyLabel="Adding…"
      form={form}
      onClose={onClose}
    >
      <FormCheckbox name="allow" label="Add even if not qualified" hint="Use this only when you have checked them yourself. Duplicates are never added." />
      {note}
    </FormDialog>
  );
}

export function RejectDialog({ count, onClose, onReject }: Readonly<{ count: number; onClose: () => void; onReject: (note: string) => Promise<void> }>) {
  const form = useSchemaForm(decisionSchema, { defaultValues: { note: '' }, onSubmit: (d) => onReject(d.note) });
  return (
    <FormDialog
      title={`Reject ${count} candidates?`}
      description="They leave the queue and are not added to the CRM."
      submitLabel={`Reject ${count}`}
      busyLabel="Rejecting…"
      danger
      form={form}
      onClose={onClose}
    >
      {note}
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
