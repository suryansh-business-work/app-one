import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, brief, choices, definition, member, verdict } from './fixtures.ts';
import { Quality } from './Quality.tsx';

const open = (path = '/o/acme/quality') => renderPage(<Quality title="Release confidence" />, { definition, session: member, path });
const trend = { [`GET ${API}/run-choices`]: choices, [`GET ${API}/trend`]: { items: [brief()] } };

vi.mock('react-chartjs-2', () => import('./test/charts.tsx'));

describe('Release confidence', () => {
  it('shows a score, a level and the blockers per project, and opens one', async () => {
    const risky = verdict({
      score: null, level: 'unknown', ready: false, blockers: ['Unit tests on main: 2 tests failed.'], project: { id: 'p2', name: 'Website', mainBranch: 'main' }, runs: [],
      coverage: null, openBugs: {},
    });
    mockApi({ ...trend, [`GET ${API}/quality`]: (call: { query: URLSearchParams }) => (call.query.get('project') ? risky : { items: [verdict(), risky], more: 3, high: 85, medium: 60 }) });
    open();
    expect(await screen.findByText('High confidence')).toBeInTheDocument();
    expect(screen.getByText('Ready to release')).toBeInTheDocument();
    expect(screen.getByText('91')).toBeInTheDocument();
    expect(screen.getByText('1 in the way')).toBeInTheDocument();
    expect(screen.getByText('3 more projects are not shown. Archive the ones you no longer test.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Website' }));
    expect(await screen.findByRole('heading', { name: 'Website', level: 1 })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'In the way' })).getByText(/2 tests failed/)).toBeInTheDocument();
    expect(screen.getByText(/No run on the main branch yet/)).toBeInTheDocument();
  });

  it('explains the score of one project', async () => {
    const api = mockApi({ ...trend, [`GET ${API}/quality`]: verdict() });
    open('/o/acme/quality?project=p1');
    const signals = await screen.findByRole('table', { name: 'Signals' });
    expect(within(signals).getByText('Not counted')).toBeInTheDocument();
    expect(within(signals).getByText('No manual run has results yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Unit tests on main' })).toHaveAttribute('href', '/o/acme/runs?run=r1');
    expect(screen.queryByRole('list', { name: 'In the way' })).not.toBeInTheDocument();
    expect(screen.getByText('High bugs open').closest('div')!.parentElement).toHaveTextContent('2');
    expect(await screen.findByText('Pass rate', { selector: 'h1,h2,h3,h4,h5,h6' })).toBeInTheDocument();
    expect(api.to(`GET ${API}/trend`)[0]?.query.get('branch')).toBe('main');
  });

  it('says what to do without projects, and lets a failed load be tried again', async () => {
    const api = mockApi({ [`GET ${API}/quality`]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(`GET ${API}/quality`, { items: [], more: 0, high: 85, medium: 60 });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Add the first project under/)).toBeInTheDocument();
  });

  it('says why one project could not be shown', async () => {
    mockApi({ [`GET ${API}/quality`]: { status: 404, body: { error: 'This project is gone.' } } });
    open('/o/acme/quality?project=gone');
    expect(await screen.findByText('This project is gone.')).toBeInTheDocument();
  });
});
