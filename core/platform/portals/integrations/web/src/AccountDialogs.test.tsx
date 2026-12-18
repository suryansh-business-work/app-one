import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CostDialog, ModelsDialog, NumberDialog, SlackDialog } from './AccountDialogs.tsx';
import type { AiModel, Connection, SlackWorkspace } from './types.ts';

const SLACK = 'GET /api/o/acme/connections/c1/slack';
const JOIN = 'POST /api/o/acme/connections/c1/slack/join';
const CHANNEL = 'PUT /api/o/acme/connections/c1/slack/channel';
const NUMBER = 'GET /api/o/acme/connections/c1/number';
const MODELS = 'GET /api/o/acme/connections/c1/models';
const MODEL = 'PUT /api/o/acme/connections/c1/model';
const COST = 'GET /api/o/acme/whatsapp-cost';

const connection = { id: 'c1', name: 'Main', provider: 'slack', slot: 'chat' } as Connection;
const props = { org: 'acme', connection, onClose: () => undefined };
const item = (text: string) => screen.getByText(text).closest<HTMLElement>('[class*=MuiStack-root]')!;

describe('Slack channels and permissions', () => {
  const channel = (c: Partial<SlackWorkspace['channels'][number]> & { id: string; name: string }) => ({ private: false, joined: false, people: null, ...c });
  const workspace: SlackWorkspace = {
    team: 'Acme',
    bot: 'alerts',
    permissions: [
      { scope: 'chat:write', what: 'Post messages', needed: true, granted: true },
      { scope: 'channels:read', what: 'See public channels', needed: true, granted: false },
      { scope: 'groups:read', what: 'See private channels', needed: false, granted: false },
    ],
    channels: [channel({ id: 'C1', name: 'alerts', joined: true, people: 1 }), channel({ id: 'C2', name: 'support', people: 7 }), channel({ id: 'C3', name: 'board', private: true, joined: true }), channel({ id: 'C4', name: 'general', joined: true })],
    more: true,
    defaultChannel: '#alerts',
  };

  it('shows what is granted, what is missing and where the bot is', async () => {
    const api = mockApi({ [SLACK]: workspace });
    renderPage(<SlackDialog {...props} />);
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByText('alerts in Acme')).toBeInTheDocument();
    for (const state of ['Granted', 'Missing', 'Not granted']) expect(screen.getByTitle(state)).toBeInTheDocument();
    expect(screen.getByText(/then install the app again/)).toBeInTheDocument();
    expect(screen.getByText('Public · 1 person · the bot is in it')).toBeInTheDocument();
    expect(screen.getByText('Public · 7 people · the bot is not in it')).toBeInTheDocument();
    expect(screen.getByText('Private · the bot is in it')).toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText(/There are more channels/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a channel'), '#SUP');
    expect(screen.queryByText('#alerts')).not.toBeInTheDocument();
    expect(screen.getByText('#support')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a channel'), 'x');
    expect(screen.getByText('No such channel.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await vi.waitFor(() => expect(api.to(SLACK)).toHaveLength(2));
  });

  it('adds the bot to a channel and makes one the default', async () => {
    const api = mockApi({ [SLACK]: workspace, [JOIN]: { channel: {} }, [CHANNEL]: {} });
    renderPage(<SlackDialog {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add the bot to #support' }));
    expect(await screen.findByText('The bot is in #support now.')).toBeInTheDocument();
    expect(api.to(JOIN)[0]?.body).toEqual({ channel: 'C2' });
    api.set(SLACK, { ...workspace, defaultChannel: 'C4' });
    await userEvent.click(screen.getByRole('button', { name: 'Make #general the default' }));
    expect(await screen.findByText('Messages without a channel go to #general.')).toBeInTheDocument();
    expect(api.to(CHANNEL)[0]?.body).toEqual({ channel: 'C4' });
    expect(await screen.findByRole('button', { name: 'Make #alerts the default' })).toBeInTheDocument();
  });

  it('says why it could not, and the notice closes', async () => {
    mockApi({ [SLACK]: { ...workspace, more: false }, [JOIN]: { status: 400, body: { error: 'The channel is archived.' } } });
    renderPage(<SlackDialog {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add the bot to #support' }));
    const said = await screen.findByText('The channel is archived.');
    await userEvent.click(within(said.closest<HTMLElement>('.MuiAlert-root')!).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('The channel is archived.')).not.toBeInTheDocument();
  });

  it('says when the bot sees nothing, and when Slack refused', async () => {
    const all = workspace.permissions.map((p) => ({ ...p, granted: true }));
    const api = mockApi({ [SLACK]: { ...workspace, permissions: all, channels: [] } });
    renderPage(<SlackDialog {...props} />);
    expect(await screen.findByText('The bot sees no channels.')).toBeInTheDocument();
    expect(screen.queryByText(/then install the app again/)).not.toBeInTheDocument();
    api.set(SLACK, { status: 400, body: { error: 'Slack refused the token.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Slack refused the token.')).toBeInTheDocument();
  });
});

describe('WhatsApp number', () => {
  it('shows how the number stands, and asks again', async () => {
    const api = mockApi({ [NUMBER]: { checks: [{ id: 'limit', state: 'ok', label: 'Sending limit', detail: '10,000 new people a day.' }] } });
    renderPage(<NumberDialog {...props} />);
    expect(await screen.findByText('10,000 new people a day.')).toBeInTheDocument();
    api.set(NUMBER, { status: 400, body: { error: 'Token expired' } });
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Token expired')).toBeInTheDocument();
  });
});

describe('Models', () => {
  const model = (m: Partial<AiModel> & { id: string }): AiModel => ({ name: '', reads: null, input: null, output: null, ends: null, warning: '', ...m });
  const models = [model({ id: 'big', name: 'Big One', reads: 200_000, input: 10, output: 50, warning: 'Dear: $50 for a million tokens of answer.' }), model({ id: 'small', reads: 900, input: 0.1 }), model({ id: 'same', name: 'same' })];

  it('lists them with what is known, and chooses one', async () => {
    const api = mockApi({ [MODELS]: { models, current: 'old', known: false }, [MODEL]: {} });
    renderPage(<ModelsDialog {...props} />);
    expect(await screen.findByText(/^old is not in the provider's list/)).toBeInTheDocument();
    expect(screen.getByText('big · 200k tokens · $10 in, $50 out per million tokens')).toBeInTheDocument();
    expect(screen.getByText('900 tokens')).toBeInTheDocument();
    expect(screen.getByText(/^Dear/)).toBeInTheDocument();
    expect(item('same')).toBeInTheDocument();
    api.set(MODELS, { models, current: 'small', known: true });
    await userEvent.click(screen.getByRole('button', { name: 'Use small' }));
    expect(await screen.findByText('small answers from now on.')).toBeInTheDocument();
    expect(api.to(MODEL)[0]?.body).toEqual({ model: 'small' });
    expect(await screen.findByText('In use')).toBeInTheDocument();
    expect(screen.queryByText(/is not in the provider's list/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use Big One' }));
    expect(await screen.findByText('Big One answers from now on.')).toBeInTheDocument();
  });

  it('finds one by name or id, and says why the list could not be read', async () => {
    const api = mockApi({ [MODELS]: { models, current: '', known: false } });
    const { unmount } = renderPage(<ModelsDialog {...props} />);
    await userEvent.type(await screen.findByLabelText('Find a model'), 'big o');
    expect(screen.getByText('Big One')).toBeInTheDocument();
    expect(screen.queryByText('small')).not.toBeInTheDocument();
    expect(screen.queryByText(/is not in the provider's list/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find a model'), 'zz');
    expect(screen.getByText('No such model.')).toBeInTheDocument();
    unmount();
    api.set(MODELS, { status: 400, body: { error: 'Wrong key.' } });
    renderPage(<ModelsDialog {...props} />);
    expect(await screen.findByText('Wrong key.')).toBeInTheDocument();
  });
});

describe('What messages cost', () => {
  it('counts with the price list', async () => {
    const api = mockApi({ [COST]: { category: 'marketing', price: 0.86, count: 1000, total: 860, currency: 'INR', rate: 'Marketing, India' } });
    renderPage(<CostDialog {...props} />);
    expect(await screen.findByText(/860\.00 for 1000, at 0\.86 each \(Marketing, India\)\.$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Kind' }));
    await userEvent.click(screen.getByRole('option', { name: 'Sign-in code' }));
    fireEvent.change(screen.getByLabelText('Country code or number'), { target: { value: ' 91 ' } });
    await vi.waitFor(() => expect(Object.fromEntries(api.to(COST).at(-1)!.query)).toEqual({ category: 'authentication', to: '91', count: '1000' }));
    fireEvent.change(screen.getByLabelText('Messages'), { target: { value: '0' } });
    expect(screen.getByText('A whole number, 1 or more.')).toBeInTheDocument();
    expect(screen.queryByText(/each/)).not.toBeInTheDocument();
  });

  it('says when there is no price', async () => {
    mockApi({ [COST]: { status: 404, body: { error: 'There is no price: add one under Message prices.' } } });
    renderPage(<CostDialog {...props} />);
    expect(await screen.findByText(/add one under Message prices/)).toBeInTheDocument();
  });
});
