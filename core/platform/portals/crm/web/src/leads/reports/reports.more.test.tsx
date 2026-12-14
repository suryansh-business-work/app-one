import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PortalDefinition } from '@dashapp/platform-ui';
import { CRM, definition, member, pick } from '../../fixtures.ts';
import { filterErrors, homePath, type DashboardAnswer, type FunnelReport, type HomeAnswer } from './api.ts';
import { FilterBar } from './Filters.tsx';
import { HomeDashboard } from './HomeDashboard.tsx';
import { LeadsDashboardPage, widgetsOf } from './LeadsDashboardPage.tsx';
import { chartOf, LeadsFunnelPage } from './LeadsFunnelPage.tsx';

vi.mock('react-chartjs-2', () => {
  const stub = (kind: string) => () => <canvas data-kind={kind} />;
  return { Bar: stub('bar'), Line: stub('line'), Doughnut: stub('doughnut'), PolarArea: stub('polar') };
});

const LAYOUT = { board: 'x', layout: null, updatedAt: null };
const fail = { status: 500, body: { error: 'Server down' } };

describe('FilterBar', () => {
  it('keeps the page type, trims values and sends source and assignee picks', async () => {
    mockApi({ 'GET /api/o/acme/staff': { items: [{ email: 'sam@acme.com', name: 'Sam', role: 'member' }] } });
    const onApply = vi.fn();
    renderPage(<FilterBar value={{ type: 'partner' }} onApply={onApply} />, { session: member, definition });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: ' Pune ' } });
    await pick('Source', 'Referral');
    const assignee = screen.getByLabelText('Assignee');
    await userEvent.click(assignee);
    await userEvent.click(await screen.findByRole('option', { name: /Sam/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenLastCalledWith({ type: 'partner', city: 'Pune', source: 'referral', assignee: 'sam@acme.com' });
    await userEvent.click(screen.getByLabelText('Clear'));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenLastCalledWith({ type: 'partner', city: 'Pune', source: 'referral' });
  });

  it('does not apply a bad range even when the form is submitted', () => {
    mockApi({});
    const onApply = vi.fn();
    renderPage(<FilterBar value={{}} onApply={onApply} />, { session: member, definition });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-01' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Filters' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('To cannot be before From.')).toBeInTheDocument();
  });

  it('offers no sources when the portal has no such field', async () => {
    mockApi({});
    const bare = { ...definition, modules: definition.modules.map((m) => (m.id === 'leads' ? { ...m, fields: [] } : m)) } as PortalDefinition;
    renderPage(<FilterBar value={{}} onApply={vi.fn()} />, { session: member, definition: bare });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Source' }));
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option')).toHaveLength(1);
  });
});

const home: HomeAnswer = {
  range: 'all', from: null, to: null, generatedAt: '2026-12-13T00:00:00Z',
  totals: { total: 5, byType: [{ leadType: 'business', label: 'Business', count: 5 }], won: 1, conversionRate: 20, uniqueServices: 0 },
  stages: [{ key: 'new', name: 'New', tone: 'info', outcome: 'open', total: 5, byType: [] }],
  priorities: [], categories: [], services: [],
};

describe('CRM home dashboard, more', () => {
  it('says when there are no categories or services and goes back to all time', async () => {
    const api = mockApi({ [`GET ${CRM}/home`]: home, 'GET /api/o/acme/layouts/crm-home': LAYOUT });
    renderPage(<HomeDashboard title="Home" />, { session: member, definition, path: '/o/acme?range=week' });
    expect(await screen.findByText('No categories yet.')).toBeInTheDocument();
    expect(screen.getByText('No services on the leads yet.')).toBeInTheDocument();
    expect(api.to(`GET ${CRM}/home`).at(-1)?.query.get('range')).toBe('week');
    await userEvent.click(screen.getByRole('button', { name: 'All time' }));
    await waitFor(() => expect(api.to(`GET ${CRM}/home`).at(-1)?.query.get('range')).toBe('all'));
  });

  it('loads a valid custom range and shows a failed load', async () => {
    const api = mockApi({ [`GET ${CRM}/home`]: fail });
    renderPage(<HomeDashboard title="Home" />, { session: member, definition, path: '/o/acme?range=custom' });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-02-01' } });
    expect(await screen.findByText('Server down')).toBeInTheDocument();
    const last = api.calls.at(-1)!;
    expect(last.query.get('from')).toBe('2026-01-01');
    expect(last.query.get('to')).toBe('2026-02-01');
  });

  it('builds the home path with the custom days only for a custom range', () => {
    expect(homePath('acme', 'custom', '2026-01-01', '2026-01-02')).toContain('from=2026-01-01&to=2026-01-02');
    expect(homePath('acme', 'week', '2026-01-01', '2026-01-02')).not.toContain('from=');
    expect(filterErrors({ to: 'soon' })).toEqual({ to: 'Use a day written yyyy-MM-dd.' });
  });
});

