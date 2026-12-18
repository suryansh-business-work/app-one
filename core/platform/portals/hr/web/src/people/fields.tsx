/** The employee forms' field groups (personal, job, bank), shared by the hire wizard and the profile dialogs. */
import { listQuery, moduleApi, useApi, useChoices, withQuery, type RecordPage } from '@dashapp/platform-ui';
import { hrApi, parseJson, text, type CompLine, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { choicesOf } from '../labels.ts';
import { EMPLOYEE_LIMITS as L, type BankValues, type JobValues, type PersonalValues } from './schemas.ts';

type Errors = Record<string, string>;

/** Everyone on record, by name (the manager picker, the balance adjuster). */
export function useEmployees(org: string, enabled = true) {
  const state = useApi<RecordPage>(enabled ? employeesPath(org) : null);
  return state.data?.items ?? [];
}

/** The employees list path: every record of the org's employees, by name. */
export const employeesPath = (org: string, q = '', status = '') =>
  withQuery(moduleApi(org, 'employees'), listQuery({ q, filters: status ? { status } : {}, sort: { field: 'name', dir: 'asc' }, pageSize: 100 }));

/** HR settings, for the defaults the forms start from. */
export function useSettings(org: string, enabled = true) {
  const state = useApi<{ settings: Rec }>(enabled ? hrApi(org, 'settings') : null);
  const s = state.data?.settings ?? null;
  const tags = (key: string) => (Array.isArray(s?.values[key]) ? (s?.values[key] as string[]) : []);
  return {
    ...state,
    noticeDays: typeof s?.values.defaultNoticeDays === 'number' ? s.values.defaultNoticeDays : 30,
    departments: tags('departments'),
    locations: tags('locations'),
    template: parseJson<CompLine[]>(s?.values.salaryTemplate, []),
    nextCode: s ? `${text(s, 'codePrefix') || 'EMP'}-${String(typeof s.values.nextCode === 'number' ? s.values.nextCode : 1).padStart(typeof s.values.codeDigits === 'number' ? s.values.codeDigits : 4, '0')}` : null,
  };
}

export function PersonalFields({ value, onChange, errors, prefix = '' }: Readonly<{ value: PersonalValues; onChange: (v: PersonalValues) => void; errors: Errors; prefix?: string }>) {
  const set = (key: keyof PersonalValues) => (v: string) => onChange({ ...value, [key]: v });
  const err = (key: string) => errors[`${prefix}${key}`];
  return (
    <>
      <Field label="Name" value={value.name} onChange={set('name')} error={err('name')} required maxLength={L.nameMax * 2} />
      <Row>
        <Field label="Phone" type="tel" value={value.phone} onChange={set('phone')} error={err('phone')} />
        <Field label="Personal email" type="email" value={value.personalEmail} onChange={set('personalEmail')} error={err('personalEmail')} />
      </Row>
      <Row>
        <Field label="Date of birth" type="date" value={value.dateOfBirth} onChange={set('dateOfBirth')} error={err('dateOfBirth')} />
        <Field label="Emergency contact" value={value.emergencyContact} onChange={set('emergencyContact')} error={err('emergencyContact')} help="Name and phone number." />
      </Row>
      <Field label="Address" value={value.address} onChange={set('address')} error={err('address')} multiline maxLength={L.addressMax} />
    </>
  );
}

type JobProps = Readonly<{
  value: JobValues; onChange: (v: JobValues) => void; errors: Errors; prefix?: string;
  managers: Rec[]; departments: string[]; locations: string[]; withEmail?: boolean; withJoinDate?: boolean;
}>;

export function JobFields({ value, onChange, errors, prefix = '', managers, departments, locations, withEmail, withJoinDate = true }: JobProps) {
  const employment = useChoices('employees', 'employmentType');
  const set = (key: keyof JobValues) => (v: string) => onChange({ ...value, [key]: v });
  const err = (key: string) => errors[`${prefix}${key}`];
  return (
    <>
      {withEmail && <Field label="Work email" type="email" value={value.email} onChange={set('email')} error={err('email')} required help="They open the Employee portal with this email." />}
      <Field label="Job title" value={value.jobTitle} onChange={set('jobTitle')} error={err('jobTitle')} required maxLength={L.titleMax} />
      <Row>
        {departments.length
          ? <Choice label="Department" value={value.department} onChange={set('department')} options={departments.map((d) => [d, d])} allowEmpty="None" error={err('department')} />
          : <Field label="Department" value={value.department} onChange={set('department')} error={err('department')} />}
        {locations.length
          ? <Choice label="Work location" value={value.location} onChange={set('location')} options={locations.map((d) => [d, d])} allowEmpty="None" error={err('location')} />
          : <Field label="Work location" value={value.location} onChange={set('location')} error={err('location')} />}
      </Row>
      <Row>
        <Choice label="Reports to" value={value.managerId} onChange={set('managerId')} options={managers.map((m) => [m.id, text(m, 'name')])} allowEmpty="Nobody" />
        <Choice label="Employment type" value={value.employmentType} onChange={set('employmentType')} options={choicesOf(employment, value.employmentType)} error={err('employmentType')} />
      </Row>
      <Row>
        {withJoinDate && <Field label="Date of joining" type="date" value={value.joinDate} onChange={set('joinDate')} error={err('joinDate')} required />}
        <Field label="Probation ends" type="date" value={value.probationEndDate} onChange={set('probationEndDate')} error={err('probationEndDate')} />
      </Row>
      <Field label="Notice period (days)" type="number" value={value.noticePeriodDays} onChange={set('noticePeriodDays')} error={err('noticePeriodDays')} help="Defaults from HR settings." />
    </>
  );
}

export function BankFields({ value, onChange, errors, prefix = '' }: Readonly<{ value: BankValues; onChange: (v: BankValues) => void; errors: Errors; prefix?: string }>) {
  const set = (key: keyof BankValues) => (v: string) => onChange({ ...value, [key]: v });
  const err = (key: string) => errors[`${prefix}${key}`];
  return (
    <>
      <Field label="Account holder name" value={value.accountName} onChange={set('accountName')} error={err('accountName')} />
      <Row>
        <Field label="Account number" value={value.accountNumber} onChange={set('accountNumber')} error={err('accountNumber')} />
        <Field label="IFSC" value={value.ifsc} onChange={set('ifsc')} error={err('ifsc')} />
      </Row>
      <Field label="Bank name" value={value.bankName} onChange={set('bankName')} error={err('bankName')} maxLength={L.bankNameMax} />
      <Row>
        <Field label="PAN" value={value.pan} onChange={set('pan')} error={err('pan')} />
        <Field label="UAN (PF)" value={value.uan} onChange={set('uan')} error={err('uan')} />
      </Row>
    </>
  );
}
