import { describe, expect, it, vi } from 'vitest';
import type { Fix, Machine } from './machine.ts';
import { distance, Places } from './places.ts';
import { Outbox } from './record/outbox.ts';
import { scheduleNow } from './schedule.ts';
import { settingsOf, START } from './test/answers.ts';
import { temp } from './test/temp.ts';

const HOUR = 3_600_000;

describe('scheduleNow', () => {
  const day = settingsOf({ schedule: { enabled: true } }).schedule;

  it('names the working time by the day it began', () => {
    expect(scheduleNow(day, START, 'UTC')).toBe('2026-09-21');
    expect(scheduleNow(day, START - 1, 'UTC')).toBeNull();
    expect(scheduleNow(day, START + 9 * HOUR, 'UTC')).toBeNull();
    expect(scheduleNow(day, START - 24 * HOUR, 'UTC')).toBeNull();
    expect(scheduleNow({ ...day, enabled: false }, START, 'UTC')).toBeNull();
  });

  it('counts in the time zone of the person', () => {
    expect(scheduleNow(day, START - 9 * HOUR, 'Asia/Tokyo')).toBe('2026-09-21');
    expect(scheduleNow(day, START, 'Asia/Tokyo')).toBeNull();
  });

  it('goes over midnight when the end is not after the start', () => {
    const night = { ...day, start: '22:00', stop: '06:00' };
    const friday = START + 4 * 24 * HOUR;
    expect(scheduleNow(night, friday + 14 * HOUR, 'UTC')).toBe('2026-09-25');
    expect(scheduleNow(night, friday + 20 * HOUR, 'UTC')).toBe('2026-09-25');
    expect(scheduleNow(night, friday + 21 * HOUR, 'UTC')).toBeNull();
    // The night before Monday began on a Sunday, which is free.
    expect(scheduleNow(night, START - 5 * HOUR, 'UTC')).toBeNull();
  });
});

describe('Places', () => {
  const lisbon: Fix = { latitude: 38.7223, longitude: -9.1393, accuracy: 20 };
  const porto: Fix = { latitude: 41.1579, longitude: -8.6291, accuracy: 20 };
  const setup = () => {
    const at = { now: START, fix: lisbon as Fix | null };
    const locate = vi.fn(async () => at.fix);
    const places = new Places({ clock: { now: () => at.now, mono: () => 0 }, locate } as unknown as Machine);
    const outbox = new Outbox(temp(), vi.fn(), START);
    const { location } = settingsOf({ location: { enabled: true } });
    return { at, locate, places, outbox, location };
  };

  it('measures distances', () => {
    expect(distance(lisbon, lisbon)).toBe(0);
    expect(distance(lisbon, porto) / 1000).toBeCloseTo(274, -1);
  });

  it('never asks when it is switched off or nothing is recorded', async () => {
    const { places, outbox, location, locate } = setup();
    await places.tick({ ...location, enabled: false }, 's', outbox, () => true);
    await places.tick(location, null, outbox, () => true);
    expect(locate).not.toHaveBeenCalled();
  });

  it('asks at the start of a session, then rarely, and keeps only moves', async () => {
    const { at, places, outbox, location, locate } = setup();
    const tick = (session = 's') => places.tick(location, session, outbox, () => true);
    await tick();
    await tick();
    expect(locate).toHaveBeenCalledTimes(1);
    at.now += 15 * 60_000;
    await tick();
    expect([locate.mock.calls.length, outbox.list('place').length]).toEqual([2, 1]);
    at.now += 15 * 60_000;
    at.fix = porto;
    await tick();
    at.fix = null;
    await tick('other');
    at.fix = porto;
    at.now += 15 * 60_000;
    await tick('other');
    expect(outbox.list('place').map(({ body }) => body.latitude)).toEqual([lisbon.latitude, porto.latitude, porto.latitude]);
  });

  it('throws the answer away when recording ended meanwhile', async () => {
    const { places, outbox, location } = setup();
    await places.tick(location, 's', outbox, () => false);
    expect(outbox.list('place')).toEqual([]);
  });
});
