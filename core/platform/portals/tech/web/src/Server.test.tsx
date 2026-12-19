import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseInfo, Reading } from './api.ts';
import { byteText } from './common.tsx';
import { options, pick, press, TECH } from './fixtures.ts';
import { Database, Server, upText } from './Server.tsx';

// No canvas here: the figures and their tables are what is looked at.
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const GB = 1024 ** 3;
const level = { usual: 41, peak: 88.5 };
const reading: Reading = {
  readable: true, days: 7,
  now: { cores: 4, cpu: 12.5, load: [0.5, 0.4, 0.3], memory: { used: 6 * GB, total: 8 * GB, percent: 75 }, swap: { used: 0, total: 0, percent: 0 }, disk: { used: 50 * GB, total: 100 * GB, percent: 50 }, upSeconds: 5 * 86_400, system: '6.8.0' },
  levels: { cpu: level, memory: level, disk: level, load: level },
  points: [{ at: '2026-12-18T10:00:00Z', cpu: 10, memory: 70, disk: 50, load: 1 }, { at: '2026-12-18T11:00:00Z', cpu: 20, memory: 75, disk: 50, load: 1 }],
  advice: [{ tone: 'success', text: 'The machine has room to spare: nothing needs changing.' }],
};

describe('Server', () => {
  it('shows the machine now, its levels and advice, and another window', async () => {
    const api = mockApi({ [`GET ${TECH}/server`]: reading });
    renderPage(<Server title="Server" />, options());
    expect(await screen.findByText('6 GB of 8 GB')).toBeInTheDocument();
    expect(screen.getByText('None set up')).toBeInTheDocument();
    expect(screen.getByText('Linux 6.8.0 · Up for 5 days')).toBeInTheDocument();
    expect(screen.getByText(/room to spare/)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Levels' })).getAllByText('88.5%')).toHaveLength(3);
    await pick(document.body, 'Window', 'Last 30 days');
    await waitFor(() => expect(api.to(`GET ${TECH}/server`).at(-1)?.query.get('days')).toBe('30'));
    const asked = api.to(`GET ${TECH}/server`).length;
    await press(document.body, 'Read again');
    await waitFor(() => expect(api.to(`GET ${TECH}/server`).length).toBeGreaterThan(asked));
  });

  it('says what it does not know, and when there is no reading at all', async () => {
    const now = { ...reading.now, disk: null, swap: { used: GB / 2, total: GB, percent: 50 }, upSeconds: null, system: null };
    const api = mockApi({ [`GET ${TECH}/server`]: { ...reading, now, points: [], advice: [] } });
    const { unmount } = renderPage(<Server title="Server" />, options());
    expect(await screen.findByText(/No reading yet/)).toBeInTheDocument();
    expect(screen.getByText('The database does not say')).toBeInTheDocument();
    expect(screen.getByText('512 MB of 1 GB')).toBeInTheDocument();
    unmount();
    api.set(`GET ${TECH}/server`, { readable: false });
    renderPage(<Server title="Server" />, options());
    expect(await screen.findByText(/This server cannot be read/)).toBeInTheDocument();
  });

  it('words sizes and times', () => {
    expect([0, 900, 1536, 5 * 1024 ** 4, 3 * 1024 ** 5].map(byteText)).toEqual(['0 B', '900 B', '1.5 KB', '5 TB', '3072 TB']);
    expect(upText(3 * 3600)).toBe('Up for 3 hours');
  });
});

describe('Database', () => {
  const one = { parts: 12, records: 340, data: 2048, stored: 1024, indexes: 512 };
  const info: DatabaseInfo = {
    health: { answers: true, ms: 3, version: '8.0.4', upSeconds: 90_000, connections: { current: 18, available: 800 } },
    disk: { used: GB, total: 4 * GB, percent: 25 }, own: 'tech', chosen: 'tech',
    databases: [{ name: 'tech', ...one }, { name: 'crm', parts: null, records: null, data: null, stored: null, indexes: null }],
    collections: [{ name: 'issues', ...one }], collectionCount: 1,
  };

  it('shows health, every database and the collections of one', async () => {
    const api = mockApi({ [`GET ${TECH}/database`]: info });
    renderPage(<Database title="Database" />, options());
    expect(await screen.findByText('800 more can open')).toBeInTheDocument();
    expect(screen.getByText('Up for 25 hours')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'tech (this portal)', pressed: true })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Collections' })).getByText('2 KB')).toBeInTheDocument();
    api.set(`GET ${TECH}/database`, { ...info, chosen: 'crm', collections: [{ ...info.databases[1]!, name: 'leads' }], collectionCount: 140 });
    await press(document.body, 'crm');
    expect(await screen.findByText('Collections of crm')).toBeInTheDocument();
    expect(screen.getByText('The first 1 of 140.')).toBeInTheDocument();
    expect(api.to(`GET ${TECH}/database`).at(-1)?.query.get('name')).toBe('crm');
    await press(document.body, 'Ask again');
    await waitFor(() => expect(api.to(`GET ${TECH}/database`)).toHaveLength(3));
  });

  it('says when it does not answer, and what it may not ask', async () => {
    mockApi({ [`GET ${TECH}/database`]: { ...info, health: { answers: false, ms: 5000, version: null, upSeconds: null, connections: null }, disk: null, collections: [], collectionCount: 0 } });
    renderPage(<Database title="Database" />, options());
    expect(await screen.findByText('The database does not answer.')).toBeInTheDocument();
    expect(screen.getByText('This portal may not ask')).toBeInTheDocument();
    expect(screen.getByText('Nothing is stored in it yet.')).toBeInTheDocument();
  });
});
