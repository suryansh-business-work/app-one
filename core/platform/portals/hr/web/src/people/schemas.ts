/**
 * The employee forms' rules: the same ones the HR desk re-checks on every write, so anything it would refuse is marked
 * here first, on the field that is wrong. Each schema reads the form's strings and transforms into the API's input.
 */
import { dates, z, orgCurrency } from '@dashapp/platform-ui';
import type { CompLine, CompTotals, LineKind } from '../api.ts';
import { contactLine, hasNumber, type ContactValues } from './contact.ts';

export const EMPLOYEE_LIMITS = {
  nameMax: 60,
  titleMax: 120,
  departmentMax: 80,
  locationMax: 80,
  addressMax: 500,
  relationMax: 40,
  noteMax: 1000,
  codeMax: 24,
  componentsMax: 20,
  componentLabelMax: 60,
  amountMax: 100_000_000,
  noticeDaysMax: 365,
  bankNameMax: 80,
  minAgeYears: 14,
} as const;
const L = EMPLOYEE_LIMITS;

export const MSG = {
  required: 'This field is required',
  tooLong: (max: number) => `Must be at most ${max} characters`,
  dateInvalid: 'Choose a valid date',
  emailInvalid: 'Enter a valid email address',
  phoneInvalid: 'Enter 6 to 15 digits',
  probationBeforeJoining: 'Probation must end on or after the joining date',
  noticeInvalid: `Enter whole days from 0 to ${L.noticeDaysMax}`,
  codeInvalid: 'Use letters, digits and dashes',
  payLabelRequired: 'Name this pay line',
  amountInvalid: `Enter an amount from 0 to ${L.amountMax}`,
  earningRequired: 'Add at least one earning above zero',
  payLinesMax: `At most ${L.componentsMax} pay lines`,
  targetOnlyEarning: 'Only an earning can be linked to targets',
  currencyInvalid: 'Use a 3-letter currency code',
  ifscInvalid: 'Enter a valid IFSC (e.g. HDFC0001234)',
  panInvalid: 'Enter a valid PAN (e.g. ABCDE1234F)',
  uanInvalid: 'UAN is 12 digits',
  accountNumberInvalid: 'Account number is 6 to 18 digits',
  holderRequired: 'Enter the name on the account',
  lastDayBeforeResignation: 'The last working day cannot be before the resignation date',
  lastDayBeforeJoining: 'The last working day cannot be before the joining date',
  rejoinAfterExit: 'The new joining date must be after the last working day',
  futureNotAllowed: 'Choose today or an earlier date',
  payBeforeJoining: 'Pay cannot start before the joining date',
  dateOfBirth: `Must be at least ${L.minAgeYears} years old.`,
  reasonRequired: 'Say why this changes',
  handOverRequired: 'Choose who they report to next',
  contactNameRequired: 'Say who to call',
  contactPhoneRequired: 'Add their phone number, 6 to 15 digits',
  contactNoBrackets: 'Leave out brackets',
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s-]{6,20}$/;
export const ACCOUNT_NUMBER = /^\d{6,18}$/;
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const UAN = /^\d{12}$/;
const CODE = /^[A-Za-z0-9-]*$/;
const CURRENCY = /^[A-Za-z]{3}$/;

const blank = (v: string) => v.trim() || undefined;
const text = (max: number) => z.string().trim().max(max, MSG.tooLong(max));
const requiredText = (max: number) => text(max).min(1, MSG.required);
const day = z.string().refine(dates.isDay, MSG.dateInvalid);
const optionalDay = z.string().refine((v) => !v || dates.isDay(v), MSG.dateInvalid);
const digitsOnly = (v: string) => v.replace(/[\s-]/g, '');

// ---- Personal ----

export type PersonalValues = ContactValues & { name: string; phone: string; personalEmail: string; dateOfBirth: string; gender: string; address: string; permanentAddress: string };
export const EMPTY_PERSONAL: PersonalValues = {
  name: '', phone: '', personalEmail: '', dateOfBirth: '', gender: '', address: '', permanentAddress: '', contactName: '', contactRelation: '', contactPhone: '',
};

const digitCount = (v: string) => digitsOnly(v).replace('+', '').length;
const isPhone = (v: string) => PHONE.test(v) && digitCount(v) >= 6 && digitCount(v) <= 15;

