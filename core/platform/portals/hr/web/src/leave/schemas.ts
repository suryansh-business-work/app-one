/** Leave decisions and balance adjustments: the HR desk's rules, checked on the field before sending. */
import { z } from '@dashapp/platform-ui';

export const LEAVE_LIMITS = { noteMax: 500, adjustMax: 365 } as const;
const L = LEAVE_LIMITS;

const optionalNote = z.string().trim().max(L.noteMax, `Must be at most ${L.noteMax} characters`);

/** Approve (a note is optional) or decline (say why, at least 3 characters). */
export const decisionSchema = z
  .object({ approve: z.boolean(), note: optionalNote })
  .refine((v) => v.approve || v.note.length >= 3, { message: 'Say why the request is declined', path: ['note'] })
  .transform((v) => (v.note ? { approve: v.approve, note: v.note } : { approve: v.approve }));

/** Cancelling a waiting or approved request always says why. */
export const cancelSchema = z.object({ note: optionalNote.refine((v) => v.length >= 3, 'Say why the leave is cancelled') });

export type AdjustValues = { employeeId: string; leaveType: string; leaveYear: string; days: string; note: string };

/** Days added (positive) or taken away (negative), in half days, with a reason. */
export const adjustmentSchema = z
  .object({
    employeeId: z.string().min(1, 'Choose the employee'),
    leaveType: z.string().min(1, 'Choose a leave type'),
    leaveYear: z.string().refine((v) => /^\d{4}$/.test(v) && Number(v) >= 2000 && Number(v) <= 2100, 'Choose a leave year'),
    days: z
      .string()
      .trim()
      .refine((v) => v !== '' && Number.isFinite(Number(v)), 'Enter a number')
      .transform(Number)
      .refine((v) => v !== 0, 'Adjust by more than zero days')
      .refine((v) => Math.abs(v) <= L.adjustMax, `Adjust by at most ${L.adjustMax} days`)
      .refine((v) => Number.isInteger(v * 2), 'Use steps of half a day'),
    note: z.string().trim().min(3, 'Say why the balance changes').max(L.noteMax, `Must be at most ${L.noteMax} characters`),
  })
  .transform((v) => ({ employeeId: v.employeeId, leaveType: v.leaveType, leaveYear: Number(v.leaveYear), days: v.days, note: v.note }));
