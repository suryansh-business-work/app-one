import { describe, expect, it } from 'vitest';
import { START } from './test/answers.ts';
import { settle } from './test/temp.ts';
import { signedIn, WORK, world as emptyWorld } from './test/world.ts';

const MINUTE = 60_000;
const LUNCH = { state: 'lunch', note: 'Soup', since: 1 } as const;

describe('start, pause and stop', () => {
  it('records a session from the start to the stop', async () => {
    const world = await signedIn();
    const { tracker, server, at } = world;
    const started = at.now;
    await tracker.desk.start({ project: 'p', task: 't', note: 'Homepage' });
    await world.pass(1000);
    expect(server.sessions()).toMatchObject([{ startedAt: started, endedAt: null, project: 'p', task: 't', note: 'Homepage' }]);
    await world.minutes(25);
    expect(server.to('heartbeat').at(-1)).toMatchObject({ state: 'recording', sessionId: server.sessions()[0]!.id });
    tracker.desk.stopByHand();
    await world.pass(1000);
    expect(server.sessions()).toMatchObject([{ endedAt: started + 25 * MINUTE + 1000, endReason: 'stopped' }]);
    expect(server.to('sync').flatMap(({ intervals }) => intervals)).toHaveLength(3);
    expect(tracker.work).toEqual({ project: 'p', task: 't', note: 'Homepage' });
    await world.minutes(1);
    expect(server.to('heartbeat').at(-1)).toMatchObject({ state: 'stopped' });
  });

  it('goes over to another project without a gap', async () => {
    const world = await signedIn();
    await world.tracker.desk.start({ ...WORK, project: 'a' });
    await world.minutes(1);
    await world.tracker.desk.start({ ...WORK, project: 'b' });
    await world.pass(1000);
    const [a, b] = world.server.sessions();
    expect([a!.endReason, b!.project, b!.startedAt]).toEqual(['switched', 'b', a!.endedAt]);
  });

  it('refuses on a locked screen and when the server says no, with its words', async () => {
    const world = await signedIn();
    world.at.locked = true;
    await expect(world.tracker.desk.start(WORK)).rejects.toMatchObject({ code: 'locked' });
    world.at.locked = false;
    world.server.heartbeat = { mayRecord: { ok: false, code: 'update-required', message: 'Update the app.' } };
    await world.minutes(1);
    await expect(world.tracker.desk.start(WORK)).rejects.toMatchObject({ code: 'update-required', message: 'Update the app.' });
    world.server.heartbeat = { mayRecord: { ok: false, code: 'paused', message: null } };
    await world.minutes(1);
    await expect(world.tracker.desk.start(WORK)).rejects.toMatchObject({ message: 'Recording is not possible right now' });
  });

  it('pauses after a long quiet time and asks; none of it counts as work', async () => {
    const world = await signedIn();
    const { at, tracker, server, machine } = world;
    await tracker.desk.start(WORK);
    await world.minutes(2);
    at.idleSince = at.now;
    await world.minutes(6);
    expect(world.recording().idle).toBe(true);
    expect(server.to('heartbeat').at(-1)).toMatchObject({ state: 'idle' });
    await world.minutes(9);
    expect(world.recording()).toMatchObject({ state: 'paused', pause: 'idle' });
    expect(machine.notify).toHaveBeenCalledWith('Recording paused', expect.stringContaining('Nobody used'));
    await world.minutes(1);
    expect(server.to('heartbeat').at(-1)).toMatchObject({ state: 'idle' });
    tracker.desk.stopByHand();
    await world.pass(2000);
    expect(server.sessions()[0]).toMatchObject({ endReason: 'idle' });
    const intervals = server.to('sync').flatMap((body) => body['intervals'] as { activeMs: number }[]);
    expect(intervals.reduce((sum, { activeMs }) => sum + activeMs, 0)).toBe(2 * MINUTE);
  });
});

describe('lunch and breaks', () => {
  it('pauses while the person is not working and goes on after it', async () => {
    const world = await signedIn();
    const { desk } = world.tracker;
    await desk.start(WORK);
    await desk.setPresence('lunch', 'Soup');
    expect([world.recording().pause, world.tracker.snapshot().presence]).toEqual(['presence', LUNCH]);
    world.server.heartbeat = { presence: LUNCH };
    await world.minutes(1);
    expect(world.server.to('heartbeat').at(-1)).toMatchObject({ state: 'paused' });
    await desk.setPresence('working', '');
    expect(world.recording().state).toBe('recording');
    desk.recorder.pause('person');
    await desk.setPresence('working', '');
    expect(world.recording().pause).toBe('person');
  });

  it('ends the break when the person starts or goes on, also without a network', async () => {
    const world = await signedIn({ heartbeat: { presence: LUNCH } });
    const { desk } = world.tracker;
    await desk.start(WORK);
    expect(world.server.to('presence')).toEqual([{ state: 'working', note: '' }]);
    await desk.setPresence('lunch', '');
    world.server.answers['presence'] = () => 'offline';
    await desk.resume();
    expect([world.recording().state, world.tracker.snapshot().presence!.state]).toEqual(['recording', 'working']);
  });
});

