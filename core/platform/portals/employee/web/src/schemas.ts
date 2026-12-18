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

const EMERGENCY = [['emergencyName', 'Enter their name'], ['emergencyRelation', 'Say who they are to you'], ['emergencyPhone', 'Enter their phone number']] as const;
const contactFields = z.object({
  phone: z.string().trim().max(40, tooLong(40)),
  personalEmail: z
    .string()
    .trim()
    .max(254, tooLong(254))
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid personal email'),
  address: z.string().trim().max(500, tooLong(500)),
  permanentAddress: z.string().trim().max(500, tooLong(500)),
  emergencyName: z.string().trim().max(120, tooLong(120)),
  emergencyRelation: z.string().trim().max(40, tooLong(40)),
  emergencyPhone: z.string().trim().max(20, tooLong(20)),
});
/** An emergency contact is whole or left out. */
export const contactSchema = contactFields.superRefine((v, ctx) => {
  if (!EMERGENCY.some(([key]) => v[key])) return;
  for (const [key, message] of EMERGENCY) if (!v[key]) ctx.addIssue({ code: 'custom', path: [key], message });
});

const percent = 'Completion must be between 0 and 100';
export const targetSchema = z.object({
  selfPercent: z.number({ error: percent }).min(0, percent).max(100, percent).int('Completion must be a whole number'),
  achievedValue: z.number().min(0, 'Enter 0 or more').nullable(),
  selfComment: z.string().trim().min(3, 'Say what you achieved').max(2000, tooLong(2000)),
  achievements: z.array(z.object({ title: z.string().trim().min(1, 'Name it').max(120, tooLong(120)), details: z.string().trim().max(2000, tooLong(2000)) })).max(30, 'At most 30 achievements'),
});

export const teamDecisionSchema = z
  .object({ decision: z.enum(['approved', 'declined']), note: z.string().trim().max(500, tooLong(500)) })
  .refine((v) => v.decision === 'approved' || v.note.length >= 3, { message: 'Say why you decline it', path: ['note'] });

export const bankSchema = z.object({
  accountName: z.string().trim().min(2, 'Enter the name on the account').max(120, 'That name is too long'),
  accountNumber: z.string().trim().regex(/^\d{6,18}$/, 'Account number is 6 to 18 digits'),
  confirmNumber: z.string().trim(),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC (e.g. HDFC0001234)'),
  bankName: z.string().trim().max(80, 'That bank name is too long'),
  reason: z.string().trim().max(1000, tooLong(1000)),
}).refine((v) => v.confirmNumber === v.accountNumber, { message: 'The two account numbers are not the same', path: ['confirmNumber'] });

export const expenseSchema = z.object({
  description: z.string().trim().min(1, 'Say what the money was spent on').max(1000, 'Too long'),
  date: dayKey.refine((v) => v <= dates.todayKey(), 'The spend date cannot be in the future'),
  category: z.string().min(1, 'Pick a category'),
  amount: z
    .string()
    .trim()
    .refine((raw) => Number(raw) > 0, 'Enter an amount greater than 0'),
  merchant: z.string().trim().max(200, tooLong(200)),
  paymentMethod: z.string(),
  billNumber: z.string().trim().max(120, tooLong(120)),
  notes: z.string().trim().max(1000, 'Too long'),
});
