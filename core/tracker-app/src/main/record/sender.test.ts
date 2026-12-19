import { describe, expect, it, vi } from 'vitest';
import type { Interval, ItemResult, Place, Session, ShotFacts } from '../../shared/api.ts';
import type { DeviceApi } from '../api/device.ts';
import { ApiError } from '../api/errors.ts';
import { heartbeatOf } from '../test/answers.ts';
import { temp } from '../test/temp.ts';
import { Outbox } from './outbox.ts';
import { Sender, waitAfter } from './sender.ts';

const NOW = 1_800_000_000_000;
const { today } = heartbeatOf();
const session = (id: string): Session => ({ id, startedAt: NOW, endedAt: null, endReason: null, project: null, task: null, note: '' });
const interval = (id: string, name = 'App'): Interval => ({ id, session: 's', startedAt: NOW + Number(id.replace(/\D/g, '')), endedAt: NOW + 1000, activeMs: 1000, idleMs: 0, keys: 0, clicks: 0, apps: [{ name, ms: 1 }] });
const place = (id: string): Place => ({ id, at: NOW, latitude: 1, longitude: 2, accuracy: 3 });
const shot = (id: string, size = 5): ShotFacts => ({ id, session: 's', takenAt: NOW, screen: 1, width: 1, height: 1, size, sha256: 'x', blurred: false, webcam: false });
const stored = (items: readonly { id: string }[]): ItemResult[] => items.map(({ id }) => ({ id, status: 'stored' }));

function setup() {
  const at = { now: NOW };
  const outbox = new Outbox(temp(), vi.fn(), NOW);
  const api = {
    sync: vi.fn<DeviceApi['sync']>(async (_, sessions, intervals) => ({ clockOffsetMs: 7, sessions: stored(sessions), intervals: stored(intervals), today })),
    places: vi.fn<DeviceApi['places']>(async (_, items) => ({ items: stored(items) })),
    shot: vi.fn<DeviceApi['shot']>(async (_, { id }) => ({ id, partBytes: 2, missing: [0, 1, 2], done: false })),
    shotPart: vi.fn<DeviceApi['shotPart']>(async (id, part) => ({ id, partBytes: 2, missing: [], done: part === 2 })),
  };
  const calls = { log: vi.fn(), onToday: vi.fn(), onSignedOut: vi.fn(), onChange: vi.fn() };
  const sender = new Sender({ api: api as unknown as DeviceApi, outbox, now: () => at.now, random: () => 0.5, syncMs: () => 300_000, ...calls });
  return { at, outbox, api, sender, ...calls };
}

