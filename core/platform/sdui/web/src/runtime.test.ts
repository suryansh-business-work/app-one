import { describe, expect, it, vi } from 'vitest';
import { ActionRunner, conditionSignals, errorText, evaluate, resolve, signalsIn, startFeed, type ActionHost } from './runtime.ts';
import { parseScreen, type Json } from './schema.ts';
import { matches, SignalBus, SignalStore, truthy } from './signals.ts';

function host(over: Partial<ActionHost> = {}): ActionHost {
  return {
    fetch: vi.fn(async () => ({ ok: true, status: 200, data: { id: 'p1', route: 'project/p1' } as Json })),
    navigate: vi.fn(),
    back: vi.fn(),
    reload: vi.fn(),
    toast: vi.fn(),
    openUrl: vi.fn(),
    switchOrg: vi.fn(),
    confirm: vi.fn(async () => true),
    ...over,
  };
}

describe('templates and conditions', () => {
  it('resolves signal and event references anywhere', () => {
    const s = new SignalStore({ 'f.name': 'Acme', n: 3 });
    expect(resolve({ a: '$signal:f.name', b: ['$signal:n', 'plain'], c: '$event.route', d: '$event' }, s, { route: 'x' })).toEqual({ a: 'Acme', b: [3, 'plain'], c: 'x', d: { route: 'x' } });
    expect(resolve('$signal:missing', s)).toBeNull();
    expect(resolve('$event.a.b', s, { a: 1 })).toBeNull();
    expect(signalsIn({ q: '$signal:q', s: ['$signal:s', 1] })).toEqual(['q', 's']);
  });

  it('evaluates every operator and combination', () => {
    const s = new SignalStore({ tab: 'a', n: 1, empty: '  ', list: [], on: true });
    expect(evaluate({ signal: 'tab', op: 'eq', value: 'a' }, s)).toBe(true);
    expect(evaluate({ signal: 'tab', op: 'ne', value: 'a' }, s)).toBe(false);
    expect(evaluate({ signal: 'n', op: 'in', value: [1, 2] }, s)).toBe(true);
    expect(evaluate({ signal: 'empty', op: 'empty' }, s)).toBe(true);
    expect(evaluate({ signal: 'list', op: 'notEmpty' }, s)).toBe(false);
    expect(evaluate({ signal: 'on' }, s)).toBe(true);
    expect(evaluate({ signal: 'list', op: 'falsy' }, s)).toBe(true);
    expect(evaluate({ all: [{ signal: 'on' }, { signal: 'tab', op: 'eq', value: 'b' }] }, s)).toBe(false);
    expect(evaluate({ any: [{ signal: 'on', op: 'falsy' }, { signal: 'tab', op: 'eq', value: 'a' }] }, s)).toBe(true);
    expect(evaluate({ not: { signal: 'on' } }, s)).toBe(false);
    expect(evaluate(undefined, s)).toBe(true);
    expect(conditionSignals({ all: [{ signal: 'a' }, { not: { signal: 'b' } }], signal: 'a' })).toEqual(['a', 'b']);
    expect(truthy(0)).toBe(false);
  });

  it('matches event families', () => {
    expect(matches('ticket.*', 'ticket.message')).toBe(true);
    expect(matches('ticket.*', 'tickets.x')).toBe(false);
    expect(matches('*', 'anything')).toBe(true);
  });

  it('reads only valid screens', () => {
    expect(() => parseScreen({ schema: 2, root: { type: 'column' } })).toThrow();
    expect(parseScreen({ schema: 1, id: 'x', title: 'X', root: { type: 'column' } }).id).toBe('x');
  });
});

