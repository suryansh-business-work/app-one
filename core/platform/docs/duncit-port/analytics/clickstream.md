# Analytics portal parity: clickstream and behaviour

Parity checklist for the dashapp **analytics** portal, part **clickstream**: everything Duncit's Analytics console
does under the navigation group "Clickstream & Behaviour" (overview, activity explorer, heatmaps, sessions and
recordings, funnels and intelligence, data management, configuration, scheduler and audit), the shared code those
pages use, and the server behaviour behind them (collection, gate, sampling, replay ingest, aggregation jobs,
retention, deletion, permissions, audit, MCP).

- Duncit paths are relative to the Duncit repo root (`duncit-all/`). The repo is read-only: nothing there is changed,
  built or run. No Duncit Production MCP tool was called; MCP tool names are read from
  `server/src/microservices/mcp/catalog/` (one tool per GraphQL field of the five clickstream schemas, category
  `clickstream` in `catalog/categories.ts`, named `clickstream_<snake_case(field without the word Clickstream)>` by
  `catalog/naming.ts`, argument docs in `catalog/docs/clickstream.docs.ts`; 83 tools, `clickstreamClientConfig` is
  denylisted in `catalog/denylist.ts` because the apps call it themselves).
- Short prefixes used below:
  - `pages/` = `portals/analytics/src/pages/` (the console pages; `pages/clickstream/` holds 159 files, 9 069 lines).
  - `cs-server/` = `server/src/modules/platform/analytics/clickstream/` (about 10 000 lines).
  - `packages/` = Duncit's shared UI packages (`packages/table`, `packages/tabs`, `packages/ui`, `packages/dialogs`,
    `packages/forms`, `packages/buttons`).
- dashapp paths are relative to the repo root (`core/platform/...`).
- Status per group: **missing** (nothing in dashapp), **shallow** (a basic version exists, most depth missing),
  **equivalent** (same behaviour).
- Other analytics parts own: analytics-alerts, analytics-mails, app-downloads, app-insights, entity-analytics,
  google-analytics and product (including `/product/clickstream`, `app-config.ts` line 78). Where a clickstream page
  reuses one of their components (product `ProductFilterBar`, `useProductFilter`, `EventTimeline`, `DetailDrawer`,
  `UserSearch`, funnels `FunnelForm`/`StepRow`/`FunnelResult`, retention `cohort-columns`, entity-analytics
  `period-state` and `PeriodControls`, `PlatformSelect`), only how this part uses it is listed.

## Duncit-only parts dropped from this part

Kept generic; dropped and why:

