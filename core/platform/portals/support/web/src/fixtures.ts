/** Sample answers of the Support API for the page tests. */
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import type { PortalRecord } from '@dashapp/platform-ui';
import type { SupportSettings, TicketDetail } from './api.ts';
import type { PortalDefinition } from '@dashapp/platform-ui';
import portal from '../../portal.json';

/** The portal's own definition: the choices its pages read (`useChoices`). */
export const definition = portal as unknown as PortalDefinition;

export const agent = sessionAs('support', 'member', 'agent@acme.com');
export const owner = sessionAs('support', 'owner', 'owner@acme.com');
export const API = '/api/o/acme/support';
export const M = (module: string) => `/api/o/acme/m/${module}`;
export const page = (items: PortalRecord[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

export const ticket = record(
  { ticketNo: 'ST-ABC123', subject: 'Refund not received', customer: 'Asha', email: 'asha@example.com', channel: 'email', category: 'billing', priority: 'high', status: 'open', lastMessageAt: '2026-12-10T10:00:00Z' },
  { id: 't1', version: 2 },
);

export function ticketAnswer(over: Partial<TicketDetail> = {}, values: Record<string, unknown> = {}): TicketDetail {
  return {
    ticket: { ...ticket, values: { ...ticket.values, ...values } },
    ticketNo: 'ST-ABC123',
    replies: [
      record({ ticket: 't1', author: 'Asha', role: 'customer', body: 'I was charged twice.' }, { id: 'r1' }),
      record({ ticket: 't1', author: 'agent@acme.com', role: 'note', body: 'Checked the ledger.' }, { id: 'r2' }),
    ],
    sla: { state: 'on-track', dueAt: '2026-12-10T14:00:00Z', firstResponseAt: null, hours: 4 },
    reopen: { days: 3, deadline: null, expired: false },
    ...over,
  };
}

export const settings: SupportSettings = {
  sla: { urgent: 1, high: 4, medium: 24, low: 72 },
  reopenDays: 3,
  utcOffsetMinutes: 330,
  problem: {
    categories: [
      { key: 'BUG', label: 'Bug', active: true, sortOrder: 0 },
      { key: 'IDEA', label: 'Idea', active: true, sortOrder: 1 },
      { key: 'OLD', label: 'Old', active: false, sortOrder: 2 },
    ],
    question: "What's going on?",
    hint: 'At least 10 characters.',
    minLength: 10,
    screenshots: true,
    maxScreenshots: 5,
  },
  learning: {
    maxVideoMb: 100, formats: ['mp4', 'mov', 'webm', 'm4v'], minSeconds: 0, maxSeconds: 900, vertical: false, thumbnail: false,
    description: false, comments: true, share: true, download: false, save: true, rating: true, insights: true,
  },
  canEdit: false,
};
