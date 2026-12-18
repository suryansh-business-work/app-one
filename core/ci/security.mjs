#!/usr/bin/env node
// Security gate: known vulnerabilities in every lock file under core/, and secrets found by gitleaks (its report is
// given as the first argument). Writes $REPORT_DIR/security.json.
//   node core/ci/security.mjs <gitleaks.json>
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { cargoFindings, judge, npmFindings } from './lib/security.mjs';

const out = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, shell: process.platform === 'win32' }).stdout;
/** Both audits exit with an error when they find something, so the report decides, and a missing report is an error. */
const report = (text, what) => {
  const data = JSON.parse(text || 'null');
  if (!data || data.error) throw new Error(`${what} gave no report: ${JSON.stringify(data?.error ?? 'empty')}`);
  return data;
};

const locks = out('git', ['ls-files', 'core']).split('\n').filter((f) => /(^|\/)(package-lock\.json|Cargo\.lock)$/.test(f));
const findings = locks.flatMap((lock) => (lock.endsWith('.lock')
  ? cargoFindings(report(out('cargo', ['audit', '--json', '--file', lock]), lock))
  : npmFindings(report(out('npm', ['audit', '--package-lock-only', '--json'], dirname(lock)), lock))));
const leaks = JSON.parse(readFileSync(process.argv[2], 'utf8')) ?? [];
const accepted = JSON.parse(readFileSync(fileURLToPath(new URL('security-accepted.json', import.meta.url)), 'utf8'));
const { serious, ...result } = judge({ findings, secrets: leaks.length, accepted, today: new Date().toISOString().slice(0, 10) });

if (process.env.REPORT_DIR) writeFileSync(join(process.env.REPORT_DIR, 'security.json'), JSON.stringify({ kind: 'security', ...result }));
console.log(`${locks.length} lock files: ${result.high} high, ${result.moderate} moderate, ${result.accepted} accepted. ${result.secrets} secrets.`);
for (const f of serious) console.error(`${f.severity}: ${f.package} ${f.id}`);
for (const l of leaks) console.error(`secret (${l.RuleID}): ${l.File}:${l.StartLine}`);
process.exit(result.passed ? 0 : 1);
