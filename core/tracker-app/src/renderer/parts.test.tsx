import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { contrast } from '../shared/contrast.ts';
import { BridgeProvider, CallError, messageOf, useAction, useCall, useLoad, useMaybeApp } from './bridge.tsx';
import { longDay, momentOf, moneyOf, monthName, numberOf, shortDay, timeOf, weekday } from './format.ts';
import { Section } from './kit/layout.tsx';
import { failure, fakeBridge, snapshotOf } from './test/app.tsx';
import { makeTheme, palettes } from './theme.ts';

describe('the bridge', () => {
  it('turns a failed command into an error with a sentence', async () => {
    const fake = fakeBridge(snapshotOf());
    const { result } = renderHook(() => ({ call: useCall(), app: useMaybeApp() }), { wrapper: ({ children }) => <BridgeProvider bridge={fake.bridge}>{children}</BridgeProvider> });
    await act(async () => {});
    expect(result.current.app?.version).toBe('1.0.0');
    fake.reply('messages.send', failure('Wrong', { text: 'Too long' }));
    const error = await result.current.call('messages.send', { id: 'x', text: 'y' }).catch((problem: unknown) => problem);
    expect(error).toBeInstanceOf(CallError);
    expect(error).toMatchObject({ message: 'Wrong', code: 'invalid-input', fields: { text: 'Too long' } });
    expect(messageOf(error)).toBe('Wrong');
    expect(messageOf(new Error('secret detail'))).toBe('That did not work. Try again.');
  });

  it('says whether an action worked, and forgets the error', async () => {
    const { result } = renderHook(useAction);
    let worked = true;
    await act(async () => {
      worked = await result.current.run(() => Promise.reject(new Error('x')));
    });
    expect(worked).toBe(false);
    expect(result.current).toMatchObject({ busy: false, error: 'That did not work. Try again.' });
    act(() => result.current.clear());
    expect(result.current.error).toBeNull();
    await act(async () => {
      worked = await result.current.run(async () => {});
    });
    expect(worked).toBe(true);
  });

  it('drops answers that come too late and keeps older data while it loads again', async () => {
    const waiting: PromiseWithResolvers<string>[] = [];
    const load = () => {
      waiting.push(Promise.withResolvers<string>());
      return waiting.at(-1)!.promise;
    };
    const [first, second] = [vi.fn(load), vi.fn(load)];
    const { result, rerender } = renderHook(({ from }) => useLoad(from), { initialProps: { from: first } });
    expect(result.current).toMatchObject({ data: null, loading: true });
    rerender({ from: second });
    await act(async () => waiting[0]!.resolve('old'));
    expect(result.current).toMatchObject({ data: null, loading: true });
    await act(async () => waiting[1]!.resolve('new'));
    expect(result.current).toMatchObject({ data: 'new', loading: false, error: null });
    act(() => result.current.reload());
    expect(result.current).toMatchObject({ data: 'new', loading: true });
    await act(async () => waiting[2]!.reject(new Error('x')));
    expect(result.current).toMatchObject({ data: 'new', loading: false, error: 'That did not work. Try again.' });
    rerender({ from: first });
    await act(async () => waiting[3]!.reject(new Error('x')));
    expect(result.current).toMatchObject({ data: null, loading: false, error: 'That did not work. Try again.' });
    rerender({ from: second });
    rerender({ from: first });
    await act(async () => waiting[4]!.reject(new Error('late')));
    expect(result.current.loading).toBe(true);
  });
});

describe('dates and numbers', () => {
  const noon = Date.UTC(2026, 8, 21, 12);
  const write = (options: Intl.DateTimeFormatOptions, timeZone: string) => new Intl.DateTimeFormat(undefined, { ...options, timeZone }).format(noon);

  it('are written the way the system writes them, in the zone of the person', () => {
    expect(timeOf(noon, 'Asia/Tokyo')).toBe(write({ hour: 'numeric', minute: '2-digit' }, 'Asia/Tokyo'));
    expect(momentOf(noon, 'Asia/Tokyo')).toBe(write({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, 'Asia/Tokyo'));
    expect(timeOf(noon, 'Not/AZone')).toBe(timeOf(noon));
    expect(moneyOf(12.5, 'EUR')).toBe(new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(12.5));
    expect([moneyOf(3, ''), moneyOf(3, 'points')]).toEqual(['3', '3 points']);
    expect(numberOf(12_345)).toBe(new Intl.NumberFormat().format(12_345));
  });

  it('keep a day the same day everywhere', () => {
    expect(longDay('2026-09-21')).toBe(write({ weekday: 'long', day: 'numeric', month: 'long' }, 'UTC'));
    expect(shortDay('2026-09-21')).toBe(write({ day: 'numeric', month: 'short', year: 'numeric' }, 'UTC'));
    expect(monthName('2026-09-21')).toBe(write({ month: 'long', year: 'numeric' }, 'UTC'));
    expect(weekday('2026-09-21')).toBe(write({ weekday: 'short' }, 'UTC'));
  });
});

describe('the look', () => {
  it.each(['light', 'dark'] as const)('has text that can be read: %s', (mode) => {
    const p = palettes[mode];
    for (const surface of [p.page, p.card, p.raised]) {
      for (const ink of [p.text, p.textSecondary, p.textMuted, p.accentText, p.error, p.success, p.warning]) expect(contrast(ink, surface), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(p.button, p.onButton)).toBeGreaterThanOrEqual(4.5);
    const { primary, secondary } = makeTheme(mode).palette;
    for (const { main, contrastText } of [primary, secondary]) expect(contrast(main, contrastText)).toBeGreaterThanOrEqual(4.5);
  });

  it('names a section by its heading', () => {
    render(<Section title="Rules" text="What holds">x</Section>);
    expect(screen.getByRole('region', { name: 'Rules' })).toHaveTextContent('What holds');
  });
});
