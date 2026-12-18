import type { Tone } from '@dashapp/platform-ui';

/** The colour of a status, whichever record it is on. */
const TONES: Record<string, Tone> = {
  // Orders
  pending: 'warn', paid: 'info', packed: 'info', shipped: 'info', delivered: 'good', cancelled: 'bad',
  // Payment
  unpaid: 'warn', 'partly-paid': 'warn', 'partly-refunded': 'warn',
  // Returns
  requested: 'warn', approved: 'info', received: 'info', refunded: 'good', rejected: 'bad',
  // Products and their stock
  active: 'good', 'in-stock': 'good', 'low-stock': 'warn', 'out-of-stock': 'bad',
  // Reviews
  published: 'good',
};
export const toneOf = (status: string): Tone => TONES[status] ?? 'neutral';

export const STOCK_LABELS: Record<string, string> = { 'in-stock': 'In stock', 'low-stock': 'Low stock', 'out-of-stock': 'Out of stock', 'not-tracked': 'Not tracked' };
