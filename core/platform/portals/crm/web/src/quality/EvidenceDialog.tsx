/**
 * Record evidence for one item of a lead's quality score: verified (earns the points), not met, or clear the
 * decision. Verified says what proves it and not met says why (3 to 1000 characters); the source is an http(s) link
 * of at most 500 characters; notes are at most 1000. The server's refusals are listed under the form.
 */
import { FormDialog } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormLabel from '@mui/material/FormLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { decide, problemsOf, type Decision, type Evidence, type ItemRow, type Scored } from './api.ts';
import { checkLabel } from './labels.ts';

export const MIN_TEXT = 3;
export const MAX_TEXT = 1000;
export const MAX_URL = 500;

export type EvidenceForm = { status: Evidence; evidence: string; source: string; notes: string };

export const isHttpUrl = (s: string): boolean => /^https?:\/\/\S+\.\S+$/i.test(s.trim()) && s.trim().length <= MAX_URL;

/** The form's own checks, by field (empty when it may be sent). */
export function checkEvidence(f: EvidenceForm): Partial<Record<keyof EvidenceForm, string>> {
  const out: Partial<Record<keyof EvidenceForm, string>> = {};
  const text = f.evidence.trim();
  if (f.status === 'verified' && text.length < MIN_TEXT) out.evidence = `Say what proves it (at least ${MIN_TEXT} characters).`;
  if (f.status === 'failed' && text.length < MIN_TEXT) out.evidence = `Say why it is not met (at least ${MIN_TEXT} characters).`;
  if (text.length > MAX_TEXT) out.evidence = `Keep it to ${MAX_TEXT} characters.`;
  if (f.source.trim() && !isHttpUrl(f.source)) out.source = 'Enter a full http(s) link, e.g. https://instagram.com/name.';
  if (f.notes.trim().length > MAX_TEXT) out.notes = `Keep the notes to ${MAX_TEXT} characters.`;
  return out;
}

export function EvidenceDialog({ org, leadId, item, onClose, onSaved }: Readonly<{
  org: string;
  leadId: string;
  item: ItemRow;
  onClose: () => void;
  onSaved: (scored: Scored) => void;
}>) {
  const current = item.evidence && !item.evidence.auto ? item.evidence : null;
  const [form, setForm] = useState<EvidenceForm>({
    status: current?.status ?? 'verified',
    evidence: current?.evidence ?? current?.note ?? '',
    source: current?.source ?? '',
    notes: current?.notes ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof EvidenceForm, string>>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const set = (patch: Partial<EvidenceForm>) => setForm((f) => ({ ...f, ...patch }));
  const pending = form.status === 'pending';

  const submit = async () => {
    setProblems([]);
    const found = checkEvidence(form);
    setErrors(found);
    if (Object.keys(found).length) return { fields: found as Record<string, string> };
    const decision: Decision = { key: item.key, status: form.status, evidence: form.evidence.trim(), source: form.source.trim(), notes: form.notes.trim() };
    try {
      const scored = await decide(org, leadId, [decision]);
      onSaved(scored);
      onClose();
      return undefined;
    } catch (err) {
      const list = problemsOf(err);
      if (list.length > 1) {
        setProblems(list);
        throw new Error('The evidence was not saved:');
      }
      throw err;
    }
  };

  return (
    <FormDialog
      title="Record evidence"
      description={<><strong>{item.criterion} › {item.name}</strong> · {item.points} points · {checkLabel(item.autoCheck)}{item.threshold !== null ? ` (${item.threshold})` : ''}</>}
      submitLabel={pending ? 'Clear decision' : 'Save evidence'}
      busyLabel="Saving…"
      onClose={onClose}
      onSubmit={submit}
      onFieldErrors={(f) => setErrors(f)}
    >
      {item.guidance && <Typography variant="body2" color="text.secondary">{item.guidance}</Typography>}
      <FormControl>
        <FormLabel id="decision-label">Decision</FormLabel>
        <RadioGroup row aria-labelledby="decision-label" value={form.status} onChange={(e) => set({ status: e.target.value as Evidence })}>
          <FormControlLabel value="verified" control={<Radio />} label="Verified (earns the points)" />
          <FormControlLabel value="failed" control={<Radio />} label="Not met" />
          <FormControlLabel value="pending" control={<Radio />} label="Clear decision" />
        </RadioGroup>
      </FormControl>
      {!pending && (
        <>
          <TextField
            label={form.status === 'verified' ? 'Evidence' : 'Why it is not met'}
            value={form.evidence}
            onChange={(e) => set({ evidence: e.target.value })}
            multiline
            minRows={2}
            required
            error={Boolean(errors.evidence)}
            helperText={errors.evidence ?? (form.status === 'verified' ? 'What proves it: what you saw, heard or read.' : 'What you checked and what was missing.')}
            slotProps={{ htmlInput: { maxLength: MAX_TEXT } }}
          />
          <TextField
            label="Source link"
            value={form.source}
            onChange={(e) => set({ source: e.target.value })}
            placeholder="https://"
            error={Boolean(errors.source)}
            helperText={errors.source ?? 'Where it can be seen (optional for a person, required for an agent).'}
            slotProps={{ htmlInput: { maxLength: MAX_URL } }}
          />
          <TextField
            label="Notes"
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
            multiline
            minRows={2}
            error={Boolean(errors.notes)}
            helperText={errors.notes}
            slotProps={{ htmlInput: { maxLength: MAX_TEXT } }}
          />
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
