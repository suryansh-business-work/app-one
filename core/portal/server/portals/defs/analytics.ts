import type { PortalDef } from '../types.ts';
import { options } from './options.ts';

/** Store downloads, Google Analytics 4 and the event tracking plan (standards/ANALYTICS.md). */
export const ANALYTICS_PORTAL: PortalDef = {
  id: 'analytics',
  name: 'Analytics',
  icon: 'analytics',
  tagline: 'Downloads, GA4, tracking plan',
  description: 'App Store and Google Play downloads, Google Analytics 4 and the tracking plan of every product event.',
  integrations: ['google-analytics'],
  modules: [
    {
      id: 'events', name: 'Tracking plan', singular: 'Event',
      description: 'Every product event, its properties, owner and purpose, per the analytics standard.',
      titleField: 'name', boardField: 'status', defaultSort: { field: 'name', dir: 'asc' }, customizable: true, unique: [['name']],
      fields: [
        { key: 'name', label: 'Event name', type: 'text', required: true, list: true, search: true, pattern: '^[a-z][a-z0-9]*(_[a-z0-9]+)+$', patternMessage: 'Use object_action in past tense, for example project_created' },
        { key: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'planned', list: true, filter: true, options: options('Planned', 'Implemented', 'Deprecated') },
        { key: 'platforms', label: 'Platforms', type: 'multiselect', required: true, list: true, filter: true, options: options('Web', 'Android', 'iOS', 'Server') },
        { key: 'kpi', label: 'Drives a KPI', type: 'boolean', defaultValue: false, list: true, filter: true, help: 'Shown on a dashboard; prefer server-side events.' },
        { key: 'owner', label: 'Owner', type: 'text', list: true, search: true },
        { key: 'properties', label: 'Properties', type: 'tags', help: 'camelCase names. Never personal data, tokens or free text.' },
        { key: 'purpose', label: 'Purpose', type: 'longtext', required: true, search: true, help: 'The question this event answers.' },
      ],
    },
  ],
  kpis: [
    { id: 'events', label: 'Events in plan', module: 'events', kind: 'count', where: [{ field: 'status', op: 'ne', value: 'deprecated' }], format: 'number', hint: 'Planned and implemented' },
    { id: 'implemented', label: 'Implemented', module: 'events', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'implemented' }], format: 'number', hint: 'Sending data', featured: true },
    { id: 'coverage', label: 'Plan coverage', module: 'events', kind: 'ratio', where: [{ field: 'status', op: 'eq', value: 'implemented' }], of: [{ field: 'status', op: 'in', value: ['planned', 'implemented'] }], format: 'percent', hint: 'Implemented ÷ (planned + implemented)', featured: true },
    { id: 'kpi-events', label: 'KPI events', module: 'events', kind: 'count', where: [{ field: 'kpi', op: 'eq', value: true }, { field: 'status', op: 'ne', value: 'deprecated' }], format: 'number', hint: 'Events behind dashboard numbers' },
  ],
  widgets: [
    { id: 'by-status', title: 'Events by status', module: 'events', kind: 'group', field: 'status', chart: 'bar', description: 'Progress of the tracking plan.' },
    { id: 'by-platform', title: 'Events by platform', module: 'events', kind: 'group', field: 'platforms', chart: 'bar', description: 'An event on several platforms counts once per platform.' },
  ],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'store', label: 'Store downloads', kind: 'store-analytics' },
    { id: 'events', label: 'Tracking plan', kind: 'module', module: 'events' },
    { id: 'integrations', label: 'Google Analytics', kind: 'integrations' },
    { id: 'settings', label: 'Settings', kind: 'settings' },
  ],
};
