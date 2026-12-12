import type { Module, PortalDefinition, PortalRecord, Session } from '../types.ts';

export const deals: Module = {
  id: 'deals',
  name: 'Deals',
  singular: 'Deal',
  description: 'Opportunities in the pipeline.',
  titleField: 'name',
  boardField: 'stage',
  defaultSort: { field: 'updatedAt', dir: 'desc' },
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true, list: true, search: true },
    { key: 'stage', label: 'Stage', type: 'select', required: true, list: true, filter: true, defaultValue: 'new', options: [{ value: 'new', label: 'New' }, { value: 'won', label: 'Won' }] },
    { key: 'value', label: 'Value', type: 'currency', currency: 'USD', list: true },
    { key: 'hot', label: 'Hot', type: 'boolean', filter: true },
  ],
};

export const definition: PortalDefinition = {
  id: 'crm',
  name: 'CRM',
  description: 'Leads, deals and contacts.',
  modules: [deals],
  kpis: [{ id: 'open', label: 'Open deals', module: 'deals', kind: 'count', format: 'number', hint: 'Not won yet', featured: true }],
  widgets: [],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'deals', label: 'Deals', kind: 'module', module: 'deals' },
  ],
};

export const session: Session = {
  user: { email: 'asha@acme.com', name: 'Asha Rao', admin: false },
  portal: { id: 'crm', name: 'CRM' },
  orgs: [
    { slug: 'acme', name: 'Acme Corp', logo: null, role: 'admin', portals: ['crm', 'hr'] },
    { slug: 'globex', name: 'Globex', logo: '/api/orgs/globex/logo?v=1', role: 'member', portals: ['crm'] },
    { slug: 'initech', name: 'Initech', logo: null, role: 'member', portals: ['crm'] },
  ],
  apps: [
    { id: 'crm', name: 'CRM', group: 'growth', summary: 'Sales', url: 'https://crm.dashapp.cloud' },
    { id: 'hr', name: 'HR', group: 'people', summary: 'People', url: 'https://hr.dashapp.cloud' },
    { id: 'finance', name: 'Finance', group: 'operations', summary: 'Money', url: 'https://finance.dashapp.cloud' },
  ],
  superadmin: { name: 'Super-admin', url: 'https://app.dashapp.cloud/' },
  website: 'https://dashapp.cloud/',
  logout: 'https://app.dashapp.cloud/logout',
};

export function record(values: PortalRecord['values'], extra: Partial<PortalRecord> = {}): PortalRecord {
  return {
    id: 'r1', values, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z',
    createdBy: 'asha@acme.com', updatedBy: 'asha@acme.com', version: 1, deletedAt: null, source: null, ...extra,
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
