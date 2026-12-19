import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Endpoint, SpeedRow } from './api.ts';
import { API, brief, choices, definition, member, PROJECTS } from './fixtures.ts';
import { errorRate } from './Figures.tsx';
import { slower, Speed, tone } from './Speed.tsx';

const LIST = `GET ${API}/speed`;
const open = () => renderPage(<Speed title="API speed" />, { definition, session: member, path: '/o/acme/speed' });
const endpoint = (over: Partial<Endpoint> = {}): Endpoint => ({ name: 'GET /orders', count: 1000, errors: 2, p50Ms: 40, p95Ms: 300, p99Ms: 700, ...over });
const row = (over: Partial<SpeedRow> = {}): SpeedRow => ({ ...endpoint(), before: endpoint({ p95Ms: 120 }), ...over });

describe('API speed', () => {
  it('knows what is slower and what to look at', () => {
    expect([slower(row()), slower(row({ p95Ms: null })), slower(row({ before: null })), slower(row({ before: endpoint({ p95Ms: null }) }))]).toEqual([180, null, null, null]);
    expect([tone(row()), tone(row({ errors: 50 })), tone(row({ before: null })), tone(row({ p95Ms: 1000, before: endpoint({ p95Ms: 890 }) }))]).toEqual(['warn', 'bad', undefined, undefined]);
    expect(errorRate(endpoint({ count: 0, errors: 0 }))).toBe(0);
  });

  it('shows every address beside the run before', async () => {
    const api = mockApi({
      ...PROJECTS, [`GET ${API}/run-choices`]: choices,
      [LIST]: { run: brief({ title: 'Load on main' }), before: brief({ id: 'r0', title: 'Load before' }), items: [row(), row({ name: 'GET /health', errors: 0, p95Ms: 10, before: null })] },
    });
    open();
    const line = within(await screen.findByRole('table', { name: 'Speed of each address' })).getByText('GET /orders').closest('tr')!;
    expect(within(line).getByText('0.2%')).toBeInTheDocument();
    expect(within(line).getByText('+180 ms')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Load on main' })).toHaveAttribute('href', '/o/acme/runs?run=r1');
    expect(screen.getByRole('link', { name: 'Load before' })).toBeInTheDocument();
    expect(screen.getByText('0.1%')).toBeInTheDocument();
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Kind' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Unit' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Branch' }));
    await userEvent.click(await screen.findByRole('option', { name: 'main' }));
    await waitFor(() => expect(Object.fromEntries(api.to(LIST).at(-1)!.query)).toEqual({ project: 'p1', kind: 'unit', branch: 'main' }));
  });

  it('says when there is no earlier run, after an error', async () => {
    const api = mockApi({ ...PROJECTS, [LIST]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(LIST, { run: brief(), before: null, items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/no earlier run to compare it with/)).toBeInTheDocument();
  });

  it('says how to send the addresses', async () => {
    mockApi({ ...PROJECTS, [LIST]: { run: null, before: null, items: [] } });
    open();
    expect(await screen.findByText(/No run measured the addresses/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect your CI' })).toHaveAttribute('href', '/o/acme/ci?selectedtab=format');
  });
});
