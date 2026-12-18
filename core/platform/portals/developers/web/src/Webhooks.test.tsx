import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EventPicker, eventLabel } from './EventPicker.tsx';
import { catalogue, definition, hook, ORG, page } from './fixtures.ts';
import { webhookSchema } from './schemas.ts';
import { Webhooks } from './Webhooks.tsx';

const HOOKS = `GET ${ORG}/m/webhooks`;
const LISTS = `GET ${ORG}/api/catalogue`;
const show = (role: 'owner' | 'member' = 'owner') => renderPage(<Webhooks title="Webhooks" />, { definition, session: sessionAs('developers', role) });
const card = (name = 'Order sync') => screen.findByRole('group', { name });

describe('the webhook form rules', () => {
  it('take only https addresses and at least one event', () => {
    const problems = (url: string) => webhookSchema.safeParse({ name: 'x', url, events: ['crm.deals.*'] }).error?.issues.map((i) => i.message) ?? [];
    expect(problems('https://api.example.com/hooks')).toEqual([]);
    expect(problems('http://api.example.com')).toEqual(['Use a full https address, such as https://api.example.com/hooks.']);
    expect(problems('api.example.com')).toHaveLength(1);
    expect(problems('')).toEqual(['The address is required']);
    expect(webhookSchema.safeParse({ name: 'x', url: 'https://a.example', events: [] }).error?.issues[0]?.message).toBe('Choose at least one event.');
  });
});

