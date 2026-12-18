/** Sessions, paths and sample answers of the Tech API for the page tests. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import { sessionAs } from '@dashapp/platform-ui/testing';
import { vi } from 'vitest';
import portal from '../../portal.json';

export const definition = portal as PortalDefinition;
export const owner = sessionAs('tech', 'owner', 'olga@acme.com');
export const member = sessionAs('tech', 'member', 'dev@acme.com');
export const TECH = '/api/o/acme/tech';
export const M = '/api/o/acme/m';
export const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 };
export const options = (session = owner) => ({ session, definition });

/** A clipboard that remembers what was copied. */
export function clipboard() {
  const write = vi.fn((_text: string) => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
  return write;
}
