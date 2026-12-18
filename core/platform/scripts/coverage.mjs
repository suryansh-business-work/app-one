// Runs every web workspace's tests with coverage and fails unless lines,
// statements, functions and branches are all at 100%. A web app that is only its generated main.tsx has nothing of
// its own to test (ui covers it) and is left out; any other file in src must come with tests.
// Usage: node scripts/coverage.mjs [workspace dir ...]   (default: ui and every portal web)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Workspaces that keep their own gate (the client portal is gated in the client-app job).
const OWN_GATE = new Set(['portals/client/web']);

const root = fileURLToPath(new URL('..', import.meta.url));
const generatedOnly = (d) => existsSync(join(root, d, 'src')) && readdirSync(join(root, d, 'src')).every((f) => f === 'main.tsx');
const all = ['ui', ...readdirSync(join(root, 'portals')).sort().map((p) => `portals/${p}/web`)]
  .filter((d) => existsSync(join(root, d, 'package.json')) && !OWN_GATE.has(d) && !generatedOnly(d));
const dirs = process.argv.length > 2 ? process.argv.slice(2) : all;

const args = [
  'vitest', 'run', '--coverage',
  '--coverage.provider=v8',
  '--coverage.include=src/**',
  '--coverage.exclude=**/*.test.*',
  '--coverage.exclude=src/main.tsx',
  '--coverage.exclude=src/test/**',
  '--coverage.reporter=text-summary',
  '--coverage.thresholds.100',
];

const failed = [];
for (const dir of dirs) {
  console.log(`\n=== ${dir}`);
  const run = spawnSync('npx', args, { cwd: join(root, dir), stdio: 'inherit', shell: process.platform === 'win32' });
  if (run.status !== 0) failed.push(dir);
}

if (failed.length) {
  console.error(`\nCoverage below 100% or tests failing in: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nAll ${dirs.length} workspaces at 100% coverage.`);
