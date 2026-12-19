import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRun, coverageOf, emptyState, parseState, render } from '../lib/comment.mjs';

const units = (u) => ({ kind: 'units', units: u });
const first = applyRun(emptyState(), {
  sha: 'a'.repeat(40),
  jobs: { web: { result: 'success' }, e2e: { result: 'skipped' } },
  results: [
    units({ 'web/crm': { covered: 100, total: 100, tests: 7 }, 'rust/crm': { covered: 80, total: 100, tests: 5 } }),
    { kind: 'duplication', passed: true, percent: 0.2, limit: 0.5, worse: [] },
    { kind: 'security', passed: true, secrets: 0, high: 0, moderate: 4, accepted: 0 },
  ],
});

test('the comment shows every result and can be read back', () => {
  const body = render(first);
  assert.match(body, /✅ DashApp checks passed · `aaaaaaa`/);
  assert.match(body, /Tests \| 12 passed/);
  assert.match(body, /Coverage, web \| 100% of 100 lines \|/);
  assert.match(body, /Coverage, Rust \| 80% of 100 lines · below 100%: crm 80%/);
  assert.match(body, /0 secrets · known vulnerabilities: 0 high, 4 moderate/);
  assert.deepEqual(parseState(body), first);
});

test('a later run keeps what it did not test, and names what failed', () => {
  const next = applyRun(first, { sha: 'b'.repeat(40), jobs: { rust: { result: 'failure' }, web: { result: 'success' } }, results: [units({ 'web/hr': { covered: 1, total: 2, tests: 1 } })] });
  assert.deepEqual(Object.keys(next.units).sort(), ['rust/crm', 'web/crm', 'web/hr']);
  assert.deepEqual([next.passed, next.failed, next.ran], [false, ['rust'], ['hr']]);
  assert.equal(next.duplication.percent, 0.2);
  assert.match(render(next), /❌ DashApp checks failed[\s\S]*\*\*Failed\*\* \| rust/);
});

test('the AI cost survives a run', () => {
  const ai = { lastSha: 'c'.repeat(40), models: {}, names: ['Claude Opus 5.5'], input: 339813918, output: 4481422, usd: 284.654 };
  const body = render(applyRun({ ...first, ai }, { sha: 'd', jobs: {}, results: [] }));
  assert.match(body, /339\.8M tokens in · 4\.5M out · \*\*\$284\.65\*\* \(Claude Opus 5\.5\)/);
});

test('coverage never rounds up to 100', () => {
  assert.equal(coverageOf({ 'web/a': { covered: 99999, total: 100000 } }, 'web').percent, 99.9);
  assert.equal(parseState('a comment by a person'), null);
  assert.equal(parseState('<!-- dashapp-checks:v1 AAAA -->'), null);
});

test('the browser runners become one line', () => {
  const part = (passed, pages, violations, failures) => ({ kind: 'a11y', passed, pages, violations, failures });
  const run = (...results) => applyRun(emptyState(), { sha: 'e', jobs: {}, results });
  assert.match(render(run(part(true, 100, 0, 0), part(false, 20, 3, 1))), /Accessibility and E2E \| ❌ 120 pages · 3 violations · 1 tests failed \|/);
  assert.match(render(run(part(true, 100, 0, 0))), /✅ 100 pages · 0 violations \|/);
});
