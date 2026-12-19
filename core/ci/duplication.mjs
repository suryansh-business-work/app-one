#!/usr/bin/env node
// Duplicate code gate. Every area may keep the duplicated lines it has and never gain any; the whole repo has a ceiling.
//   node core/ci/duplication.mjs            check; writes $REPORT_DIR/duplication.json when that folder is set
//   node core/ci/duplication.mjs --update   write the baseline after removing duplicates (never in CI)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { areaOf, measure, regressions } from './lib/duplication.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const BASELINE = join(HERE, 'duplication-baseline.json');
const result = measure(join(HERE, '..', '..'));

if (process.argv.includes('--update')) {
  const maxPercent = Math.ceil((result.total.percent + 0.25) * 10) / 10;
  writeFileSync(BASELINE, `${JSON.stringify({ maxPercent, areas: result.areas }, null, 2)}\n`);
  console.log(`Baseline: ${result.total.duplicatedLines} duplicated lines, ${result.total.percent}% of ${result.total.lines}, ceiling ${maxPercent}%.`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const worse = regressions(result.areas, baseline);
const passed = worse.length === 0 && result.total.percent <= baseline.maxPercent;
if (process.env.REPORT_DIR) {
  writeFileSync(join(process.env.REPORT_DIR, 'duplication.json'), JSON.stringify({
    kind: 'duplication', passed, percent: result.total.percent, limit: baseline.maxPercent, worse: worse.map((r) => `${r.area} +${r.now - r.was}`),
  }));
}
console.log(`${result.total.percent}% duplicated (limit ${baseline.maxPercent}%), ${result.total.duplicatedLines} of ${result.total.lines} lines.`);
if (!passed) {
  const areas = new Set(worse.map((r) => r.area));
  for (const r of worse) console.error(`${r.area}: ${r.was} -> ${r.now} duplicated lines`);
  for (const c of result.clones.filter((x) => areas.has(areaOf(x.a)) || areas.has(areaOf(x.b))).slice(0, 15)) console.error(`  ${c.lines} lines: ${c.a} and ${c.b}`);
  console.error('Move the shared code into core/platform/ui or core/platform/engine. After removing duplicates, run with --update.');
  process.exit(1);
}
