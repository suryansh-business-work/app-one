# Duncit port: Developers portal, part "all" (parity checklist)

This checklist covers the whole Duncit Developers console:

- the shell and the dashboard
- API keys
- the API reference with its Try-It console
- the Onboarding API workspace, which the console mounts from `packages/onboarding-integrations`: API catalogue and tests, partner API clients, callback hooks and deliveries, health and validation
- Integration Logs

The content of Duncit's public endpoints is Duncit-only and is excluded: venues, slots, bookings and applicant onboarding (see Excluded). The machinery around those endpoints is generic and is kept. That means key auth, scopes, per-client limits, correlation IDs, masked request logs, signed callbacks with retries, server-run tests and health checks.

Ticking a line means dashapp does that thing at the same depth, in Rust (`portal-engine` + `portals/developers/server`) and React +
MUI (`portals/developers/web` on `@dashapp/platform-ui`).

How paths are written:

- Duncit UI paths are relative to `portals/developers/src/` in `duncit-all`. Files of the mounted package are written
  `packages/onboarding-integrations/src/...`.
- Duncit server paths start with `server/src/`.
- Shared Duncit packages are written `packages/<name>`.
- dashapp paths start with `core/platform/`.
- Quoted copy (labels, hints, errors) comes from `packages/i18n/src/bundles/developers.ts` and
  `packages/i18n/src/bundles/onboarding-integrations.ts` unless another file is named. Dashboard and table chrome copy comes from
  `packages/i18n/src/bundles/shell.ts`.

Other parts cover these, so they are not inventoried again here:

- `/profile` (shell ProfilePage: profile, security, activity, notifications, ai-usage) is in `admin/users-access.md`.
- The editable "Public API keys" rate-limit rule (API_KEY scope, 120/60s) lives in Tech › Rate Limiting, which is in
  `tech/security-flags-apps.md` §2-3. This part only lists the enforcement point on key-authenticated routes.
- The table API token (DuncitTable "GET API" dialog) is in `tech/security-flags-apps.md` §9.

Status legend: **missing** means nothing exists in dashapp. **shallow** means a record list or a partial view exists, but the
behaviour, provider wiring or depth is missing. **equivalent** means parity.

Acceptance steps: Duncit's own end-to-end catalogue for this console is
`server/src/modules/platform/e2eFlow/catalogue/staff-other-portals.ts` (the "Developers: Dashboard", "Developers: API keys" and
"Developers: API reference and Try-It" flows, lines 1527-1625). Its generic steps are the acceptance tests for groups 1-3.

---

## 0. Summary

| # | Group | Duncit routes | Components | dashapp today | Status |
|---|---|---|---|---|---|
| 1 | shell-nav-dashboard | `/`, `/login`, `/profile`, `*` | 4 | Shell + `overview` section (KPIs, widgets) | shallow |
| 2 | api-keys | `/keys` | 3 | `api-keys` custom section (`ApiKeys.tsx`) + key routes; keys only work on `whoami` | shallow |
| 3 | api-reference-try-it | `/docs` | 2 | `api-docs` custom section (`ApiDocs.tsx`, static reference of the session API) | shallow |
| 4 | partner-api-catalogue-test | `/onboarding-api` (`?selectedtab=api`) | 7 | none | missing |
| 5 | partner-api-clients | `/onboarding-api?selectedtab=integrations` | 5 | `api-clients` module (plain records) | shallow |
| 6 | callback-hooks-deliveries | `/onboarding-api?selectedtab=hooks` | 4 | `webhooks` module (plain records, nothing is sent) | shallow |
| 7 | health-validation | `/onboarding-api?selectedtab=health` | 2 | none | missing |
| 8 | integration-logs | `/onboarding-api/logs` | 3 | `integration-logs` custom section (`IntegrationLogs.tsx`, LogView); nothing writes logs | shallow |
| | **Total** | | **30** | | |

The Duncit folder has 18 files and 10 components. The mounted `packages/onboarding-integrations` adds 20 components. Its
`channels/*` (3 components) is not mounted by Developers and is OpenWA-only, so it is excluded. No folder is over 40
components, so no group is split further.

### MCP

- **Duncit** derives one MCP tool per GraphQL Query or Mutation field.
  - Naming: `server/src/microservices/mcp/catalog/naming.ts` `toolNameFor`. A tool is named `<category>_<snake_field>`.
  - `catalog/categories.ts`: `apiKeyTypeDefs: null`, so **developer API keys have no MCP tools at all**.
    `onboardingIntegrationTypeDefs` maps to `onboarding`.
  - Read tools:
    - `onboarding_onboarding_api_catalogue`
    - `onboarding_onboarding_integrations`
    - `onboarding_onboarding_callback_hooks`
    - `onboarding_onboarding_deliveries_table`
    - `onboarding_onboarding_integration_logs_table`
    - `onboarding_onboarding_integration_log`
    - `onboarding_onboarding_integration_health`
    - `onboarding_validate_onboarding_integration`
  - Write tools:
    - `onboarding_update_onboarding_integration` (confirm)
    - `onboarding_revoke_onboarding_api_client` (destructive word "revoke", so confirm)
    - `onboarding_save_onboarding_callback_hook` (confirm). The resolver refuses a create from MCP, so this is edit only.
    - `onboarding_delete_onboarding_callback_hook` (destructive)
    - `onboarding_test_onboarding_callback_hook` (confirm)
    - `onboarding_retry_onboarding_delivery` (confirm)
    - `onboarding_test_onboarding_api`
    - `onboarding_run_onboarding_safe_tests`
  - `catalog/denylist.ts` drops `createOnboardingApiClient` and `rotateOnboardingApiKey`, because they "return a new API key once"
    and a key "must never land in an AI's context".
  - `catalog/risk.ts` (around line 452) lists the confirm tools: updateOnboardingIntegration, saveOnboardingCallbackHook,
    testOnboardingCallbackHook, retryOnboardingDelivery (and the excluded saveOnboardingChannelSettings). `DESTRUCTIVE_WORDS`
    (delete, remove, cancel, revoke, ...) makes revoke and delete confirm too.
  - The resolver sets `source = MCP` when the client app is `mcp-tools` (`onboardingIntegration.resolver.ts` `sourceOf`), so the
    logs show MCP-driven changes.
  - Excluded tools: `onboarding_onboarding_channel_settings`, `onboarding_save_onboarding_channel_settings`,
    `onboarding_onboarding_applicant_status`.
- **dashapp** (`core/platform/engine/src/mcp.rs`):
  - Generic tools: `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`,
    `delete_record`, `summary`. Writes need a `reason` and the record `version`, and are audited in `_mcp_audit`.
  - Writes are refused for modules with `writes: "extension"`: `api-keys` and `api-requests`.
  - `Extension::mcp_tools` exists (`McpTool::read`, `write`, `raw`), but `portals/developers/server/src/main.rs` implements none.
    There is no confirm gate, no risk annotation and no denylist idea, so a tool cannot say "ask the user first".
  - Today `api-clients`, `webhooks`, `integrations` and `integration-logs` are plain modules. An AI can therefore create, edit and
    delete integration log rows and webhook rows through the generic tools, which Duncit never allows for logs.
- **dashapp must expose**, as developers extension tools:
  - Reads for every entity: keys, clients, hooks, deliveries, logs, requests, catalogue, health.
  - Writes with confirm for every state change.
  - Never a raw key or signing secret. Create and rotate hand back a one-time reveal link that a person opens in the portal
    (see Shared building blocks).
  - The per-group **MCP** paragraphs below list the exact tools.

---

## 1. shell-nav-dashboard: Shell, navigation, sign-in and the customisable dashboard

**Duncit sources (4 components, 10 files):**

- `App.tsx`, `main.tsx`, `apollo.ts`, `theme.ts`
- `config/app-config.ts`, `config/url-configs.ts`, `lib/session.ts`
- `components/AppShell.tsx`, `pages/LoginPage.tsx`, `pages/DashboardPage.tsx`

**Packages used:**

- `packages/shell`: PortalAppShell, PortalLoginPage, ProfilePage, createAuthed, createApolloClient, createSession, mountPortal,
  parseEnvRoles, useTranslation
- `packages/dashboard`: DuncitDashboard, DashboardGrid, DashboardToolbar, ArrangeMenu, DashboardWidgetCard, useDashboardLayout,
  persistence, download
- `packages/user-context` (createSessionUserLoader), `packages/logs`, `packages/app-settings` (`DEVELOPERS_BUNDLE`),
  `packages/theme`