describe('the action runner', () => {
  it('sends a request with signals, shows busy, then runs its success actions with the answer', async () => {
    const store = new SignalStore({ 'f.name': 'Site', 'f.busy': false, 'f.errors': {} });
    const busy: Json[] = [];
    store.watch(['f.busy'], () => busy.push(store.get('f.busy')));
    const h = host();
    await new ActionRunner(store, new SignalBus(), h).run([
      { type: 'request', method: 'POST', url: '/api/o/acme/client/projects', body: { name: '$signal:f.name' }, busy: 'f.busy', errors: 'f.errors', into: 'made', onSuccess: [{ type: 'navigate', route: '$event.route' }, { type: 'toast', text: 'Done', tone: 'success' }] },
    ]);
    expect(h.fetch).toHaveBeenCalledWith('POST', '/api/o/acme/client/projects', { name: 'Site' });
    expect(h.navigate).toHaveBeenCalledWith('project/p1');
    expect(h.toast).toHaveBeenCalledWith('Done', 'success');
    expect(store.get('made')).toEqual({ id: 'p1', route: 'project/p1' });
    expect(busy).toEqual([true, false]);
  });

  it('puts field errors in the errors signal and stops; other failures become a toast', async () => {
    const store = new SignalStore();
    const h = host({ fetch: vi.fn(async () => ({ ok: false, status: 422, data: { error: 'Check', fields: { name: 'Enter a name.' } } as Json })) });
    const r = new ActionRunner(store, new SignalBus(), h);
    await r.run([{ type: 'request', method: 'POST', url: '/api/x', errors: 'f.errors' }, { type: 'toast', text: 'never', tone: 'success' }]);
    expect(store.get('f.errors')).toEqual({ name: 'Enter a name.' });
    expect(h.toast).not.toHaveBeenCalled();

    const h2 = host({ fetch: vi.fn(async (): Promise<{ ok: boolean; status: number; data: Json }> => { throw new Error('offline'); }) });
    await new ActionRunner(store, new SignalBus(), h2).run([{ type: 'request', method: 'GET', url: '/api/x' }]);
    expect(h2.toast).toHaveBeenCalledWith('You seem to be offline. Try again.', 'error');
    expect(errorText(409, null)).toMatch(/Someone else/);
    expect(errorText(500, { error: 'Nope' })).toBe('Nope');
  });

  it('ignores a second click while the same request runs', async () => {
    let release: () => void = () => {};
    const h = host({ fetch: vi.fn(() => new Promise<{ ok: boolean; status: number; data: Json }>((ok) => { release = () => ok({ ok: true, status: 200, data: null }); })) });
    const r = new ActionRunner(new SignalStore(), new SignalBus(), h);
    const first = r.run([{ type: 'request', method: 'POST', url: '/api/x', busy: 'b' }]);
    await r.run([{ type: 'request', method: 'POST', url: '/api/x', busy: 'b' }]);
    release();
    await first;
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('runs confirm, set, emit and the host actions', async () => {
    const store = new SignalStore();
    const bus = new SignalBus();
    const heard = vi.fn();
    bus.on(['x.*'], heard);
    const h = host({ confirm: vi.fn(async () => false) });
    const r = new ActionRunner(store, bus, h);
    await r.run([{ type: 'confirm', title: 'Sure?', confirmLabel: 'Yes', then: [{ type: 'set', signal: 'a', value: 1 }] }]);
    expect(store.get('a')).toBeNull();
    await r.run([{ type: 'set', signal: 'a', value: 2 }, { type: 'emit', signal: 'x.y', value: 'v' }, { type: 'back' }, { type: 'reload' }, { type: 'openUrl', url: 'https://pay' }, { type: 'switchOrg', org: 'beta' }]);
    expect(store.get('a')).toBe(2);
    expect(heard).toHaveBeenCalledWith('x.y', 'v');
    expect(h.back).toHaveBeenCalled();
    expect(h.reload).toHaveBeenCalled();
    expect(h.openUrl).toHaveBeenCalledWith('https://pay');
    expect(h.switchOrg).toHaveBeenCalledWith('beta');
  });

  it('opens a url the answer of a request gave, and nothing when it is missing', async () => {
    const h = host();
    const r = new ActionRunner(new SignalStore(), new SignalBus(), h);
    await r.run([{ type: 'openUrl', url: '$event.url' }], { url: 'https://rzp.io/l/abc' });
    expect(h.openUrl).toHaveBeenCalledWith('https://rzp.io/l/abc');
    await r.run([{ type: 'openUrl', url: '$event.url' }], {});
    expect(h.openUrl).toHaveBeenCalledTimes(1);
  });
});

describe('the signal feed', () => {
  it('takes the cursor first, then delivers newer signals', async () => {
    const bus = new SignalBus();
    const heard: string[] = [];
    bus.on(['*'], (n) => heard.push(n));
    const answers = [
      { cursor: '5', items: [{ name: 'old' }] },
      { cursor: '6', items: [{ name: 'ticket.message', data: { ticketId: 't' } }] },
    ];
    const urls: string[] = [];
    let feed: { stop: () => void } | null = null;
    const get = vi.fn(async (url: string) => {
      urls.push(url);
      const a = answers.shift();
      if (!a) { feed?.stop(); throw new Error('done'); }
      return a;
    });
    feed = startFeed('/api/o/acme/client/signals', bus, get, async () => {});
    await vi.waitFor(() => expect(urls.length).toBeGreaterThanOrEqual(3));
    expect(urls[0]).toBe('/api/o/acme/client/signals');
    expect(urls[1]).toBe('/api/o/acme/client/signals?after=5&wait=25');
    expect(heard).toEqual(['ticket.message']);
  });
});
