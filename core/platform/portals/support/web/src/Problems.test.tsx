import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { agent, API, M, page, settings, ticket } from './fixtures.ts';
import { Problems } from './Problems.tsx';

const report = record(
  { reportNo: 'RPT-000001', reporter: 'Asha', email: 'asha@example.com', category: 'Bug', message: 'The map does not load.', platform: 'android', deviceModel: 'Pixel 8', status: 'open', screenshots: [{ id: 'f1', name: 'map.png', mime: 'image/png', size: 10 }] },
  { id: 'p1', version: 4 },
);
const list = () => renderPage(<Problems title="Reported problems" />, { session: agent });
const detail = () => renderPage(<Problems title="Reported problems" />, { session: agent, path: '/o/acme?problem=p1' });

describe('Reported problems', () => {
  it('lists open reports', async () => {
    const api = mockApi({ [`GET ${M('problems')}`]: page([report]) });
    list();
    expect(await screen.findByText('RPT-000001')).toBeInTheDocument();
    expect(screen.getByText('Android')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('open');
  });

  it('takes a report down with the categories and length from Settings', async () => {
    const api = mockApi({
      [`GET ${M('problems')}`]: page([]),
      [`GET ${API}/settings`]: settings,
      [`POST ${API}/problems`]: { problem: report },
      [`GET ${M('problems')}/p1`]: report,
    });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText("What's going on?")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What happened'), 'Broken');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(await within(dialog).findByText('Say who reported it')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick a category')).toBeInTheDocument();
    expect(within(dialog).getByText('Please write at least 10 characters')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Category'));
    expect(screen.queryByRole('option', { name: 'Old' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Bug' }));
    await userEvent.type(within(dialog).getByLabelText('Reporter'), 'Asha');
    await userEvent.type(within(dialog).getByLabelText('What happened'), ' map on the home screen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('RPT-000001 · Bug')).toBeInTheDocument();
    expect(api.to(`POST ${API}/problems`)[0]?.body).toEqual({ reporter: 'Asha', email: '', category: 'BUG', message: 'Broken map on the home screen', platform: 'web' });
  });

  it('shows the report, its screenshots and moves its status with the version', async () => {
    const api = mockApi({
      [`GET ${M('problems')}/p1`]: report,
      [`PUT ${M('problems')}/p1`]: record({ ...report.values, status: 'resolved' }, { id: 'p1', version: 5 }),
    });
    detail();
    expect(await screen.findByText('The map does not load.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'map.png' })).toHaveAttribute('src', '/api/o/acme/files/f1');
    expect(screen.getByText('Pixel 8')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Status'));
    await userEvent.click(screen.getByRole('option', { name: 'Resolved' }));
    await waitFor(() => expect(api.to(`PUT ${M('problems')}/p1`)).toHaveLength(1));
    const body = api.to(`PUT ${M('problems')}/p1`)[0]?.body as { values: Record<string, unknown>; version: number };
    expect(body.version).toBe(4);
    expect(body.values.status).toBe('resolved');
  });

  it('opens a follow-up ticket and links it', async () => {
    const api = mockApi({
      [`GET ${M('problems')}/p1`]: report,
      [`POST ${API}/tickets`]: { ticket },
      [`PUT ${M('problems')}/p1`]: record({ ...report.values, status: 'in-review', ticket: 't1' }, { id: 'p1', version: 5 }),
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Open a ticket' }));
    expect(await screen.findByText('Followed up as a ticket.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/tickets`)[0]?.body).toMatchObject({ subject: 'RPT-000001 Bug', customer: 'Asha', category: 'bug', channel: 'app', description: 'The map does not load.' });
    expect((api.to(`PUT ${M('problems')}/p1`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({ ticket: 't1', status: 'in-review' });
  });

  it('shows a report that failed to load', async () => {
    mockApi({ [`GET ${M('problems')}/p1`]: { status: 404, body: { error: 'This record does not exist.' } } });
    detail();
    expect(await screen.findByText('This record does not exist.')).toBeInTheDocument();
  });
});
