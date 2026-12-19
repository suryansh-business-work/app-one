/** Undo and redo for the org chart, with Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z. Every step writes to the server. */
import { errorMessage } from '@dashapp/platform-ui';
import { useEffect, useRef, useState } from 'react';

export type Step = { label: string; undo: () => Promise<unknown>; redo: () => Promise<unknown> };
type Way = 'undo' | 'redo';

/** How many steps can be taken back. */
export const STEPS_MAX = 100;
/** Where the keys belong to the page itself: someone types there, or a dialog is open. */
const BUSY = 'input, textarea, [contenteditable="true"], [role="dialog"]';

function wayOf(e: KeyboardEvent): Way | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'y') return 'redo';
  if (key !== 'z') return null;
  return e.shiftKey ? 'redo' : 'undo';
}

/** `reload` runs after every step, also one that stopped half way. */
export function useHistory(reload: () => void) {
  const [steps, setSteps] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const push = (step: Step) => {
    setProblem(null);
    setSteps(({ past }) => ({ past: [...past, step].slice(-STEPS_MAX), future: [] }));
  };
  const go = async (way: Way) => {
    const step = (way === 'undo' ? steps.past : steps.future).at(-1);
    if (!step || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await step[way]();
      setSteps(({ past, future }) => (way === 'undo' ? { past: past.slice(0, -1), future: [...future, step] } : { past: [...past, step], future: future.slice(0, -1) }));
    } catch (e) {
      setProblem(errorMessage(e));
    }
    setBusy(false);
    reload();
  };

  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const way = wayOf(e);
      if (!way || (e.target instanceof Element && e.target.closest(BUSY))) return;
      e.preventDefault();
      void latest.current(way);
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  return { push, go, busy, problem, setProblem, undoes: steps.past.at(-1)?.label, redoes: steps.future.at(-1)?.label };
}