**Server:** `server/src/modules/platform/dashboardLayout/dashboardLayout.schema.ts` and `dashboardLayout.resolver.ts`
(myDashboardLayout, saveDashboardLayout, resetDashboardLayout).

### Routes and navigation
- [ ] Route table (`App.tsx`):
  - `/login` is public.
  - Behind `createAuthed` with the AppShell: `/profile`, `/` (Dashboard), `/keys`, `/docs`, `/onboarding-api`, and
    `/onboarding-api/logs` (`IntegrationLogsPage tableId="developers-onboarding-logs"`).
  - `*` goes to `/`.
- [ ] Navigation order and icons (`config/app-config.ts`):
  - Dashboard `/` (dashboard)
  - API Keys `/keys` (key)
  - API Reference `/docs` (docs)
  - Onboarding API `/onboarding-api` (code)
  - Integration Logs `/onboarding-api/logs` (hub)

  dashapp today has these sections in `core/platform/portals/developers/portal.json`:

  - group API: overview, api-keys, api-requests ("Request logs"), api-docs
  - group Connections: api-clients, webhooks, integrations, integration-logs

  dashapp needs a "Partner API" section: one tabbed workspace for API & Test, Clients, Callback hooks and Health (groups 4-7),
  so that Clients and Webhooks stop being bare module tables.
- [ ] Console identity (`config/app-config.ts`):
  - key `developers`, name "Developers", fullName "Duncit Developers"
  - tagline "API keys and venue APIs — availability, slots and bookings.", rewritten without venues
  - promo "Build on Duncit", which becomes the org or product name
- [ ] Accent palette, indigo: light #a5b4fc, main #6366f1, hover #4f46e5, active #4338ca (`config/app-config.ts`).
- [ ] Access roles:
  - The UI requires `DEVELOPERS_MANAGER` by default, overridable with `VITE_REQUIRED_ROLES` (`config/app-config.ts`).
  - The server lets keys be managed by `API_KEY_MANAGE` = SUPER_ADMIN, TECH_MANAGER, DEVELOPERS_MANAGER
    (`server/src/modules/platform/apiKey/apiKey.resolver.ts`).
  - Integrations allow `INTEGRATION_RW` = SUPER_ADMIN, ONBOARDING_MANAGER, TECH_MANAGER, DEVELOPERS_MANAGER
    (`server/src/modules/survey/integration/onboardingIntegration.resolver.ts`).
  - dashapp: `manager()` in `core/platform/portals/developers/server/src/routes.rs` allows an org owner, org admin or platform
    admin, and members are read-only. A portal-scoped "developers manager" grant is the generic equivalent of the Duncit role,
    so a non-admin can be given developer access.
- [ ] The rate-limiter app key is sent with every call (`apollo.ts` `app: appConfig.key`). In dashapp the console is the portal
  container itself, so this is equivalent.
- [ ] Per-console session token key `developers_token` and colour-mode key `developers_color_mode` (`lib/session.ts`,
  `config/app-config.ts`). dashapp: the SSO cookie and `ColorModeProvider`, so equivalent.
- [ ] Copy fallback bundle `DEVELOPERS_BUNDLE` (`main.tsx` `i18nFallback`). dashapp has no i18n layer, so the copy goes into the
  components.

### Sign-in and profile
- [ ] Login (`pages/LoginPage.tsx` → PortalLoginPage). dashapp uses SSO, see Excluded.
- [ ] `/profile` (`App.tsx` → `packages/shell` ProfilePage, `profileTo="/profile"` in `components/AppShell.tsx`). Covered by
  `admin/users-access.md`.

### Dashboard (`pages/DashboardPage.tsx`, `dashboardId="developers.overview"`)
- [ ] Header "Developers" with the subtitle "Build on Duncit — venue APIs for slots, availability and bookings.", rewritten
  without venues.
- [ ] Two clickable navigation widgets:
  - "API Keys" (KeyIcon) goes to `/keys`, with the text "Generate and revoke the keys your integrations authenticate with."
  - "API Reference" (MenuBookIcon) goes to `/docs`, with the text "Venue discovery, slot availability and slot booking endpoints
    — with a live Try-It console.", rewritten.
  - dashapp should add tiles for Partner API and Integration Logs too.
- [ ] Default layout: widget i at x = i×6, y 0, w 6, h 3, with minW 3 and minH 2.
- [ ] 12-column draggable and resizable grid (`packages/dashboard/src/DashboardGrid.tsx`, `useGridStack.ts`):
  - "Customise layout" enters edit mode ("Editing layout"), with the hint "Drag widgets by their handle, or drag a corner to
    resize."
  - Each widget has a drag handle labelled "Drag to move this widget".
- [ ] Keyboard alternative to dragging, "Move or resize widget" / "Move or resize {name}" (`ArrangeMenu.tsx`, WCAG 2.5.7):
  Move earlier, Move later, Make wider, Make narrower, Make taller, Make shorter.
- [ ] Save layout ("Saving…"), saved per user on the server (`persistence.ts`, `useDashboardLayout.ts`).
  - Success is silent: leaving edit mode is the confirmation.
  - Errors show inline above the grid, not as a toast:
    - "Could not save your layout. Please try again."
    - "Could not load your saved layout — showing the default arrangement."
  - Cancel drops the changes.
- [ ] Reset to default:
  - It asks to confirm with "Reset this dashboard?" / "Your saved arrangement is deleted and the default layout comes back. This
    affects only you." and the button "Reset layout".
  - On failure it shows "Could not reset your layout. Please try again."
- [ ] Download the dashboard as arranged, as a PNG (`download.ts`, `useDashboardDownload.ts`): "Download", then "Preparing
  download…". On failure it shows "Could not download this dashboard. Please try again."
- [ ] dashapp keeps its own KPIs (active-keys, expired-keys, request-errors, active-clients, failing, connected,
  integration-failures) and widgets (requests-by-outcome, requests-per-day, requests-by-key, integrations-by-status,
  clients-by-environment, webhooks-by-status, clients-added, integration-logs-by-kind). They become widgets inside the
  customisable grid.

**MCP.**

- Duncit: none for this console. The dashboard layout tools belong to the platform category and are covered by the shell port.
- dashapp: the engine `summary` tool already returns the KPIs, so nothing more is needed. A per-user layout is UI state and gets
  no tool.

**dashapp today:**

- `core/platform/ui/src/shell/Shell.tsx` provides the sections drawer, org switcher and user menu.
- `core/platform/ui/src/sections/OverviewSection.tsx` renders the overview: `charts/KpiTiles.tsx`, ChartGrid / SpecChart,
  TrendChart, in a fixed layout.
- `core/platform/portals/developers/portal.json`: kpis, widgets, sections.

Gaps:

- no navigation tiles
- no customisable grid, no per-user saved layout, no reset and no PNG download
- no portal-scoped developers role
- the nav has no Partner API workspace

---

## 2. api-keys: API keys (list, create with one-time reveal, revoke, scopes, enforcement)

**Duncit sources (3 components):** `pages/api-keys/ApiKeysPage.tsx`, `pages/api-keys/ApiKeysTable.tsx`,
`pages/api-keys/CreateKeyDialog.tsx`, `pages/api-keys/queries.ts`.

**Packages used:**

- `packages/table`: DuncitTable, useApolloTableFetch, formatDateCell
- `packages/onboarding-integrations`: CheckList, scopeLabel
- `packages/buttons`: DuncitButton, DuncitIconButton
- `packages/shell`: useTranslation

**Server:**

- `server/src/modules/platform/apiKey/apiKey.model.ts`, `apiKey.service.ts`, `apiKey.schema.ts`, `apiKey.resolver.ts`
- `server/src/middleware/apiKey.ts` (`requireApiKey`)
- the generic part of `server/src/modules/venues/publicApi/venueApi.router.ts`

### Page (`ApiKeysPage.tsx`)
- [ ] Title "API Keys" and subtitle "Authenticate /api/v1 requests with the x-api-key header." In dashapp the path becomes the
  versioned key API (group 3).
- [ ] Toolbar button "Create key" (contained, AddIcon). Errors show in an Alert above the table.
- [ ] The table refetches after a create or a revoke (`refetchRef`), and the list is fetched by the server
  (`useApolloTableFetch(MY_API_KEYS_TABLE, 'myApiKeysTable')`).

### Table (`ApiKeysTable.tsx`, tableId `developers-api-keys`)
- [ ] Server-paged table (`myApiKeysTable(query: TableQueryInput)` returns `{total, rows}`), with the default sort `created_at`
  desc.
