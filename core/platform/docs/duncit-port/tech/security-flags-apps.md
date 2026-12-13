# Tech portal: security, flags and apps (Duncit parity checklist)

Part `security-flags-apps` of the Tech portal port. It covers these Duncit page folders: account-deletions,
feature-flags-page, package-updates, packages-docs, rate-limiting, security, speech, table-api-settings, app-builds,
mobile-apps, app-web-simulator and openwa. It also covers the unassigned `/authentication` page.

Other parts cover cloudflare, data-clone, database, domain, environment, ssl, server, runtime-health,
status-reports-page, portal-modes, moved and media-organizer.

Path shorthands used below:

- `tech/` means `duncit-all/portals/tech/src/`
- `srv/` means `duncit-all/server/src/`
- `dash/` means `dashapp.cloud/core/platform/portals/tech/`
- `eng/` means `dashapp.cloud/core/platform/engine/src/`
- `ui/` means `dashapp.cloud/core/platform/ui/src/`

Status is one of `missing`, `shallow` or `equivalent`. Each `- [ ]` line is one thing dashapp must do or show to
match Duncit. Backend is Rust (axum extension in `dash/server/src`). UI is React + MUI on `@dashapp/platform-ui`.

How Duncit names its MCP tools: Duncit builds one MCP tool per GraphQL query or mutation
(`srv/microservices/mcp/catalog/build.ts`). The name is `toolNameFor(category, field)` from `catalog/naming.ts`,
which gives `<category>_<snake_case operation>`. The category comes from `catalog/categories.ts`. The in-scope ones
are `rateLimitTypeDefs`, `packageUpdatesTypeDefs`, `portalSecurityTypeDefs` and `whisperTypeDefs` (all `tech`),
`settingsTypeDefs` (`platform`), `speechTypeDefs` (`ai`) and `accountDeletionTypeDefs` (`users`). The
`connector-shared.ts` `tech` set re-files the speech and account-deletion operations under Tech. Tools named in
`catalog/denylist.ts` are never exposed.

How dashapp exposes MCP today: `eng/mcp.rs` has only generic tools: `list_organizations`, `describe_portal`,
`list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`. Writes to a module
with `writes: "extension"` are refused. The `Extension` trait (`eng/extension.rs`) cannot add tools. So every
domain action below (toggle, import, decide, purge, lift, cancel, retry and so on) has no MCP tool today.

---

## 1. Feature flags (`feature-flags`): shallow

- Duncit route: `/feature-flags` (tabs `?tab=groups|all`).
- Duncit UI: `tech/pages/feature-flags-page/`, which holds:
  - FeatureFlagsPage.tsx, FlagGroupsView.tsx, FlagGroupCard.tsx, FlagChildRow.tsx
  - FeatureFlagsTable.tsx, FlagEditDialog.tsx, FlagImportExport.tsx
  - flag-groups.ts, flag-io.ts, useFlagActions.ts, queries.ts
  - feature-flag/feature-flag.form.ts, feature-flag/feature-flag.types.ts
- Duncit server: `srv/modules/platform/settings/`, which holds settings.service.ts, settings.schema.ts,
  settings.resolver.ts, settings.model.ts, featureFlag.hierarchy.ts, featureFlag.gate.ts, featureFlagGroups.ts and
  featureFlagKeys.ts.
- Size: 14 files, 7 components.
- dashapp today:
  - module `feature-flags` (writes: extension)
  - custom section `feature-flags` in `dash/web/src/FeatureFlags.tsx`
  - routes `GET/POST {t}/flags`, `PUT/DELETE {t}/flags/{id}`, `POST {t}/flags/{id}/toggle`,
    `GET {t}/flags/export`, `POST {t}/flags/import`, `POST {t}/flags/evaluate`, `GET {t}/expiry`
  - logic in `dash/server/src/flags.rs`
  - dashapp already goes further than Duncit on rollout %, environments, include/exclude emails and domains, owner,
    remove-by, and the "Check a person" evaluator.

### Screens

- [ ] Page header with a "New flag" button. An info alert carries the Export and Import actions
  (`FeatureFlagsPage.tsx`, `FlagImportExport.tsx`).
- [ ] Two tabs, "Groups" and "All flags", with the tab kept in the URL (`?tab=`, default `groups`)
  (`FeatureFlagsPage.tsx`, `@duncit/tabs` `useTabParam`).
- [ ] Groups view (`FlagGroupsView.tsx`, `flag-groups.ts`):
  - [ ] A search box matching key, name or description. A group shows if it or any child matches. When only
    children match, only those children show. Cards open by themselves while a search is active.
  - [ ] An accordion card per group (`FlagGroupCard.tsx`). The header has the group's on/off switch, which does not
    open or close the card, then the name, a key chip and a chip reading "{on}/{total} on".
  - [ ] A child row per flag (`FlagChildRow.tsx`): switch, name, key chip, a "Custom" chip when the flag is not a
    system flag, description and an edit icon. When the flag is on but its group is off, a warning reads
    "off because group {name} is off".
  - [ ] A paper titled "Other flags" lists flags with no group.
  - [ ] States: a loading spinner, an error alert with Retry, and a "No matches" text.
- [ ] All flags table (`FeatureFlagsTable.tsx`, tableId `tech-feature-flags`):
  - [ ] Default sort is key ascending. Search placeholder: "Search key, name or description". Empty text:
    "No feature flags yet. Click New Flag".
  - [ ] Columns:
    - Enabled: an inline switch, filterable as a boolean
    - On now: the effective state, not sortable or filterable
    - Key: bold
    - Group: the parent key
    - Name
    - Description
    - Type: a System or Custom chip
  - [ ] Row actions: Edit, and Delete. Delete is disabled for system flags, with the tooltip "System (locked)".
  - [ ] Server filters: enabled, is_system, key, parent_key, name, description.
- [ ] Edit and create dialog (`FlagEditDialog.tsx`, `feature-flag/feature-flag.form.ts`, `feature-flag.types.ts`):
  - [ ] Key: required on create and disabled on edit. Helper text "lowercase e.g. venue_booking". Must match the
    slug pattern, at most 60 characters.
  - [ ] Name: required, at most 120 characters.
  - [ ] Description: multiline, at most 500 characters.
  - [ ] Group: a select with "No group" plus every top-level flag except this one. It is locked, with a matching
    helper text, when the flag is a system flag or is itself a group.
  - [ ] Enabled switch.
  - [ ] An error alert. Save is disabled while saving or while key or name is empty. Snackbar toasts report the
    outcome.
- [ ] Delete asks for confirmation first (`useFlagActions.ts`).
- [ ] Export (`flag-io.ts`):
  - [ ] File body: `{ <org>_flag_export: 1, exported_at, flags: [{ key, name, description, enabled, parent_key }] }`.
  - [ ] File name: `<org>-feature-flags-YYYY-MM-DD.json`.
- [ ] Import (`flag-io.ts`, `FlagImportExport.tsx`):
  - [ ] Parse the file and reject it whole if anything in it is invalid.
  - [ ] A confirm dialog lists "key · On/Off" for every flag in the file.
  - [ ] The result toast reports created, updated and skipped. The list reloads afterwards.

### Server behaviour

- [ ] Keys are lowercased and unique. Creating a duplicate answers CONFLICT "Flag key exists"
  (`settings.service.ts`).
- [ ] Group rules (`featureFlag.hierarchy.ts` checkParentKey):
  - groups are one level deep
  - a flag cannot be its own group
  - the parent must exist and must itself be top-level
  - a flag that has children cannot be moved under a group
- [ ] System flags (`featureFlagGroups.ts`, `featureFlagKeys.ts`):
  - [ ] A system flag's group is fixed.
  - [ ] Deleting a system flag answers FORBIDDEN.
  - [ ] Deleting a group that still has children answers FAILED_PRECONDITION.
  - [ ] System flags and their group rows are seeded at boot, with group rows seeded ON. In dashapp each portal
    should declare its system flags in `portal.json`.
- [ ] `effective_enabled` is the flag's own switch AND its group's switch.
- [ ] Import matches on key. System flags keep their group. A missing `parent_key` leaves the group unchanged.
- [ ] The gate (`featureFlag.gate.ts`):
  - [ ] Results are cached for 30 seconds, and every write clears the cache.
  - [ ] A gated resolver refuses a disabled feature with `FEATURE_DISABLED`, or returns an empty list for list
    fields.
- [ ] `publicFeatureFlags` returns effective states to clients. This is the read path other apps use.
- [ ] Permissions: reads are open to admin-read roles; writes need a tech manager. dashapp maps this to org
  `canManage`.

### MCP

- [ ] Duncit tools (category `platform`, from `settings.schema.ts`):
  - `platform_feature_flags`, `platform_feature_flags_table`, `platform_feature_flag`, `platform_public_feature_flags`
  - `platform_create_feature_flag`, `platform_update_feature_flag`, `platform_set_feature_flag`,
    `platform_delete_feature_flag`, `platform_import_feature_flags`
- [ ] dashapp must expose:
  - `tech_flags_list` (with effective state; search and filters), `tech_flag_get`
  - `tech_flag_create`, `tech_flag_update`, `tech_flag_toggle`, `tech_flag_delete` (refuses system flags)
  - `tech_flags_export`, `tech_flags_import` (preview first, then apply)
  - `tech_flags_evaluate`, `tech_flags_expiring`

### Gaps (dashapp today)

- [ ] No Groups/All tabs, no accordion group cards with a group switch, and no "{on}/{total} on" count. Today
  `FeatureFlags.tsx` shows one ordered table with indentation.
- [ ] No search, server filters or sort on the flags list. No Type (System/Custom) column.
- [ ] No system-flag concept at all: no `isSystem` field, no locked group, no delete refusal, and no seeding from
  `portal.json`.
