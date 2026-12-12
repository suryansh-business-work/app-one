import type { PortalDef } from '../types.ts';
import { options } from './options.ts';

/** Social media accounts and a content calendar. */
export const MARKETING_PORTAL: PortalDef = {
  id: 'marketing',
  name: 'Marketing',
  icon: 'marketing',
  tagline: 'Social media',
  description: 'Facebook, Instagram, Threads and LinkedIn accounts, with a content calendar for every post.',
  integrations: ['facebook', 'instagram', 'threads', 'linkedin'],
  modules: [
    {
      id: 'posts', name: 'Posts', singular: 'Post', description: 'Planned, scheduled and published social posts.',
      titleField: 'title', boardField: 'status', defaultSort: { field: 'createdAt', dir: 'desc' }, customizable: true,
      fields: [
        { key: 'title', label: 'Title', type: 'text', required: true, list: true, search: true, help: 'For the team; not published.' },
        { key: 'channels', label: 'Channels', type: 'multiselect', required: true, list: true, filter: true, options: options('Facebook', 'Instagram', 'Threads', 'LinkedIn') },
        { key: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'draft', list: true, filter: true, options: options('Idea', 'Draft', 'Scheduled', 'Published', 'Cancelled') },
        { key: 'scheduledAt', label: 'Publish at', type: 'datetime', list: true },
        { key: 'campaign', label: 'Campaign', type: 'text', list: true, search: true },
        { key: 'content', label: 'Post text', type: 'longtext', required: true, search: true },
        { key: 'mediaUrl', label: 'Image or video URL', type: 'url' },
        { key: 'link', label: 'Published link', type: 'url', help: 'Paste the live post URL after publishing.' },
        { key: 'tags', label: 'Hashtags', type: 'tags' },
      ],
    },
  ],
  kpis: [
    { id: 'posts', label: 'Posts', module: 'posts', kind: 'count', where: [{ field: 'status', op: 'ne', value: 'cancelled' }], format: 'number', hint: 'Ideas, drafts, scheduled and published' },
    { id: 'scheduled', label: 'Scheduled', module: 'posts', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'scheduled' }], format: 'number', hint: 'Ready to go out', featured: true },
    { id: 'published', label: 'Published', module: 'posts', kind: 'count', where: [{ field: 'status', op: 'eq', value: 'published' }], format: 'number', hint: 'Live on at least one channel', featured: true },
    { id: 'drafts', label: 'Drafts and ideas', module: 'posts', kind: 'count', where: [{ field: 'status', op: 'in', value: ['idea', 'draft'] }], format: 'number', hint: 'Still being written' },
  ],
  widgets: [
    { id: 'by-status', title: 'Posts by status', module: 'posts', kind: 'group', field: 'status', chart: 'bar', description: 'Where each post is in the workflow.' },
    { id: 'by-channel', title: 'Posts by channel', module: 'posts', kind: 'group', field: 'channels', chart: 'bar', description: 'A post on several channels counts once per channel.' },
    { id: 'new-posts', title: 'Posts created per day', module: 'posts', kind: 'trend', field: 'createdAt', chart: 'line', description: 'Content added each day.' },
  ],
  sections: [
    { id: 'overview', label: 'Overview', kind: 'overview' },
    { id: 'posts', label: 'Content calendar', kind: 'module', module: 'posts' },
    { id: 'integrations', label: 'Social accounts', kind: 'integrations' },
    { id: 'settings', label: 'Settings', kind: 'settings' },
  ],
};