export function personalSchema(today: string = dates.todayKey()) {
  return z
    .object({
      name: requiredText(L.nameMax * 2),
      phone: z.string().trim().refine((v) => !v || isPhone(v), MSG.phoneInvalid),
      personalEmail: z.string().trim().refine((v) => !v || EMAIL.test(v), MSG.emailInvalid),
      dateOfBirth: optionalDay,
      gender: z.string(),
      address: text(L.addressMax),
      permanentAddress: text(L.addressMax),
      contactName: text(L.nameMax * 2),
      contactRelation: text(L.relationMax).refine((v) => !/[()]/.test(v), MSG.contactNoBrackets),
      contactPhone: z.string().trim().refine((v) => !v || isPhone(v), MSG.phoneInvalid),
    })
    .superRefine((v, ctx) => {
      // An emergency contact needs a name and a number; an older one kept in one box may have the number in it.
      if (!v.contactName && contactLine(v)) ctx.addIssue({ code: 'custom', path: ['contactName'], message: MSG.contactNameRequired });
      if (contactLine(v) && !v.contactPhone && !hasNumber(v.contactName)) ctx.addIssue({ code: 'custom', path: ['contactPhone'], message: MSG.contactPhoneRequired });
      if (!v.dateOfBirth || !dates.isDay(v.dateOfBirth)) return;
      if (v.dateOfBirth >= today || yearsBetween(v.dateOfBirth, today) < L.minAgeYears) {
        ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: MSG.dateOfBirth });
      }
    })
    .transform((v) => ({
      name: v.name,
      phone: blank(v.phone),
      personalEmail: blank(v.personalEmail)?.toLowerCase(),
      dateOfBirth: blank(v.dateOfBirth),
      gender: blank(v.gender),
      address: blank(v.address),
      permanentAddress: blank(v.permanentAddress),
      emergencyContact: blank(contactLine(v)),
    }));
}

/** Whole years from one day to another, the way a birthday counts them. */
export function yearsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}

// ---- Job ----

export type JobValues = {
  email: string; jobTitle: string; department: string; location: string; managerId: string; employmentType: string;
  joinDate: string; probationEndDate: string; noticePeriodDays: string;
};
export const emptyJob = (noticeDays = 30): JobValues => ({
  email: '', jobTitle: '', department: '', location: '', managerId: '', employmentType: 'full-time', joinDate: '', probationEndDate: '', noticePeriodDays: String(noticeDays),
});

/** The job block. `withEmail` asks for the work email too (hire); a job change keeps the one on record. */
export function jobSchema(withEmail = false) {
  return z
    .object({
      email: withEmail ? z.string().trim().refine((v) => EMAIL.test(v), MSG.emailInvalid) : z.string(),
      jobTitle: requiredText(L.titleMax),
      department: text(L.departmentMax),
      location: text(L.locationMax),
      managerId: z.string(),
      employmentType: z.string().min(1, 'Choose an employment type'),
      joinDate: day,
      probationEndDate: optionalDay,
      noticePeriodDays: z.string().trim().refine((v) => /^\d+$/.test(v) && Number(v) <= L.noticeDaysMax, MSG.noticeInvalid),
    })
    .superRefine((v, ctx) => {
      if (v.probationEndDate && v.probationEndDate < v.joinDate) {
        ctx.addIssue({ code: 'custom', path: ['probationEndDate'], message: MSG.probationBeforeJoining });
      }
    })
    .transform((v) => ({
      email: withEmail ? v.email.toLowerCase() : undefined,
      jobTitle: v.jobTitle,
      department: blank(v.department),
      location: blank(v.location),
      managerId: blank(v.managerId),
      employmentType: v.employmentType,
      joinDate: v.joinDate,
      probationEndDate: blank(v.probationEndDate),
      noticePeriodDays: Number(v.noticePeriodDays),
    }));
}

// ---- Pay ----

export type PayLineValues = { label: string; kind: LineKind; amount: string; targetLinked: boolean };
export type PayValues = { currency: string; effectiveFrom: string; reason: string; note: string; lines: PayLineValues[] };
export const emptyPay = (effectiveFrom = '', reason = 'revision'): PayValues => ({
  currency: orgCurrency(), effectiveFrom, reason, note: '', lines: [{ label: 'Basic', kind: 'earning', amount: '', targetLinked: false }],
});

const payLine = z
  .object({
    label: z.string().trim().min(1, MSG.payLabelRequired).max(L.componentLabelMax, MSG.tooLong(L.componentLabelMax)),
    kind: z.enum(['earning', 'deduction', 'employer']),
    amount: z.string().trim().refine((v) => v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= L.amountMax, MSG.amountInvalid),
    targetLinked: z.boolean(),
  })
  .superRefine((line, ctx) => {
    if (line.targetLinked && line.kind !== 'earning') ctx.addIssue({ code: 'custom', path: ['targetLinked'], message: MSG.targetOnlyEarning });
  })
  .transform((line): CompLine => ({ label: line.label, kind: line.kind, amount: Number(line.amount), ...(line.targetLinked ? { targetLinked: true } : {}) }));

