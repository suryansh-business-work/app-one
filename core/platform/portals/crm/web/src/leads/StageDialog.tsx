/**
 * Moves one lead to another stage of its own pipeline. A lead only moves forward, so earlier stages cannot be picked;
 * a lost stage also asks for the reason.
 */
import { FormDialog, notifySuccess, useChoices, usePortal } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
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
  const [stage, setStage] = useState(initial);
  const [reason, setReason] = useState('');
  const picked = stages.find((s) => s.key === stage);
  const now = stages.find((s) => s.key === current);
  const lost = picked?.outcome === 'lost';

  const move = async () => {
    await setLeadStatus(org.slug, lead.id, stage, lead.version, lost && reason ? reason : undefined);
    notifySuccess(`${lead.name} moved to ${picked!.name}`);
    onMoved();
    onClose();
  };

  return (
    <FormDialog
      title="Change stage"
      description={`${lead.name} is in “${now?.name ?? 'no stage'}”. A lead only moves forward, so this cannot be undone.`}
      submitLabel="Move"
      busyLabel="Moving…"
      disabled={!picked}
      onSubmit={move}
      onClose={onClose}
    >
      {now?.exitCriteria && <Typography variant="body2">To move on: {now.exitCriteria}</Typography>}
      <TextField select size="small" label="New stage" value={stage} onChange={(e) => setStage(e.target.value)} required>
        {stages.filter((s) => s.key !== current).map((s) => <MenuItem key={s.key} value={s.key} disabled={!s.allowed}>{s.name}</MenuItem>)}
      </TextField>
      {lost && (
        <TextField select size="small" label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)}>
          <MenuItem value="">No reason</MenuItem>
          {reasons.offered().map((r) => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
        </TextField>
      )}
    </FormDialog>
  );
}
