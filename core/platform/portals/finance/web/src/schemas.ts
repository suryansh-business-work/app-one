/** The Finance forms' checks, the same limits and messages the server enforces (server/src/rules.rs). */
import { dates, z } from '@dashapp/platform-ui';

const twoDecimals = (s: string) => !/^[^.]*\.[^.]{3}/.test(s);
const amountText = (min: number, message: string) =>
  z.string().trim().refine((s) => s !== '' && Number.isFinite(Number(s)) && Number(s) >= min, message).refine(twoDecimals, 'Use at most two decimal places.');

export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UPI_ID = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{2,64}$/;
export const ACCOUNT = /^\d{6,18}$/;
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;

/** FOOD_AND_BEVERAGE from "Food and beverage". */
export const toOptionKey = (raw: string): string =>
  raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

export const withdrawalSchema = z
  .object({
    decision: z.enum(['approve', 'partial', 'reject']),
    approvedAmount: z.string(),
    reason: z.string().trim().max(500, 'At most 500 characters.'),
    acknowledgeUnverifiedAccount: z.boolean(),
    requested: z.number(),
    verified: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.decision !== 'approve' && v.reason.length < 3) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Say why: the payee reads this.' });
    if (v.decision === 'partial') {
      const a = Number(v.approvedAmount);
      if (!v.approvedAmount.trim() || !Number.isFinite(a) || a < 1) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'Enter the amount to approve (at least 1).' });
      else if (!twoDecimals(v.approvedAmount.trim())) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'Use at most two decimal places.' });
      else if (a >= v.requested) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'A partial approval is less than what was asked for.' });
    }
    if (v.decision !== 'reject' && !v.verified && !v.acknowledgeUnverifiedAccount) {
      ctx.addIssue({ code: 'custom', path: ['acknowledgeUnverifiedAccount'], message: 'Confirm you checked this account: it is not verified.' });
    }
  });

export const releaseSchema = z
  .object({
    status: z.enum(['approved', 'rejected']),
    approvalType: z.enum(['full', 'partial']),
    approvedAmount: z.string(),
    approvalReason: z.string().trim().max(1000, 'At most 1000 characters.'),
    fundingNote: z.string().trim().max(2000, 'Keep the funding note under 2000 characters.'),
    requested: z.number(),
    collected: z.number().nullable(),
  })
  .superRefine((v, ctx) => {
    const approved = v.status === 'approved';
    const partial = approved && v.approvalType === 'partial';
    const amount = partial ? Number(v.approvedAmount) : v.requested;
    if (partial && (!v.approvedAmount.trim() || !Number.isFinite(amount))) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'Approved amount is required.' });
    else if (partial && (amount < 0 || amount > v.requested)) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'Cannot exceed the requested amount.' });
    if ((!approved || partial) && !v.approvalReason) ctx.addIssue({ code: 'custom', path: ['approvalReason'], message: 'A reason is required.' });
    const shortfall = v.collected === null ? 0 : Math.max(0, amount - v.collected);
    if (approved && shortfall > 0 && v.fundingNote.length < 10) {
      ctx.addIssue({ code: 'custom', path: ['fundingNote'], message: 'Say who funds the shortfall (at least 10 characters).' });
    }
  });

export const TRANSFER_CATEGORIES = [
  { value: 'salary', label: 'Salary' },
  { value: 'refund', label: 'Refund' },
  { value: 'reimbursement', label: 'Reimbursement' },
  { value: 'adjustment', label: 'Adjustment' },
  { value: 'other', label: 'Other' },
] as const;

