/** Hire someone in steps: personal details, job, pay, bank and IDs, then a review. */
import { KeyValues, SectionHeader, Wizard, check, formatMoney, type WizardStep, useChoices } from '@dashapp/platform-ui';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrPost, text, useEvery, type Rec } from '../api.ts';
import { Choice, Field } from '../common.tsx';
import { contactLine } from './contact.ts';
import { BankFields, JobFields, PersonalFields, useEmployees, useSettings } from './fields.tsx';
import { PayFields } from './PayLines.tsx';
import { EMPTY_BANK, EMPTY_PERSONAL, bankSchema, codeSchema, emptyJob, emptyPay, hirePayErrors, hireSchema, jobSchema, payTotals, personalSchema, type HireValues } from './schemas.ts';

const BY_NAME = { sort: { field: 'name', dir: 'asc' } } as const;

/** Candidates nobody has hired or turned down. */
const isOpen = (c: Rec) => !text(c, 'employeeRecord') && !['hired', 'rejected'].includes(text(c, 'stage'));

type Props = Readonly<{ org: string; email: string; onDone: (employee: Rec) => void; onCancel: () => void }>;

export function HireWizard({ org, email, onDone, onCancel }: Props) {
  const employment = useChoices('employees', 'employmentType');
  const settings = useSettings(org);
  const employees = useEmployees(org);
  const [values, setValues] = useState<HireValues>(() => ({
    employeeCode: '', personal: EMPTY_PERSONAL, job: { ...emptyJob(30), email, employmentType: employment.initial('full-time') }, includePay: true, pay: emptyPay('', 'hire'), bank: EMPTY_BANK,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const candidates = (useEvery(org, 'candidates', BY_NAME).data ?? []).filter(isOpen);
  const [candidateId, setCandidateId] = useState('');
  const set = <K extends keyof HireValues>(key: K, value: HireValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  /** Takes over what the candidate told us; what they left out stays as typed. */
  const takeOver = (id: string) => {
    setCandidateId(id);
    const c = candidates.find((x) => x.id === id);
    if (!c) return;
    setValues((v) => ({
      ...v,
      personal: { ...v.personal, name: text(c, 'name'), phone: text(c, 'phone') || v.personal.phone, personalEmail: text(c, 'email') || v.personal.personalEmail },
      job: { ...v.job, jobTitle: text(c, 'role') || v.job.jobTitle },
    }));
  };
  // Pay starts on the joining date until someone chooses another day.
  const setJob = (job: HireValues['job']) => setValues((v) => ({
    ...v, job, pay: v.pay.effectiveFrom === v.job.joinDate ? { ...v.pay, effectiveFrom: job.joinDate } : v.pay,
  }));
  const managers = employees.filter((e) => e.values.status !== 'exited');

  // Each step checks its own group with the group's schema and shows the messages under its fields.
  const stepCheck = (prefix: string, run: () => Record<string, string>) => () => {
    const found = run();
    setErrors((current) => {
      const kept = Object.fromEntries(Object.entries(current).filter(([k]) => !k.startsWith(prefix)));
      return { ...kept, ...Object.fromEntries(Object.entries(found).map(([k, v]) => [`${prefix}${k}`, v])) };
    });
    return Object.keys(found).length === 0;
  };

  const steps: WizardStep[] = [
    {
      label: 'Personal',
      content: (
        <Stack spacing={1.5}>
          {candidates.length > 0 && (
            <Choice label="From a candidate" value={candidateId} onChange={takeOver} allowEmpty="No candidate" help="Fills in what they told us, and marks them as hired."
              options={candidates.map((c) => [c.id, [text(c, 'name'), text(c, 'role')].filter(Boolean).join(', ')])} />
          )}
          <Field label="Employee code" value={values.employeeCode} onChange={(v) => set('employeeCode', v)} error={errors.employeeCode}
            help={settings.nextCode ? `Leave empty to use the next code, ${settings.nextCode}.` : 'Leave empty to use the next code.'} />
          <PersonalFields value={values.personal} onChange={(v) => set('personal', v)} errors={errors} prefix="personal." />
        </Stack>
      ),
      validate: () => {
        const code = stepCheck('', (): Record<string, string> => {
          const [message] = Object.values(check(codeSchema, values.employeeCode).errors);
          return message ? { employeeCode: message } : {};
        })();
        const personal = stepCheck('personal.', () => check(personalSchema(), values.personal).errors)();
        return code && personal;
      },
    },
    {
      label: 'Job',
      content: (
        <Stack spacing={1.5}>
          <JobFields value={values.job} onChange={setJob} errors={errors} prefix="job." managers={managers}
            departments={settings.departments} locations={settings.locations} withEmail />
        </Stack>
      ),
      validate: stepCheck('job.', () => check(jobSchema(true), values.job).errors),
    },
    {
      label: 'Pay',
      optional: true,
      content: (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">Add pay now or later from their profile.</Typography>
          <FormControlLabel control={<Checkbox checked={values.includePay} onChange={(e) => set('includePay', e.target.checked)} />} label="Add pay now" />
          {values.includePay && <PayFields value={values.pay} onChange={(v) => set('pay', v)} errors={errors} prefix="pay." template={settings.template} hideReason />}
        </Stack>
      ),
      validate: stepCheck('pay.', () => (values.includePay ? hirePayErrors(values.pay, values.job.joinDate) : {})),
    },
    {
      label: 'Bank & IDs',
      optional: true,
      content: (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">Optional — HR can add these later.</Typography>
          <BankFields value={values.bank} onChange={(v) => set('bank', v)} errors={errors} prefix="bank." />
        </Stack>
      ),
      validate: stepCheck('bank.', () => check(bankSchema(false), values.bank).errors),
    },
    {
      label: 'Review',
      content: <Review values={values} managerName={managers.find((m) => m.id === values.job.managerId)?.values.name as string | undefined} />,
    },
  ];

  const submit = async () => {
    // Every step checked its own group before the review, so the whole hire parses here.
    const answer = await hrPost<{ employee: Rec }>(org, 'hire', { ...hireSchema().parse(values), ...(candidateId && { candidateId }) });
    onDone(answer.employee);
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title="Add employee" description="Hire someone: their details, job and pay. They get the Employee portal as soon as you save." />
      <Wizard steps={steps} submitLabel="Hire employee" onSubmit={submit} onCancel={onCancel} />
    </Stack>
  );
}

function Review({ values, managerName }: Readonly<{ values: HireValues; managerName?: string }>) {
  const employment = useChoices('employees', 'employmentType');
  const totals = payTotals(values.pay.lines);
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">Check the details, then hire.</Typography>
      <KeyValues items={[
        ['Name', values.personal.name],
        ['Work email', values.job.email],
        ['Employee code', values.employeeCode.toUpperCase() || 'Next in sequence'],
        ['Job title', values.job.jobTitle],
        ['Department', values.job.department],
        ['Emergency contact', contactLine(values.personal)],
        ['Reports to', managerName ?? ''],
        ['Employment type', employment.label(values.job.employmentType)],
        ['Date of joining', values.job.joinDate],
        ['Pay', values.includePay ? `${formatMoney(totals.gross)} gross a month, from ${values.pay.effectiveFrom}` : 'No pay yet'],
        ['Bank account', values.bank.accountNumber ? `${values.bank.accountName} · ${values.bank.ifsc.toUpperCase()}` : 'No bank details yet'],
      ]} />
    </Stack>
  );
}
