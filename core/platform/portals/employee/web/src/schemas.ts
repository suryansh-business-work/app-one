/**
 * The forms' rules: the same limits and messages the Employee server checks, so a request it would refuse is
 * caught here first.
 */
import { dates, z } from '@dashapp/platform-ui';

export const SPAN_MAX = 92;
const dayKey = z.string().refine((v) => dates.isDay(v), 'Use a YYYY-MM-DD date');
const tooLong = (max: number) => `At most ${max} characters`;

export const leaveSchema = z
  .object({
    summary: z.string().trim().min(1, 'Say why you need the leave').max(500, tooLong(500)),
    leaveType: z.string().min(1, 'Choose a leave type'),
    startDate: dayKey,
    endDate: dayKey,
    halfDay: z.enum(['first-half', 'second-half']).nullable(),
    handover: z.string().trim().max(1000, tooLong(1000)),
  })
  .refine((v) => v.endDate >= v.startDate, { message: 'The last day cannot be before the first day', path: ['endDate'] })
  .refine((v) => !v.halfDay || v.startDate === v.endDate, { message: 'A half day must start and end on the same date', path: ['halfDay'] })
  .refine((v) => dates.calendarDays(v.startDate, v.endDate) <= SPAN_MAX, { message: `One request can cover at most ${SPAN_MAX} days`, path: ['endDate'] });

export const contactSchema = z.object({
  phone: z.string().trim().max(40, tooLong(40)),
  personalEmail: z
    .string()
    .trim()
    .max(254, tooLong(254))
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid personal email'),
  address: z.string().trim().max(500, tooLong(500)),
  emergencyContact: z.string().trim().max(120, tooLong(120)),
});

const percent = 'Completion must be between 0 and 100';
export const targetSchema = z.object({
  selfPercent: z.number({ error: percent }).min(0, percent).max(100, percent).int('Completion must be a whole number'),
  achievedValue: z.number().min(0, 'Enter 0 or more').nullable(),
  selfComment: z.string().trim().min(3, 'Say what you achieved').max(2000, tooLong(2000)),
});

export const bankSchema = z.object({
  accountName: z.string().trim().min(2, 'Enter the name on the account').max(120, 'That name is too long'),
  accountNumber: z.string().trim().regex(/^\d{6,18}$/, 'Account number is 6 to 18 digits'),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC (e.g. HDFC0001234)'),
  bankName: z.string().trim().max(80, 'That bank name is too long'),
  reason: z.string().trim().max(1000, tooLong(1000)),
});

export const EXPENSE_CATEGORIES = [
  { value: 'travel', label: 'Travel' },
  { value: 'meals', label: 'Meals' },
  { value: 'accommodation', label: 'Accommodation' },
  { value: 'office-supplies', label: 'Office supplies' },
  { value: 'software', label: 'Software' },
  { value: 'training', label: 'Training' },
  { value: 'other', label: 'Other' },
] as const;

export const expenseSchema = z.object({
  description: z.string().trim().min(1, 'Say what the money was spent on').max(1000, 'Too long'),
  date: dayKey.refine((v) => v <= dates.todayKey(), 'The spend date cannot be in the future'),
  category: z.string().min(1, 'Pick a category'),
  amount: z
    .string()
    .trim()
    .refine((raw) => Number(raw) > 0, 'Enter an amount greater than 0'),
  receipt: z
    .string()
    .trim()
    .max(2048, 'Too long')
    .refine((v) => !v || /^https?:\/\//.test(v), 'Enter a link starting with https://'),
  notes: z.string().trim().max(1000, 'Too long'),
});
