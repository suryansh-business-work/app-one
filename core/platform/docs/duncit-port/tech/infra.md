# Duncit port: Tech portal, part "infra" (parity checklist)

This checklist covers the infrastructure half of the Duncit Tech console and the console's shell. That means environment
credentials, portal modes, domain and DNS, Cloudflare, SSL, database (info, backups, data clone), server (info, history,
advice, Docker, terminal), runtime health and status reports, plus the shell itself (routes, navigation, sign-in, session
lifetime and the "moved" notices).

Ticking a line means dashapp does that thing at the same depth, in Rust (`portal-engine` + `portals/tech/server`) and React +
MUI (`portals/tech/web` on `@dashapp/platform-ui`).

How paths are written:

- Duncit UI paths are relative to `portals/tech/src/` in `duncit-all`.
- Duncit server paths start with `server/src/`.
- Shared Duncit packages are written `packages/<name>`.
- dashapp paths start with `core/platform/`.

Other parts of the Tech port cover these Duncit folders, so they are not inventoried here:

- account-deletions
- feature-flags-page
- package-updates
- packages-docs
- rate-limiting
- security (login verifications, verification requests)
- speech
- table-api-settings
- app-builds
- mobile-apps
- app-web-simulator
- openwa

Status legend: **missing** means nothing exists in dashapp. **shallow** means a record list or a partial view exists, but the
behaviour, provider wiring or depth is missing. **equivalent** means parity.

---

## 0. Summary

| # | Group | Duncit routes | Components | dashapp today | Status |
|---|---|---|---|---|---|
| 1 | shell-nav-auth | `/login`, `/profile`, `/authentication`, `*`, section redirects | 23 | Shell, SSO, Settings › Authentication tab (saved, not enforced) | shallow |
| 2 | env-workspace-access | `/` (Environment workspace, gate, overview) | 16 | Operations › Environments (key presence per environment) | missing |
| 3 | env-entries | `/` › category sections | 14 | `env-keys` module (names only) | shallow |
| 4 | env-tests-attempts | `/` › test drawer, history, Settings | 19 | none | missing |
| 5 | env-portal-mapping | `/` › Portal Mapping | 5 | none | missing |
| 6 | env-openai-models | `/` › OpenAI › Models | 13 | none (AI portal tracks usage and cost only) | missing |
| 7 | portal-modes | `/portal-modes` | 3 | none | missing |
| 8 | domain-overview | `/domain/overview` | 7 | `domains` module + `GET expiry` | shallow |
| 9 | dns-records | `/domain/dns-records` | 8 | `dns-records` module (local records, no provider) | shallow |
| 10 | dns-staging-sync | `/domain/staging` | 7 | Staging hosts section + `dns/staging`, `dns/staging/sync` | shallow |
| 11 | port-mapping | `/domain/port-mapping` | 6 | Port mapping section (derived from dns-records fields) | shallow |
| 12 | ssl-certificates | `/security/ssl` | 6 | `ssl-certificates` module + expiry table | shallow |
| 13 | cloudflare-migration | `/security/cloudflare` | 13 | none | missing |
| 14 | db-backups | `/database/backups` | 14 | `backups` module + summary/prune + Settings › Backups | shallow |
| 15 | db-info | `/database/info` | 13 | none | missing |
| 16 | data-clone | `/database/data-clone` | 13 | none | missing |
| 17 | server-info-history-advice | `/server/info` | 15 | none | missing |
| 18 | server-docker | `/server/docker` | 4 | none | missing |
| 19 | server-terminal | `/server/terminal` | 7 | none | missing |
| 20 | runtime-health | `/runtime-health` | 10 | Runtime health section + `GET runtime` | shallow |
| 21 | status-reports | `/status-reports` | 5 | `status-reports` module | shallow |
| | **Total** | | **221** | | |

### MCP

- **Duncit** derives one MCP tool per GraphQL Query or Mutation field.
  - Naming: `server/src/microservices/mcp/catalog/build.ts` and `naming.ts`. A tool is named `<category>_<snake_field>`, so `runDbBackup` becomes `tech_run_db_backup`.
  - Categories: `catalog/categories.ts`. dns, ssl, portMap, cloudflare, dbBackup, dataClone, tech and runtimeHealth map to `tech`. statusReport maps to `logs`. portalMode and settings map to `platform`. openAiModel maps to `ai`.
  - `envEntryTypeDefs: null` means **no environment-credential tool exists**.
  - `catalog/denylist.ts` drops `requestDbBackupDownload`.
  - `catalog/risk.ts` puts `techExec` and `techRestartContainer` behind `mcp_confirm`.
  - Hand-written tools: `server/src/microservices/mcp/tools/tech/runtime-health.tools.ts` (`tech_runtime_health`, `tech_runtime_error_details`) and `status-page.tools.ts` (`tech_status_summary`, `tech_status_incidents`, `tech_status_history`).
- **dashapp** (`core/platform/engine/src/mcp.rs`) exposes only these generic tools:
  - `list_organizations`
  - `describe_portal`
  - `list_records`
  - `get_record`
  - `create_record`
  - `update_record`
  - `delete_record`
  - `summary`

  Writes are refused for modules with `writes: "extension"`, and `Extension` (`core/platform/engine/src/extension.rs`) has no way to add tools. So no extension action in this part (run backup, restore, sync DNS, set nameservers, test a credential, set a portal mode) is reachable over MCP today.

---

## 1. shell-nav-auth: Shell, navigation, sign-in, session lifetime, moved notices

**Duncit sources (23):**

- `App.tsx`, `main.tsx`, `apollo.ts`, `theme.ts`
- `config/app-config.ts`, `config/url-configs.ts`
- `components/AppShell.tsx`, `components/ConsoleMoved.tsx`, `components/DetailField.tsx`, `components/MovedTo.tsx`, `components/SlackChannelField.tsx`, `components/SwitchRow.tsx`, `components/telemetry-identity.tsx`
- `lib/roles.ts`, `lib/session.ts`, `lib/slack-queries.ts`, `lib/time-of-day.ts`
- `pages/LoginPage.tsx`, `pages/AuthenticationPage.tsx`, `pages/JwtExpirySection.tsx`
- `pages/moved/GoogleAnalyticsMovedPage.tsx`, `pages/moved/Msg91MovedPage.tsx`, `pages/media-organizer/index.tsx`

**Packages used:**

- `packages/shell`: PortalAppShell, PortalLoginPage, ProfilePage, createAuthed, useTranslation
- `packages/dialogs`: NotifyHost, useConfirm, notify
- `packages/table`
- `packages/tabs`: useTabParam
- `packages/ui`: PageHeader, SectionCard, StatCard, InfoRow, QueryGuard, DuncitErrorBoundary
- `packages/theme`

**Server:** `server/src/modules/platform/settings/settings.service.ts`, `settings.schema.ts` (appSettings / updateAppSettings).

### Routes and navigation
- [ ] Route table, all behind `createAuthed`: `/profile`, `/login`, `/` (Environment) and `*` → `/` (`App.tsx`).
- [ ] Section-default redirects (`App.tsx`):
  - `/server` → `/server/info`
  - `/database` → `/database/info`
  - `/domain` → `/domain/overview`
  - `/security` → `/security/ssl`
- [ ] Legacy aliases kept via `MovedTo`, which preserves the query string (`components/MovedTo.tsx`):
  - `/dns` → `/domain/overview`
  - `/dns/records` → `/domain/dns-records`
  - `/ssl` → `/security/ssl`
  - `/server/data-clone` → `/database/data-clone`

  dashapp has no old URLs, so this is optional (see Excluded).
- [ ] Navigation groups and order (`config/app-config.ts`):
  - Environment Variables (`/`)
  - Platform Controls: Maintenance (`/portal-modes`), Feature Flags, Rate Limiting, Table API
  - Infrastructure:
    - Runtime Health
    - Server: Info, Docker, Terminal
    - Database: Info, Backups, Data Clone, Media Organizer
    - Domain: Overview, DNS Records, Staging Sync, Port Mapping
  - Security: Authentication, SSL, Cloudflare, Login verifications, Verification requests
  - User Requests: Status Reports, Account Deletions
  - Packages

  dashapp must show the infra entries as nested groups, not one flat list of sections.
- [ ] Per-portal accent colour and key (`config/app-config.ts`).
- [ ] Required roles TECH_MANAGER (plus SIMULATOR_USER for the simulator, excluded), overridable with `VITE_REQUIRED_ROLES` (`config/app-config.ts`).
- [ ] `isTechSeat` = SUPER_ADMIN or TECH_MANAGER, which gates manage-only actions (`lib/roles.ts`).
- [ ] Environment awareness: the console knows whether it is STAGING or PRODUCTION from its own URL, and links to the other environment's console (`config/url-configs.ts` `environment`, `otherTechUrl`; used by `pages/environment/EnvironmentSwitch.tsx`).

  dashapp needs `staging.<host>` ⇄ `<host>` awareness in the tech web.
- [ ] Sibling console links (uploads, analytics, communications) for the moved notices (`config/url-configs.ts`).
- [ ] Rate-limiter app key sent with every API call (`apollo.ts` `app: appConfig.key`).

### Sign-in and profile
- [ ] Login page, the shared portal login (`pages/LoginPage.tsx` → PortalLoginPage). dashapp: SSO via the Shell is the equivalent, and nothing is needed beyond the role gate.
- [ ] `/profile` page (`App.tsx` → `packages/shell` ProfilePage). dashapp: Shell UserMenu / account; confirm parity there.
- [ ] Session creation and the stored token (`lib/session.ts`).

### Authentication › Sign-in token lifetime (`pages/AuthenticationPage.tsx`, `pages/JwtExpirySection.tsx`)
- [ ] Reads `appSettings { jwt_expires_in, jwt_no_expiry, updated_at }` and saves with `updateAppSettings` (`server/src/modules/platform/settings/settings.schema.ts`).
- [ ] Switch "Tokens never expire". It uses the warning colour and a caption saying it is not recommended for production. While it is on, the duration fields are disabled.
- [ ] Duration (number, min 1, default 7) and Unit select (m / h / d, default d).
- [ ] `parseExpiry` accepts `^(\d+)\s*([mhd])$`, or plain seconds, which it converts to days. A preview caption reads "Tokens expire after N units".
- [ ] Save is enabled only when the form is dirty. A "Last updated {time}" line is shown, and a snackbar confirms the save.
- [ ] **dashapp gap:**
  - `core/platform/portals/tech/web/src/Settings.tsx` (AuthForm) and `server/src/settings.rs` (`authentication` section, `is_expiry`) store `jwtExpiresIn` / `jwtNoExpiry`.
  - Nothing outside the tech portal reads them, so the SSO session lifetime ignores the setting.
  - Wire it into the account/SSO token issuer via an event, or drop the tab.

### Moved notices
- [ ] ConsoleMoved: page header, an info alert naming the new console, and an "Open" button (`components/ConsoleMoved.tsx`).
- [ ] The Google Analytics notice → Analytics console (`pages/moved/GoogleAnalyticsMovedPage.tsx`).
- [ ] The MSG91 OTP notice → Communications console (`pages/moved/Msg91MovedPage.tsx`).
- [ ] The Media Organizer notice → Uploads console (`pages/media-organizer/index.tsx`).

  dashapp: there are no old URLs, so these are excluded (see Excluded).

### Shared bits owned by the shell
- [ ] `SwitchRow`, a labelled switch row with a caption (`components/SwitchRow.tsx`).
- [ ] `DetailField` / `DetailBlock`, the label/value blocks used in telemetry details (`components/DetailField.tsx`).
- [ ] `telemetry-identity`: UserCell (who did it), ENV_COLOR (production/staging/local chip colours), envOptions (`components/telemetry-identity.tsx`). Used by status reports.
- [ ] `time-of-day` helpers, default "03:00", used by the backup schedule (`lib/time-of-day.ts`).
- [ ] `SlackChannelField` and `slack-queries` (`components/SlackChannelField.tsx`, `lib/slack-queries.ts`). Only App Builds and E2E use them, which are excluded here; listed as a shared UI need.

**MCP.**

- Duncit: `platform_app_settings`, `platform_update_app_settings` (settings category).
- dashapp must expose:
  - `tech_get_settings(section)`
  - `tech_update_settings(section, values)`, with confirm, for `authentication`
- dashapp today: none (settings is an extension route).

**dashapp today:**

- `core/platform/ui/src/shell/Shell.tsx` provides the sections drawer, OrgSwitcher and UserMenu.
- `core/platform/portals/tech/portal.json` `sections` is a flat list.
- `core/platform/portals/tech/web/src/Settings.tsx` has the Authentication tab.

Gaps:

- nested nav groups
- staging/production switch
- the JWT setting is not enforced anywhere

---

