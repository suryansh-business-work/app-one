/** Samples the page tests share. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import portal from '../../portal.json';
import type { Chat, Home, Message, Source } from './api.ts';

export const definition = portal as PortalDefinition;
export const API = '/api/o/acme/intel';
export const AT = Date.UTC(2026, 11, 18, 9, 30);

export const source = (n: number, more: Partial<Source> = {}): Source => ({
  n, cited: true, id: `acme/crm/deals/d${n}`, portal: 'crm', portalName: 'CRM', module: 'deals', kind: 'Deal', record: `d${n}`,
  title: `Deal ${n}`, snippet: `Stage: won ${n}`, at: AT, flagged: false, ...more,
});

export const message = (id: string, more: Partial<Message> = {}): Message => ({
  id, chat: 'c1', question: `Question ${id}`, depth: 'quick', portals: [], status: 'answered', hidden: '',
  claims: [{ text: `Claim of ${id}.`, refs: [1] }], followUps: [], sources: [source(1)], dropped: 0, leftOut: 0,
  model: 'gpt-x', tokens: 120, seconds: 3, errorKind: '', error: '', files: [], askedAt: AT, saved: false, rating: '', ...more,
});

export const chat = (id: string, more: Partial<Chat> = {}): Chat => ({ id, title: `Chat ${id}`, pinned: false, archived: false, createdAt: AT, updatedAt: AT, ...more });

export const home = (more: Partial<Home> = {}): Home => ({
  assistantName: 'Intel', depth: 'quick', suggestions: ['Which deals are open?'], ai: { state: 'ok', message: 'gpt-x', at: AT },
  integrationsUrl: 'https://integrations.example.com', sources: [{ id: 'crm', name: 'CRM', records: 12 }, { id: 'hr', name: 'HR', records: 0 }],
  records: 12, manager: true, mayAsk: true, mayPublish: true, leftToday: null, ...more,
});

export const knownRecord = (more: Record<string, unknown> = {}) => ({
  id: 'acme/crm/deals/d1', portal: 'crm', portalName: 'CRM', module: 'deals', kind: 'Deal', record: 'd1', title: 'Deal 1', at: AT, flagged: false,
  url: 'https://crm.example.com/o/acme/deals', fields: [{ label: 'Stage', text: 'Won' }], ...more,
});
export const RECORD = `GET ${API}/records/crm/deals/d1`;

/** Every toast from here on (they show one after another, so waiting for each on the page takes seconds). */
export function toasts(): string[] {
  const said: string[] = [];
  window.addEventListener('dashapp:notify', (event) => said.push((event as CustomEvent<{ message: string }>).detail.message));
  return said;
}
