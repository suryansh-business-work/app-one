import type { PortalDef } from '../types.ts';
import { options } from './options.ts';

/** Email, SMS, WhatsApp and maps, with the message templates each channel needs approved. */
export const COMMUNICATION_PORTAL: PortalDef = {
  id: 'communication',
  name: 'Communication',
  icon: 'communication',
  tagline: 'Email, SMS, WhatsApp, Maps',
  description: 'Postal email, MSG91 SMS and OTP, AiSensy WhatsApp and Google Maps, with every message template in one place.',
  integrations: ['postal', 'msg91', 'aisensy', 'google-maps'],
  modules: [
    {
      id: 'templates', name: 'Templates', singular: 'Template',
      description: 'Email, SMS (DLT) and WhatsApp templates and their approval status.',
      titleField: 'name', boardField: 'status', defaultSort: { field: 'updatedAt', dir: 'desc' }, customizable: true, unique: [['name', 'channel']],
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, list: true, search: true, pattern: '^[a-z0-9][a-z0-9_-]{1,63}$', patternMessage: 'Use lowercase letters, numbers, hyphens or underscores, for example otp_login' },
        { key: 'channel', label: 'Channel', type: 'select', required: true, list: true, filter: true, options: [{ value: 'email', label: 'Email (Postal)' }, { value: 'sms', label: 'SMS (MSG91)' }, { value: 'whatsapp', label: 'WhatsApp (AiSensy)' }] },
        { key: 'purpose', label: 'Purpose', type: 'select', required: true, defaultValue: 'transactional', list: true, filter: true, options: options('OTP', 'Transactional', 'Marketing', 'Alert') },
        { key: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'draft', list: true, filter: true, options: options('Draft', 'Submitted', 'Approved', 'Rejected') },
        { key: 'providerTemplateId', label: 'Provider template ID', type: 'text', list: true, search: true, help: 'MSG91 template ID, AiSensy campaign name or Postal template.' },
        { key: 'dltTemplateId', label: 'DLT template ID', type: 'text', pattern: String.raw`^\d{10,25}$`, patternMessage: 'DLT template IDs are 10–25 digits', help: 'Required for SMS to Indian numbers.' },
        { key: 'subject', label: 'Email subject', type: 'text' },
        { key: 'body', label: 'Message', type: 'longtext', required: true, search: true, help: 'Use {{name}} style placeholders.' },
        { key: 'placeholders', label: 'Placeholders', type: 'tags' },
      ],
    },
  ],
  kpis: [
    { id: 'templates', label: 'Templates', module: 'templates', kind: 'count', format: 'number', hint: 'All channels' },
    { id: 'approved', label: 'Approved', module: 'templates', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'approved' }], format: 'number', hint: 'Ready to send', featured: true },
    { id: 'pending', label: 'Awaiting approval', module: 'templates', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'submitted' }], format: 'number', hint: 'Submitted to DLT or WhatsApp', featured: true },
    { id: 'rejected', label: 'Rejected', module: 'templates', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'rejected' }], format: 'number', hint: 'Need changes' },
  ],
  widgets: [
    { id: 'by-channel', title: 'Templates by channel', module: 'templates', kind: 'group', field: 'channel', chart: 'doughnut', description: 'Email, SMS and WhatsApp templates.' },
    { id: 'by-status', title: 'Templates by status', module: 'templates', kind: 'group', field: 'status', chart: 'bar', description: 'Approval progress.' },
    { id: 'by-purpose', title: 'Templates by purpose', module: 'templates', kind: 'group', field: 'purpose', chart: 'bar', description: 'What each template is for.' },
  ],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'integrations', label: 'Channels', kind: 'integrations' },
    { id: 'templates', label: 'Templates', kind: 'module', module: 'templates' },
    { id: 'settings', label: 'Settings', kind: 'settings' },
  ],
};
