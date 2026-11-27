# Standards Portal

A local web portal to manage this standards repository:

- **Standards**: read, edit and create the files in `standards/`. New standards are linked from `agent.md` automatically.
- **Create app**: runs the `create-app` skill with Claude Code or Codex and streams the live log. You can cancel a run.
- **Projects**: shows every app created from the portal, with its log and an Open in VS Code link.
- **Configuration**: edit `agent.md`, the create-app skill, its GitHub workflows and other config files. Set the portal defaults (parent folder, agent, Claude permission mode, CLI paths).

## Run

```sh
cd tools/portal
npm ci
npm run db:start   # local MongoDB replica set
npm start          # builds the UI and starts the server
```

Open http://localhost:4800, create an account on the sign-up page, and sign in. Use `npm run serve` to start without rebuilding.

## Database

The portal stores users and sessions in MongoDB, run as a single-node replica set (`rs0`) per the [database standard](../../standards/DATABASE.md).

| Command | What it does |
| --- | --- |
| `npm run db:start` | Starts MongoDB on `127.0.0.1:27017` without Docker or admin rights. On first run it downloads the latest MongoDB server zip from mongodb.org, verifies its SHA-256 and installs it in `%LOCALAPPDATA%\standards-portal`. |
| `npm run db:stop` | Shuts MongoDB down cleanly. |
| `npm run db:status` | Shows whether MongoDB is running. |
| `npm run db:docker` | Alternative: runs MongoDB in Docker with `docker-compose.yml` (needs a working Docker Desktop). |

Set `PORTAL_MONGODB_URI` to use another MongoDB. The portal starts without the database and retries every 5 seconds. The sign-in page shows a warning until MongoDB is reachable.

## Accounts

- Sign up with name, email and password (8–128 characters). Passwords are hashed with Argon2id (19 MiB, 2 passes) using Node's built-in `crypto.argon2`.
- Sessions use a random token in an `HttpOnly`, `SameSite=Strict` cookie. Only a SHA-256 hash of the token is stored. Sessions expire after 24 hours idle or 7 days in total, and MongoDB removes expired sessions with a TTL index.
- Sign-in is rate-limited: 5 failures per account or 20 per IP address in 15 minutes. Wrong passwords and unknown emails get the same message.
- Every API route except sign-up, sign-in and the session check requires a signed-in user.

## Profile

Open **Profile** from the sidebar or the account menu in the header.

- Change your name and optional date of birth.
- Change your email after entering your current password. Wrong passwords are rate-limited.
- Upload, change or remove a profile photo. The browser crops it to a square and resizes it to 256 px, which also removes metadata such as location. The server accepts PNG, JPEG or WebP up to 512 KB and checks the file signature.
- See your last 10 sign-in events (time, result, browser and OS, IP address) and the number of active sessions, and sign out all other sessions. Login history is deleted automatically after 90 days.

## Integrations (global)

**Integrations** in the sidebar holds the accounts that every app shares. Each card has Save, Test connection and Remove, and secrets are encrypted and never sent back to the browser.

| Integration | What to enter | Used for |
| --- | --- | --- |
| App Store Connect | Issuer ID, Key ID, `.p8` private key, Team ID, vendor number | TestFlight/App Store uploads, build status, download reports |
| Google Play | Service account JSON, developer account ID, reports bucket | Track uploads, release status, install reports |
| Expo (EAS) | Access token, owner | Builds and submissions |
| GitHub | Owner, release branch, app identifier prefix, token (or your `gh` CLI login) | Repository secrets, starting and reading workflow runs |
| Slack | Bot token, default channel | Create, build and release notifications |

## Release and analytics (per app)

A project's **Release** tab holds that app's iOS bundle ID, Android package, GitHub repository, release branch and Slack channel (defaults come from the GitHub prefix and owner).

- **Sync secrets to GitHub** copies the shared credentials into the app repository as secrets and variables, using the GitHub CLI.
- **Push to test** starts `release.yml` for Google Play internal testing and TestFlight. **Release to production** asks for the project name and an Android rollout percentage.
- **Workflow runs** lists release and CI runs from GitHub. **Store builds** shows live App Store Connect builds and versions, and Google Play tracks.

The **Analytics** tab shows iOS downloads (App Store Connect daily sales reports, about two days behind) and Android installs, uninstalls and active devices (Play Console install reports), for 7, 30 or 90 days, as a chart or table. Each platform reports its own errors, so a missing setting on one platform does not hide the other.

