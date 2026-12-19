import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { PAIRING, dayOf, daysOf, expectAccessible, failure, fakeBridge, open, snapshotOf } from './test/app.tsx';
import { media } from './test/media.ts';

const NOTICE = { id: 'n1', title: 'Office closed', text: 'On Friday.', from: 'Mia Berg', at: 1 };

afterEach(() => vi.useRealTimers());

describe('the window', () => {
  it('waits for the first state, and for a state that comes by itself when asking failed', async () => {
    const fake = fakeBridge(snapshotOf());
    fake.reply('state', failure('no'));
    const { unmount } = render(<App bridge={fake.bridge} nonce="n0nce" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    await act(async () => fake.listeners.forEach((listener) => listener(snapshotOf())));
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    unmount();
    expect(fake.listeners.size).toBe(0);
  });

  it('puts its nonce on every style and follows the colours of the system', async () => {
    media.dark = true;
    await open();
    expect([...document.querySelectorAll<HTMLStyleElement>('style[data-emotion^="dash"]')].every(({ nonce }) => nonce === 'n0nce')).toBe(true);
    expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(13, 12, 16)');
  });

  it('shows the page that fits the state', async () => {
    const { update } = await open({ phase: 'signed-out' });
    expect(screen.getByRole('button', { name: 'Sign in with your browser' })).toBeInTheDocument();
    await update({ phase: 'waiting' });
    expect(screen.getByRole('heading', { name: 'Getting your settings' })).toBeInTheDocument();
    await update({ phase: 'consent' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    await update({ phase: 'ready' });
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
  });

  it('says what the app did by itself until that is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { update } = await open({ told: { key: 'shot', text: 'One picture of your screen was taken.', at: 5 } });
    expect(screen.getByText('One picture of your screen was taken.')).toBeInTheDocument();
    act(() => document.body.click());
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.getByText('One picture of your screen was taken.')).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(9000));
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.queryByText('One picture of your screen was taken.')).not.toBeInTheDocument();
    await update({ told: { key: 'shot', text: 'One picture of your screen was taken.', at: 6 } });
    expect(screen.getByText('One picture of your screen was taken.')).toBeInTheDocument();
  });

  it('asks what to do when the window is closed while time is recorded', async () => {
    const { press, sent, user, reply } = await open({ closing: true });
    expect(screen.getByRole('dialog', { name: 'Time is still being recorded' })).toBeInTheDocument();
    await expectAccessible();
    await press('Keep recording in the background');
    await press('Stop and quit');
    reply('closing.answer', failure('no'));
    await press('Stay here');
    await user.keyboard('{Escape}');
    expect(sent('closing.answer').map((payload) => (payload as { answer: string }).answer)).toEqual(['background', 'quit', 'stay', 'stay']);
  });

  it('says that the recording goes on when the window itself breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { update, press } = await open();
    await update({ phase: 'signed-out', pairing: { ...PAIRING, status: 'nonsense' as 'denied' } });
    expect(screen.getByRole('heading', { name: 'Something went wrong in this window.' })).toBeInTheDocument();
    expect(screen.getByText(/Your time is still recorded/)).toBeInTheDocument();
    await press('Open again');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
  });
});

describe('the frame', () => {
  it('goes from page to page, with the title and the focus', async () => {
    const { go, update } = await open({ unread: 2 });
    expect(document.title).toBe('Today · DashApp Time Tracker');
    expect(document.body).toHaveFocus();
    for (const [name, title] of [['My time', 'My time'], ['Off-computer time', 'Off-computer time'], ['Messages', 'Messages'], ['Settings', 'Settings'], ['Today', 'Today']] as const) {
      await go(name);
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
      expect(document.title).toBe(`${title} · DashApp Time Tracker`);
      expect(screen.getByRole('main')).toHaveFocus();
      expect(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { current: 'page' })).toHaveTextContent(name);
    }
    expect(screen.getByRole('button', { name: /^Messages/ })).toHaveTextContent('2 unread messages');
    await update({ phase: 'signed-out' });
    expect(document.title).toBe('DashApp Time Tracker');
  });

  it('can be used without seeing it', async () => {
    const { go, answer } = await open({ notices: [NOTICE], unread: 1, update: { status: 'available', version: '2.0.0', inApp: true } });
    answer('time.days', daysOf([dayOf({ workedMs: 3_600_000 })]));
    expect(screen.getByRole('link', { name: 'Skip to the content' })).toHaveAttribute('href', '#content');
    for (const page of ['Today', 'My time', 'Off-computer time', 'Messages', 'Settings']) {
      await go(page);
      await act(async () => {});
      await expectAccessible();
    }
  });

  it('shows notices until they are seen, and why that did not work', async () => {
    const { reply, press, sent } = await open({ notices: [NOTICE] });
    const notice = screen.getByRole('region', { name: 'Notice: Office closed' });
    expect(notice).toHaveTextContent('On Friday.');
    expect(notice).toHaveTextContent('From Mia Berg');
    reply('notice.seen', failure('There is no connection.'));
    await press('Got it');
    expect(notice).toHaveTextContent('There is no connection.');
    expect(sent('notice.seen')).toEqual([{ id: 'n1' }]);
  });
});

describe('the update line', () => {
  it('leads from the newer version to the installed one', async () => {
    const { update, press, sent, reply, calls } = await open({ update: { status: 'available', version: '2.0.0', inApp: true } });
    expect(screen.getByText('Version 2.0.0 is ready to download')).toBeInTheDocument();
    await press('Download');
    expect(sent('update.download')).toHaveLength(1);
    await update({ update: { status: 'downloading', progress: 40 } });
    expect(screen.getByRole('progressbar', { name: 'Updates' })).toHaveAttribute('aria-valuenow', '40');
    await update({ update: { status: 'ready' } });
    reply('update.install', failure('It did not open.'));
    await press('Close and install');
    expect(screen.getByText(/Version 2.0.0 is downloaded and checked It did not open./)).toBeInTheDocument();
    await update({ update: { status: 'failed', required: true } });
    expect(screen.getByRole('alert')).toHaveTextContent('This version is too old to record. Update to go on. The update did not work.');
    await press('Try again');
    expect(sent('update.download')).toHaveLength(2);
    await update({ update: { status: 'available', inApp: false } });
    await press('Open the download page');
    expect(calls.at(-1)).toEqual(['open', { what: 'downloads' }]);
    await update({ update: { status: 'checking' } });
    expect(screen.queryByText(/too old/)).not.toBeInTheDocument();
  });
});