- [ ] Search placeholder "Search name or key prefix". It searches name and key_prefix (`apiKey.service.ts` `tableForOwner`).
- [ ] Columns:
  - Name: text, flex.
  - Key: `key_prefix…`, monospace.
  - Scopes: chips, filtered as a comma-joined value.
  - Created: date, "d MMM yyyy, h:mm a".
  - Last used: date.
  - Status: chip, "Active" (success) or "Revoked" (default). Not filterable; it sorts by `revoked_at`.
  - Revoked at: date, **hidden by default**.
  - Actions.
- [ ] Every column sorts. The server filters are: name and key_prefix (text), scopes (string), and created_at, last_used_at,
  revoked_at (date ranges) (`tableForOwner`).
- [ ] Row action "Revoke" (error colour), shown only on active keys. Duncit revokes at once with no confirm. dashapp keeps its
  confirm, which is better.
- [ ] Empty state "No API keys yet — create one to start calling the venue APIs.", reworded.
- [ ] DuncitTable chrome (`packages/table`):
  - column menu (hide and show, "Reset columns"), persisted per tableId
  - density
  - header filter popovers with active filter chips
  - Download menu: "Current page as CSV", "Current page as JSON", "All rows as CSV", "All rows as JSON"
  - "GET API" dialog
  - Range row selection ("To row", "Select") is in the shell bundle `table`/`rows` keys.
- [ ] Owner scoping: `myApiKeysTable` returns only the caller's keys, and another DEVELOPERS_MANAGER does not see them (e2e
  "Browse my keys"). dashapp keys are org-wide.
  - Add a "Created by" column and a "Mine / All" filter.
  - Decide whether a member may manage their own keys. Today members are read-only.

### Create dialog (`CreateKeyDialog.tsx`)
- [ ] Title "Create API key", which becomes "API key created" once the key is made.
- [ ] Key name: required, placeholder "e.g. Staging integration", autofocus. "Create key" stays disabled while the trimmed name is
  empty or a request is running, and reads "Creating…" while busy.
- [ ] Scopes: a CheckList built from the server list `apiKeyScopes`, with labels from `scopeLabel`, shown only when there are
  options. Hint "Give the key only what it needs. Pick none for the venue API scopes."
  - With no scope picked, only `{name}` is sent and the server applies the default scopes.
  - dashapp: the scope list is hard-coded in `web/src/ApiKeys.tsx` and `schemas.ts`. It must come from the server, with labels,
    and the default must be shown.
- [ ] After create:
  - the warning "Copy this key now — it is shown only once and cannot be recovered."
  - a read-only monospace field with a copy icon button ("Copy API key") that shows "Copied to clipboard"
  - the button "Done"
- [ ] Closing resets the name, the scopes and the copied flag. Reopening shows no trace of the old key (e2e).
- [ ] Server errors show in an Alert inside the dialog, for example "Key name must be 80 characters or less".

### Server rules (`apiKey.service.ts`, `apiKey.model.ts`, `middleware/apiKey.ts`)
- [ ] Create:
  - The name is trimmed. Errors: "Key name is required" and "Key name must be 80 characters or less".
  - Scopes are de-duplicated and checked against `ALLOWED`, else "Unknown scope: x".
  - The default scopes are `DEFAULT_API_KEY_SCOPES`.
  - dashapp `keys.rs` matches the name rules. Its default is `["read"]`.
- [ ] Key format `dk_live_` + 24 random bytes in hex, a 10-character prefix, and SHA-256 `key_hash` (unique). Only the hash is
  stored and the raw key is answered once (`{raw_key, api_key}`). dashapp `keys.rs` is equivalent.
- [ ] Fields: name (≤80), key_hash, key_prefix, owner_user_id, scopes, last_used_at, revoked_at, timestamps. dashapp adds client,
  expiresOn, replacedBy and notes, which is richer.
- [ ] Revoke:
  - Only the owner's key, and only while `revoked_at` is null. Otherwise NOT_FOUND "API key not found or already revoked".
  - It answers `{id, revoked_at}`.
- [ ] Verify:
  - a hash lookup of a non-revoked key
  - `last_used_at` is bumped fire-and-forget
- [ ] `requireApiKey(...scopes)` on every key route:
  - 401 `invalid_api_key` for a missing, unknown or revoked key
  - 403 `insufficient_scope`
  - the platform limiter rule keyed on API_KEY ("Public API keys", 120/60s, editable in Tech › Rate Limiting): 429
    `rate_limited` with `Retry-After`
  - attaches `req.apiKey`
  - A rate-limited key does not affect other keys (e2e).
- [ ] dashapp enforcement gap:
  - A key is accepted only by `GET /api/v1/whoami` (`routes.rs`). The engine record API (`/api/o/{org}/m/{module}...`) never
    reads `x-api-key`; `PUBLIC_HEADERS` lists it only for CORS.
  - So scopes, expiry and client suspension protect nothing yet.
  - Every portal has its own database, so honouring keys in other portals needs the key hashes (and their revocations)
    replicated through events, and request events flowing back to developers `api-requests`.
- [ ] dashapp extras to keep:
  - rotate (`POST /api/o/{org}/keys/{id}/rotate`), with `replacedBy` and the note "Rotated from {prefix}…"
  - expiry date, with "This API key has expired."
  - client link, with client suspension honoured
  - Authorization: Bearer as well as `x-api-key`

**MCP.**

- Duncit: none (`apiKeyTypeDefs: null`).
- dashapp must expose:
  - `list_api_keys` (search, status, client, created-by, paging)
  - `get_api_key`, which never returns a hash or the raw key
  - `update_api_key` (name, notes, expiry, scopes; write, confirm when scopes widen)
  - `revoke_api_key` (write, confirm)
  - `create_api_key` and `rotate_api_key` (write, confirm). They answer a one-time reveal link (15 min, owner or admin only)
    instead of the key. The key never appears in the tool answer or in `_mcp_audit`.

**dashapp today:**

- `core/platform/portals/developers/web/src/ApiKeys.tsx`:
  - Active / Revoked / All tabs and an MUI table of at most 100 rows
  - create dialog with name, client, scopes, expiry and notes
  - SecretDialog
  - rotate and revoke confirms
- `web/src/api.ts`, `web/src/schemas.ts`
- `server/src/keys.rs`, `server/src/routes.rs`, `server/src/tests.rs`
- `portal.json` `api-keys` (`writes: extension`)

Gaps:

- no server-paged table: no search, no column sort, no column or date filters, no paging past 100, no CSV/JSON export, no
  column chooser, no hidden Revoked-at column
- scopes are hard-coded on the client
- no owner column or filter
- keys are not enforced on any record route, with no scope 403 and no per-key platform limit
- no MCP tools

---

## 3. api-reference-try-it: API reference with a live Try-It console

**Duncit sources (2 components):** `pages/api-docs/ApiDocsPage.tsx`, `pages/api-docs/TryItPanel.tsx`,
`pages/api-docs/apiReference.ts`.

**Packages used:** `packages/buttons` (DuncitButton), `packages/shell` (useTranslation).

**Server:** the generic part of `server/src/modules/venues/publicApi/venueApi.router.ts`, mounted at `/api/v1` in
`server/src/index.ts` line 1208.

### Page (`ApiDocsPage.tsx`)
- [ ] Title "API Reference" and subtitle "Venue APIs, versioned under {base}. Authenticate every request with the {header}
  header." The base is `API_BASE`, which is the API host + `/api/v1` (`apiReference.ts`), and the header is
  `API_KEY_HEADER = 'x-api-key'`.
- [ ] A password field "Your API key (used by Try-It, never stored)", placeholder `dk_live_…`, max width 480. Once a key is pasted
  every curl sample contains it (e2e). Otherwise the placeholder is `YOUR_API_KEY` (`buildCurl`).
- [ ] One accordion per endpoint:
  - Summary: method chip (GET success, POST primary, DELETE error), the path in monospace, the title (hidden on xs) and a scope
    chip.
  - Details:
    - description
    - curl in a `<pre>` (`buildCurl`, with path params filled by `buildPath`)
    - "SAMPLE RESPONSE" as pretty JSON
    - a divider, then "TRY IT" with TryItPanel

### Try-It (`TryItPanel.tsx`)
- [ ] One TextField per parameter, labelled `name (where)`, with the description as helper text and marked required where
  needed.
- [ ] "Send request" (PlayArrow) is disabled while busy, while no key is pasted, or while a required parameter is empty. While
  sending it reads "Running…".
