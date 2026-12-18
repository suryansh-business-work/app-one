/** The employee forms' field groups (personal, job, bank), shared by the hire wizard and the profile dialogs. */
import { listQuery, moduleApi, useApi, useChoices, withQuery } from '@dashapp/platform-ui';
import { hrApi, parseJson, useEvery, type Rec, type SettingsAnswer } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { choicesOf } from '../labels.ts';
import { PersonPicker } from './PersonPicker.tsx';
import { EMPLOYEE_LIMITS as L, type BankValues, type JobValues, type PersonalValues } from './schemas.ts';
import type { TemplateLine } from './template.ts';

type Errors = Record<string, string>;

const BY_NAME = { sort: { field: 'name', dir: 'asc' } } as const;

const NOBODY: Rec[] = [];

/** Everyone on record, by name (the person pickers and the org chart). */
export const useEmployees = (org: string, enabled = true): Rec[] => useEvery(org, 'employees', BY_NAME, enabled).data ?? NOBODY;

/** The employees that match a search, by name. */
export const employeesPath = (org: string, q: string) => withQuery(moduleApi(org, 'employees'), listQuery({ q, ...BY_NAME, pageSize: 100 }));

/** HR settings, for the defaults the forms start from. */
export function useSettings(org: string, enabled = true) {
  const state = useApi<SettingsAnswer>(enabled ? hrApi(org, 'settings') : null);
  const s = state.data?.settings ?? null;
  const tags = (key: string) => (Array.isArray(s?.values[key]) ? (s?.values[key] as string[]) : []);
  return {
    ...state,
    noticeDays: typeof s?.values.defaultNoticeDays === 'number' ? s.values.defaultNoticeDays : 30,
    departments: tags('departments'),
    locations: tags('locations'),
    template: parseJson<TemplateLine[]>(s?.values.salaryTemplate, []),
    /** The next free code, as the server would give it. */
    nextCode: state.data?.nextCode ?? null,
  };
}

export function PersonalFields({ value, onChange, errors, prefix = '' }: Readonly<{ value: PersonalValues; onChange: (v: PersonalValues) => void; errors: Errors; prefix?: string }>) {
  const set = (key: keyof PersonalValues) => (v: string) => onChange({ ...value, [key]: v });
  const err = (key: string) => errors[`${prefix}${key}`];
  const genders = useChoices('employees', 'gender');
  return (
    <>
      <Field label="Name" value={value.name} onChange={set('name')} error={err('name')} required maxLength={L.nameMax * 2} />
      <Row>
        <Field label="Phone" type="tel" value={value.phone} onChange={set('phone')} error={err('phone')} />
        <Field label="Personal email" type="email" value={value.personalEmail} onChange={set('personalEmail')} error={err('personalEmail')} />
      </Row>
      <Row>
        <Field label="Date of birth" type="date" value={value.dateOfBirth} onChange={set('dateOfBirth')} error={err('dateOfBirth')} />
        <Choice label="Gender" value={value.gender} onChange={set('gender')} options={choicesOf(genders, value.gender)} allowEmpty="Not given" error={err('gender')} />
      </Row>
      <Field label="Address" value={value.address} onChange={set('address')} error={err('address')} multiline maxLength={L.addressMax} />
      <Field label="Permanent address" value={value.permanentAddress} onChange={set('permanentAddress')} error={err('permanentAddress')} help="When it is another one." multiline maxLength={L.addressMax} />
      <Row>
        <Field label="Emergency contact" value={value.contactName} onChange={set('contactName')} error={err('contactName') ?? err('emergencyContact')} help="Who to call, by name." maxLength={L.nameMax * 2} />
        <Field label="Relation" value={value.contactRelation} onChange={set('contactRelation')} error={err('contactRelation')} help="Such as brother or friend." maxLength={L.relationMax} />
      </Row>
      <Field label="Emergency phone" type="tel" value={value.contactPhone} onChange={set('contactPhone')} error={err('contactPhone')} />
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
        <PersonPicker label="Reports to" value={value.managerId} onChange={set('managerId')} people={managers} empty="Nobody" error={err('managerId')} />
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
