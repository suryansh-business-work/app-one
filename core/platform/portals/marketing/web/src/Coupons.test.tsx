import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Coupons } from './Coupons.tsx';
import { API, definition, member } from './fixtures.ts';

const ten = record({ code: 'TEN', description: 'Ten off', discountPct: 10, maxUses: 100, usedCount: 4, active: true }, { id: 'c1' });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

describe('Coupons', () => {
  it('says when there are none', async () => {
    mockApi({ [`GET ${API}/m/coupons`]: page([]) });
    renderPage(<Coupons title="Coupons" />, { definition, session: member });
    expect(await screen.findByText('No coupons yet.')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    mockApi({ [`GET ${API}/m/coupons`]: { status: 500, body: { error: 'Coupons are not available' } } });
    renderPage(<Coupons title="Coupons" />, { definition, session: member });
    expect(await screen.findByText('Coupons are not available')).toBeInTheDocument();
  });

  it('checks a new coupon and saves it upper-cased', async () => {
    const api = mockApi({ [`GET ${API}/m/coupons`]: page([]), [`POST ${API}/m/coupons`]: ten });
    renderPage(<Coupons title="Coupons" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New coupon' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Code'), 'x');
    const pct = within(dialog).getByLabelText('Discount (%)');
    await userEvent.clear(pct);
    await userEvent.type(pct, '0');
    await userEvent.type(within(dialog).getByLabelText('Uses in all'), '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create coupon' }));
    expect(await within(dialog).findByText('Code must be 3-30 chars: A-Z, 0-9, - or _')).toBeInTheDocument();
    expect(within(dialog).getByText('Minimum 1%')).toBeInTheDocument();
    expect(within(dialog).getByText('Must be at least 1')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Code'), 'mas20');
    await userEvent.clear(pct);
    await userEvent.type(pct, '20');
    await userEvent.clear(within(dialog).getByLabelText('Uses in all'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create coupon' }));
    await screen.findByText('No coupons yet.');
    expect(api.to(`POST ${API}/m/coupons`)[0]?.body).toMatchObject({ values: { code: 'XMAS20', discountPct: 20, maxUses: null, active: true, usedCount: 0 } });
  });

  it('shows usage and tries a code', async () => {
    mockApi({
      [`GET ${API}/m/coupons`]: page([ten]),
      [`GET ${API}/coupons/c1/usage`]: { redeemed: 4, maxUses: 100, left: 96, members: 3, discountGiven: 200, redemptions: [] },
      [`POST ${API}/coupons/quote`]: { status: 422, body: { error: 'Coupon has expired' } },
    });
    renderPage(<Coupons title="Coupons" />, { definition, session: member });
    expect(await screen.findByText('4 / 100')).toBeInTheDocument();
    await userEvent.click(screen.getByText('TEN'));
    expect(await screen.findByText('4 of 100')).toBeInTheDocument();
    expect(screen.getByText('96 left')).toBeInTheDocument();
    expect(screen.getByText('Nobody has used this coupon yet.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Coupon code'), 'TEN');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Enter the order amount.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Order amount (₹)'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Coupon has expired')).toBeInTheDocument();
  });

  it('asks before deleting', async () => {
    const api = mockApi({ [`GET ${API}/m/coupons`]: page([ten]), [`DELETE ${API}/m/coupons/c1`]: {} });
    renderPage(<Coupons title="Coupons" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete coupon "TEN"?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(api.to(`DELETE ${API}/m/coupons/c1`)[0]?.query.get('version')).toBe('1');
  });
});
