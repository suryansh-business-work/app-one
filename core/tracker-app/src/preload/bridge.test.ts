import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { CALL_CHANNEL, STATE_CHANNEL } from '../shared/channels.ts';
import { bridge } from './bridge.ts';

it('lets a window ask by name and hear of new states, and nothing more', async () => {
  const ipc = Object.assign(new EventEmitter(), { invoke: vi.fn(async () => ({ ok: true, value: 1 })) });
  const made = bridge(ipc as unknown as Parameters<typeof bridge>[0]);
  expect(Object.keys(made)).toEqual(['call', 'onState']);
  await expect(made.call('prefs.set', { theme: 'dark' })).resolves.toEqual({ ok: true, value: 1 });
  expect(ipc.invoke).toHaveBeenCalledWith(CALL_CHANNEL, 'prefs.set', { theme: 'dark' });
  const listener = vi.fn();
  const stop = made.onState(listener);
  ipc.emit(STATE_CHANNEL, { sender: 'Electron' }, { version: '1' });
  stop();
  ipc.emit(STATE_CHANNEL, {}, { version: '2' });
  expect(listener.mock.calls).toEqual([[{ version: '1' }]]);
});
