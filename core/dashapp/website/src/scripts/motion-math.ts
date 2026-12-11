// Pure math behind the scroll choreography (no DOM), so every branch is unit-tested.
// The browser glue that uses it lives in src/motion; the WebGL scenes live in src/scene.

export const clamp01 = (v: number): number => (v > 1 ? 1 : v > 0 ? v : 0); // also turns -0 and NaN into 0

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Sub-progress: 0 until `from`, 1 from `to`, linear in between. */
export const segment = (p: number, from: number, to: number): number => clamp01((p - from) / (to - from));

export const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/**
 * Progress of a tall "track" whose child is pinned (position: sticky) for the track's whole length.
 * `trackTop` is the track's top edge relative to the viewport; 0 means the pin has just stuck, 1 means it is about to release.
 */
export const pinProgress = (trackTop: number, trackHeight: number, viewportHeight: number): number =>
  clamp01(-trackTop / Math.max(1, trackHeight - viewportHeight));

/** Progress of an element crossing the viewport: 0 as its top enters at the bottom, 1 as its bottom leaves at the top. */
export const throughProgress = (top: number, height: number, viewportHeight: number): number =>
  clamp01((viewportHeight - top) / (viewportHeight + Math.max(1, height)));

/** Progress of an element arriving: 0 as its top enters at the bottom, 1 once its top reaches `settleAt` (a fraction of the viewport from the top). */
export const enterProgress = (top: number, viewportHeight: number, settleAt = 0.25): number =>
  clamp01((viewportHeight - top) / (viewportHeight * (1 - settleAt)));

/** Progress of an element scrolling fully into view: 0 as its top enters at the bottom, 1 once its bottom edge reaches the viewport bottom. */
export const coverProgress = (top: number, height: number, viewportHeight: number): number =>
  clamp01((viewportHeight - top) / Math.max(1, height));

/** Index of the active step when `n` equal steps share progress 0..1. */
export const stepOf = (p: number, n: number): number => Math.min(n - 1, Math.floor(clamp01(p) * n));

/** Scroll offset (from the track's top) that puts step `i` of `n` in the middle of its slice, for tab clicks. */
export const stepScrollOffset = (trackHeight: number, viewportHeight: number, i: number, n: number): number =>
  ((i + 0.5) / n) * Math.max(0, trackHeight - viewportHeight);

/** Frame-rate independent smoothing towards `target`: `rate` is how fast per second, `dt` is seconds since the last frame. */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  lerp(current, target, 1 - Math.exp(-rate * dt));

export const settled = (a: number, b: number, epsilon = 0.0005): boolean => Math.abs(a - b) < epsilon;
