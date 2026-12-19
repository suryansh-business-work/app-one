import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Code } from './Code.tsx';
import { API, codeReport, definition, member, PROJECTS } from './fixtures.ts';

vi.mock('react-chartjs-2', () => import('./test/charts.tsx'));

const LIST = `GET ${API}/code-quality`;
const open = () => renderPage(<Code title="Code quality" />, { definition, session: member, path: '/o/acme/code' });

describe('Code quality', () => {
  it('shows the newest report of each tool with its findings and its history', async () => {
    const issue = { type: 'bug', severity: 'major', message: 'Always true', rule: 'ts:S1', file: 'src/cart.ts', line: 12, link: 'https://sonar.example.com/1' };
    const sonar = codeReport({ issues: [issue, { ...issue, message: 'Too long', severity: '', link: '' }, { ...issue, message: 'In general', file: '', line: null }] });
    const lint = codeReport({
      id: 'q2', tool: 'Linter', gate: 'passed', link: '', commit: '', bugs: null, vulnerabilities: null, hotspots: null, smells: 4, duplicationPercent: null, coveragePercent: null, lines: null, debtMinutes: null,
    });
    const api = mockApi({ ...PROJECTS, [LIST]: { newest: [sonar, lint], history: [codeReport({ id: 'q0', bugs: 5 }), sonar, lint], branches: ['main', 'feature'] } });
    open();
    const table = await screen.findByRole('table', { name: 'Findings of SonarQube' });
    expect(within(table).getAllByRole('link', { name: 'src/cart.ts:12' })).toHaveLength(1);
    expect(within(table).getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://sonar.example.com/1');
    expect(within(table).getAllByText('Major')).toHaveLength(2);
    expect(screen.getByText('4 min 0 s')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in CI' })).toHaveAttribute('href', 'https://ci.example.com/scan/1');
    expect(screen.getByText('Gate passed')).toBeInTheDocument();
    expect(screen.getByText('The report named no single findings.')).toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'SonarQube over time' })).findByText(/,\[5,2\]\]$/)).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Branch' }));
    await userEvent.click(await screen.findByRole('option', { name: 'All branches' }));
    await waitFor(() => expect(Object.fromEntries(api.to(LIST).at(-1)!.query)).toEqual({ project: 'p1', branch: '' }));
  });

  it('says how to send the first report, after an error', async () => {
    const api = mockApi({ ...PROJECTS, [LIST]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(LIST, { newest: [], history: [], branches: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No code report of this branch yet/)).toBeInTheDocument();
  });
});