export const transferSchema = z
  .object({
    recipient: z.string().trim().min(1, 'Choose who receives the money.').max(120, 'At most 120 characters.'),
    recipientEmail: z.string().trim().refine((s) => !s || (s.includes('@') && s.includes('.')), 'Enter a valid email.'),
    accountId: z.string(),
    method: z.enum(['upi', 'imps', 'neft']),
    accountHolder: z.string().trim(),
    accountNumber: z.string().trim(),
    accountNumberConfirm: z.string().trim(),
    ifsc: z.string().trim().transform((s) => s.toUpperCase()),
    upiId: z.string().trim(),
    acknowledgeCustom: z.boolean(),
    amount: amountText(1, 'Enter an amount of at least 1.'),
    category: z.enum(['salary', 'refund', 'reimbursement', 'adjustment', 'other'], { message: 'Choose a category.' }),
    reason: z.string().trim().min(3, 'Say why this money is sent.').max(300, 'At most 300 characters.'),
    notes: z.string().trim().max(1000, 'At most 1000 characters.'),
    supportingReference: z.string().trim().max(120, 'At most 120 characters.'),
    supportingUrl: z.string().trim().refine((s) => !s || /^https?:\/\//.test(s), 'Enter a link starting with https://'),
  })
  .superRefine((v, ctx) => {
    if (v.accountId) return;
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!v.acknowledgeCustom) issue('acknowledgeCustom', 'Confirm you checked this account with the recipient.');
    if (v.method === 'upi') {
      if (!UPI_ID.test(v.upiId)) issue('upiId', 'Enter a valid UPI ID (name@bank).');
      return;
    }
    if (!v.accountHolder) issue('accountHolder', 'Enter the name on the account.');
    else if (v.accountHolder.length > 120) issue('accountHolder', 'At most 120 characters.');
    if (!ACCOUNT.test(v.accountNumber)) issue('accountNumber', 'An account number is 6 to 18 digits.');
    else if (v.accountNumber !== v.accountNumberConfirm) issue('accountNumberConfirm', 'The two account numbers do not match.');
    if (!IFSC.test(v.ifsc)) issue('ifsc', 'Enter a valid IFSC (HDFC0001234).');
  });

/** A pay date from today up to 60 days ahead. */
export const payrollReleaseSchema = (today: string) =>
  z.object({
    payOn: z
      .string()
      .refine(dates.isDay, 'Pick a pay date.')
      .refine((d) => d >= today, 'The pay date cannot be in the past.')
      .refine((d) => d <= dates.addDays(today, 60), 'Pick a date within 60 days.'),
    note: z.string().trim().max(500, 'At most 500 characters.'),
  });

export const requiredNote = (max: number, missing: string) => z.object({ note: z.string().trim().min(1, missing).max(max, `At most ${max} characters.`) });

export const refundNoteSchema = z.object({ note: z.string().trim().min(3, 'Say why this is refunded.').max(500, 'At most 500 characters.') });

export const paymentRefundSchema = (left: number) =>
  refundNoteSchema.extend({
    amount: amountText(0.01, 'Enter an amount greater than 0.').refine((s) => Number(s) <= left, `At most ${left.toFixed(2)} is left to refund.`),
    mode: z.enum(['to-source', 'bank-transfer', 'upi', 'cash', 'manual']),
    kind: z.enum(['order', 'cancellation', 'goodwill', 'other']),
  });

export const failedReviewSchema = (refundable: boolean) =>
  z
    .object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(1000, 'At most 1000 characters.') })
    .superRefine((v, ctx) => {
      if (!v.note && (!refundable || v.decision === 'rejected')) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Add a note: the customer reads it.' });
    });

export const ledgerSchema = z
  .object({
    description: z.string().trim().min(1, 'Say what it was for.').max(1000, 'At most 1000 characters.'),
    date: z.string().refine(dates.isDay, 'Pick a spend date.'),
    category: z.string().min(1, 'Pick a category.'),
    amount: amountText(0.01, 'Enter an amount greater than 0.'),
    vendor: z.string().trim().max(200, 'At most 200 characters.'),
    paymentMethod: z.string().min(1, 'Pick a payment method.'),
    reference: z.string().trim().max(200, 'At most 200 characters.'),
    relatedType: z.string(),
    relatedTo: z.string().trim().max(200, 'At most 200 characters.'),
    paidBy: z.string().trim().max(200, 'At most 200 characters.'),
    compensationMethod: z.string(),
    compensatedAmount: z.string().trim(),
    compensationDate: z.string().refine((s) => !s || dates.isDay(s), 'Pick a valid date.'),
    compensationReference: z.string().trim().max(200, 'At most 200 characters.'),
    compensationRejected: z.boolean(),
    refunded: z.number(),
  })
  .superRefine((v, ctx) => {
    const amount = Number(v.amount);
    const paid = v.compensatedAmount ? Number(v.compensatedAmount) : 0;
    if (v.relatedType && !v.relatedTo) ctx.addIssue({ code: 'custom', path: ['relatedTo'], message: 'Say which one it was spent on.' });
    if (!Number.isFinite(paid) || paid < 0) ctx.addIssue({ code: 'custom', path: ['compensatedAmount'], message: 'Enter an amount of 0 or more.' });
    else if (paid > amount) ctx.addIssue({ code: 'custom', path: ['compensatedAmount'], message: 'Cannot be more than the expense.' });
    if (amount < v.refunded) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Cannot be less than the refunds already recorded.' });
  });

