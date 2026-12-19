import { randomUUID } from 'node:crypto';
import type { Settings } from '../shared/api.ts';
import type { Fix, Machine } from './machine.ts';
import type { Outbox } from './record/outbox.ts';

const EARTH_METERS = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Meters between two points, as the crow flies. */
export function distance(a: Fix, b: Fix): number {
  const [lat, lng] = [radians(b.latitude - a.latitude) / 2, radians(b.longitude - a.longitude) / 2];
  const half = Math.sin(lat) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(lng) ** 2;
  return 2 * EARTH_METERS * Math.asin(Math.sqrt(Math.min(1, half)));
}

/** Where the person works, only while the organization switched it on and time is recorded. */
export class Places {
  #machine: Machine;
  #session: string | null = null;
  #last: Fix | null = null;
  #nextAt = 0;

  constructor(machine: Machine) {
    this.#machine = machine;
  }

  /** `session` is the one that records right now, or null. */
  async tick(settings: Settings['location'], session: string | null, outbox: Outbox, stillOn: () => boolean): Promise<void> {
    const now = this.#machine.clock.now();
    if (!settings.enabled || !session) return;
    if (session !== this.#session) {
      this.#session = session;
      this.#last = null;
      this.#nextAt = now;
    }
    if (now < this.#nextAt) return;
    this.#nextAt = now + Math.max(1, settings.everyMinutes) * 60_000;
    const fix = await this.#machine.locate();
    // Recording may have ended while the system was looking.
    if (!fix || !stillOn() || (this.#last && distance(this.#last, fix) < settings.minMeters)) return;
    this.#last = fix;
    outbox.put('place', { id: randomUUID(), at: now, ...fix });
  }
}