- [ ] With no key it shows "Paste an API key above to send live requests."
- [ ] The request is a real `fetch` with `x-api-key`. Body parameters are sent as a JSON body with `Content-Type:
  application/json`.
- [ ] The answer shows "HTTP {status}", green under 400 and red otherwise, with pretty JSON (max height 320). A network error
  shows a red Alert with the browser error, or "Request failed".

### Public API surface (generic part of `venueApi.router.ts`)
- [ ] `cors()` and a JSON body limit of 256 KB.
- [ ] An unauthenticated index `GET /api/v1/` that answers `{name, version, docs}`.
- [ ] Error mapping:
  - BAD_USER_INPUT and BAD_REQUEST → 400
  - FORBIDDEN → 403
  - NOT_FOUND → 404
  - CONFLICT → 409
  - anything else → 500 `internal_error`
  - Every error answers `{"error": "<code or message>"}`.
- [ ] The scope is printed on every endpoint, and the server enforces exactly that scope (group 2).

**MCP.**

- Duncit: none.
- dashapp must expose:
  - `get_api_reference`, which reads the endpoint catalogue the docs page renders
  - `test_api_endpoint` from group 4 covers running one

**dashapp today:**

- `core/platform/portals/developers/web/src/ApiDocs.tsx` and `apiReference.ts`:
  - a static TypeScript reference of the session API (session, health, summary, records list, board, create, read, update,
    delete, restore, files, mcp) plus `GET /api/v1/whoami`
  - groups, an auth chip, curl
  - Try it from the browser with the session cookie, and `x-portal-request` on writes
- `ApiDocs.test.tsx`

Gaps:

- No versioned key-authenticated REST surface exists for Try-It to exercise. Only whoami takes a key, so there is no
  `/api/v1/o/{org}/m/{module}...` with scope per endpoint.
- No "Your API key" field: Try-It always uses the session.
- No scope chip per endpoint.
- No unauthenticated `GET /api/v1/` index.
- The reference is a static client file, not served by the server from the portal definition. It cannot list a portal's
  modules, fields and enums.
- No shared error-code map (`invalid_api_key`, `insufficient_scope`, `rate_limited`, `internal_error`).

---

## 4. partner-api-catalogue-test: Partner API workspace, endpoint catalogue and server-run tests

**Duncit sources (7 components):**

- `pages/onboarding-api/OnboardingApiPage.tsx`
- `packages/onboarding-integrations/src/Workspace.tsx`, `CodeBlock.tsx`, `labels.ts`, `queries.ts`, `types.ts`
- `packages/onboarding-integrations/src/api/ApiCataloguePanel.tsx`, `api/EndpointCard.tsx`
- `packages/onboarding-integrations/src/api/api-test/ApiTestPanel.tsx`, `api-test.form.tsx`, `api-test.types.tsx`, `index.tsx`

**Packages used:**

- `packages/tabs` (useTabParam)
- `packages/ui` (QueryGuard, DuncitErrorBoundary, PageHeader, SectionCard)
- `packages/dialogs` (notify)
- `packages/buttons`

**Server:** in `server/src/modules/survey/integration/`:

- `onboardingApi.catalog.ts`
- `onboardingApi.router.ts`, mounted at `/onboarding-api/v1` (`server/src/index.ts` line 1210)
- `onboardingIntegration.checks.ts` (testApi, runSafeTests)
- `onboardingLog.ts`

### Workspace (`OnboardingApiPage.tsx`, `Workspace.tsx`)
- [ ] Page title "Onboarding API" and subtitle "Documentation, Test API, partner credentials, callback hooks and logs for the
  onboarding API." It becomes "Partner API" in dashapp.
- [ ] Tabs `api`, `integrations`, `hooks`, `health`, with labels "API & Test", "Integrations", "Callback hooks", "Health &
  validation". `channels` is excluded.
  - The selected tab lives in the URL (`?selectedtab=`, `useTabParam`), and the tab bar scrolls.
  - `idPrefix "developers-onboarding"` keeps tab and panel ids unique.
- [ ] Every panel is wrapped in its own error boundary (`DuncitErrorBoundary`, `resetKey` = the tab), so one broken panel does
  not blank the page.

### Catalogue (`api/ApiCataloguePanel.tsx`, query `onboardingApiCatalogue`)
- [ ] The catalogue is served by the server: `{base_url, header, groups, endpoints[]}`. Each endpoint has id, group, method,
  path, summary, scope, applicant_proof, params[] (name, in, type, required, description), request_example, response_example
  and testable.
- [ ] An info Alert "Base path: `<base_url>`" with "Send the partner key in the {header} header. Each endpoint needs the scope
  shown on it."
- [ ] Endpoints are grouped in server order under group labels. Duncit's groups (CONFIG, AVAILABILITY, APPLICANT, MEETING) are
  excluded content. dashapp groups by portal and module.
- [ ] Wrapped in QueryGuard, which handles loading, error and retry.

### Endpoint card (`api/EndpointCard.tsx`)
- [ ] An accordion. The summary shows the method chip (GET success, POST primary, PATCH/PUT warning, DELETE error), the path and
  the summary.
- [ ] Chips "Scope: <label>" and a proof chip ("Key only", or "Key + the applicant's email code (email_token)"). dashapp needs
  only "Key only" unless a portal defines a second factor.
- [ ] Parameters table with the columns Name (plus "(required)"), In, Type and Description. With none it shows "No parameters."
- [ ] "Request example" (only when there is one) and "Response example", as pretty JSON (`prettyJson`).

### Server-run test (`api/api-test/*`, `testOnboardingApi(endpoint_id, params)`)
- [ ] A non-testable endpoint shows only the info Alert "This endpoint changes data, so only a partner holding a real applicant's
  code can call it." In dashapp the wording becomes "...so it cannot be tested from here".
- [ ] Form field "Parameters as JSON": multiline, at least 3 rows, monospace, spellcheck off. It is prefilled from
  `paramsTemplate`, an object with every parameter name set to "" (or `{}`).
- [ ] Validation (zod, `api-test.types.tsx`): empty, or one JSON object. Otherwise "Write the parameters as one JSON object, for
  example {"request_no": "ONB-123"}".
- [ ] The button reads "Test API", then "Testing…".
- [ ] Result:
  - a success Alert "Answered in {ms} ms", or an error Alert "Failed in {ms} ms · error"
  - the caption "Correlation ID {id}"
  - the response in a CodeBlock, **masked**
- [ ] Server (`onboardingIntegration.checks.ts` testApi):
  - an unknown endpoint gives NOT_FOUND "Unknown endpoint"
  - a non-testable one gives BAD_USER_INPUT "This endpoint changes data, so it cannot be tested from here"
  - `parseParams` must give a JSON object, else 'params must be a JSON object, e.g. {...}'
  - it runs **the same handler as the REST route**
  - the response goes through `maskForLog`
  - it writes an API_REQUEST log row with integration `TEST`, event_type `test:<id>` and summary "Test METHOD path"
- [ ] "Run safe API tests" (`runOnboardingSafeTests`) calls every testable (read-only) endpoint once. The results show in the
  Health tab (group 7).

### Partner REST surface (`onboardingApi.router.ts`), generic machinery only
- [ ] CORS, a JSON body limit of 128 KB, and an index `GET /` that lists the endpoints.
- [ ] Every catalogue row is mounted with `requireApiKey(scope)`, so the catalogue and the router cannot drift apart.
- [ ] Each request gets a correlation id (`newCorrelationId`, a UUID), answered in the `x-correlation-id` header.
- [ ] The key's integration (client) must be enabled, else 403 `integration_disabled`.
- [ ] Per-client rate limit, a fixed 1-minute window (`RateWindow`, key `<integrationId>:<minute>`, TTL): 429 `rate_limited` with
  `Retry-After: 60`.
- [ ] After each call it stamps the client's `last_success_at`, `last_failure_at` and `last_error`, and writes a masked
  API_REQUEST log row (group 8).
- [ ] The error map adds UNAUTHENTICATED → 401, TOO_MANY_REQUESTS → 429 and SERVICE_UNAVAILABLE → 503 to the group 3 map.

**MCP.**

- Duncit: `onboarding_onboarding_api_catalogue` (read), `onboarding_test_onboarding_api` (write, no confirm),
  `onboarding_run_onboarding_safe_tests`.
- dashapp must expose:
  - `get_api_catalogue` (read)
  - `test_api_endpoint(endpoint_id, params)` (write, read-only endpoints only)
  - `run_safe_api_tests` (write)

  Answers are masked and carry the correlation id.

