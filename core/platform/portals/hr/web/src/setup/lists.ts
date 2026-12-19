/**
 * The lists a company is set up with (`setup.rs`): what the server answers, what an entry of each list holds, and the
 * rules of its form, the same as the server's.
 */
import { rules, y, type Choices, type FormOption } from '@dashapp/platform-ui';
import { hrDelete, hrPost, hrPut, text, type Rec } from '../api.ts';

export type Kind = 'department' | 'position' | 'team' | 'grade' | 'shift' | 'location' | 'employment-type' | 'leave-terms';
export type Entry = { id: string; name: string; values: Record<string, unknown>; active: boolean; version: number; people: number };
export type Setup = { lists: Record<Kind, Entry[]>; countries: FormOption[]; leaveTypes: FormOption[] };

const at = (kind: Kind, id?: string) => `setup/${kind}${id ? `/${encodeURIComponent(id)}` : ''}`;
export const saveEntry = (org: string, kind: Kind, entry: Entry | null, body: { name: string; active: boolean; values: Record<string, unknown> }) =>
  entry ? hrPut<Entry>(org, at(kind, entry.id), { ...body, version: entry.version }) : hrPost<Entry>(org, at(kind), body);
export const removeEntry = (org: string, kind: Kind, id: string) => hrDelete(org, at(kind, id));

type Holds = 'text' | 'area' | 'money' | 'whole' | 'days' | 'time' | 'switch' | 'pick';
/** Where a picked value comes from. */
export type Source = 'department' | 'position' | 'team' | 'grade' | 'shift' | 'people' | 'countries' | 'leaveTypes' | 'employmentTypes' | 'zones';
export type Field = {
  key: string; label: string; holds: Holds; from?: Source; required?: string; hint?: string; max?: number;
  /** Hidden in the table until someone shows the column. */
  extra?: boolean;
  usual?: boolean;
};

const CODE: Field = { key: 'code', label: 'Code', holds: 'text', max: 20 };
const ABOUT: Field = { key: 'description', label: 'Description', holds: 'area', max: 500, extra: true };
const PAY: Field[] = [{ key: 'minPay', label: 'Lowest pay', holds: 'money' }, { key: 'maxPay', label: 'Highest pay', holds: 'money' }];

export type List = { kind: Kind; title: string; one: string; about: string; fields: Field[] };

export const LISTS: List[] = [
  {
    kind: 'department', title: 'Departments', one: 'department', about: 'A new name is also written to everyone who works in the department.',
    fields: [CODE, { key: 'head', label: 'Head', holds: 'pick', from: 'people' }, ABOUT],
  },
  {
    kind: 'position', title: 'Positions', one: 'position', about: 'The jobs a department has, with their grade, pay range and how many people it plans for.',
    fields: [
      { key: 'department', label: 'Department', holds: 'pick', from: 'department', required: 'Choose the department.' }, CODE,
      { key: 'grade', label: 'Grade', holds: 'pick', from: 'grade' }, { key: 'employmentType', label: 'Employment type', holds: 'pick', from: 'employmentTypes' },
      { key: 'headcount', label: 'Seats planned', holds: 'whole', max: 10_000 }, ...PAY, ABOUT,
    ],
  },
  {
    kind: 'team', title: 'Teams', one: 'team', about: 'People who work together, in one department or across several.',
    fields: [{ key: 'department', label: 'Department', holds: 'pick', from: 'department' }, { key: 'lead', label: 'Lead', holds: 'pick', from: 'people' }, ABOUT],
  },
  { kind: 'grade', title: 'Grades', one: 'grade', about: 'Levels of seniority with the pay they allow.', fields: [CODE, { key: 'level', label: 'Level', holds: 'whole', max: 100, hint: 'A higher number is more senior.' }, ...PAY] },
  {
    kind: 'shift', title: 'Shifts', one: 'shift', about: 'Working times. A shift that ends before it starts runs over midnight.',
    fields: [
      CODE, { key: 'starts', label: 'Starts', holds: 'time', required: 'Say when it starts.' }, { key: 'ends', label: 'Ends', holds: 'time', required: 'Say when it ends.' },
      { key: 'breakMinutes', label: 'Break (minutes)', holds: 'whole', max: 480 }, { key: 'graceMinutes', label: 'Late by at most (minutes)', holds: 'whole', max: 240, hint: 'Arriving this much later still counts as on time.' },
    ],
  },
  {
    kind: 'location', title: 'Locations', one: 'location', about: 'Offices and other places of work. A new name is also written to everyone who works there.',
    fields: [
      CODE, { key: 'address', label: 'Address', holds: 'area', max: 500, extra: true }, { key: 'city', label: 'City', holds: 'text', max: 80 }, { key: 'region', label: 'State or region', holds: 'text', max: 80 },
      { key: 'country', label: 'Country', holds: 'pick', from: 'countries' }, { key: 'timeZone', label: 'Time zone', holds: 'pick', from: 'zones', extra: true },
    ],
  },
  {
    kind: 'employment-type', title: 'Employment types', one: 'employment type', about: 'The types themselves are kept under Lists. Here you say which of them payroll pays.',
    fields: [CODE, { key: 'payrollEligible', label: 'Paid in payroll', holds: 'switch', usual: true, hint: 'Off: people of this type are left out of payroll runs.' }, ABOUT],
  },
];