## 2. env-workspace-access: Environment workspace, access gate, overview

**Duncit sources (16):**

- `pages/environment/index.tsx`, `EnvironmentSwitch.tsx`, `queries.ts`
- `access-gate/index.tsx`, `access-gate/env-access.form.tsx`, `access-gate/env-access.types.tsx`, `access-gate/access-queries.ts`, `access-gate/useEnvAccess.ts`, `access-gate/SecretWarning.tsx`
- `workspace/index.tsx`, `workspace/EnvSidebar.tsx`, `workspace/EnvSidebarGroup.tsx`, `workspace/EnvOverview.tsx`, `workspace/EnvSectionHeader.tsx`, `workspace/useEnvSections.ts`, `workspace/workspace-queries.ts`

**Server:**

- `server/src/modules/platform/envEntry/envAccess.service.ts`, `envAccess.model.ts`
- `envEntry.service.ts` (`envOverview`, `loadEnvRows`, `healthOf`)
- `envEntry.resolver.ts`, `envEntry.schema.ts`
- `env-registry.json`

### Page frame
- [ ] Header with the EnvironmentSwitch: a current-environment chip and a link to the other environment's console (`EnvironmentSwitch.tsx`).
- [ ] The whole page sits inside the EnvAccessGate. Nothing secret is queried until the gate is unlocked (`index.tsx`, `access-gate/index.tsx`).
- [ ] SecretWarning alert, shown on the gate and above the keys (`access-gate/SecretWarning.tsx`).

### Access gate (step-up unlock)
- [ ] `envAccessStatus { unlocked, expires_at, sent_to }` is read first (`access-gate/access-queries.ts`).
- [ ] "Send code" button → `requestEnvAccessCode` returns `{ challenge_id, expires_at, resend_after_seconds, sent_to }`. The code always goes to the **root admin's email**, shown masked as `ad***@domain` (`envAccess.service.ts`).
- [ ] Code field: 6 digits (`packages/regex` OTP_6); a pasted value is cleaned to digits (`toDigits`). A resend countdown runs, then Verify → `verifyEnvAccessCode` (`access-gate/env-access.form.tsx`, `env-access.types.tsx`).
- [ ] When unlocked: a success alert "Unlocked across portals until {time}" with a "Lock now" button → `lockEnvAccess` (`access-gate/index.tsx`).
- [ ] Re-locks by itself at `expires_at`. On lock, the cached secret queries are evicted (`access-gate/useEnvAccess.ts`).
- [ ] Server rules (`envAccess.service.ts`):
  - The grant is keyed on sha256 of the bearer token plus an IP hash.
  - TTL is `ENV_ACCESS_TTL_MINUTES`, default 30, max 240.
  - The OTP is single-use with an attempt limit.
  - Every env read or write requires the grant, except `envCategories` and `envAccessStatus`.

### Workspace layout
- [ ] Sticky sidebar, 250px (`workspace/EnvSidebar.tsx`, `EnvSidebarGroup.tsx`):
  - search box, and expand/collapse all
  - Overview link, then server-defined category groups (MESSAGING, IDENTITY, AI, MEDIA, MARKETING, COMMERCE, RELEASES, OBSERVABILITY, DOMAINS, INTEL, WALLETS, KYC from `env-registry.json`)
  - a Configuration group: Portal Mapping, Settings
- [ ] Each sidebar link shows a status icon and a subtitle "total · tested" (`workspace/EnvSidebarGroup.tsx`). Icons:
  - failing: red
  - all passing: green
  - untested: neutral
- [ ] The selected section is kept in `?section=`. An unknown value falls back to the overview (`workspace/useEnvSections.ts`).
- [ ] Section header (`workspace/EnvSectionHeader.tsx`):
  - title, group chip, and a counts chip
  - doc link (`docUrl`) and API-docs link (`apiDocsUrl`) for the provider

### Overview (`workspace/EnvOverview.tsx`, `envOverview` query in `workspace/workspace-queries.ts`)
- [ ] Seven StatCards, each with a "% of total" hint:
  - total
  - active
  - tested
  - passing
  - failing
  - untested
  - services ready / total
- [ ] "Needs attention" chips: one per category with failing or untested entries. Clicking a chip opens that section.
- [ ] "Recent tests" list: the last 10 runs, with result icon, category, entry and time.
- [ ] Server computes (`envEntry.service.ts`):
  - per-category counts
  - `services` = number of categories
  - `services_ready` = categories that have a serving entry (active default or assigned)

**MCP.**

- Duncit: none. `envEntryTypeDefs: null` in `server/src/microservices/mcp/catalog/categories.ts`, deliberately.
- dashapp must expose read-only tools that never return secret values:
  - `tech_env_overview`
  - `tech_env_access_status`

  The unlock (code request and verify) must stay human-only and must not be an MCP tool.

**dashapp today:**

- `core/platform/portals/tech/web/src/Operations.tsx` `Environments` table (key name × environment, Set / Missing / Not set) from `GET environments`.
- `core/platform/portals/tech/web/src/Secrets.tsx` + `server/src/secrets.rs`: server keys from the deploy file, reveal audited in `_secret_reveals`.

Gaps:

- no workspace sidebar
- no overview KPIs or needs-attention
- no step-up OTP unlock with TTL (dashapp reveals to platform admins with no second factor)
- no staging/production switch

---

## 3. env-entries: Credential entries per provider category (list, form, export/import, history)

**Duncit sources (14):**

- `pages/environment/EnvVariablesTab.tsx`, `EnvEntriesTable.tsx`, `EnvImportExport.tsx`, `env-io.ts`
- `env-entry/index.tsx`, `env-entry/env-entry.form.tsx`, `env-entry/env-entry.types.tsx`, `env-entry/EnvConfigFields.tsx`, `env-entry/ConfigField.tsx`, `env-entry/FieldInfo.tsx`, `env-entry/env-validation.ts`, `env-entry/useEnvEntryMessages.ts`
- `workspace/EnvTestHistoryDialog.tsx`, `workspace/EnvTestHistoryList.tsx`

**Server:**

- `server/src/modules/platform/envEntry/envEntry.model.ts`, `envEntry.service.ts`, `envEntry.fields.ts`, `envEntry.validation.ts`, `envEntry.resolver.ts`, `envEntry.schema.ts`, `env-registry.json`
- `envTestLog.model.ts`, `envTestLog.service.ts`

**Entity:** EnvEntry.

| Field | Notes |
|---|---|
| name | |
| category | enum of ~50 |
| description | |
| is_default | |
| is_active | |
| config | Mixed, secret fields sealed |
| assigned_portals | |
| last_used_at | |
| last_tested_at | |
| last_test_ok | |
| test_attempts | |
| test_window_started_at | |

### Category section (`EnvVariablesTab.tsx`)
- [ ] Warning alert with an Export menu (this category / all categories) and an Import (JSON) button.
- [ ] Category tabs (`?selectedtab_category=`), unless the section pins one category.
- [ ] Toolbar button "Add {category label}".

### Entries table (`EnvEntriesTable.tsx`, tableId `tech-env-entries`)
- [ ] Columns:

  | Column | Shown by default | Notes |
  |---|---|---|
  | Name | yes | with the description under it |
  | Status | yes | "Default" chip + Active/Off |
  | is_default | hidden | |
  | Last tested | yes | icon with tooltip "Passed/Failed · when" |
  | last_test_ok | hidden | |
  | assigned_portals | yes | |
  | created_at | hidden | |
  | Actions | yes | |

- [ ] Row actions:
  - Test (opens the test drawer)
  - History
  - Edit
  - Set default (star; notifies)
  - Delete (confirm)
- [ ] Default sort: name ascending. Search matches name or description. Empty text: "No entries yet".

### Entry form (`env-entry/*`, dialog)
- [ ] Provider doc links at the top (`env-entry/index.tsx`).
- [ ] Fixed fields:

  | Field | Type | Default | Notes |
  |---|---|---|---|
  | Name | text | | required; helper "A label to tell entries apart" |
  | Description | multiline | | |
  | Default | switch | false | |
  | Active | switch | true | |

- [ ] "{label} config" fields come from the server catalogue (`envEntry.fields.ts`, `env-registry.json`) (`env-entry/EnvConfigFields.tsx`):
  - shared fields first
  - then per-app tabs (`?selectedtab_envapp=`)
  - a tab holding an error shows an error icon and opens on submit
- [ ] ConfigField types (`env-entry/ConfigField.tsx`):
  - bool → switch
  - secret → password field with an eye reveal; helper "Leave blank to keep existing" on edit, or "Required" on create
  - number → number input
  - text → text field
  - OpenAI `model` → `ModelSelect` (`packages/shell`)
- [ ] FieldInfo tooltip: description, the `envKey` it replaces, and the files that use it (`usedIn`) (`env-entry/FieldInfo.tsx`).
- [ ] Validation mirrors the server (`env-entry/env-validation.ts` ⇄ `envEntry.validation.ts`):

  | Kind | Rule |
  |---|---|
  | url | http or https |
  | hostname | |
  | email | allows `Name <addr>` |
  | phone | E.164 |
  | number | min/max |
  | json | must be an object |
  | pem | BEGIN/END block |
  | comma list | |
  | fingerprints | 32 hex bytes, colon-separated |

  Required-on-create comes from `validation.required`, falling back to the first secret field.
- [ ] Blank secret fields are dropped on save, so the stored value is kept. `pairsToConfig` coerces number/bool and drops unknown keys (`envEntry.service.ts`).
- [ ] Actions: Test connection (edit only; opens group 4), Cancel, Save. Messages come from `env-entry/useEnvEntryMessages.ts`.

### Business rules (`envEntry.service.ts`)
- [ ] The first entry in a category becomes the default. Only one default per category; setting a default clears the others.
- [ ] Deleting the default promotes another active entry.
- [ ] `resolveForPortal(category, portal)` returns an assigned active entry, otherwise the active default. Every provider call in every portal resolves its credentials this way.
- [ ] RBAC:
  - TECH_MANAGE manages all categories.
  - Confined managers each manage only their own categories:
    - COMMUNICATIONS_MANAGER → MSG91
    - TESTS_MANAGER → SONARQUBE
    - MARKETING_MANAGER → SOCIAL_*, SERPER, ANTHROPIC
    - LOGS_READER reads MSG91

### Export / import (`EnvImportExport.tsx`, `env-io.ts`)
- [ ] Export file format: `{ duncit_env_export: 1, exported_at, entries: [{ name, category, description, is_default, is_active, assigned_portals, config{} }] }`.
  - Filename: `duncit-env-{scope}-{YYYY-MM-DD}.json`.
  - A confirm warns first that real secrets are written in plain text.
- [ ] Import rejects the whole file when:
  - it is invalid JSON
  - there is no `entries` list
  - any entry lacks name or category
  - the file is empty

  Non-string values are JSON-stringified.
- [ ] The import confirm lists every `category · name` and warns about overwrite. Entries are matched on category + name (upsert). A bad value skips that entry with a reason. The result shows the created / updated / skipped counts, and the cache is reset.

### Test history (`workspace/EnvTestHistoryDialog.tsx`, `EnvTestHistoryList.tsx`)
- [ ] The last 50 runs for an entry: result icon, kind chip, when, by whom, and the message.
- [ ] Server (`envTestLog.service.ts`):
  - kept 180 days
  - message trimmed to 500 characters
  - never stores the response data
  - `envTestHistory` limit 1–100, default 20
  - `recordTest` stamps `last_tested_at` / `last_test_ok` on the entry and appends a log row

### Catalogue scope for dashapp
Keep the generic mechanism. Keep these provider categories:

| Group | Categories |
|---|---|
| Mail | EMAIL (host, port, user, password\*, secure, from_address, from_name, reply_to) |
| AI | OPENAI, GEMINI, ANTHROPIC, WHISPER |
| Media | IMAGEKIT, PEXELS |
| Maps and sign-in | GOOGLE_MAPS, GOOGLE_OAUTH, APPLE_SIGNIN, TRUECALLER |
| Calls | TWILIO, VOBIZ |
| Messaging and payments | SLACK, RAZORPAY, MSG91 |
| Dev and observability | GITHUB, SONARQUBE, SIGNOZ |
| Social and search | SOCIAL_\*, SERPER |
| Domains | GODADDY (api_key\*, api_secret\*, domain), CLOUDFLARE (api_token\*, account_id, domain) |
| Google | GOOGLE_DRIVE, GOOGLE_ANALYTICS |

\* = secret field.

**Drop** these categories (Duncit-only):

