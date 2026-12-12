import { describe, expect, it } from 'vitest';
import {
  COMMON_CURRENCIES,
  convert,
  currencyOptions,
  formatMoney,
  isCurrency,
  RATES,
  RATES_DATE,
  RATES_SOURCE,
} from '../../src/scripts/currency';

const rates = { USD: 1, INR: 90, EUR: 0.9, GBP: 0.8 };

describe('rate snapshot', () => {
  it('has a dated rate for every common currency and well over a hundred in all', () => {
    expect(RATES_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(RATES_SOURCE).toMatch(/^https:\/\//);
    expect(RATES['USD']).toBe(1);
    for (const c of COMMON_CURRENCIES) expect(RATES[c], c).toBeGreaterThan(0);
    expect(Object.keys(RATES).length).toBeGreaterThan(100);
  });
});

describe('convert', () => {
  it('goes through the US dollar rates', () => {
    expect(convert(900, 'INR', 'USD', rates)).toBe(10);
    expect(convert(10, 'USD', 'EUR', rates)).toBe(9);
    expect(convert(90, 'INR', 'INR', rates)).toBe(90);
  });
});

describe('isCurrency', () => {
  it('accepts only codes the snapshot has', () => {
    expect(isCurrency('EUR', rates)).toBe(true);
    expect(isCurrency('XYZ', rates)).toBe(false);
    expect(isCurrency(null, rates)).toBe(false);
    expect(isCurrency('toString', rates)).toBe(false);
  });
});

describe('formatMoney', () => {
  it('uses Indian grouping for rupees and the usual symbols elsewhere', () => {
    expect(formatMoney(155_000, 'INR')).toBe('₹1,55,000');
    expect(formatMoney(1_850, 'USD')).toBe('$1,850');
    expect(formatMoney(1_700, 'EUR')).toBe('€1,700');
    expect(formatMoney(1.4, 'GBP', 2)).toBe('£1.40');
  });
});

describe('currencyOptions', () => {
  it('lists the common currencies first, then the rest by code, with names', () => {
    const opts = currencyOptions({ ...rates, AED: 3.67, CHF: 0.88 });
    expect(opts.map((o) => o.code)).toEqual(['INR', 'USD', 'EUR', 'GBP', 'AED', 'CHF']);
    expect(opts.find((o) => o.code === 'CHF')).toEqual({ code: 'CHF', name: 'Swiss Franc', common: false });
    expect(opts[0]).toEqual({ code: 'INR', name: 'Indian Rupee', common: true });
    expect(currencyOptions().length).toBe(Object.keys(RATES).length);
  });
});