**dashapp today:** none. `ApiDocs.tsx` is a client-side static list with browser Try-It, and nothing runs on the server or is
logged.

Gaps:

- no server-served endpoint catalogue (with scope, testable flag and examples)
- no server-run test with a correlation id, masked answer and log row
- no safe-test sweep
- no URL-synced tab workspace with per-panel error boundaries
- no `x-correlation-id`
- no per-client enable switch or per-client limit at the key route

---

## 5. partner-api-clients: Partner API clients and built-in channels (Integrations tab)

**Duncit sources (5 components):**

- `packages/onboarding-integrations/src/integrations/IntegrationsPanel.tsx`, `integrations/IntegrationRow.tsx`
- `integrations/api-client-form/api-client-form.tsx`, `api-client-form.types.tsx`, `index.tsx`
- `KeyRevealDialog.tsx`, `CheckList.tsx`

**Packages used:** `packages/dialogs` (useConfirm, notify), `packages/buttons`, `packages/ui`.

**Server:** in `server/src/modules/survey/integration/`:

- `onboardingIntegration.service.ts` (ensureBuiltIns, createApiClient, updateIntegration, rotateKey, revokeApiClient,
  pubIntegration)
- `onboardingIntegration.model.ts` (Integration, RateWindow)
- `onboardingIntegration.constants.ts` (BUILT_IN_INTEGRATIONS, kinds, SCOPES, rate limits)
- `onboardingIntegration.resolver.ts`

### Panel (`IntegrationsPanel.tsx`, query `onboardingIntegrations`)
- [ ] Two sections:
  - "Built-in channels": every integration whose kind is not API_CLIENT.
  - "Partner API clients", with the empty state "No partner API client yet."
- [ ] "Add API client" opens the dialog "New API client" with ApiClientForm. On success the key reveal dialog opens.
- [ ] Notifications "Saved." / "Could not save. Try again." The list refetches after every change.

### Client card (`IntegrationRow.tsx`)
- [ ] The name and a kind chip. Kind labels: WEBSITE Website, EMAIL Email, MCP "Duncit MCP", API_CLIENT "API client". OPENWA is
  excluded.
- [ ] For clients:
  - scope chips
  - "{count} requests a minute · Key {prefix}…", or "No live key" once the key is revoked
- [ ] Caption "Last success {when} · Last failure {when}" ("Never" when empty), and `last_error` in red (masked by the server).
- [ ] A Switch with the aria label "Switch {name} on or off", which calls `updateOnboardingIntegration {enabled}`.
- [ ] For clients only, the buttons "Rotate key" and "Revoke".
  - Rotate asks to confirm with "Rotate this key?" / "The current key stops working at once. The new key is shown only once."
    (destructive tone). The new key is then revealed.
  - Revoke asks to confirm with "Revoke this API client?" / "Its key stops working at once and the client is switched off. Its
    logs stay."

### Client form (`api-client-form/*`)
- [ ] Partner name: required and trimmed, 1..80. Errors "Enter the partner's name" and "Keep the name under {max} characters".
- [ ] Scopes: a CheckList. At least one known scope, else "Pick at least one scope". Hint "Give only what the partner needs."
- [ ] Requests per minute: a whole number from 1 to 600, default 60. Helper "A whole number from {min} to {max}".
- [ ] Buttons "Cancel" and "Create client".

### Key reveal (`KeyRevealDialog.tsx`, kind key | secret)
- [ ] Title "Copy the key now", or "Copy the signing secret now" for a secret.
- [ ] Warning "This is the only time the full key is shown. Keep it in the partner's secret store." For a secret the warning
  explains that the partner checks each callback's signature with it.
- [ ] The value in a code block, and a copy button showing "Copied". If copying fails it notifies "Could not copy. Select the
  text and copy it by hand."
- [ ] The confirm button "I have copied it" closes the dialog. Nothing is kept.

### Server rules (`onboardingIntegration.service.ts`)
- [ ] `ensureBuiltIns` upserts the built-in channels on the first read (enabled true, rate 60). dashapp's equivalents of the
  built-in channels are the portal's own public surfaces: the key API, MCP, public routes and email. Each gets a kill switch
  and a health stamp.
- [ ] Checks:
  - checkName: "Name the integration" / "Keep the name under 80 characters"
  - checkScopes: non-empty and known, "Give the credential at least one scope"
  - checkRate: "The rate limit is a whole number of requests per minute from 1 to 600"
- [ ] `createApiClient`:
  - creates the ApiKey "Onboarding · {name}" (≤80), with the integration key `API_<8 hex upper>` and kind API_CLIENT
  - answers the raw key once
- [ ] `updateIntegration`: name, enabled, rate and scopes.
  - Scopes are allowed only on API_CLIENT ("Only an API client has scopes").
  - The scopes are **synced to the client's ApiKey**.
- [ ] `rotateKey`: revoke the old key and create a new one with the same scopes. Only the new key is shown.
- [ ] `revokeApiClient`: revoke the key and set enabled to false. The row stays for its logs.
- [ ] `pubIntegration`:
  - `key_prefix` is shown only while the key is live
  - `key_last_used_at`
  - `last_error` is masked
- [ ] Every change is written to the audit log with who made it. A secret is never logged (resolver).
- [ ] The limit is per client and counted in `RateWindow`. dashapp `routes.rs` counts per key (requests by that key in the last
  minute), so the count must move to per client.

**MCP.**

- Duncit:
  - `onboarding_onboarding_integrations` (read)
  - `onboarding_update_onboarding_integration` (confirm)
  - `onboarding_revoke_onboarding_api_client` (destructive)
  - Create and rotate are denylisted.
- dashapp must expose:
  - `list_api_clients`, `get_api_client` (read)
  - `create_api_client` (write, confirm; the key comes back through a one-time reveal link)
  - `update_api_client` (name, scopes, rate, contact; confirm)
  - `set_api_client_enabled` (confirm)
  - `rotate_api_client_key` (confirm; reveal link)
  - `revoke_api_client` (confirm)
  - `delete_api_client` (confirm; refused while the client has live keys)
  - `list_channels`, `set_channel_enabled` (confirm)

**dashapp today:**

- `core/platform/portals/developers/portal.json` `api-clients` is a plain module:
  - fields name, owner, contactEmail, environment (sandbox/production), scopes (read/write/delete/webhooks/admin), status
    (active/suspended/revoked), rateLimit (default 60), keyPrefix, expiresOn
  - unique [name, environment]
- `routes.rs` honours a suspended or revoked client and the client `rateLimit` on whoami.
- The `integrations` module (razorpay, stripe, ...) is a third-party provider list. It is **not** Duncit's Integrations tab,
  and provider connections belong to `core/platform/portals/integrations`.

Gaps:

- no client cards with health, last success or failure and the last error
- `status` is a plain field anyone can edit through the generic API: no enable switch with a confirm, and no `writes:
  extension`
- no "create client and issue its key" step with a one-time reveal
- no client-level rotate or revoke (rotate exists only per key)
- client scopes do not bound or sync to key scopes
- the limit is counted per key, not per client
- no built-in channel kill switches
- the `integrations` module duplicates the Integrations portal

---

## 6. callback-hooks-deliveries: Signed callback hooks, delivery outbox, retries and the deliveries table

**Duncit sources (4 components):**

- `packages/onboarding-integrations/src/hooks/CallbackHooksPanel.tsx`, `hooks/HookCard.tsx`
- `hooks/callback-hook-form/callback-hook-form.tsx`, `callback-hook-form.types.tsx`, `index.tsx`
- `hooks/DeliveriesTable.tsx`, `hooks/deliveryColumns.tsx`

**Packages used:** `packages/table` (DuncitTable), `packages/dialogs` (useConfirm, notify), `packages/regex` (HTTPS_URL),
`packages/buttons`.

**Server:** in `server/src/modules/survey/integration/`:

- `onboardingIntegration.service.ts` (saveHook, deleteHook, testHook, deliveriesTable, pubDelivery)
- `onboardingDelivery.ts` (signBody, postWebhook, runDelivery, sweep, retryDelivery)
- `onboardingEvents.ts` (emitMeetingEvent fan-out, generic part)
- `onboardingIntegration.model.ts` (CallbackHook, Delivery)
- `onboardingIntegration.constants.ts`
- `server/src/utils/clusterJob.ts` (startClusterJob)

