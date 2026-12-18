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

const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, shell: process.platform === 'win32' });
/** Both audits exit with an error when they find something, so the report decides. They fetch their list of known
 *  problems each time: a failed fetch is tried again, and a missing report is an error. */
const report = (lock, cmd, args, cwd) => {
  let why;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const { stdout, stderr } = run(cmd, args, cwd);
    try {
      const data = JSON.parse(stdout);
      if (!data.error) return data;
      why = JSON.stringify(data.error);
    } catch {
      why = (stderr || stdout || 'empty').slice(-400);
    }
    console.error(`${lock}, attempt ${attempt}: no report. ${why}`);
  }
  throw new Error(`${lock} gave no report.`);
};

const locks = run('git', ['ls-files', 'core']).stdout.split('\n').filter((f) => /(^|\/)(package-lock\.json|Cargo\.lock)$/.test(f));
const findings = locks.flatMap((lock) => (lock.endsWith('.lock')
  ? cargoFindings(report(lock, 'cargo', ['audit', '--json', '--file', lock]))
  : npmFindings(report(lock, 'npm', ['audit', '--package-lock-only', '--json'], dirname(lock)))));
const leaks = JSON.parse(readFileSync(process.argv[2], 'utf8')) ?? [];
const accepted = JSON.parse(readFileSync(fileURLToPath(new URL('security-accepted.json', import.meta.url)), 'utf8'));
const { serious, ...result } = judge({ findings, secrets: leaks.length, accepted, today: new Date().toISOString().slice(0, 10) });

if (process.env.REPORT_DIR) writeFileSync(join(process.env.REPORT_DIR, 'security.json'), JSON.stringify({ kind: 'security', ...result }));
console.log(`${locks.length} lock files: ${result.high} high, ${result.moderate} moderate, ${result.accepted} accepted. ${result.secrets} secrets.`);
for (const f of serious) console.error(`${f.severity}: ${f.package} ${f.id}`);
for (const l of leaks) console.error(`secret (${l.RuleID}): ${l.File}:${l.StartLine}`);
process.exit(result.passed ? 0 : 1);
