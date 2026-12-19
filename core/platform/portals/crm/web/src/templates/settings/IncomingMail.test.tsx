import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member, owner } from '../../fixtures.ts';
import { IncomingMail } from './IncomingMail.tsx';

vi.setConfig({ testTimeout: 30_000 });

const PATH = `${CRM}/settings/incoming-mail`;
const answer = { leadInboxes: [], inboxes: ['hello@acme.com', 'sales@acme.com'], revision: 1, canManage: true };
const LABEL = 'Inboxes that make new leads';

describe('incoming emails', () => {
  it('chooses a known inbox and a typed one, and switches it off', async () => {
    const api = mockApi({ [`GET ${PATH}`]: answer, [`PUT ${PATH}`]: { ...answer, leadInboxes: ['sales@acme.com', 'new@acme.com'], revision: 2 } });
    renderPage(<IncomingMail />, { session: owner, definition });
    const box = await screen.findByRole('combobox', { name: LABEL });
    await userEvent.click(box);
    await userEvent.click(await screen.findByRole('option', { name: 'sales@acme.com' }));
    await userEvent.type(box, ' new@acme.com');
    api.set(`GET ${PATH}`, { ...answer, leadInboxes: ['sales@acme.com', 'new@acme.com'], revision: 2 });
    await userEvent.click(screen.getByRole('button', { name: 'Save inboxes' }));
    expect(await screen.findByText('Saved. New people who write there become leads.', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[0]!.body).toEqual({ leadInboxes: ['sales@acme.com', 'new@acme.com'], revision: 1 });
    expect(await screen.findByText('new@acme.com')).toBeInTheDocument();

    api.set(`PUT ${PATH}`, { ...answer, revision: 3 });
    await userEvent.click(box);
    await userEvent.keyboard('{Backspace}{Backspace}');
    await userEvent.click(screen.getByRole('button', { name: 'Save inboxes' }));
    expect(await screen.findByText('Saved. Nobody becomes a lead by writing.', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[1]!.body).toEqual({ leadInboxes: [], revision: 2 });
  });

  it('says what is wrong with an address, and what the server refuses', async () => {
    const api = mockApi({ [`GET ${PATH}`]: answer, [`PUT ${PATH}`]: { status: 422, body: { error: 'x@acme.com is not connected', fields: { leadInboxes: 'x@acme.com is not connected' } } } });
    renderPage(<IncomingMail />, { session: owner, definition });
    const box = await screen.findByRole('combobox', { name: LABEL });
    await userEvent.type(box, 'hello{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Save inboxes' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)).toHaveLength(0);
    await userEvent.click(box);
    await userEvent.keyboard('{Backspace}');
    await userEvent.type(box, 'x@acme.com{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Save inboxes' }));
    expect(await screen.findAllByText('x@acme.com is not connected')).not.toHaveLength(0);
  });

  it('is read only for members, and can be loaded again after a failure', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Something went wrong.' } } });
    renderPage(<IncomingMail />, { session: member, definition });
    expect(await screen.findByText('Something went wrong.')).toBeInTheDocument();
    api.set(`GET ${PATH}`, { ...answer, leadInboxes: ['hello@acme.com'], canManage: false });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: LABEL })).toBeDisabled());
    expect(screen.getByText('hello@acme.com')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save inboxes' })).not.toBeInTheDocument();
  });
});