- [ ] Delete runs with no confirmation (`remove()` in `FeatureFlags.tsx`). Import applies with no preview dialog.
- [ ] No "off because group X is off" warning on a child row.
- [ ] Other portals cannot read flags, because nothing outside tech reads `feature-flags`. There is no gate, no
  public effective-flags read, and no `FEATURE_DISABLED` refusal in the engine.
- [ ] No MCP domain tools. The module is extension-written, so generic MCP writes are refused.

---

## 2. Rate limiting: rules, systems and stats (`rate-limit-rules`): shallow

- Duncit routes:
  - `/rate-limiting`, which redirects to `/rate-limiting/systems`
  - `/rate-limiting/systems`
  - `/rate-limiting/rules`
- Duncit UI: `tech/pages/rate-limiting/`, which holds:
  - StatsStrip.tsx, labels.ts, queries.ts
  - systems/index.tsx, systems/SystemsTable.tsx
  - rules/index.tsx, rules/RulesTable.tsx, rules/RuleDialog.tsx
  - rules/rate-limit-rule/: rate-limit-rule.form.tsx, rate-limit-rule.types.ts, ScopeSection.tsx,
    AllowanceSection.tsx, ResponseSection.tsx, EnumSelect.tsx, index.ts
- Duncit server: `srv/modules/platform/rateLimit/`, which holds rateLimit.schema.ts, rateLimit.resolver.ts,
  rateLimit.service.ts, rateLimit.model.ts, rateLimit.types.ts, rateLimit.match.ts and rateLimit.seed.ts.
- Size: about 13 of the folder's 20 files (11 components).
- dashapp today:
  - module `rate-limit-rules` (writes: extension)
  - custom sections `rate-limits` (`RateLimits.tsx`: Rules card, RuleDialog, Tester, Simulator) and
    `rate-limit-systems` (`Systems`)
  - routes `POST {t}/rate-limits/rules`, `PUT {t}/rate-limits/rules/{id}`, `POST {t}/rate-limits/test`,
    `POST {t}/rate-limits/simulate`, `GET {t}/rate-limits/systems`
  - logic in `dash/server/src/ratelimit.rs` (1318 lines: matching, keys, algorithms, simulate, decide, check_rule,
    systems)

### Screens

- [ ] Stats strip (`StatsStrip.tsx`, polls every 30 s), shown on Systems and Blocked:
  - [ ] KPI "Refused in 24h": ENFORCE events.
  - [ ] KPI "Recorded in 24h": MONITOR events.
  - [ ] KPI "Counter store": MEMORY shows a "per process" warning; REDIS (shared) does not.
  - [ ] Chips for the top 5 rules and the top 5 systems by event count over the last 24h.
- [ ] Systems page (`systems/SystemsTable.tsx`):
  - [ ] An info alert counting the "ungoverned" systems.
  - [ ] The table is fetched client-side, with default sort requests descending.
  - [ ] Columns:
    - System: label and app
    - Surface: enum
    - Requests
    - Blocked: red when above 0
    - Rules: a count chip, or "Ungoverned" in warning colour
    - Last seen
- [ ] Rules page (`rules/RulesTable.tsx`, tableId `tech-rate-limit-rules`):
  - [ ] Default sort is priority ascending. A "New rule" button.
  - [ ] Columns:
    - Enabled: an inline switch
    - Priority
    - Name, with the description under it
    - Scope: surface / app · channel, filterable by surface
    - Allowance: "limit / Ns" with keyBy · algorithm
    - Mode: an ENFORCE chip (error, filled) or a MONITOR chip (warning, outlined)
    - Hits
    - Blocked
    - Last breach
    - Actions: Edit, and Delete with confirmation
  - [ ] A row action "Reset counters" (`resetRateLimitRuleCounters`).
- [ ] Rule dialog (`rules/RuleDialog.tsx`, size md) with sectioned form (`rate-limit-rule.form.tsx`,
  `rate-limit-rule.types.ts`):
  - [ ] Base: name (3 to 80), description (at most 400), enabled.
  - [ ] Scope (`ScopeSection.tsx`):
    - [ ] Surface.
    - [ ] App: choices come from the systems list, and `*` means all. Required, at most 40.
    - [ ] Channel and audience.
    - [ ] `operation_type` and operations show only when the channel is GRAPHQL or ALL.
    - [ ] Paths and methods show only when the channel is not GRAPHQL.
    - [ ] Lists are comma separated (at most 600). Methods are uppercased.
  - [ ] Allowance (`AllowanceSection.tsx`):
    - [ ] keyBy and algorithm.
    - [ ] Limit 1 to 1,000,000. Window 1 to 86400 s.
    - [ ] Burst shows only for TOKEN_BUCKET and must be 0 otherwise.
    - [ ] Block seconds 0 to 86400.
  - [ ] Response (`ResponseSection.tsx`):
    - [ ] Mode and priority (0 to 10000).
    - [ ] Exempt roles: a multi-select of the org's roles.
    - [ ] Exempt IPs, message (at most 300), notify-team switch.
  - [ ] Defaults: MONITOR, priority 100, ALL / `*`, key IP, SLIDING_WINDOW, 100 per 60 s, enabled.
  - [ ] Option lists come from the server (`rateLimitOptions`).

### Server behaviour

- [ ] A rule matches (`rateLimit.match.ts`) on surface, app glob, channel, audience, operation or type, and path or
  method. Exempt roles and exempt IPs are skipped.
- [ ] `rule_count` per system counts enabled rules whose surface is ALL or the same, and whose app is `*` or the
  same.
- [ ] Each rule keeps counters: `hit_count`, `blocked_count`, `last_hit_at`, `last_blocked_at` (`rateLimit.model.ts`).
- [ ] Systems are tracked from real traffic (RateLimitSystem: surface, app, label, requests, blocked,
  last_seen_at). Today dashapp derives systems from rules and blocks only.
- [ ] Default rules are seeded (`rateLimit.seed.ts`). Generic ones to keep: a global ceiling, anonymous traffic,
  sign-in, MCP reads and writes, a mutation ceiling, uploads, public API keys and sockets. Duncit product rule
  names are dropped.
- [ ] Permissions: managing is for tech managers. Events and options can also be read by a logs-reader role.

### MCP

- [ ] Duncit tools (category `tech`, from `rateLimit.schema.ts`):
  - `tech_rate_limit_rules`, `tech_rate_limit_rules_table`, `tech_rate_limit_rule`, `tech_rate_limit_systems`
  - `tech_rate_limit_stats`, `tech_rate_limit_options`
  - `tech_create_rate_limit_rule`, `tech_update_rate_limit_rule`, `tech_set_rate_limit_rule_enabled`,
    `tech_delete_rate_limit_rule`, `tech_reset_rate_limit_rule_counters`
- [ ] dashapp must expose:
  - `tech_rate_limit_rules_list`, `tech_rate_limit_rule_get`, `tech_rate_limit_rule_create`,
    `tech_rate_limit_rule_update`
  - `tech_rate_limit_rule_set_enabled`, `tech_rate_limit_rule_delete`, `tech_rate_limit_rule_reset_counters`
  - `tech_rate_limit_systems`, `tech_rate_limit_stats`, `tech_rate_limit_options`
  - `tech_rate_limit_test`, `tech_rate_limit_simulate`

### Gaps (dashapp today)

- [ ] No route to delete a rule. `routes.rs` only has POST and PUT for rules, and the UI has no Delete.
- [ ] No inline enabled switch, and no set-enabled route.
- [ ] No per-rule counters (hits, blocked, last breach) and no reset-counters action.
- [ ] No stats strip: no 24h refused or recorded counts, no counter-store indicator, no top rules or top systems.
- [ ] No search, sort or filter on the rules table. No "ungoverned" alert on Systems. No Requests or Last seen from
  real traffic.
- [ ] The Rule dialog does not hide fields by channel or algorithm, and does not offer apps from the systems list.
- [ ] No seeded default rules.
- [ ] No MCP domain tools.

---

## 3. Rate limiting: enforcement, blocked events and settings (`rate-limit-enforcement`): shallow

- Duncit routes: `/rate-limiting/blocked`, `/rate-limiting/settings`.
- Duncit UI: `tech/pages/rate-limiting/`, which holds:
  - blocked/index.tsx, blocked/BlockedTable.tsx
  - settings/index.tsx, settings/rate-limit-settings.form.tsx, settings/rate-limit-settings.types.ts
  - StatsStrip.tsx (shared with group 2)
- Duncit server: `srv/modules/platform/rateLimit/`, which holds rateLimit.enforcer.ts, rateLimit.guard.ts,
  rateLimit.store.ts, rateLimit.scheduler.ts and rateLimit.service.ts.
- Size: about 7 files (4 components).
- dashapp today:
  - module `blocked-clients` with custom section `blocked-clients` (`BlockedClients` with a Lift button)
  - route `POST {t}/blocked/{id}/lift`
  - Settings tab "Rate limiting" (`Settings.tsx` RateLimitForm) through `PUT {t}/settings/rate-limits`
  - `eng/ratelimit.rs` is only a fixed per-IP, per-org, in-memory limiter for public routes. It does not read tech
    rules.

### Screens

- [ ] Blocked page (`blocked/BlockedTable.tsx`), an event table with default sort `created_at` descending:
  - [ ] Columns:
    - When
    - Mode
    - Rule
    - Who: `limit_key`, with the user's email or the IP
    - System
    - What: the operation, or method + path
    - Over by: count / limit
    - Retry after
  - [ ] Search across rule_name, limit_key, operation, path, ip and user_email.
  - [ ] A "Clear events" button with a destructive confirmation (`clearRateLimitEvents`). It reports how many
    events were removed.
  - [ ] The stats strip from group 2.
