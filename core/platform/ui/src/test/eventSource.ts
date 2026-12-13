import { vi } from 'vitest';

/** A stand-in for the browser's EventSource (jsdom has none): tests open, fail and send events by hand. */
export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static all: FakeEventSource[] = [];
  readyState = 0;
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly url: string;
  readonly init?: EventSourceInit;
  constructor(url: string, init?: EventSourceInit) {
    super();
    this.url = url;
    this.init = init;
    FakeEventSource.all.push(this);
  }
  close() { this.closed = true; this.readyState = 2; }
  open() { this.readyState = 1; this.onopen?.(); }
  fail(closed: boolean) { this.readyState = closed ? 2 : 0; this.onerror?.(); }
  send(event: string, data: unknown) { this.dispatchEvent(new MessageEvent(event, { data: typeof data === 'string' ? data : JSON.stringify(data) })); }
}

/** Puts `FakeEventSource` in place of EventSource for one test (setup unstubs globals after each). */
export function stubEventSource() {
  FakeEventSource.all = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  return FakeEventSource;
}
