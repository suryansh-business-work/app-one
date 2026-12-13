import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, definition, member } from './fixtures.ts';
import { Inbox, inView } from './Inbox.tsx';

const mine = record({ message: 'Mine', network: 'instagram', status: 'open', assignee: 'sam@acme.com' }, { id: 'i1' });
const other = record({ message: 'Rude words', network: 'x', status: 'open', assignee: 'ravi@acme.com', flagged: true, flagReason: 'Abuse' }, { id: 'i2' });
const nobody = record({ message: 'When do you open?', network: 'x', status: 'open', flagged: true }, { id: 'i3' });
const spam = record({ message: 'Buy followers', network: 'x', status: 'spam', flagged: true }, { id: 'i4' });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

describe('Inbox', () => {
  it('counts views over open items only', () => {
    const all = [mine, other, nobody, spam];
    const count = (v: Parameters<typeof inView>[1]) => all.filter((i) => inView(i, v, 'sam@acme.com')).length;
    expect([count('open'), count('flagged'), count('unassigned'), count('mine'), count('all')]).toEqual([3, 2, 1, 1, 4]);
  });

  it('says when a view is empty', async () => {
    mockApi({ [`GET ${API}/inbox/summary`]: { open: 0, flagged: 0, unassigned: 0, mine: 0 }, [`GET ${API}/m/inbox`]: page([]) });
    renderPage(<Inbox title="Social inbox" />, { definition, session: member });
    expect(await screen.findByText('Nothing here. New comments arrive with each sync.')).toBeInTheDocument();
  });

  it('switches views', async () => {
    mockApi({ [`GET ${API}/inbox/summary`]: { open: 3, flagged: 2, unassigned: 1, mine: 1 }, [`GET ${API}/m/inbox`]: page([mine, other, nobody]) });
    renderPage(<Inbox title="Social inbox" />, { definition, session: member });
    expect(await screen.findByText('Rude words')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Mine (1)' }));
    expect(screen.queryByText('Rude words')).not.toBeInTheDocument();
    expect(screen.getByText('Mine')).toBeInTheDocument();
  });

  it('keeps a reply within the network limit and sends it', async () => {
    const api = mockApi({ [`GET ${API}/inbox/summary`]: { open: 1, flagged: 1, unassigned: 1, mine: 0 }, [`GET ${API}/m/inbox`]: page([nobody]), [`POST ${API}/inbox/i3/reply`]: { item: nobody } });
    renderPage(<Inbox title="Social inbox" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    expect(await within(dialog).findByText('Write the reply first.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Your reply'));
    await userEvent.paste('a'.repeat(281));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    expect(await within(dialog).findByText('A reply on X is at most 280 characters.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Your reply'));
    await userEvent.type(within(dialog).getByLabelText('Your reply'), 'From 9 every day!');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    await screen.findByText('When do you open?');
    expect(api.to(`POST ${API}/inbox/i3/reply`)[0]?.body).toEqual({ text: 'From 9 every day!' });
  });

  it('assigns an item to me', async () => {
    const api = mockApi({ [`GET ${API}/inbox/summary`]: { open: 1, flagged: 1, unassigned: 1, mine: 0 }, [`GET ${API}/m/inbox`]: page([nobody]), [`PUT ${API}/m/inbox/i3`]: nobody });
    renderPage(<Inbox title="Social inbox" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Assign to me' }));
    expect(api.to(`PUT ${API}/m/inbox/i3`)[0]?.body).toMatchObject({ values: { assignee: 'sam@acme.com' }, version: 1 });
  });
});