### Panel (`CallbackHooksPanel.tsx`, query `onboardingCallbackHooks`)
- [ ] An info Alert explaining the signature: "Each POST is signed: t=<unix time>,v1=<HMAC-SHA256 of "<t>.<body>"> in
  x-duncit-signature, with x-duncit-idempotency-key so a retry is never processed twice." The header names become
  `x-dashapp-*`.
- [ ] Empty state "No callback hook yet." Otherwise one HookCard per hook.
- [ ] "Add callback hook" opens the dialog "New callback hook". Edit opens "Edit callback hook".
  - Saving a new hook opens the secret reveal (KeyRevealDialog kind `secret`).
  - Saving an edit notifies "Saved.".
- [ ] "Send test" (`testOnboardingCallbackHook`) notifies "The endpoint answered." when the status is SUCCESS, else "The test
  failed: {error}". The deliveries table then refreshes (`refreshKey`).
- [ ] Delete asks to confirm with "Delete this callback hook?" / "It stops receiving events at once. Deliveries already sent stay
  in the logs."
- [ ] A "Deliveries" heading above the DeliveriesTable.

### Hook card (`HookCard.tsx`)
- [ ] The name and a chip, "Healthy" (on) or "Switched off". The URL in monospace and the event chips (event labels).
- [ ] Caption "Secret ends …{hint}" (the last 4 characters).
- [ ] Buttons "Send test", "Edit" and "Delete".

### Hook form (`callback-hook-form/*`)
- [ ] Name: required, at most 80.
- [ ] Callback URL: required. It must match `HTTPS_URL`, else "Enter a full https:// address". Helper "A public https://
  address."
- [ ] Events to send: a CheckList from the server event catalogue. At least one known event, else "Pick at least one event".
  - Duncit events are Duncit content (application and meeting).
  - dashapp events are `<portal>.<module>.<created|updated|deleted|restored>` plus the extension events each portal publishes.
    This needs an event catalogue (Shared building blocks).
- [ ] Switched on: a Switch, default true.
- [ ] Buttons "Cancel" and "Save".

### Deliveries table (`DeliveriesTable.tsx`, `deliveryColumns.tsx`, tableId `onboarding-deliveries`, `onboardingDeliveriesTable`)
- [ ] Server-paged.
  - Search "Search event, key or error" (event, idempotency_key, correlation_id, last_error).
  - Empty state "Nothing sent yet."
- [ ] Columns:
  - When: date
  - Channel: enum "Callback" (WEBHOOK). OPENWA is excluded.
  - Event: enum of catalogue events
  - Status: enum chip. PENDING "Retrying", SUCCESS "Delivered", FAILED "Failed", DEAD "Gave up".
  - Attempts: number, not filterable
  - Last error: not sortable or filterable
  - Retry: a row action
- [ ] Sort: created_at, event, status, attempts, channel. Filters: channel, event, status, created_at (date range).
- [ ] The "Retry" row action is shown when the status is not SUCCESS. It notifies "Sent again." / "Could not send it again."
- [ ] The answer is masked (`pubDelivery`): contact values, `last_error` and history errors.

### Server rules
- [ ] `saveHook`:
  - URL check (`assertCallbackUrl` via `isFetchable`): http(s) only, no credentials, and a non-public host is refused. Every DNS
    address must be public. Errors:
    - "Callback addresses must use https://"
    - "That address is not a public host this server may call"
    - "Enter a full https:// address"
  - Events must be known, else "Unknown event: …".
  - Name ≤80, URL ≤500.
- [ ] Signing secret:
  - A new hook gets `whsec_` + 48 hex, stored **sealed** (`secret_sealed`) with `secret_hint` (the last 4), and is answered once.
  - An edit answers `secret: null`.
  - From MCP, a create is refused: "Create a callback hook in ... its signing secret is shown once, to the person who creates
    it".
- [ ] `deleteHook`: NOT_FOUND "Callback hook not found".
- [ ] Event fan-out (`onboardingEvents.ts`):
  - every enabled hook subscribed to the event gets one Delivery
  - the idempotency key is `${event}:${id}:${...}:${hookId}` and unique, so a duplicate insert (11000) is a no-op
  - the payload is `{id, event, occurred_at, data{...}}` **without PII**
- [ ] Delivery model:
  - channel, event, `idempotency_key` (unique), correlation_id, hook_id, payload, status, attempts, next_attempt_at, last_error,
    test
  - `history[]` (at, ok, status_code, duration_ms, error), keeping the last 20
  - indexes {status, next_attempt_at} and created_at
- [ ] Sending (`postWebhook`):
  - The hook is re-read. If it was deleted, "The callback hook was deleted". If it is switched off and this is not a test, "The
    callback hook is switched off".
  - The URL is re-checked (SSRF), with redirect `manual` and a 10 s timeout.
  - Headers: content-type, user-agent "Duncit-Onboarding-Callbacks/1.0", event, idempotency key, timestamp, and the signature
    `t=<ts>,v1=<hex HMAC-SHA256 of "<ts>.<body>">` (`signBody`).
  - A 2xx answer is ok. Anything else is "The endpoint answered HTTP {status}".
- [ ] `runDelivery`:
  - attempts + 1, with a history entry
  - status:
    - SUCCESS when ok
    - DEAD when attempts reach `MAX_DELIVERY_ATTEMPTS` (8)
    - FAILED for a test
    - otherwise PENDING, with `next_attempt_at` = now + `backoffMs`, where backoff = min(60 s × 2^(attempt−1), 6 h)
  - `noteHealth` stamps the hook's last success or failure
  - it writes a CALLBACK log row:
    - status SUCCESS, RETRYING or FAILED
    - summary "Attempt N", or "Dead-lettered after the last retry"
    - request = payload, response = `{status_code}`, plus `delivery_id`
- [ ] Sweep job: every 60 s, the first run after 90 s, only on the cluster leader (`startClusterJob`), with a 2-minute lease,
  batches of 25 and one delivery at a time.
- [ ] `testHook`:
  - The event is the given one, else the hook's first event, else a default.
  - The idempotency key is `test:<hookId>:<corr>`, with `test: true` and a sample payload.
  - It runs at once, and a test never retries.
- [ ] `retryDelivery`: only from FAILED or DEAD, else "Only a failed or dead-lettered delivery can be retried". It sets the
  delivery to PENDING and runs it now.

**MCP.**

- Duncit:
  - `onboarding_onboarding_callback_hooks`, `onboarding_onboarding_deliveries_table` (read)
  - `onboarding_save_onboarding_callback_hook` (confirm, edit only)
  - `onboarding_delete_onboarding_callback_hook` (destructive)
  - `onboarding_test_onboarding_callback_hook` (confirm)
  - `onboarding_retry_onboarding_delivery` (confirm)
- dashapp must expose:
  - `list_webhooks`, `get_webhook` (read; hint only, never the secret)
  - `create_webhook` (confirm; the secret only through a one-time reveal link)
  - `update_webhook` (confirm)
  - `set_webhook_enabled` (confirm)
  - `delete_webhook` (confirm)
  - `test_webhook` (confirm)
  - `rotate_webhook_secret` (confirm; reveal link)
  - `list_webhook_deliveries`, `get_webhook_delivery` (read, masked)
  - `retry_webhook_delivery` (confirm)

**dashapp today:**

- `core/platform/portals/developers/portal.json` `webhooks` is a plain module: name, url (pattern `^https://`), events (free
  tags), status active/paused/failing, failures, lastDelivery, owner.
- Nothing subscribes to events or sends anything. The `failing` KPI and the `webhooks-by-status` widget read hand-entered
  values.

Gaps:

- no signing secret (sealed, hint, shown once)
- no HMAC signature, idempotency, timestamp or event headers
- no SSRF guard (public host, DNS check, no redirects)
- no event catalogue picker
- no subscription to engine events (Extension bindings on `<portal>.<module>.<action>`, cross-portal via RabbitMQ)
- no `webhook-deliveries` outbox (idempotency, backoff 1 min to 6 h, 8 attempts, then DEAD)
- no leased sweep job
- no test send and no retry
- no deliveries table
- no health stamps
- the module is writable through the generic API

---

## 7. health-validation: Channel health, validation checks and safe API tests

**Duncit sources (2 components):** `packages/onboarding-integrations/src/health/HealthPanel.tsx`, `health/CheckResults.tsx`.

**Packages used:** `packages/ui` (SectionCard), `packages/buttons`.

**Server:** `server/src/modules/survey/integration/onboardingIntegration.checks.ts` (health, validate, runSafeTests).