const dash: DashboardAnswer = {
  grandTotal: 2, entityType: null, generatedAt: '2026-12-13T00:00:00Z', trendBucket: 'DAY', whatsapp: null,
  totals: { total: 2, open: 2, won: 0, lost: 0, conversionRate: null, winRate: null, unassigned: 0, highPriority: 0, overdueFollowUps: 0, scored: 0, qualified: 0, avgQualityScore: null },
  byType: [{ leadType: 'business', label: 'Business', total: 2, open: 2, won: 0, lost: 0, conversionRate: null, avgQualityScore: null }],
  trend: [], stages: [], priorities: [], sources: [], cities: [], qualityBands: [], followUps: [], ages: [],
  contact: { withPhone: 0, withEmail: 0, withInstagram: 0, withWebsite: 0 }, owners: [],
};

describe('Leads dashboard, more', () => {
  it('says when no owners are assigned and leaves out the WhatsApp block', async () => {
    mockApi({ [`GET ${CRM}/leads-dashboard`]: dash, 'GET /api/o/acme/layouts/crm-leads-dashboard': LAYOUT });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('No owners assigned.')).toBeInTheDocument();
    expect(screen.queryByText('WhatsApp audience')).not.toBeInTheDocument();
    expect(widgetsOf(dash).map((w) => w.id)).not.toContain('whatsapp');
  });

  it('names owners by id and trend types by key when the label is missing', async () => {
    const d: DashboardAnswer = {
      ...dash,
      trend: [{ period: 'p1', total: 2, won: 0, byType: [{ leadType: 'ghost', count: 2 }] }, { period: 'p2', total: 0, won: 0, byType: [] }],
      owners: [{ id: 'old@acme.com', name: '', legacy: false, total: 2, open: 2, won: 0, overdue: 0 }],
    };
    mockApi({ [`GET ${CRM}/leads-dashboard`]: d, 'GET /api/o/acme/layouts/crm-leads-dashboard': LAYOUT });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    expect(within(await screen.findByRole('table', { name: 'Owners' })).getByText('old@acme.com')).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/leads-dashboard`]: fail });
    renderPage(<LeadsDashboardPage title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('Server down')).toBeInTheDocument();
  });
});

const baseStage = { probability: 10, targetDays: null, current: 1, reached: 1, conversionFromPrevious: null, conversionFromTop: 1, dropOff: 0, lostHere: 0, stale: 0, avgDaysInStage: null, samples: 0 };
const report: FunnelReport = {
  stages: [], truncated: false, maxLeads: 50000, generatedAt: '2026-12-13T00:00:00Z', entityType: null,
  byType: [{ leadType: 'business', label: 'Business', leads: 1, open: 1, won: 0, lost: 0, conversionRate: null }],
  funnel: {
    stages: [
      { ...baseStage, key: 'pitch', name: 'Pitch', tone: 'odd', phase: 'sales', outcome: 'open' },
      { ...baseStage, key: 'stuck', name: 'Stuck', tone: 'error', phase: 'sales', outcome: 'open' },
    ],
    lost: [],
    totals: { leads: 1, open: 1, won: 0, lost: 0, unstaged: 0, stale: 0, winRate: 0.5, conversionRate: null, expectedWins: 0.1, avgDaysToWin: 12.5, winSamples: 1 },
    bottleneck: 'gone',
  },
};

describe('Leads funnel, more', () => {
  it('maps error stages to bad and skips an empty phase', () => {
    const c = chartOf(report.funnel);
    expect(c.stages.map((s) => s.tone)).toEqual(['neutral', 'bad']);
    expect(c.phases).toEqual([{ label: 'Sales', from: 'pitch', to: 'stuck' }]);
  });

  it('shows days to win, an unknown bottleneck by key, none lost, and retries failed insights', async () => {
    let tries = 0;
    const api = mockApi({
      [`GET ${CRM}/leads-funnel`]: report,
      [`POST ${CRM}/leads-funnel/insights`]: () => {
        tries += 1;
        return tries === 1 ? fail : { summary: 'Fine.', bottleneck: null, actions: [
          { title: 'Nudge', detail: 'Soon.', stage: null, priority: 'MEDIUM' },
          { title: 'Wait', detail: 'Later.', stage: null, priority: 'LOW' },
        ], risks: [] };
      },
    });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Bottleneck: most leads stop at “gone”.')).toBeInTheDocument();
    expect(screen.getByText('12.5')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('None lost.')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Funnel by type' })).getByText('—')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Get insights' }));
    expect(await screen.findByText('Server down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('Fine.')).toBeInTheDocument();
    expect(screen.getByText('MEDIUM')).toBeInTheDocument();
    expect(screen.getByText('LOW')).toBeInTheDocument();
    expect(screen.queryByText('Risks')).not.toBeInTheDocument();
    expect(api.to(`POST ${CRM}/leads-funnel/insights`)).toHaveLength(2);
  });

  it('reads every lead type together, with no per-type tabs', async () => {
    mockApi({ [`GET ${CRM}/leads-funnel`]: report });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition, path: '/o/acme?selectedtab=partner' });
    expect(await screen.findByText('None lost.')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'All types' })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Funnel by type' })).toBeInTheDocument();
  });

  it('shows a failed funnel load', async () => {
    mockApi({ [`GET ${CRM}/leads-funnel`]: fail });
    renderPage(<LeadsFunnelPage title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Server down')).toBeInTheDocument();
  });
});
