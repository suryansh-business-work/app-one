import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Dashboard as Answer } from './api.ts';
import { Dashboard, filled } from './Dashboard.tsx';
import { admin, API, member, pick, run } from './fixtures.ts';

// jsdom has no canvas.
vi.mock('react-chartjs-2', () => ({ Bar: () => null, Doughnut: () => null, Line: () => null }));

const READ = `GET ${API}/flow-dashboard`;
const answer = (over: Partial<Answer> = {}): Answer => ({
  live: 4, open: 2, approvals: 3, runs: 120, succeeded: 90, failed: 10, stopped: 5, tokens: 54000, changes: 33, steps: 400, seconds: 25,
  byDay: [], byWorkflow: [{ _id: 'w1', name: 'Lead triage', runs: 80, succeeded: 70, failed: 10 }], byTrigger: [{ _id: 'event', runs: 100 }, { _id: 'hand', runs: 20 }],
  failures: [], paused: false, pausedBy: '', pausedAt: null, ...over,
});
const show = (session = admin) => renderPage(<Dashboard title="Dashboard" />, { session });

it('has every day, also those without runs', () => {
  const days = filled([{ _id: '2026-12-01', runs: 2, succeeded: 2, failed: 0 }], 3, new Date(2026, 11, 2));
  expect(days.map((d) => [d._id, d.runs])).toEqual([['2026-11-30', 0], ['2026-12-01', 2], ['2026-12-02', 0]]);
});

it('shows what happened, for the time one picks', async () => {
  const api = mockApi({ [READ]: answer({ failures: [run('r5', { status: 'failed', error: 'No such lead.' })] }) });
  show();
  expect(await screen.findByText('90%')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '3' })).toHaveAttribute('href', '/o/acme/approvals');
  expect(screen.getByText('Busiest workflows')).toBeInTheDocument();
  const failures = within(screen.getByRole('table', { name: 'Latest failures' }));
  expect(failures.getByRole('link', { name: 'Lead triage' })).toHaveAttribute('href', '/o/acme/runs/r5');
  await pick('Over', '7 days');
  await waitFor(() => expect(api.calls.at(-1)!.query.get('days')).toBe('7'));
  expect(api.calls.at(-1)!.query.get('offset')).toBe(String(-new Date().getTimezoneOffset()));
});

it('says that everything is paused, with a way on for owners and admins', async () => {
  const resume = `POST ${API}/flow-settings/resume-all`;
  const api = mockApi({ [READ]: answer({ paused: true, pausedBy: 'dev@acme.com' }), [resume]: { ok: true } });
  const { unmount } = show(member);
  expect(await screen.findByText('Every workflow is paused by dev@acme.com.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Resume everything' })).not.toBeInTheDocument();
  expect(screen.getByText('Nothing failed.')).toBeInTheDocument();
  unmount();
  show();
  await screen.findByText(/Every workflow is paused/);
  api.set(READ, answer());
  await userEvent.click(screen.getByRole('button', { name: 'Resume everything' }));
  await waitFor(() => expect(screen.queryByText(/Every workflow is paused/)).not.toBeInTheDocument());
});

it('says when it cannot be read', async () => {
  const api = mockApi({ [READ]: { status: 500, body: { error: 'Broken' } } });
  show();
  expect(await screen.findByText('Broken')).toBeInTheDocument();
  api.set(READ, answer());
  await userEvent.click(screen.getByRole('button', { name: /again|retry/i }));
  expect(await screen.findByText('Live workflows')).toBeInTheDocument();
});
