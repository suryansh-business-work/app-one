import { mockApi, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../fixtures.ts';
import type { Analytics, Overview } from './api.ts';
import { QualityAnalyticsPage } from './QualityAnalyticsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

// jsdom has no layout: Chart.js cannot redraw a chart there, so the charts are plain canvases (as in reports.test.tsx).
vi.mock('react-chartjs-2', () => {
  const stub = (kind: string) => () => <canvas data-kind={kind} />;
  return { Bar: stub('bar'), Line: stub('line'), Doughnut: stub('doughnut'), PolarArea: stub('polar') };
});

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
    const classes = screen.getByRole('img', { name: 'Scored leads by classification. Hot: 1' });
    expect(classes.querySelector('[data-bar="Hot"]')).toHaveStyle({ width: '100%' });
    expect(screen.getByText('Classifications')).toBeInTheDocument();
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

describe('Lead quality analytics, gaps in the data', () => {
  it('shows dashes for missing numbers, unnamed leads, unknown origins and statuses, and opens a type from its card', async () => {
    const blank: Overview = { ...overview, averageScore: null, qualifiedRate: null };
    const api = mockApi({
      [`GET ${CRM}/quality/analytics`]: ({ query }: ApiCall) => (query.get('leadType') ? { ...analytics, empty: true } : {
        ...analytics, totals: blank, byType: [{ ...blank, leadType: 'business', label: 'Business' }],
        topLeads: [{ id: 'l2', name: '', leadType: 'business', leadTypeLabel: 'Business', city: '', score: null, classification: '', qualification: 'pending-verification' }],
        cities: [{ city: 'Goa', leads: 1, averageScore: null, qualified: 0, qualifiedRate: null }],
        trend: [{ week: '2026-12-07', leads: 1, averageScore: null }],
        conversion: [{ label: 'Cold', leads: 1, won: 0, ratePct: null, conversionRate: null }],
        origins: [{ origin: 'import' as 'manual', leads: 1, averageScore: null, qualified: 0, qualifiedRate: null }],
        researchQueue: [{ status: 'parked', count: 2, averageScore: null }],
      }),
    });
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition });
    const top = await screen.findByRole('table', { name: 'Top leads' });
    expect(within(top).getByRole('link', { name: 'Unnamed lead' })).toHaveAttribute('href', '/o/acme/pipeline?lead=l2');
    expect(within(top).getAllByText('—').length).toBeGreaterThan(1);
    expect(within(screen.getByRole('table', { name: 'Cities' })).getAllByText('—').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('table', { name: 'Conversion by band' })).getByText('—')).toBeInTheDocument();
    expect(screen.getByLabelText('import')).toHaveTextContent('1 leads · average — · 0 qualified (—)');
    expect(screen.getByText('parked')).toBeInTheDocument();
    expect(screen.queryByText(/^average score /)).not.toBeInTheDocument();
    const card = screen.getByLabelText('By lead type');
    expect(within(card).getByText(/^1 qualified \(—\) · 1 not qualified/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('leadType')).toBe('business'));
    expect(screen.getByRole('tab', { name: 'Business' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/No leads have been scored yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'All types' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('leadType')).toBeNull());
    expect(await screen.findByRole('link', { name: 'Unnamed lead' })).toBeInTheDocument();
  });

  it('hides the type tabs without lead types, and says when the answer was empty', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: () => new Response('', { status: 200 }) });
    const noTypes = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };
    renderPage(<QualityAnalyticsPage title="Lead quality" />, { session: member, definition: noTypes });
    expect(await screen.findByText('Could not load the analytics.')).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Lead types' })).not.toBeInTheDocument();
  });
});
