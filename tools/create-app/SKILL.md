---
name: create-app
description: Plan and build a complete product (website, ui, server, marketing) in the standards library's apps/ folder from a written request, when the user invokes /create-app or $create-app, or asks for a new app.
---

# Create app

When the user asks to edit this skill, edit the skill only. When the user invokes it without a project name, ask "Project ka naam kya rakhna hai?" and wait for the reply.

Every app lives in the standards library's own Git repository, in `apps/<slug>/`, next to the other apps. Each app is self-contained, but they all share one repository, one set of root workflows (`.github/workflows/apps-ci.yml` and `apps-release.yml`) and the shared store accounts. The Standards Portal commits and pushes the app after you finish.

## 1. Read the request

- The invocation looks like `Pet Care (iOS bundle ID com.example.petcare, Android package com.example.petcare, environments staging and production, integrations postal: POSTAL_API_URL POSTAL_API_KEY; …, brief <path>)`.
- If it names a brief file, read it first: it holds what the user wants the app to do. If there is no brief and the user did not describe the app, ask "App kya karega? Users, main screens aur features batao." and wait. If the user cannot be asked (non-interactive run), build a sensible starter and say so in the report.
- Preserve the display name. Convert the folder name to lowercase hyphen-separated words. Ask for an alternative slug if it is empty, reserved or already exists. Create the project in the standards library's `apps/` folder (`<library>/apps/<slug>/`), creating `apps/` if needed, whatever the current working directory is. Never create projects elsewhere. Resolve this skill's real directory to find the library two levels above it.

## 2. Plan before coding

Read `agent.md` and every standard that applies (at least technology stack, architecture, coding, GraphQL, database, UI/UX, themes, forms, accessibility, security, auth, privacy, testing, integrations, email, mobile, and Build). Then write `docs/PLAN.md` in the app:

1. Summary, users and roles, and explicit non-goals.
2. Features, each with its screens in `ui/`, pages in `website/`, GraphQL types and operations, data model (collections, fields, indexes) and the integrations it uses.
3. Assumptions and trade-offs for anything the request leaves open (choose the simplest option that fits the standards; do not stop to ask).
4. A standards checklist: each applicable standard and how the app meets it.
5. Verification: the test or command that proves each feature works.

Copy the brief to `docs/prompts/0001-create.md`. Keep the plan short and concrete; update it if the implementation changes.

## 3. Build the app from the plan

Implement every feature in the plan, not just a scaffold, following the library's standards:

- `website/` with Astro and strict TypeScript; `ui/` with Expo and React Native; `server/` with Node.js, TypeScript and GraphQL. In `ui/`, configure GraphQL Code Generator per the GraphQL standard, with one `.graphql` file per operation and its generated types file in the same folder, plus an `npm run codegen` script. In `server/`, add an email module that sends through the Postal HTTP API per the email standard, reads `POSTAL_API_URL` and `POSTAL_API_KEY` at runtime, and is tested with Postal mocked. Use the display name in the website and app manifests. Provide runnable start scripts and package lockfiles.
- `marketing/` with a product manifest and starter assets compatible with the shared `tools/react-remotion` renderer, describing the real features. Reference that renderer from the project README.
- Staging and production per `standards/INTEGRATIONS.md`:
  - The invocation lists integrations with their environment variables. Always include Postal.
  - In `server/src/config/`, add one module per integration that reads exactly those variables with Zod, fails fast at startup when a required variable is missing, and exports a typed config. Add `APP_ENV` (`staging` or `production`).
  - `NAME+EXPO_PUBLIC_NAME` means the value is client-safe: read `EXPO_PUBLIC_NAME` in `ui/` (and `PUBLIC_NAME` in the Astro website) and `NAME` on the server. Never read a server-only variable in `ui/` or `website/`.
  - Write `server/.env.example` listing every variable with an empty value and a comment naming its integration. Ignore `.env*` except `.env.example` in Git.
  - Add a thin, mocked-in-tests client per messaging, maps, analytics or social integration (for example, `server/src/integrations/msg91.ts`) so features call one typed function, per the API reliability standard (timeouts, retries, idempotency).
- Test real behavior and enforce 100% statements, branches, functions and lines, including untested source files.

## 4. Fit the shared repository and pipeline

- Match the root workflows' entry points: `npm run coverage` in `ui/` and `server/`, and `npm run build` in `website/`, each with its own `package.json` and lockfile.
- `ui/eas.json` with `"cli": { "appVersionSource": "remote" }`, a `preview` build profile with internal distribution (APK and IPA), and a `production` build profile with `"autoIncrement": true`. Leave the `submit` section out: `apps-release.yml` generates it at run time.
- `ui/.gitignore` containing `.secrets/`, and an app `.gitignore` covering `node_modules/`, build output and `.env*` except `.env.example`.
- If the invocation includes an iOS bundle ID and Android package, set them as `ios.bundleIdentifier` and `android.package` in `ui/app.json`, and set `expo.slug` to the app's slug. Otherwise use `com.example.<slug-without-hyphens>` and say so in the report.
- Do not run `git init`, commit or push, and do not add `.github/` to the app. Delete any `.git` folder a scaffolding tool created inside the app. Never import from other apps or edit files outside `apps/<slug>/`.
- Copy the library's `standards/Build.md` into the project's `docs/`.

## 5. Verify and report

Run `npm ci` and the website build and both coverage commands locally and fix every failure. Mark each plan item as done in `docs/PLAN.md`, write the README (what the app does, how to run each part, environments), then report the project path, what was built, assumptions made, and startup commands. Signing, store submission and Slack distribution are handled by the shared release workflow after the portal pushes the app.
