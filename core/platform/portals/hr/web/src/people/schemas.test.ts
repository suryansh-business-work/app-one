import { check } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_BANK, EMPTY_PERSONAL, MSG, bankChangeSchema, bankSchema, codeSchema, emptyJob, emptyPay, exitSchema, hirePayErrors, hireSchema,
  jobChangeSchema, jobSchema, paySchema, payTotals, personalSchema, rehireSchema, yearsBetween, type HireValues, type PayValues,
} from './schemas.ts';

const TODAY = '2026-12-12';
const pay = (lines: PayValues['lines'], extra: Partial<PayValues> = {}): PayValues => ({ ...emptyPay('2026-12-01'), lines, ...extra });
const earning = (amount: string, label = 'Basic', targetLinked = false) => ({ label, kind: 'earning' as const, amount, targetLinked });

describe('personal details', () => {
  it('needs a name and trims the optional fields away when empty', () => {
    expect(check(personalSchema(TODAY), EMPTY_PERSONAL).errors).toEqual({ name: MSG.required });
    expect(check(personalSchema(TODAY), { ...EMPTY_PERSONAL, name: '  Asha Rao ', personalEmail: ' Asha@Mail.COM ' }).value)
      .toEqual({ name: 'Asha Rao', phone: undefined, personalEmail: 'asha@mail.com', dateOfBirth: undefined, address: undefined, emergencyContact: undefined });
  });

  it('checks the phone and the personal email', () => {
    const errors = check(personalSchema(TODAY), { ...EMPTY_PERSONAL, name: 'A', phone: '12', personalEmail: 'nope' }).errors;
    expect(errors).toEqual({ phone: MSG.phoneInvalid, personalEmail: MSG.emailInvalid });
    expect(check(personalSchema(TODAY), { ...EMPTY_PERSONAL, name: 'A', phone: '+91 98765-43210' }).ok).toBe(true);
  });

  it('needs someone at least 14 years old', () => {
    const at = (dateOfBirth: string) => check(personalSchema(TODAY), { ...EMPTY_PERSONAL, name: 'A', dateOfBirth }).errors.dateOfBirth;
    expect(at('2012-12-13')).toBe('Must be at least 14 years old.');
    expect(at('2012-12-12')).toBeUndefined();
    expect(at('2027-01-01')).toBe('Must be at least 14 years old.');
    expect(at('2026-02-30')).toBe(MSG.dateInvalid);
  });

  it('counts years like a birthday', () => {
    expect(yearsBetween('2000-06-15', '2026-06-14')).toBe(25);
    expect(yearsBetween('2000-06-15', '2026-06-15')).toBe(26);
  });
});

describe('job', () => {
  const job = { ...emptyJob(), email: 'asha@acme.com', jobTitle: 'Engineer', joinDate: '2026-12-01' };

  it('needs a title, a joining date and (on a hire) a work email', () => {
    expect(check(jobSchema(true), emptyJob()).errors).toEqual({ email: MSG.emailInvalid, jobTitle: MSG.required, joinDate: MSG.dateInvalid });
    expect(check(jobSchema(false), { ...emptyJob(), jobTitle: 'X', joinDate: '2026-01-01' }).ok).toBe(true);
  });

  it('ends probation on or after joining and keeps the notice in whole days up to 365', () => {
    expect(check(jobSchema(true), { ...job, probationEndDate: '2026-11-30' }).errors).toEqual({ probationEndDate: MSG.probationBeforeJoining });
    expect(check(jobSchema(true), { ...job, noticePeriodDays: '366' }).errors).toEqual({ noticePeriodDays: 'Enter whole days from 0 to 365' });
    expect(check(jobSchema(true), { ...job, noticePeriodDays: '1.5' }).errors).toEqual({ noticePeriodDays: 'Enter whole days from 0 to 365' });
  });

  it('sends numbers as numbers and leaves out what is empty', () => {
    expect(check(jobSchema(true), { ...job, email: 'Asha@Acme.com' }).value).toEqual({
      email: 'asha@acme.com', jobTitle: 'Engineer', department: undefined, location: undefined, managerId: undefined,
      employmentType: 'full-time', joinDate: '2026-12-01', probationEndDate: undefined, noticePeriodDays: 30,
    });
  });

  it('dates a job change today or earlier', () => {
    const input = { job: { ...job, department: 'Sales' }, reason: 'transfer', effectiveDate: '2026-12-13', note: '' };
    expect(check(jobChangeSchema(TODAY), input).errors).toEqual({ effectiveDate: MSG.futureNotAllowed });
    expect(check(jobChangeSchema(TODAY), { ...input, effectiveDate: TODAY }).value).toEqual({
      jobTitle: 'Engineer', department: 'Sales', employmentType: 'full-time', noticePeriodDays: 30, effectiveDate: TODAY, reason: 'transfer',
    });
  });
});

