/** The profile's dialogs: personal details, job change, pay revision, bank details, exit, cancel exit and rehire. */
import { FormDialog, check, dates, orgCurrency, useChoices } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import { useState } from 'react';
import { hrPost, num, parseJson, text, type CompLine, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { JOB_REASON, choicesOf, options } from '../labels.ts';
import { contactParts } from './contact.ts';
import { BankFields, JobFields, PersonalFields } from './fields.tsx';
import { PayFields } from './PayLines.tsx';
import { PersonPicker } from './PersonPicker.tsx';
import {
  EMPTY_BANK, bankChangeSchema, emptyPay, exitSchema, jobChangeSchema, paySchema, personalSchema, reasonSchema, rehireSchema,
  type BankValues, type ExitValues, type JobValues, type PayValues, type PersonalValues,
} from './schemas.ts';
import { fromTemplate, type TemplateLine } from './template.ts';

type Base = Readonly<{ org: string; employee: Rec; onClose: () => void; onDone: () => void }>;
type JobLists = Readonly<{ managers: Rec[]; departments: string[]; locations: string[] }>;

/** The job on record, as the form's strings. */
const jobOf = (employee: Rec, employmentType: string): JobValues => ({
  email: text(employee, 'email'), jobTitle: text(employee, 'jobTitle'), department: text(employee, 'department'), location: text(employee, 'location'),
  managerId: text(employee, 'manager'), employmentType: text(employee, 'employmentType') || employmentType, joinDate: text(employee, 'joinDate'),
  probationEndDate: text(employee, 'probationEndDate'), noticePeriodDays: String(num(employee, 'noticePeriodDays') ?? 30),
});

/** Server field errors under the form's keys: the job's fields sit in the `job.` group, `own` do not. */
const jobErrors = (fields: Record<string, string>, own: string[]) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [own.includes(k) ? k : `job.${k}`, v]));

/** Checks `values` with `schema`; on success posts the parsed body to `path`, else shows the messages. */
function useSubmit(org: string, path: string, onDone: () => void) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async (result: { ok: boolean; value: unknown; errors: Record<string, string> }) => {
    setErrors(result.errors);
    if (!result.ok) return;
    await hrPost(org, path, result.value);
    onDone();
  };
  return { errors, setErrors, submit };
}

export function PersonalDialog({ org, employee, onClose, onDone }: Base) {
  const [values, setValues] = useState<PersonalValues>({
    name: text(employee, 'name'), phone: text(employee, 'phone'), personalEmail: text(employee, 'personalEmail'),
    dateOfBirth: text(employee, 'dateOfBirth'), gender: text(employee, 'gender'), address: text(employee, 'address'), permanentAddress: text(employee, 'permanentAddress'),
    ...contactParts(text(employee, 'emergencyContact')),
  });
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/personal`, onDone);
  return (
    <FormDialog title="Edit personal details" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => submit(check(personalSchema(), values))}>
      <PersonalFields value={values} onChange={setValues} errors={errors} />
    </FormDialog>
  );
}

export function JobDialog({ org, employee, onClose, onDone, managers, departments, locations }: Base & JobLists) {
  const employment = useChoices('employees', 'employmentType');
  const [job, setJob] = useState<JobValues>(() => jobOf(employee, employment.initial('full-time')));
  const [reason, setReason] = useState('promotion');
  const [effectiveDate, setEffectiveDate] = useState(dates.todayKey());
  const [note, setNote] = useState('');
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/job`, onDone);
  return (
    <FormDialog title="Change job" onClose={onClose} onFieldErrors={(f) => setErrors(jobErrors(f, ['reason', 'effectiveDate', 'note']))}
      onSubmit={() => submit(check(jobChangeSchema(), { job, reason, effectiveDate, note }))}>
      <JobFields value={job} onChange={setJob} errors={errors} prefix="job." managers={managers} departments={departments} locations={locations} withJoinDate={false} />
      <Row>
        <Choice label="Reason for the change" value={reason} onChange={setReason} options={options(JOB_REASON)} error={errors.reason} />
        <Field label="Effective date" type="date" value={effectiveDate} onChange={setEffectiveDate} error={errors.effectiveDate} help="Today or earlier." />
      </Row>
      <Field label="Note (optional)" value={note} onChange={setNote} error={errors.note} help="Kept in the employee’s history." multiline />
    </FormDialog>
  );
}

export function PayDialog({ org, employee, onClose, onDone, template, revisions }: Base & Readonly<{ template: TemplateLine[]; revisions: Rec[] }>) {
  const [values, setValues] = useState<PayValues>(() => {
    const today = dates.todayKey();
    const empty = emptyPay(today, 'revision');
    // The pay in force is what a revision changes; without one, the salary template.
    const current = revisions.find((r) => text(r, 'effectiveFrom') <= today);
    const lines = parseJson<CompLine[]>(current?.values.lines, []);
    if (lines.length) return { ...empty, currency: text(current, 'currency') || orgCurrency(), lines: fromTemplate(lines) };
    return template.length ? { ...empty, lines: fromTemplate(template) } : empty;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const r = check(paySchema(), values);
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `employees/${employee.id}/compensation`, r.value);
    onDone();
  };
  return (
    <FormDialog title="Revise pay" maxWidth="md" onClose={onClose} onFieldErrors={setErrors} onSubmit={save}>
      <PayFields value={values} onChange={setValues} errors={errors} template={template} />
    </FormDialog>
  );
}

