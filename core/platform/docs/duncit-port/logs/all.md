# Logs portal: every log in one read-only console (Duncit parity checklist)

This file lists everything Duncit's Logs console (`logs.duncit.com`) does, so the dashapp `logs` portal can match it
in depth: Rust extension and engine, React + MUI pages, and MCP. Each `- [ ]` line is one thing to build or check,
and names the Duncit file it comes from.

Duncit's Logs console owns almost no code. It mounts the log pages of other consoles (Tests, Tech, AI,
Communications, Finance, Legal, Analytics) at the same paths, and the server opens every one of their reads to the
`LOGS_MANAGER` role. So this checklist walks each borrowed page in full. In dashapp the logs portal is its own
microservice: it cannot read another portal's database or call its API. Every log it shows must arrive as RabbitMQ
events (the portal already subscribes to `#`) or through its own public ingest route.

Duncit is read-only. These lists were made by reading its source only. No Duncit code was built or run, and no
Duncit MCP tool was called.

## Path abbreviations

| Short | Full path |
| --- | --- |
| `LG/` | `duncit-all/portals/logs/src/` |
| `TS/` | `duncit-all/portals/tests/src/` |
| `TE/` | `duncit-all/portals/tech/src/` |
| `AI/` | `duncit-all/portals/ai/src/pages/` |
| `CM/` | `duncit-all/portals/communications/src/pages/` |
| `WA/` | `duncit-all/portals/communications/src/pages/whatsapp-page/` |
| `FN/` | `duncit-all/portals/finance/src/pages/finance/` |
| `LE/` | `duncit-all/portals/legal/src/pages/` |
| `AN/` | `duncit-all/portals/analytics/src/pages/entity-analytics/` |
| `SRV/` | `duncit-all/server/src/modules/` |
| `SRC/` | `duncit-all/server/src/` |
| `MCP/` | `duncit-all/server/src/microservices/mcp/` |
| `PKG/` | `duncit-all/packages/` |
| `I18N/` | `duncit-all/packages/i18n/src/bundles/` |
| `DA/` | `dashapp.cloud/core/platform/` |
| `DL/` | `dashapp.cloud/core/platform/portals/logs/` |

## Scope

Included: every file under `LG/` (`config/app-config.ts`, `log-pages.ts`, `main.tsx`, `routes.tsx`,
`pages/whatsapp-logs/index.tsx`, `pages/whatsapp-logs/queries.ts`) and every page `LG/log-pages.ts` re-exports:

- Tests: `TS/pages/telemetry-logs-page/`, `TS/pages/telemetry-log-detail-page/`, `TS/pages/error-logs-page/`, and the
  shared `TS/components/telemetry-delete/`, `TS/components/CopyGetApiButton.tsx`,
  `TS/components/JsonImportExportButtons.tsx`.
- Tech: `TE/pages/rate-limiting/blocked/`, `TE/pages/rate-limiting/StatsStrip.tsx`, `labels.ts`, `queries.ts`, and
  `TE/components/telemetry-identity.tsx`, `TE/components/DetailField.tsx`.
- AI: `AI/openai-logs/`, `AI/ai-monitoring/logs/` and `AI/ai-monitoring/queries.ts`.
- Communications: `CM/email-logs-page/`, `CM/msg91-otp/` (logs and settings, not analytics),
  `WA/wa-logs/`, `WA/wa-campaign-detail/`, `WA/wa-message/`, `WA/useWaCampaignActions.ts`,
  `WA/useLogCampaignParam.ts`, `WA/useWaCurrency.ts`, `WA/helpers.ts`, `WA/queries.ts`.
- Finance: `FN/payment-logs-page/`, `FN/payment-detail-page/`, `FN/user-refund-logs-page/`.
- Legal: `LE/policy-acceptance-logs-page/`.
- Analytics: `AN/` (the Logs dashboard at `/`, `LOGS_PAGE`).
- The server modules behind them, and the Duncit MCP catalog entries for them.

Where a page is also owned by another dashapp portal, a sibling checklist already covers the owner's version in
depth: `finance/payments.md` (payment logs, payment detail, refund logs), `legal/all.md` group 7 (acceptance log),
`tech/security-flags-apps.md` group 3 (rate-limit events). This file covers what the Logs console itself needs:
the read-only mirror, its own pages, and the parts the owner docs do not.

## Renames and dropped Duncit-only parts

| Duncit | dashapp |
| --- | --- |
| `LOGS_MANAGER` (`LOGS_READER`) read role on every borrowed module | Any member of the org reads the logs portal; owner or admin (`canManage`) runs imports, retention deletes and settings |
| `SUPER_ADMIN`-only "delete everything" | Organization owner only |
| Borrowed page mounted unchanged, write buttons refused server-side | Logs pages are read-only by design; a write (refund, retry, cancel, delete a send) is an "Open in <portal>" link by URL, never a call |
| SigNoz forwarding (`signoz_enabled`) | Optional forwarding to an external log store, configured as an Integrations connection |
| AiSensy (WhatsApp provider) | Whatever WhatsApp connection the Integrations portal holds |
| MSG91 OTP widget report, read live | OTP rows mirrored from the Communications `otp-logs` module (Integrations owns the MSG91 keys) |
| Razorpay ids, `DPAY-` references | Payment gateway ids carried on the mirrored payment |
| Duncit Coins, gift cards, pod monitoring | Dropped (Duncit-only). Each group says what was cut. |
| Pod booking card on a payment | Generic "booking" card (see `finance/payments.md` group 2) |
| Surfaces `NATIVE`, `MWEB`, `PORTAL`, `ADMIN_PORTAL`, `WEBSITE`, `API`, `SERVER` | Same values in lower-kebab case, as already used by `tech.rate-limit-rules` |

## How the Duncit Logs console works on every page in scope

- [ ] Every list is a `DuncitTable` (`PKG/table/src/DuncitTable/`):
  - typed column filters (text contains/equals/not-equals, number `=` `≠` `≥` `≤` between, date from/to,
    boolean, enum multi-select `in`) with active-filter chips
  - per-column sort, server paging 10/25/50/100, a search box
  - a column menu that shows and hides columns and stores the layout per `tableId` in localStorage
    (`duncit-table-cols:<id>`), plus density (`duncit-table-density:<id>`)
  - CSV or JSON download of the page or all rows, a "Table API" dialog, a change-log drawer
  - row selection, `onRowClick`, `externalFilters`, `toolbarActions`, `refetchRef`, `onQueryChange`
  - The server side is `TableQueryInput` with an allowlist per entity (`searchFields`, `sortFields`, `filterFields`).
    A field outside the allowlist is ignored.
- [ ] Dates show in the admin-configured format and time zone (`useDateFormat({ timeZoneAware: true })`,
  `@duncit/app-settings`).
- [ ] Tabs and narrowing live in the URL (`useTabParam`, `?selectedtab=`, `PKG/tabs`), so a view survives a reload and
  can be pasted to someone else. Writes use `replace`, so Back leaves the page.
- [ ] Toasts through one host (`notifySuccess`, `notifyError`, `parseApiError`, `PKG/dialogs`, `PKG/utils`).
  Destructive actions use a confirm dialog. `QueryGuard` covers loading, error and not found.
- [ ] Every string goes through `t()`. The Logs console ships the TECH, AI, WHATSAPP, MARKETING, FINANCE,
  POLICY_ACCEPTANCE, ADMIN, CLUB_ADMIN and ANALYTICS bundles as an offline fallback (`LG/main.tsx`).

## How the dashapp logs portal gets its data

The logs portal may not call another portal. Each Duncit log maps to a logs-portal module filled as follows.
`DL/portal.json` reactions already support `create` (idempotent per source record: a second event for the same
source updates the same row, `DA/engine/src/reactions.rs` `apply`) and `update`.

| Log | dashapp logs module | Filled by |
| --- | --- | --- |
| Telemetry, error logs | `telemetry` (exists) | Public ingest route on the logs extension (browsers, apps) and a `telemetry` event every Rust portal publishes. Today: import only. |
| Rate-limit blocks | `blocked-requests` (exists) | Reaction on the Tech portal's rate-limit event module once it exists (`tech/security-flags-apps.md` group 3) |
| OpenAI calls | `ai-calls` (new) | Reaction on `ai.usage.created` / `.updated` |
| AI image checks | `image-checks` (new) | Reaction on `ai.checks.created` / `.updated` |
| Email logs | `message-logs` (exists, extend) | Reaction on `communications.messages.*` (channel email), plus `integrations.deliveries.*` (today only this) |
| WhatsApp logs | `message-logs` channel whatsapp, plus `whatsapp-campaigns` (new) | Reactions on `integrations.deliveries.*` (automatic messages) and on the campaign module of the sending portal |
| MSG91 OTP logs | `otp-logs` (new) | Reaction on `communications.otp-logs.*` |
| Payment logs | `payment-logs` (exists, extend) | Reaction on `finance.payments.*` (today: `finance.invoices.updated` to paid only) |
| Refund logs | `refund-logs` (new) | Reaction on `finance.refunds.*` |
| Policy acceptances | `policy-acceptances` (new) | Reaction on `legal.acceptances.created` |
| Domain events | events store (exists) | `subscribe: ["#"]`, `store: "audit"` |
| Alert rules | `alert-rules` (exists, dashapp extra) | Created in the portal |

---

## 1. Console shell, navigation and read-only access (`shell-access`)

**Routes:** every route below; `/` is group 2.
**Source:** `LG/config/app-config.ts`, `LG/main.tsx`, `LG/routes.tsx`, `LG/log-pages.ts`,
`duncit-all/portals/logs/__tests__/unit-tests/{app-config,log-pages,routes,WhatsappLogsPage}.test.*`.
**Size:** 4 Duncit components (plus 4 unit tests).

### Screen

- [ ] Console key `logs`; accent slate (`light #cbd5e1`, `main #475569`, `hover #334155`, `active #1e293b`)
  (`LG/config/app-config.ts`).
- [ ] Sidebar groups, in this order, with these labels (`LG/config/app-config.ts`):
  - [ ] Dashboard `/`.
  - [ ] Tech: Telemetry Logs `/telemetry/logs`, Error Logs `/telemetry/error-logs`, Rate Limit Blocks
    `/rate-limiting/blocked`.
  - [ ] AI: OpenAI Logs `/openai/logs`, AI Monitoring Logs `/monitoring`.
  - [ ] Communications: Email Logs `/emails/logs`, WhatsApp Logs `/whatsapp/logs`, and a nested "MSG91 OTP Logs"
    with Logs `/msg91-otp/logs` and MSG91 Settings `/msg91-otp/settings`.
  - [ ] Finance: Payment Logs `/payment-logs`, User Refund Logs `/user-refund-logs`. (Gift Card Logs and Coin
    Transactions are dropped.)
  - [ ] Legal: Policy Acceptance Logs `/policy-acceptance-logs`.
  - [ ] Pods: Pod Monitoring (AI): dropped.
- [ ] Every borrowed page sits at the path its own console uses, so links between pages (a log row to its detail,
  a refund to its payment) keep working (`LG/routes.tsx` comment). Detail routes: `/telemetry/log/:logId`,
  `/payment-logs/:id`.
- [ ] Home is the Logs analytics dashboard (`LG/main.tsx` `home: <EntityAnalyticsPage page={LOGS_PAGE} />`).
- [ ] The console's own client errors are logged as `logs.portal.logs` (`LG/main.tsx` `logsPortal`).

### Server: access

