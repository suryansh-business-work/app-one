import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorLogs, LogsExplorer } from './Explorer.tsx';
import { asked, asMember, definition, found, liveEvents, SEARCH } from './fixtures.ts';
import { EXPORT_LIMIT } from './LogsTable.tsx';

const LIST = SEARCH('telemetry');
const crash = record({
  summary: 'Checkout / Pay', level: 'error', environment: 'production', platform: 'web', app: 'shop', page: 'Checkout', component: 'Pay',
  errorName: 'TypeError', message: 'x is undefined', stack: 'at pay (pay.ts:3)', data: '{"kind":"network","code":"E_TIMEOUT"}',
  userEmail: 'ravi@shop.in', os: 'Android 15', logId: 'L-1', group: 'g1', occurredAt: '2026-12-12T09:00:00Z',
}, { id: 'log1' });
const page = (items = [crash]) => found(items);

afterEach(() => window.history.replaceState(null, '', '/'));

describe('Logs explorer', () => {
  it('lists logs by level and opens one on its own page', async () => {
    const api = mockApi({ [LIST]: page(), 'GET /api/o/acme/m/telemetry/log1': crash });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    expect(await screen.findByText('Checkout / Pay')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Warning' }));
    const level = { field: 'level', op: 'eq', value: 'warn' };
    await waitFor(() => expect(asked(api.to(LIST).at(-1)).filters).toEqual([level]));
    await userEvent.click(screen.getByRole('button', { name: 'Filter by environment' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Production' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(asked(api.to(LIST).at(-1)).filters).toEqual(expect.arrayContaining([level, { field: 'environment', op: 'in', values: ['production'] }])));

    await userEvent.click(await screen.findByText('Checkout / Pay'));
    expect(await screen.findByRole('heading', { name: 'Checkout / Pay' })).toBeInTheDocument();
    expect(window.location.search).toContain('log=log1');
    expect(screen.getByText('TypeError')).toBeInTheDocument();
    expect(screen.getByText('ravi@shop.in')).toBeInTheDocument();
    expect(screen.getByText('Android 15')).toBeInTheDocument();
    expect(screen.getByText('E_TIMEOUT')).toBeInTheDocument();
    expect(screen.getByLabelText('Stack trace')).toHaveTextContent('at pay (pay.ts:3)');
    expect(screen.getByLabelText('Data')).toHaveTextContent('"kind": "network"');
    expect(screen.getByText('Log id L-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All errors of this kind' })).toHaveAttribute('href', '/o/acme/error-groups?error=g1');

    await userEvent.click(screen.getByRole('button', { name: 'Back to the logs' }));
    expect(window.location.search).not.toContain('log=');
    expect(await screen.findByRole('tab', { name: 'All' })).toBeInTheDocument();
  });

  it('opens the log named in the address, and says when it is gone', async () => {
    window.history.replaceState(null, '', '/?log=gone');
    mockApi({ 'GET /api/o/acme/m/telemetry/gone': { status: 404, body: { error: 'That log does not exist.' } } });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    expect(await screen.findByText('That log does not exist.')).toBeInTheDocument();
  });

  it('imports a logs file in parts and reloads the list', async () => {
    const api = mockApi({ [LIST]: page([]), 'POST /api/o/acme/telemetry/import': { created: 1, skipped: 1 } });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    expect(await screen.findByText(/No logs yet/)).toBeInTheDocument();
    const logs = [{ app: 'shop', level: 'error', page: 'Checkout', component: 'Pay' }, { app: 'shop', level: 'info', page: 'Home', component: 'Nav', logId: 'L-9' }];
    const file = new File([JSON.stringify({ dashapp_logs_export: 1, logs })], 'logs.json', { type: 'application/json' });
    await userEvent.upload(screen.getByLabelText('Logs file'), file);
    expect(await screen.findByText('Imported 1 logs; 1 were already here.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/telemetry/import')[0]?.body).toEqual({ dashapp_logs_export: 1, logs });
    await waitFor(() => expect(api.to(LIST).length).toBeGreaterThan(1));
  });

  it('refuses a bad file before sending anything', async () => {
    const api = mockApi({ [LIST]: page([]) });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText(/No logs yet/);
    await userEvent.upload(screen.getByLabelText('Logs file'), new File(['{"logs": [{"app": "shop"}]}'], 'bad.json', { type: 'application/json' }));
    expect(await screen.findByText('One of the logs is missing its app, level, page or component, so nothing was imported.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/telemetry/import')).toHaveLength(0);
  });

  it('lets members export but not import', async () => {
    const api = mockApi({ [LIST]: page() });
    const createObjectURL = vi.fn(() => 'blob:logs');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderPage(<LogsExplorer title="Logs explorer" />, asMember);
    await screen.findByText('Checkout / Pay');
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save logs file' }));
    expect(await screen.findByText('Saved 1 logs.')).toBeInTheDocument();
    expect(click).toHaveBeenCalled();
    expect(asked(api.to(LIST).at(-1)).pageSize).toBe(100);
    click.mockRestore();
  });
});

describe('New logs', () => {
  it('says how many came in, and shows them when asked', async () => {
    const say = liveEvents();
    const api = mockApi({ [LIST]: page([]) });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText(/No logs yet/);
    say('logs.arrived', { saved: 1 });
    expect(screen.getByText('1 new log')).toBeInTheDocument();
    say('logs.arrived', { saved: 4 });
    expect(screen.getByText('5 new logs')).toBeInTheDocument();
    api.set(LIST, page());
    await userEvent.click(screen.getByRole('button', { name: 'Show them' }));
    expect(await screen.findByText('Checkout / Pay')).toBeInTheDocument();
    expect(screen.queryByText('5 new logs')).not.toBeInTheDocument();
  });
});

describe('A log with little in it', () => {
  it('falls back to a plain title, the stored time and the record id', async () => {
    window.history.replaceState(null, '', '/?log=log2');
    const bare = record({ level: 'debug', app: '', page: null, data: 'not json' }, { id: 'log2' });
    mockApi({ 'GET /api/o/acme/m/telemetry/log2': bare });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    expect(screen.getByText('Loading the log…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Log' })).toBeInTheDocument();
    expect(screen.getByText('Debug')).toBeInTheDocument();
    expect(screen.getByText(formatDateTime('2026-12-01T10:00:00Z'))).toBeInTheDocument();
    expect(screen.getByText('Log id log2')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What happened' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The issue' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Stack trace')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Data')).toHaveTextContent('not json');
  });
});

describe('Saving and loading logs files', () => {
  const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => record({ summary: `Log ${from + i}`, level: 'info' }, { id: `l${from + i}` }));
  let click: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:logs'), revokeObjectURL: vi.fn() });
    click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  afterEach(() => click.mockRestore());

  it('reads every page until the list ends', async () => {
    const api = mockApi({
      [LIST]: (call: { body: unknown }) => (asked(call).pageSize === 100
        ? found(asked(call).page === 1 ? many(0, 100) : many(100, 30), { total: 130 })
        : page()),
    });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText('Checkout / Pay');
    await userEvent.click(screen.getByRole('button', { name: 'Save logs file' }));
    expect(await screen.findByText('Saved 130 logs.')).toBeInTheDocument();
    expect(api.to(LIST).filter((c) => asked(c).pageSize === 100).map((c) => asked(c).page)).toEqual([1, 2]);
    expect(asked(api.to(LIST).at(-1)).filters).toEqual([]);
  });

  it('stops at the export limit', async () => {
    const full = found(many(0, 100), { total: EXPORT_LIMIT + 1 });
    const api = mockApi({
      [LIST]: (call: { body: unknown }) => (asked(call).pageSize === 100
        ? full
        : page()),
    });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText('Checkout / Pay');
    await userEvent.click(screen.getByRole('button', { name: 'Save logs file' }));
    expect(await screen.findByText(`Saved the first ${EXPORT_LIMIT} logs.`)).toBeInTheDocument();
    expect(api.to(LIST).filter((c) => asked(c).pageSize === 100)).toHaveLength(EXPORT_LIMIT / 100);
  }, 20_000);

  it('exports only errors from the error logs, and says when there are none', async () => {
    const api = mockApi({ [LIST]: page([]) });
    renderPage(<ErrorLogs title="Error logs" />, { definition });
    expect(await screen.findByText('No error logs. Good.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save logs file' }));
    expect(await screen.findByText('There are no logs to save.')).toBeInTheDocument();
    expect(asked(api.to(LIST).at(-1)).filters).toEqual([{ field: 'level', op: 'eq', value: 'error' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('There are no logs to save.')).not.toBeInTheDocument();
  });

  it('says when the export fails', async () => {
    mockApi({
      [LIST]: (call: { body: unknown }) => (asked(call).pageSize === 100
        ? { status: 500, body: { error: 'The logs could not be read.' } }
        : page()),
    });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText('Checkout / Pay');
    await userEvent.click(screen.getByRole('button', { name: 'Save logs file' }));
    expect(await screen.findByText('The logs could not be read.')).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
  });

  it('opens the file picker from Import, and does nothing when no file is picked', async () => {
    const api = mockApi({ [LIST]: page([]) });
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText(/No logs yet/);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(pick).toHaveBeenCalled();
    pick.mockRestore();
    fireEvent.change(screen.getByLabelText('Logs file'), { target: { files: [] } });
    expect(api.to('POST /api/o/acme/telemetry/import')).toHaveLength(0);
  });

  it('counts only new logs when none were there, and says when the import fails', async () => {
    const api = mockApi({ [LIST]: page([]), 'POST /api/o/acme/telemetry/import': { created: 2, skipped: 0 } });
    renderPage(<LogsExplorer title="Logs explorer" />, { definition });
    await screen.findByText(/No logs yet/);
    const logs = [{ app: 'shop', level: 'error', page: 'Checkout', component: 'Pay' }, { app: 'shop', level: 'info', page: 'Home', component: 'Nav' }];
    const file = () => new File([JSON.stringify({ dashapp_logs_export: 1, logs })], 'logs.json', { type: 'application/json' });
    await userEvent.upload(screen.getByLabelText('Logs file'), file());
    expect(await screen.findByText('Imported 2 logs.')).toBeInTheDocument();

    api.set('POST /api/o/acme/telemetry/import', { status: 400, body: { error: 'The server refused the logs.' } });
    await userEvent.upload(screen.getByLabelText('Logs file'), file());
    expect(await screen.findByText('The server refused the logs.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/telemetry/import')).toHaveLength(2);
  });
});

describe('Error logs', () => {
  it('shows only errors with what the app said of them, and no level tabs', async () => {
    const api = mockApi({ [LIST]: page() });
    renderPage(<ErrorLogs title="Error logs" />, { definition });
    expect(await screen.findByText('Checkout / Pay')).toBeInTheDocument();
    expect(asked(api.to(LIST)[0]).filters).toEqual([{ field: 'level', op: 'eq', value: 'error' }]);
    expect(screen.getByText('E_TIMEOUT')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Operation' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Warning' })).not.toBeInTheDocument();
  });
});