export function paySchema() {
  return z
    .object({
      currency: z.string().trim().refine((v) => CURRENCY.test(v), MSG.currencyInvalid),
      effectiveFrom: day,
      reason: z.enum(['hire', 'revision', 'promotion', 'correction']),
      note: text(L.noteMax),
      lines: z.array(payLine).max(L.componentsMax, MSG.payLinesMax),
    })
    .superRefine((v, ctx) => {
      if (!v.lines.some((line) => line.kind === 'earning' && line.amount > 0)) ctx.addIssue({ code: 'custom', path: ['lines'], message: MSG.earningRequired });
    })
    .transform((v) => ({ effectiveFrom: v.effectiveFrom, reason: v.reason, currency: v.currency.toUpperCase(), lines: v.lines, ...(blank(v.note) ? { note: v.note.trim() } : {}) }));
}

/** The month's totals of pay lines as typed (unparseable amounts count as 0); the same sums the server keeps. */
export function payTotals(lines: ReadonlyArray<{ kind: LineKind; amount: string | number; targetLinked?: boolean }>): CompTotals {
  const sum = (pick: (l: { kind: LineKind; targetLinked?: boolean }) => boolean) =>
    Math.round(lines.filter(pick).reduce((s, l) => s + (Number(l.amount) || 0), 0) * 100) / 100;
  const fixed = sum((l) => l.kind === 'earning' && !l.targetLinked);
  const variable = sum((l) => l.kind === 'earning' && !!l.targetLinked);
  const deductions = sum((l) => l.kind === 'deduction');
  const employer = sum((l) => l.kind === 'employer');
  const gross = Math.round((fixed + variable) * 100) / 100;
  return { fixed, variable, deductions, employer, gross, net: Math.round((gross - deductions) * 100) / 100, annualCtc: Math.round((gross + employer) * 12 * 100) / 100 };
}

// ---- Bank ----

export type BankValues = { accountName: string; accountNumber: string; ifsc: string; bankName: string; pan: string; uan: string };
export const EMPTY_BANK: BankValues = { accountName: '', accountNumber: '', ifsc: '', bankName: '', pan: '', uan: '' };

/** Bank and statutory details. `required` (the bank dialog) needs an account; in the hire they are all optional. */
export function bankSchema(required = false) {
  const upper = (rx: RegExp, message: string) => z.string().trim().refine((v) => !v || rx.test(v.toUpperCase()), message);
  return z
    .object({
      accountName: text(L.nameMax * 2),
      accountNumber: z.string().trim().refine((v) => !v || ACCOUNT_NUMBER.test(v), MSG.accountNumberInvalid),
      ifsc: upper(IFSC, MSG.ifscInvalid),
      bankName: text(L.bankNameMax),
      pan: upper(PAN, MSG.panInvalid),
      uan: z.string().trim().refine((v) => !v || UAN.test(v), MSG.uanInvalid),
    })
    .superRefine((v, ctx) => {
      const any = v.accountName || v.accountNumber || v.ifsc;
      if (!required && !any) return;
      if (!v.accountName) ctx.addIssue({ code: 'custom', path: ['accountName'], message: MSG.holderRequired });
      if (!v.accountNumber) ctx.addIssue({ code: 'custom', path: ['accountNumber'], message: MSG.accountNumberInvalid });
      if (!v.ifsc) ctx.addIssue({ code: 'custom', path: ['ifsc'], message: MSG.ifscInvalid });
    })
    .transform((v) => (v.accountNumber
      ? {
          accountName: v.accountName,
          accountNumber: v.accountNumber,
          ifsc: v.ifsc.toUpperCase(),
          ...(blank(v.bankName) ? { bankName: v.bankName } : {}),
          ...(blank(v.pan) ? { pan: v.pan.toUpperCase() } : {}),
          ...(blank(v.uan) ? { uan: v.uan } : {}),
        }
      : null));
}

// ---- Hire ----

export const codeSchema = z.string().trim().max(L.codeMax, MSG.tooLong(L.codeMax)).refine((v) => CODE.test(v), MSG.codeInvalid);

/** The pay step of a hire: the pay rules, and never before the joining date. Messages by the pay form's keys. */
export function hirePayErrors(pay: PayValues, joinDate: string): Record<string, string> {
  const parsed = paySchema().safeParse(pay);
  if (!parsed.success) {
    const out: Record<string, string> = {};
    for (const issue of parsed.error.issues) out[issue.path.map(String).join('.')] ??= issue.message;
    return out;
  }
  return joinDate && parsed.data.effectiveFrom < joinDate ? { effectiveFrom: MSG.payBeforeJoining } : {};
}

