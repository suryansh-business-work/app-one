/** HR settings: employee codes, defaults for new hires, the working week, the leave year and the pay calendar. */
import { z } from '@dashapp/platform-ui';
import type { CompLine } from '../api.ts';
import { CALC, type Calc, type TemplateLine } from '../people/template.ts';

export const SETTINGS_LIMITS = {
  prefixMax: 6,
  digitsMin: 2,
  digitsMax: 8,
  noticeDaysMax: 365,
  probationMonthsMax: 24,
  listMax: 100,
  listItemMax: 80,
  templateMax: 20,
  templateLabelMax: 60,
  fixedMax: 100_000_000,
  backdateMax: 90,
  payDayMin: 1,
  payDayMax: 31,
  leadDaysMin: 0,
  leadDaysMax: 25,
  remindMax: 28,
} as const;
const S = SETTINGS_LIMITS;

export type TemplateRow = { label: string; kind: CompLine['kind']; calc: Calc; amount: string; targetLinked: boolean };
export type SettingsValues = {
  codePrefix: string; codeDigits: string; nextCode: string; defaultNoticeDays: string; probationMonths: string;
  departments: string[]; locations: string[]; weeklyOffDays: string[]; leaveYearStartMonth: string; backdateDays: string;
  trackingStartYear: string; payTiming: string; payDay: string; draftLeadDays: string; autoDraft: boolean; managerDecides: boolean; salaryTemplate: TemplateRow[];
  timeZone: string; targetReminders: boolean; targetRemindBefore: string; targetRemindAfter: string;
};

const whole = (min: number, max: number, message: string) =>
  z.string().trim().refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, message).transform(Number);
const range = (min: number, max: number) => `Between ${min} and ${max}`;

const templateRow = z
  .object({
    label: z.string().trim().min(1, 'Name this pay line').max(S.templateLabelMax, `Must be at most ${S.templateLabelMax} characters`),
    kind: z.enum(['earning', 'deduction', 'employer']),
    calc: z.enum(Object.keys(CALC) as [Calc, ...Calc[]]),
    amount: z.string().trim().refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= S.fixedMax), `Enter an amount from 0 to ${S.fixedMax}`),
    targetLinked: z.boolean(),
  })
  .superRefine((row, ctx) => {
    if (row.targetLinked && row.kind !== 'earning') ctx.addIssue({ code: 'custom', path: ['targetLinked'], message: 'Only an earning can be linked to targets' });
    if (row.calc.startsWith('percent') && Number(row.amount) > 100) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'A percentage is at most 100' });
  })
  .transform((row): TemplateLine => ({
    label: row.label, kind: row.kind, ...(row.calc === 'fixed' ? {} : { calc: row.calc }),
    amount: row.calc === 'balance' ? 0 : Number(row.amount || 0), ...(row.targetLinked ? { targetLinked: true } : {}),
  }));

/** The template as a whole: it starts with the basic, and one earning at most takes the balance. */
function templateProblem(rows: TemplateLine[]): string | null {
  const balances = rows.filter((r) => r.calc === 'balance');
  if (rows[0]?.calc === 'percent-of-basic' || rows[0]?.calc === 'balance') return 'The first line is the basic: give it an amount or a percentage of the CTC';
  if (balances.length > 1 || balances.some((r) => r.kind !== 'earning')) return 'Only one line can take the balance, and it must be an earning';
  return null;
}

const listItem = z.string().trim().min(1, 'This field is required').max(S.listItemMax, `Must be at most ${S.listItemMax} characters`);

export const settingsSchema = z
  .object({
    codePrefix: z.string().trim().toUpperCase().refine((v) => /^[A-Z]{1,6}$/.test(v), `Capital letters only, at most ${S.prefixMax}`),
    codeDigits: whole(S.digitsMin, S.digitsMax, range(S.digitsMin, S.digitsMax)),
    nextCode: whole(1, 99_999_999, range(1, 99_999_999)),
    defaultNoticeDays: whole(0, S.noticeDaysMax, range(0, S.noticeDaysMax)),
    probationMonths: whole(0, S.probationMonthsMax, range(0, S.probationMonthsMax)),
    departments: z.array(listItem).max(S.listMax),
    locations: z.array(listItem).max(S.listMax),
    weeklyOffDays: z.array(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])).max(6, 'Keep at least one working day in the week'),
    leaveYearStartMonth: z.string().refine((v) => /^([1-9]|1[0-2])$/.test(v), 'Choose a month'),
    backdateDays: whole(0, S.backdateMax, `Choose 0 to ${S.backdateMax} days`),
    trackingStartYear: z.string().trim().refine((v) => v === '' || (/^\d{4}$/.test(v) && Number(v) >= 2000 && Number(v) <= 2100), range(2000, 2100)),
    payTiming: z.enum(['same-month', 'next-month']),
    payDay: whole(S.payDayMin, S.payDayMax, `Choose a day from ${S.payDayMin} to ${S.payDayMax}`),
    draftLeadDays: whole(S.leadDaysMin, S.leadDaysMax, `Choose ${S.leadDaysMin} to ${S.leadDaysMax} days`),
    autoDraft: z.boolean(),
    managerDecides: z.boolean(),
    timeZone: z.string(),
    targetReminders: z.boolean(),
    targetRemindBefore: whole(0, S.remindMax, `Choose 0 to ${S.remindMax} days`),
    targetRemindAfter: whole(0, S.remindMax, `Choose 0 to ${S.remindMax} days`),
    salaryTemplate: z.array(templateRow).max(S.templateMax, `At most ${S.templateMax} pay lines`),
  })
  .superRefine((v, ctx) => {
    const problem = templateProblem(v.salaryTemplate);
    if (problem) ctx.addIssue({ code: 'custom', path: ['salaryTemplate'], message: problem });
  })
  .transform(({ trackingStartYear, salaryTemplate, ...v }) => ({
    ...v,
    departments: [...new Set(v.departments)],
    locations: [...new Set(v.locations)],
    trackingStartYear: trackingStartYear ? Number(trackingStartYear) : null,
    salaryTemplate: JSON.stringify(salaryTemplate),
  }));
