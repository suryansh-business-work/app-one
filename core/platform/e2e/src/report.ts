/**
 * Writes the totals CI's report reads, `$REPORT_DIR/a11y-<shard>.json`, every finding and failure to
 * `test-results/a11y-findings.json`, and a short list of both to the log (and, in GitHub Actions, to the run summary).
 */
import type { FullConfig, FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AuditResult } from './audit.ts';

type Line = AuditResult & { portal: string; test: string };
type Failure = { portal: string; test: string; errors: string[] };

/** The log names at most this many of each; the file has all. */
const LISTED = 40;

/** One line per finding and per failed test. A test that failed only for its findings is not named twice. */
function listOf(lines: readonly Line[], failures: readonly Failure[]): string[] {
  const found = lines.flatMap((line) => line.findings.map((f) => `${line.portal}: ${line.state}: ${f.rule} (${f.where.join(', ')}): ${f.target}`));
  const withFindings = new Set(lines.filter((line) => line.findings.length).map((line) => `${line.portal} ${line.test}`));
  const failed = failures.filter((f) => !withFindings.has(`${f.portal} ${f.test}`)).map((f) => `${f.portal}: ${f.test}: ${f.errors[0]?.split('\n')[0] ?? 'failed'}`);
  return [...found.slice(0, LISTED), ...failed.slice(0, LISTED)];
}

export default class A11yReport implements Reporter {
  #shard = '1';
  readonly #lines: Line[] = [];
  readonly #failures: Failure[] = [];

  onBegin(config: FullConfig) {
    this.#shard = String(config.shard?.current ?? 1);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const portal = test.parent.project()?.name ?? '';
    if (!test.ok()) {
      const errors = result.errors.map((e) => (e.message ?? String(e.value)).replace(/\u001b\[\d+m/g, ''));
      this.#failures.push({ portal, test: test.title, errors });
    }
    for (const { name, body } of result.attachments) {
      if (name === 'a11y' && body) this.#lines.push({ portal, test: test.title, ...(JSON.parse(body.toString()) as AuditResult) });
    }
  }

  onEnd(result: FullResult) {
    const violations = this.#lines.reduce((sum, line) => sum + line.findings.length, 0);
    const summary = { kind: 'a11y', passed: result.status === 'passed', pages: this.#lines.length, violations, failures: this.#failures.length };
    const details = resolve(import.meta.dirname, '../test-results');
    mkdirSync(details, { recursive: true });
    writeFileSync(join(details, 'a11y-findings.json'), JSON.stringify({ states: this.#lines, failures: this.#failures }, null, 1));
    const { REPORT_DIR, GITHUB_STEP_SUMMARY } = process.env;
    if (REPORT_DIR) {
      mkdirSync(REPORT_DIR, { recursive: true });
      writeFileSync(join(REPORT_DIR, `a11y-${this.#shard}.json`), `${JSON.stringify(summary)}\n`);
    }
    const total = `Portals: ${summary.pages} page states, ${violations} findings, ${summary.failures} failed tests`;
    const list = listOf(this.#lines, this.#failures);
    console.log(['', total, ...list.map((line) => `  ${line}`)].join('\n'));
    if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `**${total}** (shard ${this.#shard})\n\n${list.map((line) => `- \`${line.replaceAll('`', "'")}\``).join('\n')}\n`);
  }
}
