import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ReportDetail, ReportSummary } from './api.ts';
import { emptyPage, fill, gone, M, options, pick, press, TECH } from './fixtures.ts';
import { Reports } from './Reports.tsx';

const LIST = `${M}/status-reports`;
const ONE = `${TECH}/reports/r1`;
const picture = { id: 'f1', name: 'cart.png', mime: 'image/png', size: 900 };
const report = record({ summary: 'Cannot pay', details: 'The button does nothing', status: 'open', severity: 'critical', service: 'Shop', reportedBy: 'ana@example.com', screenshots: [picture] }, { id: 'r1', version: 2 });
const summary: ReportSummary = { open: 3, investigating: 1, urgent: 2, newToday: 1, services: [{ name: 'Shop', count: 4 }] };
const detail: ReportDetail = { report, similar: [record({ summary: 'Cart is empty', status: 'open' }, { id: 'r2' })], history: [{ id: 'h1', what: 'Looking into it', by: 'olga@acme.com', at: '2026-12-18T10:00:00Z' }] };
const routes = { [`GET ${TECH}/reports/summary`]: summary, [`GET ${LIST}`]: { ...emptyPage, items: [report], total: 1 }, [`GET ${ONE}`]: detail };
const page = () => renderPage(<Reports title="Status reports" />, options());

async function open() {
  page();
  await userEvent.click(await screen.findByText('Cannot pay'));
  const drawer = await screen.findByRole('dialog', { name: 'Problem report' });
  await within(drawer).findByText('The button does nothing');
  return drawer;
}

describe('Problem reports', () => {
  it('shows the figures and opens a report with its picture and the like reports', async () => {
    const bare = record({ summary: 'Cart is empty', status: 'resolved', severity: 'low', resolution: 'Restarted', closedAt: '2026-12-19T09:00:00Z', incident: 'i1', issue: 'x1' }, { id: 'r2', refs: { incident: { id: 'i1', title: 'Shop is down', deleted: false }, issue: { id: 'x1', title: 'Fix the cart', deleted: false } } });
    mockApi({ ...routes, [`GET ${TECH}/reports/r2`]: { report: bare, similar: [], history: [] } });
    const drawer = await open();
    expect(screen.getByText('Reported most in 30 days: Shop (4)')).toBeInTheDocument();
    expect(within(drawer).getByRole('img', { name: 'cart.png' }).closest('a')).toHaveAttribute('href', '/api/o/acme/files/f1');
    expect(within(drawer).getByText('Looking into it')).toBeInTheDocument();
    await press(drawer, 'Cart is empty');
    expect(await within(drawer).findByText('Shop is down')).toBeInTheDocument();
    for (const text of ['No more was said.', 'No other.', 'Nobody worked on it yet.', 'Fix the cart']) expect(within(drawer).getByText(text)).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Make an incident' })).not.toBeInTheDocument();
    await press(drawer, 'Close');
    await gone();
  });

  it('closes a report only with words, and says when somebody was faster', async () => {
    const api = mockApi({ ...routes, [`PUT ${ONE}`]: detail });
    const drawer = await open();
    await pick(drawer, 'State', 'Resolved');
    await pick(drawer, 'Severity', 'High');
    await press(drawer, 'Save');
    expect(await within(drawer).findByText('Say what helped, or why nothing is done.')).toBeInTheDocument();
    fill(drawer, 'What helped, or why nothing is done', 'Restarted the shop');
    await press(drawer, 'Save');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${ONE}`)[0]?.body).toEqual({ status: 'resolved', severity: 'high', resolution: 'Restarted the shop', version: 2 });
    api.set(`PUT ${ONE}`, { status: 409, body: { error: 'Somebody changed it.' } });
    await press(drawer, 'Save');
    expect(await screen.findByText('Somebody changed it.', {}, { timeout: 10_000 })).toBeInTheDocument();
  }, 20_000);

  it('makes an incident and an issue, and deletes after asking', async () => {
    const api = mockApi({ ...routes, [`POST ${ONE}/incident`]: detail, [`POST ${ONE}/issue`]: detail, [`DELETE ${LIST}/r1`]: { status: 204 } });
    const drawer = await open();
    await press(drawer, 'Make an incident');
    await press(drawer, 'Make an issue');
    await waitFor(() => expect(api.to(`POST ${ONE}/issue`)).toHaveLength(1));
    expect(api.to(`POST ${ONE}/incident`)).toHaveLength(1);
    for (const answer of ['Cancel', 'Delete']) {
      await press(drawer, 'Delete');
      await press(await screen.findByRole('dialog', { name: 'Delete this report?' }), answer);
      await gone('Delete this report?');
    }
    await gone();
    expect(api.to(`DELETE ${LIST}/r1`)[0]?.query.get('version')).toBe('2');
  }, 20_000);

  it('takes a report of a colleague', async () => {
    const api = mockApi({ ...routes, [`GET ${TECH}/reports/summary`]: { ...summary, services: [] }, [`GET ${LIST}`]: emptyPage, [`POST ${LIST}`]: { status: 422, body: { error: 'Check the form.', fields: { summary: 'Summary is required' } } } });
    page();
    expect(await screen.findByText('Nobody reported a problem.')).toBeInTheDocument();
    await press(document.body, 'Report a problem');
    await press(screen.getByRole('dialog'), 'Cancel');
    await gone();
    await press(document.body, 'Report a problem');
    const dialog = screen.getByRole('dialog');
    await press(dialog, 'Report');
    expect(await within(dialog).findByText('Summary is required')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Summary/ }), 'Slow');
    api.set(`POST ${LIST}`, { status: 201, body: report });
    await press(dialog, 'Report');
    await gone();
    expect(api.to(`POST ${LIST}`)[1]?.body).toEqual({ values: { summary: 'Slow', severity: 'medium', screenshots: [], reportedBy: 'olga@acme.com' } });
  });
});