| Category | Why it is dropped |
|---|---|
| AISENSY | WhatsApp is the Integrations portal's job; OpenWA is excluded |
| SHIPROCKET | Duncit store shipping |
| MONGODB, MCP_SERVER, GMAIL | Duncit Intel |
| APPLE_WALLET, GOOGLE_WALLET | pod tickets |
| KYC vendors | Duncit partner KYC |
| PRODUCT_DOMAINS URLs | Duncit product hosts |
| Per-app Slack build channels | Duncit apps |
| GOOGLE_PLAY / APP_STORE_CONNECT per-app fields | Duncit mobile apps |
| REMOTION, PIXABAY, JAMENDO | Reel Studio |

**MCP.**

- Duncit: none (category null).
- dashapp must expose:
  - `tech_env_entries_list(category?)`, returning masked config only
  - `tech_env_entry_get(id)`, masked
  - `tech_env_entry_create`, `tech_env_entry_update`, `tech_env_entry_delete`, `tech_env_entry_set_default`, all with confirm and **write-only secrets**, never echoed back
  - `tech_env_categories`

  Export with plain secrets must NOT be an MCP tool.

**dashapp today:**

- `core/platform/portals/tech/portal.json` module `env-keys`: name, environment [development, staging, production], service, required, present, secret, rotatedOn, owner, description.
- KPI `missing-keys`.

Gaps:

- no config values or sealed secrets
- no provider catalogue
- no default per category, active flag or test stamps
- no export/import, history or confined-role RBAC

Overlap: `core/platform/portals/integrations` (connections with sealed vault, `POST /o/{org}/connections/{id}/test`) already stores WhatsApp, SMS, calls, email, social and maps credentials. Decide one owner per category: messaging providers stay in Integrations, and everything else lives here. Do not store a provider's credentials in two places.

---

## 4. env-tests-attempts: Live credential tests, attempt limits, Settings

**Duncit sources (19):**

- `pages/environment/test-panels/index.tsx` (TestDrawer), `ResultAlert.tsx`, `TestAttempts.tsx`, `useEnvTestMutation.ts`
- `ConnectionTestPanel.tsx`, `EmailTestPanel.tsx`, `ImagekitTestPanel.tsx`, `PexelsTestPanel.tsx`, `GoogleMapsTest.tsx`, `GoogleOAuthTab.tsx`, `GoogleOAuthTest.tsx`, `CallTestPanel.tsx`, `AiTestPanel.tsx`
- `msg91/index.tsx`, `msg91/Msg91StepForm.tsx`, `msg91/msg91-test.types.tsx`
- `attempt-settings/index.tsx`, `attempt-settings/attempt-settings.form.tsx`, `attempt-settings/attempt-settings.types.tsx`

**Server:**

- `server/src/modules/platform/envEntry/envEntry.tests.ts`, `envEntry.connection.ts` (CONNECTION_CHECKS), `googleOAuth.probe.ts`
- `envAttempt.service.ts`, `envAttempt.model.ts`

### Test drawer (right side, 440px)
- [ ] An info alert "Running using config X (default)" (`test-panels/index.tsx`).
- [ ] TestAttempts alert: used / max / left / window / resets-at (`test-panels/TestAttempts.tsx`, `envTestAttempts` query).
- [ ] ResultAlert shows ok/fail, the message, and an expandable details block (`test-panels/ResultAlert.tsx`).
- [ ] Every test refreshes the entries table and the attempts count (`test-panels/useEnvTestMutation.ts`).

### Per-provider panels

| Provider | What the panel does | Source | Mutation |
|---|---|---|---|
| EMAIL | recipient field; "Send test email" | `EmailTestPanel.tsx` | `testEnvEmail` |
| IMAGEKIT | pick an image, upload it, show the hosted URL and a preview | `ImagekitTestPanel.tsx` | `testEnvImagekitUpload` |
| PEXELS | query (default "nature"); a grid of 3 results | `PexelsTestPanel.tsx` | `testEnvPexels` |
| GOOGLE_MAPS | loads a live map with the saved browser key | `GoogleMapsTest.tsx` | none (browser only) |
| GOOGLE_OAUTH | real Google sign-in button; decoded profile (name, email, picture); plus a server connection test | `GoogleOAuthTab.tsx`, `GoogleOAuthTest.tsx`, server `googleOAuth.probe.ts` | |
| TWILIO / VOBIZ | E.164 number + extension (1–6 digits); confirm "This places a real, billable call"; VOBIZ also runs a connection test | `CallTestPanel.tsx` | `testEnvTwilioCall`, `testEnvVobizCall` |
| OPENAI / GEMINI | prompt (default "Say hello in one short sentence."); shows the reply | `AiTestPanel.tsx` | `testEnvOpenai`, `testEnvGemini` |
| MSG91 | four step forms, below | `msg91/*` | |
| Other categories | ConnectionTestPanel, below | `ConnectionTestPanel.tsx` | `testEnvConnection` |

- [ ] EMAIL panel.
- [ ] IMAGEKIT panel.
- [ ] PEXELS panel.
- [ ] GOOGLE_MAPS panel.
- [ ] GOOGLE_OAUTH panel.
- [ ] TWILIO / VOBIZ panel.
- [ ] OPENAI / GEMINI panel.
- [ ] MSG91 step forms (`msg91/*`):
  1. Send OTP (with a confirm)
  2. Retry, with channel '' / 11 SMS / 4 voice / 3 email / 12 WhatsApp
  3. Verify OTP (`^\d{4,9}$`)
  4. Verify access token
- [ ] ConnectionTestPanel. Each category gets a "what this checks" line and calls `testEnvConnection` (`envEntry.connection.ts` CONNECTION_CHECKS). Categories:
  - SLACK
  - RAZORPAY
  - GITHUB
  - SONARQUBE
  - SIGNOZ
  - SOCIAL_\*
  - SERPER
  - ANTHROPIC
  - WHISPER
  - APPLE_SIGNIN
  - TRUECALLER
  - GODADDY
  - CLOUDFLARE
  - GOOGLE_DRIVE
  - GOOGLE_ANALYTICS

  (Duncit also lists AISENSY, SHIPROCKET, GOOGLE_PLAY and APP_STORE_CONNECT. Drop them.)
- [ ] Transport failures read "did not answer within Ns" or "Connection failed: reason" (`envEntry.connection.ts`).

### Attempt limits and Settings section (`attempt-settings/*`, `envAttempt.service.ts`)
- [ ] Each test consumes one attempt for its entry. When the limit is used up within the window, the test is refused until the window resets.
- [ ] Settings form:

  | Field | Range | Default | Notes |
  |---|---|---|---|
  | window_hours | 1–720 | 24 | |
  | max_attempts (per category) | 0–1000 | | 0 means unlimited |

  The form also shows `updated_at`. An unknown category is refused.

**MCP.**

- Duncit: none.
- dashapp must expose:
  - `tech_env_test(entryId, kind, params)`, with confirm for billable kinds (call, SMS, email)
  - `tech_env_test_history(entryId, limit)`
  - `tech_env_attempts(entryId)`
  - `tech_env_attempt_settings_get`
  - `tech_env_attempt_settings_update`

**dashapp today:** nothing in tech. Integrations has `POST /o/{org}/connections/{id}/test` and `/send` for its own providers (`core/platform/portals/integrations/server/src/routes.rs`).

Gaps:

- every test panel above
- attempt limiting
- the test log with retention
- the Settings section

---

## 5. env-portal-mapping: Which portal uses which credential entry

**Duncit sources (5):** `pages/environment/PortalMappingTab.tsx`, `PortalEnvDrawer.tsx`, `portal-env-queries.ts`, `portal-mapping/PortalMappingTable.tsx`, `portal-mapping/PortalInfoDialog.tsx`.

**Server:** `envEntry.service.ts` (`setPortalAssignments`, `envEntriesForPortal`, `resolveForPortal`), and `server/src/modules/platform/portalMode/portalMode.registry.ts` for the portal list.

- [ ] Table: `portalModesTable` joined with `envEntries` (`portal-mapping/PortalMappingTable.tsx`). Columns:

  | Column | Sortable / filterable | Notes |
  |---|---|---|
  | Portal | yes | name + key |
  | Kind | yes | enum PORTAL / WEBSITE / APP |
  | Assigned configs | no | count |
  | Actions | | Info (disabled when the count is 0), Assign |

- [ ] PortalInfoDialog: the assigned entries grouped by category, with Default/Active chips (`portal-mapping/PortalInfoDialog.tsx`).
- [ ] PortalEnvDrawer (`PortalEnvDrawer.tsx`):
  - search box
  - checkbox list grouped by category
  - "Save (n)" → `setPortalEnvEntries(portalKey, entryIds)`, which replaces the whole set (`$addToSet` / `$pull`)
- [ ] An unassigned portal falls back to the category default (`resolveForPortal`).

**dashapp mapping:** the portal list is the 17 apps in `core/platform/catalog/apps.json` (plus website and client), not Duncit's PORTAL_REGISTRY. Portals must not call tech at request time. Publish `tech.env.assigned` events, or keep resolution inside Integrations, to respect the no-cross-calls rule.

**MCP.**

- Duncit: none.
- dashapp must expose:
  - `tech_env_portal_assignments(portal?)`
  - `tech_env_assign_portal(portal, entryIds)`, with confirm

**dashapp today:** missing. Gap: the whole feature, plus an event contract for the consuming portals.

---

## 6. env-openai-models: OpenAI model catalogue, defaults, cost limits

**Duncit sources (13):**

- `pages/environment/OpenAiSection.tsx`
- `openai-models/index.tsx`, `SyncBar.tsx`, `DefaultsCard.tsx`, `ModelsTable.tsx`, `cells.tsx`, `kinds.ts`, `queries.ts`, `useModelActions.ts`
- `cost-limits/index.tsx`, `cost-limits/cost-limits.form.tsx`, `cost-limits/cost-limits.types.tsx`

**Server:** `server/src/modules/ai/openaiModels/` (`openaiModels.service.ts`, `.sync.ts`, `.sources.ts`, `.pricing.ts`, `.classify.ts`, `.pins.ts`, `.resolve.ts`, `.model.ts`, `.resolver.ts`, `.schema.ts`).

**Packages:** `packages/shell` (ModelSelect, EffortSelect, OPENAI_MODEL_OPTIONS, warningLabel/warningText/warningSeverity, modelUsd, effortLabel).

- [ ] The OpenAI section has two tabs, keys | models (`?selectedtab_openai=`) (`OpenAiSection.tsx`).
- [ ] SyncBar (`openai-models/SyncBar.tsx`):
  - model counts and when the sources were read
  - "Fetch now" → `syncOpenAiModels`
  - alerts for: not configured, `sync_error`, and each `source_errors` entry
- [ ] DefaultsCard: a ModelSelect per kind (CHAT, VISION, REASONING, EMBEDDING, TRANSCRIPTION, SPEECH) → `setOpenAiDefaultModel(kind, model)`. A "runs on" warning appears when a default was replaced (`openai-models/DefaultsCard.tsx`).
- [ ] ModelsTable (`openai-models/ModelsTable.tsx`, `cells.tsx`, `kinds.ts`). Kind tabs (`?modelkind=`): ALL, plus each kind including IMAGE and OTHER. Columns:

  | Column | Shown by default | Notes |
  |---|---|---|
  | Model | yes | with default-for chips |
  | Enabled | yes | switch; locked for defaults; disabled when the model is unavailable |
  | Effort | yes | select none / minimal / low / medium / high / xhigh / max |
  | Input $ per 1M | yes | highlighted when high-cost |
  | Output $ per 1M | yes | highlighted when high-cost |
  | Warnings | yes | chips |
  | Kinds | hidden | |
  | Context | hidden | |
  | Shutdown | hidden | |
  | Price source | hidden | |
  | Changed by | hidden | |
  | Released | yes | date |

  Default sort: enabled desc.
- [ ] Confirms (`openai-models/useModelActions.ts`):
  - enabling a high-cost model
  - choosing high / xhigh / max effort
  - switching off a model that is pinned in N places (`openaiModels.pins.ts`)
- [ ] CostLimitsCard: `high_input_per_1m` and `high_output_per_1m` (0.01–10000), `shutdown_warn_days` (1–365, whole number) → `updateOpenAiModelLimits` (`cost-limits/*`).
- [ ] Server rules (`openaiModels.service.ts`, `.sync.ts`, `.classify.ts`):
  - Manage: SUPER_ADMIN, TECH_MANAGER. Pick: also AI_MANAGER, INTEL_MANAGER, CRM_MANAGER.
  - Sync job every 12h; the first run comes after 2 min, and it syncs if the data is older than 6h. Opening the page syncs if older than 1h.
  - The first sync picks a default per kind.
  - Warnings: SHUT_DOWN, NOT_AVAILABLE, SHUTDOWN_SOON (≤ warn days), HIGH_COST, HIGH_EFFORT, UNPRICED, PREVIEW.
  - Switching off a default is refused ("Choose another default first"). Setting a default also enables the model.

