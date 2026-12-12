/**
 * Payroll: runs HR approved arrive here to be released for payment on a date (today up to 60 days ahead), or sent
 * back to HR with what to fix.
 */
import { check, formatMoney, FormDialog, SectionHeader, dates, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { num, releasePayroll, returnPayroll, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { payrollReleaseSchema, requiredNote } from './schemas.ts';

const COLUMNS: Column[] = [
  { label: 'Month', value: (r) => str(r.values.month) },
  { label: 'People', value: (r) => num(r.values.employees) ?? '—', align: 'right' },
  { label: 'Held', value: (r) => num(r.values.held) ?? 0, align: 'right' },
  { label: 'Gross', value: (r) => formatMoney(num(r.values.gross)), align: 'right' },
  { label: 'Net pay', value: (r) => formatMoney(num(r.values.net)), align: 'right' },
  { label: 'Employer cost', value: (r) => formatMoney(num(r.values.employer)), align: 'right' },
];

export function Payroll({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [acting, setActing] = useState<{ run: PortalRecord; kind: 'release' | 'return' } | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payroll runs HR approved, to release for payment or send back." />
      {!manager && <ReadOnlyNote />}
      <Queue
        title="Awaiting release"
        module="payroll"
        status="awaiting-release"
        columns={COLUMNS}
        empty="No payroll run is waiting. Runs appear here when HR approves them."
        tick={tick}
        action={(run) => manager && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button size="small" onClick={() => setActing({ run, kind: 'return' })}>Send back</Button>
            <Button size="small" variant="contained" color="inherit" onClick={() => setActing({ run, kind: 'release' })}>Release</Button>
          </Stack>
        )}
      />
      <Log module="payroll" title="All payroll runs" />
      {acting && (
        <PayrollDialog
          run={acting.run}
          kind={acting.kind}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Stack>
  );
}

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
