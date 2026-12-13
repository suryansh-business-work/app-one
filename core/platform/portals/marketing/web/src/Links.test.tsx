import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LinkDetail, LinkPolicy } from './api.ts';
import { API, definition, member, owner } from './fixtures.ts';
import { Links } from './Links.tsx';

// Charts need a real canvas; the page tests check the figures around them.
vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), TrendChart: ({ title }: { title: string }) => <h3>{title}</h3> }));

const link = record({ label: 'Spring sale', code: 'spring-sale', destination: 'https://shop.example.com/sale', kind: 'short', channel: 'instagram', medium: 'organic-social', clicks: 12, active: true }, { id: 'l1' });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const detail: LinkDetail = {
  link, shortUrl: 'https://marketing.example.com/api/r/acme/spring-sale', tagged: 'https://shop.example.com/sale?utm_source=instagram', recent: [],
  stats: { totalClicks: 12, uniqueVisitors: 9, countries: 2, minimised: 1, lastClick: 1_765_000_000_000, daily: [['2026-12-11', 4], ['2026-12-12', 8]], breakdowns: { platform: [['Instagram', 10], ['Direct', 2]], country: [['IN', 11]] } },
};
const policy: LinkPolicy = {
  ownDomains: ['example.com'], blockedDomains: [], retentionDays: 395, honourConsent: true, saltRotatedAt: null, lastPurgeAt: null, lastPurged: 0,
  stored: 40, pastRetention: 0, minimised: 3, limits: { min: 30, max: 1095 },
};

describe('Links', () => {
  it('says when there are no links', async () => {
    mockApi({ [`GET ${API}/m/links`]: page([]) });
    renderPage(<Links title="Links" />, { definition, session: member });
    expect(await screen.findByText('No short links yet. Create one to start tracking a channel.')).toBeInTheDocument();
  });

  it('checks a new link and sends it', async () => {
    const api = mockApi({ [`GET ${API}/m/links`]: page([]), [`POST ${API}/links/new`]: { link, shortUrl: 'https://m.example.com/api/r/acme/abcd1234' } });
    renderPage(<Links title="Links" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New short link' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(await within(dialog).findByText('Label must be at least 3 characters')).toBeInTheDocument();
    expect(within(dialog).getByText('Destination is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick where this link is going')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick a medium')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Bio link');
    await userEvent.type(within(dialog).getByLabelText('Destination'), 'https://shop.example.com');
    await userEvent.click(within(dialog).getByLabelText('Created for'));
    await userEvent.click(screen.getByRole('option', { name: 'Instagram' }));
    await userEvent.click(within(dialog).getByLabelText('Medium'));
    await userEvent.click(screen.getByRole('option', { name: 'Organic social' }));
    await userEvent.type(within(dialog).getByLabelText('Custom path (optional)'), 'Bad Path');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(await within(dialog).findByText('Use 3 to 40 lowercase letters, digits and single hyphens for the link path')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Custom path (optional)'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(await screen.findByText(/Link ready: https:\/\/m.example.com\/api\/r\/acme\/abcd1234/)).toBeInTheDocument();
    expect(api.to(`POST ${API}/links/new`)[0]?.body).toEqual({ label: 'Bio link', destination: 'https://shop.example.com', channel: 'instagram', medium: 'organic-social' });
  });

  it('opens a link with its statistics, and only a manager erases clicks', async () => {
    mockApi({ [`GET ${API}/m/links`]: page([link]), [`GET ${API}/links/l1/stats`]: detail });
    renderPage(<Links title="Links" />, { definition, session: member });
    await userEvent.click(await screen.findByText('Spring sale'));
    expect(await screen.findByText('Unique visitors')).toBeInTheDocument();
    expect(screen.getByText('Came from')).toBeInTheDocument();
    expect(screen.getByText('Instagram')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erase click data' })).not.toBeInTheDocument();
  });

  it('erases clicks after asking', async () => {
    const api = mockApi({ [`GET ${API}/m/links`]: page([link]), [`GET ${API}/links/l1/stats`]: detail, [`POST ${API}/links/l1/erase`]: { erased: 12 } });
    renderPage(<Links title="Links" />, { definition, session: owner });
    await userEvent.click(await screen.findByText('Spring sale'));
    await userEvent.click(await screen.findByRole('button', { name: 'Erase click data' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Erase every click on this link?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erase clicks' }));
    expect(await screen.findByText('12 clicks erased')).toBeInTheDocument();
    expect(api.to(`POST ${API}/links/l1/erase`)).toHaveLength(1);
  });

  it('checks the privacy settings before saving', async () => {
    const api = mockApi({ [`GET ${API}/m/links`]: page([]), [`GET ${API}/links/policy`]: policy, [`PUT ${API}/links/policy`]: policy });
    renderPage(<Links title="Links" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('tab', { name: 'Privacy' }));
    const days = await screen.findByLabelText('Keep clicks for (days)');
    await userEvent.clear(days);
    await userEvent.type(days, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save privacy settings' }));
    expect(await screen.findByText('Keep clicks for at least 30 days')).toBeInTheDocument();
    await userEvent.clear(days);
    await userEvent.type(days, '90');
    await userEvent.click(screen.getByRole('button', { name: 'Save privacy settings' }));
    expect(await screen.findByText('Privacy settings saved')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/links/policy`)[0]?.body).toEqual({ retentionDays: 90, honourConsent: true, blockedDomains: '', ownDomains: 'example.com' });
  });

  it('shows the settings read-only to a member', async () => {
    mockApi({ [`GET ${API}/m/links`]: page([]), [`GET ${API}/links/policy`]: policy });
    renderPage(<Links title="Links" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('tab', { name: 'Privacy' }));
    expect(await screen.findByText('Only an owner or admin can change these settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save privacy settings' })).not.toBeInTheDocument();
  });
});
