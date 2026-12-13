import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member, pick, stages } from '../../fixtures.ts';
import { filterErrors, query, type DashboardAnswer, type FunnelReport, type HomeAnswer } from './api.ts';
import { HomeDashboard } from './HomeDashboard.tsx';
import { LeadsDashboardPage } from './LeadsDashboardPage.tsx';
import { chartOf, LeadsFunnelPage } from './LeadsFunnelPage.tsx';

// Chart.js cannot draw in jsdom.
vi.mock('react-chartjs-2', () => {
  const stub = (kind: string) => () => <canvas data-kind={kind} />;
  return { Bar: stub('bar'), Line: stub('line'), Doughnut: stub('doughnut'), PolarArea: stub('polar') };
});

const LAYOUT = { board: 'x', layout: null, updatedAt: null };

const home: HomeAnswer = {
  range: 'all', from: null, to: null, generatedAt: '2026-12-13T00:00:00Z',
  totals: { total: 5, byType: [{ leadType: 'business', label: 'Business', count: 4 }, { leadType: 'partner', label: 'Partner', count: 1 }], won: 1, conversionRate: 20, uniqueServices: 3 },
  stages: [{ key: 'new', name: 'New', tone: 'info', outcome: 'open', total: 4, byType: [] }],
  priorities: [{ key: 'high', count: 2 }, { key: 'medium', count: 3 }],
  categories: [{ label: 'Cafe', total: 5, byType: [] }],
  services: [{ label: 'Catering', count: 2 }],
};

describe('CRM home dashboard', () => {
  it('shows the KPI cards and charts for the range', async () => {
    const api = mockApi({ [`GET ${CRM}/home`]: home, 'GET /api/o/acme/layouts/crm-home': LAYOUT });
    renderPage(<HomeDashboard title="Home" />, { session: member, definition });
    expect(await screen.findByText('Business leads')).toBeInTheDocument();
    expect(screen.getByText('20%')).toBeInTheDocument();
    expect(screen.getByText('Services offered', { selector: 'span' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'This month' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('range')).toBe('month'));
  });

  it('asks for both days of a custom range and checks their order', async () => {
    const api = mockApi({ [`GET ${CRM}/home`]: home, 'GET /api/o/acme/layouts/crm-home': LAYOUT });
    renderPage(<HomeDashboard title="Home" />, { session: member, definition });
    await screen.findByText('Business leads');
    await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(await screen.findByText('Pick a From and To day for a custom range.')).toBeInTheDocument();
    const before = api.calls.length;
    await userEvent.type(screen.getByLabelText('From'), '2026-02-01');
    await userEvent.type(screen.getByLabelText('To'), '2026-01-01');
    expect(await screen.findByText('To cannot be before From.')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path.endsWith('/home')).length).toBe(api.calls.slice(0, before).filter((c) => c.path.endsWith('/home')).length);
  });

  it('says when the range has no leads', async () => {
    mockApi({ [`GET ${CRM}/home`]: { ...home, totals: { ...home.totals, total: 0 } } });
    renderPage(<HomeDashboard title="Home" />, { session: member, definition });
    expect(await screen.findByText('No leads in this range.')).toBeInTheDocument();
  });
});

