# Git

## Git Standards

Use task-specific Conventional Commits, protected branches and reviewed PRs. All apps share this repository; the Standards Portal commits only the app's `apps/<slug>/` folder with a Conventional Commit scoped to the app (for example, `feat(pet-care): …`) and pushes it to `staging` after a successful create or prompt run. Production deployment requires explicit authorization and the project release workflow.

## Branches and commits

A repository has two branches only: `staging` and `main`.

- All code is committed and pushed to `staging` first. Do not create feature, fix, chore or release branches.
- `main` receives changes only through a pull request from `staging`. Protect it: no direct pushes and no force pushes, administrators included.
- After a merge, fast-forward `staging` to `main`. Never delete either branch.

Keep commits focused on one change. Never commit secrets, generated build output (other than committed codegen files) or personal data.

## Pull requests

- Keep PRs small, ideally under 400 changed lines excluding generated files. Split larger work behind feature flags.
- Use a PR template covering what changed, why, how it was tested, screenshots for UI changes, migration and rollback notes, and privacy or security impact.
- Require at least one approving review from a code owner (two for authentication, payments, privacy and infrastructure changes) and passing required checks before merging. Maintain a `CODEOWNERS` file.
- Merge the `staging` → `main` PR with a merge commit, never squash or rebase, so the two branches keep the same history.

## Code review

Review for correctness, security, authorization, privacy, tests, performance, accessibility, localization and backward compatibility. The author resolves or answers every comment before merging. Reviewers approve only code they understand.

