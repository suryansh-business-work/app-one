import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeReport, parseIosSalesReport, parsePlayInstallsCsv } from './reports.ts';

test('parseIosSalesReport sums first-time downloads and updates for one app', () => {
  const tsv = [
    'Provider\tSKU\tUnits\tProduct Type Identifier\tApple Identifier',
    'APPLE\tpet\t5\t1\t111',
    'APPLE\tpet\t2\t1F\t111',
    'APPLE\tpet\t9\t7\t111',
    'APPLE\tother\t50\t1\t222',
    'APPLE\tpet\t1\tIA1\t111',
  ].join('\n');
  assert.deepEqual(parseIosSalesReport(tsv, '111'), { downloads: 7, updates: 9 });
  assert.deepEqual(parseIosSalesReport('bad header\n1\t2', '111'), { downloads: 0, updates: 0 });
});

test('parsePlayInstallsCsv reads UTF-16 reports with old or new column names', () => {
  const csv = 'Date,Package Name,Daily Device Installs,Daily Device Uninstalls,Active Device Installs\n2026-11-01,com.x.app,12,3,400\n2026-11-02,com.x.app,8,1,407\n';
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')]);
  assert.deepEqual(parsePlayInstallsCsv(decodeReport(bytes)), [
    { date: '2026-11-01', installs: 12, uninstalls: 3, activeDevices: 400 },
    { date: '2026-11-02', installs: 8, uninstalls: 1, activeDevices: 407 },
  ]);
  const newer = 'Date,Package name,Install events,Uninstall events\n2026-11-03,com.x.app,5,2';
  assert.deepEqual(parsePlayInstallsCsv(newer), [{ date: '2026-11-03', installs: 5, uninstalls: 2, activeDevices: null }]);
  assert.deepEqual(parsePlayInstallsCsv('Nothing,here\n1,2'), []);
});
