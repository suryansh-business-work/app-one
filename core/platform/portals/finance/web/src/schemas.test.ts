import { check, dates } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { taxSchema, ledgerSchema, optionSchema, payrollReleaseSchema, releaseSchema, startupSettingsSchema, toOptionKey, transferSchema, withdrawalSchema } from './schemas.ts';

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

  it('checks the partial amount of a withdrawal', () => {
    const base = { decision: 'partial' as const, approvedAmount: '50', reason: 'Half of it', acknowledgeUnverifiedAccount: false, requested: 100, verified: true };
    expect(check(withdrawalSchema, base).ok).toBe(true);
    expect(check(withdrawalSchema, { ...base, approvedAmount: ' ' }).errors.approvedAmount).toBe('Enter the amount to approve (at least 1).');
    expect(check(withdrawalSchema, { ...base, approvedAmount: 'abc' }).errors.approvedAmount).toBe('Enter the amount to approve (at least 1).');
    expect(check(withdrawalSchema, { ...base, approvedAmount: '0.5' }).errors.approvedAmount).toBe('Enter the amount to approve (at least 1).');
    expect(check(withdrawalSchema, { ...base, approvedAmount: '100' }).errors.approvedAmount).toBe('A partial approval is less than what was asked for.');
    expect(check(withdrawalSchema, { ...base, approvedAmount: '10.25' }).ok).toBe(true);
  });

  it('checks a partial release amount and a rejection', () => {
    const base = { status: 'approved' as const, approvalType: 'partial' as const, approvedAmount: '', approvalReason: 'Part', fundingNote: '', requested: 5000, collected: null };
    expect(check(releaseSchema, base).errors.approvedAmount).toBe('Approved amount is required.');
    expect(check(releaseSchema, { ...base, approvedAmount: 'x' }).errors.approvedAmount).toBe('Approved amount is required.');
    expect(check(releaseSchema, { ...base, approvedAmount: '-1' }).errors.approvedAmount).toBe('Cannot exceed the requested amount.');
    expect(check(releaseSchema, { ...base, approvedAmount: '2000' }).ok).toBe(true);
    expect(check(releaseSchema, { ...base, status: 'rejected', approvalReason: '' }).errors.approvalReason).toBe('A reason is required.');
  });

  it('checks a bank transfer to a typed account', () => {
    const bank = { ...transfer, method: 'neft' as const, upiId: '', accountHolder: 'Ravi Kumar', accountNumber: '123456789', accountNumberConfirm: '123456789', ifsc: 'hdfc0001234' };
    expect(check(transferSchema, bank).ok).toBe(true);
    const missing = check(transferSchema, { ...bank, accountHolder: '', accountNumber: '12', ifsc: 'HDFC' }).errors;
    expect(missing).toMatchObject({ accountHolder: 'Enter the name on the account.', accountNumber: 'An account number is 6 to 18 digits.', ifsc: 'Enter a valid IFSC (HDFC0001234).' });
    expect(check(transferSchema, { ...bank, accountHolder: 'x'.repeat(121) }).errors.accountHolder).toBe('At most 120 characters.');
    expect(check(transferSchema, { ...bank, acknowledgeCustom: false }).errors.acknowledgeCustom).toBe('Confirm you checked this account with the recipient.');
    expect(check(transferSchema, { ...bank, accountId: 'w1', accountHolder: '', ifsc: '' }).ok).toBe(true);
  });

  it('checks a ledger entry', () => {
    const entry = {
      description: 'Laptop', date: '2026-12-01', category: 'EQUIPMENT', amount: '1000', vendor: '', paymentMethod: 'CARD', reference: '', relatedType: '', relatedTo: '',
      paidBy: '', compensationMethod: '', compensatedAmount: '', compensationDate: '', compensationReference: '', compensationRejected: false, refunded: 0,
    };
    expect(check(ledgerSchema, entry).ok).toBe(true);
    expect(check(ledgerSchema, { ...entry, relatedType: 'project' }).errors.relatedTo).toBe('Say which one it was spent on.');
    expect(check(ledgerSchema, { ...entry, relatedType: 'project', relatedTo: 'Website' }).ok).toBe(true);
    expect(check(ledgerSchema, { ...entry, compensatedAmount: '-5' }).errors.compensatedAmount).toBe('Enter an amount of 0 or more.');
    expect(check(ledgerSchema, { ...entry, compensatedAmount: 'abc' }).errors.compensatedAmount).toBe('Enter an amount of 0 or more.');
    expect(check(ledgerSchema, { ...entry, compensatedAmount: '2000' }).errors.compensatedAmount).toBe('Cannot be more than the expense.');
    expect(check(ledgerSchema, { ...entry, refunded: 2000 }).errors.amount).toBe('Cannot be less than the refunds already recorded.');
    expect(check(ledgerSchema, { ...entry, compensationDate: '2026-13-45' }).errors.compensationDate).toBe('Pick a valid date.');
    expect(check(ledgerSchema, { ...entry, compensationDate: '2026-12-02' }).ok).toBe(true);
  });

  it('checks the tax number by the tax and the currency', () => {
    const tax = (taxName: string, gstRegistered: boolean, gstin: string, currency = 'INR') => check(taxSchema(currency), { taxName, gstRegistered, gstin, gstPct: 18 });
    expect(tax('GST', true, '').errors.gstin).toBe('Enter the GST number to turn GST on.');
    expect(tax('GST', false, 'abc').errors.gstin).toBe('A GSTIN is 15 characters, like 27AAAAA0000A1Z5.');
    expect(tax('GST', true, '27aaaaa0000a1z5').ok).toBe(true);
    expect(tax('GST', false, '').ok).toBe(true);
    expect(tax('GST', true, '12-345-678', 'AUD').ok).toBe(true);
    expect(tax('VAT', true, 'GB123456789', 'GBP').ok).toBe(true);
    expect(tax('VAT', true, 'G*', 'GBP').errors.gstin).toContain('Use 4 to 30 letters');
    expect(tax('', false, '').errors.taxName).toBe('Name the tax, like GST or VAT.');
  });

  it('takes only a JSON object of numbers as manual metrics', () => {
    const base = { cashInBank: '0', fixedExpensesMonthly: '0', adSpend: '0' };
    const message = 'Use a JSON object of numbers, like {"nps": 42}.';
    expect(check(startupSettingsSchema, { ...base, manualMetrics: '  ' }).ok).toBe(true);
    expect(check(startupSettingsSchema, { ...base, manualMetrics: '{"nps": 42}' }).ok).toBe(true);
    for (const bad of ['{nope', 'null', '[1]', '42', '{"nps": "high"}']) {
      expect(check(startupSettingsSchema, { ...base, manualMetrics: bad }).errors.manualMetrics).toBe(message);
    }
  });
});
