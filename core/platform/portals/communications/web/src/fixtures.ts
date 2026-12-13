/** What the Communications page tests share: the real definition, a member of Acme, and empty lists. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import { sessionAs } from '@dashapp/platform-ui/testing';
import portal from '../../portal.json';

export const definition = portal as PortalDefinition;
export const member = sessionAs('communications', 'member', 'ravi@acme.com');
export const API = '/api/o/acme';
export const M = `${API}/m`;
export const page = (items: unknown[] = []) => ({ items, total: items.length, page: 1, pageSize: 100 });
export const forbidden = { status: 403, body: { error: 'You do not have access to this organization in this portal.' } };
