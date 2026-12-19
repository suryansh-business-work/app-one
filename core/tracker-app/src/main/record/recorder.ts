import type { AppTime, EndReason, Interval, Session, Settings } from '../../shared/api.ts';
import type { PauseReason, Recording } from '../../shared/state.ts';
import { DAY } from '../../shared/time.ts';
import { readJson, removeFile, tryWrite } from '../store/files.ts';
import type { Log } from '../store/log.ts';
import { shifted, type Outbox } from './outbox.ts';
import { Usage, type Front } from './usage.ts';
import type { Clock } from './watch.ts';

const MINUTE = 60_000;
/** The server takes no longer interval. */
const MAX_MINUTES = 60;
const LOOK_EVERY_MS = 5000;
const SAVE_EVERY_MS = 15_000;
/** More than this is not a person (a stuck key, a game's macro), and the server would refuse the whole interval. */
const KEYS_A_MINUTE = 2000;
const CLICKS_A_MINUTE = 1000;

export type Work = { project: string | null; task: string | null; note: string };
export type Counts = { keys: number; clicks: number };

/** Counts keys and clicks of the whole system. It is told only that something was pressed, never what. */
export type Counter = {
  start: () => void;
  stop: () => void;
  /** The counts since the last call, which starts again at zero. */
  take: () => Counts;
};

export type RecorderDeps = {
  clock: Clock;
  outbox: Outbox;
  log: Log;
  counter: Counter;
  /** What is in front, or null. Never fails. */
  front: (titles: boolean) => Promise<Front | null>;
  idleMs: () => number;
  settings: () => Settings;
  /** The end of the person's day, as the server last said it. */
  dayEndsAt: () => number;
  random: () => number;
  newId: () => string;
  /** Where a session in progress is written every few seconds, for a crash. */
  file: string;
  onShot: (session: string, at: number) => void;
};

/** The interval that is open now. Time is measured by its two ends; only what was idle in between is added up. */
type Draft = Counts & { id: string; startedAt: number; idleMs: number };
type Saved = { session: Session; draft: Draft; apps: AppTime[]; at: number };

/**
 * Records one session at a time: closes an interval every few minutes, keeps idle time apart, plans the screenshots and
 * hands everything to the outbox. It decides nothing about consent or schedules: whoever calls `start` has checked them.
 */
export class Recorder {
  #deps: RecorderDeps;
  #usage = new Usage();
  #session: Session | null = null;
  #draft: Draft | null = null;
  #pause: PauseReason | null = null;
  #pausedAt = 0;
  /** Since when nobody touched the computer, once that has lasted long enough to count as idle. */
  #quietFrom: number | null = null;
  #dueAt = 0;
  #shots: number[] = [];
  #nextLook = 0;
  #nextSave = 0;
  #done = { activeMs: 0, keys: 0, clicks: 0 };
  #lastShotAt: number | null = null;

  constructor(deps: RecorderDeps) {
    this.#deps = deps;
    this.#recover();
  }

