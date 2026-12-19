/** Hire someone in steps: personal details, job, pay, bank and IDs, then a review. */
import { FormCheckbox, formatMoney, FormSelect, FormText, KeyValues, SectionHeader, useChoices, useSchemaForm, Wizard, type WizardStep } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect } from 'react';
import { hrPost, text, useEvery, type Rec } from '../api.ts';
import { contactLine } from './contact.ts';
import { BankFields, JobFields, PersonalFields, useEmployees, useFollowing, useSettings } from './fields.tsx';
import { PayFields } from './PayLines.tsx';
import { EMPTY_BANK, EMPTY_PERSONAL, emptyPay, hireBody, hireSchema, payTotals, type HireValues } from './schemas.ts';

const BY_NAME = { sort: { field: 'name', dir: 'asc' } } as const;

/** Candidates nobody has hired or turned down. */
const isOpen = (c: Rec) => !text(c, 'employeeRecord') && !['hired', 'rejected'].includes(text(c, 'stage'));

type Props = Readonly<{ org: string; email: string; onDone: (employee: Rec) => void; onCancel: () => void }>;

export function HireWizard({ org, email, onDone, onCancel }: Props) {
  const employment = useChoices('employees', 'employmentType');
  const settings = useSettings(org);
  const managers = useEmployees(org).filter((e) => e.values.status !== 'exited');
  const candidates = (useEvery(org, 'candidates', BY_NAME).data ?? []).filter(isOpen);
  const form = useSchemaForm(hireSchema(), {
    defaultValues: {
      ...EMPTY_PERSONAL, candidateId: '', employeeCode: '', email, jobTitle: '', department: '', location: '', managerId: '', employmentType: employment.initial('full-time'),
      joinDate: '', probationEndDate: '', noticePeriodDays: '30', includePay: true, compensation: emptyPay('', 'hire'), bank: EMPTY_BANK,
    } satisfies HireValues,
    onSubmit: async (values) => onDone((await hrPost<{ employee: Rec }>(org, 'hire', hireBody(values))).employee),
  });
  const { setValue } = form;
  useEffect(() => setValue('noticePeriodDays', String(settings.noticeDays)), [setValue, settings.noticeDays]);
  // Pay starts on the joining date until someone chooses another day.
  const joined = useFollowing(form, 'compensation.effectiveFrom', (day) => day);
  const values = form.watch();

  /** Takes over what the candidate told us; what they left out stays as typed. */
  const takeOver = (id: string) => {
    const told = candidates.find((c) => c.id === id);
    for (const [name, key] of [['name', 'name'], ['phone', 'phone'], ['personalEmail', 'email'], ['jobTitle', 'role']] as const) {
      if (told && text(told, key)) setValue(name, text(told, key), { shouldValidate: name in form.errors });
    }
  };

  const steps: WizardStep[] = [
    {
      label: 'Personal',
      fields: ['candidateId', 'employeeCode', ...Object.keys(EMPTY_PERSONAL)],
      content: (
        <Stack spacing={2}>
          {candidates.length > 0 && (
            <FormSelect name="candidateId" label="From a candidate" none="No candidate" hint="Fills in what they told us, and marks them as hired." onChange={takeOver}
              options={candidates.map((c) => ({ value: c.id, label: [text(c, 'name'), text(c, 'role')].filter(Boolean).join(', ') }))} />
          )}
          <FormText name="employeeCode" label="Employee code" hint={settings.nextCode ? `Leave empty to use the next code, ${settings.nextCode}.` : 'Leave empty to use the next code.'} />
          <PersonalFields />
        </Stack>
      ),
    },
    {
      label: 'Job',
      fields: ['email', 'jobTitle', 'department', 'location', 'managerId', 'employmentType', 'joinDate', 'probationEndDate', 'noticePeriodDays'],
      content: <Stack spacing={2}><JobFields managers={managers} departments={settings.departments} locations={settings.locations} withEmail withJoinDate onJoined={joined} /></Stack>,
    },
    {
      label: 'Pay',
      optional: true,
      fields: ['includePay', 'compensation'],
      content: (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">Add pay now or later from their profile.</Typography>
          <FormCheckbox name="includePay" label="Add pay now" />
          {values.includePay && <PayFields at="compensation." template={settings.template} />}
        </Stack>
      ),
    },
    {
      label: 'Bank & IDs',
      optional: true,
      fields: ['bank'],
      content: (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">Optional — HR can add these later.</Typography>
          <BankFields at="bank." />
        </Stack>
      ),
    },
    { label: 'Review', content: <Review values={values} managerName={text(managers.find((m) => m.id === values.managerId), 'name')} /> },
  ];

  return (
    <Stack spacing={2}>
      <SectionHeader title="Add employee" description="Hire someone: their details, job and pay. They get the Employee portal as soon as you save." />
      <Wizard steps={steps} submitLabel="Hire employee" form={form} onCancel={onCancel} />
    </Stack>
  );
}

function Review({ values, managerName }: Readonly<{ values: HireValues; managerName: string }>) {
  const employment = useChoices('employees', 'employmentType');
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">Check the details, then hire.</Typography>
      <KeyValues items={[
        ['Name', values.name],
        ['Work email', values.email],
        ['Employee code', values.employeeCode.toUpperCase() || 'Next in sequence'],
        ['Job title', values.jobTitle],
        ['Department', values.department],
        ['Emergency contact', contactLine(values)],
        ['Reports to', managerName],
        ['Employment type', employment.label(values.employmentType)],
        ['Date of joining', values.joinDate],
        ['Pay', values.includePay ? `${formatMoney(payTotals(values.compensation.lines).gross)} gross a month, from ${values.compensation.effectiveFrom}` : 'No pay yet'],
        ['Bank account', values.bank.accountNumber ? `${values.bank.accountName} · ${values.bank.ifsc.toUpperCase()}` : 'No bank details yet'],
      ]} />
    </Stack>
  );
}
