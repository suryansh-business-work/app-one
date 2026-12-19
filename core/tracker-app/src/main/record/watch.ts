/** The wall clock, and one that nobody can set and that goes on while the computer sleeps. Both in milliseconds. */
export type Clock = { now: () => number; mono: () => number };

const CLOCK_CHANGED_MS = 5000;
const GAP_MS = 30_000;

export type Passed = {
  /** How far the wall clock was set forward (or back) since the last look; 0 when it was not. */
  shift: number;
  /** Time in which the app did not run: the computer slept or was frozen; 0 when there was none. */
  gap: number;
  /** The last moment the app looked, on the clock as it is now. */
  last: number;
};

/** Tells a changed clock from a computer that slept, by looking at two clocks with every tick. */
export class ClockWatch {
  #clock: Clock;
  #now: number;
  #mono: number;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#now = clock.now();
    this.#mono = clock.mono();
  }

  look(): Passed {
    const [now, mono] = [this.#clock.now(), this.#clock.mono()];
    const real = mono - this.#mono;
    const drift = now - this.#now - real;
    const shift = Math.abs(drift) > CLOCK_CHANGED_MS ? drift : 0;
    const last = this.#now + shift;
    this.#now = now;
    this.#mono = mono;
    return { shift, gap: real > GAP_MS ? real : 0, last };
  }
}
