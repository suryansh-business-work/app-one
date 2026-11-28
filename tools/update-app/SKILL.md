---
name: update-app
description: Apply a written change request to an existing app in the standards library's apps/ folder (plan against the standards, implement, test, document), when the user invokes /update-app or $update-app with an app folder, or asks to change an app created with create-app.
---

# Update app

When the user asks to edit this skill, edit the skill only.

The invocation looks like `pet-care (brief <path>)`: the app's folder in `<library>/apps/` and a brief file with the request. Resolve this skill's real directory to find the library two levels above it. If no app folder is given, ask "Kaunse app mein change karna hai?" and wait. If there is no brief and the user did not describe the change, ask "Kya change karna hai?" and wait.

Work only inside `apps/<slug>/`. Every app shares the library's Git repository and root workflows; the Standards Portal commits and pushes the app after you finish.

1. **Understand.** Read the brief, the app's `app.md` and every other `.md` file the user keeps in the app folder (skip `server/`, `ui/`, `website/`, `marketing/`, `docs/` and `node_modules/`), the images in `resource/` (design references only: never copy them; `resource/brand/` holds the user's own assets), `docs/PLAN.md`, the README and earlier `docs/prompts/`, then the code the change touches. Run `npm --prefix tools/portal run app:context -- <slug>` from the library root to see the app's integrations and environment variable names in the portal. Read `agent.md` and every standard that applies to the change.
2. **Plan.** Copy the brief to the next `docs/prompts/NNNN-<short-name>.md`. Add a section to `docs/PLAN.md` for this change: what changes in `ui/`, `website/` and `server/` (screens, pages, GraphQL types and operations, data model and migrations, integrations), assumptions and trade-offs for anything the request leaves open (choose the simplest option that fits the standards; do not stop to ask), the standards it touches, and the verification for each part. Keep changes as small as the request allows; do not rewrite unrelated code.
3. **Implement.** Make the change with tests, keeping 100% statements, branches, functions and lines in `ui/` and `server/`. Keep GraphQL operations and generated types in step (`npm run codegen`), Zod config modules and `server/.env.example` in step with any new environment variables, and the marketing manifest in step with user-facing features. Ask the user to add any new integration in the portal; never hard-code credentials. If the change alters screens shown in `marketing/`, retake the screenshots from the running app and render the marketing assets again.
4. **Respect the shared repository.** Do not run `git init`, commit or push, and do not add `.github/` to the app. Never edit files outside `apps/<slug>/` or import from other apps. Keep `ui/eas.json`, bundle IDs and the entry points `npm run coverage` (ui, server) and `npm run build` (website) working, because the root workflows depend on them.
5. **Verify and report.** Run the coverage commands and the website build for every part you touched and fix every failure. Mark the plan section done, update the README and `CHANGELOG.md` if they exist, then report what changed, assumptions made, and how it was verified.