- [ ] Settings page (`settings/rate-limit-settings.form.tsx`):
  - [ ] An alert when rate limiting is off, and another when the store is MEMORY.
  - [ ] Switches:
    - enabled (the master switch)
    - monitor_only
    - send_headers
    - log_blocks
    - notify (Slack)
  - [ ] Fields:
    - default_message (5 to 300)
    - exempt_roles (multi-select, default SUPER_ADMIN or the org owner)
    - event_retention_days (1 to 90, default 7)
    - allow_ips and block_ips (at most 2000)
  - [ ] A separate "Reset counters" card with a confirmation (`resetRateLimitCounters`).
  - [ ] A "Last updated" caption.
  - [ ] The settings read also returns rule_count, active_rule_count, event_count and store.

### Server behaviour

- [ ] An enforcer middleware (`rateLimit.guard.ts`, `rateLimit.enforcer.ts`) runs on every API, GraphQL/MCP and
  socket request:
  - [ ] Allow-listed IPs pass. Block-listed IPs are refused.
  - [ ] Rules are evaluated in priority order.
  - [ ] `monitor_only` forces MONITOR mode.
  - [ ] A cool-off block lasts `block_seconds`.
  - [ ] The response is 429 with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` and
    `Retry-After`. Retry-After is the block seconds or the window reset.
- [ ] Counter store (`rateLimit.store.ts`): REDIS when it is configured, otherwise per-process MEMORY. Functions:
  consume, blockedFor, block, resetAll. dashapp should use a store shared by all portal containers.
- [ ] On a breach:
  - [ ] Record a RateLimitEvent with rule_id, rule_name, mode, surface, app, channel, operation, path, method,
    limit_key, key_by, ip, user_id, user_email, device_id, user_agent, count, limit and retry_after.
  - [ ] Bump the rule's and the system's counters.
  - [ ] Write a log line when `log_blocks` is on.
  - [ ] Post to Slack or the team when notify is on, with the text "Rate limit hit — rule refused key on
    surface/app at where (limit N/Ws)".
- [ ] A daily cleanup job (`rateLimit.scheduler.ts`, first run after 90 s) deletes events older than
  `event_retention_days`.
- [ ] Settings defaults:
  - enabled
  - message "Too many requests…"
  - headers on, logging on
  - exempt SUPER_ADMIN

### MCP

- [ ] Duncit tools:
  - `tech_rate_limit_settings`, `tech_rate_limit_events_table`
  - `tech_update_rate_limit_settings`, `tech_reset_rate_limit_counters`, `tech_clear_rate_limit_events`
  - The MCP pipeline itself is rate limited as surface API, app `mcp-tools` (`execute/pipeline.ts`).
- [ ] dashapp must expose:
  - `tech_rate_limit_settings_get`, `tech_rate_limit_settings_update`
  - `tech_rate_limit_events_list`, `tech_rate_limit_events_clear`, `tech_rate_limit_counters_reset`
  - `tech_blocked_clients_list`, `tech_blocked_client_lift`

### Gaps (dashapp today)

- [ ] Rules are never enforced on real traffic. There is no engine middleware reading the org's
  `rate-limit-rules`, no 429 with headers, and no shared counter store.
- [ ] No event log module (rate-limit events) and no Blocked events table with Who/What/Over by/Retry after. Today
  only `blocked-clients` rows with Lift exist.
- [ ] Settings lack send_headers, log_blocks, notify, event_retention_days and the store alerts.
- [ ] No reset-all-counters, clear-events or retention cleanup job.
- [ ] No Slack or team notification on breach.
- [ ] MCP calls themselves are not rate limited per surface or app.
- [ ] No MCP domain tools.

---

## 4. Account deletions (`account-deletions`): shallow

- Duncit route: `/account-deletions`.
- Duncit UI: `tech/pages/account-deletions/`, which holds:
  - index.tsx, AccountDeletionsTable.tsx
  - AccountDeletionDetailDialog/: AccountDeletionDetailDialog.tsx, RequestSummary.tsx, PurgeLog.tsx, index.tsx
  - TraceList.tsx, PurgeAllDialog.tsx, PurgeProgressList.tsx, RejectDialog.tsx, DeletionSettingsDialog.tsx
  - useDeletionDetail.ts, status.ts, queries.ts
- Duncit server: `srv/modules/access/accountDeletion/`, which holds:
  - accountDeletion.service.ts, .trace.ts, .purge.ts, .retention.ts
  - .scheduler.ts, .cron.ts, .lock.ts
  - .notify.ts, .model.ts, .schema.ts, .resolver.ts, .validator.ts
- Size: 14 files, 11 components.
- dashapp today:
  - module `deletion-requests` (writes: extension)
  - custom section `deletion-requests` (`Security.tsx` AccountDeletions):
    - stats Waiting, Due now, Retention
    - a table with Person, Requested, Deletes on, Left, Status
    - a "Record a request" dialog
    - "Mark deleted" with a free-text purge log, and Reject with a note
  - routes `GET/POST {t}/deletions`, `POST {t}/deletions/{id}/complete`, `POST {t}/deletions/{id}/reject`
  - `deletions.rs` (scheduled_for, days_remaining, check_request, check_note)
  - Settings tab "Account deletions" (retention days)

### Screens

- [ ] Page header with a "Settings" button that opens `DeletionSettingsDialog`.
- [ ] Requests table (`AccountDeletionsTable.tsx`, tableId `tech-account-deletions`):
  - [ ] Default sort `requested_at` ascending. A search placeholder and an empty text. Clicking a row opens the
    detail dialog.
  - [ ] Columns:
    - Reference: `request_id`, monospace
    - Status: enum chip; PENDING warning, COMPLETED success, CANCELLED info, REJECTED error
    - Member: `snapshot_name`
    - Contact: phone or email
    - Asked from: channel enum
    - Requested: date
    - Scheduled: date
    - Time left: `days_remaining`. Not filterable. "Due now" at 0, error colour at 0 or below, warning at 3 or
      below, "—" when null.
    - Reason: shows "No reason" when empty
  - [ ] Server table config:
    - search: request_id, snapshot_name, snapshot_email, snapshot_phone, reason
    - sort on `days_remaining` sorts by `scheduled_delete_at`
    - filters: status, surface, requested_at, snapshot_email, request_id, snapshot_name, scheduled_delete_at,
      reason
- [ ] Detail dialog (`AccountDeletionDetailDialog.tsx`, maxWidth md, title "Request {code}"):
  - [ ] `RequestSummary.tsx`:
    - status chip and channel chip
    - requested time
    - a due chip "Due on {date} / {n} days", in warning colour at 3 days or fewer
    - name, email · phone, reason
  - [ ] Trace section:
    - [ ] An intro text, then an alert: "account present" (info) or "removed" (success).
    - [ ] `TraceList.tsx`: a table, max height 360, sticky header. Columns: collection (module) with a model chip,
      field (monospace), effect chip, records count, and a per-row button.
    - [ ] Effect chips: DELETE_DOCUMENTS shows error "Delete". REMOVE_FROM_DOCUMENTS shows "Remove".
      REDACT_RECORDS shows info "Redact" with a shield icon and the retention reason as tooltip.
    - [ ] The per-row "Delete"/"Redact" button is enabled only while PENDING and nothing is busy. It asks through
      ConfirmDialog: "Delete {collection} / {count}".
    - [ ] Empty text when nothing references the person.
  - [ ] `PurgeLog.tsx`: lines of "removed N from collection.field".
  - [ ] Actions: Close; Reject (only while PENDING); "Delete all" (contained, error colour, only while PENDING).
- [ ] Purge-all dialog (`PurgeAllDialog.tsx`):
  - [ ] Confirm by typing the request reference, matched case-insensitively.
  - [ ] Once confirmed, it switches to `PurgeProgressList.tsx`:
    - steps are PENDING, RUNNING (with a spinner), DONE or FAILED
    - a "{done}/{total}" progress line
    - each step shows its expected count, then the removed or redacted count when done
    - the final step removes the account
  - [ ] The client drives the run: a purge per group, then a purge of the whole account.
  - [ ] The dialog stays open on success. Closing it then also closes the detail dialog.
- [ ] Reject dialog (`RejectDialog.tsx`): a required note (multiline, at least 3 rows).
- [ ] Settings dialog (`DeletionSettingsDialog.tsx`):
  - [ ] `retention_days` is a whole number from 1 to 365 (zod).
  - [ ] An info alert says the change applies only to requests made after it.

### Server behaviour

- [ ] Request id format: `<ORG>-ADR-XXXXXX` (Duncit uses `DUN-ADR-`).
- [ ] At request time, snapshot the person's identity (name, email, phone).
- [ ] `scheduled_delete_at = requested_at + retention_days`, default 30.
- [ ] `days_remaining` is floored, never below 0, and null unless the request is PENDING.
- [ ] Submitting seals the account (`accountDeletion.lock.ts`):
  - [ ] Its tokens are refused, and a session-revoked event is sent.
  - [ ] Asking twice returns the existing request.
  - [ ] Reject or cancel unseals it.
- [ ] Only PENDING requests can be acted on (`assertActionable`).
- [ ] Trace discovery (`accountDeletion.trace.ts`):
  - [ ] Walk every schema for fields that reference a person, plus `*_user_id` string fields.
  - [ ] Skip the deletion models themselves.
  - [ ] Count matches concurrently.
  - [ ] In dashapp this has to run across portals: owner, email and member-ref fields per module, through an event
    round-trip.
- [ ] Purge plan (`accountDeletion.purge.ts`):
  - [ ] An array or subdocument path becomes REMOVE_FROM_DOCUMENTS (`$pull`).
  - [ ] A scalar field becomes DELETE_DOCUMENTS.
  - [ ] Retained models become REDACT_RECORDS, using the RETAINED_MODELS map of model to reason: payments, wallet
    or ledger, expenses, change logs, security logs. The name is replaced with "Deleted user".
  - [ ] In dashapp, a `retain` policy per module in `portal.json` would play the RETAINED_MODELS role.
- [ ] `purgeGroup` re-counts on the server, runs in a transaction, and pushes a line to the purge log.
- [ ] `purgeAll` runs in one transaction: every reference in order, then delete the person, then set COMPLETED
  with reviewed_by and reviewed_at.
- [ ] Emails (`accountDeletion.notify.ts`), transactional and best effort, sent to the snapshot email with a
  `contact_url`:
  - `account-deletion-requested`, including `delete_on`
  - `account-deletion-rejected`, including the note
  - `account-deletion-completed`
- [ ] Scheduler (`accountDeletion.scheduler.ts`, `accountDeletion.cron.ts`):
  - [ ] A 1-minute tick, first run after 2 minutes. `runIfDue` claims the run atomically, and each request is
    claimed through `purge_started_at`.
  - [ ] Requests are taken oldest first, up to `cron_batch_size` (default 25, range 1 to 500).
  - [ ] Defaults: `cron_enabled` false; DAILY or WEEKLY; `cron_time_of_day` 03:00 (HH:mm); `cron_weekday` 0 to 6.
  - [ ] Each run is recorded as an AccountDeletionRun: trigger SCHEDULED or MANUAL; status RUNNING, SUCCEEDED or
    FAILED; eligible, purged and failed counts; per-request results.
  - [ ] Duncit edits the cron in its Admin console. Here it belongs in Settings › Account deletions, with a "Run
    now" button and a runs table.
- [ ] A boot backfill stamps `scheduled_delete_at` on older rows.
- [ ] Member self-service:
  - `submitAccountDeletionRequest`: a 6-digit email OTP, a reason of at most 1000, the channel
  - `myAccountDeletionRequest`
  - `cancelMyAccountDeletionRequest`
  - In dashapp these belong on the super-admin account page or a public website form.
- [ ] Permissions:
  - read, reject and settings: tech managers
  - purge: tech exec (managers)
  - cron and run-now: owner or super-admin only

### MCP

- [ ] Duncit tools (filed under Tech in `connector-shared.ts`):
  - `users_account_deletion_requests_table`, `users_account_deletion_request`, `users_account_deletion_settings`
  - `users_reject_account_deletion_request`, `users_update_account_deletion_settings`
  - `users_purge_account_trace`, `users_purge_account_completely`
  - Admin: `account_deletion_cron_settings`, `account_deletion_due_count`, `account_deletion_runs`,
    `update_account_deletion_cron`, `run_account_deletion_purge_now`
- [ ] dashapp must expose:
  - `tech_deletions_list`, `tech_deletion_get` (with trace and purge log), `tech_deletion_create`
  - `tech_deletion_reject`, `tech_deletion_purge_group`, `tech_deletion_purge_all` (needs confirm)
  - `tech_deletion_settings_get`, `tech_deletion_settings_update`
  - `tech_deletion_runs`, `tech_deletion_run_now`

### Gaps (dashapp today)

- [ ] No trace or purge: there is no discovery of where a person appears across portals and modules, no
  Delete/Remove/Redact plan, and no per-group purge. "Mark deleted" only stores a free-text log.
- [ ] No detail dialog: no RequestSummary, TraceList, PurgeLog, type-to-confirm purge-all or progress list.
- [ ] No request reference code, no identity snapshot fields (phone), and no member self-service with OTP.
- [ ] No account sealing or session revoke while pending (the super-admin SSO is not told).
- [ ] No emails (requested, rejected, completed).
- [ ] No scheduler, cron settings, runs history or run-now.
- [ ] No server search, sort or filters. The list is fetched whole and sorted in memory.
- [ ] No MCP domain tools.

---

## 5. Login verifications and verification requests (`login-verifications`): shallow (the capture side is missing)

- Duncit routes: `/security/login-verifications`, `/security/verification-requests`.
- Duncit UI: `tech/pages/security/`, which holds:
  - EmployeeChip.tsx, Facts.tsx, labels.ts
  - login-verifications/: index.tsx, LoginVerificationsTable.tsx, columns.tsx, LoginVerificationDrawer.tsx,
    detailError.ts, queries.ts
  - login-verifications/detail/: index.tsx, WhoSection.tsx, WhenSection.tsx, WhereSection.tsx, DeviceSection.tsx,
    ConsentSection.tsx, ExceptionSection.tsx, AccessHistorySection.tsx
  - verification-requests/: index.tsx, VerificationRequestsTable.tsx, columns.tsx, DecisionDialog.tsx,
    useDecideRequest.ts, queries.ts, decision/decision.form.tsx, decision/decision.types.ts, decision/index.ts
- Duncit server: `srv/modules/portals/portalSecurity/`, which holds:
  - portalSecurity.service.ts, .review.ts, .policy.ts, .crypto.ts
  - .claims.ts, .signInClaim.ts, .employee.ts
  - .model.ts, .constants.ts, .schema.ts, .resolver.ts, .validator.ts
- Size: 26 files, 19 components.
- dashapp today:
  - module `login-verifications` (writes: extension), with fields email, name, method, outcome, ip, location,
    device, attemptedAt, locationError, exceptionReason, exceptionStatus, decidedBy, decidedAt, decisionNote
  - custom section `login-verifications` (`Security.tsx` VerificationRequests with Approve/Reject and a DecideDialog
    note)
  - routes `GET {t}/verifications`, `POST {t}/verifications/{id}/decide` (decided once, never by the requester)
  - Nothing in dashapp writes verification rows: the super-admin SSO sign-in has no location or consent check.

### Screens

- [ ] Login verifications table (`LoginVerificationsTable.tsx`, `columns.tsx`), default sort `created_at`
  descending:
  - [ ] Columns:
    - Time
    - Person: name and email, not filterable
    - Employee: a boolean chip plus job title (`EmployeeChip.tsx`)
    - Roles: a chip list
    - Portal
    - Result: VERIFIED success, EXCEPTION_APPROVED warning, LOCATION_DENIED error
    - Method: GPS or ADMIN_EXCEPTION
    - IP: masked
    - Place: city, region, country
    - Location: yes or no
    - Device: browser · os
  - [ ] Filters: portal_key, result, method, is_employee, has_location, ip_country, created_at.
  - [ ] Server search: name, email, portal, geo and employee title. An exact IP is searched through its keyed hash.
- [ ] Detail drawer (`LoginVerificationDrawer.tsx`, right side, max width sm):
  - [ ] Opening it is a no-cache read that writes a VIEW access entry.
  - [ ] Sections (`detail/*`):
    - [ ] Who: name, email, roles, HR status at sign-in and today, seat at sign-in and today, department,
      employment type.
    - [ ] When: signed in, verified, timezone, and the person's last 10 other verifications.
    - [ ] Where: full IP, an approximate-place note, and a map (lat, lng, accuracy circle), or the reason there is
      no location.
    - [ ] Device: browser, os, device type, platform, language, device id, user agent.
    - [ ] Consent: 4 checks (authorized person, credentials not shared, policies acknowledged, location consent),
      plus the policy version and the notice version.
    - [ ] Exception: status, decided by, decided at, reason, note.
    - [ ] Access history: actor, action (VIEW or LIST), time; the last 20.
  - [ ] Error states for FORBIDDEN and NOT_FOUND (`detailError.ts`).
- [ ] Verification requests table (`VerificationRequestsTable.tsx`, `columns.tsx`):
  - [ ] Columns:
    - Requested
    - Person
    - Portal
    - Reason
    - Status: PENDING warning, APPROVED success, REJECTED error, USED info, EXPIRED default
    - Location problem: PERMISSION_DENIED, POSITION_UNAVAILABLE, TIMEOUT or UNSUPPORTED
    - Decided: time and "by"
    - Note
  - [ ] The row menu offers Approve and Reject only while PENDING.
- [ ] Decision dialog (`DecisionDialog.tsx`, `decision/decision.form.tsx`): a hint alert, the request's facts
  (`Facts.tsx`), an optional note (at most 300), and Submit. Refusal messages for CONFLICT (already decided),
  FORBIDDEN (own request) and NOT_FOUND.

### Server behaviour

- [ ] Sign-in challenge (`portalSecurity.service.ts`, `.policy.ts`, `.signInClaim.ts`, `.claims.ts`):
  - [ ] Every staff portal sign-in shows the notice and collects the 4 consents.
  - [ ] It asks the browser for GPS (accuracy in metres).
  - [ ] It reads IP, geo and device on the server.
  - [ ] It issues a sign-in claim only after VERIFIED or EXCEPTION_APPROVED.
  - [ ] Notice version: `PORTAL_SECURITY_NOTICE_VERSION` plus a digest of the notice.
- [ ] Exceptions:
  - [ ] When location fails, the person asks for an alternative with a reason of 10 to 500 characters and the
    location error code.
  - [ ] An approved exception is valid for 24 hours, then becomes USED or EXPIRED.
  - [ ] Statuses: PENDING, APPROVED, REJECTED, USED, EXPIRED.
  - [ ] A decision is atomic on `status: PENDING`. Nobody decides their own request.
- [ ] Privacy (`portalSecurity.crypto.ts`):
  - [ ] IP and coordinates are sealed with AES-256-GCM.
  - [ ] The IP is also stored as a keyed hash for exact search, and shown masked in lists.
- [ ] Access log: every LIST (with a query summary) and every VIEW writes a PortalSecurityAccessLog row.
- [ ] Retention by TTL: verifications and exceptions 180 days, access log 365 days.
- [ ] Employee context comes from HR (`portalSecurity.employee.ts`): HR status, seat, department and employment
  type, both at sign-in and today.
- [ ] The access log and exceptions are redacted, not deleted, during account purges (RETAINED_MODELS).
- [ ] Review roles: tech managers.

### MCP

- [ ] Duncit tools (category `tech`):
  - `tech_portal_security_logs_table`, `tech_portal_security_exceptions_table`
  - `catalog/denylist.ts` blocks `portalSecurityLog` (it returns IP and GPS), `decidePortalSecurityException` (a
    human decision), and the sign-in screen operations.
- [ ] dashapp must expose:
  - `tech_login_verifications_list` (masked IP, no coordinates)
  - `tech_verification_requests_list`
  - No MCP tool for detail or decide (keep Duncit's denylist rule). Document this in `describe_portal`.

### Gaps (dashapp today)

- [ ] No capture: the super-admin SSO sign-in has no notice, consent checks, GPS, server geo-IP, device parsing,
  claim, or 24 h exception flow. Nothing creates `login-verifications` rows. This needs an event from super-admin
  to tech, or the record kept in super-admin.
- [ ] One table mixes verifications and exception requests. Duncit has two pages, and the verification list with
  employee, roles, portal, result, method, place, location and device columns is missing.
- [ ] No detail drawer with the 7 sections, no map, and no access history.
- [ ] No sealed IP, keyed-hash search or masked display. No access log for LIST and VIEW.
- [ ] No TTL retention (180 / 365 days).
- [ ] No filters or search. No USED or EXPIRED statuses. No location-problem codes.

---

## 6. Authentication (sign-in token lifetime) (`authentication`): shallow

The `/authentication` route is not assigned to any other part, so it is ported here.

- Duncit route: `/authentication`.
- Duncit UI: `tech/pages/AuthenticationPage.tsx`, `tech/pages/JwtExpirySection.tsx`.
- Duncit server: `srv/modules/platform/settings/settings.service.ts` (`appSettings` `jwt_expires_in`,
  `jwt_no_expiry`; `updateAppSettings`).
- Size: 2 files, 2 components.
- dashapp today:
  - Settings tab "Sign-in tokens" (`Settings.tsx` AuthForm, `PUT {t}/settings/authentication`, defaults
    `jwtExpiresIn: "7d"`, `jwtNoExpiry: false`)
  - The stored value is read by nothing: the SSO session stays a fixed 12 hours.

### Screens

- [ ] A "Tokens never expire" switch with the warning "Not recommended for production".
- [ ] Duration: a number, at least 1, disabled when never-expire is on.
- [ ] Unit: a select of Minutes, Hours or Days (m/h/d). Default 7d.
- [ ] Save is enabled only when the form is dirty. Toast on save: "JWT settings saved". "Updated at" caption.

### Server behaviour

- [ ] The JWT signer reads the org's or platform's expiry on every issue (Duncit: the `jwt_expires_in` setting).

### MCP

- [ ] Duncit tools: `platform_app_settings`, `platform_update_app_settings`.
- [ ] dashapp must expose `tech_settings_get` and `tech_settings_update` (section `authentication`).

### Gaps (dashapp today)

- [ ] The super-admin SSO issuer ignores `jwtExpiresIn` and `jwtNoExpiry`. It needs an event or setting read so
  the session length follows the setting.
- [ ] No "updated at" caption, and no dirty-only save.

---

## 7. Package updates (`package-updates`): shallow

- Duncit route: `/package-updates`.
- Duncit UI: `tech/pages/package-updates/`, which holds index.tsx, ReportSummary.tsx, PackagesTable.tsx,
  DependenciesTable.tsx, PackageDepsDialog.tsx, UpdateTypeChip.tsx and queries.ts.
- Duncit server: `srv/modules/platform/packageUpdates/`, which holds packageUpdates.service.ts,
  packageUpdates.schema.ts, packageUpdates.resolver.ts and package-manifest.ts (a generated manifest of Duncit's
  repository, 5056 lines).
- Size: 7 files, 6 components.
- dashapp today:
  - module `package-updates`, with fields package, project, kind, range, latest, updateType, status, owner,
    checkedAt, changelogUrl, notes
  - custom section `package-updates` (`Operations.tsx` PackageUpdates):
    - stats Major, Minor, Patch, Up to date
    - a "By project" card and a "Behind" table
    - a "Grade again" button
    - an embedded module list
  - routes `GET {t}/packages`, `POST {t}/packages/refresh` (regrades from the stored `latest` only),
    `POST {t}/packages/check`
  - `packages.rs` implements npm range grading
  - KPI `major-updates` and widget `updates-by-type`

### Screens

- [ ] Header with "Check now". It refreshes from the registry, then reloads.
- [ ] An error alert. A warning "registry unreachable" when the report carries an error.
- [ ] Summary chips (`ReportSummary.tsx`): manifests, declared, tracked on npm, outdated, major, minor, patch.
  Caption: last checked time (or "never checked") · registry.
- [ ] Tabs "Packages" and "Dependencies". Tables remount on each new sweep (keyed by `checkedAt`).
- [ ] Packages table (`PackagesTable.tsx`):
  - [ ] Columns: name (with a "private" chip), path, declared, outdated, major, minor, patch. Counts above 0 are
    coloured.
  - [ ] Default sort outdated descending. Clicking a row opens `PackageDepsDialog`.
- [ ] Dependencies table (`DependenciesTable.tsx`):
  - [ ] Rows are grouped by dependency name across all manifests.
  - [ ] Columns:
    - name
    - declared ranges: more than one range means drift
    - latest: "not published" when there is none
    - update type chip
    - used-in count, with a tooltip listing the manifest paths
  - [ ] A toolbar filter on type (All plus each type), applied as an external filter.
- [ ] Package dependencies dialog (`PackageDepsDialog.tsx`, size lg):
  - [ ] Title: name / path.
  - [ ] Columns: name, kind (runtime, dev, peer, optional), range, latest, type. Sorted worst first.
- [ ] Update-type chip (`UpdateTypeChip.tsx`): MAJOR error, MINOR warning, PATCH info, UP_TO_DATE success,
  INTERNAL default, UNKNOWN default.

### Server behaviour

- [ ] Severity order: MAJOR > MINOR > PATCH > UNKNOWN > UP_TO_DATE > INTERNAL.
- [ ] `updateTypeOf` (`packageUpdates.service.ts`):
  - [ ] Local ranges (`workspace:`, `file:`, `link:`, `portal:`, `catalog:`) are INTERNAL.
  - [ ] No latest version is UNKNOWN.
  - [ ] `semver.satisfies(latest, range)` is UP_TO_DATE.
  - [ ] Otherwise compare the first version token: major, then minor, then patch.
  - dashapp already has all of this in `packages.rs`.
- [ ] Remote ranges (`npm:`, git, http) are not sent to the registry.
- [ ] Fetch the latest versions from the npm registry (`NPM_REGISTRY_URL`, default registry.npmjs.org), with a 60 s
  timeout.
- [ ] Cache the result for 30 minutes on success and 60 seconds after an error. Concurrent callers share one
  in-flight request.
- [ ] Manifest source: Duncit generates it from its own repo. dashapp needs a manifest import, either an uploaded
  `package.json` or lockfile, or a CI push per project.
- [ ] Permissions: tech managers.

### MCP

- [ ] Duncit tools: `tech_tech_package_updates`, `tech_tech_refresh_package_updates`.
- [ ] dashapp must expose:
  - `tech_packages_report`, `tech_packages_refresh` (registry fetch)
  - `tech_package_check` (grade a range)
  - `tech_packages_import_manifest`
  - generic record tools for status, owner and notes on `package-updates` (already writable)

### Gaps (dashapp today)

- [ ] No registry fetch: `refresh` only regrades the stored `latest`. No cache and no "registry unreachable" state.
- [ ] No manifest concept: no per-manifest Packages tab with private, path and declared/outdated counts, no
  manifest import, no Dependencies tab grouped across manifests (drift, used-in), and no deps dialog.
- [ ] No summary chips such as "tracked on npm" or the last-checked caption, and no type filter.
- [ ] No MCP domain tools.

---

## 8. Package documentation (`package-docs`): missing

- Duncit route: `/package-docs` (and `/emails/docs`, which redirects there).
- Duncit UI: `tech/pages/packages-docs/`, which holds:
  - index.tsx, package-docs.ts, PackageDocHeader.tsx, PackageDocBody.tsx
  - editor/MonacoBlock.tsx, editor/CodeExpandDialog.tsx, editor/monaco-language.ts, editor/useLazyVisible.ts
  - demos/PackageDemos.tsx, DemoCard.tsx, DemoOutput.tsx, DemoBoundary.tsx, MockDataEditor.tsx (dropped, see
    below)
- Source data: `duncit-all/packages/*/docs/index.mdx`, compiled at build time (`import.meta.glob ?raw`).
- Size: 13 files, 10 components (5 of them demos, which are dropped).
- dashapp today: nothing.

### Screens

- [ ] Full-height layout with a sidebar list (searches package or category, width 280). `?pkg=` in the URL picks
  the package (`index.tsx`).
- [ ] Header (`PackageDocHeader.tsx`):
  - [ ] Name and summary.
  - [ ] Chips: category, zero runtime deps, framework-free, 100% coverage gate.
  - [ ] "Imported by" (consumers) and Exports chips.
- [ ] Body (`PackageDocBody.tsx`):
  - [ ] Markdown mapped to MUI: h1 renders as h3, h2 gets a divider, tables are styled.
  - [ ] The body's own title is stripped.
- [ ] Code blocks (`editor/MonacoBlock.tsx`, `editor/CodeExpandDialog.tsx`): load lazily when visible, are 3 to 26
  lines tall, and have copy and full-screen expand. Edits stay local.
- [ ] Frontmatter fields: name, summary, category, zeroDeps, frameworkFree, coverageGate, consumers[], exports[].

### Server behaviour

- [ ] Generic port: a `package-docs` module (markdown body plus the frontmatter fields as fields). Docs are
  imported from `packages/*/docs/index.md` of a linked repo, or edited in place. Read-only for members.

### MCP

- [ ] Duncit tools: none (client-only page).
- [ ] dashapp must expose the generic list, get, create, update and delete on `package-docs`, plus
  `tech_package_docs_search`.

### Gaps (dashapp today)

- [ ] Everything is missing: the module, the sidebar list with search and `?pkg=`, the header chips, the markdown
  renderer, code blocks with copy and expand, and an import from a repo.

---

## 9. Table API (`table-api`): equivalent (small gaps)

- Duncit routes: `/table-api`, which redirects to `/table-api/settings`.
- Duncit UI: `tech/pages/table-api-settings/index.tsx`, `queries.ts`.
- Duncit server: `srv/modules/platform/tableApi/`, which holds tableApi.model.ts, tableApi.router.ts,
  tableApi.request.ts, tableApi.service.ts, tableApi.operation.ts, tableApi.schema.ts and tableApi.resolver.ts.
- Size: 2 files, 1 component.
- dashapp today:
  - Settings tab "Table API" (`Settings.tsx` TableApi)
  - routes `GET/POST/DELETE {t}/table-token` and `GET /api/tech/table/{org}/{module}?token=`
  - tokens are stored hashed and shown once, with `lastUsedAt` (`store.rs`)
  - a member's own records only, when the module has an owner field

### Screens

- [ ] Card with a title, an intro and a warning alert. Shows the token in monospace (dashapp: only once), or
  "No token".
- [ ] Shows "Issued at · Last used" (or "never used").
- [ ] Generate/Rotate asks for confirmation when a token already exists. Then Copy, and Revoke with confirmation.
- [ ] Usage text and a sample `GET {base}/table/{org}/{module}?token=…&page=1&pageSize=25`.

### Server behaviour

- [ ] One token per user (and per org in dashapp). Duncit prefixes it `dtt_` followed by 32 random bytes in hex.
  dashapp hashes it, which is better.
- [ ] Accept the token in `?token=` or in the `x-table-api-token` header.
- [ ] Parameters: page, page_size (default 25), search, sort_by, sort_dir, and filters (JSON with operators).
- [ ] `last_used_at` is updated on every use. Errors: 401, 404, 400, 500.

### MCP

- [ ] Duncit tools: none. `tableApiTypeDefs` maps to null in `categories.ts`.
- [ ] dashapp must expose `tech_table_token_info` (never the token itself) and `tech_table_token_revoke`.
  Generating a token stays UI-only.

### Gaps (dashapp today)

- [ ] No confirmation before Rotate or Revoke.
- [ ] No support for the `x-table-api-token` header.
- [ ] Filters are equality only, with no JSON operators (this comes from the engine `ListQuery`).

---

## 10. Speech intelligence: transcription, jobs and analysis (`speech-transcription`): missing

A generic speech-to-text service: an org uploads audio or video and gets transcripts, subtitles and an AI
conversation review. The Duncit-only feature integrations are dropped (see Excluded).

- Duncit routes: `/speech` (overview), `/speech/studio` (`?job=` opens a transcript), `/speech/jobs`.
- Duncit UI: `tech/pages/speech/`, which holds:
  - OverviewPage.tsx, JobsPage.tsx, JobsTable.tsx, shared.ts, queries.ts
  - studio/index.tsx, studio/studio-upload.form.tsx, studio/studio-upload.types.ts
  - transcript/TranscriptPanel.tsx, transcript/TranscriptLines.tsx, transcript/AnalysisSection.tsx
- Duncit server: `srv/modules/ai/speech/` (39 files, 4873 lines):
  - job/: speech.jobs.ts, speech.run.ts, speech.worker.ts, speech.kick.ts, transcriptionJob.model.ts
  - transcript/: transcript.service.ts, transcript.model.ts, transcript.formats.ts, transcript.redact.ts,
    transcript.retention.ts
  - analysis/: speech.analysis.ts, speech.analysis.parse.ts, speech.metrics.ts, analysis.model.ts
  - media/speech.media.ts
  - integration/: speech.integrations.ts, studio.integration.ts
  - speech.dashboard.ts, speech.constants.ts, speech.types.ts, speech.pub.ts
  - graphql/: speech.schema.ts, speech.resolver.ts
- Size: 12 files, 10 components.
- dashapp today: nothing.

### Screens

- [ ] Overview (`OverviewPage.tsx`):
  - [ ] Health polls every 30 s. Usage covers the last 30 days.
  - [ ] Alerts: an engine problem (DISABLED shows info, anything else shows error), and a bootstrap-key warning.
  - [ ] 8 stat cards:
    - Availability, with the version as hint
    - Active model, with device and compute type as hint
    - Recordings, with "from cache" as hint
    - Audio minutes
    - Failed
    - Queue, with running as hint
    - Average processing, with the real-time factor as hint
    - Saved $, with the paid rate and model as hint
  - [ ] Breakdown tables "By integration" and "By provider": Name, Jobs, Failed, Minutes, plus an empty text.
- [ ] Studio (`studio/index.tsx`, `studio-upload.form.tsx`, `studio-upload.types.ts`):
  - [ ] An availability check (available, max_file_mb, max_duration_minutes). Shows a warning when unavailable.
  - [ ] Upload form fields:
    - [ ] File: required. Accepts `audio/*,video/*,.m4a,.ogg,.opus,.flac,.amr`, at most max MB. Shows the chosen
      name and size.
    - [ ] Language: auto, hinglish, hi, en. Default auto. dashapp should make this list configurable.
    - [ ] Model: active (empty), tiny, base, small, medium, large-v3, turbo.
    - [ ] Task: TRANSCRIBE or TRANSLATE.
    - [ ] Diarize switch, default off.
    - [ ] Analyze switch, default on.
  - [ ] An upload progress bar. Upload uses a signed upload ticket, then `transcribeAudio` or `transcribeVideo` by
    mime type.
  - [ ] A "My recordings" jobs table filtered to the studio integration (tableId `tech-speech-studio`) with Open.
  - [ ] `?job=` shows the transcript panel with a Back button.
- [ ] Jobs (`JobsPage.tsx`, `JobsTable.tsx`, tableId `tech-speech-jobs`):
  - [ ] A Refresh button. Default sort `created_at` descending. An empty text.
  - [ ] Columns:
    - Status: an enum chip
    - Progress %
    - Feature: the integration label
    - Portal
    - File
    - Requested by
    - Duration: play time
    - Language: detected, or the one asked for
    - Provider: enum
    - Model
    - Attempts
    - Cached: hidden by default
    - Source: hidden by default
    - Job id: hidden by default
    - Error
    - Created: date filter
    - Completed
    - Actions
  - [ ] Actions:
    - Open, when there is a transcript
    - Cancel, while running, with a destructive confirmation
    - Retry, when FAILED or CANCELLED
- [ ] Transcript panel (`TranscriptPanel.tsx`, polls while running):
  - [ ] Title: the file name.
  - [ ] Fact chips: language, "made by provider/model", "edited by", redacted.
  - [ ] Alerts for "no times" and "no speakers (reason)".
  - [ ] A waiting state with progress.
  - [ ] An Export menu: TXT, TIMESTAMPED, WORDS, JSON, SRT, VTT. Only TXT and JSON when the transcript has no
    timings.
  - [ ] Delete with a destructive confirmation.
- [ ] Transcript lines (`TranscriptLines.tsx`):
  - [ ] An audio player.
  - [ ] Click a timestamp to seek and play. The current line is highlighted.
  - [ ] Search inside the transcript, with a match count.
  - [ ] Edit mode: edit each line's text, keep speakers and speaker names, and drop empty lines. Saves with a
    revision; a conflict says "changed by someone else".
- [ ] Analysis (`AnalysisSection.tsx`):
  - [ ] A Run or Re-run button, and a FAILED alert.
  - [ ] When READY:
    - an "outdated" warning
    - the score (or "no score") and coverage
    - summary, outcome, key points
    - action items (time, owner, due)
    - questions with answers, unresolved questions
    - requirements, objections, commitments, next communication
  - [ ] Suggestions: time, issue, severity, confidence, said / better / explanation.
  - [ ] Criteria bars: weight, then score or override with the reason, or the reason it is unavailable
    (NEEDS_SPEAKERS, or no evidence).
  - [ ] Measured metrics: speech, silence, words per minute, long pauses, filler words, repeated phrases,
    interruptions.

### Server behaviour

- [ ] Statuses: QUEUED, then PREPROCESSING, then TRANSCRIBING, then (DIARIZING), then (ANALYZING), then COMPLETED,
  FAILED or CANCELLED (`speech.constants.ts`).
- [ ] Dedupe (`speech.jobs.ts`):
  - [ ] `request_key` is the sha256 of integration, source_id, media kind and value, and options.
  - [ ] A live job is reused. A completed job is reused and marked `from_cache`.
- [ ] Queue:
  - [ ] Refuses with `QUEUE_FULL` at `max_queue`.
  - [ ] Priorities: HIGH 0, NORMAL 5, LOW 9.
  - [ ] Lanes: BATCH or INTERACTIVE.
- [ ] Worker (`speech.worker.ts`, `speech.run.ts`):
  - [ ] Every tick, a pump claims QUEUED jobs with `next_run_at` at or before now, through a lease, and adds 1 to
    attempts.
  - [ ] A sweep requeues jobs whose lease expired.
  - [ ] Delivery hands the result to the owning integration, up to 5 delivery attempts.
  - [ ] Backoff is exponential, capped at 30 minutes.
  - [ ] Retryable codes: MEDIA_UNAVAILABLE, PROVIDER_UNAVAILABLE, TIMED_OUT, QUEUE_FULL, INTERNAL.
  - [ ] Error codes: NO_PROVIDER, INTEGRATION_OFF, MEDIA_UNAVAILABLE, FILE_TOO_LARGE, DURATION_LIMIT,
    UNSUPPORTED_MEDIA, NOTHING_HEARD, PROVIDER_UNAVAILABLE, PROVIDER_REJECTED, TIMED_OUT, QUEUE_FULL, INTERNAL.
- [ ] Cancel: a QUEUED job is cancelled at once. A running job gets `cancel_requested`. A finished job answers
  BAD_USER_INPUT.
- [ ] Retry: only FAILED or CANCELLED. It resets attempts and progress. A duplicate answers CONFLICT.
- [ ] Providers are tried in `provider_priority` order. Falling back to an external provider (SARVAM, OPENAI) needs
  both `external_fallback_enabled` and the integration's `allow_external`.
- [ ] Hard limits: file 1024 MB, 600 minutes, batch 50, prompt 500 characters, 5000 edited segments, 4000
  characters per segment, interactive 25 MB.
- [ ] Transcripts (`transcript.service.ts`, `transcript.formats.ts`, `transcript.redact.ts`):
  - [ ] Content: segments (start_ms, end_ms, text, speaker) and speaker names.
  - [ ] An optimistic revision check.
  - [ ] When `redact_sensitive` is on, phone numbers, emails, and card or ID numbers are masked before saving.
  - [ ] Subtitles need timings.
  - [ ] Delete: only the requester or the org owner.
- [ ] Read access: the org owner, unless the integration is `participants_only`; the integration's `read_roles`;
  or the integration's `canRead` hook. A non-admin sees only their own jobs.
- [ ] Retention sweep (`transcript.retention.ts`): `transcript_retention_days` and `job_retention_days`, where 0
  keeps everything.
- [ ] Analysis (`speech.analysis.ts`, `speech.analysis.parse.ts`, `speech.metrics.ts`):
  - [ ] Uses the configured text model with the prompt `speech.conversation_analysis`.
  - [ ] Criteria weights add up to 100. Criteria that need speakers are unavailable without diarization.
  - [ ] Each criterion scores 0 to 100. A reviewer can override a criterion score, and null restores the model's
    score.
  - [ ] Marked "outdated" after the transcript is edited.
- [ ] Usage dashboard (`speech.dashboard.ts`):
  - [ ] Counts: jobs, completed, failed, from_cache, queued, running.
  - [ ] audio_minutes and average processing.
  - [ ] Real-time factor = processing_ms / duration_ms.
  - [ ] Paid rate and cost avoided = local minutes x rate.
  - [ ] Breakdowns by integration and by provider.
- [ ] Integration registry (`speech.integrations.ts`). Each integration declares:
  - key, portal, label, description
  - default_enabled, lane, legacy_provider
  - ephemeral, read_roles, participants_only
  - onCompleted, onCorrected and onFailed hooks
  - In dashapp, other portals register integrations through events.
- [ ] Permissions:
  - admin: tech managers
  - usage: plus an AI manager
  - transcribe: plus an uploads manager

### MCP

- [ ] Duncit tools (`speech.schema.ts`, filed under Tech):
  - `list_transcription_jobs`, `get_transcript`, `export_transcript`
  - `speech_availability`, `speech_usage`
  - `transcribe_audio`, `transcribe_video`, `update_transcript`, `delete_transcript`
  - `analyze_conversation`, `cancel_transcription`, `retry_transcription`
- [ ] dashapp must expose:
  - `tech_speech_jobs_list`, `tech_speech_job_get`
  - `tech_speech_transcribe` (from an uploaded file id), `tech_speech_job_cancel`, `tech_speech_job_retry`
  - `tech_transcript_get`, `tech_transcript_export`, `tech_transcript_update`, `tech_transcript_delete`
  - `tech_transcript_analyze`, `tech_analysis_override`
  - `tech_speech_usage`, `tech_speech_availability`

### Gaps (dashapp today)

- [ ] Everything is missing: modules (speech-jobs, transcripts, analyses), the extension service, the worker with
  leases, the providers, uploads with progress, the transcript editor with audio sync, export formats, the
  analysis, the usage dashboard, and MCP tools.

---

## 11. Speech intelligence: engine, models, live test, integrations, monitoring and settings (`speech-engine`): missing

- Duncit routes: `/speech/models`, `/speech/live`, `/speech/integrations`, `/speech/monitoring`, `/speech/settings`.
- Duncit UI: `tech/pages/speech/`, which holds:
  - ModelsPage.tsx, IntegrationsPage.tsx, MonitoringPage.tsx
  - live/: index.tsx, live-setup.form.tsx, live-setup.types.ts, ModelPane.tsx, useMicrophone.ts, useModelTest.ts,
    live.audio.ts, live.phrases.ts, live.rest.ts
  - speech-settings/: index.tsx, speech-settings.form.tsx, speech-settings.types.ts
- Duncit server, in `srv/modules/ai/speech/`:
  - graphql/whisper.schema.ts, graphql/whisper.resolver.ts
  - provider/: whisper.client.ts, whisper.config.ts, whisper.pairing.ts, local.provider.ts, external.providers.ts,
    provider.registry.ts
  - live/speech.live.ts, live/speech.live.router.ts
  - settings/: speechSettings.service.ts, .schema.ts, .defaults.ts, .model.ts
  - speech.interactive.ts
- Engine service: `duncit-all/services/speech-intelligence/` (a Python faster-whisper sidecar with diarization and
  a benchmark).
- Size: 14 files, 7 components.
- dashapp today: nothing.

### Screens

- [ ] Models (`ModelsPage.tsx`, polls every 5 s). One card per model:
  - [ ] Name.
  - [ ] Chips: Active, Loaded, Installed or Not installed, No translate.
  - [ ] Download MB and disk MB. RAM MB and GPU MB.
  - [ ] Download progress. An error alert.
  - [ ] Actions:
    - Download, when not installed and not downloading
    - Activate, with a confirmation
    - Remove, with a destructive confirmation (both only when installed and not active)
    - Benchmark, which runs on the latest studio recording and toasts seconds, audio, factor and memory
- [ ] Live test (`live/*`):
  - [ ] Needs at least one installed model; otherwise an info alert links to Models.
  - [ ] Form: model (default the active one) and language. Start, Stop and Again.
  - [ ] The microphone uses getUserMedia (mono, echo cancellation, noise suppression).
  - [ ] Problems shown: UNSUPPORTED, PERMISSION, LOST.
  - [ ] A meter shows listening time against the limit, and the input level.
  - [ ] `ModelPane` posts PCM chunks to `/speech/live/:model?language=` and shows the phrases, language
    probability, and audio, load and run ms. A 429 means busy.
- [ ] Integrations (`IntegrationsPage.tsx`):
  - [ ] An info alert when external fallback is off.
  - [ ] One card per integration:
    - label, description, portal chip
    - Enabled switch
    - Provider select (AUTO, LOCAL_WHISPER, SARVAM, OPENAI)
    - Allow external switch, disabled while fallback is off
    - Analyze switch, disabled for ephemeral integrations
    - notes: legacy provider, ephemeral, reader roles (or none)
  - [ ] Each change saves on its own, with the revision.
- [ ] Monitoring (`MonitoringPage.tsx`, polls every 15 s):
  - [ ] A "Test connection" button: shows "ok, message, latency ms", or the error.
  - [ ] A health alert with uptime in hours. A deferred alert when work paused for CPU or memory.
  - [ ] 8 stat cards:
    - CPU % (cores)
    - Memory % (available MB)
    - Process MB
    - Disk % (free MB)
    - GPU utilization
    - Speed (real-time factor)
    - Wait (average queue time)
    - Errors % (failed / total)
  - [ ] An events list: pauses for CPU or memory, with time. An empty state.
- [ ] Settings (`speech-settings/*`):
  - [ ] An alert for fallback on or off, plus the limits (max MB, minutes, queue, retries).
  - [ ] Engine section:
    - beam size 1 to 10
    - chunk minutes 1 to 30
    - idle unload minutes 0 to 1440
    - CPU pause % 20 to 100
    - memory pause % 20 to 100
    - candidate languages: comma separated, each 2 to 3 lowercase letters
    - vocabulary: at most 500 characters
    - denoise switch
  - [ ] Retention section: transcript days 0 to 3650, job days 0 to 3650 (0 keeps everything), and a "redact
    sensitive" switch.
  - [ ] Criteria section: a weight from 0 to 100 per criterion, with the guidance as hint. A live total that must
    equal 100.
  - [ ] Save is enabled only when the form is dirty and valid. Saves use an optimistic revision.
  - [ ] A Security card with "Rotate engine key" and a destructive confirmation.

### Server behaviour

- [ ] Engine health problems: DISABLED, NO_ADDRESS, NO_KEY, UNREACHABLE, NOT_READY (with a reason). Health also
  reports version, active and loaded model, diarization, queue length, running, deferred, uptime, bootstrap key,
  device and compute type.
- [ ] Metrics: CPU, memory, process, disk and GPUs; completed, failed, real-time factor, average queue time,
  deferred; and events.
- [ ] Models: tiny, base, small, medium, large-v3 and turbo. Operations: download, activate, remove, and benchmark
  against a file.
- [ ] Engine pairing and key (`whisper.pairing.ts`):
  - [ ] Starts with a bootstrap key and warns while it is in use.
  - [ ] Rotating the key is UI-only (MCP denylist).
- [ ] Settings defaults (`speechSettings.defaults.ts`):
  - provider_priority
  - vocabulary, candidate_languages
  - retention, redact
  - engine block
  - integrations map
  - 10 default criteria (clarity 15, listening 15, product 15, problem-solving 10, language 10, delivery 10, time 5,
    questions 5, decisions 10, closing 5)
- [ ] Live endpoint (`speech.live.router.ts`): interactive lane, at most 25 MB, 429 when busy.
- [ ] Engine choice for dashapp: keep a whisper sidecar container (faster-whisper or whisper.cpp) behind a Rust
  client, with SARVAM and OPENAI as external fallbacks whose keys are kept sealed in Secrets.

### MCP

- [ ] Duncit tools (category `tech`, `whisper.schema.ts`):
  - `tech_whisper_health`, `tech_whisper_metrics`, `tech_whisper_models`, `tech_speech_settings`
  - `tech_download_whisper_model`, `tech_activate_whisper_model`, `tech_remove_whisper_model`,
    `tech_benchmark_whisper_model`
  - `tech_whisper_test_connection`, `tech_update_speech_settings`, `tech_update_speech_integration`
  - `rotateWhisperKey` is denylisted.
- [ ] dashapp must expose:
  - `tech_speech_health`, `tech_speech_metrics`
  - `tech_speech_models_list`, `tech_speech_model_download`, `tech_speech_model_activate` (confirm),
    `tech_speech_model_remove` (confirm), `tech_speech_model_benchmark`
  - `tech_speech_test_connection`
  - `tech_speech_settings_get`, `tech_speech_settings_update`
  - `tech_speech_integrations_list`, `tech_speech_integration_update`

### Gaps (dashapp today)

- [ ] Everything is missing: an engine container and its Rust client, model management, the live test endpoint and
  microphone UI, integrations, monitoring, settings with the criteria editor, and MCP tools.

---

## Excluded (Duncit-only or covered by another part)

| Route | Reason |
| --- | --- |
| `/openwa` | OpenWA (Duncit's WhatsApp gateway) dashboard: excluded by rule (OpenWA). |
| `/openwa/chats` | OpenWA chats: excluded by rule (OpenWA). |
| `/openwa/events` | OpenWA webhook events: excluded by rule (OpenWA). |
| `/openwa/coverage` | OpenWA capability coverage: excluded by rule (OpenWA). |
| `/openwa/run` | OpenWA tool runner: excluded by rule (OpenWA). |
| `/openwa/analytics` | OpenWA analytics: excluded by rule (OpenWA). |
| `/openwa/audit` | OpenWA audit: excluded by rule (OpenWA). |
| `/openwa/settings` | OpenWA settings: excluded by rule (OpenWA). |
| `/mobile-apps` | Duncit's own mobile app builds workspace (Duncit, Duncit CRM, Venue, Host, Club, Brand and Gig studios in `tech/pages/mobile-apps/apps.ts`): excluded by rule. |
| `/mobile-apps/:slug/:tab?/:section?` | The per-app workspace (overview, android, ios, installs, settings; builds, testing, testflight, releases, store listing) for Duncit's own apps: excluded by rule. |
| `/app-builds` | Old address; `MovedTo` mobile-apps (Duncit app builds). |
| `/app-builds/android` | Old address; moved to mobile-apps (Duncit app builds). |
| `/app-builds/ios` | Old address; moved to mobile-apps (Duncit app builds). |
| `/app-builds/crm` | Old address; moved to mobile-apps (Duncit CRM app). |
| `/app-builds/crm-ios` | Old address; moved to mobile-apps (Duncit CRM iOS app). |
| `/app-builds/settings` | Old address; moved to mobile-apps settings (Duncit app builds). |
| `/app-builds/store-listing` | Old address; moved to mobile-apps store listing (Duncit apps). |
| `/app-builds/releases` | Old address; moved to mobile-apps releases (Duncit apps). |
| `/app-web-simulator` | Duncit app web simulator root (redirects to overview): excluded by rule. |
| `/app-web-simulator/overview` | Duncit app simulator: excluded by rule. |
| `/app-web-simulator/launch` and `/launch/:id` | Simulator sessions on Duncit's app: excluded by rule. |
| `/app-web-simulator/devices` | Simulator device profiles: excluded by rule. |
| `/app-web-simulator/vault` | Simulator credential vault for Duncit test accounts: excluded by rule. |
| `/app-web-simulator/access` | Simulator access management (SIMULATOR_USER role): excluded by rule. |
| `/app-web-simulator/scenarios` and `/scenarios/:id` | Simulator automation scenarios: excluded by rule. |
| `/app-web-simulator/recordings` | Simulator screen recordings: excluded by rule. |
| `/app-web-simulator/editor` and `/editor/:id` | Simulator video editor: excluded by rule. |
| `/app-web-simulator/generation` and `/generation/:id` | Simulator video generation: excluded by rule. |
| `/app-web-simulator/renders` | Simulator render queue: excluded by rule. |
| `/app-web-simulator/publishing` | Simulator publishing history: excluded by rule. |
| `/app-web-simulator/logs` | Simulator session and activity logs: excluded by rule. |
| `/app-web-simulator/settings` | Simulator settings: excluded by rule. |
| `/emails/docs` | Old address that redirects to `/package-docs` (group 8); no screen of its own. |
| `/table-api` | Redirect to `/table-api/settings` (group 9); no screen of its own. |
| `/security` | Redirect to `/security/ssl`, which the ssl part covers. |
| `/security/ssl` | Covered by the ssl part. |
| (feature) `studioOptionFlags` / `setStudioOptionFlag` | Duncit venue/host/ecomm/club studio option flags: excluded by rule (dropped from group 1). |
| (feature) packages-docs live demos | `tech/pages/packages-docs/demos/*` run Duncit's compiled packages (`@duncit/docs-demos`): Duncit-only, dropped from group 8. |
| (feature) speech integrations `ask_duncit_voice`, `intel_voice`, `chat_voice`, `crm_*_call`, `reel_subtitles`, `video_captions`, `staff_call` | Owned by other Duncit portals (Ask Duncit, Intel, CRM, marketing, website, employee chat). Only the registry and studio integration are kept in group 10; each portal port registers its own. |
| (feature) speech media kinds `OPENWA`, `INTEL`, `TWILIO`, `DRIVE` | Media sources owned by other Duncit integrations; dashapp keeps `UPLOAD` and `PRIVATE_FILE` (portal files). |
| (feature) Duncit seeded rate-limit rules for product flows | Duncit product names; the generic ceilings are kept in group 2. |

## Shared building blocks the deep port needs

Engine (`core/platform/engine/src`):

- [ ] Extension MCP tools: let `Extension` register its own rmcp tools, with confirm and reason rules and audit.
  Today `eng/mcp.rs` has only the generic record tools and refuses writes to extension modules.
- [ ] Extension background jobs: a cluster-safe scheduler with a lease, first delay, interval and last-run record
  (Duncit `startClusterJob`). Needed for the deletion purge cron, rate-limit event cleanup, the speech worker and
  sweep, the registry refresh and retention sweeps. Today only `init` and the engine's own hourly sweep exist.
- [ ] A request rate-limit middleware that reads each org's rules, uses a counter store shared across portal
  containers (Redis or Mongo), returns 429 with headers, and records events. Today `eng/ratelimit.rs` is a fixed
  in-memory per-IP limiter for public routes.
- [ ] A cross-portal feature-flag gate: a published effective-flags snapshot (an event), cached for 30 s by every
  portal's engine, with a `FEATURE_DISABLED` refusal.
- [ ] A cross-portal person purge protocol: a `person.purge.trace` and `person.purge.run` event round-trip. Each
  portal reports its references per module and field (owner, email, member-ref fields) and deletes, pulls or
  redacts them, following a per-module `retain` policy in `portal.json`.
- [ ] Richer list query operators (date ranges, in, contains, numeric compare, is-empty) for server tables and the
  Table API. Today `ListQuery.filters` is equality-only `(field, value)` pairs.
- [ ] A per-record change history and timeline for detail pages. Today only org-level activity exists.
- [ ] A per-module TTL retention setting (days) that the engine sweeps.
- [ ] A sealed field type plus a keyed-hash lookup field (IP search). `eng/seal.rs` already gives AES-256-GCM; the
  keyed hash and masked display are missing.
- [ ] An access log for sensitive reads (LIST and VIEW, with a query summary).
- [ ] Outbound notifications for extensions: transactional email templates and Slack or team posts. The engine
  has no mail or Slack client.
- [ ] An LLM client with prompt templates, model choice and spend tracking (used by speech analysis).
- [ ] Signed upload tickets with large-file streaming and private folders. `eng/files.rs` exists; check its limits
  against the 1024 MB recordings.
- [ ] Super-admin SSO hooks: a sign-in challenge step (consent, GPS, exception) before the token is issued, an
  org-configurable token lifetime, and session revoke by email.

UI (`core/platform/ui/src`):

- [ ] A server-driven data table:
  - column chooser with hidden-by-default columns
  - saved views per `tableId`
  - typed filters (enum, boolean, date range)
  - external filters, row menu and actions column, inline switch cells
  - client-fetch mode
  - Today `ui/records/RecordTable.tsx` and `ModuleToolbar.tsx` cover only search, sort, page and equality
    filters.
- [ ] A ConfirmDialog and `useConfirm`, with a destructive variant and a type-to-confirm variant. Today only
  `FormDialog` with `danger` exists.
- [ ] A right-hand detail drawer with titled sections. `KeyValues` exists.
- [ ] URL-bound tabs (`?tab=`) and a URL-bound selection (`?job=`, `?pkg=`).
- [ ] A step progress list (pending, running, done, failed, with counts).
- [ ] An accordion group card with a switch in its header.
- [ ] JSON file export and import helpers with a preview-confirm dialog.
- [ ] A sidebar list layout with search, a markdown renderer mapped to MUI, and a code block with copy and expand.
  `CodeBlock` exists in `kit/LogView.tsx`.
- [ ] A map view (lat, lng, accuracy circle).
- [ ] An audio player synced to transcript lines, and a microphone capture hook with a level meter.
- [ ] File upload with a progress bar. `uploadFile` exists but reports no progress.
- [ ] A polling option for `useApi` (interval, stop when finished).
- [ ] A snackbar or toast service. Today pages use inline Alerts.