describe('pay', () => {
  it('needs at least one earning above zero', () => {
    expect(check(paySchema(), pay([earning('0')])).errors).toEqual({ lines: MSG.earningRequired });
    expect(check(paySchema(), pay([{ label: 'PF', kind: 'deduction', amount: '1800', targetLinked: false }])).errors).toEqual({ lines: MSG.earningRequired });
  });

  it('names every line, keeps amounts in range and links only earnings to targets', () => {
    const errors = check(paySchema(), pay([earning('50000'), { label: '', kind: 'deduction', amount: '-1', targetLinked: true }])).errors;
    expect(errors).toEqual({ 'lines.1.label': MSG.payLabelRequired, 'lines.1.amount': MSG.amountInvalid, 'lines.1.targetLinked': MSG.targetOnlyEarning });
  });

  it('allows at most 20 lines and a 3-letter currency', () => {
    expect(check(paySchema(), pay(Array.from({ length: 21 }, () => earning('1')))).errors).toEqual({ lines: MSG.payLinesMax });
    expect(check(paySchema(), pay([earning('1')], { currency: 'RUPEE' })).errors).toEqual({ currency: MSG.currencyInvalid });
  });

  it('sends the lines with numbers and the note only when written', () => {
    expect(check(paySchema(), pay([earning('50000'), earning('5000', 'Incentive', true)], { currency: 'inr', note: '' })).value).toEqual({
      effectiveFrom: '2026-12-01', reason: 'revision', currency: 'INR',
      lines: [{ label: 'Basic', kind: 'earning', amount: 50000 }, { label: 'Incentive', kind: 'earning', amount: 5000, targetLinked: true }],
    });
  });

  it('keeps a written note, trimmed', () => {
    expect(check(paySchema(), pay([earning('100')], { note: ' Annual review ' })).value).toMatchObject({ note: 'Annual review' });
  });

  it('adds up fixed, variable, deductions, employer, net and the yearly cost', () => {
    expect(payTotals([
      { kind: 'earning', amount: '50000' }, { kind: 'earning', amount: '5000', targetLinked: true },
      { kind: 'deduction', amount: '1800' }, { kind: 'employer', amount: '1800' }, { kind: 'earning', amount: 'x' },
    ])).toEqual({ fixed: 50000, variable: 5000, deductions: 1800, employer: 1800, gross: 55000, net: 53200, annualCtc: 681600 });
  });

  it('never starts hire pay before joining', () => {
    expect(hirePayErrors(pay([earning('100')], { effectiveFrom: '2026-11-30' }), '2026-12-01')).toEqual({ effectiveFrom: MSG.payBeforeJoining });
    expect(hirePayErrors(pay([earning('100')]), '2026-12-01')).toEqual({});
  });
});

describe('bank and IDs', () => {
  it('is optional in a hire but complete once started', () => {
    expect(check(bankSchema(false), EMPTY_BANK)).toEqual({ ok: true, value: null, errors: {} });
    expect(check(bankSchema(false), { ...EMPTY_BANK, ifsc: 'HDFC0001234' }).errors).toEqual({ accountName: MSG.holderRequired, accountNumber: MSG.accountNumberInvalid });
    expect(check(bankSchema(true), EMPTY_BANK).errors).toEqual({ accountName: 'Enter the name on the account', accountNumber: MSG.accountNumberInvalid, ifsc: MSG.ifscInvalid });
  });

  it('checks the account number, IFSC, PAN and UAN', () => {
    const errors = check(bankSchema(true), { accountName: 'A', accountNumber: '12345', ifsc: 'HDFC1001234', bankName: '', pan: 'ABCDE12345', uan: '123' }).errors;
    expect(errors).toEqual({ accountNumber: MSG.accountNumberInvalid, ifsc: MSG.ifscInvalid, pan: MSG.panInvalid, uan: MSG.uanInvalid });
  });

  it('keeps the bank name and UAN when given', () => {
    const bank = { accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'HDFC0001234', bankName: ' HDFC Bank ', pan: '', uan: '123456789012' };
    expect(check(bankSchema(true), bank).value).toEqual({ accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'HDFC0001234', bankName: 'HDFC Bank', uan: '123456789012' });
  });

  it('upper-cases the IFSC and PAN and needs a reason for a change', () => {
    const bank = { accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'hdfc0001234', bankName: '', pan: 'abcde1234f', uan: '' };
    expect(check(bankChangeSchema(), { bank, reason: 'x' }).errors).toEqual({ reason: MSG.reasonRequired });
    expect(check(bankChangeSchema(), { bank, reason: 'New salary account' }).value).toEqual({
      accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'HDFC0001234', pan: 'ABCDE1234F', reason: 'New salary account',
    });
  });
});

