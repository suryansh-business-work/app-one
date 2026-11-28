---
name: create-app
description: Plan and build a complete product (server, ui, website, marketing) in the standards library's apps/ folder from an app folder (app.md, other .md notes, resource/ design references) or a written request, when the user invokes /create-app or $create-app, or asks for a new app.
---

# Create app

When the user asks to edit this skill, edit the skill only. Reply to the user in the language they write in; write code and repository docs in English.

Every app lives in the standards library's own Git repository, in `apps/<slug>/`, next to the other apps. Resolve this skill's real directory to find the library two levels above it, and work there whatever the current directory is. Each app is self-contained, but they all share one repository, one set of root workflows (`.github/workflows/apps-ci.yml` and `apps-release.yml`) and the shared store accounts. The folder layout is described in [`apps/README.md`](../../apps/README.md).

## 1. Find the app folder and read everything

The invocation takes one of these forms:

- `/create-app <folder>`: build the app described in `apps/<folder>/`.
- `/create-app <folder> marketing`: the app is built and approved; make only the marketing assets (step 7).
- From the portal: `Pet Care (iOS bundle ID com.example.petcare, Android package com.example.petcare, environments staging and production, integrations postal: POSTAL_API_URL POSTAL_API_KEY; …, server deployed over SSH, brief <path>)`. The slug is the display name in lowercase hyphenated words. If `apps/<slug>/app.md` exists, treat it as the app folder; otherwise the brief is the request.

Then:

1. **Check the folder.** The slug uses lowercase letters, numbers and hyphens and must not start with `_` (`apps/_template/` is a template, never an app). If no folder or name was given, ask "Kaunsa app folder banana hai? (apps/<folder>/ me app.md hona chahiye)" and wait. If `apps/<folder>/` exists without `app.md` and without a brief, ask the user to add `app.md` (they can copy `apps/_template/`) and stop. If it already contains `server/`, `ui/` or `website/`, it is built: ask whether to use `/update-app` instead, and wait.
2. **Read every `.md` file** in the folder and its subfolders (skip `server/`, `ui/`, `website/`, `marketing/`, `docs/` and `node_modules/`): `app.md` first, then the others alphabetically. If files disagree, `app.md` wins. If there is no app description at all and the user cannot be asked (non-interactive run), stop and say what is missing.
3. **Look at every image and PDF in `resource/`.** They are design references only: take layout, spacing, hierarchy, mood and flows, then design an original app that follows the UI/UX and theme standards. Never copy their images, illustrations, text, logos, icons, brand names, colours taken as a whole brand identity, or code. Files in `resource/brand/` are the user's own assets (logo, icon, licensed fonts) and may be used as they are. Record in `docs/PLAN.md` what you took from each reference.
4. **Read the standards:** `agent.md` and every standard that applies (at least technology stack, architecture, coding, GraphQL, database, UI/UX, themes, forms, accessibility, security, auth, privacy, testing, integrations, email, mobile, Build and app store compliance).
5. **Get the integrations from the portal.** Never invent credentials or ask for them in chat. Run, from the library root:

   ```sh
   npm --prefix tools/portal run app:context -- <slug>
   ```

   It lists each integration the app uses, the environment variables the code must read (`NAME+EXPO_PUBLIC_NAME` means the value is also safe in `ui/` and `website/`), whether SSH deployment is set up, and which values are missing. It never prints secret values. From the portal invocation, the integration list in the invocation is the source; run the command only for the missing-values report. If the portal database is not reachable, tell the user to run `npm run db:start` in `tools/portal` and build with the integrations named in the `.md` files plus Postal and MongoDB, without values. Integrations named in `app.md` that the portal does not have yet: build a mocked client and tell the user to add them in the portal.

## 2. Plan before coding

Write `docs/PLAN.md` in the app:

1. Summary, users and roles, and explicit non-goals.
2. Features, each with its screens in `ui/`, pages in `website/`, GraphQL types and operations, data model (collections, fields, indexes) and the integrations it uses.
3. Design: what was taken from each file in `resource/`, and the theme (colours, type, spacing) designed from it.
4. Assumptions and trade-offs for anything the folder leaves open (choose the simplest option that fits the standards; do not stop to ask).
5. A standards checklist: each applicable standard and how the app meets it.
6. Verification: the test or command that proves each feature works.
7. Status: build, local preview, approval 1, marketing, approval 2.

Copy `app.md` (or the brief) to `docs/prompts/0001-create.md`. Keep the plan short and concrete; update it if the implementation changes.

## 3. Build server, ui and website from the plan

Implement every feature in the plan, not just a scaffold, following the library's standards:

- `server/` with Node.js, TypeScript, GraphQL and MongoDB. Read `MONGODB_URI` (and `MONGODB_DB_NAME` when set) through the config module, create collections with JSON Schema validators and indexes, and add a `/health` endpoint. Add an email module that sends through the Postal HTTP API per the email standard, reads `POSTAL_API_URL` and `POSTAL_API_KEY` at runtime, and is tested with Postal mocked.
- `ui/` with Expo and React Native, including web. Configure GraphQL Code Generator per the GraphQL standard, with one `.graphql` file per operation and its generated types file in the same folder, plus an `npm run codegen` script.
- `website/` with Astro and strict TypeScript.
- Use the display name in the website and app manifests. Provide runnable start scripts (`npm run dev` in each part) and package lockfiles.
- Integrations, staging and production per `standards/INTEGRATIONS.md`:
  - Always include Postal and MongoDB.
  - In `server/src/config/`, add one module per integration that reads exactly the variables the portal listed, with Zod, fails fast at startup when a required variable is missing, and exports a typed config. Add `APP_ENV` (`staging` or `production`).
  - Read `EXPO_PUBLIC_NAME` in `ui/` and `PUBLIC_NAME` in the Astro website only for variables marked client-safe; read `NAME` on the server. Never read a server-only variable in `ui/` or `website/`.
  - Write `server/.env.example` listing every variable with an empty value and a comment naming its integration. Ignore `.env*` except `.env.example` in Git.
  - Add a thin, mocked-in-tests client per messaging, maps, analytics or social integration (for example, `server/src/integrations/msg91.ts`) so features call one typed function, per the API reliability standard (timeouts, retries, idempotency).
  - `DEPLOY_SSH_*` and `DEPLOY_PATH` are for the deployment pipeline only: never read them in app code or put them in `.env.example`.
- Make the server deployable to a Linux VPS over SSH: `npm run build` produces a self-contained build, `npm start` runs it on `PORT`, migrations run at startup or through `npm run migrate`, and `server/README.md` describes how to deploy it to `DEPLOY_PATH`.
- Test real behavior and enforce 100% statements, branches, functions and lines, including untested source files.

## 4. Fit the shared repository and pipeline

- Match the root workflows' entry points: `npm run coverage` in `ui/` and `server/`, and `npm run build` in `website/`, each with its own `package.json` and lockfile.
- `ui/eas.json` with `"cli": { "appVersionSource": "remote" }`, a `preview` build profile with internal distribution (APK and IPA), and a `production` build profile with `"autoIncrement": true`. Leave the `submit` section out: `apps-release.yml` generates it at run time.
- `ui/.gitignore` containing `.secrets/`, and an app `.gitignore` covering `node_modules/`, build output, `marketing/output/` and `.env*` except `.env.example`.
- If the invocation or `app.md` gives an iOS bundle ID and Android package, set them as `ios.bundleIdentifier` and `android.package` in `ui/app.json`, and set `expo.slug` to the app's slug. Otherwise use `com.example.<slug-without-hyphens>` and say so in the report.
- Keep `app.md`, the other `.md` files and `resource/` exactly as the user wrote them.
- Do not run `git init`, commit or push, and do not add `.github/` to the app. Delete any `.git` folder a scaffolding tool created inside the app. Never import from other apps or edit files outside `apps/<slug>/`.
- Copy the library's `standards/Build.md` into the project's `docs/`.

## 5. Verify

Run `npm ci`, the website build and both coverage commands, and fix every failure. Mark each plan item as done in `docs/PLAN.md`.

## 6. Run it locally and get approval 1

1. Write the local environment from the portal: `npm --prefix tools/portal run app:context -- <slug> --write` (writes `server/.env.staging`, Git-ignored, without deployment values). If the portal has no MongoDB value for staging, use the portal's local replica set for the preview only (`mongodb://127.0.0.1:27017/<slug_with_underscores>_local?replicaSet=rs0&directConnection=true`) and say so. Mock any integration whose values are missing, and list them.
2. Start the server, the website and the Expo web app, each in the background, on free ports.
3. Open each one in a headless browser, go through the main flows from the plan (sign up, the core feature, an empty and an error state), and take screenshots in light and dark mode. Save them in `marketing/assets/` (iOS-sized and Android-sized) for step 7, and check for console errors.
4. Show the user the local links, the screenshots and what works, what is mocked and what is missing. Ask "App local pe chal raha hai. Approve karo to marketing (store banners aur walkthrough video) banaun, ya kya change karna hai?" and wait. Make requested changes, verify again and ask again. Leave the servers running while you wait, and stop them when you finish.
5. If the user cannot be asked (non-interactive run, for example from the portal), set the plan status to "waiting for approval 1", report the start commands, and stop here. The user runs `/create-app <slug> marketing` after approving.

## 7. Marketing, after approval 1

Only after the user has approved the app (or invoked `/create-app <slug> marketing`):

1. Use the real screenshots from step 6 (retake them if the app changed). Never use mockups, other apps' screens or reference images.
2. Create `marketing/project.json` from `tools/react-remotion/example/project.json`: display name, headline, brand colours from the app's theme, and ordered walkthrough steps that describe the real features, with iOS and Android screenshots.
3. Render with the shared renderer: `cd tools/react-remotion && npm ci && npm run render -- "../../apps/<slug>/marketing"`. It writes the banner, App Store and Play Store artwork and the walkthrough video to `marketing/output/`. Check each file and follow the app store compliance standard for store artwork.
4. Show the user the files. **Approval 2:** ask "Marketing assets ready hain. Approve karo ya kya change karna hai?" and wait. Make requested changes and render again.
5. Mention the project's marketing commands in its README.

## 8. Report

Write the README (what the app does, how to run each part, environments, deployment), set the plan status, then report: the project path, what was built, what was taken from the references, assumptions made, the integrations and any missing values to add in the portal (including MongoDB and the SSH server for each environment), local start commands, and what is waiting for approval. Signing, store submission and Slack distribution are handled by the shared release workflow after the app is pushed.
