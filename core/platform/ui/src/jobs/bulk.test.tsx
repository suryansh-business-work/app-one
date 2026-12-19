import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { BULK_DELETE, BULK_RESTORE, canUndo, whichRecords } from '../engine/bulk.ts';
import { jobStarted, recordsChanged } from '../engine/happened.ts';
import type { Job } from '../engine/jobs.ts';
import { ModuleSection } from '../sections/ModuleSection.tsx';
import { FakeEventSource, stubEventSource } from '../test/eventSource.ts';
import { deals, definition } from '../test/fixtures.ts';
import { jobFixture } from '../test/jobs.ts';
import { mockApi, record, renderPage } from '../testing.tsx';
import { HeaderJobs } from './HeaderJobs.tsx';

const bulk = (extra: Partial<Job> = {}) => jobFixture({ kind: BULK_DELETE, label: 'Delete 2 deals', params: { module: 'deals' }, total: 2, succeeded: 0, percent: 0, ...extra });
const done = (extra: Partial<Job> = {}) => bulk({ status: 'completed', succeeded: 2, percent: 1, canCancel: false, finishedAt: new Date().toISOString(), ...extra });
const jobs = (...items: Job[]) => ({ items, total: items.length, page: 1, pageSize: 10 });
const deal = (id: string, name: string) => record({ name, stage: 'new' }, { id });
const page = (...items: ReturnType<typeof deal>[]) => ({ items, total: items.length, page: 1, pageSize: 25 });
const send = (job: Job) => act(() => { for (const stream of FakeEventSource.all) stream.send('job', job); });

describe('which records, and how long undo is there', () => {
  it('names the ticked rows, a range, or the whole list', () => {
    const query = { search: 'x', page: 3, pageSize: 25, sort: { field: 'name', dir: 'asc' as const }, filters: [{ field: 'stage', op: 'eq' as const, value: 'new' }] };
    const view = { q: 'x', 'f.stage': 'new', sort: 'name', dir: 'asc' };
    expect(whichRecords({ kind: 'rows', ids: ['a', 'b'], rows: [], count: 2 })).toEqual({ ids: ['a', 'b'] });
    expect(whichRecords({ kind: 'range', from: 2, to: 5, count: 4, query })).toEqual({ view, from: 2, to: 5, count: 4 });
    expect(whichRecords({ kind: 'all', count: 40, query })).toEqual({ view, count: 40 });
  });

  it('lets only the person who deleted take it back, once, for half an hour', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const job = done({ finishedAt: '2026-12-01T11:45:00Z' });
    expect(canUndo(job, now)).toBe(true);
    for (const not of [{ kind: 'x' }, { mine: false }, { status: 'running' as const }, { succeeded: 0 }, { result: { undone: true } }, { finishedAt: '2026-12-01T11:29:00Z' }]) {
      expect(canUndo({ ...job, ...not }, now)).toBe(false);
    }
  });
});

describe('deleting many records from a list', () => {
  it('chooses rows, deletes them as a job in the header, and takes it back', async () => {
    stubEventSource();
    const user = userEvent.setup();
    const api = mockApi({
      'GET /api/o/acme/m/deals': page(deal('r1', 'One'), deal('r2', 'Two'), deal('r3', 'Three')),
      'GET /api/o/acme/jobs': jobs(),
      'POST /api/o/acme/bulk-delete/deals': { status: 201, body: bulk() },
      'POST /api/o/acme/jobs/j1/undo': { status: 201, body: bulk({ id: 'j2', kind: BULK_RESTORE, label: 'Bring back 2 deals' }) },
    });
    renderPage(<><HeaderJobs /><ModuleSection module={deals} title="Deals" /></>);
    await screen.findByText('One');
    expect(screen.queryByRole('button', { name: /Background jobs/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Select One' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Two' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const sure = await screen.findByRole('dialog', { name: 'Delete 2 deals? You can undo it for half an hour.' });
    await user.click(within(sure).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to('POST /api/o/acme/bulk-delete/deals')[0]!.body).toEqual({ ids: ['r1', 'r2'] }));
    expect(await screen.findByRole('button', { name: 'Background jobs (1 running)' })).toBeInTheDocument();

    api.set('GET /api/o/acme/m/deals', page(deal('r3', 'Three')));
    act(() => recordsChanged('people'));
    send(done());
    expect(await screen.findByText('Done: Delete 2 deals')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('One')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.to('POST /api/o/acme/jobs/j1/undo')).toHaveLength(1));
    api.set('GET /api/o/acme/m/deals', page(deal('r1', 'One'), deal('r3', 'Three')));
    send(done({ id: 'j2', kind: BULK_RESTORE, label: 'Bring back 2 deals' }));
    expect(await screen.findByText('One')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: 'New deal' })).toBeInTheDocument();
    expect(await screen.findByText('One')).toBeInTheDocument();
  });

  it('asks for one record in the singular, and offers nothing where only the portal writes', async () => {
    stubEventSource();
    mockApi({ 'GET /api/o/acme/m/deals': page(deal('r1', 'One')) });
    const view = renderPage(<ModuleSection module={deals} title="Deals" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Select' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Select One' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('dialog', { name: 'Delete 1 deal? You can undo it for half an hour.' })).toBeInTheDocument();
    view.unmount();
    renderPage(<ModuleSection module={{ ...deals, writes: 'extension' }} title="Deals" />);
    await screen.findByText('One');
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
  });
});

describe('HeaderJobs', () => {
  it('says what stopped, and what could not be undone; a job that was over before is not told', async () => {
    stubEventSource();
    const old = done({ id: 'old', label: 'Delete 9 deals' });
    mockApi({
      'GET /api/o/acme/jobs': jobs(old, jobFixture({ id: 'mail', label: 'Send letters' })),
      'POST /api/o/acme/jobs/j1/undo': { status: 409, body: { error: 'Too late' } },
    });
    renderPage(<HeaderJobs />);
    expect(await screen.findByRole('button', { name: 'Background jobs (1 running)' })).toBeInTheDocument();
    send(jobFixture({ id: 'mail', label: 'Send letters', status: 'failed', canCancel: false }));
    expect(await screen.findByText('Stopped: Send letters')).toBeInTheDocument();
    expect(screen.queryByText('Done: Delete 9 deals')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    act(() => jobStarted(bulk()));
    send(bulk({ succeeded: 1 }));
    send(done({ failed: 1 }));
    await screen.findByText('Done: Delete 2 deals');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Too late')).toBeInTheDocument();
  });

  it('has Undo in the drawer too', async () => {
    stubEventSource();
    const api = mockApi({ 'GET /api/o/acme/jobs': jobs(done()), 'POST /api/o/acme/jobs/j1/undo': { status: 201, body: bulk({ id: 'j2', kind: BULK_RESTORE, label: 'Bring back 2 deals' }) } });
    renderPage(<HeaderJobs />, { definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Background jobs (0 running)' }));
    await userEvent.click(within(screen.getByRole('article', { name: 'Delete 2 deals' })).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('article', { name: 'Bring back 2 deals' })).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/jobs/j1/undo')).toHaveLength(1);
  });
});
