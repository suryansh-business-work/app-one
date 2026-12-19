/** How a refund is made up: what was cancelled, what the rule keeps and what goes back, split into price, fee and tax when the payment says them. */
import { formatMoney, KeyValues } from '@dashapp/platform-ui';
import type { ReactNode } from 'react';
import type { RefundParts as Parts } from './desk.ts';

export function RefundParts({ parts: p }: Readonly<{ parts: Parts }>) {
  const split: Array<[string, ReactNode]> = p.known ? [['Price in it', formatMoney(p.price)], ['Fee in it', formatMoney(p.fee)], ['Tax in it', formatMoney(p.tax)]] : [];
  return (
    <KeyValues items={[
      ['Paid', formatMoney(p.paid)], ['Refunded before', formatMoney(p.before)], ['Cancelled now', formatMoney(p.cancelled)],
      [p.rulePct > 0 ? `Kept by the rule (${p.rulePct}%)` : 'Kept', formatMoney(p.kept)], ['Goes back', formatMoney(p.back)], ...split,
    ]} />
  );
}