**MCP.**

- Duncit (ai category):
  - `ai_open_ai_model_catalog`
  - `ai_open_ai_models_table`
  - `ai_open_ai_model_options`
  - `ai_sync_open_ai_models`
  - `ai_set_open_ai_model_enabled`
  - `ai_set_open_ai_model_effort`
  - `ai_set_open_ai_default_model`
  - `ai_update_open_ai_model_limits`
- dashapp must expose the same read and write set, with confirm on writes.

**dashapp today:** missing in tech. `core/platform/portals/ai` tracks model usage, cost and spend limits, but has no provider model catalogue, defaults per kind, effort or shutdown warnings. **Decision needed:** host this in the AI portal (better fit) or in tech next to the OpenAI key. In either case the sync job needs the engine job runner.

---

## 7. portal-modes: Maintenance / development mode per portal

**Duncit sources (3):** `pages/portal-modes/index.tsx`, `PortalModesTable.tsx`, `queries.ts`.

**Server:** `server/src/modules/platform/portalMode/portalMode.service.ts`, `portalMode.model.ts`, `portalMode.registry.ts`, `portalMode.links.ts`, `portalMode.resolver.ts`, `portalMode.schema.ts`.

**Entity:** PortalMode.

| Field | Notes |
|---|---|
| key | unique |
| name | |
| kind | |
| mode | LIVE / MAINTENANCE / DEVELOPMENT, default LIVE |
| chat_enabled | |
| apps_enabled | |
| note | |
| updated_by | |

- [ ] Table `tech-portal-modes` (`PortalModesTable.tsx`). Search matches name or key. Columns:

  | Column | Shown by default | Notes |
  |---|---|---|
  | Name | yes | with the key and a kind chip |
  | Kind | hidden | enum |
  | Link | yes | open the portal; not sortable or filterable |
  | Maintenance | yes | switch, warning colour |
  | Development | yes | switch, info colour |
  | Status | yes | enum chip: LIVE success / MAINTENANCE warning / DEVELOPMENT info |

- [ ] Leaving LIVE needs a destructive confirm: "Visitors … are blocked … until Live". Returning to LIVE needs none (`index.tsx`).
- [ ] Info alert "Apps recover within a minute" (`index.tsx`).
- [ ] The mode is one enum, so Maintenance and Development are mutually exclusive. Switching one on switches the other off (`portalMode.service.ts`).
- [ ] `setPortalMode` validates the key against the registry. `updated_by` is stamped (`portalMode.service.ts`).
- [ ] The public `portalMode(key)` read **fails open**: unknown key or error → LIVE. Every portal and site polls it and shows a maintenance or development screen (`portalMode.resolver.ts`).
- [ ] The registry seeds one row per portal or site (`portalMode.registry.ts`, `portalMode.links.ts`).

  dashapp: seed from `core/platform/catalog/apps.json` (17 portals) plus the website and client apps. Drop Duncit's ~41 consoles.
- [ ] Dropped: `setPortalAppFeatures(chat_enabled, apps_enabled)` is set from Duncit Admin for Duncit's app chat (Duncit-only).
- [ ] RBAC: TECH_MANAGE.

**MCP.**

- Duncit (platform category):
  - `platform_portal_modes`
  - `platform_portal_modes_table`
  - `platform_portal_mode`
  - `platform_set_portal_mode`
  - `platform_set_portal_app_features`
- dashapp must expose:
  - `tech_portal_modes_list`
  - `tech_portal_mode_get(key)`
  - `tech_set_portal_mode(key, mode, note)`, with confirm

**dashapp today:** missing. Gaps:

- the module and registry seed
- a public read route (Extension `public_routes`)
- a `tech.portal-mode.changed` event, plus a maintenance screen in `core/platform/ui/src/PortalApp.tsx` that every portal shows; fail open
- the confirm
- MCP tools

---

## 8. domain-overview: Registrar facts, protections, contacts

**Duncit sources (7):** `pages/domain/queries.ts`, `NotConfigured.tsx`, `overview/index.tsx`, `overview/DomainFacts.tsx`, `overview/DomainProtections.tsx`, `overview/DomainParties.tsx`, `overview/expiry.ts`.

**Server:** `server/src/modules/platform/dns/dns.service.ts` (`dnsDomainInfo`), `godaddy.gateway.ts` (`https://api.godaddy.com/v1/domains`), `dns.resolver.ts`, `dns.schema.ts`.

- [ ] ExpiryBanner (`overview/expiry.ts`, `overview/index.tsx`). Levels:

  | Condition | Banner |
  |---|---|
  | expired | error |
  | ≤ 30 days | critical, error |
  | ≤ 90 days | soon, warning |
  | auto-renew off while not healthy | warning |

- [ ] DomainFacts (`overview/DomainFacts.tsx`):
  - StatCards: days to expiry (coloured by level), status, registered on, renew deadline
  - InfoRows: domain name, domain id, renewable chip
- [ ] DomainProtections: auto-renew, registrar lock, transfer protected, expiration protected, privacy, and registrar hold (inverted: on is bad). Each chip reads On / Off / Unknown (`overview/DomainProtections.tsx`).
- [ ] DomainParties (`overview/DomainParties.tsx`):
  - nameserver list
  - contacts by role (REGISTRANT / ADMIN / TECH / BILLING), each with name, organization, email and phone
- [ ] NotConfigured alert with a link to Environment Variables › GODADDY when the key or domain is missing (`NotConfigured.tsx`).
- [ ] Data is read live from the registrar API; nothing is stored. RBAC: TECH_MANAGE.

**MCP.**

- Duncit: `tech_dns_domain_info`.
- dashapp must expose `tech_domain_info(domain)`, read-only, from the provider.

**dashapp today:**

- `portal.json` module `domains`: domain, registrar, status, expiresOn, autoRenew, nameservers, owner, notes (typed by hand).
- `GET expiry` warns at 30/90 days (`server/src/dns.rs` `expiry_level`, `renew_warning`; `web/src/Domains.tsx` Certificates/ExpiryTable).

Gaps:

- registrar provider adapter (GoDaddy; Cloudflare Registrar optional)
- live read of protections and contacts
- the not-configured state
- the Overview layout (StatCards + InfoRows + chips)

dashapp keeps multiple domains per organization (Duncit had one).

---

## 9. dns-records: Live zone records (CRUD through the DNS provider)

**Duncit sources (8):** `pages/domain/dns-records/index.tsx`, `DnsRecordsTable.tsx`, `DnsRecordDialog.tsx`, `recordTypeTabs.ts`, `useDnsRecordActions.ts`, `dns-record/index.ts`, `dns-record/dns-record.form.tsx`, `dns-record/dns-record.types.ts`.

**Server:** `server/src/modules/platform/dns/dns.service.ts`, `godaddy.gateway.ts`, `dns.schema.ts` (`dnsZone`, `addDnsRecord`, `updateDnsRecord`, `deleteDnsRecord`).

- [ ] `dnsZone` returns: domain, records, by_type counts, writable_types, min_ttl, max_ttl (`dns.schema.ts`).
- [ ] Type tabs built from by_type with counts ("All · N", "A · n", …) (`recordTypeTabs.ts`).
- [ ] Client-paged table (`DnsRecordsTable.tsx`). Search matches type, name and value. Default sort: name. Columns:

  | Column | Notes |
  |---|---|
  | Type | chip, outlined when the type is read-only |
  | Scope | enum PRODUCTION / STAGING, from the `staging.` prefix |
  | Host | name + FQDN |
  | Value | monospace |
  | TTL | |
  | Priority | |
  | Actions | Edit/Delete; disabled for read-only types with a reason tooltip |

- [ ] "Add record" opens on the current tab's type (`index.tsx`).
- [ ] Record dialog (`DnsRecordDialog.tsx`, `dns-record/*`):

  | Field | Type | Validation | Default | Notes |
  |---|---|---|---|---|
  | Type | select from writable_types (A, AAAA, CNAME, MX, TXT, CAA) | | | locked on edit |
  | Name | text | `^(?:@|\*|(?:\*\.)?[\w-]+(?:\.[\w-]+)*)$`; must be relative (not the domain, not ending `.<domain>`) | | locked on edit |
  | Value | text | required; IPv4 for A, IPv6 for AAAA | | multiline for TXT |
  | TTL | number | `min_ttl` (600) to `max_ttl` (604800) | min | |
  | Priority | number | 0–65535 | 10 | MX only |

- [ ] Delete confirm names the type, host and value (`useDnsRecordActions.ts`).
- [ ] Server rules (`dns.service.ts`):
  - A record is addressed by `type|name|data`.
  - Edit keeps type and name.
  - A record no longer in the zone → NOT_FOUND.
  - Deleting the last value in a set deletes the set.
  - Every write is logged.
  - RBAC: TECH_MANAGE.

**MCP.**

- Duncit: `tech_dns_zone`, `tech_add_dns_record`, `tech_update_dns_record`, `tech_delete_dns_record`.
- dashapp must expose:
  - `tech_dns_zone(domain)`
  - `tech_dns_add_record`, `tech_dns_update_record`, `tech_dns_delete_record`, all with confirm

**dashapp today:**

- `portal.json` module `dns-records`: domain ref, type [a, aaaa, cname, mx, txt, ns, srv, caa], name, value, ttl, priority, proxied, service, proxyTarget, proxyPath, tls, notes.
- Generic ModuleSection CRUD.

Gaps:

- provider adapter, so records live at the DNS host and are not a local copy
- read-only types and writable-types rules
- provider TTL bounds
- relative-name and IP validation
- scope column with FQDN
- type tabs with counts
- write log

---

## 10. dns-staging-sync: Production ⇄ staging record pairs

**Duncit sources (7):** `pages/domain/staging/index.tsx`, `StagingSummary.tsx`, `TypeCountsCard.tsx`, `StagingPairsTable.tsx`, `ValueCell.tsx`, `pairState.ts`, `useStagingSync.ts`.

**Server:** `server/src/modules/platform/dns/dns.staging.ts`, `dns.compare.ts`, `dns.service.ts` (`syncStagingDns`).

- [ ] StagingSummary (`StagingSummary.tsx`):
  - banner: "In sync" or "N problems"
  - StatCards: production count, staging count (red when different), matched, missing on staging, differing (+ missing production)
- [ ] TypeCountsCard: a table of type, production, staging, total and verdict (`TypeCountsCard.tsx`). Only the paired types A/AAAA/CNAME are compared; the others read "Not compared".
- [ ] StagingPairsTable (`StagingPairsTable.tsx`, `ValueCell.tsx`, `pairState.ts`):
  - Columns: type, production host, production values, staging host, staging values (a red dash when missing), state
  - State enum: MATCHED / MISSING_STAGING (red) / MISSING_PRODUCTION (warning) / VALUE_DIFFERS (warning)
  - Rows are tinted by state, with a per-row Sync button
- [ ] Toolbar "Sync all (n)" for the fixable rows. The confirm lists the hosts. The result reports partial failures ("x synced, y failed: …") (`useStagingSync.ts`).
- [ ] Server rules (`dns.staging.ts`):
  - copies production onto staging only, never the reverse
  - fallback TTL 600
  - staging name `staging.<name>` (apex → `staging`)
  - wildcards are not paired

**MCP.**

- Duncit: `tech_sync_staging_dns` (+ `tech_dns_zone`).
- dashapp must expose:
  - `tech_dns_staging_compare(domain)`
  - `tech_dns_staging_sync(domain, hosts[])`, with confirm

**dashapp today:**

- `server/src/dns.rs` (`host_pairs`, `type_groups`, `compare`, `sync_plan`)
- `GET dns/staging?domain=`, `POST dns/staging/sync`
- `web/src/Domains.tsx` StagingHosts: Stats and a pairs table with per-row "Sync staging"

Gaps:

- it runs against local dns-records, not the live provider zone
- no type-counts verdict card
- no "Sync all" with a confirm listing hosts
- no partial-failure summary or row tint
- no MCP

---

## 11. port-mapping: Which domain goes to which local port (nginx)

**Duncit sources (6):** `pages/domain/port-mapping/index.tsx`, `PortMapCanvas.tsx`, `PortMapNodes.tsx`, `PortMapFilters.tsx`, `port-map-graph.ts`, `queries.ts`.

**Server:** `server/src/modules/platform/portMap/portMap.service.ts`, `portMap.host.ts`, `portMap.parse.ts`, `nginx.parse.ts`, `portMap.resolver.ts`, `portMap.schema.ts` (`portMappings`).

- [ ] A read-only React Flow graph (`PortMapCanvas.tsx`, `PortMapNodes.tsx`, `port-map-graph.ts`):
  - domain nodes on the left, with a TLS lock; a disabled site is drawn dashed
  - port nodes on the right
  - edges labelled with the nginx `location`; dashed when disabled
