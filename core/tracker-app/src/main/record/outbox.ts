import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Interval, Place, Session, ShotFacts } from '../../shared/api.ts';
import { DAY } from '../../shared/time.ts';
import { readJson, removeFile, tryWrite } from '../store/files.ts';
import type { Log } from '../store/log.ts';

type Bodies = { session: Session; interval: Interval; shot: ShotFacts; place: Place };
export type Kind = keyof Bodies;
export type Item<K extends Kind = Kind> = {
  kind: K;
  body: Bodies[K];
  /** Not to be sent yet: whether its last minutes were idle is not decided. */
  held?: boolean;
  /** The server already refused these bytes once. */
  retried?: boolean;
};

/** The server refuses anything older. */
const KEEP_MS = 31 * DAY;

/** When an item happened: what decides its order and its age. */
export function timeOf({ kind, body }: Item): number {
  if (kind === 'shot') return (body as ShotFacts).takenAt;
  return kind === 'place' ? (body as Place).at : (body as Session | Interval).startedAt;
}

/**
 * What still has to be sent, one file per item in the app's own folder, so that a crash loses at most the item being
 * written. An item leaves only after a final answer of the server; pictures are files next to it and go with it.
 */
export class Outbox {
  #dir: string;
  #log: Log;
  #items = new Map<string, Item>();
  /** The last write failed: the disk is full or may not be written to. */
  broken = false;

  constructor(dir: string, log: Log, now: number) {
    this.#dir = dir;
    this.#log = log;
    for (const name of listed(dir)) this.#load(name);
    this.prune(now);
  }

  #load(name: string): void {
    // A picture whose item was never written, or a half-written file of a crash.
    if (!name.endsWith('.json')) {
      if (!listed(this.#dir).includes(`shot-${name.split('.')[0]}.json`)) removeFile(join(this.#dir, name));
      return;
    }
    const item = readJson<Item>(join(this.#dir, name));
    if (item?.body?.id && name === `${item.kind}-${item.body.id}.json`) {
      // Nobody can decide any more whether a held item was idle at its end.
      const { held: _, ...ready } = item;
      this.#items.set(item.body.id, ready);
      return;
    }
    this.#log('queue.damaged');
    removeFile(join(this.#dir, name));
  }

  put<K extends Kind>(kind: K, body: Bodies[K], more: Pick<Item, 'held' | 'retried'> = {}): void {
    const item = { kind, body, ...more } as Item;
    this.#items.set(body.id, item);
    this.#write(`${kind}-${body.id}.json`, JSON.stringify(item));
  }

  /** Stores a picture and its facts; false when the disk refused, and then neither is kept. */
  putShot(facts: ShotFacts, image: Uint8Array): boolean {
    if (!this.#write(this.#imageName(facts.id), image)) return false;
    this.put('shot', facts);
    return true;
  }

  image(id: string): Uint8Array | null {
    try {
      return readFileSync(join(this.#dir, this.#imageName(id)));
    } catch {
      return null;
    }
  }

  /** Removes an item, unless it was replaced by a newer state of itself since `sent` was read. */
  remove(sent: Item): void {
    const { id } = sent.body;
    if (this.#items.get(id) !== sent) return;
    this.#items.delete(id);
    if (sent.kind === 'shot') removeFile(join(this.#dir, this.#imageName(id)));
    removeFile(join(this.#dir, `${sent.kind}-${id}.json`));
  }

  /** The items of one kind, oldest first. */
  list<K extends Kind>(kind: K): Item<K>[] {
    return ([...this.#items.values()].filter((item) => item.kind === kind) as Item<K>[]).toSorted((a, b) => timeOf(a) - timeOf(b));
  }

  get sendable(): number {
    return [...this.#items.values()].filter((item) => !item.held).length;
  }

  clear(kind: Kind): void {
    for (const item of this.list(kind)) this.remove(item);
  }

  /** Moves every time by `ms` after somebody changed the computer's clock, so that all of them belong to the same clock. */
  shift(ms: number): void {
    for (const { kind, body, ...more } of this.#items.values()) this.put(kind, shifted(body, ms), more);
  }

  prune(now: number): void {
    for (const item of this.#items.values()) if (timeOf(item) < now - KEEP_MS) this.remove(item);
  }

  #imageName = (id: string) => `${id}.image`;

  #write(name: string, data: string | Uint8Array): boolean {
    this.broken = !tryWrite(join(this.#dir, name), data);
    if (this.broken) this.#log('queue.write-failed');
    return !this.broken;
  }
}

const TIMES = ['startedAt', 'endedAt', 'takenAt', 'at'] as const;

/** A copy with every point in time moved. */
export function shifted<T extends object>(body: T, ms: number): T {
  const moved = { ...body } as Record<string, unknown>;
  for (const key of TIMES) if (typeof moved[key] === 'number') moved[key] += ms;
  return moved as T;
}

function listed(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => name !== 'owner.json');
  } catch {
    return [];
  }
}
