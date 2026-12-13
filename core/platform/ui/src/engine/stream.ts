import { useEffect, useRef, useState } from 'react';
import { orgApi } from '../api.ts';
import { useOrgSlug } from './org.ts';

/**
 * Live push from the engine (core/platform/README.md, "Live push"):
 *
 *   GET /api/o/:org/live   → text/event-stream, same-origin cookie auth (429 past 8 streams per person)
 *   event: ready     data: { org, at }                       first, once
 *   event: job       data: Job (see jobs.ts), with mine and canCancel for the receiver
 *   event: record    data: { module, id, action: "created" | "updated" | "deleted" | "restored", version, by }
 *   event: resync    data: {}                                 the stream fell behind: reload what the page shows
 *   event: <portal>.<name>                                    an extension's own (crm.call …)
 *
 * Every component that listens to the same URL shares one EventSource (browsers allow only a few connections per
 * host), opened with the first listener and closed with the last. Events sent while a stream was away are not
 * replayed, so `onResync` runs on a `resync` event and after every reconnect.
 */
export const streamPath = (org: string) => `${orgApi(org)}/live`;

/** A `record` event: something changed in a module (refetch it through the API). */
export type RecordEvent = { module: string; id: string; action: 'created' | 'updated' | 'deleted' | 'restored'; version: number; by: string };

export type StreamStatus = 'connecting' | 'open' | 'closed' | 'unsupported';
type Handler = (data: unknown, event: MessageEvent) => void;

type Channel = {
  source: EventSource;
  handlers: Map<string, Set<Handler>>;
  listeners: Map<string, (event: MessageEvent) => void>;
  statusListeners: Set<(status: StreamStatus) => void>;
  status: StreamStatus;
};

const channels = new Map<string, Channel>();

const parse = (event: MessageEvent): unknown => {
  try {
    return typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
  } catch {
    return event.data;
  }
};

function channelFor(url: string): Channel | null {
  if (typeof EventSource === 'undefined') return null;
  const existing = channels.get(url);
  if (existing) return existing;
  const source = new EventSource(url, { withCredentials: true });
  const channel: Channel = { source, handlers: new Map(), listeners: new Map(), statusListeners: new Set(), status: 'connecting' };
  const setStatus = (status: StreamStatus) => {
    channel.status = status;
    channel.statusListeners.forEach((listener) => listener(status));
  };
  source.onopen = () => setStatus('open');
  // EventSource reconnects by itself; CLOSED means it gave up (a 401 or 404 on the stream).
  source.onerror = () => setStatus(source.readyState === EventSource.CLOSED ? 'closed' : 'connecting');
  channels.set(url, channel);
  return channel;
}

function release(url: string, channel: Channel): void {
  const busy = [...channel.handlers.values()].some((set) => set.size > 0) || channel.statusListeners.size > 0;
  if (busy) return;
  channel.source.close();
  channels.delete(url);
}

/** Listens to `event` on the stream at `url`; returns the unsubscribe. Shared connection per URL. */
export function subscribeStream(url: string, event: string, handler: Handler): () => void {
  const channel = channelFor(url);
  if (!channel) return () => {};
  let set = channel.handlers.get(event);
  if (!set) {
    const created = new Set<Handler>();
    set = created;
    channel.handlers.set(event, created);
    const forward = (message: MessageEvent) => {
      const data = parse(message);
      created.forEach((h) => h(data, message));
    };
    channel.listeners.set(event, forward);
    channel.source.addEventListener(event, forward as EventListener);
  }
  set.add(handler);
  return () => {
    set.delete(handler);
    if (set.size === 0) {
      channel.source.removeEventListener(event, channel.listeners.get(event)! as EventListener);
      channel.listeners.delete(event);
      channel.handlers.delete(event);
    }
    release(url, channel);
  };
}

/**
 * Calls `handlers[name](data)` for each named event on the stream at `url` (null = not listening), and reports the
 * connection's status. `onResync` runs on a `resync` event and when the stream reconnects (events sent while it was
 * away are lost): reload what the page shows. The latest callbacks are always used, so they need not be memoised.
 */
export function useEventStream(url: string | null, handlers: Record<string, (data: unknown) => void>, onResync?: () => void): StreamStatus {
  const latest = useRef(handlers);
  latest.current = handlers;
  const resync = useRef(onResync);
  resync.current = onResync;
  const names = Object.keys(handlers).sort().join(',');
  const [status, setStatus] = useState<StreamStatus>(typeof EventSource === 'undefined' ? 'unsupported' : 'connecting');

  useEffect(() => {
    if (!url) return undefined;
    const channel = channelFor(url);
    if (!channel) {
      setStatus('unsupported');
      return undefined;
    }
    setStatus(channel.status);
    let wasOpen = channel.status === 'open';
    const onStatus = (next: StreamStatus) => {
      setStatus(next);
      if (next !== 'open') return;
      if (wasOpen) resync.current?.();
      wasOpen = true;
    };
    channel.statusListeners.add(onStatus);
    const offs = names.split(',').filter(Boolean).map((name) => subscribeStream(url, name, (data) => latest.current[name]?.(data)));
    offs.push(subscribeStream(url, 'resync', () => resync.current?.()));
    return () => {
      offs.forEach((off) => off());
      channel.statusListeners.delete(onStatus);
      release(url, channel);
    };
  }, [url, names]);

  return status;
}

/** `useEventStream` on the open organization's live stream (`/api/o/:org/live`). */
export function useOrgStream(handlers: Record<string, (data: unknown) => void>, options: { org?: string; enabled?: boolean; onResync?: () => void } = {}): StreamStatus {
  const org = useOrgSlug(options.org);
  return useEventStream(org && options.enabled !== false ? streamPath(org) : null, handlers, options.onResync);
}