export type HireValues = { employeeCode: string; personal: PersonalValues; job: JobValues; includePay: boolean; pay: PayValues; bank: BankValues };

/** The whole hire: a valid code, the personal and job groups, pay only when added now (never before joining), bank. */
export function hireSchema(today?: string) {
  const personal = personalSchema(today);
  const job = jobSchema(true);
  const pay = paySchema();
  const bank = bankSchema(false);
  return z
    .object({
      employeeCode: codeSchema,
      personal,
      job,
      includePay: z.boolean(),
      pay: z.custom<PayValues>(),
      bank,
    })
    .superRefine((v, ctx) => {
      if (!v.includePay) return;
      for (const [key, message] of Object.entries(hirePayErrors(v.pay, v.job.joinDate))) ctx.addIssue({ code: 'custom', path: ['pay', ...key.split('.')], message });
    })
    .transform((v) => {
      const { email, ...job } = v.job;
      const body: Record<string, unknown> = { ...strip(v.personal), email, ...strip(job) };
      if (v.employeeCode) body.employeeCode = v.employeeCode.toUpperCase();
      if (v.bank) body.bank = v.bank;
      if (v.includePay) body.compensation = { ...pay.parse(v.pay), reason: 'hire' };
      return body;
    });
}

/** Drops undefined keys, so the JSON sent names only what was filled in. */
export function strip<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---- Job change, exit, rehire ----

export function jobChangeSchema(today: string = dates.todayKey()) {
  return z
    .object({
      job: jobSchema(false),
      reason: z.enum(['promotion', 'transfer', 'role-change', 'manager-change', 'correction']),
      effectiveDate: day.refine((v) => v <= today, MSG.futureNotAllowed),
      note: text(L.noteMax),
    })
    .transform((v) => {
      const { email: _email, joinDate: _join, ...job } = v.job;
      return strip({ ...job, effectiveDate: v.effectiveDate, reason: v.reason, note: blank(v.note) });
    });
}

export type ExitValues = { exitType: string; resignationDate: string; exitDate: string; reason: string; eligibleForRehire: boolean; handOverTo: string };

/** An exit: the type, the dates (never before joining or the resignation), why, rehire eligibility and, for a manager, who takes their reports. */
export function exitSchema(joinDate: string, hasReports = false) {
  return z
    .object({
      exitType: z.string().min(1, 'Choose an exit type'),
      resignationDate: optionalDay,
      exitDate: day,
      reason: text(L.noteMax),
      eligibleForRehire: z.boolean(),
      handOverTo: z.string().refine((v) => v !== '' || !hasReports, MSG.handOverRequired),
    })
    .superRefine((v, ctx) => {
      if (v.resignationDate && v.exitDate && v.exitDate < v.resignationDate) ctx.addIssue({ code: 'custom', path: ['exitDate'], message: MSG.lastDayBeforeResignation });
      if (joinDate && v.exitDate && v.exitDate < joinDate) ctx.addIssue({ code: 'custom', path: ['exitDate'], message: MSG.lastDayBeforeJoining });
    })
    .transform((v) => strip({ exitType: v.exitType, resignationDate: blank(v.resignationDate), exitDate: v.exitDate, reason: blank(v.reason), eligibleForRehire: v.eligibleForRehire, handOverTo: blank(v.handOverTo) }));
}

export const reasonSchema = z.object({ reason: z.string().trim().min(3, MSG.reasonRequired).max(L.noteMax, MSG.tooLong(L.noteMax)) });

/** A rehire: the whole job from the new joining date (after the last working day), and why. What is left empty is cleared. */
export function rehireSchema(lastWorkingDay: string | null) {
  return z
    .object({
      job: jobSchema(false),
      reason: z.string().trim().min(3, MSG.reasonRequired).max(L.noteMax, MSG.tooLong(L.noteMax)),
    })
    .superRefine((v, ctx) => {
      if (lastWorkingDay && v.job.joinDate <= lastWorkingDay) ctx.addIssue({ code: 'custom', path: ['job', 'joinDate'], message: MSG.rejoinAfterExit });
    })
    .transform((v) => {
      const { email: _email, department = '', location = '', managerId = '', ...job } = v.job;
      return strip({ ...job, department, location, managerId, reason: v.reason });
    });
}

/** The bank dialog: the account and why it changes. */
export function bankChangeSchema() {
  return z
    .object({ bank: bankSchema(true), reason: z.string().trim().min(3, MSG.reasonRequired).max(L.noteMax, MSG.tooLong(L.noteMax)) })
    .transform((v) => ({ ...v.bank, reason: v.reason }));
}
