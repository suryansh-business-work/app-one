import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocation } from 'react-router-dom';
import { useApi, request } from '../api.ts';
import { mockApi, renderPage } from '../testing.tsx';
import { NoticeBell, noticesChanged, useNoticesChanged, type Notice, type NoticeFeed } from './NoticeBell.tsx';

const PATH = '/api/o/acme/notices';
const at = '2026-12-18T10:00:00Z';
const notice = (n: number, over: Partial<Notice> = {}): Notice => ({ id: `n${n}`, title: `Notice ${n}`, detail: `About ${n}`, at, unread: true, href: `/o/acme/posts?post=${n}`, ...over });
const some: NoticeFeed = {
  unread: 2,
  items: [notice(1), notice(2, { href: 'https://hr.example/o/acme/leave' }), notice(3, { unread: false, detail: undefined, href: `${window.location.origin}/o/acme/inbox#top` })],
};

function Where() {
  const at = useLocation();
  return <output data-testid="where">{at.pathname}{at.search}{at.hash}</output>;
}

/** A page that shows the same notices as the bell. */
function Page() {
  const { data, reload } = useApi<NoticeFeed>(PATH);
  useNoticesChanged(reload);
  return <output data-testid="page">{data?.unread}</output>;
}

const seen = () => request(PATH, { method: 'PUT', body: { all: true } });
const bell = (onOpen?: (n: Notice) => Promise<unknown>) => renderPage(
  <><NoticeBell<NoticeFeed> path={PATH} read={(a) => a} onSeen={seen} onOpen={onOpen} page="/o/acme/alerts" /><Where /></>,
);
const open = async (name: RegExp | string = 'Notifications, 2 new') => {
  await userEvent.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog', { name: 'Notifications' });
};

afterEach(() => vi.useRealTimers());

describe('NoticeBell', () => {
  it('counts the new ones and lists the latest, each a link to its page', async () => {
    mockApi({ [`GET ${PATH}`]: some });
    bell();
    const button = await screen.findByRole('button', { name: 'Notifications, 2 new' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(within(button).getByText('2')).toBeInTheDocument();
    const panel = await open();
    const [first, second, third] = within(panel).getAllByRole('listitem');
    expect(within(first!).getByRole('link', { name: /^Notice 1 \(new\)/ })).toHaveAttribute('href', '/o/acme/posts?post=1');
    expect(within(second!).getByRole('link')).toHaveAttribute('href', 'https://hr.example/o/acme/leave');
    expect(within(third!).getByRole('link', { name: /^Notice 3(?! \(new\))/ })).toHaveAttribute('href', '/o/acme/inbox#top');
    expect(within(panel).getByRole('link', { name: 'See all notifications' })).toHaveAttribute('href', '/o/acme/alerts');
  });

  it('shows no number without new ones, and never one that its name does not say', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { unread: 3, items: [] } });
    bell();
    const three = await screen.findByRole('button', { name: 'Notifications, 3 new' });
    expect(three).toHaveTextContent(/^3$/);
    api.set(`GET ${PATH}`, { unread: 120, items: [] });
    act(() => noticesChanged());
    const many = await screen.findByRole('button', { name: 'Notifications, 99+ new' });
    expect(many).toHaveTextContent(/^99\+$/);
    api.set(`GET ${PATH}`, { unread: 0, items: [] });
    act(() => noticesChanged());
    const none = await screen.findByRole('button', { name: 'Notifications' });
    expect(none.textContent).toBe('');
  });

  it('opens, moves and closes with the keyboard', async () => {
    mockApi({ [`GET ${PATH}`]: some });
    bell();
    await screen.findByRole('button', { name: 'Notifications, 2 new' });
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await userEvent.tab();
    expect(panel).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications, 2 new' })).toHaveFocus());
  });

  it('marks all as seen, and the page of notices follows', async () => {
    const api = mockApi({ [`GET ${PATH}`]: some, [`PUT ${PATH}`]: {} });
    renderPage(<><NoticeBell<NoticeFeed> path={PATH} read={(a) => a} onSeen={seen} page="/o/acme/alerts" /><Page /></>);
    await waitFor(() => expect(screen.getByTestId('page')).toHaveTextContent('2'));
    const panel = await open();
    api.set(`GET ${PATH}`, { unread: 0, items: [] });
    await userEvent.click(within(panel).getByRole('button', { name: 'Mark all as seen' }));
    expect(await within(panel).findByText(/^Nothing new/)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Mark all as seen' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('page')).toHaveTextContent('0'));
    expect(api.to(`PUT ${PATH}`)).toHaveLength(1);
  });

  it('marks one as seen when it is opened, and says so when that fails', async () => {
    mockApi({ [`GET ${PATH}`]: some });
    const opened = vi.fn(async (n: Notice) => { if (n.id === 'n1') throw new Error('Not now.'); });
    bell(opened);
    let panel = await open();
    await userEvent.click(within(panel).getByRole('link', { name: /Notice 1/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/acme/posts?post=1');
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    panel = await open();
    await userEvent.click(within(panel).getByRole('link', { name: /Notice 3/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/acme/inbox#top');
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('leaves a notice as it is when the portal marks only all of them', async () => {
    const api = mockApi({ [`GET ${PATH}`]: some });
    bell();
    const panel = await open();
    await userEvent.click(within(panel).getByRole('link', { name: 'See all notifications' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/acme/alerts');
    const again = await open();
    await userEvent.click(within(again).getByRole('link', { name: /Notice 1/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/o/acme/posts?post=1');
    expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('shows the latest eight of many, and a count that stops at 99', async () => {
    mockApi({ [`GET ${PATH}`]: { unread: 120, items: Array.from({ length: 12 }, (_, i) => notice(i)) } });
    bell();
    expect(await screen.findByText('99+')).toBeInTheDocument();
    expect(within(await open('Notifications, 99+ new')).getAllByRole('listitem')).toHaveLength(8);
  });

  it('says what went wrong and tries again', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Down' } } });
    bell();
    const panel = await open('Notifications');
    expect(await within(panel).findByText('Down')).toBeInTheDocument();
    api.set(`GET ${PATH}`, some);
    await userEvent.click(within(panel).getByRole('button', { name: 'Retry' }));
    expect(await within(panel).findByText('Notice 1 (new)')).toBeInTheDocument();
  });

  it('looks for new ones every minute, and when somebody read some', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({ [`GET ${PATH}`]: some });
    bell();
    await waitFor(() => expect(api.calls).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(api.calls).toHaveLength(2);
    act(() => noticesChanged());
    await waitFor(() => expect(api.calls).toHaveLength(3));
  });
});
