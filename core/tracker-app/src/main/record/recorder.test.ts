import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { settingsOf } from '../test/answers.ts';
import { settle, temp } from '../test/temp.ts';
import { Outbox } from './outbox.ts';
import { Recorder, type RecorderDeps } from './recorder.ts';
import type { Front } from './usage.ts';

const START = Date.UTC(2026, 8, 21, 9);
const MINUTE = 60_000;
const WORK = { project: 'p1', task: null, note: 'Homepage' };

function setup(change: Parameters<typeof settingsOf>[0] = {}, dir = temp()) {
  const at = { now: START, idleSince: null as number | null, keys: 0, clicks: 0, front: { name: 'Editor', title: 'a.ts' } as Front | null, dayEnd: START + 12 * 60 * MINUTE, next: 0 };
  const settings = settingsOf(change);
  const outbox = new Outbox(join(dir, 'q'), vi.fn(), at.now);
  const onShot = vi.fn<RecorderDeps['onShot']>();
  const take = () => {
    const { keys, clicks } = at;
    [at.keys, at.clicks] = [0, 0];
    return { keys, clicks };
  };
  const counter = { start: vi.fn(), stop: vi.fn(), take };
  const log = vi.fn();
  const front = vi.fn(async (_titles: boolean) => at.front);
  const file = join(dir, 'in-progress.json');
  const recorder = new Recorder({
    clock: { now: () => at.now, mono: () => at.now }, outbox, log, counter, front, idleMs: () => (at.idleSince === null ? 0 : at.now - at.idleSince), settings: () => settings,
    dayEndsAt: () => at.dayEnd, random: () => 0.25, newId: () => `id-${(at.next += 1)}`, file, onShot,
  });
  /** Lets time pass second by second. */
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 1000) {
      at.now += 1000;
      recorder.tick();
    }
    await settle();
  };
  const intervals = () => outbox.list('interval').map(({ body }) => body);
  return { at, recorder, outbox, onShot, counter, log, front, file, dir, settings, pass, intervals, session: () => outbox.list('session')[0]!.body };
}

