// Currencies on /pricing: every currency the rate snapshot has (src/data/rates.json, refreshed by `npm run rates`).
// The page never fetches rates (its CSP allows only same-origin requests), so the snapshot date is shown beside the
// picker and the conversion is approximate.
import snapshot from '../data/rates.json';

export type Rates = Readonly<Record<string, number>>;

/** Units of each currency per US dollar. */
export const RATES: Rates = snapshot.rates;
export const RATES_DATE = snapshot.date;
export const RATES_SOURCE = snapshot.source;
/** Shown first, until the visitor picks another currency. */
export const DEFAULT_CURRENCY = 'USD';

/** Listed first in the picker. */
export const COMMON_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'SAR', 'JPY'] as const;

export function isCurrency(code: unknown, rates: Rates = RATES): code is string {
  return typeof code === 'string' && Object.hasOwn(rates, code);
}

/** `amount` in `from`, in `to`. */
export function convert(amount: number, from: string, to: string, rates: Rates = RATES): number {
  return from === to ? amount : (amount / rates[from]!) * rates[to]!;
}

/** ₹1,55,000 (Indian grouping for rupees), US$1,850, €1,700. */
export function formatMoney(n: number, code: string, digits = 0): string {
  return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en', {
    style: 'currency',
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** The picker's options: common currencies first, then the rest by code, each with its English name. */
export function currencyOptions(rates: Rates = RATES): { code: string; name: string; common: boolean }[] {
  const names = new Intl.DisplayNames(['en'], { type: 'currency' });
  const common = COMMON_CURRENCIES.filter((c) => isCurrency(c, rates));
  const rest = Object.keys(rates).filter((c) => !(common as readonly string[]).includes(c)).sort();
  return [...common, ...rest].map((code) => ({ code, name: names.of(code) as string, common: (common as readonly string[]).includes(code) }));
}
