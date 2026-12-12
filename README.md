# App One Standards

Shared engineering standards and tools for building our apps (website, mobile app, server and marketing) the same way every time. Every Android and iOS app is one Kotlin Multiplatform + Compose Multiplatform codebase; the server is Rust, the website Astro, and web apps and portals React + MUI. Every app lives in this one repository, in its own folder under `apps/`.

## What's inside

| Folder | What it is |
| --- | --- |
| [standards/](standards/) | The rules every app follows: stack, architecture, security, testing, CI/CD, releases and more. Start with [agent.md](agent.md) for the full list. |
| [skills/create-app/](skills/create-app/SKILL.md) | Claude Code / Codex skill that plans and builds a new app (`server/`, `ui/`, `website/`, `marketing/`) from an app folder (`app.md`, notes, design references) or a written request. |
| [skills/update-app/](skills/update-app/SKILL.md) | Skill that applies a change request to an existing app, following the standards. |
| [core/portal/](core/portal/README.md) | Local web portal to edit standards, create and change apps with prompts, manage integrations and run releases. On app.dashapp.cloud it is also the super-admin: client organizations, their logos, members and portal access. |
| [core/platform/](core/platform/README.md) | 16 multi-tenant organization portals on `<id>.dashapp.cloud` (Admin, CRM, HR, Finance, Integrations, …): React + MUI web apps, a Rust service each, RabbitMQ between them. |
| [core/react-remotion/](core/react-remotion/README.md) | Renders store screenshots, a banner and a walkthrough video for any app. |
| [apps/](apps/) | The apps built with `/create-app`, one independent folder each. Start a new one by copying [skills/create-app/template/](skills/create-app/template/). |
| [core/](core/) | Shared code and the company's own infrastructure, not built with `/create-app`: the portal and renderer above, and [core/dashapp/](core/dashapp/README.md), which runs dashapp.cloud (website, API, mail and the Standards Portal on app.dashapp.cloud). |
| [skills/](skills/) | Agent skills, one folder each. Link a skill into `~/.claude/skills/` (or `~/.codex/skills/`) from the portal. |
| [.github/workflows/](.github/workflows/) | One CI and one release workflow for every app, plus [dashapp-deploy.yml](.github/workflows/dashapp-deploy.yml) for `core/dashapp/`. |

## How an app is made

1. **Describe it.** In the portal, select **Create app**, enter a name and what the app should do.
2. **Plan and build.** The agent writes `docs/PLAN.md` against the standards, then builds the app in `apps/<slug>/` with tests.
3. **Publish.** The portal commits the app and pushes it to `staging`.
4. **Test builds.** GitHub Actions checks the app, builds Android with Gradle and iOS with Xcode, and sends them with fastlane to Google Play internal testing and TestFlight.
5. **Keep going.** Change the app from its **Prompts** tab; each prompt follows the same steps. Production releases start from the **Release** tab and need approval.

## Quick start

Needs Node.js 24 or later for the portal. Building apps also needs JDK 21 and the Android SDK for `ui/` (plus Xcode on macOS for iOS) and stable Rust for `server/`.

```sh
cd core/portal
npm ci
npm run db:start   # starts local MongoDB
npm start          # builds and runs the portal
```

Open http://localhost:4800, sign up, link the skills from the Dashboard, and set up the shared accounts on **Integrations**. Keep this repository on the `staging` branch so the portal can publish apps.

Or run the skills directly in Claude Code. Copy `skills/create-app/template/` to `apps/my-app/`, describe the app in `app.md`, add design references to `resource/`, then:

```text
/create-app my-app             # build, run locally, then ask for approval
/create-app my-app marketing   # store banners and walkthrough video, after approval
/update-app my-app
```

Integrations (including MongoDB and the SSH deploy server) always come from the portal. See [skills/create-app/README.md](skills/create-app/README.md).

## Rules of thumb

- Two branches only: push all code to `staging`, then open a pull request from `staging` to `main`. No feature branches; `main` rejects direct pushes (see [Git](standards/GIT.md)).
- Read the standards that apply before each change.
- Never commit secrets. Use `.env` locally (ignored by Git) and GitHub environment secrets (`<slug>-staging`, `<slug>-production`).
- Back up `core/portal/data/secret.key`; saved API keys can't be decrypted without it.