describe('a locked screen', () => {
  it('pauses, and goes on by itself when the person is soon back', async () => {
    const world = await signedIn();
    await world.tracker.desk.start(WORK);
    await world.minutes(1);
    world.at.locked = true;
    await world.minutes(14);
    expect(world.recording().pause).toBe('locked');
    world.at.locked = false;
    await world.pass(1000);
    expect([world.recording().state, world.told()]).toEqual(['recording', 'told.unlocked']);
  });

  it.each([[15, 'paused'], [0, 'recording']])('asks after a long time, unless the organization never pauses (%i)', async (pauseMinutes, state) => {
    const world = await signedIn({ heartbeat: { settings: { idle: { pauseMinutes } } } });
    await world.tracker.desk.start(WORK);
    world.at.locked = true;
    await world.minutes(16);
    world.at.locked = false;
    await world.pass(1000);
    expect(world.recording().state).toBe(state);
    expect(world.recording().pause).toBe(state === 'paused' ? 'idle' : null);
  });
});

describe('without the server', () => {
  it('goes on for 24 hours, then pauses and says why', async () => {
    const world = await signedIn({ heartbeat: { settings: { idle: { pauseMinutes: 0 }, intervalMinutes: 60 } } });
    const { tracker, server, at } = world;
    await tracker.desk.start(WORK);
    await world.pass(1000);
    const reached = at.now;
    for (const path of ['heartbeat', 'sync', 'update']) server.answers[path] = () => 'offline';
    // The desk alone goes through the day in large steps; nothing here may look like a sleep to it.
    const later = async (minutes: number) => {
      at.now += minutes * MINUTE;
      tracker.desk.tick();
      await settle();
    };
    for (let n = 0; n < 24 * 4 - 1; n += 1) await later(15);
    await later(14);
    expect(at.now).toBe(reached + (24 * 60 - 1) * MINUTE);
    expect([world.recording().state, tracker.snapshot().online]).toEqual(['recording', false]);
    await later(2);
    expect([world.recording().pause, world.told()]).toEqual(['offline', 'told.paused']);
    await expect(tracker.desk.resume()).rejects.toMatchObject({ code: 'offline', message: expect.stringContaining('24 hours') });
  });
});

describe('the schedule', () => {
  const schedule = { enabled: true, start: '09:05', stop: '09:12' };
  const heartbeat = { settings: { schedule } };

  it('starts and stops by itself, and tells the person', async () => {
    const world = await signedIn({ heartbeat });
    await world.minutes(4);
    expect(world.recording().state).toBe('stopped');
    await world.minutes(1);
    expect([world.recording().state, world.told()]).toEqual(['recording', 'told.scheduleStart']);
    await world.minutes(7);
    expect([world.recording().state, world.told()]).toEqual(['stopped', 'told.scheduleStop']);
    expect(world.server.sessions()).toMatchObject([{ endReason: 'schedule' }]);
  });

  it('leaves alone who stopped by hand, also after a restart', async () => {
    const world = await signedIn({ heartbeat });
    await world.minutes(6);
    world.tracker.desk.stopByHand();
    await world.minutes(1);
    expect(world.recording().state).toBe('stopped');
    const again = emptyWorld({ dir: world.dir, now: world.at.now, heartbeat });
    await again.minutes(5);
    expect([again.recording().state, again.told()]).toEqual(['stopped', undefined]);
  });

  it('does not start on a day off, and waits for a locked screen', async () => {
    const off = await signedIn({ heartbeat: { ...heartbeat, today: { dayOff: { kind: 'holiday', name: 'Founders day' } } } });
    await off.minutes(6);
    expect(off.recording().state).toBe('stopped');
    const locked = await signedIn({ heartbeat });
    locked.at.locked = true;
    await locked.minutes(7);
    expect(locked.recording().state).toBe('stopped');
    locked.at.locked = false;
    await locked.pass(1000);
    expect(locked.recording().state).toBe('recording');
  });

  it('keeps what already runs', async () => {
    const world = await signedIn({ heartbeat });
    await world.tracker.desk.start(WORK);
    const id = world.tracker.desk.recorder.sessionId;
    await world.minutes(6);
    expect(world.tracker.desk.recorder.sessionId).toBe(id);
  });
});

