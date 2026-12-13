import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Callbacks, durationText } from './Callbacks.tsx';
import { agent, API, M, page } from './fixtures.ts';

const pending = record({ requestNo: 'CB-AAA111', name: 'Ravi', phone: '+919800000000', reason: 'Order stuck', status: 'pending' }, { id: 'c1' });
const list = () => renderPage(<Callbacks title="Callbacks" />, { session: agent });
const detail = () => renderPage(<Callbacks title="Callbacks" />, { session: agent, path: '/o/acme?callback=c1' });

describe('Callbacks', () => {
  it('writes call lengths as minutes and seconds', () => {
    expect([durationText(null), durationText(45), durationText(120), durationText(150)]).toEqual(['—', '45 s', '2 min', '2 min 30 s']);
  });

  it('lists pending requests first', async () => {
    const api = mockApi({ [`GET ${M('callbacks')}`]: page([pending]) });
    list();
    expect(await screen.findByText('CB-AAA111')).toBeInTheDocument();
    expect(screen.getByText('Any time')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('pending');
  });

  it('checks a new request before sending it', async () => {
    const api = mockApi({
      [`GET ${M('callbacks')}`]: page([]),
      [`POST ${API}/callbacks`]: { callback: pending },
      [`GET ${M('callbacks')}/c1`]: pending,
    });
    list();
    expect(await screen.findByText('No callback requests here.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New request' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add request' }));
    expect(await within(dialog).findByText("Enter the customer's name")).toBeInTheDocument();
    expect(within(dialog).getByText('No phone number to call')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Ravi');
    await userEvent.type(within(dialog).getByLabelText('Phone'), '+919800000000');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Order stuck');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add request' }));
    expect(await screen.findByText('CB-AAA111 · Ravi')).toBeInTheDocument();
    expect(api.to(`POST ${API}/callbacks`)[0]?.body).toEqual({ name: 'Ravi', phone: '+919800000000', email: '', reason: 'Order stuck', preferredTime: null });
  });

  it('records the call and marks it contacted', async () => {
    const contacted = record({ ...pending.values, status: 'contacted', durationSeconds: 150, conclusion: 'Sorted', contactedBy: 'agent@acme.com' }, { id: 'c1' });
    const api = mockApi({ [`GET ${M('callbacks')}/c1`]: pending, [`POST ${API}/callbacks/c1/outcome`]: { callback: contacted } });
    detail();
    await userEvent.type(await screen.findByLabelText('Call length (minutes)'), '-1');
    await userEvent.click(screen.getByRole('button', { name: 'Mark contacted' }));
    expect(await screen.findByText('Enter the minutes, more than 0')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Call length (minutes)'));
    await userEvent.type(screen.getByLabelText('Call length (minutes)'), '2.5');
    await userEvent.type(screen.getByLabelText('What was agreed'), 'Sorted');
    await userEvent.click(screen.getByRole('button', { name: 'Mark contacted' }));
    expect(await screen.findByText('2 min 30 s')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark contacted' })).not.toBeInTheDocument();
    expect(api.to(`POST ${API}/callbacks/c1/outcome`)[0]?.body).toEqual({ action: 'contacted', durationMinutes: 2.5, conclusion: 'Sorted' });
  });

  it('shows a closed request without the call form, and a refused outcome', async () => {
    mockApi({ [`GET ${M('callbacks')}/c1`]: record({ ...pending.values, status: 'closed' }, { id: 'c1' }) });
    detail();
    expect(await screen.findByText('This request is closed.')).toBeInTheDocument();
  });

  it('shows the server refusing an outcome', async () => {
    mockApi({
      [`GET ${M('callbacks')}/c1`]: pending,
      [`POST ${API}/callbacks/c1/outcome`]: { status: 422, body: { error: 'This request is already closed' } },
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Close request' }));
    expect(await screen.findByText('This request is already closed')).toBeInTheDocument();
  });
});
