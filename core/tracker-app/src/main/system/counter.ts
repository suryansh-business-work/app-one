import { createRequire } from 'node:module';
import type { Counter } from '../record/recorder.ts';
import { reasonOf, type Log } from '../store/log.ts';

/** The two events of the native module the app listens to. The listener's type has no argument on purpose. */
type Hook = { on: (event: 'keyup' | 'mousedown', listener: () => void) => void; start: () => void; stop: () => void };

const native = (): Hook => (createRequire(import.meta.url)('uiohook-napi') as { uIOhook: Hook }).uIOhook;

/**
 * Counts keys and clicks of the whole system. The listeners take no argument, so the app never sees which key it was:
 * they can do nothing but add one. A key counts when it is let go, so holding it down is one key and not a hundred.
 */
export function inputCounter(log: Log, load: () => Hook = native): Counter {
  let keys = 0;
  let clicks = 0;
  let hook: Hook | null = null;
  let running = false;

  const ready = () => {
    if (hook) return hook;
    hook = load();
    hook.on('keyup', () => {
      keys += 1;
    });
    hook.on('mousedown', () => {
      clicks += 1;
    });
    return hook;
  };
  /** The system may refuse (macOS without the Accessibility permission): then nothing is counted, time still is. */
  const attempt = (change: () => void) => {
    try {
      change();
    } catch (error) {
      log('counter.failed', { reason: reasonOf(error) });
    }
  };

  return {
    start: () => {
      if (running) return;
      attempt(() => {
        ready().start();
        running = true;
      });
    },
    stop: () => {
      if (!running) return;
      running = false;
      attempt(() => ready().stop());
    },
    take: () => {
      const counts = { keys, clicks };
      keys = 0;
      clicks = 0;
      return counts;
    },
  };
}
