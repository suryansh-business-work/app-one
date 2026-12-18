#!/usr/bin/env node
// Turns `cargo llvm-cov report --json` into one result per crate and holds each crate to its floor in
// core/ci/rust-coverage-floor.json: coverage may rise, never fall. Files with only tests are left out.
//   node core/ci/rust-coverage.mjs <report.json> <test output> <unit ...>    units: engine crm hr ...
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { belowFloor, rustUnits, testsPassed } from './lib/coverage.mjs';

const [, , reportFile, logFile, ...units] = process.argv;
const floorFile = fileURLToPath(new URL('rust-coverage-floor.json', import.meta.url));
const floors = existsSync(floorFile) ? JSON.parse(readFileSync(floorFile, 'utf8')) : {};
const result = rustUnits(JSON.parse(readFileSync(reportFile, 'utf8')), units);
const tests = testsPassed(readFileSync(logFile, 'utf8'));
for (const [name, u] of Object.entries(result)) {
  u.tests = tests[name.slice('rust/'.length)] ?? 0;
  console.log(`${name}: ${((u.covered / u.total) * 100).toFixed(2)}% of ${u.total} lines, ${u.tests} tests`);
}
if (process.env.REPORT_DIR) writeFileSync(join(process.env.REPORT_DIR, `rust-${units[0]}.json`), JSON.stringify({ kind: 'units', units: result }));
const low = belowFloor(result, floors);
for (const l of low) console.error(`${l.name}: ${l.percent}% is below its floor of ${l.floor}%. Add tests for what is new.`);
process.exit(low.length ? 1 : 0);
