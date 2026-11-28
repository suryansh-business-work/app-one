# CI/CD

## CI/CD

Block deployment if tests, linting, security scans, or build checks fail. After each staging push, monitor the PR, staging pipeline and GitHub Actions every 10 minutes until all required checks pass. Fix failures on the same authorized branch and rerun only failed jobs where supported.

## Change-based pipelines

- Run only the jobs affected by a change. All apps share one repository, so detect changed paths per app at the start of each workflow: `apps/<slug>/ui/` runs that app's UI tests and test builds, `apps/<slug>/server/` its server tests, `apps/<slug>/website/` its website build. New apps are picked up without workflow changes.
- Run everything when workflow files change and on manual runs, so pipeline changes are always fully tested.
- Keep required job names stable. Require one always-reported result job (`CI result`) rather than per-app job names, which change as apps are added.
- Cache dependencies per lockfile, cancel superseded PR runs with `concurrency`, and never cancel release runs.
- Start store releases only through `apps-release.yml` (from `apps-ci.yml` for test builds after a staging push, the [Standards Portal](../tools/portal/README.md), or a manual run). Protect production with a GitHub environment that requires approval. See [Mobile builds, CI and releases](Build.md) and [Release Management](RELEASE.md).

## PR cost report

After each PR-related push, run `node scripts/ai-cost-report.mjs` for the per-commit model, editor, tokens and estimated cost. Preview with `--dry-run`. Verify unpriced model rates before updating `scripts/lib/ai-pricing.json` and `scripts/lib/ai-cost.test.mjs`.