export const TERMS: List = {
  kind: 'leave-terms', title: 'Leave by country', one: 'leave rule', about: 'Where a country has its own days for a leave type. Everywhere else the leave type’s own days count.',
  fields: [
    { key: 'country', label: 'Country', holds: 'pick', from: 'countries', required: 'Choose the country.' },
    { key: 'leaveType', label: 'Leave type', holds: 'pick', from: 'leaveTypes', required: 'Choose the leave type.' },
    { key: 'offered', label: 'Offered in this country', holds: 'switch', usual: true, hint: 'Off: people there cannot ask for this leave.' },
    { key: 'annualQuota', label: 'Days a year', holds: 'days', required: 'Enter the days a year.' },
    { key: 'carryForwardMax', label: 'Days carried to the next year at most', holds: 'days', required: 'Enter the days that carry over, or 0.' },
  ],
};

/** A list of these names an entry by its values, not by a name of its own. */
const UNNAMED = new Set<Kind>(['leave-terms', 'employment-type']);
export const isNamed = (kind: Kind) => !UNNAMED.has(kind);

const ruleOf = (f: Field) => {
  switch (f.holds) {
    case 'money': return rules.money();
    case 'whole': return rules.whole(0, f.max!).notRequired();
    case 'days': return y.number().required(f.required).min(0).max(365).test('half', 'Use whole or half days', (v) => Number.isInteger(v! * 2));
    case 'switch': return y.boolean().required();
    default: return f.required ? rules.text(f.max).required(f.required) : rules.text(f.max);
  }
};

export function schemaOf({ kind, one, fields }: List) {
  const shape = Object.fromEntries(fields.map((f) => [f.key, ruleOf(f)]));
  return y.object({ ...shape, ...(isNamed(kind) ? { name: rules.text(80).required(`Name the ${one}.`) } : {}), active: y.boolean().required() })
    .test('pay', (v: Record<string, unknown>, context) => {
      if (typeof v.minPay === 'number' && typeof v.maxPay === 'number' && v.maxPay < v.minPay) return context.createError({ path: 'maxPay', message: 'The highest pay is below the lowest' });
      return v.starts && v.starts === v.ends ? context.createError({ path: 'ends', message: 'A shift cannot end when it starts' }) : true;
    });
}

/** What the form of an entry starts with: every value as its input holds it. */
export function startOf({ fields }: List, entry: Entry | null): Record<string, string | boolean> {
  const value = (f: Field) => entry?.values[f.key] ?? null;
  const own = fields.map((f) => [f.key, f.holds === 'switch' ? (value(f) ?? f.usual) === true : String(value(f) ?? '')]);
  return { name: entry?.name ?? '', active: entry?.active ?? true, ...Object.fromEntries(own) };
}

/** The choices of every source, the entries switched off left out unless `kept` has them. */
export function sources(setup: Setup, people: Rec[], employment: Choices) {
  const entries = (kind: Kind, kept: string) => setup.lists[kind].filter((e) => e.active || e.id === kept).map((e) => ({ value: e.id, label: e.name }));
  return (from: Source, kept = ''): readonly FormOption[] => {
    switch (from) {
      case 'people': return people.filter((p) => p.values.status !== 'exited' || p.id === kept).map((p) => ({ value: p.id, label: text(p, 'name') }));
      case 'countries': return setup.countries;
      case 'leaveTypes': return setup.leaveTypes;
      case 'employmentTypes': return employment.offered(kept);
      case 'zones': return ZONES;
      default: return entries(from, kept);
    }
  };
}
export type Sources = ReturnType<typeof sources>;

export const ZONES = Intl.supportedValuesOf('timeZone').map((zone) => ({ value: zone, label: zone }));
export const labelIn = (options: readonly FormOption[], value: unknown) => options.find((o) => o.value === value)?.label ?? '';
