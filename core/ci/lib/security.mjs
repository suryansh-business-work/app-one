// Reads the reports of npm audit, cargo audit and gitleaks. High and critical problems stop a merge, moderate ones are
// counted. core/ci/security-accepted.json lists advisories somebody decided to live with: {id, reason, until}.

const id = (url) => String(url).split('/').pop();

/** Advisories of one `npm audit --json` report, each once. */
export function npmFindings(report) {
  const found = new Map();
  for (const pkg of Object.values(report.vulnerabilities ?? {})) {
    for (const via of pkg.via) if (typeof via === 'object') found.set(id(via.url), { id: id(via.url), package: via.name, severity: via.severity });
  }
  return [...found.values()];
}

/** Advisories of one `cargo audit --json` report. RustSec often gives no score: such a one counts as high. */
export function cargoFindings(report) {
  return (report.vulnerabilities?.list ?? []).map((v) => ({ id: v.advisory.id, package: v.package.name, severity: 'high' }));
}

export function judge({ findings, secrets, accepted, today }) {
  const agreed = new Set(accepted.filter((a) => a.until >= today).map((a) => a.id));
  const unique = [...new Map(findings.map((f) => [f.id, f])).values()];
  const open = unique.filter((f) => !agreed.has(f.id));
  const serious = open.filter((f) => ['high', 'critical'].includes(f.severity));
  return {
    passed: serious.length === 0 && secrets === 0,
    secrets,
    serious,
    high: serious.length,
    moderate: open.length - serious.length,
    accepted: unique.length - open.length,
  };
}
