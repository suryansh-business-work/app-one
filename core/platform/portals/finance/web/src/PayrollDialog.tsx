/** Releasing a payroll run for payment on a date (today up to 60 days ahead), or sending it back to HR with what to fix. */
import { check, dates, formatMoney, FormDialog, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, releasePayroll, returnPayroll, str } from './api.ts';
import { payrollReleaseSchema, requiredNote } from './schemas.ts';

export function PayrollDialog({ run, kind, onClose, onDone }: Readonly<{ run: PortalRecord; kind: 'release' | 'return'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const today = dates.todayKey();
  const [draft, setDraft] = useState({ payOn: str(run.values.payOn) >= today ? str(run.values.payOn) : today, note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const release = kind === 'release';
  return (
    <FormDialog
      title={release ? `Release payroll for ${str(run.values.month)}` : `Send ${str(run.values.month)} back to HR`}
      description={`Net pay ${formatMoney(num(run.values.net))} for ${num(run.values.employees) ?? 0} people.`}
      submitLabel={release ? 'Release' : 'Send back'}
      danger={!release}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = release ? check(payrollReleaseSchema(today), draft) : check(requiredNote(500, 'Tell HR what to fix.'), draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (release) await releasePayroll(org.slug, run.id, { payOn: draft.payOn, note: draft.note.trim(), today });
        else await returnPayroll(org.slug, run.id, { note: draft.note.trim() });
        onDone();
      }}
    >
      {release && (
        <TextField label="Pay on" type="date" value={draft.payOn} onChange={(e) => setDraft((d) => ({ ...d, payOn: e.target.value }))} error={Boolean(errors.payOn)} helperText={errors.payOn} size="small" fullWidth slotProps={{ inputLabel: { shrink: true } }} />
      )}
      <TextField
        label={release ? 'Note (optional)' : 'What HR should fix'}
        value={draft.note}
        onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
        error={Boolean(errors.note)}
        helperText={errors.note}
        multiline
        minRows={2}
        size="small"
        fullWidth
      />
    </FormDialog>
  );
}
