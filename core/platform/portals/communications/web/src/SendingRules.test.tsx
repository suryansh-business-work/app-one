import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ChannelRules } from './deskApi.ts';
import { API, definition, member } from './fixtures.ts';
import { SendingRules } from './SendingRules.tsx';

const admin = sessionAs('communications', 'admin');
const PATH = `${API}/sending-rules`;
const item = (channel: string, name: string, more: Partial<ChannelRules> = {}): ChannelRules => ({ channel, name, version: 0, updatedBy: null, updatedAt: null, rules: {}, held: 0, sentToday: 0, ...more });
const items = [item('email', 'Email', { rules: { dailyCap: 100, rateMarketing: 0.5 }, version: 2, sentToday: 12 }), item('whatsapp', 'WhatsApp', { version: 4, held: 3, updatedAt: '2026-12-10T10:00:00Z', updatedBy: 'asha@acme.com', rules: { paused: true, pauseReason: 'Wrong text' } }), item('sms', 'SMS', { updatedAt: '2026-12-10T10:00:00Z' })];
const open = (session = admin) => renderPage(<SendingRules title="Sending rules" />, { definition, session });
const card = async (name: string) => within(await screen.findByRole('group', { name }));

describe('Sending rules', () => {
  it('shows everyone the rules, but only admins may change them', async () => {
    mockApi({ [`GET ${PATH}`]: { items } });
    open(member);
    const wa = await card('WhatsApp');
    expect(screen.getByText('Only admins of the organization can change these.')).toBeInTheDocument();
    expect(wa.getByText('Sending is stopped: Wrong text')).toBeInTheDocument();
    expect(wa.getByText(/3 on hold · Changed .* by asha@acme.com/)).toBeInTheDocument();
    expect(wa.getByRole('switch')).toBeDisabled();
    expect(wa.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect((await card('Email')).getByLabelText('Most messages a day')).toHaveValue('100');
  });

  it('checks and saves limits, prices and a target', async () => {
    const after = [{ ...items[0]!, version: 3, rules: { dailyCap: 0, monthlyTarget: 5000 } }, items[1]!, items[2]!];
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`PUT ${PATH}/email`]: { items: after, released: 0 } });
    open();
    const email = await card('Email');
    expect(email.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.clear(email.getByLabelText('Most messages a day'));
    await userEvent.type(email.getByLabelText('Most messages a day'), '1.5');
    await userEvent.type(email.getByLabelText('Monthly target'), '5000');
    await userEvent.clear(email.getByLabelText('Marketing'));
    await userEvent.type(email.getByLabelText('Utility'), 'free');
    await userEvent.click(email.getByRole('button', { name: 'Save' }));
    expect(email.getByText('Enter a whole number, or leave it empty for no limit')).toBeInTheDocument();
    expect(email.getByText(/Enter an amount of 0 or more/)).toBeInTheDocument();
    await userEvent.clear(email.getByLabelText('Most messages a day'));
    await userEvent.clear(email.getByLabelText('Utility'));
    await userEvent.type(email.getByLabelText('Utility'), '0.12');
    await userEvent.click(email.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/email`)[0]!.body).toEqual({ version: 2, rules: { paused: false, pauseReason: '', dailyCap: 0, personWeeklyCap: 0, monthlyTarget: 5000, rateMarketing: 0, rateUtility: 0.12 } });
    await waitFor(async () => expect((await card('Email')).getByLabelText('Monthly target')).toHaveValue('5000'));
  });

  it('asks before stopping a channel, with a reason', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`PUT ${PATH}/sms`]: { status: 409, body: { error: 'Someone changed these rules first.' } } });
    open();
    const sms = await card('SMS');
    await userEvent.click(sms.getByRole('switch', { name: 'Stop sending SMS' }));
    await userEvent.click(sms.getByRole('button', { name: 'Save' }));
    expect(sms.getByText('Say why sending stops, so others know')).toBeInTheDocument();
    await userEvent.type(sms.getByLabelText('Why it is stopped'), 'New sender name');
    await userEvent.click(sms.getByRole('button', { name: 'Save' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`PUT ${PATH}/sms`)).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(sms.getByRole('button', { name: 'Save' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stop sending' }));
    expect(await sms.findByText('Someone changed these rules first.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/sms`)[0]!.body).toMatchObject({ version: 0, rules: { paused: true, pauseReason: 'New sender name' } });
  });

  it('starts a channel again and lets waiting messages go', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`PUT ${PATH}/whatsapp`]: { items, released: 3 } });
    open();
    const wa = await card('WhatsApp');
    await userEvent.click(wa.getByRole('switch'));
    await userEvent.click(wa.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved. 3 waiting messages go out now.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/whatsapp`)[0]!.body).toMatchObject({ rules: { paused: false, pauseReason: '' } });
  });

  it('says when the rules do not load, or the save never arrived', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'The database is not answering.' } } });
    const view = open();
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    view.unmount();
    api.set(`GET ${PATH}`, { items });
    api.set(`PUT ${PATH}/whatsapp`, () => { throw new Error('The connection was lost.'); });
    open();
    const wa = await card('WhatsApp');
    await userEvent.click(wa.getByRole('switch'));
    await userEvent.click(wa.getByRole('button', { name: 'Save' }));
    expect(await wa.findByRole('alert', { name: '' }).catch(() => wa.findAllByRole('alert'))).toBeTruthy();
    await waitFor(() => expect(wa.getByRole('button', { name: 'Save' })).toBeEnabled());
  });
});
