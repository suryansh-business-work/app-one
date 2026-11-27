---
name: create-app
description: Scaffold a named product with website, ui, server and marketing folders when the user invokes /create-app or $create-app, or requests a new app boilerplate.
---

# Create app

When the user asks to edit this skill, edit the skill only. When the user invokes it without a project name, ask "Project ka naam kya rakhna hai?" and wait for the reply.

1. Preserve the display name. Convert the folder name to lowercase hyphen-separated words. Ask for an alternative slug if it is empty, reserved or already exists. Create the project in the standards library's `apps/` folder (`<library>/apps/<slug>/`), creating `apps/` if needed, whatever the current working directory is. Never create projects elsewhere.
2. Generate the boilerplate at invocation time. Resolve this skill's real directory to find the shared standards library two levels above it. Follow its technology stack and architecture standards.
3. Set up `website/` with Astro and strict TypeScript, `ui/` with Expo and React Native, and `server/` with Node.js, TypeScript and GraphQL. In `ui/`, configure GraphQL Code Generator per the GraphQL standard, with one `.graphql` file per operation and its generated types file in the same folder, plus an `npm run codegen` script. In `server/`, add an email module that sends through the Postal HTTP API per the email standard, reads `POSTAL_API_URL` and `POSTAL_API_KEY` at runtime, and is tested with Postal mocked. Use the display name in the website and app manifests. Provide runnable start scripts and package lockfiles.
4. Create `marketing/` with a product manifest and starter assets compatible with the shared `tools/react-remotion` renderer. Reference that renderer from the project README.
4a. Configure staging and production per the library's `standards/INTEGRATIONS.md`:
   - The invocation may list integrations with their environment variables, for example "integrations postal: POSTAL_API_URL POSTAL_API_KEY …; google-maps: GOOGLE_MAPS_API_KEY+EXPO_PUBLIC_GOOGLE_MAPS_API_KEY". Always include Postal.
   - In `server/src/config/`, add one module per integration that reads exactly those variables with Zod, fails fast at startup when a required variable is missing, and exports a typed config. Add `APP_ENV` (`staging` or `production`).
   - `NAME+EXPO_PUBLIC_NAME` means the value is client-safe: read `EXPO_PUBLIC_NAME` in `ui/` (and `PUBLIC_NAME` in the Astro website) and `NAME` on the server. Never read a server-only variable in `ui/` or `website/`.
   - Write `server/.env.example` listing every variable with an empty value and a comment naming its integration. Ignore `.env*` except `.env.example` in Git.
   - Add a thin, mocked-in-tests client per messaging, maps, analytics or social integration (for example, `server/src/integrations/msg91.ts`) so features call one typed function, per the API reliability standard (timeouts, retries, idempotency).
5. Copy every YAML file from this skill's `workflows/` folder (`ci.yml`, `android.yml`, `ios.yml`, `release.yml`) to the product's `.github/workflows/`. Match their entry points:
   - `npm run coverage` in `ui/` and `server/`, and `npm run build` in `website/`.
   - `ui/eas.json` with `"cli": { "appVersionSource": "remote" }`, a `preview` build profile with internal distribution (APK and IPA), and a `production` build profile with `"autoIncrement": true`. Leave the `submit` section out: `release.yml` generates it at run time.
   - `ui/.gitignore` containing `.secrets/`.
   - If the invocation includes an iOS bundle ID and Android package (for example, "Pet Care (iOS bundle ID com.example.petcare, Android package com.example.petcare)"), set them as `ios.bundleIdentifier` and `android.package` in `ui/app.json`. Otherwise use `com.example.<slug-without-hyphens>` and say so in the report.
   Test actual starter behavior and enforce 100% statements, branches, functions and lines including untested source files. Copy the library's `standards/Build.md` into the project.
6. Verify the website build and both coverage commands locally, then report the project path and startup commands. Leave signing, pushing and Slack distribution to the product's configured release workflow.