describe('hire', () => {
  const hire = (patch: Partial<HireValues> = {}): HireValues => ({
    employeeCode: '',
    personal: { ...EMPTY_PERSONAL, name: 'Asha Rao' },
    job: { ...emptyJob(30), email: 'asha@acme.com', jobTitle: 'Engineer', joinDate: '2026-12-01' },
    includePay: false,
    pay: emptyPay('2026-12-01', 'hire'),
    bank: EMPTY_BANK,
    ...patch,
  });

  it('accepts letters, digits and dashes in the code', () => {
    expect(check(codeSchema, 'EMP 01').errors).toEqual({ _: MSG.codeInvalid });
    expect(check(codeSchema, 'emp-0001').ok).toBe(true);
  });

  it('builds the hire body: personal, job, code and no pay or bank unless given', () => {
    expect(check(hireSchema(TODAY), hire({ employeeCode: 'emp-0007' })).value).toEqual({
      name: 'Asha Rao', email: 'asha@acme.com', jobTitle: 'Engineer', employmentType: 'full-time', joinDate: '2026-12-01', noticePeriodDays: 30, employeeCode: 'EMP-0007',
    });
  });

  it('sends the bank account when one is given', () => {
    const bank = { ...EMPTY_BANK, accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'hdfc0001234' };
    expect(check(hireSchema(TODAY), hire({ bank })).value).toMatchObject({ bank: { accountName: 'Asha Rao', accountNumber: '123456789012', ifsc: 'HDFC0001234' } });
  });

  it('sends the pay as a hire and checks it against the joining date', () => {
    const withPay = hire({ includePay: true, pay: { ...emptyPay('2026-12-01', 'hire'), lines: [earning('60000')] } });
    expect(check(hireSchema(TODAY), withPay).value).toMatchObject({
      compensation: { effectiveFrom: '2026-12-01', reason: 'hire', currency: 'INR', lines: [{ label: 'Basic', kind: 'earning', amount: 60000 }] },
    });
    expect(check(hireSchema(TODAY), { ...withPay, pay: { ...withPay.pay, effectiveFrom: '2026-11-01' } }).errors).toEqual({ 'pay.effectiveFrom': MSG.payBeforeJoining });
  });
});

describe('exit and rehire', () => {
  const exit = { exitType: 'resignation', resignationDate: '2026-11-01', exitDate: '2026-12-31', reason: '', eligibleForRehire: true, handOverTo: '' };

  it('keeps the last working day after the resignation and the joining date', () => {
    expect(check(exitSchema('2026-01-01'), { ...exit, exitDate: '2026-10-31' }).errors).toEqual({ exitDate: MSG.lastDayBeforeResignation });
    expect(check(exitSchema('2026-12-01'), { ...exit, resignationDate: '', exitDate: '2026-11-30' }).errors).toEqual({ exitDate: MSG.lastDayBeforeJoining });
    expect(check(exitSchema('2026-01-01'), exit).value).toEqual({ exitType: 'resignation', resignationDate: '2026-11-01', exitDate: '2026-12-31', eligibleForRehire: true });
  });

  it('needs someone to take over a manager’s reports', () => {
    expect(check(exitSchema('2026-01-01', true), exit).errors).toEqual({ handOverTo: MSG.handOverRequired });
    expect(check(exitSchema('2026-01-01', true), { ...exit, handOverTo: 'e2' }).value).toMatchObject({ handOverTo: 'e2' });
  });

  it('rehires only after the last working day, with a reason', () => {
    const rehire = { job: { ...emptyJob(30), jobTitle: 'Engineer', joinDate: '2026-12-31' }, reason: 'Coming back' };
    expect(check(rehireSchema('2026-12-31'), rehire).errors).toEqual({ 'job.joinDate': MSG.rejoinAfterExit });
    expect(check(rehireSchema('2026-06-30'), { ...rehire, reason: 'no' }).errors).toEqual({ reason: MSG.reasonRequired });
    expect(check(rehireSchema('2026-06-30'), rehire).value).toEqual({
      joinDate: '2026-12-31', jobTitle: 'Engineer', department: '', location: '', managerId: '', employmentType: 'full-time', noticePeriodDays: 30, reason: 'Coming back',
    });
  });
});
