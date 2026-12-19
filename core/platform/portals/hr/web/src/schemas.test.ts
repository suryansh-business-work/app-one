/** The leave, payroll, org chart and settings rules. */
import { check } from '@dashapp/platform-ui';
import { describe, expect, it } from 'vitest';
import { adjustmentSchema as leaveAdjustment, decisionSchema } from './leave/schemas.ts';
import { emptyKra, emptyKpi, emptySeat, scorecardSchema, seatSchema, structureSchema, weightErrors } from './org/schemas.ts';
import { adjustmentSchema as payAdjustment, holdSchema, prepareSchema, returnSchema } from './payroll/schemas.ts';
import { settingsSchema, type SettingsValues } from './settings/schemas.ts';

describe('leave decisions', () => {
  it('approves without a note and declines only with a reason', () => {
    expect(check(decisionSchema, { approve: true, note: '' }).value).toEqual({ approve: true });
    expect(check(decisionSchema, { approve: false, note: 'no' }).errors).toEqual({ note: 'Say why the request is declined' });
    expect(check(decisionSchema, { approve: false, note: ' Busy week ' }).value).toEqual({ approve: false, note: 'Busy week' });
  });
});

describe('balance adjustments', () => {
  const base = { employeeId: 'e1', leaveType: 'casual', leaveYear: '2026', days: '1.5', note: 'Carried over' };

  it('needs the employee, the leave type and a reason', () => {
    expect(check(leaveAdjustment, { ...base, employeeId: '', leaveType: '', note: 'x' }).errors)
      .toEqual({ employeeId: 'Choose the employee', leaveType: 'Choose a leave type', note: 'Say why the balance changes' });
  });

  it('moves the balance by half days, never zero and at most 365', () => {
    const days = (d: string) => check(leaveAdjustment, { ...base, days: d }).errors.days;
    expect(days('')).toBe('Enter a number');
    expect(days('abc')).toBe('Enter a number');
    expect(days('0')).toBe('Adjust by more than zero days');
    expect(days('366')).toBe('Adjust by at most 365 days');
    expect(days('0.25')).toBe('Use steps of half a day');
    expect(days('-2.5')).toBeUndefined();
  });

  it('sends numbers', () => {
    expect(check(leaveAdjustment, base).value).toEqual({ employeeId: 'e1', leaveType: 'casual', leaveYear: 2026, days: 1.5, note: 'Carried over' });
  });
});

describe('payroll', () => {
  it('prepares a real month', () => {
    expect(check(prepareSchema, { month: '2026-13' }).errors).toEqual({ month: 'Choose a month' });
    expect(check(prepareSchema, { month: '2026-12' }).ok).toBe(true);
    expect(check(prepareSchema, { month: '2999-01' }).errors).toEqual({ month: 'Prepare payroll at most one month ahead' });
  });

  it('checks a one-off adjustment', () => {
    const adj = { label: 'Bonus', kind: 'earning', amount: '1000', note: '' };
    expect(check(payAdjustment, { ...adj, label: ' ' }).errors).toEqual({ label: 'Name the adjustment' });
    expect(check(payAdjustment, { ...adj, amount: '0' }).errors).toEqual({ amount: 'Enter an amount above zero' });
    expect(check(payAdjustment, { ...adj, amount: '100000001' }).errors).toEqual({ amount: 'That amount is too large' });
    expect(check(payAdjustment, { ...adj, amount: '10.555' }).errors).toEqual({ amount: 'Use at most two decimals' });
    expect(check(payAdjustment, { ...adj, note: ' Festival ' }).value).toEqual({ label: 'Bonus', kind: 'earning', amount: 1000, note: 'Festival' });
  });

  it('needs a reason to hold a salary or send a run back', () => {
    expect(check(holdSchema, { reason: 'no' }).errors).toEqual({ reason: 'Say why this salary is held' });
    expect(check(returnSchema, { note: '' }).errors).toEqual({ note: 'Say what needs to change' });
  });
});

