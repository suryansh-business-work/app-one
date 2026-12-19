/** The ways money reaches an account, as each country writes its accounts: what the number and the bank's code are called, and which ways an organization's currency offers first. */
import { orgCurrency } from '@dashapp/platform-ui';

export type Method = 'upi' | 'imps' | 'neft' | 'iban' | 'uk-bank' | 'us-bank' | 'swift';

/** `code`: the bank's own number; it may stay empty for an IBAN. */
export const METHODS: Record<Method, { label: string; number: string; code: string }> = {
  upi: { label: 'UPI', number: 'UPI ID', code: '' },
  imps: { label: 'IMPS', number: 'Account number', code: 'IFSC' },
  neft: { label: 'NEFT', number: 'Account number', code: 'IFSC' },
  iban: { label: 'IBAN transfer', number: 'IBAN', code: 'BIC, if you have it' },
  'uk-bank': { label: 'UK bank transfer', number: 'Account number', code: 'Sort code' },
  'us-bank': { label: 'US bank transfer (ACH)', number: 'Account number', code: 'Routing number' },
  swift: { label: 'SWIFT transfer', number: 'Account number', code: 'SWIFT code' },
};

const FIRST: Record<string, Method[]> = { INR: ['imps', 'neft', 'upi'], GBP: ['uk-bank', 'iban'], USD: ['us-bank'] };

/** Every way, the usual ones of the organization's currency first: an IBAN where the currency has none of its own. */
export function methodsFor(currency = orgCurrency()): Method[] {
  const first = FIRST[currency] ?? ['iban'];
  return [...first, ...(Object.keys(METHODS) as Method[]).filter((m) => !first.includes(m) && (m !== 'upi' || currency === 'INR'))];
}

/** "IBAN transfer" for the stored method; the value itself for one nobody knows. */
export const methodName = (value: unknown): string => METHODS[value as Method]?.label ?? (typeof value === 'string' && value ? value : '—');
