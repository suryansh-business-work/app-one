# CI/CD

## CI/CD

Block deployment if tests, linting, security scans, or build checks fail. After each staging push, monitor the PR, staging pipeline and GitHub Actions every 10 minutes until all required checks pass. Fix failures on `staging` and rerun only failed jobs where supported. Code reaches `main` only through a pull request from `staging` (see [Git](GIT.md)).

## Change-based pipelines

- Run only the jobs affected by a change. All apps share one repository, so detect changed paths per app at the start of each workflow: `apps/<slug>/ui/` runs that app's UI checks (Gradle for the Kotlin Multiplatform app, npm for the React web app in `ui/web/`) and mobile test builds, `apps/<slug>/server/` its server tests, `apps/<slug>/website/` its website build. New apps are picked up without workflow changes.
- Run everything when workflow files change and on manual runs, so pipeline changes are always fully tested.
- Keep required job names stable. Require one always-reported result job (`CI result`) rather than per-app job names, which change as apps are added.
- Cache dependencies per lockfile or version catalog (npm, Cargo, Gradle and Kotlin/Native), cancel superseded PR runs with `concurrency`, and never cancel release runs.
- Start store releases only through `apps-release.yml` (from `apps-ci.yml` for test builds after a staging push, the [Standards Portal](../core/portal/README.md), or a manual run). Protect production with a GitHub environment that requires approval. See [Mobile builds, CI and releases](Build.md) and [Release Management](RELEASE.md).

## Server deployments

- Deploy servers, websites and their infrastructure only from GitHub Actions. Never deploy by hand over SSH: change the workflow or the deploy files and push.
- Order every deploy as: tests, then images tagged with the commit SHA, then end-to-end and stress tests on those exact images in an isolated stack, then deploy through the `production` environment, then production sanity checks, and only then move the `latest` tag.
- Give the workflow its own SSH key, limited in `authorized_keys` with `restrict,command="<deploy script>"` so it can run nothing else. The script accepts only `deploy <commit sha>`, installs a fixed list of files from the bundle on stdin, never replaces secrets on the server, pins images to the commit, and restores the previous tag if health checks fail.
- Keep credentials in GitHub secrets (registry user and token, host, deploy key, pinned `known_hosts`, sanity tokens), never in the repository or in workflow logs.

## PR cost report

After each PR-related push, run `node scripts/ai-cost-report.mjs` for the per-commit model, editor, tokens and estimated cost. Preview with `--dry-run`. Verify unpriced model rates before updating `scripts/lib/ai-pricing.json` and `scripts/lib/ai-cost.test.mjs`.

