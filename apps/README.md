# Apps

Every product lives in this folder, one folder per app (for example, `apps/pet-care/`). All apps share this repository, but each one is independent: its own dependencies and lockfiles, configuration, plan (`docs/PLAN.md`), prompts (`docs/prompts/`), GitHub environments (`<slug>-staging`, `<slug>-production`), identifiers and Slack channel. An app never imports from another app.

## Start a new app

1. **Make the folder.** Copy the template, [`tools/create-app/template/`](../tools/create-app/template/), to `apps/<folder>/`. Use lowercase letters, numbers and hyphens, for example `apps/test-app/`. The folder name becomes the app's slug.
2. **Describe the app** in `app.md`. Add any other notes as more `.md` files and put design references in `resource/`.
3. **Set up integrations in the portal.** Everything the app needs (MongoDB, the SSH server, Postal, MSG91, maps, analytics, social and so on) comes from the [Standards Portal](../tools/portal/README.md); nothing is typed into the app. For the app's own values, create it in the portal with the same folder name; otherwise it gets the shared (global) values.
4. **Build it.** Run `/create-app <folder>`, for example `/create-app test-app`.

### What you put in the folder

```text
apps/test-app/
├── app.md          Required. What the app is and does: the prompt.
├── *.md            Optional. Any other notes: features, content, pricing, brand voice, flows.
└── resource/       Optional. Design references: screenshots, mockups, sites or apps you like.
    ├── notes.md    Optional. What to take from each reference.
    └── brand/      Optional. Your own assets (logo, icons, licensed fonts) that may be used as they are.
```

- **Every `.md` file in the folder is read before any work starts**, including the ones in `resource/`. The agent reads them all, in this order: `app.md` first, then the others alphabetically. If two files disagree, `app.md` wins.
- **`resource/` is a reference, never a source.** The agent takes ideas from it (layout, spacing, hierarchy, mood, flows) and designs something original that follows the [UI/UX](../standards/UI_UX.md) and [theme](../standards/THEME.md) standards. It never copies images, text, logos, icons, brand names or code from it. The only exception is `resource/brand/`: assets you own, used as they are.
- Keep the folder name stable once the app is built; it names the GitHub environments, bundle defaults and portal databases.

### What /create-app builds next to it

```text
apps/test-app/
├── server/      Rust (Axum, async-graphql), MongoDB and MCP.
├── ui/          Kotlin Multiplatform + Compose Multiplatform app for Android and iOS (and ui/web/, a React + MUI web app, when the app needs one).
├── website/     Astro marketing website.
├── marketing/   App Store and Play Store banners, store artwork and a walkthrough video.
└── docs/        PLAN.md, prompts/0001-create.md (a copy of app.md) and Build.md.
```

The build runs in this order, and stops twice for you:

1. **Read.** All `.md` files, the images in `resource/`, the [standards](../agent.md), and what the portal holds for the app (`npm --prefix tools/portal run app:context -- <folder>`).
2. **Plan.** `docs/PLAN.md`: features, screens, pages, data model, integrations and the standards checklist.
3. **Build.** `server/`, `ui/` and `website/`, with tests at 100% coverage.
4. **Run locally and show you.** The server and website run on your machine with the portal's staging values, the mobile app runs on an Android emulator (and an iOS simulator on macOS), and the agent shares the local links and screenshots. **Approval 1:** you approve the app or ask for changes.
5. **Marketing.** Only after your approval: store banners and the walkthrough video, made from screenshots of the real running app with [react-remotion](../tools/react-remotion/README.md). **Approval 2:** you approve the marketing assets.

If the build runs without a person to ask (for example from the portal), it stops after step 4. Run `/create-app <folder> marketing` once you have approved the app.

### Deployment

The server is deployed to your VPS over SSH, and each environment uses its own MongoDB. Add both in the portal (Integrations, or the app's Tech portal): **MongoDB (app database)** with a replica set connection string, and **Server (SSH deploy)** with the host, user, a deploy-only private key, the host key and the folder on the server. Separate values for staging and production. The SSH values go only to the app's GitHub environments for the deployment pipeline; they are never written into the app's `.env` files.

## Shared repository rules

Apps have no workflows of their own. The repository's [apps-ci.yml](../.github/workflows/apps-ci.yml) checks the apps that changed, and [apps-release.yml](../.github/workflows/apps-release.yml) builds one app (Android with Gradle, iOS with Xcode on macOS) and uploads it with fastlane to the store test or production tracks. See [Mobile builds, CI and releases](../standards/Build.md).

Do not put shared standards or tools here, and do not create Git repositories inside an app. Only apps built with `/create-app` live here; the company's own infrastructure (dashapp.cloud) lives in [core/](../core/). Nothing else goes here: the app template is in [tools/create-app/template/](../tools/create-app/template/).
