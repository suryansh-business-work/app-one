import type { PortalDef } from '../types.ts';
import { ENVIRONMENT_OPTIONS, options } from './options.ts';

/** Environment variables, Cloudflare, DNS, an infrastructure inventory and the app's portal databases. */
export const TECH_PORTAL: PortalDef = {
  id: 'tech',
  name: 'Tech',
  icon: 'tech',
  tagline: 'Env, Cloudflare and DNS',
  description: 'Environment variables, Cloudflare, DNS records, infrastructure and the databases behind every portal.',
  integrations: ['cloudflare', 'dns', 'mongodb', 'ssh'],
  modules: [
    {
      id: 'variables', name: 'Variables', singular: 'Variable',
      description: 'Custom environment variables. They are added to server/.env files and GitHub environments with the integration values.',
      titleField: 'name', defaultSort: { field: 'name', dir: 'asc' }, customizable: false, unique: [['name', 'environment']],
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, list: true, search: true, pattern: '^[A-Z][A-Z0-9_]{1,63}$', patternMessage: 'Use upper snake case, for example FEATURE_SIGNUP_ENABLED' },
        { key: 'environment', label: 'Environment', type: 'select', required: true, defaultValue: 'all', list: true, filter: true, options: ENVIRONMENT_OPTIONS, help: 'A staging or production value replaces the "all environments" value.' },
        { key: 'value', label: 'Value', type: 'secret', required: true, list: true, help: 'Stored encrypted. Only a hint is shown again.' },
        { key: 'sensitive', label: 'Sensitive', type: 'boolean', defaultValue: true, list: true, filter: true, help: 'On: GitHub environment secret. Off: GitHub environment variable, shown in Environments.' },
        { key: 'description', label: 'Description', type: 'longtext', search: true },
      ],
    },
    {
      id: 'services', name: 'Infrastructure', singular: 'Service', description: 'Servers, databases, storage and other services this app runs on.',
      titleField: 'name', boardField: 'status', defaultSort: { field: 'name', dir: 'asc' }, customizable: true,
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, list: true, search: true },
        { key: 'kind', label: 'Kind', type: 'select', required: true, list: true, filter: true, options: options('Server', 'Database', 'Storage', 'CDN', 'Queue', 'Email', 'Other') },
        { key: 'environment', label: 'Environment', type: 'select', required: true, defaultValue: 'production', list: true, filter: true, options: ENVIRONMENT_OPTIONS },
        { key: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'healthy', list: true, filter: true, options: options('Healthy', 'Degraded', 'Down', 'Retired') },
        { key: 'provider', label: 'Provider', type: 'text', list: true, search: true },
        { key: 'host', label: 'Host or IP', type: 'text', search: true },
        { key: 'region', label: 'Region', type: 'text' },
        { key: 'url', label: 'Console URL', type: 'url' },
        { key: 'notes', label: 'Notes', type: 'longtext', search: true },
      ],
    },
  ],
  kpis: [
    { id: 'variables', label: 'Custom variables', module: 'variables', kind: 'count', format: 'number', hint: 'Added to every .env and GitHub sync', featured: true },
    { id: 'sensitive', label: 'Sensitive', module: 'variables', kind: 'count', where: [{ field: 'sensitive', op: 'eq', value: true }], format: 'number', hint: 'Synced as GitHub secrets' },
    { id: 'services', label: 'Services', module: 'services', kind: 'count', where: [{ field: 'status', op: 'ne', value: 'retired' }], format: 'number', hint: 'Active infrastructure' },
    { id: 'down', label: 'Down or degraded', module: 'services', kind: 'count', where: [{ field: 'status', op: 'in', value: ['down', 'degraded'] }], format: 'number', hint: 'Services that need attention', featured: true },
  ],
  widgets: [
    { id: 'variables-by-env', title: 'Variables by environment', module: 'variables', kind: 'group', field: 'environment', chart: 'bar', description: 'Custom variables per environment.' },
    { id: 'services-by-status', title: 'Services by status', module: 'services', kind: 'group', field: 'status', chart: 'doughnut', description: 'Health of the infrastructure inventory.' },
    { id: 'services-by-kind', title: 'Services by kind', module: 'services', kind: 'group', field: 'kind', chart: 'bar', description: 'What the app runs on.' },
  ],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'environment', label: 'Environments', kind: 'environment', description: 'What each environment receives from integrations and custom variables.' },
    { id: 'variables', label: 'Variables', kind: 'module', module: 'variables' },
    { id: 'integrations', label: 'Integrations', kind: 'integrations' },
    { id: 'dns', label: 'DNS records', kind: 'dns' },
    { id: 'services', label: 'Infrastructure', kind: 'module', module: 'services' },
    { id: 'databases', label: 'Databases', kind: 'databases', description: 'Each portal of this app keeps its records in its own MongoDB database.' },
    { id: 'settings', label: 'Settings', kind: 'settings' },
  ],
};