export function BankDialog({ org, employee, onClose, onDone }: Base) {
  const [bank, setBank] = useState<BankValues>({
    ...EMPTY_BANK, accountName: text(employee, 'bankAccountName'), ifsc: text(employee, 'ifsc'), bankName: text(employee, 'bankName'),
    pan: text(employee, 'pan'), uan: text(employee, 'uan'),
  });
  const [reason, setReason] = useState('');
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/bank`, onDone);
  return (
    <FormDialog title="Edit bank details" onClose={onClose} onFieldErrors={(f) => setErrors(Object.fromEntries(Object.entries(f).map(([k, v]) => [k === 'reason' ? k : `bank.${k}`, v])))}
      onSubmit={() => submit(check(bankChangeSchema(), { bank, reason }))}>
      <BankFields value={bank} onChange={setBank} errors={errors} prefix="bank." />
      <Field label="Reason" value={reason} onChange={setReason} error={errors.reason} multiline />
    </FormDialog>
  );
}

export function ExitDialog({ org, employee, onClose, onDone, managers, reports }: Base & Readonly<{ managers: Rec[]; reports: number }>) {
  const kinds = useChoices('employees', 'exitType');
  const [values, setValues] = useState<ExitValues>({ exitType: kinds.initial('resignation'), resignationDate: '', exitDate: '', reason: '', eligibleForRehire: true, handOverTo: '' });
  const notice = num(employee, 'noticePeriodDays');
  const set = <K extends keyof ExitValues>(key: K) => (v: ExitValues[K]) => setValues((c) => ({ ...c, [key]: v }));
  // The last day follows from the resignation and the notice period until someone chooses another one.
  const lastDay = (resignation: string) => (notice !== null && dates.isDay(resignation) ? dates.addDays(resignation, notice) : '');
  const resigned = (resignationDate: string) =>
    setValues((c) => ({ ...c, resignationDate, exitDate: c.exitDate === lastDay(c.resignationDate) ? lastDay(resignationDate) : c.exitDate }));
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/exit`, onDone);
  return (
    <FormDialog title="Record exit" danger submitLabel="Record exit" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => submit(check(exitSchema(text(employee, 'joinDate'), reports > 0), values))}>
      <Choice label="Exit type" value={values.exitType} onChange={set('exitType')} options={choicesOf(kinds, values.exitType)} error={errors.exitType} />
      <Row>
        <Field label="Resignation date" type="date" value={values.resignationDate} onChange={resigned} error={errors.resignationDate} />
        <Field label="Last working day" type="date" value={values.exitDate} onChange={set('exitDate')} error={errors.exitDate} required
          help="A date before today ends the employment now; otherwise notice is served until then." />
      </Row>
      {reports > 0 && (
        <PersonPicker label="Their reports go to" value={values.handOverTo} onChange={set('handOverTo')} people={managers} error={errors.handOverTo}
          help={`${reports} ${reports === 1 ? 'person reports' : 'people report'} to ${text(employee, 'name')} and ${reports === 1 ? 'moves' : 'move'} to this person now.`} />
      )}
      <Field label="Reason" value={values.reason} onChange={set('reason')} error={errors.reason} multiline />
      <FormControlLabel control={<Checkbox checked={values.eligibleForRehire} onChange={(e) => set('eligibleForRehire')(e.target.checked)} />} label="Eligible for rehire" />
    </FormDialog>
  );
}

export function CancelExitDialog({ org, employee, onClose, onDone }: Base) {
  const [reason, setReason] = useState('');
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/exit/cancel`, onDone);
  return (
    <FormDialog title="Cancel exit" submitLabel="Cancel exit" onClose={onClose} onFieldErrors={setErrors}
      description={`Keep ${text(employee, 'name')}? Their exit on ${text(employee, 'exitDate')} is cancelled.`}
      onSubmit={() => submit(check(reasonSchema, { reason }))}>
      <Field label="Reason" value={reason} onChange={setReason} error={errors.reason} multiline />
    </FormDialog>
  );
}

export function RehireDialog({ org, employee, onClose, onDone, managers, departments, locations }: Base & JobLists) {
  const employment = useChoices('employees', 'employmentType');
  const [job, setJob] = useState<JobValues>(() => ({ ...jobOf(employee, employment.initial('full-time')), joinDate: '', probationEndDate: '' }));
  const [reason, setReason] = useState('');
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/rehire`, onDone);
  // Their old manager may have left meanwhile; then they report to nobody until someone is chosen.
  const gone = managers.length > 0 && !managers.some((m) => m.id === job.managerId);
  const value = gone ? { ...job, managerId: '' } : job;
  return (
    <FormDialog title="Rehire" submitLabel="Rehire" onClose={onClose} onFieldErrors={(f) => setErrors(jobErrors(f, ['reason']))}
      description={`${text(employee, 'name')} keeps their record and code, and can use the Employee portal again.`}
      onSubmit={() => submit(check(rehireSchema(text(employee, 'exitDate') || null), { job: value, reason }))}>
      <JobFields value={value} onChange={setJob} errors={errors} prefix="job." managers={managers} departments={departments} locations={locations} />
      <Field label="Reason" value={reason} onChange={setReason} error={errors.reason} multiline />
    </FormDialog>
  );
}
