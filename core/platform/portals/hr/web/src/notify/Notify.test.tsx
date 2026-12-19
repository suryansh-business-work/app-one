import { checkForm, mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, asha, HR, M, member, page, ravi } from '../fixtures.ts';
import { Notify, noticeSchema, type Notice } from './Notify.tsx';

const sent: Notice = { id: 'n1', kind: 'event', title: 'Team day', text: 'See you there', link: '', audience: 'department', department: 'Tech', sent: 4, by: 'hr@acme.com', at: '2026-12-01T10:00:00Z' };
const left = record({ name: 'Nia Old', email: 'nia@acme.com', department: 'Old desk', status: 'exited' }, { id: 'e9' });
const alone = record({ name: 'No desk', email: 'no@acme.com', status: 'active' }, { id: 'e8' });
const routes = { [`GET ${HR}/notices`]: { items: [sent, { ...sent, id: 'n2', title: 'Hello', audience: 'all' }] }, [`GET ${M('employees')}`]: page([asha, ravi, left, alone]) };
const open = () => renderPage(<Notify title="Send a notice" />, admin);
const choose = async (field: string | RegExp, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const send = () => userEvent.click(screen.getByRole('button', { name: 'Send the notice' }));
const answer = async (title: string, button: string) => userEvent.click(within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name: button }));

describe('Send a notice', () => {
  it('sends to everyone after a question, and shows what was sent', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/notices`]: { ...sent, sent: 3 } });
    open();
    const table = within(await screen.findByRole('table', { name: 'Sent notices' }));
    expect(table.getByText('Team day')).toBeInTheDocument();
    expect(table.getByText('Tech')).toBeInTheDocument();
    expect(table.getByText('Everyone')).toBeInTheDocument();
    await send();
    expect(await screen.findByText('Give it a title.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /^Title/ }), 'Office closed');
    await send();
    await answer('Send to 3 people?', 'Cancel');
    expect(api.to(`POST ${HR}/notices`)).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await send();
    await answer('Send to 3 people?', 'Send');
    expect(await screen.findByText('Sent to 3 people.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`POST ${HR}/notices`)[0]!.body).toEqual({ kind: 'general', title: 'Office closed', text: '', link: '', audience: 'all', department: '', employees: [] });
    expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('');
    expect(api.to(`GET ${HR}/notices`)).toHaveLength(2);
  }, 40_000);

  it('sends to a department or to chosen people', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/notices`]: { ...sent, sent: 1 } });
    open();
    await screen.findByRole('table', { name: 'Sent notices' });
    await choose('Who gets it', 'One department');
    await userEvent.type(screen.getByRole('textbox', { name: /^Title/ }), 'Desk move');
    await userEvent.click(screen.getByRole('combobox', { name: /^Department/ }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Sales', 'Tech']);
    await userEvent.click(screen.getByRole('option', { name: 'Tech' }));
    await send();
    await answer('Send to 1 person?', 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await choose('Who gets it', 'Chosen people');
    await choose(/^People/, 'Ravi Kumar (ravi@acme.com)');
    await send();
    await answer('Send to 1 person?', 'Send');
    await waitFor(() => expect(api.to(`POST ${HR}/notices`)[0]?.body).toMatchObject({ audience: 'people', department: '', employees: ['e2'] }));
  }, 40_000);

  it('checks who gets it and the link', () => {
    const values = { kind: 'general', title: 'A', text: '', link: 'acme.com', audience: 'people', department: '', employees: [] };
    expect(checkForm(noticeSchema, values).errors).toEqual({ link: 'Enter a full link starting with https://', employees: 'Choose at least one person.' });
    expect(checkForm(noticeSchema, { ...values, link: '', audience: 'department' }).errors).toEqual({ department: 'Choose the department.' });
  });

  it('is only for HR', () => {
    mockApi({});
    renderPage(<Notify title="Send a notice" />, member);
    expect(screen.getByText(/Only HR managers/)).toBeInTheDocument();
  });
});