export const ledgerRefundSchema = (left: number) =>
  z.object({
    date: z.string().refine(dates.isDay, 'Enter a valid refund date.'),
    amount: z
      .string()
      .trim()
      .refine((s) => Number(s) > 0, 'Refund amount must be greater than 0.')
      .refine((s) => Number(s) <= left, 'Refund cannot exceed the remaining expense amount.'),
    note: z.string().trim().max(300, 'At most 300 characters.'),
  });

export const optionSchema = z.object({
  key: z.string().trim().min(1, 'Key is required.').max(60, 'At most 60 characters.').transform(toOptionKey).refine((k) => k.length > 0, 'Use letters or digits.'),
  label: z.string().trim().min(1, 'Label is required.').max(120, 'At most 120 characters.'),
  sortOrder: z.coerce.number().int('Use a whole number.'),
});

const pct = (max: number) => z.coerce.number({ message: `Enter a percentage from 0 to ${max}.` }).min(0, `Enter a percentage from 0 to ${max}.`).max(max, `Enter a percentage from 0 to ${max}.`);
const whole = (min: number, max: number) => z.coerce.number().int(`Enter a whole number from ${min} to ${max}.`).min(min, `Enter a whole number from ${min} to ${max}.`).max(max, `Enter a whole number from ${min} to ${max}.`);

/** The tax registration: any tax's name and number; Indian GST has its own number format. */
export const taxSchema = (currency: string) => z
  .object({
    taxName: z.string().trim().min(1, 'Name the tax, like GST or VAT.').max(30, 'At most 30 characters.'),
    gstRegistered: z.boolean(), gstin: z.string().trim().transform((s) => s.toUpperCase()), gstPct: pct(50),
  })
  .superRefine((v, ctx) => {
    const wrong = (message: string) => ctx.addIssue({ code: 'custom', path: ['gstin'], message });
    const indian = currency === 'INR' && v.taxName.toUpperCase() === 'GST';
    if (!v.gstin) {
      if (v.gstRegistered) wrong(`Enter the ${v.taxName} number to turn ${v.taxName} on.`);
    } else if (indian && !GSTIN.test(v.gstin)) wrong('A GSTIN is 15 characters, like 27AAAAA0000A1Z5.');
    else if (!/^[A-Z0-9][A-Z0-9 .\/-]{3,29}$/.test(v.gstin)) wrong('Use 4 to 30 letters and digits (spaces, dots, dashes and slashes are fine).');
  });

export const deductionsSchema = z.object({
  platformFeePct: pct(30),
  partnerCommissionPct: pct(100),
  supplierCommissionPct: pct(100),
  productCommissionPct: pct(50),
  channelCutPct: pct(10),
  cancellationDeductionPct: pct(100),
});

export const minimumsSchema = z.object({
  minWithdrawalPartner: whole(0, 1_000_000),
  minWithdrawalSupplier: whole(0, 1_000_000),
  minWithdrawalAffiliate: whole(0, 1_000_000),
  minWithdrawalContractor: whole(0, 1_000_000),
});

export const scheduleSchema = z.object({
  partnerPayoutMode: z.enum(['immediate', 'weekly', 'month-end']),
  supplierPayoutMode: z.enum(['immediate', 'weekly', 'month-end']),
  payoutDay: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  payoutTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time, like 18:00.'),
});

export const rentalSettingsSchema = z.object({
  rentalsEnabled: z.boolean(),
  rentalCommissionPct: pct(100),
  rentalCutoffHours: whole(0, 168),
  rentalAutoReleaseDays: whole(1, 60),
  rentRefundableOnCancel: z.boolean(),
  depositRefundable: z.boolean(),
  rentalTerms: z.string().max(50_000, 'The terms are too long.'),
});

export const startupSettingsSchema = z.object({
  cashInBank: z.coerce.number().min(0, 'Enter an amount of 0 or more.'),
  fixedExpensesMonthly: z.coerce.number().min(0, 'Enter an amount of 0 or more.'),
  adSpend: z.coerce.number().min(0, 'Enter an amount of 0 or more.'),
  manualMetrics: z.string().refine((s) => {
    if (!s.trim()) return true;
    try {
      const v: unknown = JSON.parse(s);
      return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((n) => typeof n === 'number');
    } catch {
      return false;
    }
  }, 'Use a JSON object of numbers, like {"nps": 42}.'),
});
