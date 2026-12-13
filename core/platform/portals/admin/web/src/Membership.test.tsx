import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { M, member, owner } from './fixtures.ts';
import { Benefits, cellsOf, grouped, Plans, priceText } from './Membership.tsx';

const free = record({ name: 'Free', key: 'free', billing: 'free', price: 0, sortOrder: 0, active: true }, { id: 'p1' });
const plus = record({ name: 'Plus', key: 'plus', billing: 'monthly', price: 499, sortOrder: 1, active: true, badgeLabel: 'Popular' }, { id: 'p2', version: 5 });
const events = record({ label: 'Events', group: 'Access', cells: '{"free":"2 a month","plus":true}', sortOrder: 0, active: true }, { id: 'b1', version: 2 });
const lounge = record({ label: 'Lounge', group: 'Perks', cells: '{"plus":"✓"}', sortOrder: 1, active: true }, { id: 'b2' });
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

describe('Membership plans', () => {
  it('words the price', () => {
    expect(priceText(free.values)).toBe('Free');
    expect(priceText({ ...plus.values, priceLabel: 'Ask us' })).toBe('Ask us');
    expect(priceText(plus.values)).toMatch(/499.*\/ month$/);
    expect(priceText({ billing: 'one-time' })).toBe('—');
  });

  it('shows the plans in order and an empty state', async () => {
    mockApi({ [`GET ${M}/membership-plans`]: pageOf([plus, free]) });
    const { unmount } = renderPage(<Plans title="Plans" />, { session: owner });
    expect(await screen.findByText('Popular')).toBeInTheDocument();
    const shown = document.body.textContent ?? '';
    expect(shown.indexOf('Key: free')).toBeLessThan(shown.indexOf('Key: plus'));
    unmount();
    mockApi({ [`GET ${M}/membership-plans`]: pageOf([]) });
    renderPage(<Plans title="Plans" />, { session: owner });
    expect(await screen.findByText('No plans yet.')).toBeInTheDocument();
  });

  it('checks a new plan and fills its key', async () => {
    const api = mockApi({ [`GET ${M}/membership-plans`]: pageOf([]), [`POST ${M}/membership-plans`]: plus });
    renderPage(<Plans title="Plans" />, { session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'New plan' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Colour'), 'purple');
    await userEvent.type(within(dialog).getByLabelText('Price (INR)'), '-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add plan' }));
    expect(await within(dialog).findByText('Name the plan')).toBeInTheDocument();
    expect(within(dialog).getByText('Use a hex colour like #5B3DF5')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a price of 0 or more')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Plus Annual');
    expect(within(dialog).getByLabelText('Key')).toHaveValue('plus-annual');
    await userEvent.clear(within(dialog).getByLabelText('Colour'));
    await userEvent.type(within(dialog).getByLabelText('Colour'), '#5B3DF5');
    await userEvent.clear(within(dialog).getByLabelText('Price (INR)'));
    await userEvent.type(within(dialog).getByLabelText('Price (INR)'), '4999');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add plan' }));
    await screen.findByRole('button', { name: 'New plan' });
    expect(api.to(`POST ${M}/membership-plans`)[0]?.body).toEqual({
      values: {
        name: 'Plus Annual', key: 'plus-annual', tagline: '', priceLabel: '', priceNote: '', price: 4999, billing: 'monthly',
        badgeLabel: '', accentColor: '#5B3DF5', ctaLabel: '', sortOrder: 0, active: true,
      },
    });
  });

  it('keeps the key of a plan being edited', async () => {
    mockApi({ [`GET ${M}/membership-plans`]: pageOf([plus]) });
    renderPage(<Plans title="Plans" />, { session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Plus' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Key')).toBeDisabled();
  });
});

describe('Membership benefits', () => {
  it('reads cells and groups rows', () => {
    expect(cellsOf(events)).toEqual({ free: '2 a month', plus: '✓' });
    expect(cellsOf(record({ cells: 'broken' }))).toEqual({});
    expect(grouped([lounge, events]).map(([g, items]) => [g, items.length])).toEqual([['Access', 1], ['Perks', 1]]);
  });

  it('asks for a plan before benefits', async () => {
    mockApi({ [`GET ${M}/membership-plans`]: pageOf([]), [`GET ${M}/membership-benefits`]: pageOf([]) });
    renderPage(<Benefits title="Benefits" />, { session: owner });
    expect(await screen.findByText('Add a plan first: each plan is a column here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New benefit' })).toBeDisabled();
  });

  it('shows the comparison table', async () => {
    mockApi({ [`GET ${M}/membership-plans`]: pageOf([free, plus]), [`GET ${M}/membership-benefits`]: pageOf([events, lounge]) });
    renderPage(<Benefits title="Benefits" />, { session: member });
    const table = await screen.findByRole('table', { name: 'Benefits' });
    expect(within(table).getByText('2 a month')).toBeInTheDocument();
    expect(within(table).getAllByText('✓')).toHaveLength(2);
    expect(within(table).getByText('Perks')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Events' })).not.toBeInTheDocument();
  });

  it('saves a benefit with only the plans that include it', async () => {
    const api = mockApi({
      [`GET ${M}/membership-plans`]: pageOf([free, plus]),
      [`GET ${M}/membership-benefits`]: pageOf([events]),
      [`PUT ${M}/membership-benefits/b1`]: events,
    });
    renderPage(<Benefits title="Benefits" />, { session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Events' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText('Free'));
    await userEvent.clear(within(dialog).getByLabelText('Benefit'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Say what the benefit is')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Benefit'), 'Member events');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'New benefit' });
    const body = api.to(`PUT ${M}/membership-benefits/b1`)[0]?.body as { values: Record<string, unknown>; version: number };
    expect(body.version).toBe(2);
    expect(body.values.label).toBe('Member events');
    expect(JSON.parse(body.values.cells as string)).toEqual({ plus: '✓' });
  });
});