When you create an app, you can pick its Slack channel; the portal saves the release settings and posts a message to that channel.

## Where apps are created

Every app is created in the repository's `apps/` folder (`apps/<slug>/`). The portal does not let you choose another location, and the create-app skill follows the same rule. The portal's file browser does not list files inside `apps/`.

## Deleting a project

Use the delete icon on **Projects** or **Delete** on a project's page:

- **Remove from the portal only** deletes the run log and saved settings (including the encrypted Postal key) and keeps the folder.
- **Also delete the project folder** permanently deletes the folder and all its files. It is available only for folders directly inside `apps/`, after you type the project name. Projects created elsewhere before this rule can only be removed from the list.
- A project whose create-app run is still in progress cannot be deleted; cancel the run first.

## Project configuration

Click a row on **Projects** to open that project's configuration:

- **Overview**: name, status, agent, dates, location, and which folders exist (`website/`, `ui/`, `server/`, `marketing/`, `.github/workflows/`), each with an Open in VS Code link.
- **Email (Postal)**: the project's Postal URL, server API key, sending domain, sender name and address, and mail server mode (Development holds messages, Live delivers them), per [EMAIL.md](../../standards/EMAIL.md).
  - The API key is encrypted with AES-256-GCM using a local key in `data/secret.key` and is never sent back to the browser. Only its last four characters are shown. Leave the field blank to keep the saved key.
  - **Send test** makes a real `POST /api/v1/send/message` call to Postal, with a 10-second timeout.
  - **Create/Update server/.env** writes `POSTAL_API_URL`, `POSTAL_API_KEY`, `POSTAL_FROM_ADDRESS`, `POSTAL_FROM_NAME` and `POSTAL_MODE` into the project's `server/.env`, keeps other variables, and adds `.env` to the project's `.gitignore` if it is missing. Use this for local development only; use the secret store for staging and production.
- **Run log**: the live or saved create-app log.

Back up `data/secret.key`: without it, saved API keys cannot be decrypted and must be entered again.

## Dates

Date inputs use MUI X pickers with date-fns, and displayed dates use date-fns with the browser locale (English (India), Hindi or US English).

## Layout

- The sidebar has three modes: **full**, **icon** and **closed**. Switch with the header button or `Ctrl+B`, or use the arrow at the bottom of the sidebar to switch between full and icon. The portal remembers your choice. On narrow screens the sidebar opens as an overlay.
- The **Create** dropdown in the header opens a new app, a new standard or the create-app skill.
- All corners are 4px or less, per the radius rule in [UI/UX](../../standards/UI_UX.md).

For UI development, run `npm run dev:server` and `npm run dev:web` in two terminals, then open http://localhost:5173.

## How create-app runs

The portal finds the agent CLI on `PATH` or in the newest VS Code extension (Claude Code or ChatGPT/Codex). You can set paths in **Configuration → Portal settings**. It then runs one of these commands in the parent folder you choose:

| Agent | Command |
| --- | --- |
| Claude Code | `claude -p "/create-app <Name>" --permission-mode auto --output-format stream-json --verbose --add-dir <repo>` |
| Codex | `codex exec --sandbox workspace-write -c sandbox_workspace_write.network_access=true --add-dir <repo> -C <parent> "$create-app <Name>"` |

The skill must be linked into `~/.claude/skills/create-app` and `~/.codex/skills/create-app`. The Dashboard shows the link status and links the skill with one click, using a junction (no admin rights needed).

A run counts as **Created** only if the agent exits successfully and the project folder exists.

## Security

- The server listens on `127.0.0.1` only and rejects requests with an unknown `Host` header, which blocks DNS rebinding.
- Write requests need the `x-portal-request` header and a local `Origin`, so other websites cannot call the API.
- The file API only opens `.md`, `.yml`, `.yaml` and `.json` files inside this repository. It excludes `node_modules`, build output, lockfiles and the portal itself.
- A save fails if the file changed after you opened it.
- Agent processes run with argument arrays and no shell. Project names allow only letters, numbers, spaces, dots, hyphens and underscores.

Runtime data (settings, project list, run logs) is stored in `tools/portal/data/`, which Git ignores.

## Checks

```sh
npm run typecheck
npm test
```