describe('the end of the working time', () => {
  const schedule = { enabled: true, start: '09:00', stop: '09:20' };

  it('is announced once, five minutes before, and says what to do with later work', async () => {
    const world = await signedIn({ heartbeat: { settings: { schedule } } });
    const told = () => world.machine.notify.mock.calls.filter(([title]) => title === 'Your working time ends soon');
    await world.minutes(14);
    expect(told()).toEqual([]);
    await world.minutes(2);
    expect(told()).toEqual([['Your working time ends soon', 'Recording stops by itself at 09:20.']]);
    await world.minutes(5);
    expect(world.machine.notify).toHaveBeenCalledWith('Your working time is over: recording stopped', 'You can add work after this as off-computer time.');
    expect(told()).toHaveLength(1);
  });

  it('says nothing to who does not record, nor of claims nobody uses', async () => {
    const world = await signedIn({ heartbeat: { settings: { schedule, offComputer: { enabled: false } } } });
    await world.minutes(10);
    world.tracker.desk.stopByHand();
    await world.minutes(9);
    expect(world.told()).toBe('told.scheduleStart');
    await world.tracker.desk.start(WORK);
    await world.minutes(2);
    expect(world.machine.notify).toHaveBeenLastCalledWith('Your working time is over: recording stopped', '');
  });
});

describe('screenshots', () => {
  it('can be seen by the person until the session ends or the picture is deleted', async () => {
    const world = await signedIn({ heartbeat: { settings: { screenshots: { perInterval: 1 } } } });
    const { desk } = world.tracker;
    expect(desk.lastShot).toBeNull();
    await desk.start(WORK);
    await world.minutes(6);
    const seen = { takenAt: world.recording().lastShotAt, pictures: ['data:image/jpeg;base64,AQID'] };
    expect(desk.lastShot).toEqual(seen);
    desk.forgetShot('another');
    expect(desk.lastShot).toEqual(seen);
    await world.minutes(1);
    desk.forgetShot(world.shots()[0]!.id);
    expect(desk.lastShot).toBeNull();
    desk.forgetShot('another');
    await world.minutes(9);
    expect(desk.lastShot).not.toBeNull();
    await desk.start({ ...WORK, note: 'Something else' });
    expect(desk.lastShot).toBeNull();
    desk.stopByHand();
    expect(desk.lastShot).toBeNull();
  });

  const heartbeat = { settings: { screenshots: { perInterval: 10, blur: true } } };

  it('sends one for every screen, and says it once', async () => {
    const world = await signedIn({ heartbeat });
    const [picture] = world.at.pictures;
    world.at.pictures = [{ ...picture!, webcam: true }, { ...picture!, width: 800 }];
    world.tracker.setPrefs({ sound: false });
    await world.tracker.desk.start(WORK);
    await world.minutes(6);
    expect(world.shots().slice(0, 2)).toMatchObject([{ screen: 1, webcam: true, blurred: true }, { screen: 2, width: 800, webcam: false }]);
    expect(world.shots()[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(world.machine.notify).toHaveBeenCalledWith('Screenshot taken', '2 pictures of your screens were taken.', false);
  });

  it('says nothing when the system gave no picture', async () => {
    const world = await signedIn({ heartbeat });
    world.at.pictures = [];
    await world.tracker.desk.start(WORK);
    await world.minutes(2);
    expect(world.machine.pictures).toHaveBeenCalled();
    expect(world.machine.notify).not.toHaveBeenCalled();
    expect(world.recording().lastShotAt).toBeNull();
  });
});

describe('the first seconds', () => {
  it('waits for the first answer of the server, and sends what is left from before all the same', async () => {
    const world = emptyWorld();
    world.server.answers['heartbeat'] = () => 'offline';
    await world.connect();
    expect(world.tracker.snapshot()).toMatchObject({ phase: 'waiting', online: false, today: null, settings: null });
    await world.minutes(1);
    expect(world.tracker.desk.sender.lastSentAt).toBeNull();
    world.tracker.desk.outbox.put('session', { id: 's', startedAt: START, endedAt: START + 1, endReason: 'other', ...WORK });
    await world.pass(1000);
    expect(world.server.sessions()).toHaveLength(1);
  });
});
