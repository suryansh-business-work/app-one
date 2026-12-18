/** Files waiting to be sent: one goes at a time, each with its progress; a failed one can be tried again. */
import { errorMessage } from '@dashapp/platform-ui';
import { useCallback, useEffect, useRef, useState } from 'react';

export type Item<T> = { key: number; file: File; status: 'waiting' | 'sending' | 'done' | 'failed'; progress: number; problem?: string; result?: T };
export type SendOne<T> = (file: File, options: { onProgress: (done: number) => void; signal: AbortSignal }) => Promise<T>;

export function useQueue<T>(sendOne: SendOne<T>) {
  const [items, setItems] = useState<Item<T>[]>([]);
  const next = useRef(0);
  const how = useRef(sendOne);
  how.current = sendOne;
  /** The one being sent. */
  const running = useRef<{ key: number; stop: AbortController } | null>(null);

  const patch = useCallback((key: number, change: Partial<Item<T>>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i))), []);
  useEffect(() => {
    const item = items.find((i) => i.status === 'waiting');
    if (!item || running.current) return;
    const { key, file } = item;
    const stop = new AbortController();
    running.current = { key, stop };
    patch(key, { status: 'sending', progress: 0, problem: undefined });
    void how.current(file, { signal: stop.signal, onProgress: (progress) => patch(key, { progress }) })
      .then((result) => ({ status: 'done' as const, result }), (e: unknown) => ({ status: 'failed' as const, problem: errorMessage(e) }))
      .then((change) => {
        running.current = null;
        patch(key, change);
      });
  }, [items, patch]);

  const add = (files: Iterable<File>) => {
    const more = [...files].map((file): Item<T> => {
      next.current += 1;
      return { key: next.current, file, status: 'waiting', progress: 0 };
    });
    setItems((all) => [...all, ...more]);
  };
  const retry = (key: number) => patch(key, { status: 'waiting' });
  /** Takes a file off the list; one on its way is stopped. */
  const remove = (key: number) => {
    if (running.current?.key === key) running.current.stop.abort();
    setItems((all) => all.filter((i) => i.key !== key));
  };
  const clear = () => setItems((all) => all.filter((i) => i.status !== 'done'));
  return { items, add, retry, remove, clear };
}