- [ ] Filters (`PortMapFilters.tsx`), both kept in URL params:
  - site select: all, or "name (n domains)" with a disabled marker
  - domain autocomplete

  Clicking a domain node filters to it.
- [ ] Refresh button, a "checked at" subtitle, and an unavailable alert when the host cannot be read (`index.tsx`).
- [ ] Server reads `/etc/nginx/sites-available` **read-only** via host-read (`server/src/modules/platform/tech/host-read.ts`) and parses `server_name`, `listen`/ssl, `location`, `proxy_pass` and `grpc_pass` (`nginx.parse.ts`). RBAC: TECH_MANAGE.

**MCP.**

- Duncit: `tech_port_mappings`.
- dashapp must expose `tech_port_map(site?, domain?)`.

**dashapp today:** `GET dns/routes` (`server/src/dns.rs` `routes`, `resolve_target`) and `web/src/Domains.tsx` PortMapping table (domain, location, goes to, port, TLS), derived from the dns-records fields service/proxyTarget/proxyPath/tls.

Gaps:

- the real source is the reverse-proxy config on the host (dashapp: the platform's nginx/Caddy config, read-only through a host-read sidecar)
- graph canvas (FlowEditor has `readOnly` and could be reused)
- site and domain filters in the URL
- checked-at time and unavailable state

---

## 12. ssl-certificates: Certificates on the host + live TLS check

**Duncit sources (6):** `pages/ssl/index.tsx`, `SslCertificatesTable.tsx`, `SslCertificateDialog.tsx`, `SslLiveCheckList.tsx`, `expiry.ts`, `queries.ts`.

**Server:** `server/src/modules/platform/ssl/ssl.service.ts`, `ssl.parse.ts` (certbot `certificates` dump; `renew_before_expiry` default 30 days), `ssl.host.ts`, `ssl.resolver.ts`, `ssl.schema.ts` (`sslCertificates`, `sslLiveCheck`).

- [ ] Summary (`index.tsx`, `expiry.ts`):
  - an at-risk banner when not healthy (thresholds: critical 14 days, soon 30 days)
  - StatCards: certificate count, soonest days (coloured, hint = certificate name), hosts total
- [ ] Client table (`SslCertificatesTable.tsx`). Default sort: days ascending. Columns:

  | Column | Notes |
  |---|---|
  | Name | + domain count |
  | Days left | chip |
  | Expires | |
  | Renews from | |
  | Key type | |
  | Coverage | enum SINGLE / MULTI / WILDCARD |
  | Issuer | |
  | Details | button |

- [ ] Detail dialog InfoRows (`SslCertificateDialog.tsx`):
  - common name, issuer, key type, coverage
  - valid from, valid to, renews from
  - authenticator, installer
  - CA environment chip (production/staging)
  - serial, SHA-256 fingerprint
- [ ] SslLiveCheckList, one row per domain on the certificate (`SslLiveCheckList.tsx`, `sslLiveCheck`). Verdicts:
  - not checked (wildcard, or host not allowed)
  - unreachable
  - untrusted
  - other cert served
  - serving

  It shows the error or the served certificate's expiry.
- [ ] Server: the live probe has an SSRF allowlist (only hosts on the certificate). It is read-only; renewal stays with certbot (`ssl.service.ts`, `ssl.host.ts`).

**MCP.**

- Duncit: `tech_ssl_certificates`, `tech_ssl_live_check`.
- dashapp must expose:
  - `tech_ssl_certificates()`
  - `tech_ssl_live_check(name)`

**dashapp today:**

- `portal.json` module `ssl-certificates` (hostname, domain ref, issuer, status, issuedOn, expiresOn, autoRenew, wildcard, notes; typed by hand)
- KPI `expired-certificates`
- `GET expiry` (14/30 days)
- `web/src/Domains.tsx` Certificates ExpiryTable

Gaps:

- reading the real certificates (certbot / Caddy storage via host-read)
- detail dialog fields (serial, fingerprint, key type, coverage, renews-from, CA environment)
- live TLS probe with SSRF allowlist
- summary banner and StatCards

---

## 13. cloudflare-migration: Copy DNS to Cloudflare and switch nameservers

**Duncit sources (13):**

- `pages/cloudflare/index.tsx`, `queries.ts`
- `dns/index.tsx`, `dns/CompareTable.tsx`, `dns/rowState.ts`, `dns/useCloudflareRecords.ts`
- `name-servers/index.tsx`, `name-servers/ProviderSwitch.tsx`, `name-servers/NameServerList.tsx`, `name-servers/useNameServers.ts`
- `name-servers/custom-name-servers/index.ts`, `custom-name-servers.form.tsx`, `custom-name-servers.types.ts`

**Server:** `server/src/modules/platform/cloudflare/cloudflare.service.ts`, `cloudflare.gateway.ts`, `cloudflare.compare.ts`, `cloudflare.snapshot.ts`, `cloudflare.nameservers.ts`, `cloudflare.resolver.ts`, `cloudflare.schema.ts`.

- [ ] `cloudflareMigration` returns:
  - flags: `godaddy_configured`, `cloudflare_configured`, `connected`
  - domains: `domain`, `cloudflare_domain`
  - `zone { id, status, paused, name_servers[], activated_on }`
  - `rows[{ id, type, name, host, priority, godaddy_value, cloudflare_value, proxied, state BOTH|GODADDY_ONLY|CLOUDFLARE_ONLY, copyable }]`
  - counts: `matched`, `godaddy_only`, `cloudflare_only`
  - nameservers: `current_name_servers`, `godaddy_name_servers`
  - `live_provider` CLOUDFLARE|GODADDY|OTHER|UNKNOWN
  - `ready_to_switch`

  (`cloudflare.schema.ts`, `cloudflare.compare.ts`)
- [ ] NotConnected state with an exact message: Cloudflare key missing / GoDaddy key missing / domain mismatch between the two entries (`index.tsx`).
- [ ] Tabs dns | name-servers (`index.tsx`).
- [ ] DNS tab with no zone: an "Add zone" button → `createCloudflareZone` (`dns/index.tsx`).
- [ ] CompareSummary (`dns/index.tsx`):
  - banner: ready, or "missing N"
  - StatCards: matched, GoDaddy-only (red), Cloudflare-only (warning)
- [ ] CompareTable (`dns/CompareTable.tsx`, `dns/rowState.ts`):
  - Columns: type, host, GoDaddy value, Cloudflare value (+ proxied chip), priority, state
  - Row actions: copy arrow (when copyable) → `copyDnsToCloudflare([ids])`; delete (when a Cloudflare value exists) → `deleteCloudflareDnsRecord`
  - Rows tinted by state
- [ ] "Copy all (n)": the confirm lists the hosts; the toast reports partial failures (`dns/useCloudflareRecords.ts`).
- [ ] Nameservers tab, ProviderSwitch GoDaddy ⇄ Cloudflare (`name-servers/ProviderSwitch.tsx`):
  - Blocked reasons: no zone; records missing on Cloudflare; GoDaddy's own nameservers unknown.
  - Warning when the live provider is OTHER or UNKNOWN.
  - A "Pending activation" state with "Recheck" → `checkCloudflareActivation`.
  - Zone status chip.
- [ ] Three NameServerList cards: current at the registrar, Cloudflare-assigned, GoDaddy's own (`name-servers/NameServerList.tsx`).
- [ ] Custom nameservers form (`custom-name-servers/*`):
  - 2–13 hostnames, one per line or comma-separated
  - de-duplicated and lowercased
  - each validated with `isHostname`
  - submits `setDomainNameServers(target: CUSTOM, servers)`
- [ ] Server rules (`cloudflare.nameservers.ts`, `cloudflare.service.ts`):
  - `setDomainNameServers(target CLOUDFLARE|GODADDY|CUSTOM)` refuses CLOUDFLARE while any GODADDY_ONLY row exists, and lists up to 10 of them.
  - Custom servers inside the domain itself are refused (they would need glue records).
  - After switching to Cloudflare it nudges zone activation (rate-limited; failures logged).
  - A snapshot of the zone is taken before changes (`cloudflare.snapshot.ts`).
  - RBAC: TECH_MANAGE.

**MCP.**

- Duncit:
  - `tech_cloudflare_migration`
  - `tech_create_cloudflare_zone`
  - `tech_copy_dns_to_cloudflare`
  - `tech_delete_cloudflare_dns_record`
  - `tech_check_cloudflare_activation`
  - `tech_set_domain_name_servers`
- dashapp must expose the same six, with confirm on every write.

**dashapp today:** missing. Gaps:

- Cloudflare provider adapter
- registrar nameserver write
- compare model
- both tabs
- MCP

Depends on group 8 (registrar adapter) and group 9 (DNS provider adapter).

---

## 14. db-backups: Run, schedule, upload, download, restore

**Duncit sources (14):** `pages/database/backups/index.tsx`, `queries.ts`, `schema.ts`, `BackupsTable.tsx`, `cells.tsx`, `BackupScheduleCard.tsx`, `ScheduleFields.tsx`, `BackupStoreCard.tsx`, `RestoreDialog.tsx`, `RestoreProgress.tsx`, `UploadBackupDialog.tsx`, `useBackups.ts`, `useBackupUpload.ts`, `useBackupDownload.ts`.

**Server:** `server/src/modules/platform/dbBackup/` (`dbBackup.service.ts`, `.archive.ts`, `.store.ts`, `.scheduler.ts`, `.restore.ts`, `.upload.ts`, `.router.ts`, `.token.ts`, `.model.ts`, `.resolver.ts`, `.schema.ts`).

**Entities:**

- DbBackup:

  | Field | Notes |
  |---|---|
  | status | RUNNING / SUCCEEDED / FAILED |
  | trigger | SCHEDULED / MANUAL / UPLOADED |
  | database | |
  | file_name | |
  | hasFile | |
  | size_bytes | |
  | raw_bytes | |
  | documents_total | |
  | collections_total | |
  | current_collection | |
  | error | |
  | started_by | |
  | started_at | |
  | archive_taken_at | |
  | finished_at | |

- DbBackupSettings: enabled, frequency DAILY/WEEKLY, time_of_day, weekday, keep_last, last_run_at, next_run_at.
- DbRestoreJob: status, file, collections/documents restored, current collection, skipped[], error, started_by, finished_at.

### Page
- [ ] Header buttons: Upload (outlined) and Run now (disabled while a backup is running) → `runDbBackup` (`index.tsx`, `useBackups.ts`).
- [ ] Settings query error alert. Polls every 5s while a backup or restore is running (`useBackups.ts` LIVE_POLL_MS).
- [ ] Toasts: started / saved / deleted, and error messages (`useBackups.ts`).

### Schedule card (`BackupScheduleCard.tsx`, `ScheduleFields.tsx`, `schema.ts`, Zod)

- [ ] Fields:

  | Field | Type | Range | Default | Shown |
  |---|---|---|---|---|
  | Enabled | switch | | | always |
  | Frequency | select | DAILY / WEEKLY | | always |
  | Weekday | select | 0–6, Sun..Sat | | only when weekly |
  | Time of day | time picker, HH:mm | | 03:00 (`lib/time-of-day.ts`) | always |
  | Keep last | number | 1–90 | | always; with a hint |

- [ ] Footer: last run and next run ("off" when disabled). Save only when dirty → `saveDbBackupSettings`. The server refuses a time not in HH:mm ("Give the time as HH:mm, for example 03:00.").

### Backups table (`BackupsTable.tsx`, `cells.tsx`, tableId `tech-db-backups`, server-paged `dbBackupsTable`)
- [ ] Columns:

  | Column | Shown by default | Notes |
  |---|---|---|
  | When | yes | started_at; default sort desc |
  | Status | yes | running: spinner, reading "Checking" for uploads, tooltip = current collection; failed: tooltip with the error |
  | Trigger | yes | chip |
  | Size | yes | compressed + raw · ratio "4.2×" |
  | Documents | yes | |
  | Collections | yes | not sortable or filterable |
  | File | yes | + "taken {date}" for uploads (`takenAt = archiveTakenAt ?? startedAt`) |
  | Started by | yes | "scheduler" fallback |
  | Finished | hidden | |
  | Actions | yes | |

- [ ] Row actions:
  - Download → `requestDbBackupDownload`, which returns `{ url, fileName, expiresInSeconds }` with a 5-minute signed token (`dbBackup.token.ts`, `dbBackup.router.ts`)
  - Restore (warning)
  - Delete (error; confirm naming the file)

  Actions are hidden while RUNNING; a row whose archive is gone shows "no file".

### Store card (`BackupStoreCard.tsx`, also on Database › Info)
- [ ] Shows:
  - the location directory
  - archives count and total size
  - volume free / total
  - newest archive time
  - the latest archive, with "Download latest"
  - a warning "stored only on this server" (`dbBackupStore`)

### Restore (`RestoreDialog.tsx`, `RestoreProgress.tsx`, `dbBackup.restore.ts`)
- [ ] The dialog shows:
  - an error alert "everything since {taken} will be lost in {liveDatabase}"
  - a warning when the archive's source database differs from the live one
  - the file, taken date, contents (collections / documents / size), and a note about the skipped bookkeeping collections
- [ ] The operator must type the live database name exactly to enable "Restore" (error colour). The dialog cannot be closed while busy.
- [ ] RestoreProgress stays visible after finishing:
  - severity by status
  - from file
  - collections and documents restored
  - current collection while running
  - finished-at, error, and a progress bar
- [ ] Server refuses when:
  - the backup no longer exists
  - it has no archive left
  - it is not a finished backup
  - the archive is not in the directory
  - a restore is already running
  - a backup is running

  The restore skips its own three bookkeeping collections and reports that.

### Upload (`UploadBackupDialog.tsx`, `useBackupUpload.ts`, `dbBackup.upload.ts`)
- [ ] Accepts `.dbk.gz` only. The size must be ≤ `uploadMaxBytes`, checked before asking for an upload ticket.
- [ ] Phases: sending (percent bar), then reading (indeterminate). The dialog cannot be closed while busy.
- [ ] Flow: `dbBackupUploadAuth(fileName)` → `{ uploadUrl, ticket, backupId }`, PUT the bytes, then `completeDbBackupUpload(id)`.
- [ ] The server then validates the archive:
  - a header must be present ("This is not a Duncit backup archive")
  - it must contain collections
  - a document must not come before its collection header
  - "That upload no longer exists" / "already been checked" / "No archive arrived"

### Jobs and rules (`dbBackup.service.ts`, `dbBackup.scheduler.ts`)
- [ ] One-minute scheduler tick (first tick after 90s). `runIfDue` catches up after downtime: a server that boots at 03:14 runs a missed 03:00 window.
- [ ] Single flight: "A backup is already running — wait for it to finish."
- [ ] Stale-heartbeat repair: an abandoned RUNNING row (killed process) is flipped to FAILED whenever it is read.
- [ ] Prune keeps the newest `keep_last` scheduled backups and deletes the archive files of older ones (manual and uploaded backups are kept).
- [ ] "Nothing to back up: {db} is empty." and "The server is not connected to a database." errors.
- [ ] RBAC:
  - TECH_EXEC (SUPER_ADMIN only) for every action
  - `dbBackupStore` metadata at TECH_MANAGE

**MCP.**

- Duncit:
  - `tech_db_backups_table`
  - `tech_db_backup_store`
  - `tech_db_backup_settings`
  - `tech_db_restore_job`
  - `tech_run_db_backup`
  - `tech_save_db_backup_settings`
  - `tech_delete_db_backup`
  - `tech_restore_db_backup`
  - `tech_db_backup_upload_auth`
  - `tech_complete_db_backup_upload`

  `requestDbBackupDownload` is denied ("returns a link to a full database archive").
- dashapp must expose:
  - `tech_backups_list`, `tech_backup_get`, `tech_backup_store`
  - `tech_backup_settings_get`, `tech_backup_settings_update`
  - `tech_backup_run`
  - `tech_backup_delete`
  - `tech_backup_restore`, with confirm + an exact database name argument
  - `tech_restore_status`

  No download tool.

**dashapp today:**

- `portal.json` module `backups` (name, kind, status, database, startedAt, finishedAt, sizeMb, collections, location, error, notes) and widget `backups-by-status`
- `GET backups/summary`, `POST backups/prune` (`server/src/routes.rs`, `schedule.rs` `is_due`, `next_run_at`, `prune`)
- Settings › Backups section (enabled, frequency, timeOfDay, weekday, keepLast, utcOffset) in `server/src/settings.rs` and `web/src/Settings.tsx`
- `web/src/Security.tsx` Backups ("Expire old backups")

Gaps:

- the actual dump (mongodump-equivalent archive of every org database), the scheduler job that runs it, single flight and stale repair
- restore with type-to-confirm and progress
- upload with validation (large files: the engine caps files at 25 MB in `core/platform/engine/src/files.rs`)
- signed short-lived download
- store card (disk free/total)
- server-paged table with ratio, spinner and tooltips
- MCP

---

## 15. db-info: Live database connection, server, storage, replica, logs

**Duncit sources (13):** `pages/database/info/index.tsx`, `queries.ts`, `labels.ts`, `ConnectionCard.tsx`, `ConnectionEvents.tsx`, `ServerCard.tsx`, `StorageTiles.tsx`, `DatabasesCard.tsx`, `CollectionsTable.tsx`, `ReplicaCard.tsx`, `ReplicaMembers.tsx`, `MongoLogsCard.tsx`, `ChangeDatabaseGuide.tsx`.

**Server:** `server/src/modules/platform/tech/tech.database.ts`, `tech.database.replica.ts`, `tech.service.ts` (`containerLogs`), `tech.resolver.ts`, `tech.schema.ts` (`techDatabaseInfo`, `techDatabaseCollectionsTable`, `techContainerLogs`); `server/src/modules/platform/dataClone/dataCloneConnection.service.ts` (`maskUri`).

- [ ] Header: title, subtitle, and a Refresh button. Error alerts: load error, statsError, not connected (`index.tsx`).
- [ ] StorageTiles (`StorageTiles.tsx`):
  - volume (used of total)
  - data (+ document count)
  - on disk
  - indexes (+ count)
  - collections (+ average document size)
- [ ] ConnectionCard (`ConnectionCard.tsx`, `labels.ts`):
  - provider chip (ATLAS / SELF_HOSTED)
  - masked connection string (the password is never returned)
  - environment
  - state chip (connected / connecting / disconnecting / disconnected)
  - database (with a "pinned" note)
  - hosts, replica set, username, auth source, TLS on/off
  - ping ms, pool min–max, max query time
- [ ] ConnectionEvents: connect / disconnect / reconnect / error events, each with a chip, time, message and attempt number; empty state (`ConnectionEvents.tsx`).
- [ ] ServerCard (`ServerCard.tsx`). When `statusError` is set, an info alert explains the missing grant.
  - version, role (primary / not writable), primary, members, last write
  - uptime, connections (current / available / total created), storage engine
  - op counters (insert / query / update / delete / command)
  - resident memory, network in / out / requests, cache used / max
- [ ] DatabasesCard: every database on the same server. Each shows a live chip, an empty chip, size on disk, documents, collections, data and indexes, with a per-database "stats denied" info (`DatabasesCard.tsx`).
- [ ] CollectionsTable, server-paged (`CollectionsTable.tsx`):
  - Columns: collection, documents, data, on disk, index size, indexes, average document size
  - Default sort: storageBytes desc. Search: collection name. Empty text.
- [ ] ReplicaCard (`ReplicaCard.tsx`):
  - Replica set: set name, primary, my state, term, heartbeat interval, config version
  - Oplog: entries, size used of max, oldest, newest, window in hours
  - Info alert when the replica grant is missing
- [ ] ReplicaMembers: per member, a state chip coloured by state (PRIMARY / SECONDARY / STARTUP… / RECOVERING / ROLLBACK), a self chip, health, uptime, optime, lag, last heartbeat, ping, sync source, priority and votes (`ReplicaMembers.tsx`).
- [ ] MongoLogsCard (`MongoLogsCard.tsx`):
  - the database container's log tail
  - tail select (options capped by the server's LOG_TAIL_MAX of 1000)
  - "Replication only" switch
  - "showing n of m" count, Refresh, a no-container state, and an error alert
- [ ] ChangeDatabaseGuide: four steps (open secrets, edit, deploy, verify), with links to secrets and deploy runs, a data-loss warning, and info notes on the server environment and the password (`ChangeDatabaseGuide.tsx`).
- [ ] The Backup store card is embedded, with an "Open backups" button (`index.tsx`).
- [ ] RBAC: TECH_MANAGE (read-only).

**MCP.**

- Duncit: `tech_tech_database_info`, `tech_tech_database_collections_table`, `tech_tech_container_logs`.
- dashapp must expose:
  - `tech_database_info`
  - `tech_database_collections(query)`
  - `tech_database_logs(tail, replicationOnly)`

  All read-only, with masked URIs.

**dashapp today:** missing. Gaps:

- an engine-level database admin read: `serverStatus`, `dbStats`, `listDatabases`, `replSetGetStatus`, oplog, collection stats
- the container log tail (needs the Docker socket through a read-only host sidecar)
- the whole page

---

## 16. data-clone: Copy production data onto staging

**Duncit sources (13):**

- `pages/data-clone/index.tsx`, `queries.ts`, `useCloneJob.ts`, `useCloneNavigationGuard.ts`
- `LeaveCloneDialog.tsx`, `CloneProgressCard.tsx`, `CloneCollectionList.tsx`, `CloneExcludedCard.tsx`
- `settings/index.ts`, `settings/DataCloneSettingsDialog.tsx`, `settings/ConnectionAccordion.tsx`, `settings/data-clone-connection.form.tsx`, `settings/data-clone-connection.types.ts`

**Server:** `server/src/modules/platform/dataClone/dataClone.service.ts`, `dataClone.config.ts`, `dataClone.model.ts`, `dataCloneConnection.service.ts`, `dataCloneConnection.model.ts`, `dataClone.resolver.ts`, `dataClone.schema.ts`.

**Entities:**

- DataCloneJob:

  | Field | Notes |
  |---|---|
  | status | RUNNING / SUCCEEDED / FAILED |
  | sourceDatabase | |
  | targetDatabase | |
  | currentCollection | |
  | collectionsTotal | |
  | collectionsDone | |
  | documentsCopied | |
  | bytesCopied | |
  | excluded[] | |
  | error | |
  | startedBy | |
  | startedAt | |
  | finishedAt | |
  | collections[] | name, status PENDING/COPYING/DONE/FAILED, sourceCount, copiedCount, bytes, error |

- DataCloneConnection: role PRODUCTION/STAGING, uriMasked, hasUri, database, connected, collectionCount, lastTestedAt, lastTestError.

### Page
- [ ] Header buttons: Settings (disabled while running) and Start (error colour; disabled while busy) (`index.tsx`).
- [ ] Source → target chips (target in warning colour) from `dataCloneTargets`. When not ready: an error alert "not configured" plus the exact reason (`index.tsx`).
- [ ] Start confirm names the source and target and says the target's copied collections are replaced → `startDataClone`. A start error alert can be dismissed (`index.tsx`).
- [ ] Polls every 2s while RUNNING and stops as soon as the job ends (`useCloneJob.ts`).
- [ ] Navigation guard: `beforeunload` for a browser close, plus an in-app LeaveCloneDialog ("Leave anyway" / "Stay") while a clone runs (`useCloneNavigationGuard.ts`, `LeaveCloneDialog.tsx`).
- [ ] CloneProgressCard (`CloneProgressCard.tsx`):
  - status chip
  - "x of y collections", "Copying {name}"
  - documents copied, data copied
  - started / finished times, error, and a progress bar
- [ ] CloneCollectionList: per collection, a status chip, the source → copied counts, bytes, and any error (`CloneCollectionList.tsx`).
- [ ] CloneExcludedCard: "N excluded" with a hint and chips for each excluded collection (`CloneExcludedCard.tsx`).
- [ ] Empty state: "No clone has run yet".

### Settings dialog (`settings/*`)
- [ ] Two accordions, Production and Staging. Each shows a connected / not connected chip, "last checked {time}", and the last test error (`settings/ConnectionAccordion.tsx`).
- [ ] Connection form (`settings/data-clone-connection.form.tsx`, `.types.ts`):

  | Field | Validation | Notes |
  |---|---|---|
  | URI | `^mongodb(\+srv)?:\/\/\S+$`; required only if none is saved | helper shows the saved masked URI; show/hide toggle |
  | Database | required | |

  "Connect" → `saveDataCloneConnection(role, input)`, which saves and proves the connection in the same call. "Test" → `testDataCloneConnection(role)`.
- [ ] Connections are seeded from the server environment on first read (`DATA_CLONE_SOURCE/TARGET_URI`) (`dataCloneConnection.service.ts`).

### Server rules
- [ ] Excluded collections are never copied, so staging cannot act as production (`dataClone.config.ts` EXCLUDED_COLLECTIONS):
  - credentials (env entries, API keys, push keys)
  - gateway sessions
  - provider credentials
  - sealed social tokens

  dashapp equivalents: integrations vault/connections, developer API keys, engine seal-keyed data, secrets.
- [ ] Refusals:
  - an unverified or missing connection ("press Connect")
  - staging resolving to the same cluster and database as production
  - a target other than the pinned `DATA_CLONE_TARGET_DB` (`targetPinViolation`)
  - a clone already running
- [ ] Copy: drop the target collection, then insertMany in batches of 500, unordered. Progress is persisted with a heartbeat, so any client sees it after a restart (`dataClone.service.ts`).
- [ ] RBAC: TECH_EXEC (SUPER_ADMIN) for everything.

**MCP.**

- Duncit:
  - `tech_data_clone_targets`
  - `tech_data_clone_job`
  - `tech_data_clone_settings`
  - `tech_start_data_clone`
  - `tech_save_data_clone_connection`
  - `tech_test_data_clone_connection`
- dashapp must expose:
  - `tech_clone_targets`
  - `tech_clone_status`
  - `tech_clone_start`, with confirm
  - `tech_clone_connections`
  - `tech_clone_test_connection`

  No tool may take a raw connection string back out.

**dashapp today:** missing. Gaps:

- the whole feature, with dashapp's per-portal databases: clone every portal database, or the chosen ones, from production to staging
- exclusion list for sealed and credential collections
- pinned target
- job runner with heartbeat
- navigation guard

---

## 17. server-info-history-advice: Host facts, 30-day history, AI advice

**Duncit sources (15):**

- `pages/server/ServerInfoPage.tsx`, `ServerInfoDetails.tsx`, `ServerStatCard.tsx`, `InfoList.tsx`, `format.ts`, `queries.ts`
- `history/index.tsx`, `history/HistorySummary.tsx`, `history/HistoryCharts.tsx`, `history/ContainerUsage.tsx`, `history/queries.ts`, `history/useServerHistory.ts`
- `advice/index.tsx`, `advice/AdviceBody.tsx`, `advice/labels.ts`

**Server:** `server/src/modules/platform/tech/tech.service.ts` (`serverInfo`), `tech.history.sampler.ts`, `tech.history.service.ts`, `tech.history.model.ts`, `tech.advice.ts`, `tech.resolver.ts`, `tech.schema.ts`.

### Info
- [ ] Header with Refresh, and a load-error alert (`ServerInfoPage.tsx`).
- [ ] Four StatCards: CPU usage (n cores), memory (used of total), disk (used of total), uptime (`ServerInfoPage.tsx`, `ServerStatCard.tsx`).
- [ ] Details panels (`ServerInfoDetails.tsx`, `InfoList.tsx`, `format.ts`):

  | Panel | Fields |
  |---|---|
  | Operating system | hostname, OS distro + release, type, architecture, kernel uptime, API process uptime, runtime version, SSH port, collected at |
  | CPU | model, cores, clock GHz, usage %, load 1m/5m/15m |
  | Memory & storage | memory used/total, available, swap used (or "none"), disk mount, disk used/free, inodes used % |
  | Network interfaces | name, address, family, internal |
  | SSL certificate of the API host (`sslHost` = API host) | host, status valid/invalid, issuer, subject, valid from/to, days remaining, protocol, error |

### History (30 days)
- [ ] Sampler: one sample every 5 min, with a TTL of 31 days. The window is clamped to 1–30 days (`tech.history.sampler.ts`, `tech.history.model.ts` SERVER_HISTORY_DAYS, `tech.history.service.ts`).
- [ ] Per-day aggregates (`tech.history.service.ts`):
  - samples
  - CPU avg/peak, load
  - memory avg/peak, swap peak
  - disk %, used/total
  - requests, 5xx errors
  - latency avg/p95/peak
  - event-loop p99 peak, RSS peak
  - probe latency (from status checks), uptime %
- [ ] HistorySummary tiles (`history/HistorySummary.tsx`):
  - days with data
  - CPU avg (peak hint)
  - memory avg (peak hint)
  - disk % with "full in N days" or "steady" (growth bytes per day)
  - latency p95 (probe hint)
  - uptime %
  - requests (5xx hint)
- [ ] HistoryCharts, a time-series grid (`history/HistoryCharts.tsx`):

  | Chart | Series |
  |---|---|
  | Latency | API p95, worst p95, probe |
  | Memory | avg, peak, swap peak |
  | Disk | used % |
  | CPU | avg, peak |
  | Traffic | requests, 5xx |
  | Event loop | p99 peak |

- [ ] ContainerUsage: per container, CPU avg/peak and memory avg/peak MB (+ daily memory peak) (`history/ContainerUsage.tsx`).
- [ ] Subtitle shows the time zone; error alert (`history/index.tsx`).

### AI advice
- [ ] `techServerAdvice` shows the latest stored advice (`advice/index.tsx`, `AdviceBody.tsx`, `labels.ts`):
  - grade chip: HEALTHY / WATCH / ACTION_NEEDED / INCONCLUSIVE
  - headline and summary
  - recommendations and trends (each with a level)
  - notable days, watch points
  - "generated by {who} with {model} at {time}"
- [ ] "Generate" / "Regenerate" → `techGenerateServerAdvice(sslHost)`: sends the month's numbers plus GraphQL operation stats to the model. The model's JSON is held to the rendered shape; missing parts become empty and are never invented (`tech.advice.ts`). A toast reports "Advice ready".
- [ ] RBAC: TECH_MANAGE.

**MCP.**

- Duncit:
  - `tech_tech_server_info`
  - `tech_tech_server_history`
  - `tech_tech_server_advice`
  - `tech_tech_generate_server_advice`
- dashapp must expose:
  - `tech_server_info`
  - `tech_server_history(days)`
  - `tech_server_advice`
  - `tech_server_generate_advice`, with confirm (paid model call, routed through the AI portal's spend limit via events)

**dashapp today:** missing. Gaps:

- host metrics read (CPU, memory, disk, inodes, swap, interfaces, load) from inside a container, through a host-read sidecar
- sampler job and TTL collection
- per-day aggregation, using the engine request metrics: requests, 5xx, latency p95
- charts (ChartGrid/TrendChart exist)
- advice through the AI portal's provider
- MCP

---

## 18. server-docker: Containers, logs, restart

**Duncit sources (4):** `pages/server/DockerPage.tsx`, `DockerContainersTable.tsx`, `DockerLogsDialog.tsx`, `LogPane.tsx`.

**Server:** `server/src/modules/platform/tech/tech.service.ts` (`dockerInfo`, `containersTable`, `containerLogs`, `restartContainer`; DOCKER_TIMEOUT_MS 4000, DOCKER_RESTART_TIMEOUT_MS 30000, LOG_TAIL_MAX 1000).

- [ ] Header with Refresh. An unavailable warning appears when the Docker socket cannot be reached (`DockerPage.tsx`).
- [ ] Chips: "n running", "n total"; Docker version (`DockerPage.tsx`).
- [ ] Server-paged table `tech-docker-containers` (`DockerContainersTable.tsx`). Search: "Search name, image or ID". Default sort: name ascending. Empty text "No containers found". Columns:

  | Column | Notes |
  |---|---|
  | Name | |
  | Image | |
  | State | enum filter: running / exited / created / restarting / paused / dead; chip, success when running |
  | Status | |
  | Created | |
  | Actions | Restart, warning colour |

- [ ] Restart → `techRestartContainer(name)`. The logs dialog opens immediately, so the restart can be watched, and an error alert shows "Could not restart {name}" (`DockerPage.tsx`).
- [ ] DockerLogsDialog: polls the container logs every 1.5s in a LogPane, with Close (`DockerLogsDialog.tsx`, `LogPane.tsx`).
- [ ] Server rules:
  - log tail clamped to 1–1000
  - restart audited (`logs.server.warn` with user and container)
  - logs never throw; an error is returned as the log text
  - RBAC: TECH_MANAGE

**MCP.**

- Duncit:
  - `tech_tech_docker_info`
  - `tech_tech_docker_containers_table`
  - `tech_tech_container_logs`
  - `tech_tech_restart_container` (high risk, `mcp_confirm`)
- dashapp must expose:
  - `tech_docker_info`
  - `tech_docker_containers(query)`
  - `tech_container_logs(name, tail)`
  - `tech_container_restart(name)`, with confirm and audit

**dashapp today:** missing. Gaps:

- Docker API client over a socket mounted only into the tech server (or a sidecar)
- restart allowlist: platform containers only
- log tail polling UI
- audit event to the Logs portal
- MCP

---

## 19. server-terminal: One-shot shell commands with suggestions

**Duncit sources (7):** `pages/server/TerminalPage.tsx`, `TerminalSuggestionRow.tsx`, `TerminalSuggestions/index.tsx`, `TerminalSuggestions/TerminalSuggestions.tsx`, `TerminalSuggestions/SuggestionsHeader.tsx`, `TerminalSuggestions/helpers.ts`, `terminal-commands.ts`.

**Server:** `server/src/modules/platform/tech/tech.service.ts` (`execCommand`; EXEC_TIMEOUT_MS 30000, EXEC_MAX_BUFFER), `tech.resolver.ts` (TECH_EXEC = SUPER_ADMIN).

- [ ] Terminal emulator: a welcome message, command input and transcript. Each command is a one-shot request (nothing interactive or streaming). Output is stdout, then stderr, then `[exit N]` when non-zero, or "(no output)" (`TerminalPage.tsx` `formatExecResult`).
- [ ] Suggestions sidebar (`TerminalSuggestions/*`, `TerminalSuggestionRow.tsx`):
  - search; "no matches" state
  - groups: Locations, Nginx, Docker, System, API (`terminal-commands.ts`)
  - each row: a label, what it does, the exact command, a Copy button ("Copied"), and a click to run with a spinner
- [ ] Every suggested command is read-only (`terminal-commands.ts`). Examples:
  - `ls` of the app, dist, backups and docker socket paths
  - nginx sites and logs through a read-only host-reader container
  - `docker ps`, `docker stats`, `docker images`, `docker system df`, server logs, networks
  - `df`, `free`, `uptime`, `ps`, `date`
  - health curl, node version, env names (not values), bundle size, backups size
- [ ] Server: every invocation is audited (`logs.server.warn` with user and command). 30s timeout, max buffer. It never rejects; errors come back as output.
- [ ] RBAC: SUPER_ADMIN only.

**MCP.**

- Duncit: `tech_tech_exec` (high risk, `mcp_confirm`).
- dashapp: decide whether to expose it at all. If exposed: `tech_exec(command)` restricted to platform staff, with confirm, an allowlist of read-only commands, and an audit event. Recommended: expose only `tech_run_suggested(commandId)`.

**dashapp today:** missing. Gaps:

- the exec endpoint (platform-staff only, audited, time-boxed)
- the command catalogue rewritten for dashapp's compose layout (`/opt/dashapp`)
- terminal UI component
- MCP policy

---

## 20. runtime-health: Errors and crashes per app, route and operation, with deploys

**Duncit sources (10):** `pages/runtime-health/index.tsx`, `queries.ts`, `SummaryTiles.tsx`, `TrendChart.tsx`, `AppsTable.tsx`, `RoutesTable.tsx`, `ApiFailuresTable.tsx`, `DeploymentsTable.tsx`, `RouteErrorsDialog.tsx`, `RuntimeTable.tsx`.

**Server:**

- `server/src/modules/platform/runtimeHealth/runtimeHealth.service.ts` (MAX_HOURS 720, hourly trend ≤ 48h, else daily; route samples top 20)
- `runtimeHealth.telemetry.ts` (error/warn/crash aggregation by source, page and operation; environment-scoped)
- `runtimeHealth.deployments.ts`, `runtimeDeployment.model.ts`
- `runtimeHealth.router.ts` (`POST /deployments`, `GET /deployments/latest` with the deploy token)
- `runtimeHealth.deployAuth.ts` (HMAC of JWT_SECRET)
- `runtimeHealth.validation.ts`
- `runtimeHealth.resolver.ts`, `runtimeHealth.schema.ts`

**Entity:** RuntimeDeployment: id, environment, release (git sha), services[], status STARTED / HEALTHY / FAILED / ROLLED_BACK, smokePassed, smokeSummary, rolledBack, startedAt, finishedAt, runUrl.

- [ ] Header controls (`index.tsx`, `queries.ts` WINDOWS):
  - window toggle: 1h / 24h / 7d / 30d, default 24h
  - Refresh
  - error alert with Retry, and a loading state
- [ ] SummaryTiles (`SummaryTiles.tsx`):
  - total errors
  - total crashes
  - running release in {environment} (short sha, or "unknown")
  - last deploy (status chip, when), or "No deploys"
- [ ] TrendChart: a stacked bar of errors and crashes per bucket, with an empty state (`TrendChart.tsx`).
- [ ] AppsTable: app, errors, crashes, warnings, version (latest release), last seen. Empty text (`AppsTable.tsx`, shared `RuntimeTable.tsx`).
- [ ] RoutesTable: app, page, errors, last error (message), last seen. **Clicking a row opens RouteErrorsDialog** (`RoutesTable.tsx`).
- [ ] RouteErrorsDialog: the latest 20 samples for one source and page. Each shows the name and message, when, version, URL and stack, with loading, error + retry, and empty states (`RouteErrorsDialog.tsx`, `runtimeHealthRouteErrors`).
- [ ] ApiFailuresTable: operation, failed requests, requests, error rate (%, one decimal) (`ApiFailuresTable.tsx`).
- [ ] DeploymentsTable (`DeploymentsTable.tsx`):
  - started, status chip (HEALTHY success / FAILED error / ROLLED_BACK warning / STARTED info)
  - release (short sha linking to the run)
  - smoke (passed / failed / not run, with the summary)
  - services
- [ ] Deploy report API: CI posts a report authenticated with `Bearer HMAC-SHA256('duncit-deploy-report-v1', JWT_SECRET)`. Body limit 16kb. Fields (`runtimeHealth.validation.ts`):

  | Field | Rule |
  |---|---|
  | run_id | 1–64 safe characters |
  | run_url | https, ≤ 500 |
  | release | 7–40 lowercase hex sha |
  | services[] | 1–40 lowercase/dash |
  | status | |
  | smoke_passed | |
  | smoke_summary | ≤ 2000 |
  | rolled_back | |
  | notes | ≤ 1000 |

  STARTED reopens a row; any other status closes it. FAILED or rolled back logs a warning (`runtimeHealth.router.ts`, `runtimeHealth.deployments.ts`).
- [ ] RBAC: SUPER_ADMIN, TECH_MANAGER.

**MCP.**

- Duncit:
  - `tech_runtime_health(hours)`, curated, with a prose verdict
  - `tech_runtime_error_details(source, page, hours)`, up to 20 samples
  - derived `tech_runtime_health_overview`, `tech_runtime_health_route_errors`
- dashapp must expose:
  - `tech_runtime_health(hours)`
  - `tech_runtime_route_errors(app, page, hours)`
  - `tech_deployments_list`

**dashapp today:**

- `portal.json` module `runtime-errors` (message, level, crash, app, page, operation, name, release, environment, occurredAt, stack) and module `releases`
- widgets `errors-by-level`, `errors-per-day`
- `server/src/runtime.rs` `overview`, `clamp_hours` (1–720)
- `GET runtime?hours=`
- `web/src/Operations.tsx` RuntimeHealth: window select, Stats for errors / crashes / warnings / reports, a CSS bar trend, a by-app table, failing routes and failing operations, and a "Released in this window" line

Gaps:

- route error drill-down dialog
- API failure error rate (needs request counts)
- running release and last deploy tiles
- deployments table with status / smoke / rollback / services / run link
- the CI deploy-report endpoint with token auth (wire it into `.github/workflows` deploys)
- stacked bar chart via SpecChart
- MCP tools

---

## 21. status-reports: Problems reported from the public status page

**Duncit sources (5):** `pages/status-reports-page/index.tsx`, `queries.ts`, `StatusReportsTable.tsx`, `StatusReportDetailDialog.tsx`, `StatusReportAttachments.tsx`.

**Server:** `server/src/modules/platform/statusReport/statusReport.service.ts`, `statusReport.model.ts`, `statusReport.images.ts` (MAX_REPORT_IMAGES 3), `statusReport.resolver.ts`, `statusReport.schema.ts`.

**Entity:** StatusReport.

| Field | Notes |
|---|---|
| service_key, service_name, service_url | the service's catalogue address at filing time |
| impact | CANNOT_ACCESS / ERRORS / SLOW / LOGIN / PAYMENT / OTHER |
| name, email | |
| page_url | |
| message | |
| image_urls | |
| staff_image_urls | |
| environment | |
| status | NEW / IN_PROGRESS / RESOLVED / CLOSED |
| ip, user_agent, user_id | |
| note | |
| created_at, updated_at | |

- [ ] Page intro explaining that reports come from people, beside the probes (`index.tsx`).
- [ ] Server-paged table (`StatusReportsTable.tsx`). Default sort: created_at desc. Search: name, email, service, message, page URL. Clicking a row opens the detail. Columns:

  | Column | Notes |
  |---|---|
  | When | |
  | Status | enum chip |
  | Impact | enum chip |
  | Service | "Unspecified service" fallback |
  | Website | `reportWebsite`: service_url, otherwise the origin of page_url, otherwise "Unknown website" |
  | Env | enum chip with ENV_COLOR |
  | Reporter | name + email |
  | Message | truncated |

- [ ] Detail dialog (`StatusReportDetailDialog.tsx`):
  - header chips: status, impact, service
  - fields: when, env, reporter, email, website, page address, signed-in account (or "not signed in"), IP address, browser
  - the message in monospace
- [ ] Edit form in the dialog: Status select, and Note (placeholder; server trims to 2000) → `updateStatusReport(report_id, status, note, staff_images)`. Toasts for saved and failed.
- [ ] Attachments (`StatusReportAttachments.tsx`):
  - the reporter's screenshots (thumbnails open in a new tab; "No screenshots")
  - team attachments: a multi-image uploader (`packages/media-picker` MediaListField, upload folder for status reports), capped at 10 on the server
- [ ] Delete with a confirm ("Delete this report", spam warning) → `deleteStatusReports([id])`. The server accepts many ids, so a bulk delete is possible.
- [ ] Public submit `submitStatusReport` (`statusReport.resolver.ts`, `statusReport.service.ts`):
  - no login, captcha required when anonymous
  - fields: service_key ≤ 60, impact (default OTHER), name required ≤ 120, email valid ≤ 160 (lowercased), page_url ≤ 500, message 10–4000
  - up to 3 images, uploaded best-effort (never blocks the report)
  - IP, user agent and user taken from the request, never from the body
- [ ] RBAC: SUPER_ADMIN, TECH_MANAGER for the table, update and delete.

**MCP.**

- Duncit (logs category): `logs_status_reports_table`, `logs_update_status_report`, `logs_delete_status_reports`, `logs_submit_status_report`; curated `tech_status_summary`, `tech_status_incidents`, `tech_status_history` (probe side).
- dashapp: the generic `list_records`, `get_record` and `update_record` over `status-reports` cover read and update today. Add a confirm-guarded `tech_status_reports_delete(ids[])` bulk delete.

**dashapp today:** `portal.json` module `status-reports`: summary, status [open, investigating, resolved, dismissed], severity, service, page, reportedBy, details, screenshots file, resolution. Generic ModuleSection.

Gaps:

- public submit route with captcha and rate limit (Extension `public_routes`; the engine has no captcha)
- impact enum
- reporter email
- IP / user agent / signed-in account captured server-side
- environment
- website derivation
- reporter vs team attachments
- detail dialog layout
- bulk delete

Align the status values (NEW / IN_PROGRESS / RESOLVED / CLOSED) or map them.

---

## Shared building blocks the port needs

I checked `core/platform/ui/src` (exports in `index.ts`) and `core/platform/engine/src` first. These already exist:

- Card, Stat, KeyValues, StatusChip, Empty, Problem, Loading
- FormDialog, Wizard
- TrendChart, SpecChart / ChartGrid
- LogView / CodeBlock
- FlowEditor (with `readOnly`)
- MonthCalendar, TreeEditor
- ModuleSection / RecordTable / RecordDialog (search, filters, deleted toggle, table/board)
- `uploadFile` with XHR progress
- engine: `seal.rs` (seal/open/mask), `files.rs` (GridFS, 25 MB cap), `mcp.rs` (generic record tools), `Extension` (routes, public_routes, init, on_event), `AppState::limiter`

These are missing:

| Kind | Name | Why |
|---|---|---|
| engine | Extension MCP tools hook (`Extension::tools()`) with a confirm flag and audit | Every action here is an extension route (backup run/restore, DNS writes, Cloudflare, portal mode, env tests, docker restart). `mcp.rs` only offers record CRUD and refuses extension-written modules. |
| engine | Job runner: scheduled ticks + long-running job documents with heartbeat, stale repair and single-flight lock | Backups (1-minute tick, catch-up), restore, data clone, OpenAI model sync (12h), server metric sampler (5 min), advice. |
| engine | Signed short-lived download links | Backup download (5-minute token), never via MCP. |
| engine | Large streamed upload/download outside GridFS's 25 MB cap | `.dbk.gz` archives can be GBs. |
| engine | Step-up verification grant (emailed OTP to the root admin, TTL grant bound to session + IP) | Environment credentials gate; also reusable for secret reveal. |
| engine | Captcha for public routes | Public status report submission (and any anonymous form). |
| engine | Host-read sidecar / Docker API client (read-only mounts for nginx, certbot or Caddy storage, docker socket, host /proc and df) | Port mapping, SSL certificates, server info, Docker, DB logs, terminal. |
| engine | Database admin reads (`serverStatus`, `dbStats`, `listDatabases`, `replSetGetStatus`, oplog, collection stats) and a dump/restore of portal databases | Database › Info, Backups, Data clone. |
| engine | Request metrics per day (requests, 5xx, latency p95, event-loop) | Server history and runtime-health API failure rates. |
| ui | DataTable for non-module rows: server/client paging, column chooser with hidden-by-default columns, enum filters, sort, search, row actions, bulk selection, CSV export, persisted per tableId | Custom sections now hand-roll MUI tables (`Domains.tsx`, `Operations.tsx`); Duncit uses DuncitTable everywhere. |
| ui | `useConfirm` dialog with destructive tone, item list and type-to-confirm | Restore (type the DB name), Sync all / Copy all (lists hosts), portal mode, data clone, delete. |
| ui | Global notify (toast) host | Only ModuleSection has a private Snackbar. |
| ui | URL-synced tabs and params (`useTabParam`, `useSearchParam`) | env section/category/app tabs, model kinds, Cloudflare tabs, port-map filters. |
| ui | SideDrawer (right panel, fixed width) | Env test drawer, portal assignment drawer (`LogView` has a private Drawer). |
| ui | SecretField (password with reveal, "leave blank to keep") and masked value display | Env entry form, data clone URI. |
| ui | JobProgress card + `usePolling` (status chip, counts, progress bar, per-item list, stop when done) | Backup, restore, data clone. |
| ui | Leave guard (`beforeunload` + in-app route block dialog) | Data clone and upload in progress. |
| ui | Card subtitle + action slot, and banner (AlertBanner with severity levels) | SectionCard pattern on every infra page (expiry, at-risk, in-sync banners). |
| ui | Terminal component (input, transcript, suggestion list with copy/run) | Server terminal. |
| ui | Live LogTail pane (polling, tail select, filter switch) | Docker logs dialog, Mongo logs card. |
| ui | TimeOfDayField (HH:mm picker) | Backup schedule. |
| ui | Workspace sidebar (searchable, grouped links with status icons and counts) | Environment workspace. |
| ui | Nested navigation groups in Shell | The Tech nav (Infrastructure › Server › Info/Docker/Terminal, etc.). |
| ui | Maintenance / portal-mode screen in PortalApp (fail-open public read) | Portal modes must block every portal and site. |

---

## Excluded

| Route / part | Reason |
|---|---|
| `/dns`, `/dns/records`, `/ssl`, `/server/data-clone` | Legacy URL aliases (MovedTo). dashapp has no old URLs to keep. |
| `/google-analytics` | "Moved" notice to Duncit's Analytics console; dashapp Tech never hosted GA (Analytics portal owns it). |
| `/msg91-otp/*` | "Moved" notice to Duncit's Communications console; dashapp Communications owns sign-in codes. |
| `/database/media-organizer` | "Moved" notice to Duncit's Uploads console (pet/club media organizer); dashapp has no Uploads console in Tech. |
| Simulator-only shell mode (SIMULATOR_USER role, `config/simulator-nav.ts`, AppShell branch) | Duncit app web simulator is Duncit-only (app-web-simulator part). |
| `setPortalAppFeatures` (chat_enabled / apps_enabled on portal modes) | Duncit member-app chat and apps switches, set from Duncit Admin. |
| Env categories AISENSY, SHIPROCKET, MONGODB/MCP_SERVER/GMAIL (Intel), APPLE_WALLET/GOOGLE_WALLET, KYC vendors, PRODUCT_DOMAINS, per-app Slack build channels, GOOGLE_PLAY/APP_STORE_CONNECT per-app fields, REMOTION/PIXABAY/JAMENDO | Duncit-only providers: WhatsApp via OpenWA/AiSensy, store shipping, Intel, pod tickets, partner KYC, Duncit product hosts, Duncit mobile builds, Reel Studio. |
| PORTAL_REGISTRY's ~41 Duncit consoles and sites (portal modes, portal mapping) | Replaced by `core/platform/catalog/apps.json` portals plus website and client. |