describe('Sender', () => {
  it('sends everything in order and empties the queue', async () => {
    const { outbox, api, sender, onToday, onChange } = setup();
    outbox.put('session', session('s'));
    outbox.put('interval', interval('i1'));
    outbox.put('place', place('p'));
    outbox.putShot(shot('shot'), new Uint8Array([1, 2, 3, 4, 5]));
    await expect(sender.flush()).resolves.toBe(true);
    expect(api.sync).toHaveBeenCalledWith(NOW, [session('s')], [interval('i1')]);
    expect(onToday).toHaveBeenCalledWith(today, 7);
    expect(api.shotPart.mock.calls.map(([id, part, bytes]) => [id, part, [...bytes]])).toEqual([['shot', 0, [1, 2]], ['shot', 1, [3, 4]], ['shot', 2, [5]]]);
    expect(outbox.image('shot')).toBeNull();
    expect(sender.lastSentAt).toBe(NOW);
    expect(onChange).toHaveBeenCalled();
  });

  it('shares one run between two calls at once', async () => {
    const { outbox, api, sender } = setup();
    outbox.put('session', session('s'));
    await Promise.all([sender.flush(), sender.flush()]);
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('waits for syncMinutes, and sends at once when nudged', async () => {
    const { at, outbox, api, sender } = setup();
    sender.tick();
    expect(api.sync).not.toHaveBeenCalled();
    outbox.put('session', session('a'));
    sender.tick();
    await sender.flush();
    outbox.put('session', session('b'));
    at.now += 299_000;
    sender.tick();
    expect(api.sync).toHaveBeenCalledTimes(1);
    sender.nudge();
    sender.tick();
    expect(api.sync).toHaveBeenCalledTimes(2);
    await sender.flush();
    sender.shift(1000);
    expect(sender.lastSentAt).toBe(at.now + 1000);
  });

  it('keeps everything without a network and tries again later and later', async () => {
    const { at, outbox, api, sender, log } = setup();
    sender.shift(0);
    outbox.put('session', session('s'));
    api.sync.mockRejectedValue(new ApiError(0, 'offline'));
    for (const wait of [5000, 15_000, 60_000, 300_000, 300_000]) {
      sender.tick();
      await expect(sender.flush()).resolves.toBe(false);
      const before = api.sync.mock.calls.length;
      sender.nudge();
      at.now += wait - 1;
      sender.tick();
      expect(api.sync).toHaveBeenCalledTimes(before);
      at.now += 1;
    }
    expect(log).toHaveBeenLastCalledWith('send.failed', { reason: 'offline', failures: 5 });
    sender.retry();
    api.sync.mockClear();
    sender.tick();
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('spreads the tries of many computers', () => {
    expect(waitAfter(1, () => 0)).toBe(4000);
    expect(waitAfter(9, () => 1)).toBeCloseTo(360_000);
  });

  it('takes refused items out, keeps those the answer does not name', async () => {
    const { outbox, api, sender, log } = setup();
    for (const id of ['i1', 'i2', 'i3', 'i4']) outbox.put('interval', interval(id));
    api.sync.mockImplementationOnce(async () => ({
      clockOffsetMs: 0, today, sessions: [], intervals: [{ id: 'i1', status: 'duplicate' }, { id: 'i2', status: 'refused', code: 'overlap', message: 'Recorded elsewhere' }, { id: 'i3', status: 'refused' }],
    }));
    api.sync.mockRejectedValueOnce(new ApiError(500, 'server-error'));
    await sender.flush();
    expect(outbox.list('interval').map(({ body }) => body.id)).toEqual(['i4']);
    expect(log.mock.calls.slice(0, 2)).toEqual([['send.refused', { kind: 'interval', code: 'overlap' }], ['send.refused', { kind: 'interval', code: 'unknown' }]]);
  });

  it('does not ask for ever when an answer settles nothing', async () => {
    const { outbox, api, sender } = setup();
    outbox.put('session', session('s'));
    api.sync.mockResolvedValue({ clockOffsetMs: 0, today, sessions: [], intervals: [] });
    await expect(sender.flush()).resolves.toBe(false);
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('respects the limits of one call and sends sessions before intervals', async () => {
    const { outbox, api, sender } = setup();
    for (let n = 0; n < 60; n += 1) outbox.put('session', session(`s${n}`));
    for (let n = 0; n < 230; n += 1) outbox.put('interval', interval(`i${n}`));
    outbox.put('interval', interval('i999'), { held: true });
    await sender.flush();
    expect(api.sync.mock.calls.map(([, sessions, intervals]) => [sessions.length, intervals.length])).toEqual([[50, 0], [10, 200], [0, 30]]);
    expect(outbox.list('interval')).toHaveLength(1);
  });

  it('stays below the size of one body', async () => {
    const { outbox, api, sender } = setup();
    for (let n = 0; n < 5; n += 1) outbox.put('interval', interval(`i${n}`, 'x'.repeat(90_000)));
    outbox.put('interval', interval('i9', 'x'.repeat(250_000)));
    await sender.flush();
    expect(api.sync.mock.calls.map(([, , intervals]) => intervals.length)).toEqual([2, 2, 1, 1]);
  });

  it('finds the one item that spoils a whole body, and loses nothing else', async () => {
    const { outbox, api, sender, log } = setup();
    for (let n = 0; n < 9; n += 1) outbox.put('interval', interval(`i${n}`));
    const arrived: string[] = [];
    api.sync.mockImplementation(async (_, _sessions, intervals) => {
      if (intervals.some(({ id }) => id === 'i4')) throw new ApiError(422, 'typed-content');
      arrived.push(...intervals.map(({ id }) => id));
      return { clockOffsetMs: 0, today, sessions: [], intervals: stored(intervals) };
    });
    await expect(sender.flush()).resolves.toBe(true);
    expect(arrived.toSorted()).toEqual(['i0', 'i1', 'i2', 'i3', 'i5', 'i6', 'i7', 'i8']);
    expect(log).toHaveBeenCalledWith('send.dropped', { kind: 'interval', code: 'typed-content' });
  });

  it('stops and says so when the person was signed out', async () => {
    const { outbox, api, sender, onSignedOut } = setup();
    outbox.put('session', session('s'));
    const gone = new ApiError(401, 'revoked', 'This computer was removed.');
    api.sync.mockRejectedValue(gone);
    await sender.flush();
    expect(onSignedOut).toHaveBeenCalledWith(gone);
    expect(outbox.sendable).toBe(1);
  });

  it('deletes waiting places when the organization switched them off, and keeps them without a network', async () => {
    const { outbox, api, sender } = setup();
    for (let n = 0; n < 120; n += 1) outbox.put('place', place(`p${n}`));
    api.places.mockRejectedValueOnce(new ApiError(0, 'offline'));
    await sender.flush();
    expect(api.places.mock.calls[0]![1]).toHaveLength(100);
    expect(outbox.list('place')).toHaveLength(120);
    api.places.mockRejectedValueOnce(new ApiError(403, 'off'));
    await sender.flush();
    expect(outbox.list('place')).toEqual([]);
  });

  it('sends only the pieces of a picture that are missing', async () => {
    const { outbox, api, sender } = setup();
    outbox.putShot(shot('a'), new Uint8Array([1, 2, 3, 4, 5]));
    api.shot.mockResolvedValueOnce({ id: 'a', partBytes: 2, missing: [2], done: false });
    await sender.flush();
    expect(api.shotPart).toHaveBeenCalledTimes(1);
    expect(outbox.list('shot')).toEqual([]);
  });

  it('keeps a picture the server cannot finish, and drops one whose file is lost', async () => {
    const { outbox, api, sender } = setup();
    outbox.putShot(shot('never'), new Uint8Array([1]));
    api.shot.mockResolvedValue({ id: 'never', partBytes: 2, missing: [0], done: false });
    api.shotPart.mockResolvedValue({ id: 'never', partBytes: 2, missing: [0], done: false });
    await sender.flush();
    expect(api.shotPart).toHaveBeenCalledTimes(3);
    expect(outbox.list('shot')).toHaveLength(1);
    outbox.clear('shot');
    outbox.put('shot', shot('lost'));
    api.shot.mockClear();
    await expect(sender.flush()).resolves.toBe(true);
    expect(api.shot).not.toHaveBeenCalled();
  });

  it('sends a picture that was damaged on its way once more, then gives up', async () => {
    const { outbox, api, sender } = setup();
    outbox.putShot(shot('a'), new Uint8Array([1]));
    api.shot.mockRejectedValue(new ApiError(422, 'bad-image'));
    await expect(sender.flush()).resolves.toBe(false);
    expect(outbox.image('a')).not.toBeNull();
    await expect(sender.flush()).resolves.toBe(true);
    expect(outbox.image('a')).toBeNull();
    outbox.putShot(shot('b'), new Uint8Array([1]));
    api.shot.mockRejectedValue(new ApiError(503, 'server-error'));
    await expect(sender.flush()).resolves.toBe(false);
  });
});
