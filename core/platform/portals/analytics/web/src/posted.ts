import { errorMessage, request } from '@dashapp/platform-ui';
import { useCallback, useEffect, useState } from 'react';
import type { ApiState } from './Shared.tsx';

/** A read that needs a body, as `useApi` does for a path: it runs again when the path or the body changes. */
export function usePosted<T>(path: string, body: unknown): ApiState<T> {
  const key = JSON.stringify(body);
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState((now) => ({ ...now, loading: true }));
    request<T>(path, { method: 'POST', body: JSON.parse(key), signal: controller.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState((now) => ({ ...now, error: new Error(errorMessage(error)), loading: false }));
      });
    return () => controller.abort();
  }, [path, key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}
