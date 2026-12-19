import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** `value`, once it has stopped changing for `ms` milliseconds. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** One query parameter of the page's address, as state (`?ticket=<id>`): what is open can be shared as a link. */
export function useParam(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback((next: string | null) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next === null) copy.delete(name);
      else copy.set(name, next);
      return copy;
    });
  }, [name, setParams]);
  return [params.get(name), set];
}
