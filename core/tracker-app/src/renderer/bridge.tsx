import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Answer, Bridge, Command, Failure, Payload } from '../shared/commands.ts';
import type { Snapshot } from '../shared/state.ts';
import { t } from '../shared/texts.ts';

declare global {
  interface Window {
    dashapp: Bridge;
  }
}

/** A command that failed, with a sentence for the person. */
export class CallError extends Error {
  readonly fields: Record<string, string>;
  readonly code: string;

  constructor({ code, message, fields }: Failure) {
    super(message);
    this.name = 'CallError';
    this.code = code;
    this.fields = fields;
  }
}

/** The sentence of any failure. */
export const messageOf = (error: unknown): string => (error instanceof CallError ? error.message : t('error.unknown'));

export type Call = <C extends Command>(command: C, ...payload: Payload<C> extends undefined ? [] : [Payload<C>]) => Promise<Answer<C>>;

const CallContext = createContext<Call | null>(null);
const StateContext = createContext<Snapshot | null>(null);

/** Gives everything below it the state of the app and the way to ask for something. */
export function BridgeProvider({ bridge, children }: Readonly<{ bridge: Bridge; children: ReactNode }>) {
  const [state, setState] = useState<Snapshot | null>(null);
  const call = useMemo(() => (async (command: Command, payload?: unknown) => {
    const reply = await bridge.call(command, payload);
    if (!reply.ok) throw new CallError(reply.error);
    return reply.value;
  }) as Call, [bridge]);

  useEffect(() => {
    const stop = bridge.onState(setState);
    call('state').then(setState, () => {});
    return stop;
  }, [bridge, call]);

  return <CallContext value={call}><StateContext value={state}>{children}</StateContext></CallContext>;
}

/** The state, or null before the first one arrived. */
export const useMaybeApp = (): Snapshot | null => use(StateContext);
export const useApp = (): Snapshot => use(StateContext)!;
export const useCall = (): Call => use(CallContext)!;

export type Action = { busy: boolean; error: string | null; run: (work: () => Promise<unknown>) => Promise<boolean>; clear: () => void };

/** Something the person started: busy until it is done, and a sentence when it failed. `run` says whether it worked. */
export function useAction(): Action {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: useCallback(() => setError(null), []) };
}

export type Loaded<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void };

/**
 * Loads something for a page, and again when `load` or `version` changes or `reload` is called. What is there stays until
 * the new answer comes, unless `load` changed: then it belongs to something else. An answer that comes too late is dropped.
 */
export function useLoad<T>(load: () => Promise<T>, version = 0): Loaded<T> {
  const [turn, setTurn] = useState(0);
  const request = useMemo(() => ({ load, version, turn }), [load, version, turn]);
  const [{ answered, data, error }, setState] = useState<{ answered: typeof request | null; data: T | null; error: string | null }>({ answered: null, data: null, error: null });
  useEffect(() => {
    let current = true;
    request.load().then(
      (value) => current && setState({ answered: request, data: value, error: null }),
      (failure: unknown) => current && setState((before) => ({ answered: request, data: before.answered?.load === request.load ? before.data : null, error: messageOf(failure) })),
    );
    return () => {
      current = false;
    };
  }, [request]);
  const loading = answered !== request;
  return { data: answered?.load === load ? data : null, error: loading ? null : error, loading, reload: useCallback(() => setTurn((n) => n + 1), []) };
}
