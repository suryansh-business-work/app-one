import { record } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import { batches, buildLogExport, logExportFilename, parseIssueData, parseLogImport } from './logFile.ts';

describe('the logs file', () => {
  it('saves only the log fields, keeping each log id', () => {
    const row = record({ summary: 'Checkout / Pay', level: 'error', app: 'shop', page: 'Checkout', component: 'Pay', count: 3, logId: '' }, { id: 'r1' });
    const file = buildLogExport([row], 'error', '2026-12-12T09:00:00Z');
    expect(file.dashapp_logs_export).toBe(1);
    expect(file.level).toBe('error');
    expect(file.logs[0]).toMatchObject({ summary: 'Checkout / Pay', level: 'error', logId: 'r1' });
    expect(file.logs[0]).not.toHaveProperty('count');
    expect(logExportFilename('error', '2026-12-12T09:00:00Z')).toBe('logs-error-2026-12-12.json');
    expect(logExportFilename('', '2026-12-12T09:00:00Z')).toBe('logs-all-2026-12-12.json');
    expect(buildLogExport([], '', '2026-12-12T09:00:00Z').level).toBe('all');
  });

  it('reads a file back, or says why it cannot', () => {
    const good = { dashapp_logs_export: 1, logs: [{ app: 'shop', level: 'error', page: 'Checkout', component: 'Pay' }] };
    expect(parseLogImport(JSON.stringify(good))).toEqual({ logs: good.logs });
    expect(parseLogImport('not json')).toEqual({ error: 'That file is not valid JSON.' });
    expect(parseLogImport('{"rows": []}')).toEqual({ error: 'That file is not a logs export — it has no "logs" list.' });
    expect(parseLogImport('{"dashapp_logs_export": 2, "logs": []}')).toEqual({ error: 'That file was written by a newer version (2) of this page.' });
    expect(parseLogImport('{"logs": []}')).toEqual({ error: 'That file has no logs in it.' });
    expect(parseLogImport('{"logs": [{"app": "shop", "level": "error", "page": "Checkout"}]}')).toEqual({
      error: 'One of the logs is missing its app, level, page or component, so nothing was imported.',
    });
  });

  it('sends at most 500 logs a call', () => {
    const parts = batches(Array.from({ length: 1201 }, (_, i) => i));
    expect(parts.map((p) => p.length)).toEqual([500, 500, 201]);
    expect(batches([])).toEqual([]);
  });

  it('reads the issue an app attached to a log', () => {
    expect(parseIssueData('{"kind":"network","code":"E_TIMEOUT","operation":"pay","gql_path":"checkout.pay"}')).toEqual({
      kind: 'network', code: 'E_TIMEOUT', operation: 'pay', path: 'checkout.pay',
    });
    expect(parseIssueData('[1, 2]')).toEqual({});
    expect(parseIssueData('broken')).toEqual({});
    expect(parseIssueData(undefined)).toEqual({});
  });
});
