/** Releasing a payroll run for payment on a date (today up to 60 days ahead), or sending it back to HR with what to fix. */
import { dates, FormDate, formatMoney, FormDialog, FormText, usePortal, useSchemaForm, type PortalRecord } from '@dashapp/platform-ui';
import { num, releasePayroll, returnPayroll, str } from './api.ts';
import { NoteDialog } from './Dialogs.tsx';
import { payrollReleaseSchema } from './schemas.ts';

type Props = Readonly<{ run: PortalRecord; onClose: () => void; onDone: () => void }>;
const about = (run: PortalRecord) => `Net pay ${formatMoney(num(run.values.net))} for ${num(run.values.employees) ?? 0} people.`;

export function PayrollDialog({ kind, ...props }: Props & Readonly<{ kind: 'release' | 'return' }>) {
  return kind === 'release' ? <ReleaseDialog {...props} /> : <ReturnDialog {...props} />;
}

function ReleaseDialog({ run, onClose, onDone }: Props) {
  const { org } = usePortal();
  const today = dates.todayKey();
  const planned = str(run.values.payOn);
  const form = useSchemaForm(payrollReleaseSchema(today), {
    defaultValues: { payOn: planned >= today ? planned : today, note: '' },
    onSubmit: async (values) => {
      await releasePayroll(org.slug, run.id, { ...values, today });
      onDone();
    },
  });
  return (
    <FormDialog form={form} title={`Release payroll for ${str(run.values.month)}`} description={about(run)} submitLabel="Release" onClose={onClose}>
      <FormDate name="payOn" label="Pay on" min={today} max={dates.addDays(today, 60)} />
      <FormText name="note" label="Note (optional)" multiline minRows={2} />
    </FormDialog>
  );
}

function ReturnDialog({ run, onClose, onDone }: Props) {
  const { org } = usePortal();
  return (
    <NoteDialog
      title={`Send ${str(run.values.month)} back to HR`} description={about(run)} submitLabel="Send back" danger onClose={onClose} label="What HR should fix" missing="Tell HR what to fix." rows={2}
      save={async (note) => {
        await returnPayroll(org.slug, run.id, { note });
        onDone();
      }}
    />
  );
}
