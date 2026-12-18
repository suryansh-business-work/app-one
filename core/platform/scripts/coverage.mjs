// Runs every web workspace's tests with coverage and fails unless lines,
// statements, functions and branches are all at 100%. A web app that is only its generated main.tsx has nothing of
// its own to test (ui covers it) and is left out; any other file in src must come with tests.
// Usage: node scripts/coverage.mjs [ui | portal id | workspace dir ...]   (default: ui and every portal web)
// With REPORT_DIR set, the lines and tests of every workspace are written there for the pull request's comment.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Workspaces that keep their own gate (the client portal is gated in the client-app job).
const OWN_GATE = new Set(['portals/client/web']);

const root = fileURLToPath(new URL('..', import.meta.url));
const generatedOnly = (d) => existsSync(join(root, d, 'src')) && readdirSync(join(root, d, 'src')).every((f) => f === 'main.tsx');
const all = ['ui', ...readdirSync(join(root, 'portals')).sort().map((p) => `portals/${p}/web`)]
  .filter((d) => existsSync(join(root, d, 'package.json')) && !OWN_GATE.has(d) && !generatedOnly(d));
const asDir = (name) => (name === 'ui' || name.includes('/') ? name : `portals/${name}/web`);
const dirs = process.argv.length > 2 ? process.argv.slice(2).map(asDir).filter((d) => all.includes(d)) : all;

const args = [
  // A shared CI machine renders long forms slower than the default five seconds allow.
  'vitest', 'run', '--coverage', '--testTimeout=20000',
  '--coverage.provider=v8',
  '--coverage.include=src/**',
  '--coverage.exclude=**/*.test.*',
  '--coverage.exclude=src/main.tsx',
  '--coverage.exclude=src/test/**',
  '--coverage.reporter=text-summary',
  '--coverage.thresholds.100',
];

const { REPORT_DIR } = process.env;
if (REPORT_DIR) args.push('--coverage.reporter=json-summary', '--reporter=default', '--reporter=json', '--outputFile.json=coverage/tests.json');
const json = (dir, file) => JSON.parse(readFileSync(join(root, dir, 'coverage', file), 'utf8'));

const failed = [];
const units = {};
for (const dir of dirs) {
  console.log(`\n=== ${dir}`);
  const run = spawnSync('npx', args, { cwd: join(root, dir), stdio: 'inherit', shell: process.platform === 'win32' });
  if (run.status !== 0) failed.push(dir);
  else if (REPORT_DIR) {
    const lines = json(dir, 'coverage-summary.json').total.lines;
    units[`web/${dir === 'ui' ? 'ui' : dir.split('/')[1]}`] = { covered: lines.covered, total: lines.total, tests: json(dir, 'tests.json').numPassedTests };
  }
}

if (REPORT_DIR && dirs.length) writeFileSync(join(REPORT_DIR, `web-${dirs[0].replaceAll('/', '-')}.json`), JSON.stringify({ kind: 'units', units }));
if (failed.length) {
  console.error(`\nCoverage below 100% or tests failing in: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nAll ${dirs.length} workspaces at 100% coverage.`);
