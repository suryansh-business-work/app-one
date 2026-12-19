/**
 * Moves one lead to another stage of its own pipeline. A lead only moves forward, so earlier stages cannot be picked;
 * a lost stage also asks for the reason.
 */
import { FormDialog, FormSelect, notifySuccess, useChoices, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Typography from '@mui/material/Typography';
import { stageSchema } from '../schemas.ts';
import { setLeadStatus } from './api.ts';

export type StageChoice = { key: string; name: string; outcome: string; allowed: boolean; exitCriteria?: string };

export function StageDialog({ lead, current, stages, initial = '', onClose, onMoved }: Readonly<{
  lead: { id: string; name: string; version: number };
  /** The key of the stage the lead is in. */
  current: string;
  /** The stages of the lead's type, in order. */
  stages: readonly StageChoice[];
  /** The stage already picked when the dialog opens. */
  initial?: string;
  onClose: () => void;
  onMoved: () => void;
}>) {
  const { org } = usePortal();
  const reasons = useChoices('leads', 'lostReason');
  const now = stages.find((s) => s.key === current);
  const form = useSchemaForm(stageSchema, {
    defaultValues: { stage: initial, reason: '' },
    onSubmit: async ({ stage, reason }) => {
      await setLeadStatus(org.slug, lead.id, stage, lead.version, (lost && reason) || undefined);
      notifySuccess(`${lead.name} moved to ${picked!.name}`);
      onMoved();
      onClose();
    },
  });
  const picked = stages.find((s) => s.key === form.watch('stage'));
  const lost = picked?.outcome === 'lost';

  return (
    <FormDialog
      title="Change stage"
      description={`${lead.name} is in “${now?.name ?? 'no stage'}”. A lead only moves forward, so this cannot be undone.`}
      submitLabel="Move"
      busyLabel="Moving…"
      form={form}
      onClose={onClose}
    >
      {now?.exitCriteria && <Typography variant="body2">To move on: {now.exitCriteria}</Typography>}
      <FormSelect name="stage" label="New stage" required options={stages.filter((s) => s.key !== current).map((s) => ({ value: s.key, label: s.name, disabled: !s.allowed }))} />
      {lost && <FormSelect name="reason" label="Reason (optional)" none="No reason" options={reasons.offered()} />}
    </FormDialog>
  );
}