describe('Event picker', () => {
  const pick = (picked: string[], portals = catalogue.events) => {
    const onChange = vi.fn();
    const view = renderPage(<EventPicker portals={portals} picked={picked} onChange={onChange} error="Choose at least one event." />, { definition });
    return { onChange, ...view };
  };

  it('names events in words', () => {
    expect(eventLabel(catalogue.events, 'hr.people.*')).toBe('HR: everything in People');
    expect(eventLabel(catalogue.events, 'crm.deals.updated')).toBe('CRM: Deal changed');
    expect(eventLabel(catalogue.events, 'old.one.created')).toBe('old.one.created');
  });

  it('opens on the portal of the first event, and "everything" replaces single events', async () => {
    const { onChange } = pick(['hr.people.created', 'crm.deals.created']);
    expect(screen.getByRole('combobox', { name: 'Events of' })).toHaveTextContent('HR');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Person changed' }));
    expect(onChange).toHaveBeenLastCalledWith(['hr.people.created', 'crm.deals.created', 'hr.people.updated']);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Everything in People' }));
    expect(onChange).toHaveBeenLastCalledWith(['crm.deals.created', 'hr.people.*']);
    await userEvent.click(within(screen.getByRole('group', { name: 'Chosen events' })).getAllByTestId('CancelIcon')[0]!);
    expect(onChange).toHaveBeenLastCalledWith(['crm.deals.created']);
  });

  it('switches the portal and unticks "everything"', async () => {
    const { onChange } = pick(['crm.deals.*']);
    expect(screen.getByRole('checkbox', { name: 'Deal created' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Everything in Deals' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await userEvent.click(screen.getByRole('combobox', { name: 'Events of' }));
    await userEvent.click(await screen.findByRole('option', { name: 'HR' }));
    expect(screen.getByRole('checkbox', { name: 'Person created' })).toBeEnabled();
  });

  it('says when nothing is chosen, and when there is nothing to choose from', () => {
    pick([]).unmount();
    pick(['crm.deals.*'], []);
    expect(screen.getByText('The portals have not told their events yet. Try again in a minute.')).toBeInTheDocument();
  });
});

describe('Webhooks', () => {
  it('shows each webhook with how it does', async () => {
    mockApi({ [HOOKS]: page([hook(), hook({ name: 'Old', status: 'failing', failures: null, lastSuccessAt: null, lastError: 'It answered 500.' }, 'h2')]) });
    show();
    const first = await card();
    for (const text of ['https://api.example.com/hooks', 'crm.deals.*', '•••• x7Qa']) expect(within(first).getByText(text)).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'Deliveries' })).toHaveAttribute('href', '/o/acme/webhook-deliveries?webhook=h1');
    expect(within(await card('Old')).getByText('It answered 500.')).toBeInTheDocument();
    expect(screen.getByText('Failing')).toBeInTheDocument();
    expect(screen.getByLabelText('Check a signature').textContent).toContain('timingSafeEqual');
  });

  it('says when there are none or they do not load, and lets members only look', async () => {
    const api = mockApi({ [HOOKS]: { status: 500, body: { error: 'Database down' } } });
    show('member').unmount();
    show('member');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(await screen.findByText('Database down')).toBeInTheDocument();
    api.set(HOOKS, page([]));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No webhooks yet. Make one to get events in your own app.')).toBeInTheDocument();
    expect(screen.getByText("Only the organization's owners and admins can make, change or test webhooks.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New webhook' })).not.toBeInTheDocument();
  });

  it('gives members no buttons on a webhook', async () => {
    mockApi({ [HOOKS]: page([hook()]) });
    show('member');
    expect(within(await card()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('makes a webhook from the event list and shows the signing secret once', async () => {
    const api = mockApi({ [HOOKS]: page([]), [LISTS]: catalogue, [`POST ${ORG}/webhooks`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { url: 'This address is not public.' } } } });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'New webhook' }));
    const dialog = screen.getByRole('dialog', { name: 'New webhook' });
    const create = within(dialog).getByRole('button', { name: 'Create webhook' });
    await userEvent.click(create);
    expect(await within(dialog).findByText('Webhook name is required')).toBeInTheDocument();
    expect(await within(dialog).findByText('Choose at least one event.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Name/ }), 'Order sync');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Address/ }), 'https://api.example.com/hooks');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Deal created' }));
    await userEvent.click(create);
    expect(await within(dialog).findByText('This address is not public.')).toBeInTheDocument();
    api.set(`POST ${ORG}/webhooks`, { webhook: hook(), secret: 'whsec_abc' });
    await userEvent.click(create);
    const reveal = await screen.findByRole('dialog', { name: 'Webhook created' });
    expect(within(reveal).getByRole('textbox', { name: 'Signing secret' })).toHaveValue('whsec_abc');
    expect(within(reveal).getByRole('button', { name: 'Copy secret' })).toBeInTheDocument();
    expect(api.to(`POST ${ORG}/webhooks`).at(-1)?.body).toEqual({ name: 'Order sync', url: 'https://api.example.com/hooks', events: ['crm.deals.created'] });
    await userEvent.click(within(reveal).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('changes one with the version that was read', async () => {
    const api = mockApi({ [HOOKS]: page([hook()]), [LISTS]: catalogue, [`PUT ${ORG}/webhooks/h1`]: { webhook: hook() } });
    show();
    await userEvent.click(within(await card()).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit “Order sync”' });
    expect(await within(dialog).findByText('CRM: everything in Deals')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Name/ }), ' 2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The webhook is saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${ORG}/webhooks/h1`)[0]?.body).toEqual({ name: 'Order sync 2', url: 'https://api.example.com/hooks', events: ['crm.deals.*'], version: 1 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(await card()).getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends a test and shows what the address said', async () => {
    const works = { ok: true, delivery: 'd1', statusCode: 200, durationMs: 84, error: null, response: '{"got":true}' };
    const api = mockApi({ [HOOKS]: page([hook()]), [`POST ${ORG}/webhooks/h1/test`]: works });
    const answers = fetch;
    let answer: () => void = () => {};
    const slow = new Promise<void>((resolve) => { answer = resolve; });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/test')) await slow;
      return answers(url, init);
    });
    show();
    await userEvent.click(within(await card()).getByRole('button', { name: 'Send a test' }));
    expect(await screen.findByRole('button', { name: 'Working…' })).toBeDisabled();
    answer();
    const good = await screen.findByRole('dialog', { name: 'Test of “Order sync”' });
    expect(within(good).getByText('The address answered 200 in 84 ms.')).toBeInTheDocument();
    expect(within(good).getByLabelText('What it answered').textContent).toContain('"got": true');
    await userEvent.click(within(good).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(`POST ${ORG}/webhooks/h1/test`, { ok: false, delivery: 'd2', statusCode: null, durationMs: 10_000, error: 'It did not answer within 10 seconds.', response: '' });
    await userEvent.click(within(await card()).getByRole('button', { name: 'Send a test' }));
    expect(await screen.findByText('It did not answer within 10 seconds.')).toBeInTheDocument();
    expect(screen.queryByLabelText('What it answered')).not.toBeInTheDocument();
  });

  it('pauses one and starts another again', async () => {
    const api = mockApi({ [HOOKS]: page([hook(), hook({ name: 'Old', status: 'paused' }, 'h2')]), [`PUT ${ORG}/webhooks/h1`]: { webhook: hook() }, [`PUT ${ORG}/webhooks/h2`]: { webhook: hook() } });
    show();
    await userEvent.click(within(await card()).getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('The webhook is paused.')).toBeInTheDocument();
    expect(api.to(`PUT ${ORG}/webhooks/h1`)[0]?.body).toEqual({ status: 'paused', version: 1 });
    await userEvent.click(within(await card('Old')).getByRole('button', { name: 'Start again' }));
    await waitFor(() => expect(api.to(`PUT ${ORG}/webhooks/h2`)[0]?.body).toEqual({ status: 'active', version: 1 }));
    expect(await screen.findByText('The webhook gets events again.', {}, { timeout: 10_000 })).toBeInTheDocument();
  }, 20_000);

  it('makes a new secret only after asking', async () => {
    const api = mockApi({ [HOOKS]: page([hook()]), [`POST ${ORG}/webhooks/h1/secret`]: { webhook: hook(), secret: 'whsec_new' } });
    show();
    await userEvent.click(within(await card()).getByRole('button', { name: 'New secret' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${ORG}/webhooks/h1/secret`)).toHaveLength(0);
    await userEvent.click(within(await card()).getByRole('button', { name: 'New secret' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Make a new secret' }));
    expect(await screen.findByDisplayValue('whsec_new')).toBeInTheDocument();
  });

  it('deletes only after asking, and says when it fails', async () => {
    const api = mockApi({ [HOOKS]: page([hook()]), [`DELETE ${ORG}/webhooks/h1`]: { status: 404, body: { error: 'There is no webhook like that.' } } });
    show();
    const remove = async () => userEvent.click(within(await card()).getByRole('button', { name: 'Delete' }));
    await remove();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await remove();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete webhook' }));
    expect(await screen.findByText('There is no webhook like that.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(`DELETE ${ORG}/webhooks/h1`, { status: 200, body: null });
    await remove();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete webhook' }));
    expect(await screen.findByText('The webhook is deleted.', {}, { timeout: 10_000 })).toBeInTheDocument();
  }, 20_000);
});
