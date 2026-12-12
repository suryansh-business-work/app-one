import type { Filter, PortalDef } from '../types.ts';
import { options } from './options.ts';

const OPEN: Filter = { field: 'stage', op: 'nin', value: ['won', 'lost'] };

/** Lead management: capture, qualify and convert leads through a pipeline. */
export const CRM_PORTAL: PortalDef = {
  id: 'crm',
  name: 'CRM',
  icon: 'crm',
  tagline: 'Lead management',
  description: 'Capture leads, move them through the pipeline and never miss a follow-up.',
  integrations: [],
  modules: [
    {
      id: 'leads', name: 'Leads', singular: 'Lead', description: 'People and companies interested in this app.',
      titleField: 'name', boardField: 'stage', defaultSort: { field: 'createdAt', dir: 'desc' }, customizable: true,
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, list: true, search: true },
        { key: 'company', label: 'Company', type: 'text', list: true, search: true },
        { key: 'email', label: 'Email', type: 'email', search: true },
        { key: 'phone', label: 'Phone', type: 'phone', search: true },
        { key: 'stage', label: 'Stage', type: 'select', required: true, defaultValue: 'new', list: true, filter: true, options: options('New', 'Contacted', 'Qualified', 'Proposal', 'Won', 'Lost') },
        { key: 'source', label: 'Source', type: 'select', list: true, filter: true, options: options('Website', 'Referral', 'Social', 'Ads', 'Event', 'Outbound', 'Other') },
        { key: 'value', label: 'Deal value', type: 'currency', currency: 'INR', list: true, help: 'Expected revenue if the lead converts.' },
        { key: 'owner', label: 'Owner', type: 'text', list: true, search: true, help: 'Who follows up with this lead.' },
        { key: 'nextFollowUp', label: 'Next follow-up', type: 'date', list: true },
        { key: 'tags', label: 'Tags', type: 'tags' },
        { key: 'notes', label: 'Notes', type: 'longtext', search: true },
      ],
    },
  ],
  kpis: [
    { id: 'leads', label: 'Leads', module: 'leads', kind: 'count', format: 'number', hint: 'All leads in the CRM', featured: true },
    { id: 'pipeline', label: 'Open pipeline', module: 'leads', kind: 'sum', field: 'value', where: [OPEN], format: 'currency', hint: 'Deal value of leads not won or lost', featured: true },
    { id: 'won', label: 'Won value', module: 'leads', kind: 'sum', field: 'value', where: [{ field: 'stage', op: 'eq', value: 'won' }], format: 'currency', hint: 'Deal value of won leads' },
    { id: 'conversion', label: 'Conversion rate', module: 'leads', kind: 'ratio', where: [{ field: 'stage', op: 'eq', value: 'won' }], of: [{ field: 'stage', op: 'in', value: ['won', 'lost'] }], format: 'percent', hint: 'Won ÷ (won + lost)', featured: true },
    { id: 'due', label: 'Follow-ups due', module: 'leads', kind: 'count', where: [OPEN, { field: 'nextFollowUp', op: 'lte', value: '$today' }], format: 'number', hint: 'Open leads with a follow-up today or earlier' },
  ],
  widgets: [
    { id: 'by-stage', title: 'Leads by stage', module: 'leads', kind: 'group', field: 'stage', chart: 'bar', description: 'How many leads sit in each pipeline stage.', featured: true },
    { id: 'value-by-stage', title: 'Deal value by stage', module: 'leads', kind: 'group', field: 'stage', sumField: 'value', chart: 'bar', description: 'Expected revenue in each stage.' },
    { id: 'by-source', title: 'Leads by source', module: 'leads', kind: 'group', field: 'source', chart: 'bar', description: 'Where leads come from.' },
    { id: 'new-leads', title: 'New leads per day', module: 'leads', kind: 'trend', field: 'createdAt', chart: 'line', description: 'Leads added each day.' },
  ],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'leads', label: 'Leads', kind: 'module', module: 'leads' },
    { id: 'settings', label: 'Settings', kind: 'settings' },
  ],
};
