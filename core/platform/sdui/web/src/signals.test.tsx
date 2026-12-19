import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { asText, isBlank, matches, SignalBus, SignalStore, truthy, useSignal, useSignals } from './signals.ts';

describe('the signal store', () => {
  it('tells only who watches a name, and only when its value changes', () => {
    const store = new SignalStore({ a: 1 });
    const heard = vi.fn();
    const stop = store.watch(['a', 'b'], heard);
    store.set('a', 1);
    store.set('c', 1);
    expect(heard).not.toHaveBeenCalled();
    store.set('a', 2);
    store.set('b', null);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    store.set('a', 3);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(store.get('a')).toBe(3);
    expect(store.get('nobody')).toBeNull();
  });

  it('keeps what was typed when the same screen loads again, and starts afresh for another one', () => {
    const store = new SignalStore({ name: 'typed' });
    store.seed({ name: '', extra: 1 }, true);
    expect([store.get('name'), store.get('extra')]).toEqual(['typed', 1]);
    store.seed({ name: '' }, false);
    expect(store.get('name')).toBe('');
  });
});

describe('components that read signals', () => {
  it('follow the names they read, and nothing without a name', () => {
    const store = new SignalStore({ a: 1 });
    function Reader() {
      const one = useSignal(store, 'a');
      const none = useSignal(store, undefined);
      return <p>{asText(one)}/{asText(none)}/{useSignals(store, ['a', 'b'])}/{useSignals(store, [])}</p>;
    }
    render(<Reader />);
    expect(screen.getByText('1//[1,null]/[]')).toBeInTheDocument();
    act(() => store.set('b', 'x'));
    expect(screen.getByText('1//[1,"x"]/[]')).toBeInTheDocument();
    act(() => store.set('a', 2));
    expect(screen.getByText('2//[2,"x"]/[]')).toBeInTheDocument();
  });
});

describe('values', () => {
  it('knows what counts as true, empty and text', () => {
    for (const v of [null, undefined, false, 0, '', []]) expect(truthy(v)).toBe(false);
    for (const v of [true, 1, 'x', [0], {}]) expect(truthy(v)).toBe(true);
    for (const v of [null, undefined, ' ', [], {}]) expect(isBlank(v)).toBe(true);
    for (const v of [false, 0, 'x', [0], { a: null }]) expect(isBlank(v)).toBe(false);
    expect([null, undefined, 'a', 2, false, [1], { b: 1 }].map(asText)).toEqual(['', '', 'a', '2', 'false', '[1]', '{"b":1}']);
  });
});

describe('the signal bus', () => {
  it('delivers an event to exact names, families and everything, until it is let go', () => {
    const bus = new SignalBus();
    const heard: string[] = [];
    const off = bus.on(['ticket.*', 'invoice.updated'], (name, data) => heard.push(`${name}:${asText(data)}`));
    bus.emit('ticket.message', 'hi');
    bus.emit('invoice.updated');
    bus.emit('invoice.created');
    off();
    bus.emit('ticket.message');
    expect(heard).toEqual(['ticket.message:hi', 'invoice.updated:']);
    expect(matches('*', 'anything')).toBe(true);
  });
});
