/** A website campaign with figures, for the page tests. */
import { newCampaign, newVariant, type Detail, type Figures, type Lead, type WebCampaign } from './api.ts';

export const figures = (more: Partial<Figures> = {}): Figures => ({ views: 40, people: 30, clicks: 6, closes: 9, leads: 3, rate: 30, closeRate: 22.5, ...more });

export const web = (more: Partial<WebCampaign> = {}): WebCampaign => ({
  ...newCampaign('popup'), id: 'w1', rev: 3, name: 'Summer sale', status: 'on', state: 'live', from: '2026-12-01T00:00:00Z', until: null, meets: [], figures: figures(),
  variants: [{ ...newVariant(), id: 'a', title: 'Half price', text: 'Until Sunday', buttonLabel: 'Shop', buttonLink: '/sale' }],
  ...more,
});

export const webDetail = (campaign = web(), more: Partial<Detail> = {}): Detail => ({
  campaign, total: figures(), variants: campaign.variants.map((v) => ({ ...figures(), id: v.id, title: v.title })), leader: null, sure: false, enough: 100,
  days: ['2026-12-17', '2026-12-18'], viewsByDay: [10, 30], clicksByDay: [2, 4], leadsByDay: [1, 2],
  pages: [{ ...figures(), page: '/shop' }], versions: [{ id: 'v1', by: 'owner@acme.com', at: '2026-12-10T10:00:00Z', name: 'Spring sale' }],
  ...more,
});

export const webLead = (more: Partial<Lead> = {}): Lead => ({
  id: 'l1', createdAt: '2026-12-18T10:00:00Z', updatedAt: '2026-12-18T10:00:00Z', campaign: 'w1', campaignName: 'Summer sale', name: 'Asha', email: 'asha@example.com', phone: '', message: 'Do you cater?',
  page: '/shop', consent: 'Send me offers', handled: false, times: 1, ...more,
});