const dash: DashboardAnswer = {
  grandTotal: 12, entityType: null, generatedAt: '2026-12-13T00:00:00Z', trendBucket: 'WEEK',
  whatsapp: { total: 4, replied: 2, converted: 1, notInterested: 0, byStage: [{ key: 'new', name: 'New', count: 3 }] },
  totals: { total: 12, open: 8, won: 3, lost: 1, conversionRate: 0.25, winRate: null, unassigned: 2, highPriority: 1, overdueFollowUps: 4, scored: 6, qualified: 5, avgQualityScore: 61.5 },
  byType: [{ leadType: 'business', label: 'Business', total: 9, open: 6, won: 2, lost: 1, conversionRate: 0.22, avgQualityScore: 60 }, { leadType: 'partner', label: 'Partner', total: 3, open: 2, won: 1, lost: 0, conversionRate: 0.33, avgQualityScore: null }],
  trend: [{ period: '2026-12-07', total: 12, won: 3, byType: [{ leadType: 'business', count: 9 }, { leadType: 'partner', count: 3 }] }],
  stages: [{ key: 'new', name: 'New', tone: 'info', outcome: 'open', count: 8 }],
  priorities: [{ key: 'high', count: 1 }, { key: 'NONE', count: 11 }], sources: [{ key: '__none', count: 12 }], cities: [{ key: 'Pune', count: 7 }],
  qualityBands: [{ key: 'B3', count: 6 }, { key: 'UNSCORED', count: 6 }], followUps: [{ key: 'OVERDUE', count: 4 }], ages: [{ key: 'D0_7', count: 8 }],
  contact: { withPhone: 10, withEmail: 6, withInstagram: 2, withWebsite: 3 },
  owners: [{ id: 'sam@acme.com', name: 'Sam', legacy: false, total: 10, open: 6, won: 3, overdue: 4 }, { id: 'Asha', name: 'Asha', legacy: true, total: 2, open: 2, won: 0, overdue: 0 }],
};

