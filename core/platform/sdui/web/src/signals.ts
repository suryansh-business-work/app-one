/**
 * Signals: named values a screen reads and writes (form fields, tabs, busy flags, errors), and event signals the
 * server pushes. Components subscribe to exactly the names they read, through `useSignal`.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { Json } from './schema.ts';

type Listener = () => void;

export class SignalStore {
  private values = new Map<string, Json>();
  private listeners = new Map<string, Set<Listener>>();
  private any = new Set<Listener>();

  constructor(initial: Record<string, Json> = {}) {
    for (const [k, v] of Object.entries(initial)) this.values.set(k, v);
  }

  get(name: string): Json {
    return this.values.has(name) ? (this.values.get(name) as Json) : null;
  }

  has(name: string): boolean {
    return this.values.has(name);
  }

  set(name: string, value: Json): void {
    if (Object.is(this.values.get(name), value) && this.values.has(name)) return;
    this.values.set(name, value);
    this.listeners.get(name)?.forEach((l) => l());
    this.any.forEach((l) => l());
  }

  /** Seeds names that are not set yet (keeps what the person already typed when a screen reloads). */
  seed(initial: Record<string, Json>, keep: boolean): void {
    for (const [k, v] of Object.entries(initial)) {
      if (!keep || !this.values.has(k)) this.set(k, v);
    }
  }

  names(): string[] {
    return [...this.values.keys()];
  }

  snapshot(): Record<string, Json> {
    return Object.fromEntries(this.values);
  }

  watch(names: string[] | '*', listener: Listener): () => void {
    if (names === '*') {
      this.any.add(listener);
      return () => this.any.delete(listener);
    }
    for (const n of names) {
      let set = this.listeners.get(n);
      if (!set) this.listeners.set(n, (set = new Set()));
      set.add(listener);
    }
    return () => names.forEach((n) => this.listeners.get(n)?.delete(listener));
  }
}

/** Reads a signal and re-renders when it changes. */
export function useSignal(store: SignalStore, name: string | undefined): Json {
  const subscribe = useCallback((l: Listener) => (name ? store.watch([name], l) : () => {}), [store, name]);
  return useSyncExternalStore(subscribe, () => (name ? store.get(name) : null));
}

/** A value of several signals as one key, so effects re-run when any of them changes. */
export function useSignals(store: SignalStore, names: string[]): string {
  const key = names.join('\u0000');
  const subscribe = useCallback((l: Listener) => store.watch(key ? key.split('\u0000') : [], l), [store, key]);
  return useSyncExternalStore(subscribe, () => JSON.stringify(names.map((n) => store.get(n))));
}

export const truthy = (v: Json | undefined): boolean => {
  if (v === null || v === undefined || v === false || v === 0 || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
};

export const isBlank = (v: Json | undefined): boolean =>
  v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && v !== null && Object.keys(v).length === 0);

export const asText = (v: Json | undefined): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Does the event signal `name` match a handler key: exact, a family (`ticket.*`) or everything (`*`). */
export function matches(key: string, name: string): boolean {
  if (key === '*' || key === name) return true;
  return key.endsWith('.*') && name.startsWith(key.slice(0, -1));
}

type BusListener = (name: string, data: Json) => void;

/** Event signals (from the server feed or an `emit` action) fanned out to whoever listens. */
export class SignalBus {
  private listeners = new Set<BusListener>();

  emit(name: string, data: Json = null): void {
    this.listeners.forEach((l) => l(name, data));
  }

  on(keys: string[], listener: BusListener): () => void {
    const l: BusListener = (name, data) => {
      if (keys.some((k) => matches(k, name))) listener(name, data);
    };
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