  get state(): Recording['state'] {
    if (!this.#session) return 'stopped';
    return this.#pause ? 'paused' : 'recording';
  }

  get pauseReason(): PauseReason | null {
    return this.#pause;
  }

  get sessionId(): string | null {
    return this.#session?.id ?? null;
  }

  get idle(): boolean {
    return this.#quietFrom !== null;
  }

  /** What the interval in progress adds to the day so far. */
  get open(): { startedAt: number; activeMs: number; idleMs: number } {
    if (!this.#draft) return { startedAt: 0, activeMs: 0, idleMs: 0 };
    const now = this.#deps.clock.now();
    const idleMs = this.#idleUntil(this.#draft, now);
    return { startedAt: this.#draft.startedAt, activeMs: now - this.#draft.startedAt - idleMs, idleMs };
  }

  view(): Recording {
    const { project = null, task = null, note = '', startedAt = null } = this.#session ?? {};
    return {
      state: this.state, pause: this.#pause, idle: this.idle, startedAt, project, task, note,
      activeMs: this.#done.activeMs + this.open.activeMs,
      keys: this.#done.keys + (this.#draft?.keys ?? 0),
      clicks: this.#done.clicks + (this.#draft?.clicks ?? 0),
      lastShotAt: this.#lastShotAt,
    };
  }

  start(work: Work): void {
    if (this.#session) return;
    const { outbox, clock, newId, log } = this.#deps;
    const now = clock.now();
    this.#session = { id: newId(), startedAt: now, endedAt: null, endReason: null, ...work };
    this.#done = { activeMs: 0, keys: 0, clicks: 0 };
    this.#lastShotAt = null;
    outbox.put('session', this.#session);
    log('record.start');
    this.#run(now);
  }

  pause(reason: PauseReason, at = this.#deps.clock.now()): void {
    if (this.state !== 'recording') return;
    this.#halt(at);
    this.#pause = reason;
    this.#pausedAt = at;
    this.#deps.log('record.pause', { reason });
  }

  /** A pause that began for one reason goes on for another, such as a screen that was locked for long. */
  askAs(reason: PauseReason): void {
    this.#pause &&= reason;
  }

  resume(): void {
    if (this.state === 'paused') this.#run(this.#deps.clock.now());
  }

  stop(reason: EndReason, at = this.#deps.clock.now()): void {
    if (!this.#session) return;
    const { outbox, file, log } = this.#deps;
    const byItself = this.#pause === 'idle' || this.#pause === 'sleep' ? this.#pause : reason;
    if (!this.#pause) this.#halt(at);
    // A paused session ended when the pause began: nothing was recorded after it.
    outbox.put('session', { ...this.#session, endedAt: this.#pause ? this.#pausedAt : at, endReason: byItself });
    this.#session = null;
    this.#pause = null;
    removeFile(file);
    log('record.stop', { reason: byItself });
  }

  /** Another project or task is another session, without a gap. */
  switchTo(work: Work): void {
    this.stop('switched');
    this.start(work);
  }

  tick(): void {
    if (!this.#draft) return;
    const { clock, settings } = this.#deps;
    const now = clock.now();
    const { afterSeconds, pauseMinutes } = settings().idle;
    this.#count(this.#draft);
    this.#judge(now, afterSeconds * 1000);
    if (this.#quietFrom !== null && pauseMinutes > 0 && now - this.#quietFrom >= pauseMinutes * MINUTE) {
      this.pause('idle', now);
      return;
    }
    if (now >= this.#dueAt) {
      this.#close(now);
      this.#begin(now);
    }
    this.#takeShots(now);
    this.#look(now);
    this.#save(now);
  }

  /** Somebody changed the computer's clock: everything moves with it. The outbox moves what is waiting. */
  shift(ms: number): void {
    this.#session &&= shifted(this.#session, ms);
    this.#draft &&= shifted(this.#draft, ms);
    if (this.#quietFrom !== null) this.#quietFrom += ms;
    if (this.#lastShotAt !== null) this.#lastShotAt += ms;
    this.#pausedAt += ms;
    this.#dueAt += ms;
    this.#shots = this.#shots.map((at) => at + ms);
    this.#nextLook += ms;
    this.#nextSave += ms;
    this.#usage.shift(ms);
  }

  #run(now: number): void {
    this.#pause = null;
    this.#quietFrom = null;
    this.#deps.counter.start();
    this.#deps.counter.take();
    this.#nextLook = now;
    this.#begin(now);
  }

  /** Closes the interval and watches nothing any more. */
  #halt(at: number): void {
    this.#close(at);
    this.#deps.counter.stop();
    this.#usage.clear();
    this.#quietFrom = null;
    this.#decide(at, at);
  }

  #begin(now: number): void {
    const { settings, dayEndsAt, newId, random } = this.#deps;
    const { intervalMinutes, screenshots } = settings();
    const end = dayEndsAt();
    // Without news from the server the next day ends a day later.
    const dayEnd = end > now ? end : end + Math.ceil((now - end + 1) / DAY) * DAY;
    this.#draft = { id: newId(), startedAt: now, idleMs: 0, keys: 0, clicks: 0 };
    this.#dueAt = Math.min(now + Math.min(intervalMinutes, MAX_MINUTES) * MINUTE, dayEnd);
    const slot = (this.#dueAt - now) / Math.max(1, screenshots.perInterval);
    this.#shots = Array.from({ length: screenshots.perInterval }, (_, n) => now + slot * (n + (screenshots.random ? random() : 0.5)));
    this.#usage.begin(now);
    this.#nextSave = now;
  }

  /** Only called while recording: then there is a session and an open interval. */
  #close(at: number): void {
    const draft = this.#draft!;
    this.#count(draft);
    const lengthMs = at - draft.startedAt;
    const idleMs = this.#idleUntil(draft, at);
    const interval = this.#interval(draft, this.#session!.id, at, idleMs, this.#usage.list(at, this.#deps.settings().windowTitles));
    this.#draft = null;
    if (lengthMs < 1000) return;
    this.#done = { activeMs: this.#done.activeMs + interval.activeMs, keys: this.#done.keys + interval.keys, clicks: this.#done.clicks + interval.clicks };
    // The person may be sitting still for a while: whether these minutes were idle shows only later.
    const undecided = this.#quietFrom === null && this.#deps.idleMs() > 1000;
    this.#deps.outbox.put('interval', interval, undecided ? { held: true } : {});
  }

  #interval(draft: Draft, session: string, endedAt: number, idleMs: number, apps: AppTime[]): Interval {
    const { id, startedAt, keys, clicks } = draft;
    const minutes = (endedAt - startedAt) / MINUTE;
    return {
      id, session, startedAt, endedAt, activeMs: endedAt - startedAt - idleMs, idleMs,
      keys: Math.min(keys, Math.floor(KEYS_A_MINUTE * minutes)), clicks: Math.min(clicks, Math.floor(CLICKS_A_MINUTE * minutes)), apps,
    };
  }

  #count(draft: Draft): void {
    const { keys, clicks } = this.#deps.counter.take();
    draft.keys += keys;
    draft.clicks += clicks;
  }

  #idleUntil(draft: Draft, at: number): number {
    return draft.idleMs + (this.#quietFrom === null ? 0 : Math.max(0, at - Math.max(this.#quietFrom, draft.startedAt)));
  }

  /** Quiet time is active until it has lasted long enough; then all of it, from its beginning, is idle. */
  #judge(now: number, afterMs: number): void {
    const quietSince = now - this.#deps.idleMs();
    if (now - quietSince >= afterMs) {
      if (this.#quietFrom !== null) return;
      this.#quietFrom = quietSince;
      this.#decide(quietSince, now);
      return;
    }
    if (this.#quietFrom !== null) {
      this.#draft!.idleMs = this.#idleUntil(this.#draft!, quietSince);
      this.#quietFrom = null;
    }
    this.#decide(quietSince, quietSince);
  }

  /** Settles the closed intervals that were waiting for it: `from` to `to` was idle, and those that ended by `to` are final. */
  #decide(from: number, to: number): void {
    for (const { body, held } of this.#deps.outbox.list('interval')) {
      if (!held || body.endedAt > to) continue;
      const more = Math.max(0, Math.min(body.endedAt, to) - Math.max(body.startedAt, from));
      const idleMs = Math.min(body.endedAt - body.startedAt, body.idleMs + more);
      this.#done.activeMs -= idleMs - body.idleMs;
      this.#deps.outbox.put('interval', { ...body, idleMs, activeMs: body.endedAt - body.startedAt - idleMs });
    }
  }

  #takeShots(now: number): void {
    const waiting = this.#shots.filter((at) => at > now);
    // While nobody is there a due one waits until somebody is.
    if (waiting.length === this.#shots.length || this.idle) return;
    this.#shots = waiting;
    this.#deps.onShot(this.#session!.id, now);
  }

  /** The main process took a picture: shown in the window. */
  shotTaken(at: number): void {
    this.#lastShotAt = at;
  }

  #look(now: number): void {
    if (now < this.#nextLook) return;
    this.#nextLook = now + LOOK_EVERY_MS;
    void this.#see(this.#session);
  }

  async #see(session: Session | null): Promise<void> {
    const { front, settings, clock } = this.#deps;
    const app = await front(settings().windowTitles);
    if (this.#draft && this.#session === session) this.#usage.look(app, clock.now());
  }

  #save(now: number): void {
    if (now < this.#nextSave) return;
    this.#nextSave = now + SAVE_EVERY_MS;
    const draft = this.#draft!;
    const saved: Saved = {
      session: this.#session!, draft: { ...draft, idleMs: this.#idleUntil(draft, now) }, apps: this.#usage.list(now, this.#deps.settings().windowTitles), at: now,
    };
    tryWrite(this.#deps.file, JSON.stringify(saved));
  }

  /** After a crash: what was saved last becomes an interval, and the session ends there. */
  #recover(): void {
    const { file, outbox, log } = this.#deps;
    const saved = readJson<Saved>(file);
    if (saved?.session?.id) {
      const { session, draft, apps, at } = saved;
      if (at - draft.startedAt >= 1000) outbox.put('interval', this.#interval(draft, session.id, at, draft.idleMs, apps));
      outbox.put('session', { ...session, endedAt: Math.max(at, session.startedAt + 1), endReason: 'other' });
      log('record.recovered');
    }
    removeFile(file);
  }
}
