/** Payroll inputs: a run's month, one-off adjustments, holds and sending an approved run back. */
import { dates, z } from '@dashapp/platform-ui';

export const PAYROLL_LIMITS = { labelMax: 60, noteMax: 500, amountMax: 100_000_000 } as const;
const P = PAYROLL_LIMITS;

const requiredNote = (message: string) => z.string().trim().min(3, message).max(P.noteMax, `At most ${P.noteMax} characters`);

export const prepareSchema = z.object({
  month: z.string()
    .refine((v) => dates.parseMonth(v) !== null, 'Choose a month')
    .refine((v) => dates.parseMonth(v) === null || v <= dates.shiftMonth(dates.todayKey().slice(0, 7), 1), 'Prepare payroll at most one month ahead'),
});

export type AdjustmentValues = { label: string; kind: 'earning' | 'deduction'; amount: string; note: string };

export const adjustmentSchema = z
  .object({
    label: z.string().trim().min(1, 'Name the adjustment').max(P.labelMax, `At most ${P.labelMax} characters`),
    kind: z.enum(['earning', 'deduction']),
    amount: z
      .string()
      .trim()
      .refine((v) => v !== '' && Number.isFinite(Number(v)), 'Enter an amount above zero')
      .transform(Number)
      .refine((v) => v > 0, 'Enter an amount above zero')
      .refine((v) => v <= P.amountMax, 'That amount is too large')
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most two decimals'),
    note: z.string().trim().max(P.noteMax, `At most ${P.noteMax} characters`),
  })
  .transform((v) => ({ label: v.label, kind: v.kind, amount: v.amount, ...(v.note ? { note: v.note } : {}) }));

export const holdSchema = z.object({ reason: requiredNote('Say why this salary is held') });
export const returnSchema = z.object({ note: requiredNote('Say what needs to change') });