### Screens
- [ ] Card "Channel health" (`onboardingIntegrationHealth`):
  - one row per integration, with a chip "Switched off" (default tone), "Healthy" (success) or "Needs attention" (error)
  - the backlog line "Retrying {pending} · Failed tests {failed} · Gave up {dead}"
  - The OpenWA numbers line is excluded.
- [ ] Card "Run validation" (button "Checking…" while running, `validateOnboardingIntegration`):
  - empty state "Run validation to check every channel."
  - each row has a PASS / WARN / FAIL chip, the title "label · message" and the detail below
- [ ] Card for safe tests:
  - hint "Calls every read-only endpoint once. Nothing is booked, changed or emailed."
  - button "Run safe API tests"
  - one row per endpoint: PASS / FAIL, "{id} · Answered in {ms} ms"
- [ ] Results are an `aria-live` list (`CheckResults.tsx`), so screen readers announce them.

### Server rules
- [ ] Health per integration: healthy = enabled and (no failure, or the last success came after the last failure).
- [ ] Backlog counts:
  - pending = PENDING deliveries
  - failed = FAILED (test) deliveries
  - dead = DEAD deliveries, excluding tests
- [ ] Validation:
  - Each check group is guarded, so a check that throws becomes a FAIL row "This check could not run".
  - Rows are sorted FAIL, then WARN, then PASS.
- [ ] Generic checks kept:
  - hooks: "N callback hook(s) switched on" (PASS), or "No callback hook is switched on" (WARN)
  - dead_deliveries: "N callback(s) gave up after every retry" (FAIL), with the detail "Retry them from the deliveries table"
- [ ] dashapp checks to add:
  - keys past expiry that are still active
  - active keys whose client is suspended or revoked
  - clients with no live key
  - hooks failing for more than N attempts
  - the key-hash replication lag per portal
- [ ] Safe tests: every testable endpoint once (group 4). Each run writes log rows.

**MCP.**

- Duncit: `onboarding_onboarding_integration_health`, `onboarding_validate_onboarding_integration` (read),
  `onboarding_run_onboarding_safe_tests`.
- dashapp must expose `integration_health` (read), `validate_integrations` (read) and `run_safe_api_tests` (write, shared with
  group 4).

**dashapp today:** none. The `failing` and `integration-failures` KPIs count hand-entered record statuses only.

Gaps: everything above. There is no health aggregate, no validation runner with PASS/WARN/FAIL rows and no CheckResults UI.

---

## 8. integration-logs: Integration logs (masked request, callback and event log)

**Duncit sources (3 components):**

- `packages/onboarding-integrations/src/logs/IntegrationLogsPage.tsx`, `logs/IntegrationLogsTable.tsx`, `logs/logColumns.tsx`,
  `logs/LogDrawer.tsx`
- routed from `App.tsx` (`/onboarding-api/logs`, tableId `developers-onboarding-logs`)

**Packages used:** `packages/table` (DuncitTable), `packages/ui`, `packages/buttons`, `packages/dialogs`.

**Server:** in `server/src/modules/survey/integration/`:

- `onboardingLog.ts` (logIntegration, maskForLog, newCorrelationId)
- `onboardingIntegration.service.ts` (logsTable)
- `onboardingIntegration.model.ts` (IntegrationLog)
- `onboardingIntegration.resolver.ts` (onboardingIntegrationLogsTable, onboardingIntegrationLog)

### Page and table
- [ ] Hub icon, title "Integration Logs", subtitle "Every API request, callback, WhatsApp message and booking event, with
  credentials, codes and contact details masked." Reworded without WhatsApp and bookings.
- [ ] Server-paged.
  - Search "Search reference, correlation ID, meeting or error" (event_type, correlation_id, request_no, meeting_id,
    applicant_id, summary, error, integration).
  - Empty state "No integration activity yet."
- [ ] Columns:
  - When
  - Type: enum
  - Status: enum chip
  - Source: enum, not sortable
  - Integration: not sortable
  - Event
  - Reference: not sortable or filterable
  - Duration: "{ms} ms", not filterable
  - Error: not sortable or filterable
  - View: eye icon, "View details"
- [ ] Sort: created_at, kind, status, duration_ms, retry_count, event_type. Filters: kind, status, source, integration,
  event_type, created_at (date range).
- [ ] Type labels: API request, Callback, Email, MCP tool, Delivery receipt.
  - Kept as generic: webhook and Meeting event, which becomes "Record event".
  - Excluded: WhatsApp in/out and Bot step.
- [ ] Status labels: Success, Failed, Retrying, Skipped.
- [ ] Source labels: App, Website, API, CRM, MCP. WhatsApp is excluded.

### Details drawer (`LogDrawer.tsx`)
- [ ] A right drawer, 520 px wide, titled "Log details", with a close button.
- [ ] A `dl` of the non-empty facts: When, Type, Status, Source, Integration, Event, Correlation ID, Reference, Duration, Retries,
  Error, Summary.
  - Applicant ID, Meeting ID and CRM lead ID are Duncit-only. They become one generic "Record" link (portal, module, id).
- [ ] "Request (masked)" and "Response (masked)" code blocks.
- [ ] "Retry delivery" is shown when the status is not SUCCESS and `delivery_id` is set. It calls `retryOnboardingDelivery`
  and closes the drawer.
- [ ] One row by id (`onboardingIntegrationLog(id)`), so a link can open the drawer directly.

### Server rules (`onboardingLog.ts`, model)
- [ ] Fields:
  - kind, status, source, integration, event_type, correlation_id, request_no, duration_ms, retry_count, error, summary
  - request, response, delivery_id
  - plus the Duncit-only applicant_id, meeting_id and crm_lead_id
- [ ] Index kind/created_at, and a **TTL of 180 days** (`LOG_RETENTION_DAYS`).
- [ ] Masking (`maskForLog`):
  - Keys matching `/secret|password|token|api[-_]?key|authorization|cookie|otp|signature|^code$/i` become `[redacted]`.
  - Email keys and email-like values become a masked email.
  - Phone keys (`phone|mobile|whatsapp|destination|contact_key|^from$|^to$`) become a masked phone.
  - In free text, emails, long digit runs and 6-digit codes become `******`.
- [ ] Limits: body 4000 characters, then "… (N characters)". Depth 8, arrays 50, error 1000, summary 500.
- [ ] `logIntegration` never throws, so logging cannot break a request.
- [ ] Writers: the partner REST router (API_REQUEST), runDelivery (CALLBACK), testApi (API_REQUEST/TEST), event fan-out (MEETING,
  generic "record event") and MCP tools (MCP_TOOL).
- [ ] Logs are read-only for people and AIs. There is no create, edit or delete.

**MCP.**

- Duncit: `onboarding_onboarding_integration_logs_table`, `onboarding_onboarding_integration_log` (read).
- dashapp must expose:
  - `list_integration_logs` (search, kind, status, source, integration, date range, paging), masked
  - `get_integration_log`, masked
  - `list_api_requests`, `get_api_request`, `api_request_stats(days)` (read), for the dashapp-only request log
  - The generic `create_record`, `update_record` and `delete_record` must refuse `integration-logs` (`writes: extension`).

**dashapp today:**

- `core/platform/portals/developers/web/src/IntegrationLogs.tsx`: LogView of `integration-logs` with status tabs and kind /
  origin filters, the shared right drawer (560 px, `LogDetail`) and CodeBlock.
- `portal.json` `integration-logs` is a plain module whose kinds and statuses match Duncit's.
- dashapp-only, keep: `web/src/RequestLogs.tsx` with `api-requests` (`writes: extension`) and `server/src/stats.rs`, which
  gives total, failed, error rate, average and p95 by nearest rank, counts by outcome and per day.

Gaps:

- Nothing writes integration logs: no request, callback, test or MCP rows.
- The module is writable through the generic API and MCP.
- No masking helper.
- No 180-day TTL.
- No correlation id.
- No date-range filter, no sort on duration or retries, no CSV/JSON export.
- No "Retry delivery" action in the drawer.
- No generic record link in place of the applicant, meeting and CRM ids.
- `api-requests` rows are written only by `whoami`.

---

## Shared building blocks the port needs

I checked `core/platform/engine/src` and `core/platform/ui/src` (exports in `index.ts`) first. These already exist:

- PortalApp, ModuleSection / RecordTable / RecordDialog. RecordTable has server paging, sort, search, select and boolean filters,
  at most 7 list columns, table/board, delete with undo and restore.