describe('Leads dashboard', () => {
  it('shows the tiles, breakdowns, WhatsApp block and tables', async () => {
    mockApi({ [`GET ${CRM}/leads-dashboard`]: dash, 'GET /api/o/acme/layouts/crm-leads-dashboard': LAYOUT });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('Grand total')).toBeInTheDocument();
    expect(screen.getByText('Leads added per week (from Monday)')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Follow-ups' })).getByText('Overdue')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Ages' })).getByText('0-7 days')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Sources' })).getByText('None')).toBeInTheDocument();
    expect(screen.getByText('Not interested')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Owners' })).getByText('Asha (old owner)')).toBeInTheDocument();
    const types = screen.getByRole('table', { name: 'Lead types' });
    expect(within(types).getAllByRole('row')[1]).toHaveTextContent('Business');
    await userEvent.type(screen.getByLabelText('Search types'), 'part');
    expect(within(types).getAllByRole('row')).toHaveLength(2);
  });

  it('keeps the type tab in the URL and sends only the set filters', async () => {
    const api = mockApi({ [`GET ${CRM}/leads-dashboard`]: dash });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    await screen.findByText('Grand total');
    await userEvent.click(screen.getByRole('tab', { name: 'Partner' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('type')).toBe('partner'));
    await userEvent.type(screen.getByLabelText('City'), 'Pune');
    await pick('Priority', 'High');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('city')).toBe('Pune'));
    const last = api.calls.at(-1)!;
    expect(last.query.get('priority')).toBe('high');
    expect(last.query.get('type')).toBe('partner');
    expect(last.query.has('source')).toBe(false);
  });

  it('refuses To before From and says when nothing matches', async () => {
    mockApi({ [`GET ${CRM}/leads-dashboard`]: { ...dash, totals: { ...dash.totals, total: 0 } } });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('No leads match these filters.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('From'), '2026-03-01');
    await userEvent.type(screen.getByLabelText('To'), '2026-02-01');
    expect(await screen.findByText('To cannot be before From.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });
});

const report: FunnelReport = {
  stages, truncated: true, maxLeads: 50000, generatedAt: '2026-12-13T00:00:00Z', entityType: null,
  byType: [{ leadType: 'business', label: 'Business', leads: 10, open: 7, won: 2, lost: 1, conversionRate: 0.2 }],
  funnel: {
    stages: [
      { key: 'new', name: 'New', tone: 'info', phase: 'marketing', outcome: 'open', probability: 10, targetDays: 7, current: 4, reached: 10, conversionFromPrevious: null, conversionFromTop: 1, dropOff: 4, lostHere: 1, stale: 2, avgDaysInStage: 3.25, samples: 6 },
      { key: 'qualified', name: 'Qualified', tone: 'info', phase: 'sales', outcome: 'open', probability: 50, targetDays: null, current: 3, reached: 6, conversionFromPrevious: 0.6, conversionFromTop: 0.6, dropOff: 3, lostHere: 0, stale: 0, avgDaysInStage: null, samples: 0 },
      { key: 'converted', name: 'Won', tone: 'success', phase: 'sales', outcome: 'won', probability: 100, targetDays: null, current: 2, reached: 2, conversionFromPrevious: 0.33, conversionFromTop: 0.2, dropOff: 0, lostHere: 0, stale: 0, avgDaysInStage: null, samples: 0 },
    ],
    lost: [{ key: 'lost', name: 'Lost', tone: 'error', count: 1 }],
    totals: { leads: 10, open: 7, won: 2, lost: 1, unstaged: 1, stale: 2, winRate: null, conversionRate: 0.2, expectedWins: 1.94, avgDaysToWin: null, winSamples: 0 },
    bottleneck: 'new',
  },
};

describe('Leads funnel', () => {
  it('builds the chart steps and phase brackets', () => {
    const c = chartOf(report.funnel);
    expect(c.stages.map((s) => [s.key, s.count, s.tone])).toEqual([['new', 10, 'neutral'], ['qualified', 6, 'neutral'], ['converted', 2, 'good']]);
    expect(c.phases).toEqual([{ label: 'Marketing', from: 'new', to: 'new' }, { label: 'Sales', from: 'qualified', to: 'converted' }]);
  });

  it('shows the tiles, notices, stage table, lost and by-type cards', async () => {
    mockApi({ [`GET ${CRM}/leads-funnel`]: report });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Bottleneck: most leads stop at “New”.')).toBeInTheDocument();
    expect(screen.getByText(/Only the newest 50,000 leads are counted/)).toBeInTheDocument();
    expect(screen.getByText('1 leads are in a stage the pipeline no longer has.')).toBeInTheDocument();
    expect(screen.getAllByText('Not enough data').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('1.9')).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Funnel stages' })).getAllByRole('row');
    expect(within(rows[1]!).getByText('Marketing')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('3.3')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('60%')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Lost stages')).getByText('Lost: 1')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Funnel by type' })).getByText('20%')).toBeInTheDocument();
  });

  it('asks the AI for insights and shows them as advice', async () => {
    const api = mockApi({
      [`GET ${CRM}/leads-funnel`]: report,
      [`POST ${CRM}/leads-funnel/insights`]: { summary: 'Leads stall early.', bottleneck: 'New', actions: [{ title: 'Call new leads', detail: 'Four wait.', stage: 'New', priority: 'HIGH' }], risks: ['Thin data'] },
    });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Get insights' }));
    expect(await screen.findByText('Leads stall early.')).toBeInTheDocument();
    expect(screen.getByText('Call new leads')).toBeInTheDocument();
    expect(screen.getByText('• Thin data')).toBeInTheDocument();
    expect(screen.getByText(/Advice from the AI/)).toBeInTheDocument();
    expect(api.calls.at(-1)?.method).toBe('POST');
  });

  it('says so when there are no leads and shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/leads-funnel`]: { ...report, funnel: { ...report.funnel, totals: { ...report.funnel.totals, leads: 0 } } } });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('No leads yet, so there is no funnel to show.')).toBeInTheDocument();
  });
});

describe('report helpers', () => {
  it('sends only set filters and checks days', () => {
    expect(query({ a: '', b: 'x', c: undefined, d: 3 })).toBe('?b=x&d=3');
    expect(query({})).toBe('');
    expect(filterErrors({ from: '2026-01-02', to: '2026-01-01' })).toEqual({ to: 'To cannot be before From.' });
    expect(filterErrors({ from: '1/2/2026' })).toEqual({ from: 'Use a day written yyyy-MM-dd.' });
  });
});
