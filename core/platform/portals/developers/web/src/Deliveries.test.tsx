import { mockApi, record, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Deliveries } from './Deliveries.tsx';
import { definition, hook, ORG, page } from './fixtures.ts';

const ROWS = `GET ${ORG}/m/webhook-deliveries`;
const HOOKS = `GET ${ORG}/m/webhooks`;
const RETRY = `POST ${ORG}/deliveries/d1/retry`;
const row = (values: Record<string, unknown> = {}, id = 'd1') => record({
  summary: 'New office (crm.deals.created)', event: 'crm.deals.created', status: 'dead', attempts: 8, statusCode: 500, error: 'It answered 500.', request: '{"type":"crm.deals.created"}', response: 'no', ...values,
}, { id });
const show = (role: 'owner' | 'member' = 'owner', path = '/o/acme/webhook-deliveries') => renderPage(<Deliveries title="Webhook deliveries" />, { definition, session: sessionAs('developers', role), path });

describe('Webhook deliveries', () => {
  it('lists deliveries by status, and of one webhook from its link', async () => {
    const api = mockApi({ [ROWS]: page([row()]), [HOOKS]: page([hook()]) });
    show('owner', '/o/acme/webhook-deliveries?webhook=h1');
    expect(await screen.findByText('New office (crm.deals.created)')).toBeInTheDocument();
    expect(api.to(ROWS)[0]?.query.get('f.webhook')).toBe('h1');
    const pick = screen.getByRole('combobox', { name: 'Webhook' });
    await waitFor(() => expect(pick).toHaveTextContent('Order sync'));
    await userEvent.click(pick);
    await userEvent.click(await screen.findByRole('option', { name: 'Any' }));
    await waitFor(() => expect(api.to(ROWS).at(-1)?.query.get('f.webhook')).toBeNull());
    await userEvent.click(screen.getByRole('combobox', { name: 'Webhook' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Order sync' }));
    await waitFor(() => expect(api.to(ROWS).at(-1)?.query.get('f.webhook')).toBe('h1'));
    await userEvent.click(screen.getByRole('tab', { name: 'Gave up' }));
    await waitFor(() => expect(api.to(ROWS).at(-1)?.query.get('f.status')).toBe('dead'));
  });

  it('sends one that was given up again, and says when it cannot', async () => {
    const api = mockApi({ [ROWS]: page([row()]), [HOOKS]: page([]), [RETRY]: { status: 400, body: { error: 'Only a delivery that was given up can be sent again.' } } });
    show();
    await userEvent.click(await screen.findByText('New office (crm.deals.created)'));
    const panel = screen.getByRole('region', { name: /details/ });
    expect(within(panel).getByLabelText('Sent').textContent).toContain('"type": "crm.deals.created"');
    await userEvent.click(within(panel).getByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText('Only a delivery that was given up can be sent again.')).toBeInTheDocument();
    api.set(RETRY, { id: 'd1', status: 'pending' });
    const before = api.to(ROWS).length;
    await userEvent.click(within(panel).getByRole('button', { name: 'Send it again' }));
    expect(await within(panel).findByText(/It is in line again/)).toBeInTheDocument();
    await waitFor(() => expect(api.to(ROWS).length).toBeGreaterThan(before));
    expect(await screen.findByText('It goes out again within seconds.', {}, { timeout: 10_000 })).toBeInTheDocument();
  }, 20_000);

  it('offers no retry to members, nor for what arrived', async () => {
    mockApi({ [ROWS]: page([row(), row({ summary: 'Arrived', status: 'delivered' }, 'd2')]), [HOOKS]: { status: 500, body: { error: 'down' } } });
    const view = show('member');
    await userEvent.click(await screen.findByText('New office (crm.deals.created)'));
    expect(screen.queryByRole('button', { name: 'Send it again' })).not.toBeInTheDocument();
    view.unmount();
    show();
    await userEvent.click(await screen.findByText('Arrived'));
    expect(screen.queryByRole('button', { name: 'Send it again' })).not.toBeInTheDocument();
  });
});
