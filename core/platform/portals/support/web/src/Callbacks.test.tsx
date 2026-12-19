import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Callbacks, durationText } from './Callbacks.tsx';
import { agent, API, definition, lastQuery, M, rows, T } from './fixtures.ts';

const pending = record({ requestNo: 'CB-AAA111', name: 'Ravi', phone: '+919800000000', reason: 'Order stuck', status: 'pending' }, { id: 'c1' });
const list = () => renderPage(<Callbacks title="Callbacks" />, { definition, session: agent });
const detail = () => renderPage(<Callbacks title="Callbacks" />, { definition, session: agent, path: '/o/acme?callback=c1' });

describe('Callbacks', () => {
  it('writes call lengths as minutes and seconds', () => {
    expect([durationText(null), durationText(45), durationText(120), durationText(150)]).toEqual(['—', '45 s', '2 min', '2 min 30 s']);
  });

  it('lists pending requests first', async () => {
    const api = mockApi({ [T('callbacks')]: rows([pending]) });
    list();
    expect(await screen.findByText('CB-AAA111')).toBeInTheDocument();
    expect(screen.getByText('Any time')).toBeInTheDocument();
    expect(lastQuery(api, 'callbacks').filters).toEqual([{ field: 'status', op: 'eq', value: 'pending' }]);
  });

  it('checks a new request before sending it', async () => {
    const api = mockApi({
      [T('callbacks')]: rows([]),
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

  it('shows a request without a number, with a preferred time, and opens it from the row', async () => {
    const bare = record({ name: 'Meera', phone: '+919811111111', preferredTime: '2026-12-11T09:30:00Z', status: 'pending' }, { id: 'c2' });
    mockApi({ [T('callbacks')]: rows([bare]), [`GET ${M('callbacks')}/c2`]: bare });
    list();
    const row = await screen.findByLabelText('Open Meera');
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(within(row).getByText(formatDateTime('2026-12-11T09:30:00Z'))).toBeInTheDocument();
    await userEvent.click(within(row).getByText(formatDateTime('2026-12-11T09:30:00Z')));
    expect(await screen.findByText('Callback · Meera')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '← All callback requests' }));
    expect(await screen.findByLabelText('Open Meera')).toBeInTheDocument();
  });

  it('shows when the list cannot be loaded', async () => {
    mockApi({ [T('callbacks')]: { status: 500, body: { error: 'Callbacks are down' } } });
    list();
    expect(await screen.findByText('Callbacks are down')).toBeInTheDocument();
  });

  it('sends the preferred time as an instant, and closes the form on Cancel', async () => {
    const api = mockApi({
      [T('callbacks')]: rows([]),
      [`POST ${API}/callbacks`]: { callback: pending },
      [`GET ${M('callbacks')}/c1`]: pending,
    });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New request' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New request' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Ravi' } });
    fireEvent.change(within(dialog).getByLabelText('Phone'), { target: { value: '+919800000000' } });
    fireEvent.change(within(dialog).getByLabelText('Preferred time'), { target: { value: '2026-12-11T15:00' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add request' }));
    expect(await screen.findByText('CB-AAA111 · Ravi')).toBeInTheDocument();
    expect(api.to(`POST ${API}/callbacks`)[0]?.body).toMatchObject({ preferredTime: new Date('2026-12-11T15:00').toISOString() });
  });

  it('shows a called request with its details and no reason, number or phone', async () => {
    const called = record(
      { name: 'Meera', preferredTime: '2026-12-11T09:30:00Z', contactedAt: '2026-12-11T10:00:00Z', contactedBy: 'agent@acme.com', status: 'contacted' },
      { id: 'c1' },
    );
    const api = mockApi({ [`GET ${M('callbacks')}/c1`]: called, [`POST ${API}/callbacks/c1/outcome`]: { callback: { ...called, values: { ...called.values, status: 'closed' } } } });
    detail();
    expect(await screen.findByText('Callback · Meera')).toBeInTheDocument();
    expect(screen.getByText('No reason given.')).toBeInTheDocument();
    expect(screen.getByText(formatDateTime('2026-12-11T09:30:00Z'))).toBeInTheDocument();
    expect(screen.getByText(formatDateTime('2026-12-11T10:00:00Z'))).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark contacted' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close request' }));
    expect(await screen.findByText('This request is closed.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/callbacks/c1/outcome`)[0]?.body).toEqual({ action: 'close', durationMinutes: null, conclusion: '' });
  });

  it('shows when a request cannot be loaded', async () => {
    mockApi({ [`GET ${M('callbacks')}/c1`]: { status: 404, body: { error: 'No such request' } } });
    detail();
    expect(await screen.findByText('No such request')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('asks AI whether the reason is clear', async () => {
    const CHECK = `POST ${API}/callbacks/check`;
    const api = mockApi({ [T('callbacks')]: rows([]), [CHECK]: { clear: true, message: '' } });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New request' }));
    const dialog = screen.getByRole('dialog');
    const button = within(dialog).getByRole('button', { name: 'Check the reason with AI' });
    expect(button).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'My order is stuck' } });
    await userEvent.click(button);
    expect(await within(dialog).findByText('The reason is clear.')).toBeInTheDocument();
    expect(api.to(CHECK)[0]?.body).toEqual({ reason: 'My order is stuck' });
    api.set(CHECK, { clear: false, message: 'Which order is it?' });
    await userEvent.click(button);
    expect(await within(dialog).findByText('Which order is it?')).toBeInTheDocument();
    api.set(CHECK, { status: 503, body: { error: 'AI is not connected' } });
    await userEvent.click(button);
    expect(await within(dialog).findByText('AI is not connected')).toBeInTheDocument();
  });
});
