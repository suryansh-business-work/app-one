import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EnvMatrix, PackageReport, Runtime } from './api.ts';
import { emptyPage, M, options, TECH } from './fixtures.ts';
import { Environments, PackageUpdates, RuntimeHealth } from './Operations.tsx';

const runtime = (hours: number): Runtime => ({
  hours,
  since: '2026-12-11T10:00:00Z',
  until: '2026-12-12T10:00:00Z',
  totals: { errors: 3, crashes: 1, warnings: 1, events: 5 },
  apps: [{ app: 'shop', errors: 2, crashes: 1, warnings: 1, lastAt: '2026-12-12T09:50:00Z' }],
  routes: [{ page: '/cart', failures: 2, lastAt: '2026-12-12T09:50:00Z', lastMessage: 'Cannot read total' }],
  operations: [],
  trend: { bucket: hours <= 48 ? 'hour' : 'day', points: [{ at: '2026-12-12T09:00:00Z', errors: 3, crashes: 1, warnings: 1 }] },
  deployments: [{ id: 'r1', release: '1.4.0', environment: 'production', date: '2026-12-12' }],
});

describe('Runtime health', () => {
  it('shows totals, apps, failing routes and releases, and changes the window', async () => {
    const api = mockApi({
      [`GET ${TECH}/runtime`]: (call: { query: URLSearchParams }) => runtime(Number(call.query.get('hours'))),
      [`GET ${M}/runtime-errors`]: emptyPage,
    });
    renderPage(<RuntimeHealth title="Runtime health" />, options());
    expect(await screen.findByText('Cannot read total')).toBeInTheDocument();
    expect(screen.getByText(/Released in this window: 1\.4\.0 \(production, 2026-12-12\)/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Errors per hour' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Window'));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    expect(await screen.findByRole('img', { name: 'Errors per day' })).toBeInTheDocument();
    expect(api.to(`GET ${TECH}/runtime`).map((c) => c.query.get('hours'))).toContain('168');
  });
});

describe('Package updates', () => {
  const report: PackageReport = {
    counts: { major: 1, internal: 1 },
    projects: [{ project: 'web', total: 2, outdated: 1, major: 1 }],
    items: [
      { ...record({ package: 'react', project: 'web', range: '^18.2.0', latest: '19.2.0', updateType: 'unknown' }, { id: 'p1' }), grade: 'major', stale: true },
      { ...record({ package: '@acme/ui', project: 'web', range: 'workspace:*', updateType: 'internal' }, { id: 'p2' }), grade: 'internal', stale: false },
    ],
  };

  it('lists what is behind and grades again', async () => {
    const api = mockApi({ [`GET ${TECH}/packages`]: report, [`POST ${TECH}/packages/refresh`]: { checked: 2, changed: 1 }, [`GET ${M}/package-updates`]: emptyPage });
    renderPage(<PackageUpdates title="Package updates" />, options());
    const behind = await screen.findByRole('table', { name: 'Behind' });
    expect(within(behind).getByText('react')).toBeInTheDocument();
    expect(within(behind).queryByText('@acme/ui')).not.toBeInTheDocument();
    expect(screen.getByText(/1 package has a stored grade that no longer matches/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Grade again' }));
    expect(await screen.findByText('Checked 2 packages; 1 changed grade.')).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/packages/refresh`)).toHaveLength(1);
  });
});

describe('Environments', () => {
  it('shows each key as set, missing or not used, never a value', async () => {
    const matrix: EnvMatrix = {
      environments: ['development', 'staging', 'production'],
      services: ['api'],
      missing: 1,
      rows: [{ service: 'api', name: 'DATABASE_URL', cells: {
        production: { id: 'k1', present: true, required: true, secret: true, rotatedOn: null },
        staging: { id: 'k2', present: false, required: true, secret: true, rotatedOn: null },
      } }],
    };
    mockApi({ [`GET ${TECH}/environments`]: matrix, [`GET ${M}/env-keys`]: emptyPage });
    renderPage(<Environments title="Environments" />, options());
    const table = await screen.findByRole('table', { name: 'Environment keys' });
    const row = within(table).getByText('DATABASE_URL').closest('tr')!;
    expect(within(row).getByText('Set')).toBeInTheDocument();
    expect(within(row).getByText('Missing')).toBeInTheDocument();
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(screen.getByText('1 required key has no value set.')).toBeInTheDocument();
  });
});
