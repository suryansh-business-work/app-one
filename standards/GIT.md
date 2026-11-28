# Git

## Git Standards

Use task-specific Conventional Commits, protected branches and reviewed PRs. Push only to existing `staging`. All apps share this repository; the Standards Portal commits only the app's `apps/<slug>/` folder with a Conventional Commit scoped to the app (for example, `feat(pet-care): …`) and pushes it to `staging` after a successful create or prompt run. If the configured PR flow requires another writable branch, clarify the branch policy before pushing. Production deployment requires explicit authorization and the project release workflow.

## Branches and commits

Name branches `<type>/<short-description>` (for example, `feat/profile-photo`, `fix/login-timeout`). Keep commits focused on one change. Never commit secrets, generated build output (other than committed codegen files) or personal data.

## Pull requests

- Keep PRs small, ideally under 400 changed lines excluding generated files. Split larger work behind feature flags.
- Use a PR template covering what changed, why, how it was tested, screenshots for UI changes, migration and rollback notes, and privacy or security impact.
- Require at least one approving review from a code owner (two for authentication, payments, privacy and infrastructure changes) and passing required checks before merging. Maintain a `CODEOWNERS` file.
- Squash-merge PRs so each merged change maps to one Conventional Commit.

## Code review

Review for correctness, security, authorization, privacy, tests, performance, accessibility, localization and backward compatibility. The author resolves or answers every comment before merging. Reviewers approve only code they understand.

