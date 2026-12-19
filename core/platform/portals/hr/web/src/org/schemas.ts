/** The org chart's forms: a team structure, a seat in it, what the seat pays and its scorecard. */
import { rules, y } from '@dashapp/platform-ui';
import { optional } from '../rules.ts';
import type { Kra, SeatPay } from './seat.ts';

export const ORG_LIMITS = {
  nameMax: 80, titleMax: 120, departmentMax: 80, textMax: 2000, costMax: 100_000_000,
  payMax: 1_000_000_000, payLinesMax: 12, payNoteMax: 240, krasMax: 10, kpisMax: 10, kraTextMax: 500, unitMax: 24,
} as const;
const L = ORG_LIMITS;

export const structureSchema = y.object({
  name: rules.text(L.nameMax).required('Give the team a name.'),
  description: rules.textOrNull(L.textMax),
  active: y.boolean().required(),
});

export const EMPTY_SEAT = {
  title: '', kind: 'role', person: '', incomingName: '', department: '', employmentType: '', status: 'vacant',
  monthlyCost: '', sortOrder: '', responsibilities: '', notes: '',
};
export type SeatValues = typeof EMPTY_SEAT;

/** A number that may stay empty (null then, so an edit can clear it). */
const numberOrNull = () => y.number().nullable().default(null);
const COST = 'Enter an amount of 0 or more.';
const monthlyCost = numberOrNull().typeError(COST).min(0, COST).max(L.costMax, 'That amount is too large');

/** A seat as the API stores it. When it is `paid`, the cost is worked out from its pay: neither checked nor sent. */
export const seatSchema = (paid = false) => y.object({
  title: rules.text(L.titleMax).required('Give the seat a title.'),
  kind: y.string().required(),
  status: y.string().required(),
  // An AI agent fills its seat without a person.
  person: rules.textOrNull().test('who', 'Choose who fills this seat', function who(v) { return !!v || this.parent.status !== 'filled' || this.parent.kind === 'ai-agent'; }),
  incomingName: rules.textOrNull(L.titleMax),
  department: rules.textOrNull(L.departmentMax),
  employmentType: rules.textOrNull(),
  ...(paid ? {} : { monthlyCost }),
  sortOrder: numberOrNull().typeError('Enter a whole number').integer('Enter a whole number'),
  responsibilities: rules.textOrNull(L.textMax),
  notes: rules.textOrNull(L.textMax),
});

// ---- Pay ----

const PAY_AMOUNT = 'Enter an amount from 0 to 1,000,000,000';
const payAmount = () => y.number().typeError(PAY_AMOUNT).min(0, PAY_AMOUNT).max(L.payMax, PAY_AMOUNT);

export const emptyPay = () => ({ label: '', kind: 'fixed', every: 'month', amount: '', min: '', max: '', note: '' });
export type SeatPayValues = ReturnType<typeof emptyPay>;

export const paySchema = y.object({
  lines: y.array().required().of(y.object({
    label: rules.text(L.departmentMax).required('Name this pay'),
    kind: y.string<SeatPay['kind']>().required(),
    every: y.string<SeatPay['every']>().required(),
    amount: payAmount().required(PAY_AMOUNT),
    // Only a variable pay has limits; the other kind does not send them.
    min: payAmount().when('kind', ([kind], s) => (kind === 'fixed' ? s.strip() : s.max(y.ref('amount'), 'Not more than the expected amount'))),
    max: payAmount().when('kind', ([kind], s) => (kind === 'fixed' ? s.strip() : s.min(y.ref('amount'), 'Not less than the expected amount'))),
    note: optional(L.payNoteMax),
  })),
});

// ---- Scorecard ----

export const emptyKpi = () => ({ name: '', unit: '', target: '', every: 'month', weight: '' });
export const emptyKra = () => ({ title: '', description: '', weight: '', kpis: [] as Array<ReturnType<typeof emptyKpi>> });
export type KraValues = ReturnType<typeof emptyKra>;

type Weighted = ReadonlyArray<{ weight?: string | number }>;
/** What the weights of a list come to, in hundredths of a percent. */
export const weightOf = (rows: Weighted): number => Math.round(rows.reduce((sum, r) => sum + (Number(r.weight) || 0), 0) * 100) / 100;
const addUp = (rows: Weighted) => rows.length === 0 || weightOf(rows) === 100;

const WEIGHT = 'Enter a weight from 0 to 100';
const weight = y.number().typeError(WEIGHT).required(WEIGHT).min(0, WEIGHT).max(100, WEIGHT);

const kpi = y.object({
  name: rules.text(L.titleMax).required('Name this KPI'),
  unit: rules.textOrNull(L.unitMax),
  target: numberOrNull(),
  every: y.string<Kra['kpis'][number]['every']>().required(),
  weight,
});
const kra = y.object({
  title: rules.text(L.titleMax).required('Name this key result area'),
  description: rules.textOrNull(L.kraTextMax),
  weight,
  kpis: y.array().required().of(kpi).test('sum', 'The weights of these KPIs must add up to 100.', addUp),
});

/** The weights of the key result areas add up to 100, and so do the KPIs' inside each. */
export const scorecardSchema = y.object({
  kras: y.array().required().of(kra).test('sum', 'The weights of the key result areas must add up to 100.', addUp),
});
