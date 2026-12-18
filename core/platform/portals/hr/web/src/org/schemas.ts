/** The org chart's forms: a team structure, a seat in it, what the seat pays and its scorecard. */
import { z } from '@dashapp/platform-ui';
import type { Kra, SeatPay } from './seat.ts';

export const ORG_LIMITS = {
  nameMax: 80, titleMax: 120, departmentMax: 80, textMax: 2000, costMax: 100_000_000,
  payMax: 1_000_000_000, payLinesMax: 12, payNoteMax: 240, krasMax: 10, kpisMax: 10, kraTextMax: 500, unitMax: 24,
} as const;
const L = ORG_LIMITS;

const optionalText = (max: number) => z.string().trim().max(max, `Must be at most ${max} characters`);

export type StructureValues = { name: string; description: string; active: boolean };
export const structureSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the team a name.').max(L.nameMax, `Must be at most ${L.nameMax} characters`),
    description: optionalText(L.textMax),
    active: z.boolean(),
  })
  .transform((v) => ({ ...v, description: v.description || null }));

export type SeatValues = {
  title: string; kind: string; person: string; incomingName: string; department: string; employmentType: string; status: string;
  monthlyCost: string; sortOrder: string; responsibilities: string; notes: string;
};

export const emptySeat = (): SeatValues => ({
  title: '', kind: 'role', person: '', incomingName: '', department: '', employmentType: '', status: 'vacant',
  monthlyCost: '', sortOrder: '', responsibilities: '', notes: '',
});

/** A seat's values as the API stores them; empty optional fields are sent as null so an edit can clear them. */
export const seatSchema = z
  .object({
    title: z.string().trim().min(1, 'Give the seat a title.').max(L.titleMax, `Must be at most ${L.titleMax} characters`),
    kind: z.enum(['head', 'department', 'role', 'ai-agent'], 'Choose a kind'),
    person: z.string(),
    incomingName: optionalText(L.titleMax),
    department: optionalText(L.departmentMax),
    employmentType: z.string(),
    status: z.enum(['filled', 'vacant', 'optional'], 'Choose a status'),
    monthlyCost: z.string().trim().refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), 'Enter an amount of 0 or more.')
      .refine((v) => v === '' || Number(v) <= L.costMax, 'That amount is too large'),
    sortOrder: z.string().trim().refine((v) => v === '' || /^-?\d+$/.test(v), 'Enter a whole number'),
    responsibilities: optionalText(L.textMax),
    notes: optionalText(L.textMax),
  })
  .superRefine((v, ctx) => {
    // An AI agent fills its seat without a person.
    if (v.status === 'filled' && !v.person && v.kind !== 'ai-agent') ctx.addIssue({ code: 'custom', path: ['person'], message: 'Choose who fills this seat' });
  })
  .transform((v) => ({
    title: v.title,
    kind: v.kind,
    person: v.person || null,
    incomingName: v.person ? null : v.incomingName || null,
    department: v.department || null,
    employmentType: v.employmentType || null,
    status: v.status,
    monthlyCost: v.monthlyCost === '' ? null : Number(v.monthlyCost),
    sortOrder: v.sortOrder === '' ? null : Number(v.sortOrder),
    responsibilities: v.responsibilities || null,
    notes: v.notes || null,
  }));

// ---- Pay ----

const required = (message: string, max: number) => z.string().trim().min(1, message).max(max, `Must be at most ${max} characters`);
const payRange = (v: string) => Number(v) >= 0 && Number(v) <= L.payMax;
const PAY_AMOUNT = 'Enter an amount from 0 to 1,000,000,000';

export type SeatPayValues = { label: string; kind: SeatPay['kind']; every: SeatPay['every']; amount: string; min: string; max: string; note: string };
export const emptyPay = (): SeatPayValues => ({ label: '', kind: 'fixed', every: 'month', amount: '', min: '', max: '', note: '' });

const payLine = z
  .object({
    label: required('Name this pay', L.departmentMax),
    kind: z.enum(['fixed', 'variable']),
    every: z.enum(['month', 'year', 'unit']),
    amount: z.string().trim().refine((v) => v !== '' && payRange(v), PAY_AMOUNT),
    min: z.string().trim().refine(payRange, PAY_AMOUNT),
    max: z.string().trim().refine(payRange, PAY_AMOUNT),
    note: optionalText(L.payNoteMax),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'fixed') return;
    if (v.min !== '' && Number(v.min) > Number(v.amount)) ctx.addIssue({ code: 'custom', path: ['min'], message: 'Not more than the expected amount' });
    if (v.max !== '' && Number(v.max) < Number(v.amount)) ctx.addIssue({ code: 'custom', path: ['max'], message: 'Not less than the expected amount' });
  })
  .transform(({ min, max, note, ...v }): SeatPay => ({
    ...v,
    amount: Number(v.amount),
    ...(v.kind === 'variable' && min !== '' ? { min: Number(min) } : {}),
    ...(v.kind === 'variable' && max !== '' ? { max: Number(max) } : {}),
    ...(note ? { note } : {}),
  }));
export const paySchema = z.object({ lines: z.array(payLine) }).transform((v) => v.lines);

// ---- Scorecard ----

export type KpiValues = { name: string; unit: string; target: string; every: 'month' | 'quarter' | 'year'; weight: string };
export type KraValues = { title: string; description: string; weight: string; kpis: KpiValues[] };
export const emptyKpi = (): KpiValues => ({ name: '', unit: '', target: '', every: 'month', weight: '' });
export const emptyKra = (): KraValues => ({ title: '', description: '', weight: '', kpis: [] });

/** What the weights of a list come to, in hundredths of a percent. */
export const weightOf = (rows: ReadonlyArray<{ weight: string }>): number => Math.round(rows.reduce((sum, r) => sum + (Number(r.weight) || 0), 0) * 100) / 100;

const weight = z.string().trim().refine((v) => v !== '' && Number(v) >= 0 && Number(v) <= 100, 'Enter a weight from 0 to 100');
const kpi = z
  .object({
    name: required('Name this KPI', L.titleMax),
    unit: optionalText(L.unitMax),
    target: z.string().trim().refine((v) => Number.isFinite(Number(v)), 'Enter a number'),
    every: z.enum(['month', 'quarter', 'year']),
    weight,
  })
  .transform((v) => ({ name: v.name, unit: v.unit || null, target: v.target === '' ? null : Number(v.target), every: v.every, weight: Number(v.weight) }));

/** The weights of the key result areas add up to 100, and so do the KPIs' inside each. */
export const scorecardSchema = z
  .object({ kras: z.array(z.object({ title: required('Name this key result area', L.titleMax), description: optionalText(L.kraTextMax), weight, kpis: z.array(kpi) })) })
  .transform((v): Kra[] => v.kras.map((k) => ({ title: k.title, description: k.description || null, weight: Number(k.weight), kpis: k.kpis })));

export function weightErrors(kras: readonly KraValues[]): Record<string, string> {
  const off = (rows: ReadonlyArray<{ weight: string }>) => rows.length > 0 && Math.abs(weightOf(rows) - 100) > 0.01;
  return {
    ...(off(kras) ? { kras: 'The weights of the key result areas must add up to 100.' } : {}),
    ...Object.fromEntries(kras.flatMap((k, i) => (off(k.kpis) ? [[`kras.${i}.kpis`, 'The weights of these KPIs must add up to 100.']] : []))),
  };
}
