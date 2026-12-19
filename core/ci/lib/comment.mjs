// The one short comment a pull request gets. What it knows is kept in a marker inside the comment, so a run that tested
// only what changed keeps the last result of everything else, and the AI cost (measured on the developer's machine,
// core/ci/ai-cost.mjs) and the results of CI (core/ci/report.mjs) can be written one after the other.
const MARKER = 'dashapp-checks:v1';
const PATTERN = new RegExp(`<!-- ${MARKER} ([A-Za-z0-9+/=]+) -->`);

export const emptyState = () => ({ sha: '', passed: null, failed: [], ran: [], units: {}, duplication: null, security: null, sonar: null, a11y: null, ai: null });

export function parseState(body) {
  const found = PATTERN.exec(body ?? '');
  if (!found) return null;
  try {
    return { ...emptyState(), ...JSON.parse(Buffer.from(found[1], 'base64').toString('utf8')) };
  } catch {
    return null; // edited by hand: start again
  }
}

const pct = (covered, total) => (total ? Math.floor((covered / total) * 1000) / 10 : 100);
const whole = new Intl.NumberFormat('en-US');
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const mark = (passed) => (passed ? '✅' : '❌');

/** Lines covered over every unit of a kind, and the units below 100%. */
export function coverageOf(units, kind) {
  const own = Object.entries(units).filter(([name, u]) => name.startsWith(`${kind}/`) && u.total > 0);
  const covered = own.reduce((n, [, u]) => n + u.covered, 0);
  const total = own.reduce((n, [, u]) => n + u.total, 0);
  const below = own.filter(([, u]) => u.covered < u.total).sort((a, b) => a[1].covered / a[1].total - b[1].covered / b[1].total);
  return { covered, total, percent: pct(covered, total), below: below.map(([name, u]) => `${name.slice(kind.length + 1)} ${pct(u.covered, u.total)}%`) };
}

function coverageRow(label, units, kind) {
  const c = coverageOf(units, kind);
  if (!c.total) return null;
  const rest = c.below.length ? ` · below 100%: ${c.below.slice(0, 5).join(', ')}${c.below.length > 5 ? ` and ${c.below.length - 5} more` : ''}` : '';
  return `| ${label} | ${c.percent}% of ${whole.format(c.total)} lines${rest} |`;
}

export function render(state) {
  const tests = Object.values(state.units).reduce((n, u) => n + (u.tests ?? 0), 0);
  const { duplication: dup, security: sec, sonar, a11y, ai } = state;
  const head = state.passed === null ? 'DashApp checks' : `${mark(state.passed)} DashApp checks ${state.passed ? 'passed' : 'failed'}`;
  const rows = [
    state.failed.length ? `| **Failed** | ${state.failed.join(', ')} |` : null,
    tests ? `| Tests | ${whole.format(tests)} passed |` : null,
    coverageRow('Coverage, web', state.units, 'web'),
    coverageRow('Coverage, Rust', state.units, 'rust'),
    dup ? `| Duplicate code | ${mark(dup.passed)} ${dup.percent}% (limit ${dup.limit}%)${dup.worse.length ? ` · more in ${dup.worse.slice(0, 5).join(', ')}` : ''} |` : null,
    sec ? `| Security | ${mark(sec.passed)} ${sec.secrets} secrets · known vulnerabilities: ${sec.high} high, ${sec.moderate} moderate${sec.accepted ? `, ${sec.accepted} accepted` : ''} |` : null,
    sonar ? `| SonarQube | ${sonar.gate === 'OK' ? '✅' : '⚠️'} ${sonar.bugs} bugs · ${sonar.vulnerabilities} vulnerabilities · ${sonar.hotspots} hotspots · ${sonar.smells} code smells |` : null,
    a11y ? `| Accessibility and E2E | ${mark(a11y.passed)} ${whole.format(a11y.pages)} pages · ${a11y.violations} violations${a11y.failures ? ` · ${a11y.failures} tests failed` : ''} |` : null,
    ai ? `| AI for this PR | ${short.format(ai.input)} tokens in · ${short.format(ai.output)} out · **$${ai.usd.toFixed(2)}** (${ai.names.slice(0, 3).join(', ')}) |` : null,
  ].filter(Boolean);
  const ran = state.ran.length ? `This run tested: ${state.ran.join(', ')}; the rest keeps its last result. ` : '';
  return [
    `<!-- ${MARKER} ${Buffer.from(JSON.stringify(state)).toString('base64')} -->`,
    `### ${head}${state.sha ? ` · \`${state.sha.slice(0, 7)}\`` : ''}`,
    '',
    '| | |',
    '|---|---|',
    ...rows,
    '',
    `<sub>${ran}${ai ? `AI: measured up to \`${ai.lastSha.slice(0, 7)}\`, in = fresh + cached, at list prices.` : ''}</sub>`,
  ].join('\n');
}

/**
 * Puts the result files of one run into the state.
 * @param {object[]} results `{kind: 'units' | 'duplication' | 'security' | 'sonar' | 'a11y', ...}`
 * @param {Record<string, {result: string}>} jobs the `needs` context of the workflow
 */
export function applyRun(state, { sha, results, jobs }) {
  const next = { ...state, sha, units: { ...state.units } };
  const ran = new Set();
  const a11y = results.filter((r) => r.kind === 'a11y');
  for (const { kind, ...data } of results) {
    if (kind === 'units') {
      for (const [name, unit] of Object.entries(data.units)) {
        next.units[name] = unit;
        ran.add(name.split('/')[1]);
      }
    } else if (kind !== 'a11y') {
      next[kind] = data;
    }
  }
  // One file per runner: their sum is the result.
  if (a11y.length) {
    const sum = (key) => a11y.reduce((n, r) => n + (r[key] ?? 0), 0);
    next.a11y = { passed: a11y.every((r) => r.passed), pages: sum('pages'), violations: sum('violations'), failures: sum('failures') };
  }
  next.ran = [...ran].sort();
  next.failed = Object.entries(jobs).filter(([, j]) => !['success', 'skipped'].includes(j.result)).map(([name]) => name);
  next.passed = next.failed.length === 0;
  return next;
}
