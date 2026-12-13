import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { admin, M, page, R } from '../fixtures.ts';
import { Newsletter } from './Newsletter.tsx';

const on = record({ email: 'asha@mail.com', name: 'Asha', signupSource: 'website-footer', status: 'subscribed' }, { id: 'n1', version: 1 });
const off = record({ email: 'ravi@mail.com', signupSource: 'admin', status: 'unsubscribed', unsubscribedAt: '2026-12-05T10:00:00Z' }, { id: 'n2' });
const open = () => renderPage(<Newsletter title="Newsletter" />, admin);

describe('Newsletter', () => {
  it('counts and lists subscribers', async () => {
    mockApi({ [`GET ${M('subscribers')}`]: page([on, off]) });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Website footer')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Unsubscribed 5 Dec 2026')).toBeInTheDocument();
    const stat = (label: string) => screen.getAllByText(label).find((el) => el.tagName === 'SPAN')!.nextSibling?.textContent;
    expect([stat('Subscribers'), stat('Subscribed'), stat('Unsubscribed')]).toEqual(['2', '1', '1']);
    expect(screen.getAllByRole('button', { name: /Unsubscribe/ })).toHaveLength(1);
  });

  it('unsubscribes one by hand', async () => {
    const api = mockApi({ [`GET ${M('subscribers')}`]: page([on]), [`PUT ${R('subscribers', 'n1')}`]: on });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Unsubscribe asha@mail.com' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('subscribers', 'n1')}`)).toHaveLength(1));
    const body = api.to(`PUT ${R('subscribers', 'n1')}`)[0]!.body as { values: Record<string, unknown>; version: number };
    expect(body.values.status).toBe('unsubscribed');
    expect(typeof body.values.unsubscribedAt).toBe('string');
    expect(body.version).toBe(1);
  });

  it('searches by email', async () => {
    const api = mockApi({ [`GET ${M('subscribers')}`]: page([]) });
    open();
    expect(await screen.findByText('No subscribers yet.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search by email or name'), 'asha');
    await vi.waitFor(() => expect(api.to(`GET ${M('subscribers')}`).at(-1)!.query.get('q')).toBe('asha'));
    expect(await screen.findByText('No subscriber matches.')).toBeInTheDocument();
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [`GET ${M('subscribers')}`]: { status: 500, body: { error: 'Subscribers are unavailable' } } });
    open();
    expect(await screen.findByText('Subscribers are unavailable')).toBeInTheDocument();
  });
});
