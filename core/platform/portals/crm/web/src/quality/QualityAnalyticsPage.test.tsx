import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../fixtures.ts';
import type { Analytics, Overview } from './api.ts';
import { QualityAnalyticsPage } from './QualityAnalyticsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const overview: Overview = {
  total: 3, scored: 2, averageScore: 57.5, qualified: 1, notQualified: 1, pendingVerification: 0, failedGateLeads: 1, pendingItems: 4, qualifiedRate: 50,
  distribution: [{ key: '0-20', count: 0 }, { key: '80-100', count: 1 }], classifications: [{ label: 'Hot', count: 1 }],
};
const analytics: Analytics = {
  generatedAt: '2026-12-10T10:00:00Z', leadType: null, totals: overview,
  byType: [{ ...overview, leadType: 'business', label: 'Business' }],
  distribution: overview.distribution, classifications: overview.classifications,
  topLeads: [{ id: 'l1', name: 'Blue Cafe', leadType: 'business', leadTypeLabel: 'Business', city: 'Pune', score: 85, classification: 'Hot', qualification: 'qualified' }],
  cities: [{ city: 'Pune', leads: 2, averageScore: 70, qualified: 1, qualifiedRate: 50 }],
  trend: [{ week: '2026-12-07', leads: 2, averageScore: 70 }],
  conversion: [{ label: 'Hot', leads: 1, won: 1, ratePct: 100, conversionRate: 1 }],
  origins: [{ origin: 'research', leads: 1, averageScore: 85, qualified: 1, qualifiedRate: 100 }, { origin: 'manual', leads: 2, averageScore: 30, qualified: 0, qualifiedRate: 0 }],
  missingEvidence: [{ criterion: 'Reachable contact', leadType: 'business', leadTypeLabel: 'Business', leads: 2 }],
  duplicateLeads: 1,
  researchQueue: [{ status: 'new', count: 4, averageScore: 62 }],
  empty: false,
};

describe('Lead quality analytics', () => {
  it('shows totals, types, the best leads, cities, conversion, origins, missing evidence and the research queue', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: analytics });
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition });
    const link = await screen.findByRole('link', { name: 'Blue Cafe' });
    expect(link).toHaveAttribute('href', '/o/acme/pipeline?lead=l1');
    expect(screen.getByText(/^Updated /)).toBeInTheDocument();
    expect(screen.getAllByText('57.5').length).toBeGreaterThan(0);
    expect(within(screen.getByLabelText('By lead type')).getByText('Business')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Top leads' })).getByText('85/100')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Cities' })).getByText('Pune')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Conversion by band' })).getByText('100%')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Evidence most often missing' })).getByText('Reachable contact')).toBeInTheDocument();
    expect(screen.getByLabelText('Lead research')).toHaveTextContent('1 leads · average 85 · 1 qualified (100%)');
    expect(screen.getByText('average score 62')).toBeInTheDocument();
    expect(screen.getByText('Possible duplicates')).toBeInTheDocument();
  });

  it('reads the lead type from the tab in the URL', async () => {
    const api = mockApi({ [`GET ${CRM}/quality/analytics`]: { ...analytics, leadType: 'business', byType: [] } });
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition, path: '/o/acme?type=business' });
    const tabs = await screen.findByRole('tablist', { name: 'Lead types' });
    expect(within(tabs).getByRole('tab', { name: 'Business' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(api.calls[0]?.query.get('leadType')).toBe('business'));
    expect(await screen.findByRole('link', { name: 'Blue Cafe' })).toBeInTheDocument();
    expect(screen.queryByLabelText('By lead type')).not.toBeInTheDocument();
  });

  it('says so when nothing is scored yet', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: { ...analytics, empty: true } });
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition });
    expect(await screen.findByText(/No leads have been scored yet/)).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
