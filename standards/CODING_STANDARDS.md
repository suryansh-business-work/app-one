# Coding Standards

## TypeScript

Enable `strict` in backend and UI configs. Avoid `any`, unsafe type assertions, and `@ts-ignore`. Narrow `unknown` values at external boundaries. Avoid redundant casts and non-null assertions.

## Before coding

Trace existing consumers and business flows. State material assumptions and tradeoffs, clarify blocking ambiguity, and pair each implementation step with a verification. Keep edits minimal and task-specific.

## Code Quality

Run ESLint, Prettier and SonarQube in CI. Require a passing Quality Gate, zero actionable security, reliability or maintainability findings at every severity, and reviews of all security hotspots. Keep cognitive complexity ≤15. Fix valid findings at source and request secure token provisioning if needed.

## Dependency Management

Lock dependency versions, scan for known vulnerabilities, and choose maintained packages.

## Third-party packages and vendors

- Before adding a dependency, SDK or external service, check maintenance activity, security history, bundle size, license and the data it collects. Record the decision in the PR.
- Allow permissive licenses (MIT, Apache-2.0, BSD, ISC). Get approval before adding copyleft licenses (GPL, AGPL, LGPL) or unlicensed code.
- Generate a software bill of materials (SBOM) for each release.
- Review vendors that receive personal data for security, data location and contract terms, and add them to the data inventory in [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Update dependencies regularly with automated PRs (Dependabot or Renovate), and patch critical vulnerabilities within 7 days.