- **App simulator** (Duncit's App Web Simulator and staging scenarios): the whole Simulator tab
  (`pages/clickstream/sessions/SimulatorTab.tsx`, `SimulatorResults.tsx`: status chips for environment, capacity,
  emergency stop, reconstruction and test generation; replicate, reproduce, compare; ScenarioCard; TestCaseCard with
  Cypress code), the mutations `replicateClickstreamSession`, `replayClickstreamEvent`, `reproduceClickstreamError`,
  `compareClickstreamSession`, the queries `getClickstreamSimulatorStatus`, `generateClickstreamTestCase`
  (`cs-server/simulator/*`), the switches `simulator_reconstruction` and `test_generation`, the permission
  `clickstream.simulator.access`, and `captureClickstreamHeatmapBackground` (a heatmap background shot from a staging
  simulator session, `cs-server/heatmap/clickstreamHeatmap.background.ts`). Kept generic: a sanitized session report
  export (`exportClickstreamSessionReport` without simulator fields) and a heatmap background uploaded as an image.
- **Pods, clubs, hosts, venues, bookings**: the booking drop-off KPIs (`pod_booking_started` to `POD_JOINED` within
  2 h, at most 5 000 bookings, `cs-server/analytics/clickstreamFunnels.ts`) and the `BOOKING_ABANDONMENT` insight
  become a configurable **goal flow** (start event, outcome event, window). The conversion KPI and attribution
  conversions (`POD_JOINED` or `PAYMENT_SUCCEEDED`, `clickstreamOverview.ts`, `clickstreamCompare.ts`), the
  conversion part of predictions (bookings) and the starter funnel (`app_open` to `SIGNED_UP` to `POD_JOINED` to
  `PAYMENT_SUCCEEDED`) use configurable **goal outcomes** instead. Interest weights by entity type (pod, club, host,
  venue) keep only the generic `entity_type` / `entity_id` dimension.
- **Hard-coded feature list** of feature adoption (`PRODUCT_FEATURES` in `clickstreamFunnels.ts`: pods, clubs,
  hosts, venues, Duncit coin, shop, gift cards, CRM leads): replaced by an organization-owned feature catalogue
  (feature name, screens, events).
- **Duncit apps and platforms**: platforms `crm_android`, `crm_ios` and switches `platform_crm_android`,
  `platform_crm_ios` (`cs-server/clickstream.features.ts`, `pages/clickstream/common/labels.ts`) become the
  organization's own platform list (dashapp ingest already accepts web, mweb, ios, android, desktop, server).
- **Duncit screen names in privacy defaults** (`cs-server/config/clickstreamConfig.defaults.ts` `DEFAULT_PRIVACY`:
  GiftCard*, DuncitCoin, VenueEarnings, VenueChat*, AskDuncit, Wa*, `/duncit-coin`, `/gift-cards/*`, `/host/wallet`):
  only the generic defaults stay (Login, Signup, ForgotPassword, Verification, Checkout, Wallet, AddressBook, Privacy,
  Chat*, TwoFactor, SecurityVerification, Call*, and the matching web paths `/login*`, `/register`,
  `/forgot-password`, `/checkout*`, `/account/privacy`, `/chats*`, `/live-chat`).
- **Duncit-specific signals** (`cs-server/intelligence/clickstreamSignals.ts`, `clickstreamSignalRows.ts`):
  NOTIFICATIONS ("went on to open a pod or start a booking"), CRM_WORKFLOW (Duncit CRM app actions), AB_TESTS
  (booking started) and RAILS (Duncit home rails) keep only their generic shape with a configurable goal event;
  NETWORK and FRAUD are generic and kept.
- **Duncit AI prompt registry** (`resolvePrompt('clickstream.root_cause')`, `openaiChat` task
  `platform.clickstream_root_cause`): the AI reading of root cause stays, through dashapp's own AI provider settings.

## Excluded routes

| Route | Reason |
| --- | --- |
| `/clickstream/sessions?selectedtab=simulator` | Duncit's app simulator (staging scenario replication, Cypress test generation) |
| `/product/clickstream` | Belongs to the product part (product clickstream page), not this part |

Every other route of the group is ported; the dropped pieces of mixed screens are listed in the section above and
again in each group.

## Proposed dashapp layout (all groups)

- Sections in `core/platform/portals/analytics/portal.json`, all `kind: "custom"` with `group: "Clickstream &
  Behaviour"`: `cs-overview`, `cs-activity`, `cs-heatmaps`, `cs-sessions`, `cs-intelligence`, `cs-data`,
  `cs-configuration`, `cs-scheduler`. Tabs inside a section use `?tab=` (Duncit `?selectedtab=`).
- Web: `core/platform/portals/analytics/web/src/clickstream/<group>/*.tsx`, registered in `web/src/custom.tsx`.
- Server: `core/platform/portals/analytics/server/src/clickstream/*.rs` (one Rust module per group), routes under
  `/api/o/{org}/analytics/clickstream/...`, public app routes under `/api/analytics/clickstream/...`
  (`Extension::public_routes`, authenticated with the source's ingestion key), MCP tools through
  `Extension::mcp_tools` (`McpTool::read` / `McpTool::write`).
- Own collections (like `_product_events`): `_cs_config`, `_cs_config_versions`, `_cs_access`, `_cs_audit`,
  `_cs_ingest_stats`, `_cs_heatmap_cells`, `_cs_scroll_cells`, `_cs_replay_chunks`, `_cs_recordings`,
  `_cs_daily_summary`, `_cs_conversions_daily`, `_cs_insights`, `_cs_deletion_previews`, `_cs_deletions`, `_cs_jobs`,
  `_cs_job_runs`; binary chunks and frames in a blob bucket that the 24 h orphan-file sweep never touches.
- Two record modules fit the generic API: `product-features` (feature catalogue: name, screens tags, events tags,
  description) and `screen-backgrounds` (screen, layout key, image `file`). Everything else is extension-owned.

---

## Group 1: clickstream-foundation — page frame, permissions, audited reads, shared widgets

Routes: the eight navigation entries of the group (`/clickstream/overview`, `/clickstream/activity`,
`/clickstream/heatmaps`, `/clickstream/sessions`, `/clickstream/intelligence`, `/clickstream/data`,
`/clickstream/configuration`, `/clickstream/scheduler`), each with `?selectedtab=`.
Sources: `portals/analytics/src/App.tsx` (spreads `CLICKSTREAM_ROUTES`), `portals/analytics/src/config/app-config.ts`
lines 90–100, `pages/clickstream/routes.tsx`, `pages/clickstream/copy.ts`, `pages/clickstream/common/*`
(`ClickstreamPage.tsx`, `QueryState.tsx`, `access.ts`, `format.ts`, `labels.ts`, `notify.ts`, `paged.ts`,
`sessions.ts`, `SessionsTable.tsx`, `useClickstreamExport.ts`, `ExportButtons.tsx`, `KpiGrid.tsx`,
`CountLineChart.tsx`, `NumberField.tsx`, `PersonGate.tsx`, `RowsTable.tsx`, `useReasonPrompt.tsx`, `reason-form/*`,
`settings-form/*`, `zod.ts`, `run.ts`); `packages/tabs` (DuncitTabs, useTabParam), `packages/table` (DuncitTable,
useApolloTableFetch, clientTableFetch, rowMenuColumn, actionsColumn, dateColumn), `packages/ui` (StatCard,
DistributionCard, SectionCard, PageHeader, CodeBlock, CopyButton, InfoRow, Loader, DuncitErrorBoundary,
useDebouncedValue, lineTrendDataset, lineTrendOptions), `packages/dialogs` (ConfirmDialog, notify*),
`packages/forms` (RhfTextField, RhfSelect, RhfSwitch).
Server: `cs-server/clickstream.permissions.ts`, `cs-server/access/clickstreamAccess.ts`,
`clickstreamAccess.model.ts`, `clickstreamAccess.admin.ts`, `cs-server/audit/clickstreamAudit.recorder.ts`,
`clickstreamAudit.model.ts`, `clickstreamAudit.read.ts`, `cs-server/analytics/clickstreamFilter.ts`,
`cs-server/analytics/clickstreamAnalytics.resolver.ts` (`reader()`, `requireSwitch`), `cs-server/clickstream.features.ts`.
Size: 17 components (16 in `common/` plus `routes.tsx`), 9 helper modules.

### Navigation and page frame
- [ ] Navigation group "Clickstream & Behaviour" with eight entries and icons (`config/app-config.ts` lines 90–100):
      Overview (dashboard), Activity Explorer (timeline), Heatmaps (widgets), Sessions & Recordings (movie), Funnels &
      Intelligence (compare), Data Management (storage), Configuration (settings), Scheduler & Audit (backup).
- [ ] Paths and copy: `CLICKSTREAM_PATHS` and per page `title`, `subtitle`, `note` keys (`copy.ts`); each page shows
      the note as an info alert under the header.
- [ ] `ClickstreamPage.tsx`: PageHeader (title, subtitle), info note, tabs from `DuncitTabs` with the tab held in
      `?selectedtab=` (`useTabParam`), only tabs whose `permissions` list has at least one permission the person
      holds; the first visible tab is the default; an unknown or forbidden tab falls back to it; every tab body is
      wrapped in its own `DuncitErrorBoundary`; a page with no visible tab shows a "no access" message.
- [ ] `QueryState.tsx`: one wrapper for every query: loading spinner; `FEATURE_DISABLED` as an info alert naming the
      switch that is off; `FORBIDDEN` as a warning; any other error as an error alert with a Retry button; an empty
      answer as the caller's empty text.

### Permissions (`common/access.ts`, `cs-server/clickstream.permissions.ts`)
- [ ] 16 permissions: `clickstream.analytics.global.view`, `clickstream.analytics.user.view`,
      `clickstream.heatmaps.view`, `clickstream.replays.view`, `clickstream.recordings.view`,
      `clickstream.simulator.access` (dropped with the simulator), `clickstream.export`, `clickstream.config.manage`,
      `clickstream.storage.manage`, `clickstream.retention.manage`, `clickstream.scheduler.manage`,
      `clickstream.delete.preview`, `clickstream.delete.execute`, `clickstream.audit.view`,
      `clickstream.recording_config.manage`, `clickstream.mcp.access`.
- [ ] `myClickstreamAccess { user_id actor_kind permissions }`; `can(permission)`; nothing is allowed until the
      answer has loaded (no flash of forbidden tabs).
- [ ] Role defaults: ANALYTICS_MANAGER = global.view, user.view, heatmaps.view, mcp.access; TECH_MANAGER =
      global.view, heatmaps.view, config.manage, storage.manage, retention.manage, scheduler.manage, delete.preview,
      audit.view, mcp.access; the Super Admin holds every permission. dashapp mapping: owner and admin get every
      permission by default; members get none until granted (Group 10 manages grants and role customizations).
- [ ] Human-only permissions: `recordings.view` and `recording_config.manage` are never granted to an agent (MCP)
      actor, even when the role has them.
- [ ] Per-person grants with an expiry and a note, and role customizations, are merged into the effective set on
      every request (`clickstreamAccess.ts`).

### Audited, scoped reads (`clickstreamAnalytics.resolver.ts` `reader()`, `clickstreamFilter.ts`)
- [ ] A read scoped to one person (`user_id`, or a session of a person) needs `analytics.user.view` and a reason
      (3–500 characters); it writes a `DATA_ACCESS` audit row (actor, kind, reason, scope). Any other read needs
      `analytics.global.view`.
- [ ] `requireSwitch(key)`: a read whose feature switch is off answers `FEATURE_DISABLED` with the switch key
      (live_activity, journey, campaign_attribution, behaviour_intelligence, predictive_analytics, ai_root_cause,
      session_replay, screen_recording, heatmap_processing, data_export).
- [ ] Shared filter (`ClickstreamFilterInput`): `days` 1–730 (default 30) or `from`/`to` (ISO), `platform`,
      `app_version`, `user_id`, `session_id`, `screen_name`, `component_id`, `event_names` (at most 50), `category`,
      `entity_type`, `entity_id`, `campaign_id`; paging `page` from 1, `page_size` default 50, max 100.
- [ ] Audit recorder (`clickstreamAudit.recorder.ts`): categories ACCESS, BUSINESS, CONFIG, DATA_ACCESS, DELETION,
      EXPORT, SCHEDULER, SECURITY; fields action, outcome (default OK), actor id and kind (HUMAN, AI, SYSTEM),
      reason, message, scope, before, after, created_at.

### Shared widgets of the part
- [ ] Reason prompt (`useReasonPrompt.tsx`, `reason-form/*`): a dialog with one multiline field, required, trimmed,
      3–500 characters (zod), Cancel resolves to nothing, Continue resolves to the reason; used before every audited
      read and every write.
- [ ] `PersonGate.tsx`: person search (product `UserSearch`: at least 2 characters, 300 ms debounce,
      `productUserSearch`), then the reason prompt, then a removable chip "Viewing <person>"; picking another person
      asks again; nothing is read before the reason is given.
- [ ] `format.ts`: `asShare` (0–1 to a percentage), `asBytes`, `asDecimal`, `errorCode(error)` (reads
      `extensions.code`), `fileStamp()` for download names.
- [ ] `labels.ts`: 10 event categories (VISIBILITY, INTERACTION, SCROLL, NAVIGATION, FORM, SEARCH, LIFECYCLE,
      FRUSTRATION, PERFORMANCE, BUSINESS), platform names, heatmap kinds (TAP, RAGE, DEAD, GESTURE, ERROR), basis
      (OBSERVED, INFERRED).
- [ ] `notify.ts`: `reportFailure` (CONFLICT: "changed by someone else, reload"), `failLoudly`, `saved` toast;
      `run.ts` runs a mutation with these toasts.
- [ ] `paged.ts`: server paging with `page_size` capped at 100; the table search box maps to `screen_name`.
- [ ] `KpiGrid.tsx` (StatCards, 1/2/4 columns, value and hint), `CountLineChart.tsx` (up to 3 series, height 260,
      `lineTrendDataset`), `RowsTable.tsx` (client rows: search, sort, page size 10), `NumberField.tsx` (an empty field
      holds NaN so zod reports "required"), `zod.ts` (`numberOrBlank`).
- [ ] `settings-form/*`: a form generated from `SettingSpec` (int, float or boolean; min, max, step; label and hint),
      a reason always required, and `changedSettings` sends only the keys that changed.
- [ ] Export (`useClickstreamExport.ts`, `ExportButtons.tsx`): CSV and JSON buttons, reason prompt, at most 10 000
      rows, downloads `clickstream-events-<stamp>.csv|json`, a "truncated" notice when the cap was hit; shown only
      with `clickstream.export`.
- [ ] `SessionsTable.tsx` + `sessions.ts`: server-paged sessions: started_at, platform, app_version, duration,
      events, errors, frustrations, entry_screen, exit_screen, replay (yes/no); switch filters has_replay,
      has_errors, has_frustration, has_recording; `fixedFlags` force a flag on (Replay tab, Errors tab); search by
      screen; row click callback.

### MCP
- Duncit: `clickstream_my_access` (the whole category needs the `mcp_access` switch and `clickstream.mcp.access`;
  destructive tools need `mcp_confirm`; reads of one person need `reason`).
- dashapp must expose: `clickstream_my_access` (read). Every clickstream tool below checks the `mcp_access` switch
  and refuses human-only permissions.

### dashapp today
- `core/platform/portals/analytics/web/src/Period.tsx` (PeriodBar with presets and platform), `Shared.tsx`
  (Loaded, Truncated, TileGrid, CountList, TrendCard), `api.ts`, `format.ts`; `ui/src/kit/display.tsx` (Card, Stat,
  StatusChip, Empty, Problem, Loading, CodeBlock, KeyValues), `ui/src/kit/FormDialog.tsx`, `ui/src/charts/*`.
- Engine roles are only owner / admin / member (`engine/src/tenancy.rs`); MCP calls are audited in `_mcp_audit`
  (`engine/src/mcp.rs`) but page reads are not.
- Status: **missing**.
- Gaps: no clickstream sections or navigation group; no fine-grained permission set, grants or human-only rule; no
  `my-access` route; no reason prompt or `DATA_ACCESS` audit of person reads; no URL tabs with per-tab permission and
  error boundary; no FEATURE_DISABLED / FORBIDDEN states; no spec-driven settings form; no CSV/JSON row export; no
  shared server-paged sessions table with flag switches.

---

## Group 2: collection-pipeline — what apps send and what the server keeps

Routes (server, no console page): `query clickstreamClientConfig` (apps), `POST /clickstream/replay`,
`POST /clickstream/recording`, and the event ingest that writes `AppEventModel` / `AppSessionModel`.
Sources: `cs-server/ingest/clickstreamGate.ts`, `clickstreamIngest.ts`, `clickstreamMicro.ts`, `sampling.ts`;
`cs-server/replay/clickstreamReplay.router.ts`, `clickstreamReplay.ingest.ts`, `clickstreamRecording.ingest.ts`,
`clickstreamReplay.model.ts`; `cs-server/storage/clickstreamBlobs.ts`; `cs-server/clickstream.registry.ts`;
`cs-server/config/clickstreamConfig.effective.ts`, `clickstreamConfig.resolve.ts`, `clickstreamConfig.flags.ts`,
`versionMatch.ts`; `cs-server/README.md`.
Size: 0 components (server only); every page group depends on it.

### Client configuration (what an app asks before it collects)
- [ ] One answer per platform, app version, segment and person: collecting yes/no, killed, sample rate, replay sample
      rate, every switch on/off, disabled event names, recorded screens, excluded screens and components, limits
      (batch size, flush interval, queue, per-session and per-person-day caps, payload bytes, slow API ms), config
      version, refresh seconds and TTL seconds (`clickstreamConfig.effective.ts`).
- [ ] Resolution order: defaults, then global settings, then GLOBAL rules, PLATFORM, APP_VERSION (`versionMatch.ts`
      ranges), SEGMENT, USER; OFF always wins; the kill switch turns everything off; a platform switch off stops that
      platform (`PLATFORM_SWITCH` map, web follows the mWeb switch).
- [ ] dashapp: a public route keyed by the source's ingestion key (`GET /api/analytics/clickstream/config?platform=
      &version=&user=`), rate limited, cached by version.

### Server gate (the server repeats the app's decisions)
- [ ] Every event is checked again (`clickstreamGate.ts`, pure function): drop reasons DISABLED, EXCLUDED_SCREEN,
      EXCLUDED_COMPONENT, PAYLOAD (too large), QUOTA (daily quota spent), SAMPLED_OUT, SESSION_CAP, THROTTLED.
- [ ] Event priority from the registry: ESSENTIAL, NORMAL, VERBOSE; throttle WARNING pauses VERBOSE events and
      capture, CRITICAL keeps only ESSENTIAL events (`scheduler/clickstreamJobs.monitor.ts`).
- [ ] Sampling decided once per session (`ingest/sampling.ts`) so a session is either fully kept or fully dropped;
      replay has its own rate.
- [ ] Ingest stats per day and platform: received, stored, dropped by reason, bytes (read by tracking health and
      storage growth).

### Event shape and registry
- [ ] About 120 registered events (`clickstream.registry.ts`) each with category (10 categories), feature switch,
      priority, data class (BASIC kept 395 days, RAW, PERFORMANCE, ERROR) and description.
- [ ] Micro fields per event (`clickstreamMicro.ts`): component id, label, duration ms, action status, error code,
      network type, tap x/y, viewport, orientation, layout key (layout version, device class, orientation), scroll
      depth, entity type and id, campaign id / UTM.
- [ ] Sessions roll-up (`AppSessionModel`): started_at, ended_at, platform, app version, device model, OS, viewport,
      network, events, errors, frustrations, entry and exit screens, has_replay, has_recording.

### Replay and recording ingest (`cs-server/replay/*`)
- [ ] `POST /clickstream/replay`: one chunk per call, kind DOM (rrweb events), UI_STATE (wireframe deltas) or
      SNAPSHOT (hierarchy); `data` or `data_gzip_b64`; at most 512 000 bytes gzipped (TOO_LARGE otherwise); sequence
      numbers so gaps can be shown; replay quota read with a 60 s cache; stored as a blob; marks the session
      `has_replay`.
- [ ] `POST /clickstream/recording`: JPEG frame batches of a screen recording, with consent, never on an excluded
      screen, inside every recording limit (fps, duration, bytes, per person per day, per day, upload size, Wi-Fi
      only, minimum battery, error-triggered recordings).
- [ ] Blob store (`clickstreamBlobs.ts`): files kept apart from record uploads, deleted by retention and by bulk
      deletion, orphan cleanup job.

### MCP
- Duncit: none (`clickstreamClientConfig` is denylisted; `clickstream_get_effective_config` is the preview, Group 9).
- dashapp must expose: none beyond Group 9's `clickstream_get_effective_config`.

### dashapp today
- `core/platform/portals/analytics/server/src/ingest.rs`, `routes.rs` (`POST /api/analytics/ingest`), `store.rs`
  (`_product_events`, `_product_sessions`, `_ingest_keys`): batches of 1–50 events, `clientEventId` dedup, 7-day
  maximum age, 5-minute clock clamp, privacy redaction of secret and personal properties, platforms web, mweb, ios,
  android, desktop, server; keys per source (`Tracking.tsx`).
- Status: **shallow**.
- Gaps: no client configuration endpoint; no server gate, sampling, kill switch or throttle; no event registry,
  category, priority or data class; no stored component id, action status, error code, network type, tap
  coordinates, viewport, orientation or layout key (heatmaps and root cause cannot be computed); no ingest counters
  by drop reason; no replay or recording endpoints and no blob store for chunks and frames; session roll-up lacks
  device, viewport, frustration count and replay/recording flags.

---

## Group 3: overview — summary KPIs and tracking health

Routes: `/clickstream/overview?selectedtab=summary`, `?selectedtab=health`.
Sources: `pages/clickstream/overview/OverviewPage.tsx`, `OverviewSummary.tsx`, `TrackingHealth.tsx`, `queries.ts`;
product `ProductFilterBar` and `useProductFilter`; `common/KpiGrid.tsx`; `packages/ui` DistributionCard.
Server: `cs-server/analytics/clickstreamOverview.ts`, `clickstreamHealth.ts`, `clickstreamAnalytics.resolver.ts`.
Size: 3 components.

### Summary tab (`clickstream.analytics.global.view`)
- [ ] Filter bar (product `ProductFilterBar`): period presets 7, 30, 90 days, 12 months, a calendar month or a
      custom range; platform select; held in the URL.
- [ ] 8 KPIs (`OverviewSummary.tsx`, `getClickstreamOverview`):
  - [ ] Events: count of stored events in the period.
  - [ ] Active users: distinct identities (person id, else device id).
  - [ ] Sessions: distinct sessions.
  - [ ] Average session: mean session duration.
  - [ ] Conversion: active people with a goal outcome ÷ active people, hint "<n> converted" (Duncit: POD_JOINED or
        PAYMENT_SUCCEEDED; dashapp: the configured goal outcomes).
  - [ ] Drop-off: sessions with at most one screen view ÷ sessions.
  - [ ] Frustration events: count of FRUSTRATION category events (rage, dead, excessive back).
  - [ ] Storage: total bytes, hint "<n>% of quota".
- [ ] Three distribution cards: platforms, top screens, top components (count and share bars).
- [ ] Empty state when nothing was collected in the period.

### Health tab (`clickstream.analytics.global.view`)
- [ ] `getClickstreamTrackingHealth(days: 1)` (server span 1–90 days).
- [ ] Chips: config version, killed (error tone when the kill switch is on), throttle level (NONE, WARNING,
      CRITICAL).
- [ ] Table per platform: platform, status (OK green; QUIET warning when no event in 24 h; DISABLED when the
      platform switch is off), last_event_at, received, stored, bytes, dropped by reason (one chip per reason with
      its count).
- [ ] `versions_last_24h` is fetched but not shown in Duncit; dashapp shows it as an "App versions seen" list.

### Server
- [ ] Overview counts by identity (person, else device); conversion and drop-off as above
      (`clickstreamOverview.ts`).
- [ ] Health status rules and per-day, per-platform ingest stats (`clickstreamHealth.ts`).

### MCP
- Duncit: `clickstream_get_overview`, `clickstream_get_tracking_health`.
- dashapp must expose: `clickstream_get_overview` (read, filter args), `clickstream_get_tracking_health` (read,
  `days` 1–90).

### dashapp today
- `core/platform/portals/analytics/web/src/ProductOverview.tsx` and `server/src/product.rs` (`overview`,
  `figures`): events, sessions, active users, signed-in users, screen views, clicks, average session, bounce rate,
  events per session, errors, compared with the period before; top events, top screens, platforms, versions.
  `Tracking.tsx`: sources and ingestion keys, no health.
- Status: **shallow**.
- Gaps: no conversion KPI (goal outcomes), no frustration KPI, no storage KPI or quota; no top components; no
  tracking health tab (per-platform status OK / QUIET / DISABLED, last event, received vs stored, dropped by reason,
  bytes, config version, kill and throttle chips, versions seen).

---

## Group 4: activity — live, person, global, event explorer, journeys, sessions

Routes: `/clickstream/activity?selectedtab=live|user|global|events|journeys|sessions`.
Sources: `pages/clickstream/activity/ActivityPage.tsx`, `LiveActivityTab.tsx`, `UserActivityTab.tsx`,
`GlobalActivityTab.tsx`, `EventExplorerTab.tsx`, `JourneysTab.tsx`, `event-columns.ts`, `queries.ts`; product
`EventTimeline` (CLIENT / SERVER chip), `UserSearch`; `common/PersonGate.tsx`, `SessionsTable.tsx`,
`ExportButtons.tsx`, `CountLineChart.tsx`, `KpiGrid.tsx`.
Server: `cs-server/analytics/clickstreamActivity.ts`, `clickstreamJourney.ts`, `clickstreamPerformance.ts`,
`clickstreamAnalytics.resolver.ts`, `cs-server/data/clickstreamExport.ts`.
Size: 6 components.

### Live tab (`global.view`, switch `live_activity`)
- [ ] `getClickstreamLiveActivity(minutes: 5, limit: 50)` polled every 10 s (server: minutes 1–60, limit 1–200);
      polling stops on FEATURE_DISABLED.
- [ ] Chip "<n> active sessions", "since <time>", and an EventTimeline: time, event name, CLIENT / SERVER chip,
      screen, component, label, platform.

### Person tab (`analytics.user.view`)
- [ ] PersonGate (search, reason, chip); `getClickstreamUserActivity(user_id, reason, limit: 200)` (server default
      100, max 300; reason required; `DATA_ACCESS` audit).
- [ ] KPIs: events, sessions, first seen, last seen; distribution by event (top 30); EventTimeline of the newest
      events.

### Global tab (`global.view`)
- [ ] `getClickstreamGlobalActivity`: buckets by HOUR when the period is 7 days or less, otherwise by DAY; line chart
      of events; distribution of totals by category.

### Event explorer tab (`global.view`)
- [ ] Filters: category select (all, or one of 10), event name (text, debounced 400 ms), component (text), screen
      (table search box); filters reset the page to 1.
- [ ] `queryClickstreamEvents` server-paged (page size up to 100); columns (`event-columns.ts`): when, event,
      category, screen, component, platform, app version, duration, error code. No sort (newest first).
- [ ] Event fields fetched (`queries.ts` EVENT_FIELDS): id, event_name, category, occurred_at, user_id, session_id,
      platform, app_version, screen_name, component_id, label, duration_ms, action_status, error_code.
- [ ] Export CSV / JSON of the current filter (with `clickstream.export`, switch `data_export`): reason, at most
      10 000 rows, truncated notice, `EXPORT` audit.
- [ ] Empty state: "No events match these filters."

### Journeys tab (`global.view`, switch `journey`)
- [ ] `getClickstreamUserJourney` without a person: transitions table from, to, count (an empty "from" reads
      "Session start"; at most 100 transitions) and exit screens distribution (top 15, from `app_background`).
- [ ] Per person (PersonGate, reason, audited): up to 50 sessions, newest first, each a card with platform, start,
      end and numbered steps (screen, event, time, duration; at most 60 steps, built from screen_view,
      app_background, app_foreground) and a "truncated" alert when cut.

### Sessions tab (`global.view`)
- [ ] SessionsTable with switches replay, errors, frustration; a row opens
      `/clickstream/sessions?selectedtab=replay&session=<id>` when the person holds `replays.view` (otherwise rows
      are not clickable).

### Server (also served to MCP only)
- [ ] `userInterests` (no page): weights click 3, view 2, impression 1, by entity type and id (`clickstreamJourney.ts`).
- [ ] `ignoredContent` (no page): presented or seen but never clicked, limit at most 200.
- [ ] `componentPerformance` (no page): sort CLICKS, RAGE or IGNORED; impressions, clicks, CTR, rage rate.

### MCP
- Duncit: `clickstream_get_live_activity`, `clickstream_get_user_activity`, `clickstream_get_global_activity`,
  `clickstream_query_events`, `clickstream_get_user_journey`, `clickstream_get_user_interests`,
  `clickstream_get_ignored_content`, `clickstream_get_component_performance`, `clickstream_list_sessions`.
- dashapp must expose the same nine (all read; person-scoped ones take `reason` and write `DATA_ACCESS` audit).

### dashapp today
- `core/platform/portals/analytics/web/src/Events.tsx` (event names with count, people, last sent; latest rows of
  one event: when, who, platform, screen, session), `Sessions.tsx` (sessions list and a timeline dialog), `Users.tsx`
  (people list and a profile with daily time and latest events), `Screens.tsx` (screen detail: came from, went to,
  clicked here); server `product.rs`, routes `events`, `sessions`, `sessions/{id}`, `users`, `users/{actor}`.
- Status: **shallow**.
- Gaps: no live tab or polling; no reason prompt or audit on person reads; no global activity by hour/day with
  category totals; no event explorer with category / name / component / screen filters, server paging and
  CSV/JSON export; no event category, component id, label, action status or error code columns; no global
  screen-to-screen transitions table or exit screens; no per-person journey cards with numbered steps; no sessions
  switches (replay, errors, frustration) or link into replay; no interests, ignored content or component
  performance reads.

---

## Group 5: heatmaps — screens, components, platform and version compare

Routes: `/clickstream/heatmaps?selectedtab=screens|components|platforms|versions`.
Sources: `pages/clickstream/heatmaps/HeatmapsPage.tsx`, `ScreenHeatmapTab.tsx`, `ComponentHeatmapTab.tsx`,
`CompareHeatmapsTab.tsx`, `HeatmapCanvas.tsx`, `HeatmapControls.tsx`, `ScreenPicker.tsx`, `ScrollDepth.tsx`,
`heatmap-draw.ts`, `component-boxes.ts`, `queries.ts`.
Server: `cs-server/heatmap/clickstreamHeatmap.grid.ts`, `clickstreamHeatmap.aggregate.ts`,
`clickstreamHeatmap.read.ts`, `clickstreamHeatmap.model.ts`, `clickstreamHeatmap.resolver.ts`,
`clickstreamHeatmap.schema.ts`, `clickstreamHeatmap.background.ts` (simulator capture, dropped).
Size: 8 components.

### Screens tab (`clickstream.heatmaps.view`)
- [ ] List (`listClickstreamHeatmaps`, limit 100): screen, layout key, touches, platforms; empty state.
- [ ] A row opens the detail: kind select TAP, RAGE, DEAD, GESTURE, ERROR; intensity slider 0.5–4, step 0.5;
      "Export PNG" (canvas to PNG, `heatmap-<screen>-<stamp>.png`); chips total touches, source ROLLUP or RAW,
      "no background".
- [ ] Canvas 360 px wide over the screen's background image (`HeatmapCanvas.tsx`); height = background aspect ×
      rows ÷ rows per screen, or square cells without a background (`heatmap-draw.ts` `canvasHeight`).
- [ ] Cell drawing: strength = min(1, |count| ÷ max × intensity); alpha = 0.15 + strength × 0.75; warm colour ramp.
- [ ] Scroll depth (`ScrollDepth.tsx`): one bar per band: band, share of sessions that reached it, sessions.

### Components tab (`heatmaps.view`)
- [ ] Screen picker (free-text autocomplete over listed screens, `ScreenPicker.tsx`); metric select exposure,
      attention, ignored; note "attention is a proxy (time visible), not eye tracking".
- [ ] Boxes canvas: each component's bounds scaled to the canvas (`component-boxes.ts` `placeBoxes`), coloured by
      the metric.
- [ ] Table: component, impressions, clicks, exposure ms, attention, "ignored" chip (seen, never clicked).

### Platforms and versions compare tabs (`heatmaps.view`)
- [ ] Left and right pickers: platform selects (default android vs ios) or free-text app versions; same screen and
      kind for both.
- [ ] Shows both heatmaps side by side and a diff canvas (right minus left; cool colour negative, hot positive) with
      a note on how to read it (`compareClickstreamHeatmaps`); kind, intensity and PNG export of the diff
      (`heatmap-diff-<screen>-<stamp>.png`).

### Server
- [ ] Grid 40 columns × 80 rows per screen height in portrait (22 in landscape), up to 10 screens tall
      (`clickstreamHeatmap.grid.ts`); layout key = layout version | device class | orientation.
- [ ] `heatmap_aggregation` job every 30 min rolls taps into cells and scroll bands for yesterday and today; reads
      use ROLLUP rows, else RAW events (`clickstreamHeatmap.read.ts`).
- [ ] `data_compression` folds cells older than 90 days into weekly rows; heatmap aggregates kept 365 days, raw 30.
- [ ] `generateClickstreamHeatmap` rebuilds cells for a range of at most 31 days; `getClickstreamHeatmap` also
      filters by device type and segment.
- [ ] Switches `heatmap_collection` (apps send taps) and `heatmap_processing` (jobs and reads).
- [ ] Dropped: background capture from a simulator session; dashapp: a `screen-backgrounds` record (screen, layout
      key, image file) chosen as the canvas background.

### MCP
- Duncit: `clickstream_list_heatmaps`, `clickstream_get_heatmap`, `clickstream_get_component_heatmap`,
  `clickstream_compare_heatmaps`, `clickstream_generate_heatmap`, `clickstream_capture_heatmap_background`
  (dropped).
- dashapp must expose: `clickstream_list_heatmaps`, `clickstream_get_heatmap`, `clickstream_get_component_heatmap`,
  `clickstream_compare_heatmaps` (read); `clickstream_generate_heatmap` (write); the generic record tools cover
  `screen-backgrounds` (list, get, create, update, delete).

### dashapp today
- Nothing: dashapp stores no tap coordinates or layout keys (`ingest.rs` `EventIn`).
- Status: **missing**.
- Gaps: every item above: coordinates in ingest, grid aggregation job, rollup/raw reads, scroll bands, component
  bounds, screens list, heatmap canvas with kinds and intensity, PNG export, component metrics, platform and version
  compare with diff, background images, compression.

---

## Group 6: sessions-replay — session replay, screen recordings, error sessions

Routes: `/clickstream/sessions?selectedtab=replay` (with `&session=<id>`), `?selectedtab=recordings`,
`?selectedtab=errors`. (`?selectedtab=simulator` excluded.)
Sources: `pages/clickstream/sessions/SessionsPage.tsx`, `ReplayTab.tsx`, `RecordingsTab.tsx`, `FramePlayer.tsx`,
`queries.ts`, `replay/ReplayView.tsx`, `ReplayPlayer.tsx`, `DomStage.tsx`, `WireframeStage.tsx`,
`ComponentInspector.tsx`, `ReplayTimeline.tsx`, `PlayerControls.tsx`, `player-state.ts`, `replay-data.ts`,
`usePlayerClock.ts`, `useReplayChunks.ts`; `common/SessionsTable.tsx`; rrweb-player.
Server: `cs-server/replay/clickstreamSessions.ts`, `clickstreamSessions.resolver.ts`, `clickstreamSessions.schema.ts`,
`clickstreamReplay.model.ts`, `cs-server/storage/clickstreamBlobs.ts`.
Size: 13 components (11 ported; `SimulatorTab.tsx` and `SimulatorResults.tsx` dropped).

### Replay tab (`clickstream.replays.view`, switch `session_replay`)
- [ ] SessionsTable with `has_replay` fixed on and switches errors, frustration; a row, or the deep link
      `?session=<id>`, opens the reason prompt, then the replay; closing clears `session` from the URL.
- [ ] `getClickstreamSessionReplay(session_id, reason)` (`DATA_ACCESS` audit) answers chunk list, fidelity, device
      and events.
- [ ] Header chips: fidelity (DOM_RECONSTRUCTION, WIREFRAME, EVENTS_ONLY), completeness %, missing chunks, sequence
      gaps; alerts listing gap ranges and "replay truncated".
- [ ] Chunks (`useReplayChunks.ts`, `replay-data.ts`): each chunk is gzip JSON; DOM chunks hold rrweb events,
      UI_STATE and SNAPSHOT chunks hold wireframe deltas; loaded in sequence order with progress.
- [ ] Player (`ReplayPlayer.tsx`): DomStage (rrweb Replayer in an iframe sized to the recorded viewport) or
      WireframeStage (320 px canvas drawing component boxes from the deltas; clicking a box picks a component).
- [ ] Component inspector (`ComponentInspector.tsx`): picked component id, position, size; the current event's
      name, screen, component, type and error code.
- [ ] Timeline (`ReplayTimeline.tsx`): a track with markers ERROR, NETWORK, PERFORMANCE, FRUSTRATION; clicking a
      marker seeks; 100 ms step.
- [ ] Controls (`PlayerControls.tsx`, `player-state.ts`, `usePlayerClock.ts`): previous event, play / pause, next
      event, speed 0.5 / 1 / 2 / 4, skip inactivity (a gap over 3 000 ms jumps to 500 ms before the next event).
- [ ] Device card: platform, app version, model, OS, viewport, network. Events list under the player, highlighted at
      the play head.

### Recordings tab (`clickstream.recordings.view`, human only, switch `screen_recording`)
- [ ] Server-paged table (`listClickstreamRecordings`): started, screen, platform, frames, bytes, trigger, status.
- [ ] A row asks for a reason, then the recording view (`getClickstreamRecording`, audited): chips screen, fps,
      stop reason; `FramePlayer.tsx` plays the JPEG frames at the recorded fps with play / pause.

### Errors tab (`global.view`)
- [ ] SessionsTable with `has_errors` fixed on and only a replay switch; rows open the replay like the Replay tab
      when the person holds `replays.view`.

### Server
- [ ] `listClickstreamSessions` (paged, flags), `getClickstreamSession(session_id, reason)`,
      `getClickstreamSessionTimeline(session_id, reason)` (at most 2 000 events), both audited (MCP only, no page).
- [ ] Replay fidelity: DOM when DOM chunks exist, WIREFRAME when only UI_STATE / SNAPSHOT, otherwise EVENTS_ONLY;
      completeness from received vs expected sequence numbers.
- [ ] Retention: replay 7 days, recordings 3 days, snapshots 7 days (Group 8 jobs delete chunks and blob files).
- [ ] Sanitized session report (`exportClickstreamSessionReport`, kept without simulator fields): session, device,
      events with personal fields removed, as JSON, reason required.

### MCP
- Duncit: `clickstream_list_sessions`, `clickstream_get_session`, `clickstream_get_session_timeline`,
  `clickstream_get_session_replay`, `clickstream_list_recordings`, `clickstream_get_recording`,
  `clickstream_export_session_report`; dropped with the simulator: `clickstream_get_simulator_status`,
  `clickstream_generate_test_case`, `clickstream_replicate_session`, `clickstream_replay_event`,
  `clickstream_reproduce_error`, `clickstream_compare_session`.
- dashapp must expose: `clickstream_list_sessions`, `clickstream_get_session`, `clickstream_get_session_timeline`,
  `clickstream_get_session_replay` (metadata and event markers, not raw chunks), `clickstream_export_session_report`
  (read, all with `reason` for one session). `clickstream_list_recordings` / `clickstream_get_recording` are not
  exposed over MCP (human-only permission).

### dashapp today
- `core/platform/portals/analytics/web/src/Sessions.tsx`: sessions list (started, who, platform, time, screens,
  errors, path) and a dialog with the session's event timeline; `server/src/routes.rs` `sessions`,
  `sessions/{id}`.
- Status: **missing** (only the plain session list and timeline exist).
- Gaps: no replay chunk storage or player (DOM and wireframe), inspector, marker timeline, speed and skip-inactivity
  controls, fidelity and completeness, device card; no screen recordings or frame player; no errors / frustration /
  replay switches on the session list; no reason prompt or audit; no sanitized session report.

---

## Group 7: intelligence — funnels, drop-off, insights, adoption, retention, attribution, UX, root cause, predictions

Routes: `/clickstream/intelligence?selectedtab=funnels|dropoff|insights|adoption|retention|attribution|ux|root-cause|predictions`.
Sources: `pages/clickstream/intelligence/IntelligencePage.tsx`, `FunnelTab.tsx`, `DropoffTab.tsx`, `InsightsTab.tsx`,
`AdoptionTab.tsx`, `RetentionTab.tsx`, `AttributionTab.tsx`, `UxQualityTab.tsx`, `RootCauseTab.tsx`,
`PredictionsTab.tsx`, `queries.ts`; product funnels `FunnelForm`, `StepRow`, `FunnelResult`; retention
`cohort-columns`.
Server: `cs-server/analytics/clickstreamFunnels.ts`, `clickstreamCompare.ts`, `clickstreamPerformance.ts`,
`cs-server/intelligence/clickstreamInsights.ts`, `clickstreamRootCause.ts`, `clickstreamSignals.ts`,
`clickstreamSignalRows.ts`.
Size: 10 components. Every tab needs `clickstream.analytics.global.view`.

### Funnels tab
- [ ] Funnel form (product `FunnelForm`, `StepRow`): 2–8 steps; step kind SCREEN, EVENT, ELEMENT or OUTCOME
      (server-verified outcome); value per step; window 1–30 days; starter funnel prefilled (dashapp: app_open,
      sign_up, purchase).
- [ ] Result (`FunnelResult`, `getClickstreamConversionFunnel`): per step entered, % from previous, % from start,
      dropped, median time to the step.

### Drop-off tab
- [ ] Goal flow KPIs: started, completed, abandoned (Duncit: pod bookings within 2 h; dashapp: configured start and
      outcome events and window).
- [ ] Screens table: screen, sessions, exits, exit rate; distribution of the screens where the goal flow was
      abandoned (`getClickstreamDropoffAnalysis`).

### Insights tab (switch `behaviour_intelligence`)
- [ ] Insight cards (`getClickstreamBehaviourInsights`): title, basis chip (OBSERVED / INFERRED), severity, confidence,
      sample size, evidence lines; a note that insights are associations, not causes.
- [ ] Kinds and thresholds (`clickstreamInsights.ts`): HIGH_EXIT_SCREEN (exit rate at least 2× the median, at least 50
      views), SLOW_SCREEN (p90 load over 3 000 ms), RAGE_CLICKS (rate at least 0.1, at least 20 clicks), DEAD_CLICKS,
      SEARCH_NO_RESULTS (at least 20%), ERROR_INCREASE (more than 1.5× the previous period), UNDERUTILIZED_FEATURE,
      goal-flow abandonment (generic form of BOOKING_ABANDONMENT); confidence = min(0.95, 1 − 1 ÷ √n); sorted by
      severity, then confidence.
- [ ] Nightly `behaviour_intelligence_processing` job saves the last 7 days of findings.

### Adoption tab
- [ ] Text "<n> active people"; table feature, people, adoption share, "underused" chip below 5%
      (`getClickstreamFeatureAdoption`); dashapp reads features from the `product-features` catalogue (screens and
      events per feature).

### Retention tab
- [ ] Basis toggle FIRST_SEEN / SIGNED_UP; granularity DAY / WEEK (`getClickstreamRetentionCohorts`).
- [ ] Cohort heat grid (cohort, size, one coloured cell per offset) with an average row.
- [ ] Segments distribution (`getClickstreamCohorts`): power (10+ sessions), regular (3–9), casual (1–2).

### Attribution tab (switch `campaign_attribution`)
- [ ] Basis text; table campaign, source, sessions, people, converted, conversion rate (campaign id / UTM; at most
      200 campaigns; conversions = goal outcomes) (`getClickstreamCampaignAttribution`).

### UX quality tab
- [ ] KPIs overall score, frustration events, rage rate; screens table score, views, confidence (screens with at
      least 20 views) (`getClickstreamUxQuality`).
- [ ] Score = 100 − (30 × exit rate + 30 × frustration rate × 5 + 25 × error rate × 10 + 15 × p90 ÷ 6 000); overall
      weighted by views (`clickstreamSignals.ts`).
- [ ] Distributions by frustration kind, screen and component (`getClickstreamFrustrationAnalysis`: rage click rate).

### Root cause tab (switch `behaviour_intelligence`; AI part `ai_root_cause`)
- [ ] Inputs: event name and error code (both optional; none = render_error, app_crash, network_failure,
      navigation_failed); action status (MCP).
- [ ] KPIs failures and sampled failures (cap 5 000).
- [ ] Factors table (`clickstreamRootCause.ts`): dimension (platform, app version, screen, previous screen, device
      type, OS version, network), value, failures, failure share, baseline share (screen views), lift (kept when at
      least 1.5 and at least 5 failures), confidence; top 15 by lift.
- [ ] Preceding trails: the 3 steps before each of up to 200 sampled failures in the same session (30 min lookback),
      top 10 with counts ("event@screen#element > ...").
- [ ] Note "correlations, not confirmed causes"; AI section (summary, up to 5 hypotheses, up to 5 next steps) only
      while `ai_root_cause` is on; AI failure leaves the statistical answer.

### Predictions tab (switch `predictive_analytics`)
- [ ] Chips basis (INFERRED), method, people scored; a "heuristic, not a trained model" warning.
- [ ] At-risk table and likely-to-convert table (threshold 0.5): person, churn, conversion, idle days, frustration.
- [ ] Churn = 0.5 × idle days ÷ 14 + 0.35 × activity decline + 0.15 × frustration ÷ 10; conversion from goal
      outcomes and idle time (`clickstreamSignals.ts`).

### Server (MCP only, no page)
- [ ] `getClickstreamScreenPerformance`: views, p50 and p90 load time, exit rate.
- [ ] `compareClickstreamPlatforms` (measures by platform) and `compareClickstreamPeriods` (against the previous
      period of the same length, % change).
- [ ] `getClickstreamSignal(kind)`: rows key, count, second, rate with a note; kinds NETWORK (failure rate by network
      type), FRAUD (devices with 4 or more accounts; sessions faster than 5 events per second), and the generic
      forms of NOTIFICATIONS, CRM_WORKFLOW, AB_TESTS, RAILS.

### MCP
- Duncit: `clickstream_get_conversion_funnel`, `clickstream_get_dropoff_analysis`,
  `clickstream_get_behaviour_insights`, `clickstream_get_feature_adoption`, `clickstream_get_retention_cohorts`,
  `clickstream_get_cohorts`, `clickstream_get_campaign_attribution`, `clickstream_get_ux_quality`,
  `clickstream_get_frustration_analysis`, `clickstream_get_root_cause_analysis`, `clickstream_get_predictions`,
  `clickstream_get_screen_performance`, `clickstream_compare_platforms`, `clickstream_compare_periods`,
  `clickstream_get_signal`.
- dashapp must expose the same 15 (read), plus `clickstream_get_goals` / `clickstream_update_goals` (goal outcomes
  and goal flow, write with reason); feature catalogue through the generic record tools on `product-features`.

### dashapp today
- `core/platform/portals/analytics/web/src/Funnels.tsx` (`POST funnel`, 2–8 steps, window days, saved `funnels`
  records) and `Retention.tsx` (`GET retention?basis=first-seen|signed-up&weekly=`); `server/src/product.rs`
  (`compute_funnel`, `compute_retention`, median time); `Screens.tsx` exit and bounce rates.
- Status: **shallow** (funnels and retention only).
- Gaps: funnel step kinds ELEMENT and OUTCOME and % from start / dropped columns; no goal outcomes or goal flow
  configuration; no drop-off tab; no insights engine, thresholds, confidence or nightly snapshot; no feature catalogue
  or adoption; no retention segments (power / regular / casual) or average row; no campaign attribution; no UX score,
  frustration analysis, p50/p90 load time; no root cause (lift factors, trails, AI reading); no predictions; no
  platform / period compare or signals.

---

## Group 8: data-management — storage, data types, bulk delete, export, quotas, retention

Routes: `/clickstream/data?selectedtab=storage|types|delete|export|quotas|retention`.
Sources: `pages/clickstream/data/DataPage.tsx`, `StorageTab.tsx`, `DataTypesTab.tsx`, `BulkDeleteTab.tsx`,
`DeletePreview.tsx`, `DeletionProgress.tsx`, `QuotasTab.tsx`, `RetentionPolicyTab.tsx`, `delete-scope/*`
(`ConditionFields.tsx`, `DayField.tsx`, form, types), `delete-confirm/*`, `export-form/*`, `queries.ts`; product
`UserSearch`; MUI x-date-pickers DatePicker.
Server: `cs-server/data/clickstreamData.resolver.ts`, `clickstreamData.schema.ts`, `clickstreamDataTypes.ts`,
`clickstreamDeletion.scope.ts`, `clickstreamDeletion.service.ts`, `clickstreamDeletion.step.ts`,
`clickstreamDeletion.model.ts`, `clickstreamExport.ts`, `clickstreamRetention.ts`, `analyticsCollection.ts`;
`cs-server/storage/clickstreamStorage.ts`; backgroundJob runner (kind `CLICKSTREAM_DELETE`).
Size: 19 components.

### Storage tab (`global.view`)
- [ ] Throttle alert when the level is WARNING or CRITICAL: level, reason, since.
- [ ] KPIs total bytes (hint % of quota), events, sessions, files (`getClickstreamStorage`).
- [ ] Breakdown of 10 parts: raw_event, session_metadata, session_replay, screen_recording, ui_snapshot, heatmap,
      error_log, performance, aggregated, index (bytes and share).
- [ ] Growth (`getClickstreamStorageForecast`): per day, per week, monthly forecast, dropped; 30-day chart of
      received, stored and dropped.
- [ ] Resources (`getClickstreamResourceUsage`): CPU %, memory %, ingestion per minute, queue depth.

### Data types tab (`delete.preview`)
- [ ] Table (`listClickstreamDataTypes`): key, description, retention days, "field level" chip (UNSET a field rather
      than delete the row, e.g. network metadata), recoverable rows, recoverable bytes.
- [ ] 16 data types (`clickstreamDataTypes.ts`): raw_clickstream, basic_events, performance_logs, error_logs,
      heatmap_raw, network_metadata, session_metadata, session_replays, ui_snapshots, screen_recordings,
      heatmap_aggregates, scroll_aggregates, aggregated_analytics, daily_summaries, conversion_aggregates,
      behaviour_intelligence; plus temporary_exports (never written to disk).

### Bulk delete tab (`delete.preview`; executing needs `delete.execute`)
- [ ] Scope form (`delete-scope/*`):
  - [ ] Data types: multi-select, required.
  - [ ] Condition: BEFORE, AFTER, BETWEEN, OLDER_THAN, ON_DATE, SELECTED_RECORDS, SELECTED_SESSIONS, USER,
        ALL_MATCHING; default OLDER_THAN 90.
  - [ ] Conditional fields (`ConditionFields.tsx`): date (BEFORE, AFTER, ON_DATE) and from/to (BETWEEN) as
        `yyyy-MM-dd` with future days disabled (`DayField.tsx`), from before to; older-than days 1–1 095; ids
        (SELECTED_RECORDS / SELECTED_SESSIONS) split on comma, space or newline, at most 1 000; person (USER) through
        person search.
  - [ ] Optional filters: platform, app version, screen, component, event names.
  - [ ] Time zone: required (default the viewer's).
- [ ] Preview (`previewClickstreamDelete`, `DeletePreview.tsx`): scope text; timing (time zone, as of, expires in
      30 min); KPIs rows, files, bytes freed; counts table per data type: type, rows, files, bytes, action DELETE or
      UNSET; skipped types with reasons and a note; "preview only" alert; buttons Change scope and Delete now
      (disabled when nothing would go or without `delete.execute`).
- [ ] Confirm dialog (`delete-confirm/*`): type `DELETE` exactly, plus a reason (3–500).
- [ ] Progress (`DeletionProgress.tsx`, `getClickstreamDeletionStatus` polled every 3 s): status chip, progress bar,
      failures, report table per type (rows, files, bytes), Cancel (`cancelClickstreamDeletion`).
- [ ] Server rules (`clickstreamDeletion.service.ts`, `.step.ts`): the preview is stored and expires after 30 min;
      executing an already started preview returns its job; another environment's preview is refused; a background
      job deletes files before rows, in batches of 1 000; rows newer than the preview's as-of time are never
      touched; heatmap rollups are recomputed for touched days; every step is in the `DELETION` audit.

### Export tab (`clickstream.export`, switch `data_export`)
- [ ] Form (`export-form/*`): format CSV / JSON, limit 1–10 000 (default 10 000), category, screen, event names,
      period from the filter bar; reason; download with the truncated notice; `EXPORT` audit; never written to disk.

### Quotas tab (`global.view` to read, `storage.manage` to change)
- [ ] Settings form with 10 specs: max_storage_mb 100–2 000 000; max_daily_events 1 000–100 000 000;
      max_replay_mb 10–1 000 000; max_recording_mb 10–1 000 000; max_queue 100–10 000 000; max_cpu_pct 10–100;
      max_memory_pct 10–100; max_bandwidth_mb_day 10–1 000 000; warning_pct 10–99; critical_pct 20–100 (above
      warning); reason; sends only changed keys (`manageClickstreamStorageLimits`).

### Retention tab (`global.view` to read, `retention.manage` to change)
- [ ] One integer field per data type, 1–1 095 days, hint "default <n> days"; reason
      (`updateClickstreamRetention`).
- [ ] Defaults (days): basic 395, raw 30, sessions 395, replay 7, recordings 3, snapshots 7, network 7,
      performance 30, errors 30, heatmap raw 30, heatmap aggregates 365, daily summary 730, conversions 730,
      exports 1.

### MCP
- Duncit: `clickstream_get_storage`, `clickstream_get_storage_forecast`, `clickstream_get_resource_usage`,
  `clickstream_list_data_types`, `clickstream_preview_delete`, `clickstream_bulk_delete` (preview id within 30 min,
  reason, confirm), `clickstream_get_deletion_status`, `clickstream_cancel_deletion`, `clickstream_export_data`,
  `clickstream_manage_storage_limits`, `clickstream_get_retention`, `clickstream_update_retention`.
- dashapp must expose the same 12, plus `clickstream_list_deletions` (past deletion jobs, read). Writes take a reason;
  `clickstream_bulk_delete`, `clickstream_cancel_deletion` and lowering retention need `confirm: true`.

### dashapp today
- Nothing for clickstream data: `_product_events` are kept with no retention, quota, export or delete
  (`core/platform/portals/analytics/server/src/store.rs`, read cap `MAX_ROWS` 200 000).
- Status: **missing**.
- Gaps: every item above: storage accounting by part and quota, throttle, growth forecast and resource usage; data
  type registry; dry-run delete with scope conditions, preview, typed confirmation, background job with progress,
  cancel and report; bounded export; quotas and retention settings and the jobs that enforce them.

---

## Group 9: configuration-collection — switches, kill switch, platforms, limits, sampling, recording, exclusions, registry, privacy, effective config, rules

Routes: `/clickstream/configuration?selectedtab=switches|platform|features|sampling|recording|exclusions|registry|privacy|effective|rules`.
Sources: `pages/clickstream/configuration/ConfigurationPage.tsx`, `SwitchesTab.tsx`, `EmergencyCard.tsx`,
`SamplingCard.tsx`, `SettingsGroupCard.tsx`, `RulesManager.tsx`, `PrivacyTabs.tsx` (RecordingTab, ExclusionsTab,
PrivacyTab), `RegistryTab.tsx`, `EffectiveTab.tsx`, `toggle-form/*` (`UntilField.tsx`, form, types),
`sampling-form/*`, `rule-form/*`, `exclusions-form/*`, `setting-specs.ts`, `switch-names.ts`, `queries.ts`,
`useClickstreamConfig.ts`, `useConfigChange.ts`; MUI x-date-pickers DateTimePicker.
Server: `cs-server/config/clickstreamConfig.service.ts`, `.validators.ts`, `.defaults.ts`, `.resolve.ts`,
`.effective.ts`, `.store.ts`, `.present.ts`, `.model.ts`, `.flags.ts`, `.resolver.ts`, `.schema.ts`,
`versionMatch.ts`; `cs-server/clickstream.features.ts`, `clickstream.registry.ts`.
Size: 22 components.

### Common behaviour
- [ ] The config is one versioned document (`getClickstreamConfig`); every write sends `expected_version` and a
      reason; a stale version answers CONFLICT, the page toasts "changed by someone else" and refetches
      (`useConfigChange.ts`); a successful write puts the returned config in the cache and toasts "saved".
- [ ] Every write makes a version snapshot with action, summary, reason and actor (Group 10 history) and a `CONFIG`
      audit row.
- [ ] Forms are read-only without `clickstream.config.manage`.

### Switches tab
- [ ] Emergency card (`EmergencyCard.tsx`): "Stop all collection" (`emergencyDisableClickstream`, reason) and
      "Resume" (`clearClickstreamEmergency`, reason); shows killed state, throttle level and reason.
- [ ] Switches grouped PLATFORM, COLLECTION, SESSION, INTELLIGENCE, OPERATIONS, OTHER (`groupSwitches`); each row:
      name, description, chips sensitive, collection, source (default, setting, rule); a toggle.
- [ ] Toggle dialog (`toggle-form/*`): reason (3–500), "temporary" switch, until date-time (`UntilField.tsx`,
      required when temporary, must be in the future) (`toggleClickstreamFeature`).
- [ ] Switches are disabled while the kill switch is on.
- [ ] 44 switch keys (`switch-names.ts`): master, platform_android, platform_ios, platform_mweb,
      platform_crm_android and platform_crm_ios (dashapp: one per configured platform), essential, presented,
      impression, viewed, click_touch, scroll, gesture, visibility, form_metadata, search, navigation, business,
      heatmap_collection, journey, cross_platform, rage_click, dead_click, error_tracking, network_metadata,
      performance, campaign_attribution, session_replay, ui_snapshots, ui_state_delta, screen_recording,
      simulator_reconstruction (dropped), heatmap_processing, live_activity, behaviour_intelligence,
      predictive_analytics, ai_root_cause, test_generation (dropped), data_export, mcp_access, auto_aggregation,
      auto_compression, auto_retention_cleanup, threshold_cleanup; each with group, collection flag, sensitive flag
      and staging / production defaults (`clickstream.features.ts`; production starts with essential collection
      only).

### Platform tab
- [ ] RulesManager limited to scopes PLATFORM and APP_VERSION (see Rules tab).

### Features tab
- [ ] SamplingCard (see Sampling tab) and a limits settings card with 9 specs: batch_size 1–50,
      flush_interval_ms 1 000–300 000, max_queue 20–2 000, max_events_per_session 50–50 000,
      max_events_per_user_day 100–200 000, max_payload_bytes 4 000–512 000, config_refresh_seconds 30–86 400,
      config_ttl_seconds 60–604 800, slow_api_ms 200–60 000; reason; only changed keys (`updateClickstreamConfig`).

### Sampling tab
- [ ] Sampling form (`sampling-form/*`): scope none / PLATFORM / APP_VERSION / SEGMENT; match (required when
      scoped); sample rate and replay sample rate 0–1 (at least one; sample rate required when scoped); expires at
      (optional, future); reason (`manageClickstreamSampling`; a scoped share is saved as a rule).
- [ ] RulesManager limited to scopes GLOBAL, PLATFORM, APP_VERSION, SEGMENT.

### Recording tab (`clickstream.recording_config.manage`, human only)
- [ ] Settings card: fps 1–5, resolution_scale 0.25–1 step 0.05, max_duration_seconds 5–600, max_bytes
      100 000–50 000 000, max_per_user_day 1–20, max_per_day 1–10 000, upload_max_bytes 50 000–5 000 000,
      min_battery_pct 0–100, wifi_only (boolean), error_triggered (boolean); reason.
- [ ] RulesManager limited to SCREEN rules (which screens may be recorded).

### Exclusions tab
- [ ] Chip lists of excluded screens and components.
- [ ] Form (`exclusions-form/*`): add screens, remove screens, add components, remove components (names up to 160
      characters, wildcards `*`, at least one entry, no name both added and removed); reason
      (`manageClickstreamExclusions`).
- [ ] Lifting a default privacy exclusion is allowed only to the Super Admin (dashapp: organization owner)
      (`clickstreamConfig.service.ts` line 80).

### Registry tab (`global.view`)
- [ ] Category filter; table name, category, feature (switch), priority, data class, description
      (`getClickstreamEventRegistry`).

### Privacy tab
- [ ] Sensitive switches with live / off state; excluded screens list (read only; changes in Exclusions).

### Effective tab (`global.view`)
- [ ] Inputs platform, app version, segment, person id (debounced); `getClickstreamEffectiveConfig`.
- [ ] Chips collecting, killed, sample rate, replay rate, config version; switches with their source; disabled
      events; recorded screens.

### Rules tab
- [ ] All 8 scopes: GLOBAL, PLATFORM, APP_VERSION, SEGMENT, USER, SCREEN, COMPONENT, EVENT.
- [ ] Table: scope, match, platform, switches turned on / off, sample rate, live chip (enabled, started, not expired),
      expires; row actions edit and delete (delete asks for a reason, `deleteClickstreamRule`).
- [ ] Rule form (`rule-form/*`, `saveClickstreamRule`): scope; platform; match (up to 160; GLOBAL must be `*`;
      APP_VERSION accepts ranges); turn on and turn off multi-selects (no switch in both); sample rate 0–1; starts at
      and expires at (start before expiry); enabled; reason; at least one switch or a rate; a USER rule that turns
      something on must expire within 30 days.

### MCP
- Duncit: `clickstream_get_config`, `clickstream_get_effective_config`, `clickstream_list_features`,
  `clickstream_get_event_registry`, `clickstream_update_config`, `clickstream_toggle_feature`,
  `clickstream_manage_sampling`, `clickstream_manage_exclusions`, `clickstream_save_rule`,
  `clickstream_delete_rule`, `clickstream_emergency_disable`, `clickstream_clear_emergency`.
- dashapp must expose the same 12 plus `clickstream_list_rules` and `clickstream_get_rule` (read). Writes take a
  reason and `expected_version`; `clickstream_emergency_disable`, `clickstream_delete_rule` and lifting a privacy
  exclusion need `confirm: true`; recording settings are not writable over MCP (human only).

### dashapp today
- `core/platform/portals/analytics/portal.json` module `sources` (status active / paused) and `Tracking.tsx`
  (ingestion keys); ingest privacy rules are hard-coded in `server/src/ingest.rs`.
- Status: **missing**.
- Gaps: no versioned config document with CONFLICT handling; no switches, groups, temporary toggles or kill switch;
  no collection limits, sampling or replay sampling; no recording settings; no exclusions; no event registry; no
  effective config preview; no scoped rules with expiry; no privacy-lift guard.

---

## Group 10: configuration-governance — version history, import and export, access grants

Routes: `/clickstream/configuration?selectedtab=history|import-export|access`.
Sources: `pages/clickstream/configuration/HistoryTab.tsx`, `ImportExportTab.tsx`, `AccessTab.tsx`,
`access-form/*`, `access-queries.ts`; `packages/dialogs` ConfirmDialog.
Server: `cs-server/config/clickstreamConfig.history.ts`, `clickstreamConfig.service.ts` (reset, import, rollback),
`cs-server/access/clickstreamAccess.admin.ts`, `clickstreamAccess.model.ts`.
Size: 6 components.

### History tab (`clickstream.audit.view`)
- [ ] Table (`listClickstreamConfigVersions`): version, when, action, summary, reason, by; default sort version
      descending; server paged.
- [ ] Row action Roll back (hidden on the current version; `config.manage`; reason): `rollbackClickstreamConfig`
      makes a new version equal to the old one.

### Import and export tab (`global.view`; import and reset need `config.manage`)
- [ ] Export JSON (`exportClickstreamConfig`): the config without rules that name one person; downloads
      `clickstream-config-<stamp>.json`.
- [ ] Import: file at most 1 MB, must parse as a JSON object (`isConfigJson`), reason; validated like every write;
      makes a new version (`importClickstreamConfig`).
- [ ] Reset to defaults with a reason (`resetClickstreamConfig`): features, limits, recording, quotas, privacy and
      retention back to defaults.

### Access tab (`clickstream.config.manage`)
- [ ] Roles table (`getClickstreamAccess`): role, permissions (chips), customized chip; Edit (disabled when the role
      is locked).
- [ ] People table: person, permissions, expires, granted by; Delete through a confirm dialog
      (`removeClickstreamAccess`).
- [ ] Access form (`access-form/*`, `saveClickstreamAccess`): subject type USER / ROLE; subject (person search or
      role select); permissions multi-select (human-only ones labelled); expires at (USER: required, in the future,
      within 90 days); note up to 500; every change in the `ACCESS` audit.

### MCP
- Duncit: `clickstream_list_config_versions`, `clickstream_export_config`, `clickstream_import_config`,
  `clickstream_reset_config`, `clickstream_rollback_config`, `clickstream_get_access`, `clickstream_save_access`,
  `clickstream_remove_access`.
- dashapp must expose the same 8 plus `clickstream_get_config_version` (one snapshot, read). Import, reset, rollback
  and access changes take a reason and `confirm: true`; an agent can never grant human-only permissions.

### dashapp today
- Nothing (no clickstream config, versions or grants). Engine members and roles come from the super-admin
  (`engine/src/tenancy.rs`, `MembersSection.tsx`).
- Status: **missing**.
- Gaps: version snapshots, history table, rollback, JSON export without person rules, validated import, reset to
  defaults; role permission customization, per-person grants with expiry and note, human-only labelling, access
  audit.

---

## Group 11: scheduler-audit — scheduled jobs, run history, audit logs

Routes: `/clickstream/scheduler?selectedtab=jobs|retention|history|failed|config-audit|access-audit|deletion-audit`.
Sources: `pages/clickstream/scheduler/SchedulerPage.tsx`, `JobsTab.tsx`, `RunsTab.tsx`, `AuditTab.tsx`,
`job-actions.ts`, `job-form/*` (`TimeField.tsx`, form, types), `queries.ts`; product `DetailDrawer` (right drawer,
640 px); `packages/table` rowMenuColumn; MUI x-date-pickers TimePicker.
Server: `cs-server/scheduler/clickstreamJobs.ts`, `clickstreamJobs.types.ts`, `clickstreamJobs.aggregate.ts`,
`clickstreamJobs.cleanup.ts`, `clickstreamJobs.monitor.ts`, `clickstreamSchedule.ts`, `clickstreamScheduler.admin.ts`,
`clickstreamScheduler.service.ts`, `clickstreamScheduler.model.ts`, `clickstreamAggregates.model.ts`;
`cs-server/audit/clickstreamAudit.read.ts`; the cluster scheduler (leader election).
Size: 8 components.

### Jobs tab (`global.view` to read, `clickstream.scheduler.manage` to change; Retention, History and Failed tabs
also need only `global.view`)
- [ ] Table (`listClickstreamSchedulerJobs`): label, schedule in words, status (running, disabled, paused, active),
      next run, last status, feature switch.
- [ ] Row menu (`job-actions.ts`): Edit, Pause / Resume, Enable / Disable (destructive tone), Run now, Dry run (run
      and dry run disabled while running or disabled); every action except Edit and Run asks for a reason
      (`manageClickstreamScheduler`, `runClickstreamJob`).
- [ ] Job form (`job-form/*`):
  - [ ] Kind: EVERY_MINUTES (5–59), HOURLY (minute 0–59), DAILY (time HH:mm), WEEKLY (weekday 0–6 and time),
        MONTHLY (day 1–28 and time), CRON (expression, required, up to 100).
  - [ ] Time zone (required, up to 60), window start and end (HH:mm, optional).
  - [ ] Max duration 1–240 min, batch size 100–50 000, retries 0–5, retry interval 1–1 440 min, CPU limit 10–100 %.
  - [ ] Reason; `toJobInput` sends only the fields the kind reads.
- [ ] 17 jobs with their switch and default schedule (`clickstreamJobs.ts`): expired_data_cleanup (daily 02:30),
      raw_event_cleanup (daily 03:00), session_replay_cleanup (hourly :10), screen_recording_cleanup (hourly :20),
      snapshot_cleanup (hourly :30), network_log_cleanup (daily 03:30), partition_cleanup (weekly Sunday 04:00),
      orphaned_file_cleanup (daily 04:30), heatmap_aggregation (every 30 min), analytics_aggregation (hourly :05),
      funnel_calculation (hourly :15, goal outcomes), data_compression (daily 05:00), storage_threshold_monitoring
      (every 10 min, no switch), storage_quota_enforcement (hourly :45, frees room over critical, recordings first),
      behaviour_intelligence_processing (daily 05:30), retention_analysis (weekly Monday 05:45),
      data_consistency_validation (daily 05:15, no switch); expensive jobs run in the night window.
- [ ] One runner across containers (leader election); a job whose switch is off is SKIPPED; pause, enable, run and
      cancel are in the `SCHEDULER` audit; throttle changes write `throttleChanged`.

### Retention tab
- [ ] A short explanation and a link to Data Management › Retention.

### History and Failed tabs
- [ ] Server-paged runs (`getClickstreamJobHistory`, optional job key): started, job, status chip (RUNNING,
      SUCCEEDED, FAILED, SKIPPED, CANCELLED), trigger (schedule, manual, plus "dry run"), duration, processed,
      deleted, recovered bytes, error; Failed shows FAILED runs only.
- [ ] Cancel button on RUNNING runs (`cancelClickstreamJobRun`, reason).
- [ ] Run history kept 6 months.

### Audit tabs (`clickstream.audit.view`)
- [ ] Config audit (category CONFIG), access audit (category DATA_ACCESS: every audited read of a person, replay or
      recording) and deletion audit (category DELETION) (`getClickstreamAuditLogs` by category, server paged): when,
      action, outcome, actor and kind, reason, message. dashapp adds the other categories (ACCESS, EXPORT,
      SCHEDULER, SECURITY) as a category filter on one audit tab.
- [ ] A row opens a right drawer (640 px) with scope, before and after as pretty-printed JSON.

### MCP
- Duncit: `clickstream_list_scheduler_jobs`, `clickstream_manage_scheduler`, `clickstream_run_job`,
  `clickstream_cancel_job_run`, `clickstream_get_job_history`, `clickstream_get_audit_logs`.
- dashapp must expose the same 6 plus `clickstream_get_job` and `clickstream_get_audit_log` (one entry with before
  and after) (read). Writes take a reason; Disable and cancel need `confirm: true`.

### dashapp today
- `core/platform/portals/analytics/server/src/main.rs` runs one tokio interval for alerts and mails
  (`tick`); `engine/src/lib.rs` runs an hourly file sweep; neither has a job registry, schedule kinds, history or
  controls. MCP calls are audited in `_mcp_audit` only.
- Status: **missing**.
- Gaps: job registry with switches and default schedules; schedule kinds and windows; leader election; pause,
  enable, run now, dry run, cancel; run history with statuses and counters; the 17 jobs themselves; audit log of
  config, access, deletion, export and data access with a before/after drawer.

---

## Shared building blocks the port needs

Checked against `core/platform/ui/src` (theme, shell, records, sections, `kit/` with FormDialog, Wizard, LogView,
LogDetail, CodeBlock, KeyValues, Stat, StatusChip, TrendChart, MonthCalendar, TreeEditor, FlowEditor; `charts/`
KpiTiles, SpecChart) and `core/platform/engine/src` (records, KPIs, aggregate, tenancy, events, files, ratelimit,
MCP with `McpTool::read` / `write` and reason). Only what is missing:

UI (`@dashapp/platform-ui`):
- URL tabs page frame: tabs held in `?tab=`, filtered by a permission check, an error boundary per tab, fallback to
  the first allowed tab.
- Reason prompt: a promise-based dialog asking for a reason of 3–500 characters, reused before audited reads and
  every write.
- Server-paged data table for non-record rows: columns, sort, search, page sizes, row menu, empty state
  (`RecordTable` is bound to a portal module).
- Detail drawer: a right drawer (640 px) with key values and pretty JSON, before / after view.
- Type-to-confirm dialog ("type DELETE") with a reason.
- Date-time and time fields with min / max and "must be in the future" validation, outside the record form.
- Spec-driven settings form (int / float / boolean specs with min, max, step, hint) that sends only changed keys.
- Person search autocomplete for analytics identities (debounced, at least 2 characters).
- Row export helper: CSV / JSON download from rows with a stamped file name and a truncated notice.

Engine (`portal-engine`):
- Fine-grained permissions per portal: permission keys, role defaults, per-person grants with expiry, human-only
  permissions refused to MCP / agent callers, a `my-access` answer, and a check helper for extension routes.
- Read and change audit log for extension routes (category, action, actor and kind, reason, scope, before, after)
  with a paged reader; today only MCP calls are audited.
- Scheduled job runner: job registry, schedule kinds (every N minutes, hourly, daily, weekly, monthly, cron), time
  zone and window, leader election across containers, pause / enable / run now / dry run / cancel, run history with
  statuses and counters.
- Background job queue for long operations (bulk delete): progress, cancel, report, resumable after a restart.
- Blob store for binary data that is not a record upload (replay chunks, recording frames), deleted by retention
  rather than by the 24 h orphan-file sweep.
- Versioned settings document: one document per organization with `expected_version` (409 on conflict), snapshots
  with action, summary and reason, rollback, JSON import and export.
- MCP confirmation for destructive tools: a `confirm` argument the engine requires before running a tool marked
  destructive.
