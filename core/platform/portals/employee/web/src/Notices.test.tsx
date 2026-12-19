import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, member, ME } from './fixtures.ts';
import { Notices, NoticesBell } from './Notices.tsx';

const LIST = `GET ${ME}/notices`;
const fresh = record({ subject: 'Your payslip is ready', text: 'HR released it.', link: 'https://employee.example/o/acme/payslips' }, { id: 'n1' });
const old = record({ subject: 'Your leave was approved', text: 'HR approved it.', readAt: '2026-12-01T10:00:00Z' }, { id: 'n2' });
const page = (path = '/o/acme/notices') => renderPage(<Notices title="Notices" />, { definition, session: member, path });

describe('Notices', () => {
  it('marks one or all as read', async () => {
    const api = mockApi({ [LIST]: { items: [fresh, old], unread: 1 }, [`POST ${ME}/notices/n1/read`]: { unread: 0 }, [`POST ${ME}/notices/read`]: { unread: 0 } });
    page();
    expect(await screen.findByText('1 not read yet.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(api.to(`POST ${ME}/notices/n1/read`)).toHaveLength(1));
    api.set(LIST, { items: [old], unread: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('You have read everything.')).toBeInTheDocument();
    expect(api.to(`POST ${ME}/notices/read`)).toHaveLength(1);
  });

  it('says so when there are none, and when marking fails', async () => {
    const api = mockApi({ [LIST]: { items: [fresh], unread: 1 }, [`POST ${ME}/notices/read`]: { status: 500, body: { error: 'Not now.' } } });
    const { unmount } = page();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
    unmount();
    api.set(LIST, { items: [], unread: 0 });
    page();
    expect(await screen.findByText(/^Nothing yet/)).toBeInTheDocument();
  });

  it('rings in the header, and marks what is opened or everything as read', async () => {
    const api = mockApi({ [LIST]: { items: [fresh, { ...old, values: { ...old.values, text: '' } }], unread: 1 }, [`POST ${ME}/notices/n1/read`]: { unread: 0 }, [`POST ${ME}/notices/read`]: { unread: 0 } });
    renderPage(<><NoticesBell /><Notices title="Notices" /></>, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 new' }));
    const panel = within(await screen.findByRole('dialog', { name: 'Notifications' }));
    expect(panel.getByRole('link', { name: /^Your leave was approved/ })).toHaveAttribute('href', '/o/acme/notices');
    await userEvent.click(panel.getByRole('button', { name: 'Mark all as seen' }));
    await waitFor(() => expect(api.to(`POST ${ME}/notices/read`)).toHaveLength(1));
    const link = panel.getByRole('link', { name: /^Your payslip is ready \(new\)/ });
    expect(link).toHaveAttribute('href', 'https://employee.example/o/acme/payslips');
    api.set(LIST, { items: [old], unread: 0 });
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(link);
    await waitFor(() => expect(api.to(`POST ${ME}/notices/n1/read`)).toHaveLength(1));
    expect(await screen.findByText('You have read everything.')).toBeInTheDocument();
  });

  it('chooses which kinds come, and how', async () => {
    const way = (kind: string, label: string, over = {}) => ({ kind, label, bell: true, email: true, canEmail: true, fixed: false, ...over });
    const items = [way('leave', 'Leave'), way('news', 'News', { email: false, canEmail: false }), way('bank', 'Bank account', { fixed: true })];
    const api = mockApi({ [`${LIST}/settings`]: { items }, [`PUT ${ME}/notices/settings`]: { items } });
    page('/o/acme/notices?selectedtab=settings');
    const leave = within(await screen.findByRole('group', { name: 'Leave' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    const news = within(screen.getByRole('group', { name: 'News' }));
    expect(news.getByText('Only in the portal.')).toBeInTheDocument();
    expect(news.getByRole('switch', { name: 'By email' })).toBeDisabled();
    const bank = within(screen.getByRole('group', { name: 'Bank account' }));
    expect(bank.getByRole('switch', { name: 'On the bell' })).toBeDisabled();
    await userEvent.click(leave.getByRole('switch', { name: 'By email' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Notice settings saved.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(api.to(`PUT ${ME}/notices/settings`)[0]!.body).toEqual({ ways: { leave: { bell: true, email: false }, news: { bell: true, email: false }, bank: { bell: true, email: true } } });
  });

  it('shows a failed load with a retry', async () => {
    const api = mockApi({ [LIST]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(LIST, { items: [old], unread: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Your leave was approved')).toBeInTheDocument();
  });
});
