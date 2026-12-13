import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Activity } from './Activity.tsx';
import type { Run } from './api.ts';
import { API, definition, member } from './fixtures.ts';

const run: Run = {
  id: 'r1', workflow: 'publishing', name: 'Scheduled posts', trigger: 'schedule', status: 'partial', startedAt: '2026-12-12T06:30:00Z', finishedAt: '2026-12-12T06:30:02Z', seconds: 2,
  steps: [{ label: 'Launch', ok: true, detail: 'Sent to the publishing queue' }, { label: 'Teaser', ok: false, detail: 'This record was changed a moment ago.' }],
};

describe('Activity', () => {
  it('says when nothing ran yet', async () => {
    mockApi({ [`GET ${API}/runs`]: { items: [], total: 0, page: 1, pageSize: 50, failedThisWeek: 0 } });
    renderPage(<Activity title="Activity" />, { definition, session: member });
    expect(await screen.findByText(/No runs yet/)).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    mockApi({ [`GET ${API}/runs`]: { status: 500, body: { error: 'Runs are not available' } } });
    renderPage(<Activity title="Activity" />, { definition, session: member });
    expect(await screen.findByText('Runs are not available')).toBeInTheDocument();
  });

  it('lists runs, opens their steps and filters by status', async () => {
    const api = mockApi({ [`GET ${API}/runs`]: { items: [run], total: 120, page: 1, pageSize: 50, failedThisWeek: 3 } });
    renderPage(<Activity title="Activity" />, { definition, session: member });
    expect(await screen.findByText('Scheduled posts')).toBeInTheDocument();
    expect(screen.getByText('3 failed this week')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '2 steps' }));
    expect(screen.getByText('Teaser: This record was changed a moment ago.')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'Failed' }));
    await screen.findByText('Scheduled posts');
    expect(api.to(`GET ${API}/runs`).at(-1)?.query.get('status')).toBe('failed');
  });
});

describe('Activity, more', () => {
  it('names unknown workflows and manual runs, hides steps and pages through runs', async () => {
    const manual: Run = { ...run, id: 'r2', workflow: 'custom-job', name: 'Custom job', trigger: 'manual', status: 'completed', steps: [{ label: 'Only', ok: true, detail: 'Done' }] };
    const api = mockApi({ [`GET ${API}/runs`]: { items: [manual], total: 120, page: 1, pageSize: 50, failedThisWeek: 0 } });
    renderPage(<Activity title="Activity" />, { definition, session: member });
    expect(await screen.findByText(/custom-job · By hand/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '1 step' }));
    expect(screen.getByText('Only: Done')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide steps' }));
    await waitFor(() => expect(screen.queryByText('Only: Done')).toBeNull());
    expect(screen.getByRole('button', { name: 'Newer' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    expect(await screen.findByText('Page 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Older' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    expect(api.to(`GET ${API}/runs`).at(-1)?.query.get('page')).toBe('2');
  });
});