describe('Recorder', () => {
  it('records nothing until it is started', async () => {
    const { recorder, pass, front, counter, outbox, onShot } = setup();
    await pass(30_000);
    expect(recorder.view()).toMatchObject({ state: 'stopped', activeMs: 0, startedAt: null });
    expect([front, counter.start, onShot].map((call) => call.mock.calls.length)).toEqual([0, 0, 0]);
    expect(outbox.sendable).toBe(0);
    recorder.pause('person');
    recorder.resume();
    recorder.stop('stopped');
    recorder.askAs('idle');
    expect(recorder.state).toBe('stopped');
  });

  it('closes an interval every few minutes, with the counts and the apps of that time', async () => {
    const { at, recorder, pass, intervals, session, log } = setup();
    recorder.start(WORK);
    recorder.start({ ...WORK, note: 'a second start changes nothing' });
    await pass(1000);
    Object.assign(at, { keys: 12, clicks: 3 });
    await pass(10 * MINUTE - 1000);
    at.keys = 5;
    await pass(5 * MINUTE);
    expect(recorder.view()).toMatchObject({ state: 'recording', keys: 17, clicks: 3, activeMs: 15 * MINUTE, project: 'p1', note: 'Homepage', startedAt: START });
    recorder.stop('stopped');
    const [first, second] = intervals();
    expect(first).toMatchObject({ session: session().id, startedAt: START, endedAt: START + 10 * MINUTE, activeMs: 10 * MINUTE, idleMs: 0, keys: 12, clicks: 3 });
    expect(first!.apps).toEqual([{ name: 'Editor', title: 'a.ts', ms: expect.any(Number) as number }]);
    expect(first!.apps[0]!.ms).toBeGreaterThan(9.5 * MINUTE);
    expect(second).toMatchObject({ startedAt: START + 10 * MINUTE, endedAt: START + 15 * MINUTE, keys: 5, clicks: 0 });
    expect(session()).toMatchObject({ startedAt: START, endedAt: START + 15 * MINUTE, endReason: 'stopped', ...WORK });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Editor|a\.ts|Homepage/);
  });

  it('closes the interval at the end of the day, also when the server has been silent since', async () => {
    const { at, recorder, pass, intervals } = setup();
    at.dayEnd = START + 3 * MINUTE;
    recorder.start(WORK);
    await pass(14 * MINUTE);
    expect(intervals().map(({ startedAt, endedAt }) => [startedAt - START, endedAt - START])).toEqual([[0, 3 * MINUTE], [3 * MINUTE, 13 * MINUTE]]);
  });

  it('keeps no interval under a second', () => {
    const { recorder, intervals, session } = setup();
    recorder.start(WORK);
    recorder.stop('stopped');
    expect(intervals()).toEqual([]);
    expect(session().endReason).toBe('stopped');
  });

  it('caps counts no person can make', async () => {
    const { at, recorder, pass, intervals } = setup();
    recorder.start(WORK);
    Object.assign(at, { keys: 999_999, clicks: 999_999 });
    await pass(MINUTE);
    recorder.stop('stopped');
    expect(intervals()[0]).toMatchObject({ keys: 2000, clicks: 1000 });
  });

  it('counts quiet time as idle from its beginning once it has lasted long enough', async () => {
    const { at, recorder, pass, intervals } = setup({ idle: { afterSeconds: 120, pauseMinutes: 0 } });
    recorder.start(WORK);
    await pass(2 * MINUTE);
    at.idleSince = at.now;
    await pass(MINUTE);
    expect([recorder.idle, recorder.open.idleMs]).toEqual([false, 0]);
    await pass(2 * MINUTE);
    expect([recorder.idle, recorder.open.idleMs]).toEqual([true, 3 * MINUTE]);
    at.idleSince = null;
    await pass(5 * MINUTE);
    expect(recorder.idle).toBe(false);
    // The second in which the person came back still counts to the quiet time.
    expect(intervals()[0]).toMatchObject({ activeMs: 7 * MINUTE - 1000, idleMs: 3 * MINUTE + 1000 });
  });

  it('decides later about an interval that ended while the person was quiet', async () => {
    const { at, recorder, pass, outbox, intervals } = setup({ idle: { afterSeconds: 300, pauseMinutes: 0 } });
    recorder.start(WORK);
    await pass(8 * MINUTE);
    at.idleSince = at.now;
    await pass(3 * MINUTE);
    expect(outbox.list('interval')[0]).toMatchObject({ held: true, body: { idleMs: 0 } });
    await pass(2 * MINUTE);
    expect(outbox.list('interval')[0]!.held).toBeUndefined();
    expect(intervals()[0]).toMatchObject({ activeMs: 8 * MINUTE, idleMs: 2 * MINUTE });
    expect(recorder.view().activeMs).toBe(8 * MINUTE);
  });

  it('lets a held interval go as active when the person was only thinking', async () => {
    const { at, recorder, pass, outbox, intervals } = setup({ idle: { afterSeconds: 300, pauseMinutes: 0 } });
    recorder.start(WORK);
    await pass(9 * MINUTE);
    at.idleSince = at.now;
    await pass(2 * MINUTE);
    expect(outbox.sendable).toBe(1);
    at.idleSince = null;
    await pass(1000);
    expect(outbox.sendable).toBe(2);
    expect(intervals()[0]).toMatchObject({ activeMs: 10 * MINUTE, idleMs: 0 });
  });

  it('pauses by itself after a long idle time and ends the session there when the person stops', async () => {
    const { at, recorder, pass, session, counter } = setup({ idle: { afterSeconds: 60, pauseMinutes: 5 } });
    recorder.start(WORK);
    await pass(MINUTE);
    at.idleSince = at.now;
    await pass(5 * MINUTE);
    expect([recorder.state, recorder.pauseReason]).toEqual(['paused', 'idle']);
    expect(counter.stop).toHaveBeenCalledTimes(1);
    await pass(60 * MINUTE);
    recorder.stop('stopped');
    expect(session()).toMatchObject({ endedAt: START + 6 * MINUTE, endReason: 'idle' });
  });

  it('records nothing while paused and goes on with the same session', async () => {
    const { at, recorder, pass, intervals, front, counter, onShot, file } = setup();
    recorder.start(WORK);
    await pass(2 * MINUTE);
    recorder.pause('person');
    recorder.pause('locked');
    expect(recorder.pauseReason).toBe('person');
    const looks = front.mock.calls.length;
    at.keys = 500;
    at.front = { name: 'Private', title: 'diary' };
    await pass(20 * MINUTE);
    expect([front.mock.calls.length, onShot.mock.calls.length]).toEqual([looks, 0]);
    recorder.askAs('idle');
    expect(recorder.pauseReason).toBe('idle');
    recorder.resume();
    recorder.resume();
    await pass(MINUTE);
    recorder.stop('stopped');
    expect(intervals().map(({ startedAt, endedAt, keys }) => [startedAt - START, endedAt - START, keys])).toEqual([[0, 2 * MINUTE, 0], [22 * MINUTE, 23 * MINUTE, 0]]);
    expect(JSON.stringify(intervals()[0])).not.toContain('Private');
    expect(counter.start).toHaveBeenCalledTimes(2);
    expect(existsSync(file)).toBe(false);
  });

  it('makes another session for another project, without a gap', async () => {
    const { recorder, pass, outbox } = setup();
    recorder.start(WORK);
    await pass(MINUTE);
    recorder.switchTo({ project: 'p2', task: 't1', note: '' });
    const [first, second] = outbox.list('session').map(({ body }) => body);
    expect([first!.endReason, first!.endedAt]).toEqual(['switched', second!.startedAt]);
    expect(recorder.sessionId).toBe(second!.id);
  });

  it('takes screenshots at their moments, at random ones too, and waits while nobody is there', async () => {
    const even = setup({ screenshots: { perInterval: 2, random: false } });
    even.recorder.start(WORK);
    await even.pass(10 * MINUTE - 1000);
    expect(even.onShot.mock.calls.map(([, at]) => at - START)).toEqual([2.5 * MINUTE, 7.5 * MINUTE]);

    const random = setup({ screenshots: { perInterval: 1, random: true }, idle: { afterSeconds: 60, pauseMinutes: 0 } });
    random.recorder.start(WORK);
    random.at.idleSince = START;
    await random.pass(4 * MINUTE);
    expect(random.onShot).not.toHaveBeenCalled();
    random.at.idleSince = null;
    await random.pass(1000);
    expect(random.onShot).toHaveBeenCalledTimes(1);
    random.recorder.shotTaken(START + 5);
    expect(random.recorder.view().lastShotAt).toBe(START + 5);

    const none = setup({ screenshots: { perInterval: 0 } });
    none.recorder.start(WORK);
    await none.pass(30 * MINUTE);
    expect(none.onShot).not.toHaveBeenCalled();
  });

  it('asks for window names only when the organization wants them', async () => {
    const { recorder, pass, front, intervals } = setup({ windowTitles: false });
    recorder.start(WORK);
    await pass(MINUTE);
    await pass(MINUTE);
    recorder.stop('stopped');
    expect(front.mock.calls.every(([titles]) => !titles)).toBe(true);
    expect(intervals()[0]!.apps).toEqual([{ name: 'Editor', ms: expect.any(Number) as number }]);
  });

  it('drops the answer about the app in front when the session is another one by then', async () => {
    const { at, recorder, front, intervals } = setup();
    let answer: (front: Front) => void = () => {};
    front.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    recorder.start(WORK);
    at.now += 1000;
    recorder.tick();
    recorder.stop('stopped');
    answer({ name: 'Late', title: '' });
    await settle();
    expect(JSON.stringify(intervals())).not.toContain('Late');
  });

  it('moves with the clock of the computer', async () => {
    const { at, recorder, pass, intervals, outbox, session } = setup({ idle: { afterSeconds: 60, pauseMinutes: 0 }, screenshots: { perInterval: 2 } });
    recorder.shift(5);
    recorder.start(WORK);
    await pass(2 * MINUTE);
    recorder.shotTaken(at.now);
    at.idleSince = at.now - 90_000;
    await pass(1000);
    const hour = 60 * MINUTE;
    Object.assign(at, { now: at.now + hour, idleSince: at.idleSince + hour, dayEnd: at.dayEnd + hour });
    recorder.shift(hour);
    outbox.shift(hour);
    await pass(8 * MINUTE);
    expect(intervals()[0]).toMatchObject({ startedAt: START + hour, endedAt: START + hour + 10 * MINUTE });
    expect(intervals()[0]!.idleMs).toBeGreaterThan(9 * MINUTE);
    expect(session().startedAt).toBe(START + hour);
    expect(recorder.view().lastShotAt).toBe(START + hour + 2 * MINUTE);
  });

  it('wins back nearly everything after a crash', async () => {
    const first = setup();
    first.recorder.start(WORK);
    first.at.keys = 7;
    await first.pass(4 * MINUTE + 10_000);
    const again = setup({}, first.dir);
    expect(again.recorder.state).toBe('stopped');
    expect(again.intervals()[0]).toMatchObject({ startedAt: START, endedAt: START + 4 * MINUTE + 1000, keys: 7 });
    expect(again.session()).toMatchObject({ ...WORK, endReason: 'other', endedAt: START + 4 * MINUTE + 1000 });
    expect(existsSync(first.file)).toBe(false);
  });

  it('makes no interval of a crash in the first second, and ignores a damaged file', () => {
    const dir = temp();
    const { at, recorder, file } = setup({}, dir);
    recorder.start(WORK);
    recorder.tick();
    expect(readFileSync(file, 'utf8')).toContain('"draft"');
    at.now += 1;
    const again = setup({}, dir);
    expect(again.intervals()).toEqual([]);
    expect(again.session()).toMatchObject({ endReason: 'other', endedAt: START + 1 });
    writeFileSync(file, '{"session":{}}');
    expect(setup({}, dir).log).not.toHaveBeenCalled();
  });
});
