import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, member, ME } from './fixtures.ts';
import { Notices } from './Notices.tsx';

const LIST = `GET ${ME}/notices`;
const fresh = record({ subject: 'Your payslip is ready', text: 'HR released it.', link: 'https://employee.example/o/acme/payslips' }, { id: 'n1' });
const old = record({ subject: 'Your leave was approved', text: 'HR approved it.', readAt: '2026-12-01T10:00:00Z' }, { id: 'n2' });
const page = () => renderPage(<Notices title="Notices" />, { definition, session: member });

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
    expect(await screen.findByText(/^What happened with your leave/)).toBeInTheDocument();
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

  it('shows a failed load with a retry', async () => {
    const api = mockApi({ [LIST]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(LIST, { items: [old], unread: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Your leave was approved')).toBeInTheDocument();
  });
});
