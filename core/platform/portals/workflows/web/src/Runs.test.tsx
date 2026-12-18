import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import type { RunLine } from './api.ts';
import { admin, API, catalog, pick, run, runDetail } from './fixtures.ts';
import { RunList, Runs } from './Runs.tsx';

const LIST = `GET ${API}/flow-runs`;
const page = (items: RunLine[], total = items.length) => ({ items, total, page: 1, pageSize: 25 });

it('lists runs and filters them', async () => {
  const api = mockApi({ [LIST]: page([
    run('r1', { test: true, seconds: null }), run('r2', { trigger: 'event', triggerLabel: 'crm.leads.created', startedBy: '', status: 'failed', error: 'No such lead.' }),
    run('r3', { status: 'running', finishedAt: null }),
  ], 60) });
  renderPage(<Runs title="Runs" />, { session: admin, path: '/o/acme/runs' });
  expect(await screen.findByText('No such lead.')).toBeInTheDocument();
  expect(screen.getByText('crm.leads.created')).toBeInTheDocument();
  expect(screen.getByText('Test')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'Lead triage' })[1]).toHaveAttribute('href', '/o/acme/runs/r2');
  const last = () => Object.fromEntries(api.calls.at(-1)!.query);
  await userEvent.click(screen.getByRole('button', { name: /next page/i }));
  await waitFor(() => expect(last()).toMatchObject({ page: '2', status: '', test: 'false' }));
  await pick('Status', 'Not ended');
  await waitFor(() => expect(last()).toMatchObject({ page: '1', status: 'open' }));
  await pick('Started by', 'Schedule');
  await userEvent.click(screen.getByRole('switch', { name: 'Tests' }));
  await waitFor(() => expect(last()).toMatchObject({ trigger: 'schedule', test: 'true' }));
});

it('lists the runs of one workflow by their time', async () => {
  const api = mockApi({ [LIST]: page([run('r1')]) });
  renderPage(<RunList workflow="w1" />, { session: admin });
  expect(await screen.findByRole('link', { name: /^Run of/ })).toBeInTheDocument();
  expect(api.calls[0].query.get('workflow')).toBe('w1');
  expect(screen.queryByRole('button', { name: /next page/i })).not.toBeInTheDocument();
});

it('can be empty or fail', async () => {
  const api = mockApi({ [LIST]: { status: 500, body: { error: 'Broken' } } });
  renderPage(<RunList />, { session: admin });
  expect(await screen.findByText('Broken')).toBeInTheDocument();
  api.set(LIST, page([]));
  await userEvent.click(screen.getByRole('button', { name: /again|retry/i }));
  expect(await screen.findByText('No runs here yet.')).toBeInTheDocument();
});

it('opens the run in the address', async () => {
  mockApi({ [`${LIST}/r1`]: runDetail(), [`GET ${API}/flow-catalog`]: catalog });
  renderPage(<Runs title="Runs" />, { session: admin, path: '/o/acme/runs/r1' });
  expect(await screen.findByRole('heading', { name: 'Lead triage', level: 1 })).toBeInTheDocument();
});