- [ ] Console gate: `requiredRoles` `['LOGS_MANAGER']`, overridable with `VITE_REQUIRED_ROLES`
  (`LG/config/app-config.ts`). The server login gate (`portal_key logs`) admits `LOGS_MANAGER` and `SUPER_ADMIN`;
  others get "You do not have access to this portal" (`SRV/platform/e2eFlow/catalogue/gaps-staff.ts` ~3966).
- [ ] `LOGS_READER = 'LOGS_MANAGER'` (`SRC/middleware/rbac.ts:19`) is added to the read lists only: telemetry
  `LOG_READ`, rate-limit `EVENTS_READ`, OpenAI `AI_LOG_READ`, AI monitoring `SCAN_LOG_READ`, email `LOG_READ`,
  MSG91 `MSG91_LOG_READ`, WhatsApp `LOG_READ`, payment reads, `ACCEPTANCE_LOG_READ`, and the analytics entity
  `LOGS`.
- [ ] Writes never include it. Write buttons on borrowed pages still render, and the server refuses them; the
  WhatsApp log drops Duplicate (`gaps-staff.ts` 2694–2740: "LOGS_MANAGER reads borrowed logs but cannot refund,
  retry or delete").

### MCP

- Duncit builds one tool per GraphQL field (`MCP/catalog/naming.ts`: `<category>_<snake field>`). Categories for this
  area (`MCP/catalog/categories.ts`): telemetry, SigNoz, status reports and the GraphQL monitor are `logs` (444–447);
  rate limit is `tech` (486); OpenAI usage and AI monitoring are `ai` (270–279); email log, WhatsApp, AiSensy,
  campaigns and MSG91 are `communications` (361–374); payment is `finance` (200); policy acceptance is `legal`
  (309); entity analytics is `analytics` (435). Hand-written tools: `tech_runtime_health`,
  `tech_runtime_error_details` (`MCP/tools/tech/runtime-health.tools.ts`), `aisensy_*` (`MCP/tools/aisensy/`).
- [ ] dashapp: the engine's generic `describe_portal`, `list_records`, `get_record`, `summary` must work on every
  logs module, including the new ones in this file.
- [ ] dashapp: `create_record`, `update_record`, `delete_record` on mirrored modules must answer 403 (make every
  mirror `writes: "extension"`; `blocked-requests` is `writes: api` today, so anyone can forge a row).

### dashapp today: shallow

`DL/portal.json` sections: overview, explorer (custom), error-logs (custom), monitoring (custom), blocked-requests
(module), message-logs (custom), payment-logs (custom), events (events), alert-rules (module).
`DL/server/src/main.rs` registers routes only, no `mcp_tools`.

Gaps:

- [ ] No grouped sidebar (Tech, AI, Communications, Finance, Legal). Sections are a flat list.
- [ ] No AI call log, image check log, OTP log, refund log or acceptance log.
- [ ] `blocked-requests` is writable through the generic API.
- [ ] Keep the dashapp extras: the domain events store and `alert-rules` (pattern, severity, channel, recipient).

---

## 2. Logs dashboard (`logs-dashboard`)

**Route:** `/` (also Tech > Logs at `/tech/logs`, same layout id).
**Source:** `LG/main.tsx`; `AN/pages.ts` (`LOGS_PAGE`: entity `LOGS`, `dashboardId: 'analytics.logs'`),
`AN/platform-copy/logs.ts`, `AN/EntityAnalyticsPage.tsx`, `KpiTile.tsx`, `KpiTarget.tsx`, `TargetDialog.tsx`,
`analytics-target/{index,analytics-target.form,analytics-target.types}.tsx`, `TrendChart.tsx`,
`BreakdownChart.tsx`, `LeaderboardTable.tsx`, `PeriodControls.tsx`, `PageControls.tsx`, `FilterSelects.tsx`,
`OutcomeChip.tsx`, `DetailsLink.tsx`, `widgets.tsx`, `period-presets.ts`, `period-state.ts`, `chart-theme.ts`,
`format.ts`, `copy.ts`, `slice-copy.ts`, `slice-label.ts`, `queries.ts`; `PKG/dashboard` (`DuncitDashboard`).
**Server:** `SRV/platform/analytics/entity/logs.analytics.ts`, `logs.data.ts`, `entityAnalytics.resolver.ts`,
`shapes.ts`.
**Size:** 16 Duncit components (shared Analytics page kit).

### Screen

- [ ] Title "Logs dashboard". Subtitle, minus the Duncit-only logs: "Every log kept — server and app errors,
  blocked requests, AI calls, emails, WhatsApp, payments, refunds and policy acceptances — how much each grew and
  how much of it went wrong." (`I18N/analytics.ts` `page.logs`).
- [ ] Period controls (`PeriodControls.tsx`, `period-presets.ts`, `period-state.ts`):
  - [ ] Rolling 7 / 30 / 90 days or 12 months ending now.
  - [ ] Calendar: this month so far, last month, any one month, custom from/to (inclusive days, never in the
    future).
  - [ ] Compare with the previous period (default `PREVIOUS`).
- [ ] Rearrangeable widget grid, saved per person under `analytics.logs` and shared with the Tech page
  (`widgets.tsx`, `DuncitDashboard`).
- [ ] KPI tiles (`KpiTile.tsx`): value, previous value, change, colour by "higher is better", a link to the log's
  page, and a target (`KpiTarget.tsx`, `TargetDialog.tsx`):
  - [ ] Target line: "goal met" when value ≥ target (or ≤ for lower-is-better), otherwise
    "X% of target" or a ceiling text.
  - [ ] `log_entries` "Log entries": rows written to every log in the period.
  - [ ] `log_problems` "Problems logged" (lower is better): error telemetry, failed AI calls, failed image checks,
    failed emails and WhatsApp messages, failed payments.
  - [ ] `log_problem_rate` "Problem rate" (percent, lower is better): problems ÷ rows of the logs that can go wrong.
  - [ ] One tile per log, linking to it: `log_telemetry` (lower is better), `log_rate_limit` (lower is better),
    `log_openai`, `log_ai_monitoring`, `log_email`, `log_whatsapp` (automatic messages only), `log_payment`,
    `log_refund` (lower is better), `log_policy`. Each tile has its hint copy (`I18N/analytics.ts` 1399–1430).
  - [ ] Dropped: `log_gift_card`, `log_coin`, `log_pod_audit`.
- [ ] Trend charts, at most three lines each (`TrendChart.tsx`, `logs.analytics.ts` `logTrends`):
  - [ ] `log_volume`: entries and problems.
  - [ ] `log_tech`: telemetry rows, telemetry errors, rate-limit blocks. Links to telemetry.
  - [ ] `log_ai`: OpenAI calls, failed OpenAI calls, image checks.
  - [ ] `log_comms`: emails, WhatsApp messages, failed sends (email + WhatsApp problems).
  - [ ] `log_money`: payments, failed payments, refunds.
  - [ ] `log_trust`: policy acceptances (the pod lines are dropped).
  - [ ] `log_ledgers` (coins, gift cards): dropped.
- [ ] Breakdowns (`BreakdownChart.tsx`), each ordered and linking to its log:
  - [ ] `log_by_source`: rows per log, every log as a fixed slice.
  - [ ] `log_problems_by_source`: problems per log that can go wrong.
  - [ ] Per log status: telemetry level (error, warn, info, debug); rate limit mode (ENFORCE "Blocked", MONITOR
    "Monitored"); OpenAI (SUCCESS, FAILED, SKIPPED); image checks (PENDING, COMPLETED, FAILED, SKIPPED); email (SENT,
    SKIPPED, FAILED); WhatsApp (SENDING, SENT, SKIPPED, FAILED); payment (PENDING, SUCCESS "Paid", FAILED, REFUNDED);
    refund (REFUNDED "Full", SUCCESS "Partial"); policy method (signup form, social signup, account, brand consent)
    (`AN/platform-copy/logs.ts`).
- [ ] No leaderboard on this page.

### Server

- [ ] One aggregate per log (`logs.data.ts` `pipelineOf`): match the current and the previous window on the log's
  date field, convert ISO-text stamps with `$toDate` (a refund's `metadata.refunded_at` is text), group by day in the
  admin's time zone, by period and by status.
- [ ] Each log declares its date field, status field, ordered statuses, problem statuses, higher-is-better and page
  path (`LOG_SOURCES`). A ledger has no problems and is left out of the rate.
- [ ] The MSG91 OTP log is deliberately absent: the provider keeps it, Duncit stores none.
- [ ] Every widget links to its page in the Logs console (`consoleLink('logs', path)`, `linkEverything`).
- [ ] Readers: analytics roles plus `LOGS_MANAGER` (`entityAnalytics.resolver.ts`; `gaps-staff.ts` 4024).

### MCP

- Duncit: `analytics_entity_analytics` (entity `LOGS`, period, compare).
- [ ] dashapp needs `logs_dashboard` (read: days or from/to, compare → kpis with previous, trends, breakdowns).
- [ ] dashapp needs `logs_kpi_target_set` (write, owner or admin, with reason) and a read of targets.

### dashapp today: shallow

`DL/web/src/Monitoring.tsx` with `GET /o/{org}/monitoring?days=&today=` (`DL/server/src/routes.rs`) summarised by
`DL/server/src/monitor.rs`: period 1 / 7 / 30 / 90 days; 4 stats; a stacked level bar per day; top error groups;
delivery rate per channel; payments captured, failed, refunded and success rate; blocked enforced and monitored with
top rules; events by portal; alert rules matched. The overview section has `portal.json` KPIs (`errors`,
`production-errors`, `delivery-rate`, `failed-messages`, `failed-payments`, `captured`, `blocked`, `rules`,
`enabled`, `critical`) and widgets.

Gaps:

- [ ] No previous-period value or change on every tile; only `errors` has one.
- [ ] No tiles, trends or status breakdowns for AI calls, image checks, OTP, refunds and acceptances.
- [ ] No problem rate across logs; no "rows by log" breakdown.
- [ ] No targets, no calendar periods, no 12-month view, no saved layout.
- [ ] Tiles and charts do not link to their log page.
- [ ] The summary loads up to 20,000 rows per module into memory; it should aggregate in MongoDB.

---

## 3. Telemetry logs list (`telemetry-logs`)

**Route:** `/telemetry/logs?selectedtab=<level>`.
**Source:** `TS/pages/telemetry-logs-page/index.tsx`, `LogsTable.tsx`, `LogImportExport.tsx`, `log-io.ts`,
`queries.ts`; `TS/components/telemetry-delete/{TelemetryBulkBar,TelemetryDeleteButton,TelemetryDeleteDialog,DeleteDateWindow}.tsx`,
`useTelemetryDelete.ts`, `useTelemetryTableSelection.ts`, `queries.ts`, `index.ts`;
`TS/components/CopyGetApiButton.tsx`, `TS/components/JsonImportExportButtons.tsx`;
`TE/components/telemetry-identity.tsx`.
**Server:** `SRV/platform/telemetry/telemetry.resolver.ts`, `telemetry.service.ts`, `telemetry.model.ts`,
`telemetryUser.ts`.
**Size:** 16 Duncit components.

### Screen: header and tabs

- [ ] Subtitle: "Every persisted log, split by level, with the account, device and build behind each one. Only the
  levels selected in Logs Settings are stored, and rows leave when the retention window ends."
- [ ] Level tabs error / warn / info / debug, kept in `?selectedtab=` (fallback `error`) (`index.tsx`, `useTabParam`).
- [ ] A one-line blurb per tab:
  - error: "Something broke. Every one of these also rolls up into a bug."
  - warn: "Something recovered, but not the way it was meant to."
  - info: "Milestones worth keeping — sign-ins, jobs, payments."
  - debug: "Detail kept only while a problem is being chased."
- [ ] Toolbar: Export, Import, Copy GET API URL, "Delete rows…".

### Screen: table (`LogsTable.tsx`)

- [ ] `tableId` `tech-telemetry-logs-<level>`; the level is pinned as a server external filter; the table is keyed by
  level so each tab has its own layout and paging.
- [ ] Columns:
  - [ ] When (`created_at`, date filter).
  - [ ] Env: enum production / staging / localhost; chip coloured error / warning / default (`ENV_COLOR`,
    `envOptions` in `telemetry-identity.tsx`).
  - [ ] Source (text), Page, Component.
  - [ ] User (`UserCell`): "Signed out" with a person-off icon, or name over email over id.
  - [ ] Email (hidden by default).
  - [ ] Message: `error.message`, else the component; rendered as a real link to the detail page.
  - [ ] Hidden by default: Version (`client.app_version`), Platform, OS, Session, Device (`duid`), IP.
- [ ] Search placeholder "Search page, component, message or user". Default sort `created_at desc`.
- [ ] Empty text "No {level} logs inside the retention window."
- [ ] Row click opens `/telemetry/log/:id`.
- [ ] Row selection; `onQueryChange` feeds the delete scope.

### Screen: bulk and scoped delete (`TS/components/telemetry-delete/`)

- [ ] Bulk bar (`TelemetryBulkBar.tsx`): "{n} selected on this page", a "Select all {count} matching this view" link
  that turns the selection into a query-scoped delete, Clear, Delete with a destructive confirm. It resets when the
  search or filters change (`useTelemetryTableSelection.ts`).
- [ ] "Delete rows…" button (`TelemetryDeleteButton.tsx`), disabled until the table has reported its view.
- [ ] Delete dialog (`TelemetryDeleteDialog.tsx`, `DeleteDateWindow.tsx`):
  - [ ] Scope text: the filtered view, or everything.
  - [ ] Date window presets: Older than 7 days, Older than 30 days, Older than 90 days, No date limit; From / To
    date-time pickers; a warning when From is after To.
  - [ ] Live count from the server (`telemetryDeleteCount`) before the button is enabled; "Delete {count} rows".
  - [ ] A warning when the scope is everything; a role note when the person may not delete everything.
- [ ] Scope sent to the server is `{ ids }` or `{ query, from, to }` with paging and sort stripped
  (`useTelemetryDelete.ts`).

### Screen: export, import and the GET feed

- [ ] Export (`LogImportExport.tsx`, `log-io.ts`): `telemetryLogsExport(level)`, newest first, server cap 20,000.
  Downloads `duncit-logs-<level>-YYYY-MM-DD.json` as `{ duncit_logs_export: 1, level, exported_at, logs[] }` with
  `user_id` removed. Toast "There are no {level} logs to export yet" when empty.
- [ ] Import validation, refusing the whole file with an exact message when: not JSON; no `logs` array; an export
  version newer than this build; a row missing app, level, page or component.
- [ ] Import confirm "Import N logs", then `importTelemetryLogs` returns `{ created, skipped, expiring }` and a toast
  "Imported — X added, Y already here — Z are older than the retention window" (warning tone when `expiring > 0`).
- [ ] JSON picker with hidden input (`JsonImportExportButtons.tsx`).
- [ ] Copy GET API URL (`CopyGetApiButton.tsx`): reads `telemetrySettings.public_api_key`, copies
  `<server>/telemetry/logs.json?key=…&level=<level>`, toast "GET API URL copied — it needs no login, so treat it as a
  password."

### Server

- [ ] Roles (`telemetry.resolver.ts`): read and write `SUPER_ADMIN`, `TECH_MANAGER`, `TESTS_MANAGER`; log reads add
  `LOGS_READER`; deleting without a scope needs `SUPER_ADMIN`.
- [ ] Table allowlist (`telemetry.service.ts` `LOG_TABLE_CONFIG`):
  - search: page, component, source, `error.message`, `user_id`, ip
  - sort and filter maps `kind`, `code`, `operation`, `event`, `scope`, `crash_id` to `data.*`, and `app_version` to
    `client.app_version`
- [ ] `source` is computed at write (`computeSource`): `mobileApp:<os>`, `portal:<x>`, `website:<x>`, else the app.
- [ ] The user's name, email and phone are resolved at read time (`telemetryUser.ts`, 10-minute cache of up to 500
  people). Only the user id and roles are stored (privacy).
- [ ] Delete engine: by ids, or by query plus `from` (`$gte`) and `to` (`$lt`) on `created_at`; an unparseable bound
  is refused; a warn audit log records who deleted what before the delete runs.
- [ ] Import: upsert by `_id` with `$setOnInsert`, de-duplicated inside the file; counts rows older than the
  retention window as `expiring`; writes a warn audit log.
- [ ] Indexes on level, source, environment, user id and session id, each with `created_at`.

### MCP

- Duncit (category `logs`): `logs_telemetry_logs_table`, `logs_telemetry_log`, `logs_telemetry_logs_export`,
  `logs_telemetry_delete_count`, `logs_delete_telemetry_records`, `logs_import_telemetry_logs`; and
  `tech_runtime_health`, `tech_runtime_error_details` (errors and crashes per app and page over N hours).
- [ ] dashapp needs `logs_telemetry_list` (level, environment, platform, source, page, user, session, ip, from/to,
  q, sort, page).
- [ ] dashapp needs `logs_telemetry_get` (one row, every field).
- [ ] dashapp needs `logs_telemetry_export` (level → file link, cap 20,000).
- [ ] dashapp needs `logs_telemetry_import` (write, owner or admin).
- [ ] dashapp needs `logs_telemetry_delete_count` (read) and `logs_telemetry_delete` (write: ids, or query plus
  window; reason; everything only for the owner).
- [ ] dashapp needs `logs_runtime_health` and `logs_runtime_error_details` (per app and page, last N hours).

### dashapp today: shallow

`DL/web/src/Explorer.tsx` `LogsExplorer`: `LogView` (`DA/ui/src/kit/LogView.tsx`) with level tabs, filters
environment and platform, fixed columns (summary, level, environment, platform, app, page, occurredAt), search and
paging. Export saves up to 2,000 rows (`EXPORT_LIMIT`) as `logs-<level>-<date>.json` (`DL/web/src/logFile.ts`).
Import is for owners and admins, in batches of 500, to `POST /o/{org}/telemetry/import`, de-duplicated by `logId`
(`DL/server/src/import.rs`).

Gaps:

- [ ] Tabs are not kept in the URL; no blurb per tab; no subtitle about stored levels and retention.
- [ ] No column chooser or hidden-by-default columns (email, version, OS, session, device, IP); no column sort;
  sort is fixed to the module default.
- [ ] No user cell ("Signed out" or name over email); no environment chip colours; message is not a link.
- [ ] No row selection, no "select all matching", no bulk delete, no scoped delete with date window and live count.
- [ ] Export cap 2,000 (Duncit 20,000); no export envelope version check on import; no `expiring` count; no audit
  entry for an import.
- [ ] No GET feed URL to copy (group 5).
- [ ] No MCP tools.

---

## 4. Telemetry log detail page (`telemetry-log-detail`)

**Route:** `/telemetry/log/:logId`.
**Source:** `TS/pages/telemetry-log-detail-page/index.tsx`, `TS/pages/telemetry-logs-page/LogDetailBody.tsx`,
`TE/components/DetailField.tsx`.
**Server:** `telemetryLog(id)` (`SRV/platform/telemetry/telemetry.resolver.ts`, `LOG_READ`).
**Size:** 3 Duncit components.

### Screen

- [ ] Header: Back button to `/telemetry/logs?selectedtab=<level>` (the tab it came from), a level chip, an
  environment chip, and the title "page / component" (`telemetry-log-detail-page/index.tsx`).
- [ ] `QueryGuard`; a missing id shows the warning "That log no longer exists".
- [ ] Body groups (`LogDetailBody.tsx`):
  - [ ] Event: When, Source, App ("app · portal"), Platform ("platform · os"), URL, Host, Log id (monospace).
  - [ ] The error name and message, or "Message" = the component when it is not an error.
  - [ ] Who: Name, Email, Phone, Roles, User id, Device id; or "nobody was signed in".
  - [ ] Machine: App version, Device ("model · os version"), Locale, Timezone, Screen, Viewport, Network, Referrer,
    IP, Session.
  - [ ] Blocks: User agent, Stack trace, Structured data (`DetailBlock`: monospace, max height 220, scroll).
- [ ] `DetailField` supports a monospace option (`TE/components/DetailField.tsx`).

### MCP

- Duncit: `logs_telemetry_log`.
- [ ] dashapp: `logs_telemetry_get` (group 3) returns every field shown here, with the person resolved.

### dashapp today: shallow

`DL/web/src/Explorer.tsx` opens a log at `?log=<id>` with groups What happened (app, page, component, errorName,
message, url, host, occurredAt), Who (userEmail, userName, sessionId, deviceId, ip), Device (appVersion, device, os,
locale, timezone, network, userAgent), "The issue" (`parseIssueData`), and Stack trace and Data code blocks.

Gaps:

- [ ] No back link that returns to the level tab; no level and environment chips in the header; no "page /
  component" title.
- [ ] No "That log no longer exists" state.
- [ ] No phone, roles, user id; no "nobody was signed in" text.
- [ ] Fields missing on the module: screen, viewport, referrer, portal, roles, user id, phone.
- [ ] Platform and OS, and app and portal, are separate lines rather than joined.
- [ ] No monospace log id.

---

## 5. Telemetry pipeline: ingest, settings, retention and GET feed (`telemetry-pipeline`)

**Routes:** none in the Logs console (server side). The settings screen is the Tests console's
`/telemetry/logs-settings` (`TS/pages/telemetry-logs-settings/index.tsx`, `queries.ts`); Duncit does not mount it in
Logs, but the Logs subtitle depends on it. In dashapp the logs portal owns telemetry, so it hosts these settings.
**Source:** `SRC/index.ts:1307` (`POST /logs`), `PKG/logs` (client SDK), `SRV/platform/telemetry/telemetry.router.ts`,
`telemetry.service.ts`, `telemetry.model.ts`, `SRC/observability/telemetryScheduler.ts`.
**Size:** 0 Duncit components in the Logs console (server only).

### Server: ingest

- [ ] `POST /logs` (`SRC/index.ts:1307`): body limit 256 KB; always answers 204; the identity (user, device) comes
  from the request (bearer token, `x-duid`), never from the body.
- [ ] Client SDK (`PKG/logs`): an HTTP transport with the bearer token and `x-duid`; browser capture (window errors,
  unhandled rejections) and native capture; each console names itself (`logs.portal.<key>`).
- [ ] `recordTelemetryLog` (`telemetry.service.ts`):
  - [ ] Stores only the levels in `persisted_levels`.
  - [ ] Computes `source` (`computeSource`).
  - [ ] An `error` upserts a Bug keyed by a sha1 fingerprint of `source|page|normalized message` (Bugs are a Tests
    console page, outside this scope; dashapp emits the event and the owning portal groups it).
  - [ ] Forwards to SigNoz when `signoz_enabled`.

### Server: settings

- [ ] Defaults (`telemetry.service.ts`): `signoz_enabled` true, `persisted_levels` `['error', 'warn']`,
  `retention_days` 30 (1 to 90), `public_api_key` 32 hex characters.
- [ ] `updateTelemetrySettings` (telemetry write roles); `rotateTelemetryApiKey` (`SUPER_ADMIN`).

### Server: retention

- [ ] Daily cluster job (`SRC/observability/telemetryScheduler.ts`, `startClusterJob`, first run 60 s after start):
  `runTelemetryCleanup` deletes logs older than `retention_days` and bugs by `last_seen_at`.
- [ ] A 90-day TTL index on the model as a backstop.

### Server: public GET feed (`telemetry.router.ts`)

- [ ] `GET /telemetry/logs.json` and `/telemetry/bugs.json`, authenticated by `?key=` or the `x-telemetry-key`
  header, compared in constant time.
- [ ] Filters: level, environment, source, user_id, session_id, ip, `since_hours` (max 90 × 24), `limit` (default 200,
  max 5,000).
- [ ] Body `{ generated_at, level, count, limit, truncated, logs }`, pretty-printed.
- [ ] Headers no-store and noindex; 401 JSON on a bad key; 500 JSON on an error.

### MCP

- Duncit (category `logs`): `logs_telemetry_settings`, `logs_update_telemetry_settings`,
  `logs_rotate_telemetry_api_key`.
- [ ] dashapp needs `logs_telemetry_settings_get` (never returns the key itself, only whether one exists) and
  `logs_telemetry_settings_update` (write: levels, retention days).
- [ ] Key rotation stays a console action (a secret must not pass through an AI chat).

### dashapp today: missing

Telemetry rows reach dashapp only through the import route. Nothing captures errors from the portals' web apps or
Rust services.

Gaps:

- [ ] A public ingest route on the logs extension (`Extension::public_routes`, `DA/engine/src/extension.rs`):
  `POST /api/o/:org/telemetry` with an ingest key, size cap, always 204, rate limited with `AppState::limiter`.
- [ ] A browser SDK in `DA/ui` that every portal's web uses: window errors, unhandled rejections, the React error
  boundary, optional warn and info milestones, batching, the signed-in member taken from the session cookie on the
  server, not the body.
- [ ] Server-side logs: every Rust portal publishes warn and error telemetry as an event the logs portal subscribes
  to (an engine helper; no direct call).
- [ ] A settings record: persisted levels, retention days (1 to 90, default 30), feed key with rotate.
- [ ] A daily retention job and a TTL backstop on `telemetry`.
- [ ] The public GET feed with key, filters, limit and truncation flag.
- [ ] Optional forwarding to an external log store through an Integrations connection.

---

## 6. Error logs (`error-logs`)

**Route:** `/telemetry/error-logs`.
**Source:** `TS/pages/error-logs-page/index.tsx`, `ErrorLogsTable.tsx`, `errorLogCells.tsx`,
`ErrorLogDetailDialog.tsx`, `useErrorLogPage.ts`, `queries.ts`; marker `ISSUE_LOG_COMPONENT` (`PKG/errors`).
**Server:** `telemetryLogsTable` with a pinned filter (group 3).
**Size:** 6 Duncit components.

### Screen

- [ ] Subtitle: "Server-operation failures caught by the shared error module on every surface — parsed GraphQL
  code, operation and path included. Rows follow the telemetry retention window."
- [ ] Pinned filter `component eq 'serverIssue'` (`ISSUE_LOG_COMPONENT`): only failures the shared error module
  caught, not every error-level row.
- [ ] `tableId` `tech-error-logs`. Columns:
  - [ ] When, Env, Source, Page.
  - [ ] Kind: enum SERVER, NETWORK, AUTH, FORBIDDEN, VALIDATION, CONFLICT, NOT_FOUND, UNKNOWN as an outlined chip
    coloured error, warning, info, info, default, warning, default, default; read from `data_json.kind`.
  - [ ] Code (`data.code`), Operation (`data.operation`), User, Message.
- [ ] Search "Search page, source or message".
- [ ] The same bulk bar and "Delete rows…" button as group 3.
- [ ] Row click opens a dialog (`ErrorLogDetailDialog.tsx`), not a page:
  - [ ] Title: the operation, else the error name, else "Server error".
  - [ ] Grid: When, Environment, Source, Page, Platform, Kind, GraphQL code, Operation, GraphQL path (`gql_path`),
    URL, User, Email, Phone, App version, IP, Session.
  - [ ] Then Message, Stack trace and Structured data blocks.

### MCP

- Duncit: `logs_telemetry_logs_table` with the component filter.
- [ ] dashapp needs `logs_error_logs_list` (kind, code, operation, page, environment, from/to) and
  `logs_error_log_get`.

### dashapp today: shallow

`DL/web/src/Explorer.tsx` `ErrorLogs` is `LogsExplorer` with `level="error"`. The detail page shows "The issue"
parsed from the data JSON (`parseIssueData`, `DL/web/src/logFile.ts`).

Gaps:

- [ ] It lists every error-level row, not the server-operation marker; there is no marker field on `telemetry`.
- [ ] No Kind, Code, Operation or GraphQL-path columns or filters (stored only inside `data`; they need fields).
- [ ] No kind chip colours; no title rule (operation, else error name, else "Server error").
- [ ] No bulk or scoped delete.

---

## 7. Rate limit blocks (`rate-limit-blocks`)

**Route:** `/rate-limiting/blocked`.
**Source:** `TE/pages/rate-limiting/blocked/index.tsx`, `blocked/BlockedTable.tsx`,
`TE/pages/rate-limiting/StatsStrip.tsx`, `labels.ts`, `queries.ts`.
**Server:** `SRV/platform/rateLimit/rateLimit.resolver.ts`, `rateLimit.enforcer.ts`, `rateLimit.model.ts`,
`rateLimit.scheduler.ts`.
**Size:** 5 Duncit components.

### Screen

- [ ] Header "Blocked" with a subtitle (`blocked/index.tsx`).
- [ ] Stats strip (`StatsStrip.tsx`), polling every 30 seconds:
  - [ ] Refused (24h) = ENFORCE events; Recorded (24h) = MONITOR events.
  - [ ] Counter store REDIS or MEMORY, with a tooltip warning that MEMORY counts per process.
  - [ ] "Busiest rules" and "Busiest systems": top 5 chips "label · count"; "Nothing in the last day." when empty.
- [ ] Table (`BlockedTable.tsx`), `tableId` `tech-rate-limit-blocked`, default sort `created_at desc`:
  - [ ] When.
  - [ ] Mode: ENFORCE (filled error chip) or MONITOR (outlined warning chip).
  - [ ] Rule (`rule_name`).
  - [ ] Counted against: `limit_key` over the user email or IP.
  - [ ] System: surface label over app.
  - [ ] Called: the operation, or "METHOD path".
  - [ ] Count / limit (Duncit renders `${count} / ${limit}s` through `allowance()`; port it as "count / limit per
    window").
  - [ ] Retry after (s).
- [ ] Empty "Nothing has breached a rule yet."; search "Search rule, caller, address or operation".
- [ ] Filter options come from `rateLimitOptions` (rules, surfaces, apps).
- [ ] Enum labels (`labels.ts`): surfaces NATIVE, MWEB, PORTAL, ADMIN_PORTAL, WEBSITE, API, SERVER, UNKNOWN;
  channels GRAPHQL, REST, SOCKET; key-by IP, USER, DEVICE, IP_USER, API_KEY, SYSTEM, GLOBAL; algorithms, modes,
  audiences, operation types, stores.
- [ ] Toolbar "Clear recorded breaches" with the destructive confirm "Every recorded breach goes, for every rule.
  The counters and the rules themselves are untouched." (`clearRateLimitEvents`; refused for `LOGS_MANAGER`).

### Server

- [ ] Reads (`rateLimitEventsTable`, `rateLimitStats`, `rateLimitOptions`): `SUPER_ADMIN`, `TECH_MANAGER`,
  `LOGS_READER`. `clearRateLimitEvents` is manage-only.
- [ ] Event allowlist: search rule_name, limit_key, operation, path, ip, user_email; filters mode, surface, channel
  (enums), count and retry_after (numbers), created_at (date), rule_id.
- [ ] Each event also stores user id, device id and user agent (`rateLimit.enforcer.ts` `recordEvent`); events are
  de-duplicated to one per rule and key per 10 seconds.
- [ ] Slack "Rate limit hit — *rule* refused key on surface/app at `where` (limit L/Ws)" when the rule or settings
  ask for it; a telemetry warn when `log_blocks` is on.
- [ ] 90-day TTL; a daily purge by `event_retention_days` (default 7), first run after 90 s
  (`rateLimit.scheduler.ts`).

### MCP

- Duncit (category `tech`): `tech_rate_limit_events_table`, `tech_rate_limit_stats`, `tech_rate_limit_options`,
  `tech_clear_rate_limit_events`.
- [ ] dashapp needs `logs_blocked_requests_list` (mode, rule, surface, app, channel, key, from/to) and
  `logs_blocked_requests_stats` (24 h refused, recorded, top 5 rules and systems).
- [ ] Clearing events is a Tech portal tool (`tech/security-flags-apps.md` group 3); the logs portal only applies its
  own retention.

### dashapp today: shallow

`blocked-requests` module (`writes: api`, plain `ModuleSection`, board by mode): summary, mode (enforce, monitor),
rule, limitKey, surface (api, web, login, mcp, webhook, other), operation, count, limit, retryAfter, ip, userEmail,
occurredAt. No reaction fills it. `monitor.rs` counts enforced, monitored and top rules for the Monitoring page.

Gaps:

- [ ] Nothing writes events: the Tech portal enforces no rules and has no event module yet (dependency).
- [ ] Surface options differ from `tech.rate-limit-rules` (all, native, mweb, portal, admin-portal, website, api,
  server, unknown); no app, channel, path, method, key-by, rule id, user id, device id or user agent fields.
- [ ] No 24-hour stats strip with polling; no busiest rules or systems; no counter-store indicator.
- [ ] No mode chip styles; no "Counted against" or "System" combined cells.
- [ ] No retention; generic writes are open.

---

## 8. OpenAI logs (`openai-logs`)

**Route:** `/openai/logs`.
**Source:** `AI/openai-logs/index.tsx`, `OpenAiLogsTable.tsx`, `OpenAiLogDrawer.tsx`, `queries.ts`.
**Server:** `SRV/ai/openaiUsage/openaiUsage.resolver.ts`, `openaiUsage.service.ts`, `openaiUsage.model.ts`,
`openaiUsage.tasks.ts`.
**Size:** 4 Duncit components.

### Screen

- [ ] Subtitle: "Every OpenAI request the platform made — the prompt, the answer, the tokens and what it cost. Rows
  are kept for 180 days."
- [ ] Table, `tableId` `ai-openai-logs`:
  - [ ] When.
  - [ ] Status: SUCCESS (success), FAILED (error), SKIPPED (warning, labelled "Not configured").
  - [ ] Task: enum from `openAiTaskCatalogue`; shows the task label over the detail or module.
  - [ ] Area (module enum), Model.
  - [ ] Person (not sortable or filterable).
  - [ ] App or portal; Device.
  - [ ] Tokens: total over "N in · M out".
  - [ ] Cost in USD, or "unpriced" with the tooltip "No rate card entry for this model — add one on the Dashboard."
  - [ ] Took (ms); Reason (`error_message`).
- [ ] Search "Search task, model, detail or reason"; empty "No OpenAI calls recorded yet."
- [ ] Drawer (`OpenAiLogDrawer.tsx`, 560 px, title "OpenAI call" with a status chip) loads `openAiUsageLog(id)`:
  - [ ] Facts: Task, Area, Detail, Model, Tokens, Cost, Took, HTTP status ("never sent" when absent), When.
  - [ ] The error text.
  - [ ] "Prompt sent" and "Answer returned" previews (at most 2,000 characters each, max height 320, scroll).

### Server

- [ ] Reads: `SUPER_ADMIN`, `AI_MANAGER`, `LOGS_READER` (`AI_LOG_READ`).
- [ ] Search: task_label, detail, model, error_message, request_preview, response_preview. Filters: task, module,
  status, channel, app, platform, user id (enums), number and date fields.
- [ ] Cost = prompt tokens ÷ 1e6 × input rate + completion tokens ÷ 1e6 × output rate, from the model rate card;
  `priced` false when the model has no rate.
- [ ] `openAiUsageLogsTable` takes an optional `task` base filter.
- [ ] 180-day TTL.

### MCP

- Duncit (category `ai`): `ai_open_ai_usage_logs_table`, `ai_open_ai_usage_log`, `ai_open_ai_task_catalogue`.
- [ ] dashapp needs `logs_ai_calls_list` (status, task, feature, model, provider, channel, app, person, from/to, q)
  and `logs_ai_call_get` (with prompt and answer previews).

### dashapp today: missing

The AI portal has `ai.usage` (`writes: extension`: task, feature, prompt, model, provider, status, person, agent,
channel, app, device, date, at, tokensIn, tokensOut, cost, priced, durationMs, httpStatus, requestPreview,
responsePreview, error) and `ai.rate-cards`. The logs portal has nothing.

Gaps:

- [ ] A logs module `ai-calls` mirroring `ai.usage` through `ai.usage.created` / `.updated` reactions (every field
  above; previews capped at 2,000 characters).
- [ ] The table with the columns above, status chip colours, tokens and cost cells, "unpriced" tooltip.
- [ ] The drawer with facts and the two previews.
- [ ] 180-day retention.
- [ ] MCP tools.

---

## 9. AI monitoring logs: uploaded image checks (`ai-monitoring-logs`)

**Route:** `/monitoring`.
**Source:** `AI/ai-monitoring/logs/index.tsx`, `MonitoringLogsTable.tsx`, `MonitoringLogDrawer.tsx`,
`AI/ai-monitoring/queries.ts`.
**Server:** `SRV/ai/aiMonitoring/aiMonitoring.resolver.ts`, `aiMonitoring.service.ts`, `aiMonitoring.model.ts`.
**Size:** 4 Duncit components.

### Screen

- [ ] Title "Uploaded Image Logs". Table `tableId` `ai-monitoring-logs`:
  - [ ] Uploaded image: avatar thumbnail and file name.
  - [ ] User / Entity: name over user id, or "Signed-out upload".
  - [ ] Uploaded (`created_at`).
  - [ ] Monitoring status: PENDING "Running", COMPLETED, FAILED, SKIPPED "Not configured".
  - [ ] AI result: PENDING "Not yet judged", LOW, MEDIUM, HIGH.
  - [ ] Reason / comment: the summary or the error.
  - [ ] Action taken: NONE, ALLOWED, FLAGGED "Flagged for review", BLOCKED.
  - [ ] Source / module: surface PORTALS, MOBILE, MWEB over the folder.
- [ ] Drawer (`MonitoringLogDrawer.tsx`, 460 px): image preview; three chips (status, result, action); rows
  User/entity, Account id, Uploaded, Checked (or "Not yet"), Source, Module/folder, Model, Took; Reason/comment;
  Failure detail; "Open image" and Close.

### Server

- [ ] The row is written before the AI call (so a crash still leaves PENDING).
- [ ] `actionForResult`: LOW → ALLOWED; MEDIUM or HIGH → FLAGGED; otherwise NONE.
- [ ] SKIPPED reasons DISABLED, LIMIT_REACHED, NOT_CONFIGURED; FAILED on any other error or an unreadable answer.
- [ ] Prompt keys `upload.image_scan` and `upload.image_scan.user`; task `moderation.image_scan`.
- [ ] Search: file_name, folder, summary, url, error. Reads add `LOGS_READER` (`SCAN_LOG_READ`).

### MCP

- Duncit (category `ai`): `ai_ai_monitoring_logs_table`.
- [ ] dashapp needs `logs_image_checks_list` (status, risk, action, surface, folder, from/to, q) and
  `logs_image_check_get`.

### dashapp today: missing

The AI portal has `ai.checks` (`writes: api`: fileName, image, url, folder, surface, uploadedBy, status, risk,
action, summary, model, durationMs, error, checkedAt). The logs portal has nothing.

Gaps:

- [ ] A logs module `image-checks` mirroring `ai.checks` through `created` and `updated` reactions (status moves
  from pending to a result, so the mirror must update in place).
- [ ] Thumbnail column and image preview in the drawer (the file link from the sending portal, `file_link` in
  `DA/engine/src/reactions.rs`).
- [ ] Status, result and action chips with Duncit's labels; "Signed-out upload"; "Not yet" checked.
- [ ] MCP tools.

---

## 10. Email logs (`email-logs`)

**Route:** `/emails/logs?status=&source=&template=&selectedtab_emaillog=`.
**Source:** `CM/email-logs-page/index.tsx`, `EmailLogsTable.tsx`, `EmailLogQuickFilters.tsx`, `EmailLogBulkBar.tsx`,
`EmailLogDrawer.tsx`, `EmailLogMeta.tsx`, `EmailLogVars.tsx`, `queries.ts`.
**Server:** `SRV/content/emailLog/emailLog.resolver.ts`, `emailLog.service.ts`, `emailLog.model.ts`.
**Size:** 8 Duncit components.

### Screen

- [ ] Header "Email Logs", subtitle "Every email the product tried to send — including the ones it decided not to,
  and the ones that failed before reaching a provider."
- [ ] Stats chips for the last 7 days: N sent, N skipped, N failed (`emailLogStats(days: 7)`).
- [ ] Quick filters kept in the URL (`EmailLogQuickFilters.tsx`, `?status`, `?source`, `?template`, replace mode):
  - [ ] An "All" chip.
  - [ ] A removable template chip (arrives from a template's "see its sends" link).
  - [ ] Status chips SENT, SKIPPED, FAILED.
  - [ ] Source chips SERVER, NATIVE, MWEB, WEBSITE, PORTAL, CRM, TEST.
- [ ] Table, `tableId` `tech-email-logs`:
  - [ ] When, Status.
  - [ ] To: the address over the subject.
  - [ ] Reason.
  - [ ] Template (monospace, plus "+ fragment" when a header/footer fragment wrapped it).
  - [ ] Category enum: transactional, authentication, marketing, service, notification, support, billing, legal,
    internal.
  - [ ] Source chip with the source detail as a tooltip.
  - [ ] Provider, Took (ms), Message ID (hidden).
- [ ] Search "Search recipient, subject, template or reason".
- [ ] Bulk bar (`EmailLogBulkBar.tsx`): "{n} selected on this page", Clear, Delete with confirm. "Delete all" is for
  `SUPER_ADMIN` only and states the all-time total.
- [ ] Drawer (`EmailLogDrawer.tsx`, 720 px; tab kept in `?selectedtab_emaillog=`):
  - [ ] Tabs: Preview (a sandboxed iframe from `srcDoc`), HTML (code with Copy), Variables (a `{{key}}` = value
    grid plus the "As stored" JSON) (`EmailLogVars.tsx`).
  - [ ] Meta (`EmailLogMeta.tsx`): chips for status, category and source detail; time · ms; the reason in red;
    To, CC, BCC, Provider, Message ID; a Template link to `/emails/templates?slug=`; a Header/footer link to
    `/emails/fragments?key=`; "N recipients" when the list is long.
  - [ ] Empty states: "Nothing was rendered for this attempt — it stopped before a body existed." and "No variables —
    this email was sent as ready-made HTML."

### Server

- [ ] Reads: `SUPER_ADMIN`, `CITY_ADMIN`, `COMMUNICATIONS_MANAGER`, `LOGS_READER`. `deleteEmailLogs` is admin;
  `deleteAllEmailLogs` is `SUPER_ADMIN` and writes a warn audit.
- [ ] Search: to, bcc, subject, template, reason, message_id.
- [ ] Every attempt is recorded, including SKIPPED (a rule decided not to send) and FAILED before any provider call;
  `record()` never throws, so logging can never break a send.
- [ ] Stored HTML is capped at 256,000 characters with a truncation comment.
- [ ] Source attribution from the request Origin (SERVER, NATIVE, MWEB, WEBSITE, PORTAL, CRM, TEST) plus a detail.
- [ ] Stats use `estimatedDocumentCount` for the all-time total.

### MCP

- Duncit (category `communications`): `communications_email_logs_table`, `communications_email_log`,
  `communications_email_log_stats`, `communications_delete_email_logs`, `communications_delete_all_email_logs`.
- [ ] dashapp needs `logs_email_logs_list` (status, source, category, template, provider, from/to, q),
  `logs_email_log_get` (with html and variables), `logs_email_log_stats` (days).
- [ ] dashapp needs `logs_email_logs_delete` (write, ids or scope, owner or admin; everything owner only; reason).

### dashapp today: shallow

`message-logs` (`writes: extension`): summary, channel (email, sms, otp, whatsapp), status (queued, sent, delivered,
read, bounced, failed), recipient, purpose, subject, template, provider, connection, reference, requestedBy, content,
error, sentAt. Reactions fill it only from `integrations.deliveries.created` / `.updated` for email, SMS and
WhatsApp with status sent, delivered, read or failed. `DL/web/src/MessageLogs.tsx`: `LogView` tabs by channel,
filters status and purpose.

Gaps:

- [ ] Skipped attempts never arrive (the reaction drops them, and there is no `skipped` status); failures before a
  provider call never arrive.
- [ ] The Communications portal's `messages` module (category, subject, template, body, variables, status with
  skipped, origin, provider, reference) is not mirrored.
- [ ] No category, source, source detail, CC, BCC, took (ms), message id, fragment, rendered HTML or variables
  fields.
- [ ] No 7-day stats chips; no URL quick filters; no template narrowing link.
- [ ] No drawer tabs Preview, HTML, Variables; no sandboxed preview; no copy.
- [ ] No bulk delete or delete all; no retention.
- [ ] No MCP tools.

---

## 11. WhatsApp logs: campaigns and automatic messages (`whatsapp-logs`)

**Route:** `/whatsapp/logs?wacampaign=<name,name>`.
**Source:** `LG/pages/whatsapp-logs/index.tsx`, `LG/pages/whatsapp-logs/queries.ts`; `WA/wa-logs/index.tsx`,
`logColumns.tsx`, `logCells.tsx`, `AutoLogDetail.tsx`; `WA/wa-campaign-detail/index.tsx`, `SummaryTiles.tsx`,
`CampaignMeta.tsx`, `RecipientTable.tsx`, `RecipientMessageDialog.tsx`, `DetailActions.tsx`;
`WA/wa-message/index.tsx`, `SentVariables.tsx`; `WA/useWaCampaignActions.ts`, `useLogCampaignParam.ts`,
`useWaCurrency.ts`, `helpers.ts`, `queries.ts`.
**Server:** `SRV/crm/marketing/waLog.service.ts`, `waCampaign.resolver.ts`, `waCampaign.service.ts`;
`SRV/platform/whatsapp/whatsapp.resolver.ts` (`whatsappMessageLog`); `SRV/platform/aisensy/aisensy.logs.resolver.ts`.
**Size:** 19 Duncit components.

### Screen: page and table

- [ ] Page heading "WhatsApp Logs" (the Logs wrapper, `LG/pages/whatsapp-logs/index.tsx`); loads saved audience lists
  (`audienceLists(kinds: [IN_APP, CRM])`, `LG/pages/whatsapp-logs/queries.ts`) so a list campaign shows its list name.
- [ ] Intro "Everything that went out": "Every WhatsApp send, whichever way it started — a campaign somebody sent,
  or a message the platform sent by itself. Open a row for who it reached and why anyone was missed."
  (`I18N/whatsapp.ts` `logs`).
- [ ] Narrowing by campaign (`useLogCampaignParam.ts`): `?wacampaign=a,b` becomes an external filter
  `campaign in [...]`; an info alert "Showing only what went out on {campaigns}." with "Show everything"; both URL
  writes in one `setSearchParams`, replace mode.
- [ ] Table `tableId` `wa-logs`, default sort `created_at desc`, search "Search a send, scenario, number or reason",
  empty "Nothing has been sent on WhatsApp yet." Row id `<kind>-<id>`. Columns (`logColumns.tsx`, `logCells.tsx`):
  - [ ] When.
  - [ ] Kind: Campaign (primary chip) or Automatic.
  - [ ] Send: the name over the reference (monospace for automatic).
  - [ ] Sent to (target).
  - [ ] Status: SCHEDULED info, SENDING warning, SENT success, SKIPPED default, FAILED error, CANCELLED default.
  - [ ] Reached: sent / recipients, with the hint "{failed} failed · {skipped} skipped".
  - [ ] Reason.
  - [ ] Cost: money plus "{rate}/msg", or "No rate" (`waMoney` 2 decimals, `waRate` 3 decimals; currency symbol
    from the rate card, default ₹, `useWaCurrency.ts`).
  - [ ] Category (hidden; marketing, utility, authentication, service).
- [ ] A Campaign row opens the campaign detail; an Automatic row opens the automatic-message detail.

### Screen: campaign detail dialog (`WA/wa-campaign-detail/`)

- [ ] Title: the campaign name and a status chip (SENT success, FAILED error, SENDING warning, SCHEDULED info).
- [ ] An error alert when the campaign failed as a whole.
- [ ] Summary tiles (`SummaryTiles.tsx`): In the audience ("Matched when the send ran"), Sent ("Accepted by the
  provider", green), Skipped ("Nothing attempted — see why below", amber), Failed ("The provider refused the
  message", red).
- [ ] Meta (`CampaignMeta.tsx`): provider campaign name, target audience (All users, Saved audience list with its
  name, Selected people, Typed-in contacts), template with its category chip, cost with the hint "{rate}/msg ×
  {sent} sent" or "No rate — the provider did not say which category this template is.", scheduled for, created,
  finished.
- [ ] The message as sent (`WA/wa-message/index.tsx`): the template sample with filled parameters, media header and
  buttons; the note "per recipient"; the sent variables `{{n}}` with what each means (`SentVariables.tsx`).
- [ ] Recipients (`RecipientTable.tsx`), with the note "Sent means the provider accepted the message and returned
  an id for it. WhatsApp delivered/read status is not part of that answer.":
  - [ ] Columns Recipient, Status, Why not, Params sent, Provider message id, Tries, At; default sort `created_at
    asc`; search "Search name, number or reason".
  - [ ] Row click opens the per-recipient message (`RecipientMessageDialog.tsx`) with its reason and a warning when
    the parameters differ.
- [ ] Actions (`DetailActions.tsx`), disabled with a reason rather than hidden:
  - [ ] Retry: "Retry {count} unreached" (failed + skipped), "Nothing to retry" when 0. Only those people; the
    audience is not re-resolved.
  - [ ] Download recipients CSV (`waCampaignRecipientsCsv`, `<name>-recipients.csv`).
  - [ ] Cancel: only when SCHEDULED ("Only a scheduled send can be cancelled").
  - [ ] Delete: not while SENDING ("Sending right now — wait for it to finish"); confirm "“{name}” and its results will
    be removed. Messages already delivered are not recalled."
  - [ ] Duplicate is not offered in the Logs console.
- [ ] Toasts from `useWaCampaignActions.ts`: "“{name}” cancelled — it will not go out", "Retrying the people it did
  not reach — the table updates as it goes", "“{name}” deleted", and the matching error toasts.

### Screen: automatic message detail (`WA/wa-logs/AutoLogDetail.tsx`)

- [ ] Title "Automatic message" with a status chip (SENDING warning, SENT success, SKIPPED default, FAILED error).
- [ ] The reason as an info alert at the top; the hint "One message the platform sent on its own. There is no
  campaign above it to retry — the scenario that fired it is on the Automation tab."
- [ ] The message as sent, with parameter labels from the scenario registry (`WA_EVENT_BY_KEY`) and the media header
  the row carried.
- [ ] Rows: Scenario (monospace event key), Campaign, our category, the provider's template category chip, Audience,
  Destination, Provider message id (monospace), Rate, Duration (ms), When.
- [ ] "That message is no longer on record." when gone.

### Server

- [ ] `waLogs` (`waLog.service.ts`): one table over two collections. Campaigns (status not DRAFT) are projected as
  kind CAMPAIGN; automatic message logs as kind AUTOMATIC; merged with `$unionWith`; sorted after the union with an
  `_id` tiebreak. A `kind` filter picks the halves (both kinds = neither). Campaign search: name, provider campaign
  name; automatic search: campaign, event key, destination, reason. Filters run on each collection's indexes before
  the union.
- [ ] Automatic rows count as one recipient (1 sent, or 1 failed or skipped), so Reached works on both kinds.
- [ ] Reads (`waCampaign.resolver.ts`): `LOG_READ` = admin roles + `LOGS_READER`; recipients and CSV also allow
  the lead-send roles; cancel, retry and delete are admin only.
- [ ] Cost = frozen rate per message × sent; the rate comes from the template category at send time.

### MCP

- Duncit (category `communications`): `communications_wa_logs`, `communications_wa_campaign`,
  `communications_wa_campaign_recipients`, `communications_wa_campaign_recipients_csv`,
  `communications_whatsapp_message_log`, `communications_wa_pricing`, `communications_retry_wa_campaign`,
  `communications_cancel_wa_campaign`, `communications_delete_wa_campaign`; hand-written
  `aisensy_search_messages`, `aisensy_get_failed_messages`, `aisensy_get_message_details`,
  `aisensy_get_message_status`, `aisensy_get_delivery_receipts`, `aisensy_get_failure_details`,
  `aisensy_get_webhook_logs`, `aisensy_retry_failed_message`, `aisensy_sync_message_status`,
  `aisensy_reconcile_delivery` (`MCP/tools/aisensy/aisensy.messages.tools.ts`, `aisensy.ops.tools.ts`).
- [ ] dashapp needs `logs_whatsapp_list` (kind, status, campaign, category, from/to, q).
- [ ] dashapp needs `logs_whatsapp_message_get` (automatic message: parameters, media, provider id, rate, duration,
  reason) and `logs_whatsapp_campaign_get` (counters, meta, a page of recipients).
- [ ] dashapp needs `logs_whatsapp_recipients_export` (file link).
- [ ] Retry, cancel and delete are tools of the portal that owns the campaign, not of logs.

### dashapp today: shallow

`message-logs` channel tab "whatsapp", filled from `integrations.deliveries` (one row per delivery, its status kept
current by the idempotent reaction). The Marketing portal has `campaigns` (`writes: api`); nothing mirrors it into
logs.

Gaps:

- [ ] No campaign rows, no Kind column, no merged feed of campaigns and automatic messages.
- [ ] No recipients, sent, failed and skipped counters; no Reached cell; no cost or rate.
- [ ] No `?wacampaign=` narrowing.
- [ ] No campaign detail (tiles, meta, the message as sent, recipients, CSV) and no automatic-message detail
  (scenario, parameters, media, provider id, duration).
- [ ] Retry, cancel and delete must stay in the owning portal: logs shows disabled-with-reason or "Open in
  <portal>" links.
- [ ] No MCP tools.

---

## 12. MSG91 OTP logs (`msg91-otp-logs`)

**Route:** `/msg91-otp/logs`.
**Source:** `CM/msg91-otp/logs/index.tsx`, `logs/LogsTable.tsx`, `CM/msg91-otp/Msg91PageFrame.tsx`, `YesNoChip.tsx`,
`channels.ts`, `date-window/{index,date-window.form,date-window.types}.tsx`, `queries.ts`, `useMsg91Report.ts`.
**Server:** `SRV/platform/msg91/msg91.resolver.ts`, `msg91.service.ts`, `msg91.gateway.ts`.
**Size:** 10 Duncit components.

### Screen

- [ ] Frame (`Msg91PageFrame.tsx`): SMS icon, title "MSG91 OTP Logs", subtitle ending "…up to 3 days at a time".
- [ ] Not configured: an info alert with a button "Open MSG91 Settings".
- [ ] Date window form (`date-window/`): From and To date pickers, future disabled; Load (refetches even for the same
  window, `useMsg91Report.ts`). Zod rules: both required, From not after To, span at most `maxDays`, no future date.
- [ ] A partial note "showing X of Y" when the provider capped the answer.
- [ ] Table (client-side), `tableId` `tech-msg91-otp-logs`: Requested at, Number (identifier), Verified (yes/no chip),
  Token verified, Verify attempts, Retries, Channels ("SMS ×2 · WhatsApp ×1", only channels used, `channels.ts`),
  Request ID (monospace), IP.

### Server

- [ ] Nothing is stored: `msg91WidgetLogs(start_date, end_date)` reads
  `https://control.msg91.com/api/v5/report/logs/p/widget` with the `Authkey` header (`msg91.gateway.ts`).
- [ ] Times come back in IST (+05:30) and are converted to ISO.
- [ ] Windows: at most 3 days for logs (5 for analytics).
- [ ] Not configured error: "MSG91 is not configured. Add the widget ID and auth key in Tech → Environment → MSG91."
- [ ] Reads add `LOGS_READER` (`MSG91_LOG_READ`).

### MCP

- Duncit (category `communications`): `communications_msg91_widget_logs`.
- [ ] dashapp needs `logs_otp_logs_list` (from, to, identifier, channel, verified, status).

### dashapp today: missing

The Communications portal has `otp-logs` (`writes: api`: identifier, purpose, channel, status, verified,
tokenVerified, verifyAttempts, retries, smsCount, whatsappCount, emailCount, voiceCount, userIp, requestedAt,
sentAt, reference, error). Integrations has the `msg91-otp` provider (`DA/portals/integrations/providers.json`) and
reads the widget analytics report for its connection test (`DA/portals/integrations/server/src/messaging.rs`). The
logs portal has nothing; `message-logs` has an `otp` channel option that no reaction fills.

Gaps:

- [ ] A logs module `otp-logs` mirroring `communications.otp-logs` through reactions.
- [ ] The From/To window form with validation (no cap needed, rows are stored); the channels cell; yes/no chips;
  monospace request id.
- [ ] A "not configured" state that links to the Integrations connection page by URL.
- [ ] If provider-side rows are wanted (codes sent outside dashapp), Integrations runs a sync job reading the MSG91
  logs report and publishes events; the logs portal never calls the provider or Integrations directly.
- [ ] MCP tools.

---

## 13. MSG91 settings (`msg91-settings`)

**Route:** `/msg91-otp/settings`.
**Source:** `CM/msg91-otp/settings/index.tsx` (mounts Tech's environment variables tab for category MSG91 behind
`EnvAccessGate`, with a test drawer: Send OTP, Retry OTP, Verify OTP, Verify access token).
**Size:** 1 Duncit component.

### Screen

- [ ] The MSG91 widget id and auth key, edited behind an access gate.
- [ ] Test drawer: Send OTP, Retry OTP (another channel), Verify OTP, Verify access token (the widget's token check).

### MCP

- Duncit: none for the keys (secrets are entered by a person in the console).
- [ ] dashapp: no MCP tool takes the key. A read `integrations_connection_status` (configured or not) is enough.

### dashapp today: shallow

The keys live in the Integrations portal (`msg91-otp` provider: widget id, auth key), which is the right owner. The
logs portal should link there by URL.

Gaps:

- [ ] No link from the logs portal's OTP page to the connection.
- [ ] Integrations' MSG91 OTP test only checks the report endpoint; no Retry OTP, Verify OTP or Verify access token
  test actions.

---

## 14. Payment logs, read-only (`payment-logs`)

**Route:** `/payment-logs`.
**Source:** `FN/payment-logs-page/` (14 files: `PaymentLogsPage.tsx`, `PaymentLogsHeader.tsx`, `PaymentsTable.tsx`,
`paymentColumns.tsx`, `cells.tsx`, `TotalsCards.tsx`, `TotalsStrip.tsx`, `RefundDialog.tsx`, `refundState.tsx`,
`paymentSource.ts`, `logCopy.ts`, `helpers.ts`, `usePaymentLogsPdf.ts`, `queries.ts`).
**Server:** `SRV/finance/payment/payment.resolver.ts`, `payment.service.ts`, `payment.logsPdf.ts`,
`payment.invoice.ts`, `payment.razorpaySearch.ts`.
**Size:** 14 Duncit components.

The full list is `finance/payments.md` group 1. In the Logs console the same page is mounted read-only: the Refund
row action is refused for `LOGS_MANAGER` (`gaps-staff.ts` 2730).

### Screen

- [ ] Header with title, subtitle and Export PDF (`PaymentLogsHeader.tsx`, `usePaymentLogsPdf.ts`,
  `payment-logs-YYYY-MM-DD.pdf`).
- [ ] KPI strip (`TotalsCards.tsx`, `TotalsStrip.tsx`): count, gross, fee, GST, discounts, over SUCCESS payments of
  the whole filtered view (server aggregate `paymentTotals`). Table and totals refresh every 30 seconds.
- [ ] Columns (`paymentColumns.tsx`, `cells.tsx`): When; Customer (name over email); Description; Source chip
  (booking, shop cart, other; gift card dropped); Discount; Subtotal, Fee, GST, Round off (hidden); Total; Status
  (PENDING, SUCCESS "Paid", FAILED, REFUNDED); Refund state (REFUNDED, PART_REFUNDED, PROCESSING, PENDING, ATTENTION,
  `refundState.tsx`); IDs (gateway payment, order, refund, reference, invoice number, each a trace link); Paid at,
  Gateway (hidden). Coins used and Coins earned: dropped.
- [ ] Search also finds a pasted gateway id (`payment.razorpaySearch.ts`). Default sort `created_at desc`.
- [ ] Row click opens `/payment-logs/:id`. Row action Download invoice (disabled without an invoice number).
- [ ] Refund action: hidden in the logs portal (owner portal only).

### MCP

- Duncit (category `finance`): `finance_payments_table`, `finance_payment_totals`, `finance_payment`,
  `finance_payment_invoice_pdf_base64`, `finance_payment_logs_pdf_base64`.
- [ ] dashapp needs `logs_payments_list` (status, refund state, method, gateway, source, from/to, q, including
  gateway ids) and `logs_payment_totals` (filter-wide count, gross, fee, tax, discounts).

### dashapp today: shallow

Logs `payment-logs` (`writes: extension`): summary, status (created, authorized, captured, failed, refunded,
partially-refunded, disputed), amount, method, gateway, reference, invoice, payerName, payerEmail, fee,
refundedAmount, errorCode, error, occurredAt, notes. One reaction fills it: `finance.invoices.updated` when the
status changes to paid, creating a "captured" row. `DL/web/src/MessageLogs.tsx` `PaymentLogs`: `LogView` tabs by
status, filter method.

Gaps:

- [ ] It mirrors paid invoices, not payments: failed, pending and refunded payments never arrive. Mirror
  `finance.payments.created` / `.updated` instead (every field: customer, description, source, subtotal, discount,
  fee, tax, round off, total, gateway ids, refund state, invoice number, paid at).
- [ ] No filter-wide totals strip; no 30-second refresh; no refund-state column; no ids column; no hidden columns.
- [ ] No invoice or logs PDF download; no row click to a detail page.
- [ ] Status values differ from Finance's (`pending`, `success`, `failed`, `partially-refunded`, `refunded`).
- [ ] No MCP tools.

---

## 15. Payment detail, read-only (`payment-detail`)

**Route:** `/payment-logs/:id`.
**Source:** `FN/payment-detail-page/` (31 files): `PaymentDetailPage.tsx`, `PaymentDetailHeader.tsx`,
`RetryAllButton.tsx`, `RetryButton.tsx`, `useRetrySteps.ts`, `AmountBreakupCard.tsx`, `CustomerCard.tsx`,
`CouponCard.tsx`, `RentalBreakupCard.tsx`, `PaymentSection.tsx`, `CheckoutTabs.tsx`, `checkout-segments.ts`,
`SegmentPanel.tsx`, `SectionBlock.tsx`, `ArtifactsTable.tsx`, `StepsTimeline.tsx`, `ProductOrdersTable.tsx`,
`PodBookingCard.tsx`, `CoinsCard.tsx`, `GiftCardBlock.tsx`, `RefundSection.tsx`, `RefundAccordion.tsx`,
`RefundEntryCard.tsx`, `RefundEventList.tsx`, `refundEntryLines.tsx`, `refundLabels.ts`, `RefundToSourceDialog.tsx`,
`refundToSource.schema.ts`, `useRefundToSource.ts`, `queries.ts`, `index.tsx`.
**Server:** `SRV/finance/payment/payment.detail.service.ts`, `payment.steps.ts`, `payment.finalize.ts`.
**Size:** 31 Duncit components (2 dropped).

The full list is `finance/payments.md` groups 2 and 3. In the Logs console the page is read-only: Retry all, Retry,
and refund-to-source are refused for `LOGS_MANAGER`.

### Screen

- [ ] Header: back, payment id, status chip; invoice · gateway · paid at; gateway ids as trace links; "Refund
  required" alert when `needs_refund`; warnings when finalization FAILED or stopped after the core.
- [ ] Amount breakup (`AmountBreakupCard.tsx`): original total → subtotal before tax → discounts and coupon → taxable
  value → tax → round off → total charged; platform fee as a memo line.
- [ ] Customer card (`CustomerCard.tsx`): name, email, phone, bill-to name, billing email and phone, tax id, address,
  gateway reference.
- [ ] Coupon card (`CouponCard.tsx`) with a warning when the coupon has since been deleted.
- [ ] Rented items breakup (`RentalBreakupCard.tsx`): kept as generic rented items (item, unit, rate, units,
  quantity, rent, deposit).
- [ ] Payment section (`PaymentSection.tsx`) and checkout tabs per thing bought (`CheckoutTabs.tsx`, tab in the URL,
  error icon on a tab with a missing artifact): artifacts table (Created, Not applicable, Missing; count; refs) and
  steps timeline (PENDING, DONE, SKIPPED, FAILED with detail, refs, time) (`ArtifactsTable.tsx`,
  `StepsTimeline.tsx`, `SegmentPanel.tsx`, `SectionBlock.tsx`).
- [ ] Product orders table (`ProductOrdersTable.tsx`): order number, fulfilment method and status, total, items,
  tracking number.
- [ ] Booking card (`PodBookingCard.tsx`) as a generic booking card; pod title and link dropped.
- [ ] Refund area, read-only (`RefundSection.tsx`, `RefundAccordion.tsx`, `RefundEntryCard.tsx`,
  `RefundEventList.tsx`, `refundEntryLines.tsx`, `refundLabels.ts`): each refund's state, lines and events.
- [ ] Retry buttons and refund-to-source dialog (`RetryAllButton.tsx`, `RetryButton.tsx`, `RefundToSourceDialog.tsx`):
  not shown in logs; an "Open in Finance" link instead.
- [ ] Dropped: `CoinsCard.tsx` (Duncit Coins), `GiftCardBlock.tsx` (gift cards).

### MCP

- Duncit: `finance_payment_detail`, `finance_retry_payment_steps` (write, refused for `LOGS_MANAGER`).
- [ ] dashapp needs `logs_payment_get` (payment, breakup, customer, coupon, refunds, steps when mirrored).

### dashapp today: missing

No detail page: `PortalApp` routes stop at `/o/:org/:section` (`DA/ui/src/PortalApp.tsx`); `LogView` only has a side
drawer with every value.

Gaps:

- [ ] A record detail route in the logs portal and this page layout.
- [ ] The mirrored payment needs the breakup, customer and billing snapshot, coupon and rented items (they must first
  exist on `finance.payments`, see `finance/payments.md` group 2).
- [ ] Refunds for the payment, read from the mirrored `refund-logs` by payment reference (group 16).
- [ ] Steps and artifacts depend on Finance publishing them; until then, the section is absent.

---

## 16. Refund logs (`refund-logs`)

**Route:** `/user-refund-logs`.
**Source:** `FN/user-refund-logs-page/UserRefundLogsPage.tsx`, `UserRefundsTable.tsx`, `refundStatusColumn.tsx`,
`queries.ts`, `index.ts`.
**Server:** `SRV/finance/payment/payment.refund.service.ts` (`userRefundsTable`).
**Size:** 5 Duncit components.

The full list is `finance/payments.md` group 11. The page is read-only in both consoles.

### Screen

- [ ] Columns: Refunded at; When (payment created); Customer; Description; Subtotal, Fee, GST, Total; Refund amount;
  Kind (Full or Partial chip with a tooltip); Reason; Status (REFUNDED, or SUCCESS meaning partial); Gateway refund
  status (`refundStatusColumn.tsx`); IDs (trace links); Initiated by (hidden, default "console"); Gateway and Paid at
  (hidden).
- [ ] Row click opens the payment (`/payment-logs/:id`). Polls every 30 seconds. Default sort `refunded_at desc`.

### Server

- [ ] A refund is any payment stamped `refunded_at` by one of the four refund writers; a held refund is not one yet.
- [ ] Refund amount = the running refunded total, falling back to the payment total; partial = status still
  SUCCESS.
- [ ] A pasted gateway id finds the row.

### MCP

- Duncit: `finance_user_refunds_table`.
- [ ] dashapp needs `logs_refunds_list` (kind, status, gateway status, from/to on refunded at, q).

### dashapp today: missing

The logs portal has no refund log. Finance has `refunds` (`writes: api`: reference, payment, customer,
customerEmail, kind, orderTotal, amount, mode, status, reason, gatewayRefundId, initiatedBy, error, refundedAt).

Gaps:

- [ ] A logs module `refund-logs` mirroring `finance.refunds` through reactions.
- [ ] Full or partial kind (amount < order total), gateway status, ids, initiated-by default.
- [ ] A date range filter on refunded at, polling, and a row link to the payment detail (group 15).
- [ ] MCP tools.

---

## 17. Policy acceptance logs (`policy-acceptance-logs`)

**Route:** `/policy-acceptance-logs`.
**Source:** `LE/policy-acceptance-logs-page/PolicyAcceptanceLogsPage.tsx`, `PolicyAcceptanceLogsTable.tsx`,
`columns.tsx`, `index.tsx`; `detail/AcceptanceDetailDialog.tsx`, `AcceptanceFacts.tsx`, `AccountPanel.tsx`,
`PolicyPanel.tsx`, `VersionHistoryList.tsx`, `AcceptanceTrailList.tsx`, `WordingDialog.tsx`;
copy in `I18N/policy-acceptance.ts` (`legalAcceptanceLogs`).
**Server:** `SRV/content/policyAcceptance/policyAcceptance.resolver.ts`, `policyAcceptance.service.ts`,
`policyAcceptance.model.ts`.
**Size:** 10 Duncit components.

The Legal portal's own version is `legal/all.md` group 7. The page is read-only by design in both consoles.

### Screen

- [ ] Header "Policy Acceptance Logs", subtitle "Who accepted which policy, and when. Each row keeps the title and
  number the policy carried at that moment, so a policy edited or deleted since still reads back correctly."
- [ ] Hint "Open any row for its full record — the exact wording that was accepted, the person as their account
  reads today, and everything else they have agreed to."
- [ ] Table (`PolicyAcceptanceLogsTable.tsx`), `tableId` `legal-policy-acceptance-logs`, default sort
  `accepted_at desc`, empty "Nobody has accepted a policy yet.", search "Search by name, email, policy or policy
  number". Columns (`columns.tsx`):
  - [ ] When (`accepted_at`, time-zone aware).
  - [ ] Person, Email (resolved at read time, so not sortable or filterable).
  - [ ] Policy (the row's own title copy), Policy no. (entity id column).
  - [ ] Accepted via (method enum: Signup form, social signup, Accepted later, Brand consent).
  - [ ] Surface (stored value: mobile web, app, portal, website, unknown).
- [ ] Row click opens the acceptance record (`AcceptanceDetailDialog.tsx`, one query for every panel, title
  "Acceptance record", subtitle the policy title):
  - [ ] This acceptance (`AcceptanceFacts.tsx`): accepted at, method, surface, policy updated at, acceptance id,
    content hash with a hint. Read from the row only.
  - [ ] The person (`AccountPanel.tsx`), as the account reads today: name, email, phone, status, created, id;
    warnings "This account has been deleted. Its acceptance records stay — that is the point of keeping them." or
    "This account has been erased. What they accepted, and when, is still on the record below."
  - [ ] The policy (`PolicyPanel.tsx`), as it reads today: title, number, slug, type, active chip, wordings on file,
    last edited; "They accepted the wording still in force." or "The policy has been edited since. They agreed to an
    earlier wording."; a warning when the policy has been deleted.
  - [ ] Version history (`VersionHistoryList.tsx`): every wording newest first, "In force now" and "They accepted
    this" chips, "Edited by {name}" or "Editor not recorded", "Read this wording" (`WordingDialog.tsx`, rendered with
    the same rich-text component, "This version has no content."); "The exact wording behind this record is not on
    file — it predates version history." when no version matches.
  - [ ] Their trail through this policy and "everything else they accepted" (`AcceptanceTrailList.tsx`, the opened
    row marked), capped at 50 with "Showing their 50 most recent acceptances. The table above holds them all.";
    empty "This is their only acceptance of this policy." and "They have accepted nothing else."

### Server

- [ ] Allowlist (`policyAcceptance.service.ts` `ACCEPTANCE_TABLE_CONFIG`): search policy_no, policy_slug,
  policy_title (the placeholder promises name and email, but those are joined after the page and cannot be
  searched: the port should make person search real); sort accepted_at, policy_no, policy_slug, policy_title,
  policy_updated_at, method, surface; filters the same plus content_hash, method and surface enums, dates.
- [ ] Rows are upserted on (user, policy, content hash), so double submits settle to one fact; the policy identity is
  copied onto the row because policies can be hard-deleted.
- [ ] `policyAcceptanceDetail` assembles the row, the live account, the live policy, its versions, the accepted
  version (by hash) and the two trails (`USER_ACCEPTANCE_LIMIT` 50).
- [ ] Reads: the legal roles plus `LOGS_READER` (`ACCEPTANCE_LOG_READ`).

### MCP

- Duncit (category `legal`): `legal_policy_acceptances_table`, `legal_policy_acceptance_detail`.
- [ ] dashapp needs `logs_acceptances_list` (method, surface, policy, content hash, from/to, q including person) and
  `logs_acceptance_get` (the row, plus the trails from the mirror).

### dashapp today: missing

The logs portal has no acceptance log. Legal has `acceptances` (`writes: extension`: email, name, policy, policyNo,
policyTitle, policySlug, contentHash, policyUpdatedAt, method, surface, signedName, organization, acceptedAt).

Gaps:

- [ ] A logs module `policy-acceptances` mirroring `legal.acceptances.created`.
- [ ] The table with the columns above, person search, method and surface labels.
- [ ] A detail view with the acceptance facts and the two trails from the mirror. The live person, live policy and
  version history belong to Legal: show "Open in Legal" by URL, or mirror policy versions through
  `legal.policy-versions` events if the stale/current verdict is needed in logs.
- [ ] MCP tools.

---

## Shared building blocks the port needs

Checked against `DA/engine/src` and `DA/ui/src`.

### Already in dashapp

- `Extension` trait with `routes`, `public_routes` (CORS for any origin, key-authenticated, rate limited with
  `AppState::limiter`), `on_event`, `init` and `mcp_tools` (`McpTool::read` / `write`, with `org`, `reason` and the
  `_mcp_audit` log) (`DA/engine/src/extension.rs`, `mcp.rs`).
- Reactions with `create` (idempotent per source record) and `update`, `when` conditions and `$values` mapping,
  including file links from the sending portal (`DA/engine/src/reactions.rs`).
- Events store with `subscribe: ["#"]` and a 365-day audit TTL (`DA/engine/src/events.rs`).
- `LogView` (tabs over a select field, select filters, fixed columns, search, paging, a 560 px drawer with every
  value, `detailExtra`, actions, `reloadKey`), `LogDetail`, `CodeBlock`, `prettyJson` (`DA/ui/src/kit/LogView.tsx`).
- `KeyValues`, `Stat`, `StatusChip`, `Card`, `Empty`, `Problem`, `Loading`, `FormDialog`, `TrendChart`, `SpecChart`,
  `ChartGrid`, `SectionHeader`, `ModuleSection`.

### Missing

| Kind | Name | Why |
| --- | --- | --- |
| engine | Extension scheduled jobs | Daily retention sweeps (telemetry 1–90 days, blocked requests, AI calls 180 days, email and message logs) and an optional provider-report sync; only the 5 s outbox and the hourly file sweep exist (`lib.rs:148`). |
| engine | Retention per module | Delete or expire rows older than N days on a date field, N read from a settings record; a TTL backstop index. |
| engine | Typed list filters and filter-wide aggregates | Date and number ranges, `in`, contains and not-equals on the list API; counts per status and sums for a filtered view (email 7-day stats, 24 h blocked stats, payment totals, delete counts). Today filters are equality only. |
| engine | Query-scoped bulk delete with count preview | Delete by ids or by the current list query plus a date window, preview the count, record who deleted what (telemetry, email logs). |
| engine | Portal settings record | One settings document per org (telemetry levels, retention days, feed key). |
| engine | Shared ingest and feed keys | Mint, rotate, revoke and compare keys in constant time for public ingest and keyed GET feeds; the analytics portal has its own `_ingest_keys` store today. |
| engine | Telemetry emit helper | Every Rust portal publishes warn and error records as events the logs portal mirrors, with app, release, environment and request context. |
| engine | KPI compare and targets | Previous-period value and change on every KPI, calendar periods, and stored targets per KPI, for the logs dashboard. |
| ui | Full data table | Column chooser with a stored layout per table id, hidden-by-default columns, typed column filters with chips, column sort, density, row selection with "select all matching", CSV and JSON export, row click, auto refresh, external filters, a toolbar slot. Every Duncit log uses it; `RecordTable` and `LogView` have none of these. |
| ui | Record detail route | `/o/:org/:section/:id` with a back link that restores the tab and filters, header chips, and a not-found state (telemetry log detail, payment detail). |
| ui | URL-synced tabs and params | `?selectedtab=`, quick-filter chips, `?wacampaign=`, drawer tab; replace mode. |
| ui | Toast host and confirm dialog | One notify host for every page, and a destructive confirm with a summary line (bulk delete, delete everything, import). |
| ui | Date-time window picker with presets | Older than 7, 30 or 90 days, no limit, From/To with an inverted-range warning; plus a date-only window form with max span (OTP). |
| ui | JSON import/export buttons | A file picker with versioned envelope validation and per-row messages. |
| ui | Copy-to-clipboard button | Feed URLs and ids, with a toast. |
| ui | Sandboxed HTML preview | An iframe from `srcDoc` with an HTML tab and copy, for email bodies. |
| ui | Image preview in a drawer | Thumbnail cell and a preview with "Open image" (image checks). |
| ui | Stat strip with polling | Stat cards and top-N chips refreshed every 30 s (blocked requests, payment totals). |
| ui | Sidebar nav groups | Group headers (Tech, AI, Communications, Finance, Legal) over the logs sections. |
| ui | Analytics dashboard kit | KPI tile with previous value, change and target line; target dialog; rolling and calendar period controls with compare; a rearrangeable layout saved per person. |
| ui | Browser telemetry SDK | Captures window errors, unhandled rejections and error-boundary crashes in every portal's web app and posts them to the logs portal's public ingest route. |

---

## Excluded

| Route | Reason |
| --- | --- |
| `/gift-cards/logs` | Gift card ledger (`GiftCardLogsPage`, Loyalty console): gift cards are Duncit-only. |
| `/duncit-coin/transactions` | Duncit Coin ledger (`CoinTransactionsPage`): Duncit-only currency. |
| `/duncit-coin/transactions/:id` | Duncit Coin transaction detail (`CoinTransactionDetailPage`): Duncit-only currency. |
| `/pod-monitoring` | Pod Monitoring (AI) (`@duncit/entity-consoles` `PodMonitoringPage`): the AI risk-scored audit trail of pod edits, Duncit-only pods. |
| `/msg91-otp/analytics` | Not mounted in the Logs console (`LG/routes.tsx`); the OTP analytics page belongs to the Communications port. |
| `/telemetry/logs-settings`, `/telemetry/bugs`, `/telemetry/dashboard` | Tests console pages, not mounted in Logs. The settings fields are listed in group 5 because dashapp's logs portal owns telemetry. |

Parts dropped inside kept screens: the dashboard's `log_gift_card`, `log_coin` and `log_pod_audit` tiles, the
`log_ledgers` trend and the pod lines of `log_trust`, and their status breakdowns; the payment log's coin columns and
gift-card source; the payment detail's `CoinsCard` and `GiftCardBlock`, and the pod title and link on the booking
card; the `CLUB_ADMIN` copy bundle (used only by Pod Monitoring); OpenWA (the WhatsApp log here is the AiSensy feed,
ported as a generic WhatsApp connection); Duncit app builds and the app simulator (not referenced by any page in
scope).
