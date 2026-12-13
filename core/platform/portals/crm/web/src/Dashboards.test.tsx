import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Dashboard, FunnelAnswer, QualityAnalytics as Analytics } from './api.ts';
import { CRM, definition, member, pick, stages } from './fixtures.ts';
import { Funnel } from './Funnel.tsx';
import { LeadsDashboard } from './LeadsDashboard.tsx';
import { QualityAnalytics } from './QualityAnalytics.tsx';

const dashboard: Dashboard = {
  totals: { total: 12, open: 8, won: 3, lost: 1, conversionRate: 0.25, winRate: 0.75, unassigned: 2, highPriority: 1, overdueFollowUps: 4, scored: 6, qualified: 5, avgQualityScore: 61.5 },
  byType: [{ leadType: 'business', label: 'Business', total: 12, open: 8, won: 3, lost: 1, conversionRate: 0.25, avgQualityScore: 61.5 }],
  stages: [{ key: 'new', name: 'New', tone: 'info', outcome: 'open', count: 8 }],
  priorities: [{ key: 'high', count: 1 }], sources: [{ key: '__none', count: 12 }], cities: [{ key: 'Pune', count: 7 }],
  qualityBands: [], followUps: [{ key: 'overdue', count: 4 }], ages: [],
  contact: { withPhone: 10, withEmail: 6, withSocial: 2, withWebsite: 3 },
  owners: [{ owner: 'sam@acme.com', total: 10, open: 6, won: 3, overdue: 4 }],
  trend: [],
};

describe('Leads dashboard', () => {
  it('shows the totals and breakdowns', async () => {
    mockApi({ [`GET ${CRM}/dashboard`]: dashboard });
    renderPage(<LeadsDashboard title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('Win rate 75%')).toBeInTheDocument();
    expect(screen.getByText('Average score 61.5')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Sources' })).getByText('Not set')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Follow-ups' })).getByText('Overdue')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Owners' })).getByText('sam@acme.com')).toBeInTheDocument();
  });

  it('says so when there are no leads, and filters by type', async () => {
    const api = mockApi({ [`GET ${CRM}/dashboard`]: { ...dashboard, totals: { ...dashboard.totals, total: 0 } } });
    renderPage(<LeadsDashboard title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('No leads yet. Add one under Leads or import a file.')).toBeInTheDocument();
    await pick('Lead type', 'Creator');
    expect(api.calls.at(-1)?.query.get('type')).toBe('creator');
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/dashboard`]: { status: 403, body: { error: 'You do not have access to this organization.' } } });
    renderPage(<LeadsDashboard title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('You do not have access to this organization.')).toBeInTheDocument();
  });
});

const funnel: FunnelAnswer = {
  stages,
  funnel: {
    stages: [
      { key: 'new', name: 'New', tone: 'info', phase: 'marketing', outcome: 'open', probability: 10, targetDays: 7, current: 4, reached: 10, conversionFromPrevious: null, conversionFromTop: 1, dropOff: 4, lostHere: 1, stale: 2, avgDaysInStage: 3.25, samples: 6 },
      { key: 'qualified', name: 'Qualified', tone: 'info', phase: 'sales', outcome: 'open', probability: 50, targetDays: null, current: 3, reached: 6, conversionFromPrevious: 0.6, conversionFromTop: 0.6, dropOff: 3, lostHere: 0, stale: 0, avgDaysInStage: null, samples: 0 },
    ],
    lost: [{ key: 'lost', name: 'Lost', tone: 'error', count: 1 }],
    totals: { leads: 10, open: 7, won: 2, lost: 1, unstaged: 1, stale: 2, winRate: null, conversionRate: 0.2, expectedWins: 1.9, avgDaysToWin: null, winSamples: 0 },
    bottleneck: 'new',
  },
};

describe('Leads funnel', () => {
  it('shows rates, never 0 for missing data, and the bottleneck', async () => {
    mockApi({ [`GET ${CRM}/funnel`]: funnel });
    renderPage(<Funnel title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Bottleneck: most leads stop at “New”.')).toBeInTheDocument();
    expect(screen.getByText('Win rate —')).toBeInTheDocument();
    expect(screen.getByText(/1 leads are in a stage the pipeline no longer has/)).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Funnel' })).getAllByRole('row');
    expect(within(rows[1]!).getByText('3.3')).toBeInTheDocument();
    expect(within(rows[2]!).getAllByText('60%')).toHaveLength(2);
    expect(within(rows[2]!).getByText('—')).toBeInTheDocument();
  });

  it('says so when there are no leads', async () => {
    mockApi({ [`GET ${CRM}/funnel`]: { ...funnel, funnel: { ...funnel.funnel, totals: { ...funnel.funnel.totals, leads: 0 } } } });
    renderPage(<Funnel title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('No leads yet, so there is no funnel to show.')).toBeInTheDocument();
  });
});

const analytics: Analytics = {
  totals: { total: 3, scored: 2, averageScore: 57.5, qualified: 1, notQualified: 1, pendingVerification: 0 },
  byType: [{ leadType: 'business', label: 'Business', total: 3, scored: 2, averageScore: 57.5, qualified: 1, notQualified: 1, pendingVerification: 0, distribution: [{ key: '0-20', count: 0 }, { key: '80-100', count: 1 }], classifications: [] }],
  topLeads: [{ id: 'l1', name: 'Blue Cafe', city: 'Pune', leadType: 'business', score: 85, classification: 'Hot', qualification: 'qualified' }],
  cities: [{ city: 'Pune', leads: 2, averageScore: 70, qualified: 1 }],
  trend: [{ week: '2026-12-07', leads: 2, averageScore: 70 }],
  conversion: [{ label: 'Hot', leads: 1, won: 1, conversionRate: 100 }],
  missingEvidence: [{ criterion: 'Reachable contact', leads: 2 }],
  duplicateLeads: 1,
  researchQueue: [{ status: 'new', count: 4 }],
};

describe('Lead quality analytics', () => {
  it('shows totals, the best leads with a link to each, and missing evidence', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: analytics });
    renderPage(<QualityAnalytics title="Lead quality" />, { session: member, definition });
    const link = await screen.findByRole('link', { name: 'Blue Cafe' });
    expect(link).toHaveAttribute('href', '/o/acme/pipeline?lead=l1');
    expect(screen.getByText('57.5')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Missing evidence' })).getByText('Reachable contact')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Research queue' })).getByText('New')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('says so when there are no leads', async () => {
    mockApi({ [`GET ${CRM}/quality/analytics`]: { ...analytics, totals: { ...analytics.totals, total: 0 } } });
    renderPage(<QualityAnalytics title="Lead quality" />, { session: member, definition });
    expect(await screen.findByText('No leads yet.')).toBeInTheDocument();
  });
});
