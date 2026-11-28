# Apps

Every product created with the create-app skill or the [Standards Portal](../tools/portal/README.md) lives in this folder, one folder per app (for example, `apps/pet-care/`).

All apps share this repository, but each one is independent: its own dependencies and lockfiles, configuration, plan (`docs/PLAN.md`), prompts (`docs/prompts/`), GitHub environments (`<slug>-staging`, `<slug>-production`), identifiers and Slack channel. An app never imports from another app.

Apps have no workflows of their own. The repository's [apps-ci.yml](../.github/workflows/apps-ci.yml) checks the apps that changed, and [apps-release.yml](../.github/workflows/apps-release.yml) builds and submits one app to the store test or production tracks. See [Mobile builds, CI and releases](../standards/Build.md).

Do not put shared standards or tools here, and do not create Git repositories inside an app.