- FormDialog, Wizard
- LogView / LogDetail / CodeBlock / prettyJson (status tabs, filters, a 560 px drawer, `detailExtra`, `actions`)
- SpecChart / ChartGrid, TrendChart, KpiTiles (internal, `charts/KpiTiles.tsx`), Stat, StatusChip, KeyValues, Card,
  SectionHeader
- engine:
  - `seal.rs`: AES-256-GCM `Sealer`, `mask`, `token`
  - `ratelimit.rs`: in-memory `RateLimiter`, per container
  - `mcp.rs`: generic record tools, plus `Extension::mcp_tools` with `McpTool::read/write/raw`
  - `Extension`: init, bindings, on_event, routes, public_routes, csp
  - `events.rs`: RabbitMQ

These are missing:

| Kind | Name | Why |
|---|---|---|
| engine | API-key authentication on the generic record API (`x-api-key` / Bearer → org + scopes, 401 `invalid_api_key`, 403 `insufficient_scope`, per-key limit 429 with `Retry-After`) | Keys today only work on developers `whoami`. Scopes, expiry and client suspension protect nothing (groups 2, 3, 5). |
| engine | Key-hash replication to every portal through events (created, rotated, revoked, client suspended), plus request events flowing back to developers `api-requests` | Every portal has its own database, so a key minted in developers must be checked in the portal that serves the call. |
| engine | Versioned key API surface `/api/v1/o/{org}/m/{module}...`, an unauthenticated `/api/v1/` index, a stable error-code map and an `x-correlation-id` on every answer | The Try-It reference, the partner catalogue and correlation in logs (groups 3, 4, 8). |
| engine | Endpoint catalogue served from the portal definition (method, path, scope, params, examples, testable flag) | The server-rendered reference and catalogue, and server-run tests (groups 3, 4). |
| engine | MCP confirm gate and risk annotations on `McpTool` (confirm, destructive), plus a "never via MCP" rule for secret-returning actions | Revoke, rotate, delete, switch-off, test send and retry all need "ask the user first". Create and rotate must not put a key into an AI context. |
| engine | One-time secret reveal tokens (short TTL link, opened once by an owner or admin) | Keys and signing secrets created from MCP or by another person (groups 2, 5, 6). |
| engine | Scheduled job runner with a cluster lease, single flight and a run log | The webhook delivery sweep (60 s, lease 2 min, batch 25). HR and marketing currently `tokio::spawn` ad hoc loops. |
| engine | Outbound webhook outbox (sealed secret, HMAC `t=,v1=` signing, idempotency key, backoff 1 min to 6 h, 8 attempts, then DEAD, history of the last 20, retry, test) | Callback hooks (group 6). Other portals' "notify a URL" features can reuse it. |
| engine | SSRF guard for outbound HTTP (http(s) only, no credentials, public host, every DNS address public, manual redirects, timeout) | Hook URLs, and any portal that fetches a user-given URL. |
| engine | Log masking helper `mask_for_log` (key patterns, email and phone masks, free-text digits, size and depth limits) | Integration logs, test answers and delivery errors (groups 4, 6, 8). |
| engine | Event catalogue: portal → modules → actions, plus the extension events each portal publishes | The webhook event picker and validation ("Unknown event"). Today `catalog::catalog()` lists portals only. |
| engine | Server-side table query: filter ops (eq, ne, in, contains, gte, lte, between, is_true, is_false), date ranges, sort on any field, export of all rows | Every Duncit table here (keys, deliveries, logs). The engine `ListQuery` is equality only. |
| engine | TTL retention per module (for example `retentionDays: 180`) | Integration logs and API requests. |
| engine | Per-client fixed-window counter shared across replicas (Mongo `RateWindow` with TTL) | The partner client limit. The in-memory `RateLimiter` is per container. |
| ui | DataTable: column chooser with hidden-by-default columns persisted per tableId, density, header filter popovers with active chips, date-range filter, sort on any column, server paging, CSV/JSON export of the page or all rows, a GET API URL dialog, row actions | Keys, deliveries and logs tables. RecordTable caps at 7 columns and has none of these. `ApiKeys.tsx` hand-rolls an MUI table capped at 100. |
| ui | URL-synced tabs workspace (`?tab=`) with a per-panel error boundary | The Partner API workspace (group 4). |
| ui | Customisable dashboard grid: drag, resize, keyboard Arrange menu, per-user saved layout, reset with a confirm, PNG download | The dashboard (group 1). The same component serves every portal's overview. |
| ui | SecretReveal dialog (copy, "Copied", copy-failed fallback, "I have copied it") | Keys, client keys and hook secrets (groups 2, 5, 6). Today `ApiKeys.tsx` has a private SecretDialog. |
| ui | CheckList field (a fieldset of checkboxes with hint and error) | Scopes and events pickers (groups 2, 5, 6). |
| ui | CheckResults list (PASS / WARN / FAIL chips, detail, `aria-live`) | Health and validation, and the safe tests (group 7). |
| ui | EndpointCard (method chip, params table, examples) and a JSON-params test form | The API catalogue and the reference (groups 3, 4). |
| ui | `useConfirm` with a destructive tone, plus a global notify host | Rotate, revoke, delete hook and retry. Only ModuleSection has a private Snackbar. |
| ui | HealthRow card (switch, chips, last success / failure, red last error) | Client and hook cards (groups 5, 6). |

---

## Excluded

| Route / part | Reason |
|---|---|
| `/login` (`pages/LoginPage.tsx`) | dashapp signs in through SSO in the Shell. There is no per-portal login page. |
| `/onboarding-api?selectedtab=channels` (`channels/ChannelsPanel.tsx`, `channel-map-form/*`, `ChannelEventRow.tsx`) | Not mounted in Developers, and it maps onboarding events to OpenWA (WhatsApp) messages, which are Duncit-only. |
| `GET /api/v1/venues` (list-venues, `venues:read`) | Venue content is Duncit-only. Its key auth, scope and error map are kept in groups 2-3. |
| `GET /api/v1/venues/{venueId}` (get-venue) | Venue content is Duncit-only. |
| `GET /api/v1/venues/{venueId}/slots` (venue-slots, `slots:read`) | Venue slot availability is Duncit-only. |
| `POST /api/v1/venues/{venueId}/slots/{slotId}/book` (book-slot, `bookings:write`, `external_ref`) | Venue slot booking is Duncit-only. |
| `DELETE /api/v1/venues/{venueId}/slots/{slotId}/book` (cancel-booking) | Venue booking cancellation is Duncit-only. |
| `/onboarding-api/v1/types`, `/categories`, `/survey`, `/settings`, `/dates`, `/slots` | Duncit applicant onboarding (hosts, venues, club admins) config and availability content. The catalogue and test machinery is kept in group 4. |
| `/onboarding-api/v1/applicants/email-code`, `/applicants/email-code/verify` | Duncit applicant email-code proof (`applicant_proof` EMAIL_CODE). |
| `/onboarding-api/v1/meetings`, `/meetings/status`, `/meetings/reschedule`, `/meetings/cancel` | Duncit onboarding meeting booking for host, venue and club-admin leads. |
| `onboardingApplicantStatus` | A Duncit applicant lookup. |
| `onboardingChannelSettings` / `saveOnboardingChannelSettings`, ChannelSettings and ChannelProof models, `MESSAGE_PLACEHOLDERS` | OpenWA channel mapping and its message templates. |
| Built-in integration OPENWA (kind chip, health "OpenWA numbers" line, delivery channel OPENWA) | OpenWA is excluded. |
| Validation checks `availability`, `surveys`, `openwa_account`, `bot` | They check Duncit onboarding slots, surveys, the OpenWA number and the WhatsApp bot. |
| Log kinds WHATSAPP_IN, WHATSAPP_OUT, BOT_SESSION and source WHATSAPP | WhatsApp / OpenWA and its bot are excluded. |
| Log fields applicant_id, meeting_id, crm_lead_id, request_no (as named) | Duncit onboarding entities. They are replaced by one generic record reference (group 8). |
| `SlotLock` model (`onboardingSlotLock.ts`), `onboardingEngine.ts`, `onboardingChannels.ts` | Duncit meeting slot locking, the onboarding engine and the OpenWA channel sender. |
| The `ONBOARDING_EVENTS` content (application_created ... application_rejected) | Duncit applicant lifecycle events. They are replaced by the dashapp event catalogue (group 6). |
| Default scopes `venues:read`, `slots:read`, `bookings:write` and `onboarding:*` scopes | Duncit-only scopes. dashapp scopes come from the portal and module catalogue. |
| `/profile` | Not excluded from the port, but covered by `admin/users-access.md`. |