describe('org chart', () => {
  it('names a team structure', () => {
    expect(check(structureSchema, { name: ' ', description: '', active: true }).errors).toEqual({ name: 'Give the team a name.' });
    expect(check(structureSchema, { name: 'Sales', description: '', active: true }).value).toEqual({ name: 'Sales', active: true, description: null });
    expect(check(structureSchema, { name: 'Sales', description: ' Field team ', active: false }).value).toEqual({ name: 'Sales', active: false, description: 'Field team' });
  });

  it('titles a seat, keeps its cost at 0 or more and names who fills it', () => {
    expect(check(seatSchema, emptySeat()).errors).toEqual({ title: 'Give the seat a title.' });
    expect(check(seatSchema, { ...emptySeat(), title: 'Lead', monthlyCost: '-1' }).errors).toEqual({ monthlyCost: 'Enter an amount of 0 or more.' });
    expect(check(seatSchema, { ...emptySeat(), title: 'Lead', status: 'filled' }).errors).toEqual({ person: 'Choose who fills this seat' });
    expect(check(seatSchema, { ...emptySeat(), title: 'Bot', kind: 'ai-agent', status: 'filled' }).ok).toBe(true);
  });

  it('keeps a scorecard’s empty boxes as null, and allows weights in hundredths', () => {
    const kpi = { ...emptyKpi(), name: 'Deals', weight: '100' };
    expect(check(scorecardSchema, { kras: [{ ...emptyKra(), title: 'Sales', weight: '100', kpis: [kpi] }] }).value).toEqual([
      { title: 'Sales', description: null, weight: 100, kpis: [{ name: 'Deals', unit: null, target: null, every: 'month', weight: 100 }] },
    ]);
    const kra = (weight: string) => ({ ...emptyKra(), weight });
    expect(weightErrors([])).toEqual({});
    expect(weightErrors([kra('33.33'), kra('33.33'), kra('33.34')])).toEqual({});
    expect(Object.keys(weightErrors([kra(''), kra('50')]))).toEqual(['kras']);
  });

  it('sends empty fields as null so an edit clears them', () => {
    expect(check(seatSchema, { ...emptySeat(), title: 'Lead', monthlyCost: '90000', sortOrder: '2' }).value).toEqual({
      title: 'Lead', kind: 'role', person: null, incomingName: null, department: null, employmentType: null, status: 'vacant',
      monthlyCost: 90000, sortOrder: 2, responsibilities: null, notes: null,
    });
    expect(check(seatSchema, { ...emptySeat(), title: 'Lead', status: 'filled', person: 'e1', department: 'Sales', notes: 'Hiring' }).value).toMatchObject({
      person: 'e1', department: 'Sales', status: 'filled', monthlyCost: null, sortOrder: null, notes: 'Hiring',
    });
  });
});

describe('settings', () => {
  const values: SettingsValues = {
    codePrefix: 'emp', codeDigits: '4', nextCode: '12', defaultNoticeDays: '30', probationMonths: '6',
    departments: ['Sales', 'Sales', 'Ops'], locations: [], weeklyOffDays: ['sat', 'sun'], leaveYearStartMonth: '4',
    backdateDays: '30', trackingStartYear: '', payTiming: 'same-month', payDay: '30', draftLeadDays: '5', autoDraft: false, managerDecides: false, timeZone: '', targetReminders: true, targetRemindBefore: '3', targetRemindAfter: '0',
    salaryTemplate: [{ label: 'Basic', kind: 'earning', calc: 'fixed', amount: '', targetLinked: false }],
  };

  it('saves numbers, unique lists and the template as JSON', () => {
    expect(check(settingsSchema, values).value).toEqual({
      codePrefix: 'EMP', codeDigits: 4, nextCode: 12, defaultNoticeDays: 30, probationMonths: 6, departments: ['Sales', 'Ops'], locations: [],
      weeklyOffDays: ['sat', 'sun'], leaveYearStartMonth: '4', backdateDays: 30, trackingStartYear: null, payTiming: 'same-month', payDay: 30,
      draftLeadDays: 5, autoDraft: false, managerDecides: false, timeZone: '', targetReminders: true, targetRemindBefore: 3, targetRemindAfter: 0, salaryTemplate: '[{"label":"Basic","kind":"earning","amount":0}]',
    });
    expect(check(settingsSchema, { ...values, trackingStartYear: '2024' }).value).toMatchObject({ trackingStartYear: 2024 });
    expect(check(settingsSchema, { ...values, trackingStartYear: '2200' }).errors).toEqual({ trackingStartYear: 'Between 2000 and 2100' });
  });

  it('checks each rule', () => {
    const errors = check(settingsSchema, {
      ...values, codePrefix: 'EMP1', codeDigits: '9', defaultNoticeDays: '400', probationMonths: '25', backdateDays: '91',
      weeklyOffDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], trackingStartYear: '1999', payDay: '32', draftLeadDays: '26', targetRemindBefore: '29', targetRemindAfter: '',
      salaryTemplate: [{ label: '', kind: 'deduction', calc: 'fixed', amount: '-1', targetLinked: true }],
    }).errors;
    expect(errors).toEqual({
      codePrefix: 'Capital letters only, at most 6', codeDigits: 'Between 2 and 8', defaultNoticeDays: 'Between 0 and 365', probationMonths: 'Between 0 and 24',
      backdateDays: 'Choose 0 to 90 days', weeklyOffDays: 'Keep at least one working day in the week', trackingStartYear: 'Between 2000 and 2100',
      payDay: 'Choose a day from 1 to 31', draftLeadDays: 'Choose 0 to 25 days', targetRemindBefore: 'Choose 0 to 28 days', targetRemindAfter: 'Choose 0 to 28 days',
      'salaryTemplate.0.label': 'Name this pay line', 'salaryTemplate.0.amount': 'Enter an amount from 0 to 100000000', 'salaryTemplate.0.targetLinked': 'Only an earning can be linked to targets',
    });
  });
});
