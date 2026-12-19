/**
 * Record evidence for one item of a lead's quality score: verified (earns the points), not met, or clear the
 * decision. Verified says what proves it and not met says why (3 to 1000 characters); the source is an http(s) link
 * of at most 500 characters; notes are at most 1000. The server's refusals are listed under the form.
 */
import { FormDialog, FormRadio, FormText, useSchemaForm } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { evidenceSchema } from '../schemas.ts';
import { decide, problemsOf, type ItemRow, type Scored } from './api.ts';
import { checkLabel } from './labels.ts';

export function EvidenceDialog({ org, leadId, item, onClose, onSaved }: Readonly<{
  org: string;
  leadId: string;
  item: ItemRow;
  onClose: () => void;
  onSaved: (scored: Scored) => void;
}>) {
  const current = item.evidence && !item.evidence.auto ? item.evidence : null;
  const [problems, setProblems] = useState<string[]>([]);
  const form = useSchemaForm(evidenceSchema, {
    defaultValues: { status: current?.status ?? 'verified', evidence: current?.evidence ?? current?.note ?? '', source: current?.source ?? '', notes: current?.notes ?? '' },
    onSubmit: async (decision) => {
      setProblems([]);
      try {
        onSaved(await decide(org, leadId, [{ key: item.key, ...decision }]));
        onClose();
      } catch (err) {
        const list = problemsOf(err);
        if (list.length < 2) throw err;
        setProblems(list);
        throw new Error('The evidence was not saved:');
      }
    },
  });
  const status = form.watch('status');
  const pending = status === 'pending';

  return (
    <FormDialog
      title="Record evidence"
      description={<><strong>{item.criterion} › {item.name}</strong> · {item.points} points · {checkLabel(item.autoCheck)}{item.threshold !== null ? ` (${item.threshold})` : ''}</>}
      submitLabel={pending ? 'Clear decision' : 'Save evidence'}
      form={form}
      onClose={onClose}
    >
      {item.guidance && <Typography variant="body2" color="text.secondary">{item.guidance}</Typography>}
      <FormRadio name="status" label="Decision" row options={[{ value: 'verified', label: 'Verified (earns the points)' }, { value: 'failed', label: 'Not met' }, { value: 'pending', label: 'Clear decision' }]} />
      {!pending && (
        <>
          <FormText
            name="evidence" label={status === 'verified' ? 'Evidence' : 'Why it is not met'} multiline minRows={2} required
            hint={status === 'verified' ? 'What proves it: what you saw, heard or read.' : 'What you checked and what was missing.'}
          />
          <FormText name="source" label="Source link" placeholder="https://" hint="Where it can be seen (optional for a person, required for an agent)." />
          <FormText name="notes" label="Notes" multiline minRows={2} />
        </>
      )}
      {pending && <Typography variant="body2" color="text.secondary">The item goes back to pending: it earns no points until someone decides it again.</Typography>}
      {problems.length > 0 && (
        <Box component="ul" aria-label="Refusals" sx={{ m: 0, pl: 2.5, color: 'error.main' }}>
          {problems.map((p) => <Typography component="li" variant="body2" key={p}>{p}</Typography>)}
        </Box>
      )}
    </FormDialog>
  );
}
