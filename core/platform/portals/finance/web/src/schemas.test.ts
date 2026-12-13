import { check, dates } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { optionSchema, payrollReleaseSchema, releaseSchema, toOptionKey, transferSchema, withdrawalSchema } from './schemas.ts';

const transfer = {
  recipient: 'Ravi', recipientEmail: '', accountId: '', method: 'upi' as const, accountHolder: '', accountNumber: '', accountNumberConfirm: '', ifsc: '',
  upiId: 'ravi@okbank', acknowledgeCustom: true, amount: '100', category: 'reimbursement', reason: 'Cab fare', notes: '', supportingReference: '', supportingUrl: '',
};

describe('schemas', () => {
  it('makes option keys the way the server stores them', () => {
    expect(toOptionKey(' Food & Beverage ')).toBe('FOOD_BEVERAGE');
    expect(toOptionKey('bank transfer')).toBe('BANK_TRANSFER');
    expect(check(optionSchema, { key: '--', label: 'x', sortOrder: '1' }).errors.key).toBe('Use letters or digits.');
  });

  it('checks withdrawal decisions as the server does', () => {
    const base = { decision: 'approve' as const, approvedAmount: '', reason: '', acknowledgeUnverifiedAccount: false, requested: 100, verified: true };
    expect(check(withdrawalSchema, base).ok).toBe(true);
    expect(check(withdrawalSchema, { ...base, verified: false }).errors.acknowledgeUnverifiedAccount).toBeDefined();
    expect(check(withdrawalSchema, { ...base, decision: 'partial', approvedAmount: '10.123', reason: 'Half' }).errors.approvedAmount).toBe('Use at most two decimal places.');
    expect(check(withdrawalSchema, { ...base, decision: 'reject', reason: 'no' }).errors.reason).toBe('Say why: the payee reads this.');
  });

  it('checks release reviews', () => {
    const base = { status: 'approved' as const, approvalType: 'full' as const, approvedAmount: '', approvalReason: '', fundingNote: '', requested: 5000, collected: 5000 };
    expect(check(releaseSchema, base).ok).toBe(true);
    expect(check(releaseSchema, { ...base, collected: 4000 }).errors.fundingNote).toBeDefined();
    expect(check(releaseSchema, { ...base, approvalType: 'partial', approvedAmount: '6000', approvalReason: 'x' }).errors.approvedAmount).toBe('Cannot exceed the requested amount.');
  });

  it('checks a UPI transfer and a link', () => {
    expect(check(transferSchema, transfer).ok).toBe(true);
    expect(check(transferSchema, { ...transfer, upiId: 'ravi' }).errors.upiId).toBeDefined();
    expect(check(transferSchema, { ...transfer, supportingUrl: 'ftp://x' }).errors.supportingUrl).toBe('Enter a link starting with https://');
    expect(check(transferSchema, { ...transfer, category: 'gift' }).errors.category).toBe('Choose a category.');
  });

  it('keeps the pay date within 60 days', () => {
    const today = '2026-12-12';
    expect(check(payrollReleaseSchema(today), { payOn: dates.addDays(today, 60), note: '' }).ok).toBe(true);
    expect(check(payrollReleaseSchema(today), { payOn: '2026-12-11', note: '' }).errors.payOn).toBe('The pay date cannot be in the past.');
  });
});
