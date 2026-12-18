/** The profile's dialogs: personal details, job change, pay revision, bank details, exit, cancel exit and rehire. */
import { FormDialog, check, dates, useChoices } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import { useState } from 'react';
import { hrPost, num, text, type CompLine, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { JOB_REASON, choicesOf, options } from '../labels.ts';
import { BankFields, JobFields, PersonalFields } from './fields.tsx';
import { PayFields, fromTemplate } from './PayLines.tsx';
import {
  EMPTY_BANK, bankChangeSchema, emptyPay, exitSchema, jobChangeSchema, paySchema, personalSchema, reasonSchema, rehireSchema,
  type BankValues, type ExitValues, type JobValues, type PayValues, type PersonalValues, type RehireValues,
} from './schemas.ts';

type Base = Readonly<{ org: string; employee: Rec; onClose: () => void; onDone: () => void }>;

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
    dateOfBirth: text(employee, 'dateOfBirth'), address: text(employee, 'address'), emergencyContact: text(employee, 'emergencyContact'),
  });
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/personal`, onDone);
  return (
    <FormDialog title="Edit personal details" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => submit(check(personalSchema(), values))}>
      <PersonalFields value={values} onChange={setValues} errors={errors} />
    </FormDialog>
  );
}

export function JobDialog({ org, employee, onClose, onDone, managers, departments, locations }: Base & Readonly<{ managers: Rec[]; departments: string[]; locations: string[] }>) {
  const employment = useChoices('employees', 'employmentType');
  const [job, setJob] = useState<JobValues>({
    email: text(employee, 'email'), jobTitle: text(employee, 'jobTitle'), department: text(employee, 'department'), location: text(employee, 'location'),
    managerId: text(employee, 'manager'), employmentType: text(employee, 'employmentType') || employment.initial('full-time'), joinDate: text(employee, 'joinDate'),
    probationEndDate: text(employee, 'probationEndDate'), noticePeriodDays: String(num(employee, 'noticePeriodDays') ?? 30),
  });
  const [reason, setReason] = useState('promotion');
  const [effectiveDate, setEffectiveDate] = useState(dates.todayKey());
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/job`, onDone);
  return (
    <FormDialog title="Change job" onClose={onClose} onFieldErrors={(f) => setErrors(Object.fromEntries(Object.entries(f).map(([k, v]) => [['reason', 'effectiveDate'].includes(k) ? k : `job.${k}`, v])))}
      onSubmit={() => submit(check(jobChangeSchema(), { job, reason, effectiveDate }))}>
      <JobFields value={job} onChange={setJob} errors={errors} prefix="job." managers={managers.filter((m) => m.id !== employee.id)} departments={departments} locations={locations} withJoinDate={false} />
      <Row>
        <Choice label="Reason for the change" value={reason} onChange={setReason} options={options(JOB_REASON)} error={errors.reason} />
        <Field label="Effective date" type="date" value={effectiveDate} onChange={setEffectiveDate} error={errors.effectiveDate} help="Today or earlier." />
      </Row>
    </FormDialog>
  );
}

export function PayDialog({ org, employee, onClose, onDone, template }: Base & Readonly<{ template: CompLine[] }>) {
  const [values, setValues] = useState<PayValues>(() => {
    const empty = emptyPay(dates.todayKey(), 'revision');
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

export function ExitDialog({ org, employee, onClose, onDone }: Base) {
  const kinds = useChoices('employees', 'exitType');
  const [values, setValues] = useState<ExitValues>({ exitType: kinds.initial('resignation'), resignationDate: '', exitDate: '', reason: '', eligibleForRehire: true });
  const set = <K extends keyof ExitValues>(key: K) => (v: ExitValues[K]) => setValues((c) => ({ ...c, [key]: v }));
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/exit`, onDone);
  return (
    <FormDialog title="Record exit" danger submitLabel="Record exit" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => submit(check(exitSchema(text(employee, 'joinDate')), values))}>
      <Choice label="Exit type" value={values.exitType} onChange={set('exitType')} options={choicesOf(kinds, values.exitType)} error={errors.exitType} />
      <Row>
        <Field label="Resignation date" type="date" value={values.resignationDate} onChange={set('resignationDate')} error={errors.resignationDate} />
        <Field label="Last working day" type="date" value={values.exitDate} onChange={set('exitDate')} error={errors.exitDate} required
          help="A date before today ends the employment now; otherwise notice is served until then." />
      </Row>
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

export function RehireDialog({ org, employee, onClose, onDone }: Base) {
  const employment = useChoices('employees', 'employmentType');
  const [values, setValues] = useState<RehireValues>({ joinDate: '', jobTitle: text(employee, 'jobTitle'), department: text(employee, 'department'), employmentType: text(employee, 'employmentType'), reason: '' });
  const set = (key: keyof RehireValues) => (v: string) => setValues((c) => ({ ...c, [key]: v }));
  const { errors, setErrors, submit } = useSubmit(org, `employees/${employee.id}/rehire`, onDone);
  return (
    <FormDialog title="Rehire" submitLabel="Rehire" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => submit(check(rehireSchema(text(employee, 'exitDate') || null), values))}>
      <Field label="Date of joining" type="date" value={values.joinDate} onChange={set('joinDate')} error={errors.joinDate} required />
      <Row>
        <Field label="Job title" value={values.jobTitle} onChange={set('jobTitle')} error={errors.jobTitle} />
        <Field label="Department" value={values.department} onChange={set('department')} error={errors.department} />
      </Row>
      <Choice label="Employment type" value={values.employmentType} onChange={set('employmentType')} options={choicesOf(employment, values.employmentType)} allowEmpty="Keep as before" />
      <Field label="Reason" value={values.reason} onChange={set('reason')} error={errors.reason} multiline />
    </FormDialog>
  );
}
