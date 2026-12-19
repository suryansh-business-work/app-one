import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, brief, codeReport, definition, front, member, verdict } from './fixtures.ts';
import { Overview } from './Overview.tsx';

vi.mock('react-chartjs-2', () => import('./test/charts.tsx'));

const open = () => renderPage(<Overview title="Overview" />, { definition, session: member });
const FRONT = `GET ${API}/front`;
const QUALITY = `GET ${API}/quality`;
const SUMMARY = `GET ${API}/summary`;
const summary = {
  kpis: [], charts: [{ id: 'runs', title: 'Runs by status', description: '', type: 'bar', axis: 'category', labels: ['Passed'], series: [{ key: 'runs', label: 'Runs', data: [4] }], format: 'number' }],
};

describe('The overview', () => {
  it('shows projects, failed runs, crashed screens, open runs, scans and charts', async () => {
    const unknown = verdict({ score: null, blockers: ['Unit tests on main: 2 tests failed.'], project: { id: 'p2', name: 'Website', mainBranch: 'main' } });
    mockApi({
      [FRONT]: front({
        failed: [brief({ id: 'r9', title: 'E2E on main', failed: 2 })],
        manual: {
          open: 2, items: [
            { id: 'm1', name: 'Release 5', dueDate: '2026-12-20', total: 3, left: 1, failed: 1, projectName: 'Shop' },
            { id: 'm2', name: 'Release 6', dueDate: '', total: 2, left: 2, failed: 0, projectName: null },
          ],
        },
        code: [codeReport(), codeReport({ id: 'q2', project: 'p2', projectName: 'Website', gate: '', bugs: null, vulnerabilities: null })],
      }),
      [QUALITY]: { items: [verdict(), unknown], more: 0, high: 85, medium: 60 }, [SUMMARY]: summary,
    });
    open();
    const projects = await screen.findByRole('table', { name: 'Projects' });
    expect(within(projects).getByRole('link', { name: 'Shop' })).toHaveAttribute('href', '/o/acme/quality?project=p1');
    expect(within(projects).getByText('91')).toBeInTheDocument();
    expect(within(projects).getByText('Nothing')).toBeInTheDocument();
    expect(within(projects).getByText('Unit tests on main: 2 tests failed.')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Failed runs' })).getByRole('link', { name: 'E2E on main' })).toHaveAttribute('href', '/o/acme/runs?run=r9');
    expect(within(screen.getByRole('table', { name: 'Crashed screens' })).getByText('/checkout')).toBeInTheDocument();
    const manual = screen.getByRole('table', { name: 'Open manual runs' });
    expect(within(manual).getByText('1 of 3')).toBeInTheDocument();
    expect(within(manual).getByText('—')).toBeInTheDocument();
    const scans = screen.getByRole('table', { name: 'Code quality' });
    expect(within(scans).getByText('Gate failed')).toBeInTheDocument();
    expect(within(scans).getByText('No gate')).toBeInTheDocument();
    expect(screen.getByText('3 of them serious')).toBeInTheDocument();
    expect(await screen.findByText('Runs by status')).toBeInTheDocument();
  });

  it('says what is missing while nothing was sent', async () => {
    mockApi({ [FRONT]: front({ openBugs: {}, screens: [], crashed: 0 }), [QUALITY]: { items: [], more: 0, high: 85, medium: 60 }, [SUMMARY]: { kpis: [], charts: [] } });
    open();
    expect(await screen.findByText(/Add the first project under/)).toBeInTheDocument();
    for (const text of [/No run failed in the last 14 days/, /No screen stopped working/, /No manual run is open/, /has not sent a code report/, /^0 of them serious/]) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('lets each part be tried again', async () => {
    const down = (error: string) => ({ status: 500, body: { error } });
    const api = mockApi({ [FRONT]: down('No figures now.'), [QUALITY]: down('No scores now.'), [SUMMARY]: summary });
    open();
    expect(await screen.findByText('No figures now.')).toBeInTheDocument();
    api.set(FRONT, front());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No scores now.')).toBeInTheDocument();
  });
});
