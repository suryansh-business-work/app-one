import type { Interval, ItemResult, Session, Today } from '../../shared/api.ts';
import type { DeviceApi } from '../api/device.ts';
import { ApiError } from '../api/errors.ts';
import { reasonOf, type Log } from '../store/log.ts';
import type { Item, Kind, Outbox } from './outbox.ts';

const MAX_SESSIONS = 50;
const MAX_INTERVALS = 200;
const MAX_ITEMS = MAX_SESSIONS + MAX_INTERVALS;
const MAX_PLACES = 100;
/** Below the 256 KB of one body, with room for what is around the items. */
const MAX_BYTES = 200_000;
/** Rounds of "which pieces are missing" for one picture before it has to wait for the next time. */
const SHOT_ROUNDS = 3;

const WAITS_MS = [5000, 15_000, 60_000, 300_000];

/** How long to wait after the n-th failure in a row (from 1): longer each time, and never all computers at once. */
export const waitAfter = (failures: number, random: () => number): number =>
  WAITS_MS[Math.min(failures, WAITS_MS.length) - 1]! * (0.8 + random() * 0.4);

export type SenderDeps = {
  api: DeviceApi; outbox: Outbox; now: () => number; random: () => number; log: Log;
  syncMs: () => number;
  onToday: (today: Today, clockOffsetMs: number) => void;
  onSignedOut: (error: ApiError) => void;
  onChange: () => void;
};

/** Empties the outbox: sessions and intervals in batches, then places, then pictures. Everything is sent at least once. */
export class Sender {
  #deps: SenderDeps;
  #running: Promise<void> | null = null;
  #failures = 0;
  #nextAt: number;
  /** How many items one sync carries; smaller after the server refused a whole body. */
  #batch = MAX_ITEMS;
  lastSentAt: number | null = null;

  constructor(deps: SenderDeps) {
    this.#deps = deps;
    this.#nextAt = deps.now();
  }

  /** Sends what is due: after `syncMinutes`, or when a failed try may be repeated. */
  tick(): void {
    if (this.#deps.outbox.sendable > 0 && this.#deps.now() >= this.#nextAt) void this.flush();
  }

  /** Something worth sending at once (a start, a stop). A wait after a failure goes on. */
  nudge(): void {
    if (this.#failures === 0) this.#nextAt = this.#deps.now();
  }

  /** The network is back: no more waiting. */
  retry(): void {
    this.#failures = 0;
    this.nudge();
  }

  /** The computer's clock was changed. */
  shift(ms: number): void {
    this.#nextAt += ms;
    if (this.lastSentAt !== null) this.lastSentAt += ms;
  }

  /** Sends everything now; true when nothing is left. Two calls at once share the same run. */
  async flush(): Promise<boolean> {
    this.#running ??= this.#run().finally(() => {
      this.#running = null;
    });
    await this.#running;
    return this.#deps.outbox.sendable === 0;
  }

  async #run(): Promise<void> {
    const { now, log, random, syncMs, onSignedOut, onChange } = this.#deps;
    try {
      await this.#sync();
      await this.#places();
      await this.#shots();
      this.#failures = 0;
      this.#nextAt = now() + syncMs();
      this.lastSentAt = now();
    } catch (error) {
      this.#failures += 1;
      this.#nextAt = now() + waitAfter(this.#failures, random);
      log('send.failed', { reason: reasonOf(error), failures: this.#failures });
      if (error instanceof ApiError && error.signedOut) onSignedOut(error);
    }
    onChange();
  }

  async #sync(): Promise<void> {
    for (let items = this.#next(); items.length > 0; items = this.#next()) {
      try {
        await this.#send(items);
        this.#batch = Math.min(MAX_ITEMS, this.#batch * 2);
      } catch (error) {
        if (!refused(error)) throw error;
        // The whole body was refused: fewer at once, until the one item that is to blame is alone and can go.
        this.#batch = Math.ceil(items.length / 2);
        if (items.length === 1) this.#drop(items[0]!, error);
      }
    }
  }

  async #send(items: Item[]): Promise<void> {
    const { api, now, onToday } = this.#deps;
    const bodies = (kind: Kind) => items.filter((item) => item.kind === kind).map(({ body }) => body);
    const answer = await api.sync(now(), bodies('session') as Session[], bodies('interval') as Interval[]);
    onToday(answer.today, answer.clockOffsetMs);
    // An answer that names none of them would be asked for again without end.
    if (this.#settle(items, [...answer.sessions, ...answer.intervals]) === 0) throw new ApiError(500, 'no-progress');
  }

  /** What the next call carries. An interval is refused when its session is not known yet, so the sessions go first. */
  #next(): Item[] {
    const { outbox } = this.#deps;
    const sessions = outbox.list('session');
    const intervals = sessions.length > MAX_SESSIONS ? [] : outbox.list('interval').filter(({ held }) => !held).slice(0, MAX_INTERVALS);
    const items: Item[] = [...sessions.slice(0, MAX_SESSIONS), ...intervals].slice(0, this.#batch);
    let bytes = 0;
    const fits = items.findIndex((item) => (bytes += Buffer.byteLength(JSON.stringify(item.body))) > MAX_BYTES);
    return fits > 0 ? items.slice(0, fits) : items;
  }

  #drop(item: Item, error: ApiError): void {
    this.#deps.log('send.dropped', { kind: item.kind, code: error.code });
    this.#deps.outbox.remove(item);
  }

  /** Every result is final. Items the answer does not name stay. Returns how many are settled. */
  #settle(items: Item[], results: ItemResult[]): number {
    const byId = new Map(results.map((result) => [result.id, result]));
    let settled = 0;
    for (const item of items) {
      const result = byId.get(item.body.id);
      if (!result) continue;
      if (result.status === 'refused') this.#deps.log('send.refused', { kind: item.kind, code: result.code ?? 'unknown' });
      this.#deps.outbox.remove(item);
      settled += 1;
    }
    return settled;
  }

  async #places(): Promise<void> {
    const { api, outbox, now } = this.#deps;
    const places = outbox.list('place').slice(0, MAX_PLACES);
    if (places.length === 0) return;
    try {
      this.#settle(places, (await api.places(now(), places.map(({ body }) => body))).items);
    } catch (error) {
      if (!refused(error)) throw error;
      // Switched off: what is waiting is deleted.
      outbox.clear('place');
    }
  }

  async #shots(): Promise<void> {
    const { outbox } = this.#deps;
    for (const item of outbox.list('shot')) {
      try {
        if (await this.#shot(item)) outbox.remove(item);
      } catch (error) {
        if (!refused(error)) throw error;
        // Damaged on its way: once more. Everything else is final.
        if (error.code === 'bad-image' && !item.retried) outbox.put('shot', item.body, { retried: true });
        else this.#drop(item, error);
      }
      this.#deps.onChange();
    }
  }

  /** True when the picture can go: the server has all of it, or its file is lost. */
  async #shot({ body }: Item<'shot'>): Promise<boolean> {
    const { api, outbox, now } = this.#deps;
    const image = outbox.image(body.id);
    if (!image) return true;
    let answer = await api.shot(now(), body);
    for (let round = 0; round < SHOT_ROUNDS && !answer.done; round += 1) {
      for (const part of answer.missing) answer = await api.shotPart(body.id, part, image.subarray(part * answer.partBytes, (part + 1) * answer.partBytes));
    }
    return answer.done;
  }
}

/** A final no of the server, as opposed to "later" or "sign in again". */
const refused = (error: unknown): error is ApiError => error instanceof ApiError && !error.passing && !error.signedOut;
