import { describe, expect, it } from 'vitest';
import { BUILDER_CONTACT_RULES, CONTACT_RULES, bookingRules, checkField, checkForm, counterText } from '../../src/scripts/validate';

describe('checkField', () => {
  it('reports a required field only when it is empty', () => {
    expect(checkField(CONTACT_RULES.name!, '   ')).toBe('Enter your name.');
    expect(checkField(CONTACT_RULES.company!, '')).toBe('');
    expect(checkField(CONTACT_RULES.name!, ' Asha ')).toBe('');
  });

  it('checks length limits on the trimmed value', () => {
    expect(checkField(CONTACT_RULES.name!, 'A')).toBe('Enter your name (2 to 100 characters).');
    expect(checkField(CONTACT_RULES.name!, 'A'.repeat(101))).toBe('Enter your name (2 to 100 characters).');
    expect(checkField(CONTACT_RULES.message!, 'short')).toBe('Write a message of 10 to 3500 characters.');
    expect(checkField(CONTACT_RULES.company!, 'x'.repeat(121))).toBe('Company must be 120 characters or fewer.');
  });

  it('checks the email shape', () => {
    const rule = CONTACT_RULES.email!;
    expect(checkField(rule, 'asha@acme.com')).toBe('');
    expect(checkField(rule, 'asha@mail.acme.co.uk')).toBe('');
    for (const bad of ['asha', 'asha@acme', 'a sha@acme.com', 'asha@@acme.com', 'asha@.com', 'asha@acme.']) {
      expect(checkField(rule, bad)).toBe('Enter a valid email address.');
    }
    expect(checkField(rule, '')).toBe('Enter your work email.');
  });

  it('keeps dates from being earlier than the minimum', () => {
    const date = bookingRules('2026-12-12').date!;
    expect(checkField(date, '2026-12-11')).toBe('Choose today or a later date.');
    expect(checkField(date, '2026-12-12')).toBe('');
    expect(checkField(date, '')).toBe('');
  });
});

describe('checkForm', () => {
  it('lists every error in rule order and treats files as empty', () => {
    const d = new FormData();
    d.set('name', new Blob(['x']));
    d.set('email', 'nope');
    d.set('message', 'Build a booking app for my studio.');
    expect(checkForm(CONTACT_RULES, d)).toEqual([
      { field: 'name', message: 'Enter your name.' },
      { field: 'email', message: 'Enter a valid email address.' },
    ]);
  });

  it('passes a valid builder contact step', () => {
    const d = new FormData();
    d.set('name', 'Asha');
    d.set('email', 'asha@acme.com');
    expect(checkForm(BUILDER_CONTACT_RULES, d)).toEqual([]);
  });

  it('applies the booking limits', () => {
    const rules = bookingRules('2026-12-12');
    const d = new FormData();
    d.set('name', 'Asha');
    d.set('email', 'asha@acme.com');
    d.set('date', '2026-01-01');
    d.set('timezone', 'x'.repeat(61));
    d.set('message', '');
    expect(checkForm(rules, d).map((e) => e.field)).toEqual(['date', 'timezone', 'message']);
  });
});

describe('counterText', () => {
  it('formats the count', () => {
    expect(counterText(42, 1500)).toBe('42 / 1500');
  });
});
