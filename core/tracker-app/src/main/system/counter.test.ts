import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { inputCounter } from './counter.ts';

const native = vi.hoisted(() => ({ asked: [] as string[], hook: null as unknown }));
vi.mock('node:module', () => ({
  createRequire: () => (name: string) => {
    native.asked.push(name);
    return { uIOhook: native.hook };
  },
}));

it('loads the native part only when something is counted for the first time', () => {
  const hook = Object.assign(new EventEmitter(), { start: vi.fn(), stop: vi.fn() });
  native.hook = hook;
  const counter = inputCounter(vi.fn());
  expect(counter.take()).toEqual({ keys: 0, clicks: 0 });
  expect(native.asked).toEqual([]);
  counter.start();
  hook.emit('keyup', { keycode: 30 });
  expect([native.asked, hook.start.mock.calls.length, counter.take()]).toEqual([['uiohook-napi'], 1, { keys: 1, clicks: 0 }]);
});
