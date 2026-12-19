import type { AppTime } from '../../shared/api.ts';

export type Front = { name: string; title: string };

const MAX_APPS = 40;
const OTHER = 'Other';

/** Time in the foreground per app (and window name) within one interval. */
export class Usage {
  #times = new Map<string, AppTime>();
  #front: Front | null = null;
  #since = 0;

  /** A new interval begins; what is in front stays in front. */
  begin(at: number): void {
    this.#times.clear();
    this.#since = at;
  }

  /** Credits the time since the last look to what was in front then. */
  look(front: Front | null, at: number): void {
    this.#credit(at);
    this.#front = front;
  }

  /** The list for an interval that ends at `at`: longest first, the small rest added up, and no window names unless wanted. */
  list(at: number, titles: boolean): AppTime[] {
    this.#credit(at);
    const sorted = [...(titles ? this.#times : this.#byName()).values()].toSorted((a, b) => b.ms - a.ms);
    if (sorted.length <= MAX_APPS) return sorted;
    const rest = sorted.slice(MAX_APPS - 1).reduce((sum, { ms }) => sum + ms, 0);
    return [...sorted.slice(0, MAX_APPS - 1), { name: OTHER, ms: rest }];
  }

  /** Forgets everything, also what is in front: recording paused or stopped. */
  clear(): void {
    this.#times.clear();
    this.#front = null;
  }

  /** The clock was changed. */
  shift(ms: number): void {
    this.#since += ms;
  }

  #byName(): Map<string, AppTime> {
    const names = new Map<string, AppTime>();
    for (const { name, ms } of this.#times.values()) names.set(name, { name, ms: (names.get(name)?.ms ?? 0) + ms });
    return names;
  }

  #credit(at: number): void {
    const ms = at - this.#since;
    this.#since = at;
    if (!this.#front || ms <= 0) return;
    const name = this.#front.name.slice(0, 100) || OTHER;
    const title = this.#front.title.slice(0, 300);
    const key = `${name}\n${title}`;
    const before = this.#times.get(key)?.ms ?? 0;
    this.#times.set(key, { name, ...(title && { title }), ms: before + ms });
  }
}
