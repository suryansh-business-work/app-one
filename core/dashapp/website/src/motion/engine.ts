// Scroll engine: binds an element's scroll progress to a callback, smoothed per frame.
// Browser-only glue (exercised by the Playwright specs). The maths lives in src/scripts/motion-math.ts.
import { damp, settled } from '../scripts/motion-math';

export const motionOn = document.documentElement.classList.contains('motion');

interface Binding {
  read: () => number;
  apply: (p: number) => void;
  smooth: number;
  current: number;
  target: number;
}

const bindings: Binding[] = [];
let raf = 0;
let last = 0;

/** Calls `apply` with the smoothed value of `read()` whenever the page scrolls or resizes. `smooth` is the damping rate per second (0 = none). */
export function bind(read: () => number, apply: (p: number) => void, smooth = 0): void {
  const b: Binding = { read, apply, smooth, current: -1, target: read() };
  bindings.push(b);
  // First paint: jump straight to the current position, no easing from zero.
  b.current = b.target;
  apply(b.current);
}

function tick(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let busy = false;
  for (const b of bindings) {
    if (b.smooth <= 0) b.current = b.target;
    else if (settled(b.current, b.target)) b.current = b.target;
    else {
      b.current = damp(b.current, b.target, b.smooth, dt);
      busy = true;
    }
    b.apply(b.current);
  }
  raf = busy ? requestAnimationFrame(tick) : 0;
}

function schedule(): void {
  for (const b of bindings) b.target = b.read();
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
}

addEventListener('scroll', schedule, { passive: true });
addEventListener('resize', schedule);

export const viewportHeight = (): number => window.innerHeight;
export const rectOf = (el: Element): DOMRect => el.getBoundingClientRect();
export const setVar = (el: HTMLElement, name: string, value: number): void => el.style.setProperty(name, value.toFixed(4));
