/** Sample answers of the Logs API for the page tests. */
import type { PortalDefinition, PortalRecord } from '@dashapp/platform-ui';
import { sessionAs } from '@dashapp/platform-ui/testing';
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import portal from '../../portal.json';

export const definition = portal as PortalDefinition;
export const asMember = { definition, session: sessionAs('logs', 'member') };
export const asOwner = { definition, session: sessionAs('logs', 'owner') };
export const API = '/api/o/acme';
export const SEARCH = (module: string) => `POST ${API}/logs/${module}/search`;
export const COUNTED = '2026-12-12T10:00:00.000Z';

/** One page of a search. */
export const found = (items: PortalRecord[], more: object = {}) => ({ items, total: items.length, page: 1, pageSize: 25, at: COUNTED, ...more });

/** The body a search was asked with. */
export const asked = (call?: { body: unknown }) => call!.body as { q: string; filters: Array<Record<string, unknown>>; page: number; pageSize: number };

/** Stands in for the organization's live events; the answer says one to every page listening. */
export function liveEvents() {
  const heard = new Map<string, (event: MessageEvent) => void>();
  class Events {
    readyState = 1;
    onopen = null;
    onerror = null;
    addEventListener = (name: string, hear: (event: MessageEvent) => void) => void heard.set(name, hear);
    removeEventListener = (name: string) => void heard.delete(name);
    close() { heard.clear(); }
  }
  vi.stubGlobal('EventSource', Events);
  return (name: string, data: unknown) => act(() => heard.get(name)!(new MessageEvent(name, { data: JSON.stringify(data) })));
}
