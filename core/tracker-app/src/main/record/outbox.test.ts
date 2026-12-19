import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Interval, Session, ShotFacts } from '../../shared/api.ts';
import { temp } from '../test/temp.ts';
import { Outbox } from './outbox.ts';

const DAY = 86_400_000;
const NOW = 40 * DAY;
const session = (id: string, startedAt = NOW): Session => ({ id, startedAt, endedAt: null, endReason: null, project: null, task: null, note: '' });
const interval = (id: string, startedAt = NOW): Interval => ({ id, session: 's', startedAt, endedAt: startedAt + 1000, activeMs: 1000, idleMs: 0, keys: 0, clicks: 0, apps: [] });
const shot = (id: string, takenAt = NOW): ShotFacts => ({ id, session: 's', takenAt, screen: 1, width: 1, height: 1, size: 3, sha256: 'x', blurred: false, webcam: false });
const image = new Uint8Array([1, 2, 3]);

describe('Outbox', () => {
  it('finds everything again after a restart, oldest first', () => {
    const dir = join(temp(), 'q');
    const box = new Outbox(dir, vi.fn(), NOW);
    box.put('interval', interval('b', NOW + 5));
    box.put('interval', interval('a', NOW));
    box.put('session', session('s'));
    box.put('place', { id: 'p', at: NOW, latitude: 1, longitude: 2, accuracy: 3 });
    expect(box.putShot(shot('i'), image)).toBe(true);
    const again = new Outbox(dir, vi.fn(), NOW);
    expect(again.list('interval').map(({ body }) => body.id)).toEqual(['a', 'b']);
    expect(again.list('shot')[0]!.body).toEqual(shot('i'));
    expect([...again.image('i')!]).toEqual([1, 2, 3]);
    expect(again.sendable).toBe(5);
    expect(again.image('missing')).toBeNull();
  });

  it('removes the picture together with its item', () => {
    const dir = temp();
    const box = new Outbox(dir, vi.fn(), NOW);
    box.putShot(shot('i'), image);
    expect(readdirSync(dir)).toHaveLength(2);
    box.remove(box.list('shot')[0]!);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('keeps an item that was changed while the older one was being sent', () => {
    const box = new Outbox(temp(), vi.fn(), NOW);
    box.put('session', session('s'));
    const sent = box.list('session')[0]!;
    box.put('session', { ...session('s'), endedAt: NOW + 1, endReason: 'stopped' });
    box.remove(sent);
    expect(box.list('session')[0]!.body.endReason).toBe('stopped');
    box.clear('session');
    expect(box.sendable).toBe(0);
  });

  it('clears what a crash left half done', () => {
    const dir = temp();
    const log = vi.fn();
    const box = new Outbox(dir, log, NOW);
    box.putShot(shot('whole'), image);
    box.put('interval', interval('held'), { held: true });
    box.put('interval', interval('again'), { retried: true });
    for (const [name, text] of [['lost.image', 'x'], ['session-x.json.part', '{'], ['interval-broken.json', '{"kind"'], ['interval-other.json', '{"kind":"interval","body":{"id":"y"}}'], ['owner.json', '{}']] as const) writeFileSync(join(dir, name), text);
    const after = new Outbox(dir, log, NOW);
    expect(readdirSync(dir).toSorted()).toEqual(['interval-again.json', 'interval-held.json', 'owner.json', 'shot-whole.json', 'whole.image']);
    expect(log).toHaveBeenCalledTimes(2);
    expect(after.list('interval').toSorted((a, b) => a.body.id.localeCompare(b.body.id))).toEqual([{ kind: 'interval', body: interval('again'), retried: true }, { kind: 'interval', body: interval('held') }]);
  });

  it('holds back what is not decided yet', () => {
    const box = new Outbox(temp(), vi.fn(), NOW);
    box.put('interval', interval('a'), { held: true });
    expect(box.sendable).toBe(0);
    expect(box.list('interval')).toHaveLength(1);
  });

  it('forgets what the server would refuse because of its age', () => {
    const box = new Outbox(temp(), vi.fn(), NOW);
    box.put('session', session('old', NOW - 32 * DAY));
    box.put('place', { id: 'p', at: NOW - 32 * DAY, latitude: 1, longitude: 2, accuracy: 3 });
    box.putShot(shot('old-shot', NOW - 32 * DAY), image);
    box.put('interval', interval('young', NOW - 30 * DAY));
    box.prune(NOW);
    expect([box.list('session'), box.list('shot'), box.list('place')]).toEqual([[], [], []]);
    expect(box.list('interval')).toHaveLength(1);
  });

  it('moves every time when the clock was changed', () => {
    const box = new Outbox(temp(), vi.fn(), NOW);
    box.put('interval', interval('a'), { held: true });
    box.put('session', session('s'));
    box.putShot(shot('i'), image);
    box.shift(-DAY);
    expect(box.list('interval')[0]).toMatchObject({ held: true, body: { startedAt: NOW - DAY, endedAt: NOW - DAY + 1000, activeMs: 1000 } });
    expect(box.list('session')[0]!.body).toMatchObject({ startedAt: NOW - DAY, endedAt: null });
    expect(box.list('shot')[0]!.body.takenAt).toBe(NOW - DAY);
    expect(box.image('i')).not.toBeNull();
  });

  it('says when the disk refuses, keeps the rest in memory and no picture without its file', () => {
    const dir = temp();
    const log = vi.fn();
    const box = new Outbox(join(dir, 'q'), log, NOW);
    writeFileSync(join(dir, 'q'), 'a file where the folder should be');
    expect(box.putShot(shot('i'), image)).toBe(false);
    expect(box.list('shot')).toEqual([]);
    box.put('session', session('s'));
    expect(box.broken).toBe(true);
    expect(box.list('session')).toHaveLength(1);
    expect(log).toHaveBeenCalledWith('queue.write-failed');
    box.clear('session');
    const free = join(dir, 'free');
    mkdirSync(free);
    const other = new Outbox(free, log, NOW);
    other.put('session', session('s'));
    expect(other.broken).toBe(false);
    expect(existsSync(join(free, 'session-s.json'))).toBe(true);
  });
});
