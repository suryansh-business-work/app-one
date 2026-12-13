# Duncit port: AI portal, part "all" (parity checklist)

This checklist covers the whole Duncit AI console (`portals/ai`). That means:

- the dashboard
- AI features and their switches
- model call logs, spend and the price list (rate card)
- the AI Library (prompt library, prompt detail, public share page and JSON feed)
- AI Monitoring of uploaded images
- Usage & Limits
- email automation flows (builder, runs and test chat)
- the in-product AI assistant, which Duncit calls "Ask Duncit": its admin pages and the server runtime they control

Ticking a line means dashapp does that thing at the same depth, in Rust (`portal-engine` + `portals/ai/server`) and React +
MUI (`portals/ai/web` on `@dashapp/platform-ui`).

How paths are written:

- Duncit UI paths are relative to `portals/ai/src/` in `duncit-all`.
- Duncit server paths start with `server/src/`.
- Shared Duncit packages are written `packages/<name>`. This part leans on `packages/ai-prompts` (about 3,900 lines),
  `packages/automation-builder` (about 5,700 lines), `packages/dashboard` (DuncitDashboard), `packages/table`
  (DuncitTable), `packages/dialogs`, `packages/tabs` and `packages/forms/src/ai-usage-request`.
- dashapp paths start with `core/platform/`.

Other parts cover these Duncit areas, so they are not inventoried here:

- The OpenAI model catalogue (`server/src/modules/ai/openaiModels/`, the `openAiModel*` operations, defaults per kind,
  effort, sync). See `docs/duncit-port/tech/infra.md` group 6 `env-openai-models`. The prompt editor's model picker and
  Ask Duncit's model fields depend on it.
- WhatsApp bots (AiSensy / OpenWA). Duncit moved these to the Agents console. The `whatsappBotTypeDefs` tools are lent to
  the `ai` MCP category, but they are out of scope here.
- The `ai` MCP category also holds `agent`, `askBot`, `intel`, `speech`, `videoGen`, `reel` and `workflow` type
  definitions. Those belong to the Agents, Intel, Marketing (Reel Studio) and Workflows parts.

Status legend: **missing** means nothing exists in dashapp. **shallow** means a record list or a partial view exists, but the
behaviour, provider wiring or depth is missing. **equivalent** means parity.

---

## 0. Summary

| # | Group | Duncit routes | Components | dashapp today | Status |
|---|---|---|---|---|---|
| 1 | shell-nav | `/login`, `/profile`, `*`, nav groups | 16 | Portal shell, sections grouped in `portal.json` | shallow |
| 2 | overview-dashboard | `/` | 10 | `dashboard` custom section (`Dashboard.tsx`, `GET overview`) | shallow |
| 3 | ai-features | `/ai-features`, `/ai-features/:key` | 9 | `features` module + feature page in `FeaturesDashboard.tsx`, `POST features/{id}/switch` | shallow |
| 4 | features-dashboard | `/ai-features/dashboard` | 6 | `features-dashboard` custom section | shallow |
| 5 | openai-logs | `/openai/logs` | 4 | `usage` module (generic table) | shallow |
| 6 | openai-dashboard-rates | `/openai` | 7 | `models` custom section + `rate-cards` module | shallow |
| 7 | library-dashboard | `/library/dashboard` | 5 | `library-dashboard` custom section | shallow |
| 8 | prompt-library | `/library` | 29 | `prompts` module + `POST prompts/{id}/preview` | shallow |
| 9 | prompt-detail | `/library?prompt=&promptTab=` | 17 | none | missing |
| 10 | public-prompt-share | `/p/:token`, REST feed | 6 | none | missing |
| 11 | monitoring-logs | `/monitoring` | 4 | `checks` module + `POST checks/{id}/verdict` | shallow |
| 12 | monitoring-settings | `/monitoring/settings` | 4 | `monitoring-settings` custom section, `GET/PUT monitoring/settings` | shallow |
| 13 | limits-overview-people-apps | `/limits`, `/limits/people`, `/limits/apps` | 27 | `limits` custom section (`Limits.tsx`), `limits/*` routes | shallow |
| 14 | limits-history-subscriptions | `/limits/history`, `/limits/subscriptions` | 4 | `history` custom section (`History.tsx`) | shallow |
| 15 | limits-requests-settings | `/limits/requests`, `/limits/settings` | 10 | `requests`, `limit-settings` custom sections | shallow |
| 16 | automation-flows-list | `/automation/email` | 15 | `flows` custom section (list + new flow) | shallow |
| 17 | automation-builder | `/automation/email/:flowId` | 34 | `FlowEditor` inside `Flows.tsx`, `flows.rs` validate | shallow |
| 18 | automation-runs-test | builder › Runs, Test, Run now | 13 | simulated test (`POST flows/{id}/test`), `flow-runs` module | shallow |
| 19 | assistant-dashboard-cost | `/ask-duncit`, `/ask-duncit/cost` | 16 | none | missing |
| 20 | assistant-logs | `/ask-duncit/logs`, `/live`, `/out-of-context`, `/violations` | 15 | none | missing |
| 21 | assistant-knowledge-models-feedback | `/ask-duncit/knowledge`, `/models`, `/prompts`, `/feedback`, `/flags` | 15 | none (`agents` module is a registry only) | missing |
| 22 | assistant-context | `/ask-duncit/context` | 14 | none | missing |
| 23 | assistant-access-control | `/ask-duncit/users`, `/tools`, `/guard`, `/control-center` | 29 | none | missing |
| 24 | assistant-runtime | (member apps' chat; server only in this portal) | 0 | none | missing |
| | **Total** | | **309** | | |

### MCP

- **Duncit** derives one MCP tool per GraphQL Query or Mutation field.
  - Naming: `server/src/microservices/mcp/catalog/build.ts` and `naming.ts`. A tool is named `<category>_<snake_field>`, so
    `setAiFeatureEnabled` becomes `ai_set_ai_feature_enabled` and `openAiUsageDashboard` becomes `ai_open_ai_usage_dashboard`.
    The `ai` category is not in `SELF_NAMED`, so the word "ai" repeats.
  - Category mapping: `catalog/categories.ts` lines 262–282. The ai, askDuncit, askDuncitAdmin, aiPrompt, aiPromptLibrary,
    openAiUsage, openAiModel, chatModel, aiFeature, aiLimits, aiOverview, aiMonitoring and automation type definitions all
    map to `ai`. `chatVoiceTypeDefs` is `null`.
  - Denylist (`catalog/denylist.ts`):
    - `recordAiPromptEvent` (line 122): analytics are reported by the portal only.
    - `decideAskDuncitAction` (line 164): approving a change the assistant proposed is a human decision.
  - Behind `mcp_confirm` (`catalog/risk.ts`):
    - `updateAiLimitSettings`, `setAiLimit`, `addAiLimitExtra`, `setAiLimitBlocked`, `resetAiLimit`, `decideAiLimitRequest`
    - `startAutomationRun`, `startAutomationTest`, `resumeAutomationTest`, `setAutomationFlowStatus`
    - `setAskDuncitKillSwitch`, `setAskDuncitToolAccess`, `updateAskDuncitControl`, `updateAskDuncitRolePolicy`,
      `updateAskDuncitGuard`, `updateAskDuncitUserAccess`, `setAskDuncitUserToolAccess`, `updateAskDuncitContext`,
      `createAskDuncitContextBlock`, `updateAskDuncitContextBlock`
    - `enableAiPromptPublicShare`
  - There are no hand-written AI tools. `microservices/mcp/tools/` has no `ai` folder.
- **dashapp**:
  - `core/platform/engine/src/mcp.rs` serves the generic tools: `list_organizations`, `describe_portal`, `list_records`,
    `get_record`, `create_record`, `update_record`, `delete_record` and `summary`.
  - `core/platform/engine/src/extension.rs` now has `Extension::mcp_tools()` with `McpTool::read` and `McpTool::write`.
    This is uncommitted work on staging.
  - `portals/ai/server/src/main.rs` registers **no** extension tools, so none of the AI actions below is reachable over
    MCP today: switch a feature, record a call, set, extra, block or reset a limit, decide a request, validate or test a
    flow, a monitoring verdict, a prompt preview.
  - Writes are refused on extension-written modules (`usage`, `flow-runs`, `limits`, `limit-requests`, `limit-alerts`,
    `monitoring-settings`).
  - `features`, `flows` and `checks` accept generic `update_record`, which bypasses the switch audit, graph validation and
    the verdict derivation. `docs/duncit-port.md` already lists this as an open item.
  - There is no confirm gate (`mcp_confirm`) for risky writes.

---

## 1. shell-nav: Shell, navigation, shared charts

**Duncit sources (16):**

- `App.tsx`, `main.tsx`, `apollo.ts`, `theme.ts`
- `config/app-config.ts`, `config/url-configs.ts`
- `components/AppShell.tsx`
- `lib/session.ts`, `lib/usd.ts`, `lib/library-links.ts`
- `pages/LoginPage.tsx`
- `components/charts/RankBars.tsx`, `components/charts/TrendChart.tsx`, `components/charts/rankWidget.tsx`,
  `components/charts/ranking.ts`, `components/charts/summaries.ts`

**Packages:** `packages/shell` (PortalAppShell, createAuthed, useTranslation, RhfModelSelect), `packages/dashboard`
(DuncitDashboard), `packages/dialogs` (NotifyHost, useConfirm), `packages/forms/src/ai-usage-request`
(AiLimitHost, AiLimitDialog).

### Routes and navigation (`App.tsx`, `config/app-config.ts`)

- [ ] Every page requires role `AI_MANAGER`. The accent colour is purple (`theme.ts`). The rate-limiter app key `ai` is sent with every call (`apollo.ts`).
- [ ] Routes:
  - `/login`, `/profile`
  - `/p/:token` (public, no sign-in)
  - `/`, `/library`, `/library/dashboard`
  - `/ai-features`, `/ai-features/dashboard`, `/ai-features/:key`
  - `/openai`, `/openai/logs`
  - `/monitoring`, `/monitoring/settings`
  - `/limits/*` (7), `/ask-duncit/*` (16), `/automation/email[/:flowId]`
  - `/automation/whatsapp*` and `/reels*` are moved notices (Excluded)
  - `*` → `/`
- [ ] Navigation groups with children (`config/app-config.ts` lines 27–111):
  - Dashboard
  - Usage & Limits (7): Overview, People, Apps & Portals, History, Own Subscriptions, Requests, Settings
  - AI Library (2): Dashboard, Library
  - AI Features (2): Dashboard, Features
  - OpenAI (2): Dashboard, Logs
  - AI Monitoring (2): Logs, Settings
  - Assistant (8): Dashboard, Prompt Context, Knowledge Base, Prompt Management, Model & LLM Settings, Feedback & Evaluation, Cost & Usage Analytics, Feature Flags
  - Assistant Logs (4): All Logs, Live Conversations, Out-of-Context Queries, Security & Access Violations
  - Assistant Access (4): User Access, MCP & Tool Management, Prompt Injection, AI Agent Control Center
  - Automation (1): Email
- [ ] i18n bundles: AI_BUNDLE, AI_ASK_DUNCIT_BUNDLE, AI_USAGE_LIMITS_BUNDLE, ASK_DUNCIT_BUNDLE (`main.tsx`). dashapp has no i18n layer, so this is English-only parity unless decided otherwise.
- [ ] `lib/library-links.ts`: `libraryPromptPath(key)` builds `/library?selectedtab=CODE&prompt=<key>`. Used by AI Features, Library dashboard and the assistant's Prompt Management.
- [ ] `lib/usd.ts`: USD formatting. Fractions of a cent show more decimals.

### Shared charts (`components/charts/*`)

- [ ] RankBars (`RankBars.tsx`):
  - horizontal Chart.js bars, up to 3 stacked series, 26 px per row
  - empty text, an aria summary, and a value formatter per series
- [ ] TrendChart (`charts/TrendChart.tsx`): daily bars (optionally stacked) or a line, using the admin's date format, with a screen-reader summary (`summaries.ts` `trendSummary`).
- [ ] `ranking.ts` `rankBy`: top 10, values > 0 only, sorted descending, ties broken by label.
- [ ] `rankWidget.tsx`: a dashboard widget wrapping RankBars with id, title, layout and details link.
- [ ] `summaries.ts`: the `percent` and `millis` formatters.

### Shell-wide AI limit dialog (`packages/forms/src/ai-usage-request/AiLimitHost.tsx`, `AiLimitDialog.tsx`)

- [ ] Any API response that carries an AI-limit refusal (`server/src/modules/ai/aiLimits/aiLimits.plugin.ts` puts it on the response and its first error) opens one "limit reached" dialog. It shows what stopped the call and when the allowance resets, and offers "Ask for more" (`requestMoreAiUsage`). This works in every console with no per-screen code.

**dashapp today:**

- Done:
  - The portal shell (`ui/src/shell/Shell.tsx`, `PortalApp.tsx`).
  - `portal.json` sections with `group` (AI features, Prompt library, Automation, Usage and limits, Models, Monitoring).
  - `TrendChart` and `SpecChart` exist.
- Gaps:
  - No `AI_MANAGER`-style portal role. Org owner and admin are used instead.
  - No RankBars-style ranked horizontal bar chart.
  - No draggable dashboard with a per-user layout.
  - No shell-wide AI-limit dialog.
  - No assistant nav groups.
  - No public route `/p/:token` in `PortalApp`.

---

## 2. overview-dashboard: AI dashboard

**Duncit sources (10):** `pages/overview-dashboard/index.tsx`, `queries.ts`, `kpis.tsx`, `widgets.tsx`, `trends.tsx`,
`breakdowns.tsx`, `RecentCalls.tsx`, `OverviewHeader.tsx`, `DetailsLink.tsx`, `change.ts`

**Server:** `server/src/modules/ai/aiOverview/aiOverview.service.ts`, `aiOverview.math.ts`, `aiOverview.schema.ts`,
`aiOverview.resolver.ts`

### Data (`queries.ts`, `aiOverviewDashboard(range_days)`)

- [ ] Polled every 60 s. Returns:
  - totals: calls, success, failed, skipped, error_rate, prompt/completion/total tokens, cost_usd, avg_duration_ms, active_users, unpriced_calls
  - change against the previous window of the same length: calls, cost, tokens, users, latency, error_rate_points
  - daily series: calls, success, failed, skipped, tokens, cost, avg_ms, active_users
  - by_model: calls, failed, failure_rate, tokens, cost, avg_ms
  - by_feature: key, label, module, calls, failed, tokens, cost, avg
  - by_module; features_total, features_enabled
  - top_users: user_id, name, calls, cost
  - monitoring: scanned, flagged, blocked, failed, by_risk
  - automation: runs, completed, failed, in_progress, by_status, active_flows, total_flows
  - recent: the 10 latest calls

### Header (`OverviewHeader.tsx`)

- [ ] RangeSelect `?days=`: 1, 7, 30 or 90; default 30.
- [ ] An "updated at … refreshes every 60 s" line.
- [ ] Alerts:
  - load failed (error, with Retry)
  - refresh failed (warning, with Retry)
  - no calls in range (info)
  - unpriced calls (warning)

### Widgets (`widgets.tsx`, `DuncitDashboard dashboardId="ai.home"`; the layout is draggable and saved per user)

- [ ] KPI row (`kpis.tsx`, `change.ts`): cost, calls, tokens, error rate, latency, users.
  - Each hint shows the % change against the previous window.
  - The hint colour follows a `better` direction per KPI (up is good, down is good, or neutral).
- [ ] Summary row:
  - features enabled/total → `/ai-features?days=`
  - images scanned → `/monitoring`
  - automation runs → `/automation/email`
- [ ] Trends (`trends.tsx`):
  - daily calls, stacked answered / failed / skipped
  - daily cost, tokens, latency and users as lines
- [ ] 12 rank cards (`breakdowns.tsx`, each with a `DetailsLink` where one exists):
  - model cost, model calls, slowest models, failing models
  - feature cost, feature calls, failing features
  - area cost
  - scans by risk
  - top users by calls, top users by cost
  - runs by status
- [ ] Recent calls (`RecentCalls.tsx`): the 10 latest calls. A row opens the call drawer (group 5).

### Server rules (`aiOverview.service.ts`, `aiOverview.math.ts`)

- [ ] One read of everything. Every aggregation starts with a `created_at` match. Independent reads run in parallel.
- [ ] Per-feature rows are the AI Features list itself, so the dashboard and AI Features never disagree.
- [ ] The previous window has the same length as the current one. Change % is null when there is nothing to compare.

**MCP.**

- Duncit: `ai_ai_overview_dashboard`.
- dashapp must expose: `ai_overview` (read, `range_days`).

**dashapp today:**

- Done:
  - `GET /api/o/:org/overview`; `web/src/Dashboard.tsx` (84 lines).
  - Stats: spend, calls, failed, stopped, tokens, people, average time, each with a change hint.
  - Group tables by model, feature and person.
  - Latest failures; monitoring and automation tallies.
  - `stats.rs` (change, groups, tallies).
- Gaps:
  - No 60 s polling or "updated at" line.
  - No trend charts (stacked calls, cost/tokens/latency/users lines).
  - No 12 rank cards with details links (dashapp has group tables).
  - No feature/scan/run summary links.
  - No recent-calls list opening a call drawer.
  - No unpriced or refresh-failed alerts.
  - No draggable per-user layout.
  - No `better`-direction colouring.

---

## 3. ai-features: AI features list and feature page

**Duncit sources (9):** `pages/ai-features/index.tsx`, `queries.ts`, `FeaturesTable.tsx`, `FeatureSwitch.tsx`,
`useFeatureToggle.ts`, `RangeSelect.tsx`, `FeaturePrompts.tsx`, `detail/index.tsx`, `detail/FeatureSummary.tsx`

**Server:**

- `server/src/modules/ai/aiFeature/aiFeature.service.ts`, `aiFeature.guard.ts`, `aiFeature.model.ts`, `aiFeature.schema.ts`, `aiFeature.resolver.ts`
- `server/src/modules/ai/openaiUsage/openaiUsage.tasks.ts` (the `OPENAI_TASKS` catalogue, about 90 tasks across about 20 areas)
- `server/src/modules/ai/prompt/catalog/byTask.ts`

### Features list (`FeaturesTable.tsx`, `DuncitTable tableId="ai-features"`)

- [ ] Queries: `aiFeatures(range_days)` and `aiFeature(key, range_days)` (`queries.ts`). Fields:
  - key, label, module, description, when_off, enabled
  - updated_by_name, updated_at, range_days
  - calls, failed, skipped, prompt/completion/total tokens, cost_usd, avg_duration_ms, unpriced_calls, last_called_at
  - prompts[{key, name, role, in_library, matches_default}], prompts_note
- [ ] Filtering is client-side. Default sort: cost desc. A row click opens `/ai-features/:key?days=`.
- [ ] Columns:

  | Column | Notes |
  |---|---|
  | Feature | label + key |
  | Area | module |
  | Prompts | links to `/library?selectedtab=CODE&prompt=<key>`; icon for "not in library" (pending) and for "edited from default" (`FeaturePrompts.tsx`) |
  | Status | switch (`FeatureSwitch.tsx`) |
  | Calls, Input tokens, Output tokens | |
  | Cost | warning tooltip when the feature has unpriced calls |
  | Last call | |
- [ ] RangeSelect (`RangeSelect.tsx`): `?days=` from 1, 7, 30 or 90.

### Switching (`useFeatureToggle.ts`, `FeatureSwitch.tsx`)

- [ ] Turning a feature **off** opens a destructive confirm. Its message is the feature's `when_off` text (what stops working for people).
- [ ] Turning a feature on needs no confirm.
- [ ] A toast follows either way. The change is audited.
- [ ] Mutation: `setAiFeatureEnabled(key, enabled)`.

### Feature page (`detail/index.tsx`, `detail/FeatureSummary.tsx`)

- [ ] Back button and RangeSelect.
- [ ] Summary:
  - title, key · module, description, switch
  - an alert with the when-off text and "changed by X at Y"
  - a prompts panel (system first, then user, with library status)
- [ ] KPI tiles: calls (with failed/skipped), input tokens, output tokens, cost (with an unpriced note), average time.
- [ ] The feature's calls: OpenAiLogsTable pinned to this task (a base filter, not a column filter), with the call drawer (group 5).

### Server rules

- [ ] `aiFeature.guard.ts`: **the one check in front of every AI call**, read by the single call funnel.
  - Fails **open**: a missing row, no DB or a failed read all mean ON.
  - Cached for a short window. The saving process clears its cache; other processes pick the change up within the window.
- [ ] `aiFeature.model.ts`: sparse. No row means ON. Nothing is seeded; a task added to the catalogue later starts ON.
  - `updated_by_*` is denormalized.
  - The audit comes from the table change-log plugin.
- [ ] `aiFeature.service.ts`:
  - The list is three queries: one aggregation by task over the range, one read of switches, one read of library bodies.
  - The range defaults to 30 days, max 90. Usage is kept 180 days.
  - Unpriced tokens make the cost a floor.
  - A feature's prompts come from the catalogue (`byTask.ts`), never stored twice.
  - Toggling is idempotent.
- [ ] The catalogue (`openaiUsage.tasks.ts`) is the single list of features: key, label, module, description, when_off. Each portal registers its own AI features in it.

**MCP.**

- Duncit: `ai_ai_features`, `ai_ai_feature`, `ai_set_ai_feature_enabled`.
- dashapp must expose:
  - `ai_feature_list` (read, range)
  - `ai_feature_get` (read, key or id, range)
  - `ai_feature_switch` (write: key, enabled, reason; audited)

**dashapp today:**

- Done:
  - `features` module (`writes: "api"`): key, area, enabled, whenOff, model, systemPrompt/userPrompt refs, temperature, maxTokens, switchedBy, switchedAt.
  - `GET features/{id}`, `POST features/{id}/switch`.
  - Feature page inside `FeaturesDashboard.tsx`: SwitchDialog with the when-off text, stats, cost per day, by model, latest calls.
- Gaps:
  - Features are free-form records (create/delete allowed) instead of a catalogue each portal registers.
  - No list table with the Prompts column (library status, edited icon).
  - The cost column has no unpriced tooltip.
  - There is no last-call column.
  - The range isn't in the URL.
  - The feature page has no full server-paged call log with drawer, only latest calls.
  - No fail-open cached switch read by a call funnel. dashapp has no funnel (see Shared: AI call funnel).
  - Generic `update_record` can flip `enabled` without the switch route.

---

## 4. features-dashboard: AI Features dashboard

**Duncit sources (6):** `pages/ai-features-dashboard/index.tsx`, `queries.ts`, `kpis.tsx`, `widgets.tsx`, `rankings.ts`,
`OffFeatures.tsx`

**Server:** `server/src/modules/ai/aiFeature/aiFeature.dashboard.ts`, `aiFeature.service.ts` (`aiFeaturesDashboard`)

- [ ] Query `aiFeaturesDashboard(range_days)`. Returns:
  - totals
  - by_area: module, features, enabled, calls, failed, tokens, cost, avg
  - a daily series
  - the feature rows

  Layout id `ai.features` (`queries.ts`).
- [ ] KPIs (`kpis.tsx`):
  - cost, with a cost-per-call hint
  - calls, with an answered-rate hint
  - tokens, with an in/out hint
  - latency
  - features used / total, with an off-count hint
  - failures (failed + skipped)
- [ ] Charts (`widgets.tsx`, `rankings.ts`):
  - daily calls, stacked
  - daily cost line, daily latency line
  - rank cards:
    - cost by area
    - top cost, top calls
    - slowest
    - failing (failure rate = failed / calls, to 0.1%)
- [ ] Switched-off list (`OffFeatures.tsx`): every feature that is off, each linking to its page.
- [ ] An alert for unpriced calls, and a link to all features.
- [ ] Server math (`aiFeature.dashboard.ts`):
  - Totals are summed from the feature rows.
  - The overall average weighs each feature by its calls (not a mean of averages).
  - Areas are sorted by cost desc, then calls, then name.
  - The day series has no gaps (DST-safe half-day walk), and an empty day is zero.

**MCP.**

- Duncit: `ai_ai_features_dashboard`.
- dashapp must expose: `ai_features_dashboard` (read, range).

**dashapp today:**

- Done:
  - `GET features/dashboard`; `FeaturesDashboard.tsx` (191 lines): features, calls, failed, stopped, tokens, cost (with unpriced hint), average time, cost per day, tables.
  - `stats.rs` weighs averages by calls and fills empty days with zero.
- Gaps:
  - No daily calls stacked chart; no latency line.
  - No rank cards (top cost, calls, slowest, failing by rate).
  - No switched-off list.
  - No answered-rate or cost-per-call hints.
  - No draggable layout.

---

## 5. openai-logs: Model call logs

**Duncit sources (4):** `pages/openai-logs/index.tsx`, `queries.ts`, `OpenAiLogsTable.tsx`, `OpenAiLogDrawer.tsx`

**Server:** `server/src/modules/ai/openaiUsage/openaiUsage.model.ts`, `openaiUsage.service.ts`, `openaiUsage.schema.ts`,
`openaiUsage.resolver.ts`, `openaiUsage.tasks.ts`

### Table (`OpenAiLogsTable.tsx`, `tableId="ai-openai-logs"`)

- [ ] Server-paged: `openAiUsageLogsTable(query: TableQueryInput, task)`. `task` pins the table to one feature as a base filter.
- [ ] Filter options come from `openAiTaskCatalogue`: tasks {key, label, module} and modules.
- [ ] Default sort: created_at desc.
- [ ] Columns:

  | Column | Notes |
  |---|---|
  | When | |
  | Status | enum SUCCESS / FAILED / SKIPPED; SKIPPED reads "Not configured" in warning colour |
  | Task | enum from the catalogue; label + detail |
  | Area | enum |
  | Model | |
  | Person | not sortable or filterable |
  | App, Device | |
  | Tokens | total, "in · out" |
  | Cost | "unpriced" in warning colour |
  | Took | ms |
  | Reason | error message |

### Drawer (`OpenAiLogDrawer.tsx`, 560 px)

- [ ] `openAiUsageLog(id)` adds request_preview, response_preview (2,000 characters each) and user_id.
- [ ] Facts:
  - Task, Area, Detail, Model, Tokens, Cost, Took
  - HTTP status ("never sent" when 0)
  - When
- [ ] The error text.
- [ ] "Prompt sent" and "Answer returned" in `pre` blocks.

### Server rules (`openaiUsage.model.ts`, `openaiUsage.service.ts`)

- [ ] One row per request, including failed calls and calls SKIPPED because no key is configured, the feature is off or a limit was hit.
  - A skipped call uses nothing.
  - Written only by the single funnel (`services/openai/openai.client.ts`). An un-funnelled call is invisible.
- [ ] Row fields:
  - task key, a denormalized task label, area/module
  - `prompt_keys` (the library prompts this call was built from, stamped at call time)
  - detail (free context)
  - model, status, http_status (0 = no response)
  - tokens; `cost_usd` frozen at write time; `priced`
  - truncated request/response previews, error
  - channel (MWEB, NATIVE, PORTAL, SYSTEM, OTHER), app, device platform, device name, device id, user
- [ ] Cost is frozen at the rate in force: history is never re-priced. Money is rounded once (to a millionth of a USD).
  - A model with no rate is stored at zero with `priced: false`. It is surfaced by name, never guessed.
- [ ] TTL 180 days.
- [ ] Indexes: per prompt newest-first, per task newest-first, per person/channel/app newest-first.

**MCP.**

- Duncit: `ai_open_ai_usage_logs_table`, `ai_open_ai_usage_log`, `ai_open_ai_task_catalogue`.
- dashapp must expose:
  - `ai_call_list` (read: paged, filters task/area/status/model/person/app, sort)
  - `ai_call_get` (read: with previews)
  - `ai_task_catalogue` (read)
  - `ai_call_record` (write, service-to-service; used by the funnel, not agents)

**dashapp today:**

- Done:
  - `usage` module (`writes: "extension"`): task, feature/prompt refs, model, provider, status, person, agent, channel, app, device, tokens, cost, priced, durationMs, httpStatus, request/response preview, error.
  - `POST calls` prices the call on the rate card.
  - Generic RecordTable/RecordDialog.
- Gaps:
  - No catalogue-driven enum filters (task, area).
  - SKIPPED isn't shown as "Not configured" or in warning colour.
  - No "unpriced" cost marker.
  - No "in · out" tokens cell.
  - No 560 px drawer with facts and `pre` prompt/answer blocks.
  - No per-feature base filter used by the feature page.
  - No `prompt_keys` (multi) on a call.
  - No 180-day TTL on `usage`.
  - No device id/name split.

---

## 6. openai-dashboard-rates: Spend dashboard and the price list

**Duncit sources (7):** `pages/openai-dashboard/index.tsx`, `queries.ts`, `widgets.tsx`, `SpendBars.tsx`,
`TaskSpendTable.tsx`, `RateCardList.tsx`, `RateCardDialog.tsx`

**Server:** `server/src/modules/ai/openaiUsage/openaiUsage.service.ts` (dashboard, `upsertOpenAiModelPrice`, live price
sync), `openaiUsage.model.ts` (seeded prices, `$setOnInsert`), `server/src/modules/ai/openaiModels/openaiModels.pricing.ts`

- [ ] Query `openAiUsageDashboard(range_days)`. Range default **7** (options 1, 7, 30, 90). Returns:
  - totals, all_time_calls, all_time_cost
  - by_task, by_module, by_model, series
  - unpriced_models
  - prices: id, model, input_per_1m, output_per_1m, source LIVE|MANUAL|SEED, updated_at
- [ ] Widgets (layout `ai.openai`, `widgets.tsx`):
  - KPIs:
    - spend, with an all-time hint
    - calls, with average ms
    - tokens
    - failures
  - Task spend table (`TaskSpendTable.tsx`): task, area, calls, failed chip, tokens, average time, cost.
  - SpendBars (`SpendBars.tsx`): bar length is cost; by area and by model.
  - Daily spend bars.
  - Unpriced-models warning, listing the models by name.
- [ ] Rate card list (`RateCardList.tsx`):
  - each rate with model, input/output per 1M, a source chip (LIVE, MANUAL, SEED) and updated time
  - an "Add model" button and an edit button per rate
- [ ] Rate dialog (`RateCardDialog.tsx`), mutation `upsertOpenAiModelPrice`:
  - model: required, ≤ 80 characters; disabled when editing
  - input/output per 1M: number ≥ 0
  - copy: a saved rate changes only future calls; history is never rewritten
- [ ] Server rules:
  - Seeded list prices on first boot (`$setOnInsert`, so edits survive a reboot).
  - Live price sync writes LIVE rates but never overwrites a MANUAL rate (it may be a negotiated price).
  - A rate saved before `source` existed counts as MANUAL unless it is exactly the seeded rate.
  - Rates are cached briefly so a burst of calls shares one read.

**MCP.**

- Duncit: `ai_open_ai_usage_dashboard`, `ai_upsert_open_ai_model_price`.
- dashapp must expose:
  - `ai_spend_dashboard` (read)
  - `ai_rate_list` (read)
  - `ai_rate_upsert` (write)
  - `ai_rate_delete` (write)

**dashapp today:**

- Done:
  - `rate-cards` module: model unique, provider, input/output/cached per 1M, priceSource, notes.
  - `GET models`; `Models.tsx` (130 lines): spent, calls, tokens, calls with no price, by task, by model, price table, RateDialog.
- Gaps:
  - No all-time totals.
  - No failures KPI with average ms.
  - No task spend table with failed chip.
  - No cost-length SpendBars; no daily spend bars.
  - No source chip, no LIVE/MANUAL/SEED semantics, no seeded prices, no live price sync job.
  - Model isn't locked on edit.
  - Range default and options differ.

---

## 7. library-dashboard: AI Library dashboard

**Duncit sources (5):** `pages/library-dashboard/index.tsx`, `queries.ts`, `kpis.tsx`, `widgets.tsx`, `PromptLinks.tsx`

**Server:** `server/src/modules/ai/prompt/prompt.dashboard.ts`

- [ ] Query `aiLibraryDashboard(range_days)`. Returns:
  - prompt counts: code_prompts, system_prompts, user_prompts, ai_prompts, active_ai_prompts, edited_code_prompts, missing_code_prompts
  - feature coverage: features_total, features_with_prompt
  - by_category and by_model (code/ai counts)
  - prompts: id, key, kind, role, name, category, target_model, token_count, is_active, matches_default, updated_at, features[], calls, failed, tokens, cost

  Layout id `ai.library`.
- [ ] KPIs (`kpis.tsx`):
  - code prompts (system/user hint)
  - AI prompts (active hint)
  - edited
  - coverage (features with a prompt / total)
- [ ] Charts (`widgets.tsx`):
  - by category, code and AI stacked
  - by model, code and AI stacked
  - top prompts by calls
  - top prompts by cost
  - largest by tokens
- [ ] Lists (`PromptLinks.tsx`): edited prompts; recently updated (8). Each links into the library.
- [ ] An info alert when code prompts are missing (the catalogue names keys the library doesn't hold yet).
- [ ] Server: archived prompts are left out. Usage per prompt comes from the call log's `prompt_keys`.

**MCP.**

- Duncit: `ai_ai_library_dashboard`.
- dashapp must expose: `ai_library_dashboard` (read).

**dashapp today:**

- Done:
  - `GET prompts/dashboard`; `LibraryDashboard.tsx` (103 lines): feature prompts (system/user), changed from default, library prompts (approved), features with a prompt, by category, by model, a prompts table toggled by kind.
- Gaps:
  - No top calls, top cost or largest-tokens charts.
  - No recently updated list.
  - No missing-code-prompt alert.
  - No per-prompt calls/failed/cost from `prompt_keys`.
  - No stacked code/AI charts.
  - No draggable layout.

---

## 8. prompt-library: Library list, editor, quick view, feed bar

**Duncit sources (29):**

- `pages/prompt-library/index.tsx`
- `packages/ai-prompts`:
  - `copy.ts`, `i18n/useCopy.ts`, `index.ts`, `log.ts`, `queries.ts`, `render.ts`, `schema.ts`, `search.ts`, `types.ts`
  - `mui/index.ts`, `mui/FeedUrlBar.tsx`
  - `mui/PromptContext/index.tsx`, `PromptPreview.tsx`, `PromptUsage.tsx`, `PromptVariables.tsx`
  - `mui/PromptDialog.tsx`, `mui/PromptForm.tsx`
  - `mui/PromptLibraryView/index.tsx`, `LibraryHeader.tsx`, `LibraryDialogs.tsx`, `useLibraryActions.ts`, `useOpenPromptByKey.ts`
  - `mui/PromptsTable/index.tsx`, `cells.tsx`, `rowMenu.tsx`
  - `mui/QuickView/index.tsx`
  - `mui/shared/useCopyText.ts`, `mui/shared/usePromptEvent.ts`

**Server:**

- `server/src/modules/ai/prompt/prompt.service.ts`, `prompt.model.ts`, `prompt.schema.ts`, `prompt.resolver.ts`, `prompt.render.ts`, `prompt.types.ts`
- `prompt/catalog/*.prompts.ts` and `catalog/index.ts` (the code catalogue; about 30 files, one per area)

### Kinds, tabs and URL (`PromptLibraryView/index.tsx`, `useOpenPromptByKey.ts`)

- [ ] Two kinds:
  - CODE: from the server catalogue; seeded on boot; can be reset; cannot be created or deleted.
  - AI: written in the portal.
- [ ] Three tabs (`useTabParam`): CODE, AI, ARCHIVED.
- [ ] URL state: `?prompt=<key>&promptTab=<tab>`. A deep link looks the key up across all kinds and the archive and opens its detail. A miss shows a "not found" error.

### Feed bar (`FeedUrlBar.tsx`)

- [ ] A warning-style bar showing the public feed URL for the tab (`/ai-prompts/prompts.json?kind=`), or for one prompt (`/ai-prompts/prompt.json?key=`). It notes that no sign-in is needed. Copy and open buttons.

### Table (`PromptsTable/index.tsx`, `cells.tsx`, `rowMenu.tsx`, `search.ts`; `tableId ai-prompts-<tab>`, client-side)

- [ ] Search covers name, key, category, description, model and content.
- [ ] Columns:

  | Column | Notes |
  |---|---|
  | Name | role chip (system/user), "edited" chip, description line |
  | Key | monospace |
  | Category | chip |
  | Model | or "default" |
  | Tokens | "≈N" |
  | Hits | running total |
  | Active | chip |
  | Updated | date |
  | Row menu | see below |
- [ ] Row menu:

  | Action | When it shows |
  |---|---|
  | Open (detail) | always |
  | Quick view | always |
  | Share: copy library link (records COPY_LINK) | always |
  | Edit | not in ARCHIVED |
  | Public share | not in ARCHIVED |
  | Reset to default | CODE only |
  | Archive | AI only |
  | Unarchive | ARCHIVED only |
  | Delete (destructive) | not CODE |
- [ ] Toolbar: "Add prompt" on the AI tab (`LibraryHeader.tsx`).
- [ ] Confirms (`LibraryDialogs.tsx`, `useLibraryActions.ts`): delete, reset and archive each ask first. Toasts follow.

### Editor dialog (`PromptDialog.tsx`, `PromptForm.tsx`, `schema.ts`; size lg)

- [ ] The form is on the left. The right side shows the feed URL and PromptContext:
  - role hint (CODE only)
  - usage: file, surface, trigger (`PromptUsage.tsx`)
  - variable chips: required ones filled; a click copies `{{name}}` (`PromptVariables.tsx`)
  - a live preview with example values (`PromptPreview.tsx`, `render.ts`)
- [ ] Fields:

  | Field | Rules |
  |---|---|
  | name | 2–80; disabled for CODE |
  | key | `^[a-z0-9.-]*$`, ≤ 80; disabled for CODE and when editing; slugged from the name if blank |
  | description | ≤ 200 |
  | category | ≤ 40, default "General"; disabled for CODE |
  | target_model | ≤ 60; model picker that allows custom values (`RhfModelSelect`, kind VISION when a served feature reads images) |
  | content | 10–20000; must keep every required `{{var}}` |
  | is_active | switch; not for CODE |
- [ ] Live token estimate: `ceil((chars/4 + words/0.75)/2)`.
- [ ] A CODE update sends only description, content and target_model.

### Quick view (`QuickView/index.tsx`)

- [ ] The text, a token chip, Copy and Open. Records QUICK_VIEW and COPY_PROMPT (`usePromptEvent.ts`).

### Server rules (`prompt.service.ts`, `prompt.render.ts`)

- [ ] There is no create for CODE prompts: a CODE row exists because a call site reads it.
- [ ] Editing a CODE prompt ignores identity fields (name, category, status). Only body, note and target model are owned by the operator.
- [ ] A body that loses a **required** `{{placeholder}}` is refused.
- [ ] An AI prompt's variables are re-read from its body.
- [ ] Keys: lowercase, dot- and dash-separated; leading/trailing `-` and `.` stripped in one linear pass.
  - Unique: checked first for a readable error, then enforced by the unique index.
  - The key is honoured on create only.
- [ ] Reset restores the catalogue default. It is the only way back from a bad edit.
- [ ] Boot seed:
  - Creates a missing prompt.
  - Keeps an edited body and model; refreshes metadata owned by the catalogue.
  - A row still pinned to a `superseded_models` model follows the catalogue to its new default.
  - Drops the legacy `is_system` flag.
  - Flags a CODE row whose key left the catalogue.
- [ ] `resolvePrompt` (`prompt.render.ts`): the live body with placeholders filled, plus the model.
  - Read on every call (never cached), so a portal edit takes effect on the next AI call.
  - The catalogue default covers the time before the first seed and a disconnected DB.
- [ ] List order: code prompts first, a SYSTEM turn above its USER turn. Archived prompts are off every other list, the feed and the dashboard.

**MCP.**

- Duncit: `ai_ai_prompts`, `ai_ai_prompt`, `ai_create_ai_prompt`, `ai_update_ai_prompt`, `ai_delete_ai_prompt`, `ai_reset_ai_prompt`, `ai_archive_ai_prompt`, `ai_unarchive_ai_prompt`.
- dashapp must expose:
  - reads: `ai_prompt_list` (kind, archived, search), `ai_prompt_get` (id or key)
  - writes: `ai_prompt_create` (AI kind only), `ai_prompt_update` (placeholder check), `ai_prompt_delete` (not CODE), `ai_prompt_reset` (CODE), `ai_prompt_archive`, `ai_prompt_unarchive`
  - `ai_prompt_preview` (read: render with vars)

**dashapp today:**

- Done:
  - `prompts` module (`writes: "api"`): title, key, kind (feature/library), role, category, description, prompt, defaultPrompt, model, status (draft/approved/deprecated), owner, tags, qualityScore, qualityNotes.
  - `POST prompts/{id}/preview`; `prompts.rs` (placeholders, render, missing vars).
  - Generic RecordTable/RecordDialog.
- Gaps:
  - No CODE/AI/ARCHIVED tabs (dashapp has `kind` + `status` instead).
  - No deep link by key; no feed bar.
  - No token, hits or edited columns; no row menu (quick view, copy link, reset, archive).
  - No side-by-side editor with usage, variable chips and live preview.
  - No required-placeholder refusal on save.
  - No CODE-locked fields.
  - No catalogue seed or superseded-model handling.
  - No reset to default via route (only a `defaultPrompt` field).
  - No live token estimate.
  - No quick view.
  - Generic writes allow creating and deleting feature prompts.

---

## 9. prompt-detail: Prompt detail (overview, quality, history, analytics, share)

**Duncit sources (17):**

- `packages/ai-prompts/detailCopy.ts`, `detailQueries.ts`, `detailTypes.ts`, `i18n/useDetailCopy.ts`
- `packages/ai-prompts/mui/PromptDetail/index.tsx`, `OverviewPanel.tsx`, `QualityPanel.tsx`, `HistoryPanel.tsx`, `AnalyticsPanel.tsx`, `BreakdownList.tsx`, `SharePanel.tsx`, `useDetailMutations.ts`, `usePromptDetail.ts`
- `packages/ai-prompts/mui/shared/PlatformSend.tsx`
- `packages/ai-prompts/share/links.ts`, `share/platforms.ts`, `share/scripts.ts`

**Server:**

- `server/src/modules/ai/prompt/prompt.detail.ts`, `prompt.history.ts`, `prompt.version.ts`, `prompt.version.model.ts`
- `prompt.quality.ts`, `prompt.analytics.ts`, `prompt.analytics.model.ts`, `prompt.share.ts`
- `prompt.library.schema.ts`, `prompt.library.resolver.ts`
- `prompt/catalog/library.prompts.ts` (the `library.prompt_quality` rubric)

### Frame (`PromptDetail/index.tsx`, md dialog, `DETAIL_TAB_PARAM` in the URL)

- [ ] Header: kind, role and archived chips, and the key. An archived notice appears when archived. Edit button.
- [ ] Records DETAIL_VIEW on open.

### Overview (`OverviewPanel.tsx`)

- [ ] Chips: tokens, hits, model, category. Updated time.
- [ ] The full prompt with Copy (records COPY_PROMPT). PromptContext (usage, variables, preview).

### Quality (`QualityPanel.tsx`, `scoreAiPrompt(id, force)`)

- [ ] The model reviews the prompt against the `library.prompt_quality` rubric, which is itself a library row. It returns:
  - score 0–100, summary
  - strengths[], improvements[]
  - model, scored_at, `stale`
- [ ] Scores automatically on open when there is no review or the review is stale. Rescore sends `force`.
- [ ] Bands: ≥ 80 strong, ≥ 50 fair, otherwise weak. Circular gauge.
- [ ] Server (`prompt.quality.ts`):
  - The review is stored with a hash of the body it judged, so there is one review per version.
  - `stale` means the body changed since.
  - Writing a review doesn't move `updated_at`, the change log or versions.
  - A reply that doesn't match the expected JSON shape gives null.

### History (`HistoryPanel.tsx`, `prompt.history.ts`, `prompt.version.ts`)

- [ ] Each version shows: version number, change (BASELINE | CREATE | UPDATE | SEED), changed_fields, a full snapshot, edited_by and time. Shown as accordions with a "current" chip.
- [ ] Restore asks for confirmation (`restoreAiPromptVersion`) and creates a **new** version.
- [ ] Server: versions are captured by schema middleware on every save path (create, edit, reset, restore, seed). Only tracked fields make a version.
  - A prompt saved before history existed gets a BASELINE read once before its first tracked edit.

### Analytics (`AnalyticsPanel.tsx`, `BreakdownList.tsx`, `aiPromptAnalytics(id, range_days)`)

- [ ] Range 7, 30, 90 or 365 days.
- [ ] total_hits, unique_visitors.
- [ ] Breakdowns: by_type, by_platform, by_source, by_device. by_day bars.
- [ ] Event model (`prompt.analytics.model.ts`):
  - type, surface (PORTAL | SHARE | FEED), platform (Claude, ChatGPT, Grok, Perplexity or null)
  - source (utm_source, else referrer host, else `direct`), referrer_host (host only)
  - device (from the user agent, plain substring tests), visitor (random browser id, never IP), user_id
  - Expires after about 13 months.
- [ ] Recording (`prompt.analytics.ts`):
  - Never throws.
  - Bumps the prompt's running hit count with a raw write (not an edit, not versioned).
  - Campaign names are cleaned so they can't inject markup into a chart.

### Share (`SharePanel.tsx`, `share/links.ts`, `prompt.share.ts`)

- [ ] Public share switch:
  - enable → `enableAiPromptPublicShare` (behind confirm on MCP)
  - disable → `disableAiPromptPublicShare`
  - regenerate the token (`regenerate: true`, asks first)
- [ ] Shows the link `/p/<token>`, shared_by/at, copy link, and the internal library link.
- [ ] Token rules:
  - 144 random bits, base64url, fixed length.
  - Turning sharing off keeps the token, so turning it on again restores the same link.
  - Regenerating kills the old link.
  - A prompt that is switched off, archived or inactive stops resolving.
- [ ] PlatformSend (`PlatformSend.tsx`, `share/platforms.ts`, `share/scripts.ts`):
  - Sends to Claude (`claude.ai/new?q=`), ChatGPT, Grok or Perplexity.
  - Prefilled when ≤ 6,000 characters; otherwise copy, then open.
  - A per-platform injection script and bookmarklet can be copied (records COPY_SCRIPT).
  - Records OPEN_IN_PLATFORM.

**MCP.**

- Duncit:
  - `ai_ai_prompt_detail`, `ai_ai_prompt_analytics`
  - `ai_score_ai_prompt`, `ai_restore_ai_prompt_version`
  - `ai_enable_ai_prompt_public_share` (confirm), `ai_disable_ai_prompt_public_share`
  - `recordAiPromptEvent` is denylisted.
- dashapp must expose:
  - reads: `ai_prompt_detail`, `ai_prompt_versions`, `ai_prompt_analytics`
  - writes: `ai_prompt_score` (write: spends a model call), `ai_prompt_restore_version`, `ai_prompt_share_enable` (confirm), `ai_prompt_share_disable`, `ai_prompt_share_regenerate` (confirm)
  - No event-recording tool.

**dashapp today:**

- Missing.
  - `prompts` has `qualityScore` and `qualityNotes` as plain fields, typed by hand.
  - Nothing for model scoring, version history/restore, analytics events, share tokens or PlatformSend.

---

## 10. public-prompt-share: Public prompt page and JSON feed

**Duncit sources (6):**

- `pages/public-prompt/index.tsx`
- `packages/ai-prompts/mui/PublicPrompt/index.tsx`, `PublicPromptForm.tsx`, `usePublicPrompt.ts`
- `packages/ai-prompts/share/publicApi.ts`, `share/publicSchema.ts`

**Server:** `server/src/modules/ai/prompt/prompt.share.router.ts`, `prompt.router.ts`, `prompt.share.ts`, `prompt.analytics.ts`

### Public page `/p/:token` (no sign-in)

- [ ] REST, under the global rate limiter:
  - `GET /ai-prompts/share/:token` returns the prompt as a stranger may see it: name, description, category, variables, tokens, body. Never the author or usage.
  - `POST /ai-prompts/share/:token/events` with `{ type, platform?, source? (utm_source), referrer?, visitor? }`, sent with `keepalive`.
- [ ] A switched-off, archived or inactive prompt answers **404**, exactly like an unknown token, so nobody can probe which prompts exist. A malformed token is refused before any query.
- [ ] States: loading, missing, failed (with retry), ready.
- [ ] Ready view:
  - name, description, category, tokens
  - form (`PublicPromptForm.tsx`, `publicSchema.ts`): one field per variable (required ones validated, ≤ 2,000 characters), plus "extra" (≤ 4,000)
  - The composed prompt keeps blank variables as `{{name}}` and appends the extra as its own paragraph.
  - Live token count, Copy and PlatformSend. Both are disabled until the form is valid.
- [ ] Records PUBLIC_VIEW once per load. The visitor id is a UUID kept in localStorage.

### JSON feed (`prompt.router.ts`)

- [ ] `GET /ai-prompts/prompts.json?kind=AI&category=Support` and `GET /ai-prompts/prompt.json?key=…&vars[city]=Pune`.
  - **No auth**, by product decision.
  - Pretty-printed JSON.
  - Only active rows are served. An inactive or unknown key answers 404.
- [ ] `vars[name]=value` substitution. Values that aren't strings are dropped.
- [ ] Never serves usage sites or `created_by`.
- [ ] Never cached: an edit is live immediately.
- [ ] Hits are recorded after the response (surface FEED).
- [ ] dashapp needs a decision: a public feed exposes prompt text to anyone with the URL. Keep it per org, with an org
  setting "publish library feed" (off by default), or drop it.

**MCP.** None in Duncit; the routes are public REST. dashapp: none needed beyond group 9's share tools.

**dashapp today:**

- Missing.
  - The engine supports `public_routes`, but the AI portal declares none.
  - `PortalApp` has no signed-out page route.

---

## 11. monitoring-logs: AI Monitoring logs (image checks)

**Duncit sources (4):** `pages/ai-monitoring/queries.ts`, `logs/index.tsx`, `logs/MonitoringLogsTable.tsx`,
`logs/MonitoringLogDrawer.tsx`

**Server:** `server/src/modules/ai/aiMonitoring/aiMonitoring.service.ts`, `aiMonitoring.model.ts`, `aiMonitoring.schema.ts`,
`aiMonitoring.resolver.ts`

### Table (`MonitoringLogsTable.tsx`, `tableId="ai-monitoring-logs"`, server-paged `aiMonitoringLogsTable(query)`)

- [ ] Row fields:
  - id, url, file_name, folder, surface, user_id, entity
  - risk PENDING|LOW|MEDIUM|HIGH
  - status PENDING|COMPLETED|FAILED|SKIPPED
  - action NONE|ALLOWED|FLAGGED|BLOCKED
  - summary, model, duration_ms, error, checked_at, created_at
- [ ] Columns:

  | Column | Notes |
  |---|---|
  | Image | avatar thumbnail + file name |
  | User | entity name, or "Signed-out upload", with user id; not sortable or filterable |
  | Uploaded | |
  | Status | enum |
  | Result | risk enum |
  | Reason | model's one-line comment, or why it never ran |
  | Action | enum |
  | Source | surface (PORTALS, MOBILE, MWEB) + folder |

### Drawer (`MonitoringLogDrawer.tsx`, 460 px)

- [ ] Image preview, then status/risk/action chips.
- [ ] Info rows: user, account id, uploaded, checked, source, folder, model, took.
- [ ] The reason, and the failure detail.
- [ ] "Open image" and Close.

### Server rules (`aiMonitoring.service.ts`, `aiMonitoring.model.ts`)

- [ ] `record`:
  - Writes the row **before** the AI call, so an image stays traceable even if the process dies.
  - Never throws: an upload is never held up by monitoring.
- [ ] The prompt is the library row `upload.image_scan` (system + a user turn naming the folder), so the same picture is judged in context. The model is the prompt's own, else the default vision model.
- [ ] The verdict must be strict JSON `{"risk":"LOW|MEDIUM|HIGH","summary":string}`. Anything else is FAILED.
- [ ] SKIPPED (not FAILED) in three cases: no key, feature switched off in AI Features, or limit used up and the scan not exempt.
- [ ] The action is derived from the verdict in one function, so Action and Result never disagree:
  - risky images are FLAGGED for a human, never dropped
  - BLOCKED is reserved
- [ ] `rescan` (from the Uploads console) ignores the surface's monitoring switch. The feature switch and a missing key still give SKIPPED.
- [ ] The latest check per URL in one query, for the Uploads console's AI audit column.
- [ ] Owner id to display name in one round trip.
- [ ] Table allow-lists for sort and filter fields.

**MCP.**

- Duncit: `ai_ai_monitoring_logs_table`.
- dashapp must expose:
  - `ai_check_list` (read, paged/filter)
  - `ai_check_get` (read)
  - `ai_check_rescan` (write)
  - `ai_check_latest_by_url` (read, for the storage portal)

**dashapp today:**

- Done:
  - `checks` module (`writes: "api"`): fileName, image file, url, folder, surface, uploadedBy, status, risk, action, summary, model, durationMs, error, checkedAt.
  - `POST checks/{id}/verdict`; `monitor.rs` (strict verdict parse; low passes, medium/high wait for a person).
- Gaps:
  - No thumbnail column; no 460 px drawer with preview and "Open image".
  - No "Signed-out upload" label.
  - No write-before-call record path from uploads (the storage portal has no hook calling AI).
  - No SKIPPED reasons (switch, key, limit).
  - No rescan; no latest-by-URL read.
  - `checks` accepts generic writes, which bypass the verdict derivation.

---

## 12. monitoring-settings: AI Monitoring settings

**Duncit sources (4):** `pages/ai-monitoring/settings/index.tsx`, `forms/ai-monitoring/ai-monitoring.form.tsx`,
`forms/ai-monitoring/ai-monitoring.types.tsx`, `forms/ai-monitoring/index.tsx`

**Server:** `server/src/modules/ai/aiMonitoring/aiMonitoring.service.ts` (`aiMonitoringSettings`,
`updateAiMonitoringSettings`, `aiMonitoringConfig`), `aiMonitoring.model.ts` (singleton)

- [ ] Fields: chip_enabled, chip_label, dialog_title, dialog_intro, dialog_points[], dialog_footnote, dismiss_label, image_prompt, image_prompt_id, image_prompt_key, image_scan_model.
- [ ] Notice card:
  - chip switch
  - chip_label ≤ 80
  - title ≤ 160
  - intro ≤ 1,000
  - bullets: one per line, ≤ 3,600 characters, ≤ 12 lines
  - footnote ≤ 500
  - dismiss ≤ 60

  A blank field means the localized fallback.
- [ ] Prompt card:
  - A warning that the output must be JSON `{"risk":"LOW|MEDIUM|HIGH","summary":string}` under key `upload.image_scan`.
  - image_prompt required, 20–20000 characters.
  - Token chip; scan model chip.
- [ ] Save is disabled while the form is invalid.
- [ ] Server:
  - The prompt is written straight to its library row (no second copy).
  - The catalogue default stands in before the seed.
  - The model shown is the library row's, so it is never stale.
  - `aiMonitoringConfig` (read by every upload surface) returns null for blank fields so the client uses its localized fallback.
  - Chip off hides the notice everywhere; scans still log.

**MCP.**

- Duncit: `ai_ai_monitoring_config`, `ai_ai_monitoring_settings`, `ai_update_ai_monitoring_settings`.
- dashapp must expose:
  - `ai_monitoring_settings_get` (read)
  - `ai_monitoring_settings_update` (write)
  - `ai_monitoring_notice` (public read for upload screens)

**dashapp today:**

- Done:
  - `monitoring-settings` module (`writes: "extension"`), `GET/PUT monitoring/settings`, `MonitoringSettings.tsx` (113 lines) with a live preview.
  - The image prompt saved to the library (`monitoring.image-check`), scanModel.
- Gaps:
  - No bullets limits (≤ 12 lines, ≤ 3,600).
  - No token chip.
  - The model isn't read back from the library row.
  - No public notice read for other portals' upload screens (storage portal integration).
  - No "blank means fallback" contract.

---

## 13. limits-overview-people-apps: Usage & Limits overview, people, apps and portals

**Duncit sources (27):**

- `pages/limits/routes.tsx`, `queries.ts`
- `overview/index.tsx`, `BudgetCards.tsx`, `NumbersRow.tsx`, `TopPeople.tsx`, `HowItWorks.tsx`
- `people/index.tsx`, `PeopleTable.tsx`, `PersonDrawer.tsx`, `FindPersonDialog.tsx`
- `apps/index.tsx`, `PlacesTable.tsx`
- `shared/LimitDialogs.tsx`, `StateChip.tsx`, `UsageBar.tsx`, `UsageLines.tsx`, `columns.tsx`, `limit-menu.tsx`, `usage-text.ts`, `useLimitActions.ts`
- `forms/ai-limit/*` (3), `forms/ai-limit-extra/*` (3)

**Server:**

- `server/src/modules/ai/aiLimits/aiLimits.service.ts`, `aiLimits.guard.ts`, `aiLimits.allowance.ts`, `aiLimits.counters.ts`, `aiLimits.period.ts`
- `aiLimits.attribution.ts`, `aiLimits.rows.ts`, `aiLimits.model.ts`, `aiLimits.types.ts`, `aiLimits.notify.ts`, `aiLimits.plugin.ts`, `aiLimits.mine.ts`
- `aiLimits.schema.ts`, `aiLimits.resolver.ts`

### Allowance shape (every screen)

- [ ] id, scope (USER/CHANNEL/APP), key, name, email.
- [ ] limit_usd, limit_tokens, bonus_usd, used_usd, used_tokens, calls, blocked_calls, percent.
- [ ] state: OK | NEAR | REACHED | BLOCKED | UNLIMITED.
- [ ] custom, note, last_used_at, updated_by_name.
- [ ] StateChip (`shared/StateChip.tsx`), UsageBar (`UsageBar.tsx`), and text "x of y" (`usage-text.ts`, tokens when only tokens are limited).

### Overview (`overview/*`, `aiLimitsOverview`)

- [ ] Subtitle: "resets at …".
- [ ] Alerts: limits switched off (warning); unpriced models (info).
- [ ] BudgetCards: one card per channel (mWeb, native, portals) with state chip, usage bar, calls and a Change button.
- [ ] NumbersRow tiles, each linking onward:
  - spent
  - people
  - near
  - stopped (reached + blocked, with refused calls)
  - requests waiting
  - own subscriptions (calls, people, cost)
- [ ] TopPeople: the 5 biggest users.
- [ ] HowItWorks: 5 rules in plain words.

### People (`people/*`, `aiLimitPeopleTable(query)`, `tableId ai-limit-people`)

- [ ] Server-paged. Default sort used_usd desc. Sortable by percent or used_usd; filterable by state.
- [ ] Columns (`shared/columns.tsx`): person, used (bar), state (enum), tokens "x of y", calls, refused, last used, row menu.
- [ ] Row menu (`limit-menu.tsx`, `useLimitActions.ts`):

  | Action | Rule |
  |---|---|
  | Change limit | always |
  | Give extra | only if limit_usd is set |
  | Block / Unblock | block asks first |
  | Reset to default | disabled when already at default; asks first |
- [ ] "Set limit for someone" opens FindPersonDialog (`aiLimitFindPeople`): autocomplete, debounce 300 ms, at least 2 letters, at most 10 matches, active accounts only.
- [ ] PersonDrawer (`?user=` in the URL):
  - state, own or default limit, usage bar
  - calls, refused, tokens, extra, last used
  - note, changed by
  - 30-day by_app, by_device and by_feature lines (top 6) from `aiUsageReport(user_id)`

### Apps & Portals (`apps/*`, `aiLimitPlaces`)

- [ ] Two tables, Channels and Apps (every console plus mWeb and native), with the allowance columns and the same row menu.

### Limit dialogs (`shared/LimitDialogs.tsx`, `forms/ai-limit`, `forms/ai-limit-extra`)

- [ ] Limit form:
  - mode DEFAULT | CUSTOM | UNLIMITED
  - CUSTOM shows limit_usd (0–100000) and limit_tokens (whole number, 1–1e10, optional)
  - note ≤ 300
  - the initial limit excludes this period's bonus
- [ ] Extra form: amount (default 5, 0.01–100000), note ≤ 300.

### Server rules

- [ ] Guard (`aiLimits.guard.ts`), called by the single funnel:
  - Checks the person first, then the channel, then the app.
  - Fails **open**.
  - `switchedOffOnly` lets work that costs no AI money run past a used-up allowance, but not past a block.
  - Calls already in flight may finish slightly over.
  - The refusal is kept on the request so the GraphQL plugin can put it on the response.
- [ ] Attribution (`aiLimits.attribution.ts`):
  - The person is the verified account.
  - The app and device are what the client declares; a forged one only moves a call between budgets.
  - An unknown app goes to one shared `other` bucket.
  - The MCP engine names itself.
  - A webhook with no person is SYSTEM.
- [ ] Period (`aiLimits.period.ts`):
  - A calendar DAY, WEEK (ISO, Monday start) or MONTH in the admin time zone.
  - Counter keys look like `2026-12`, `2026-W49`, `2026-12-01`.
  - Day maths uses noon, which is DST-safe.
- [ ] Allowance maths (`aiLimits.allowance.ts`):
  - Ceiling = own limit or default, plus this period's extra.
  - A ceiling of 0 is used up before the first call.
  - NEAR at a fixed percent (`NEAR_LIMIT_PERCENT`).
  - Money is compared to a millionth of a dollar.
- [ ] Counters (`aiLimits.counters.ts`):
  - Atomic `$inc` per target and period.
  - Refused calls are counted on the allowance that refused them.
  - "Used up" is claimed once per period across processes (that caller sends the emails) and reopened after more room is given.
  - When the period setting changes, the current period is recounted from the log with `$max`.
- [ ] Changes (`aiLimits.service.ts`):
  - The target must exist.
  - Only a Super Admin changes their own allowance.
  - After any change the "used up" alert may fire again.
  - Extra adds on top of this period's extra; a leftover from an earlier period doesn't count.
  - Reset removes the limit, the extra and the block.
- [ ] Models (`aiLimits.model.ts`):
  - The limit row is sparse (no row = default).
  - Counter rows per period.
  - Index for the People table.
- [ ] Emails (`aiLimits.notify.ts`, templates owned by Communications), never throwing:
  - `ai-limit-reached` to the person (if `email_users`), with a link to their usage page
  - `ai-limit-reached-admin` to admins and `alert_emails` (if `email_admins`)
  - A block alerts nobody.
- [ ] `myAiUsage` (`aiLimits.mine.ts`): the caller's own allowance, reset time, usage, the app's allowance when it ran out first, and past requests. `myAiSwitchedOff` lets apps hide their AI controls.

**MCP.**

- Duncit:
  - `ai_ai_limits_overview`, `ai_ai_limit_places`, `ai_ai_limit_people_table`, `ai_ai_limit_allowance`, `ai_ai_limit_find_people`, `ai_my_ai_usage`, `ai_my_ai_switched_off`
  - `ai_set_ai_limit`, `ai_add_ai_limit_extra`, `ai_set_ai_limit_blocked`, `ai_reset_ai_limit` (all four confirm)
- dashapp must expose:
  - reads: `ai_limits_overview`, `ai_limit_list` (scope, state, sort, paging), `ai_limit_get` (scope, key), `ai_limit_my_usage`
  - writes, all confirm-gated and reason-logged: `ai_limit_set`, `ai_limit_add_extra`, `ai_limit_block`, `ai_limit_reset`

**dashapp today:**

- Done:
  - `limits.rs` (period keys, ISO week, ceilings, NEAR share, refusal text, bounds, self-change rule, extra/raise maths, alert recipients).
  - `limits`, `limit-alerts` modules.
  - Routes: `GET limits`, `GET limits/me`, `POST limits/check`, `POST limits/set`, `POST limits/extra`, `POST limits/block`, `POST limits/reset`.
  - `Limits.tsx`: own allowance with RequestDialog; admin stats; allowance tabs; ActionDialog for set, extra, block, unblock and reset.
  - The `limit-alerts` reaction to Communications.
- Gaps:
  - No overview BudgetCards with a Change button; no TopPeople; no HowItWorks.
  - Number tiles don't link onward.
  - No server-paged People table with state filter and percent sort.
  - No FindPerson autocomplete (≥ 2 letters, 10 matches).
  - No PersonDrawer with `?user=` and 30-day by app/device/feature.
  - No separate Channels and Apps tables.
  - No atomic per-period counters; dashapp re-sums records at check time (`routes.rs` 528).
  - No once-per-period alert claim across processes.
  - No recount on period change.
  - No shell-wide limit dialog; no `myAiSwitchedOff`.

---

## 14. limits-history-subscriptions: Usage history and own subscriptions

**Duncit sources (4):** `pages/limits/history/index.tsx`, `history/ReportTable.tsx`, `subscriptions/index.tsx`,
`subscriptions/SubscriptionsTable.tsx`

**Server:** `server/src/modules/ai/aiLimits/aiLimits.report.ts`, `aiLimits.subscription.ts`

### History (`aiUsageReport(range_days, user_id, channel, app)`)

- [ ] Filters:
  - channel select: everywhere, MWEB, NATIVE, PORTAL, SYSTEM, OTHER
  - range select (1–90, default 30)
  - person and app via the URL
- [ ] Four stat cards: spent, calls, tokens, refused.
- [ ] Daily cost line, with a link to `/openai/logs`.
- [ ] Tabs: person, app, device, feature, model. Each is a ReportTable with name/detail, cost, calls, tokens, refused and last used.
- [ ] Server:
  - Read from the call log itself, so history goes back as far as the log, whatever the limits were.
  - "Refused" counts calls stopped by a limit or a switched-off feature.
  - A row with no value groups under ''.
  - Unpriced models are listed.

### Own subscriptions (`aiSubscriptionReport(range_days)`)

- [ ] A success alert: work on people's own AI apps (Claude, ChatGPT and others connected through MCP) costs the company nothing and no limit applies.
- [ ] Stats:
  - requests (with client names)
  - people
  - size (estimated tokens: about 4 characters each passing through the tools)
  - the company's own cost for AI calls those tools made
- [ ] Daily request bars.
- [ ] Table: person, app/client, requests, failed, tools used, size, last.
- [ ] Server: a call with an MCP connection behind it is "own subscription". The in-house assistant runs the same tools without a connection and is counted normally. Tools that make their own AI call report that cost beside the requests.

**MCP.**

- Duncit: `ai_ai_usage_report`, `ai_ai_subscription_report`.
- dashapp must expose: `ai_usage_report` (read, filters), `ai_subscription_report` (read).

**dashapp today:**

- Done:
  - `GET limits/history`, `GET limits/subscriptions`.
  - `History.tsx` (96 lines): person/channel/app filters; spent, calls, failed, stopped, people; cost per day; tables by person, app, channel, device, feature, model; Own subscriptions tab with spent, calls, people, by person, by model.
- Gaps:
  - Tables have no refused or last-used columns.
  - No link to call logs.
  - Subscriptions have no request counts from MCP sessions, no client names, no tools-used, no estimated size, no daily request bars.
  - dashapp counts "own subscription" by usage channel `own-ai-app`, not by MCP connection.
  - The engine's MCP audit doesn't feed this report.

---

## 15. limits-requests-settings: Requests for more and limit settings

**Duncit sources (10):**

- `pages/limits/requests/index.tsx`, `RequestsTable.tsx`, `DecideDialog.tsx`
- `pages/limits/settings/index.tsx`
- `forms/ai-limit-decision/*` (3), `forms/ai-limit-settings/*` (3)

**Server:** `server/src/modules/ai/aiLimits/aiLimits.requests.ts`, `aiLimits.settings.ts`, `aiLimits.notify.ts`

### Requests (`aiLimitRequestsTable(query)`, `tableId ai-limit-requests`)

- [ ] Columns:
  - when, person, asked (USD), reason, from (app)
  - status enum PENDING|APPROVED|REJECTED
  - given, answered by
  - an Answer button (pending only)
- [ ] Filter status PENDING for the waiting ones.
- [ ] DecideDialog:
  - a summary line
  - a warning when the request is for a shared allowance (scope ≠ USER)
  - decision form:
    - answer APPROVE | DECLINE
    - on approve: amount (required, 0.01–100000) and mode THIS_PERIOD | ALWAYS
    - note ≤ 300, required when declining
    - defaults: approve, the amount asked, this period
- [ ] After approving, a warning toast if the person is **still stopped** (`decideAiLimitRequest` returns `still_stopped`): extra dollars don't lift a token limit, and a block stays a block.
- [ ] Server:
  - **One pending request per person** (unique index). A second press is told so.
  - The request records the allowance that stopped them, where they asked from, and the allowance as it stood.
  - Deciding claims the status first, so two admins approving give the room once.
  - You can't answer your own request (unless Super Admin).
  - Emails: `ai-limit-requested` to admins; `ai-limit-decided` to the person.
  - Bounds: 0.01–max USD; reason has a minimum and maximum length; note ≤ 300.

### Settings (`aiLimitSettings` + `openAiTaskCatalogue`, `updateAiLimitSettings`)

- [ ] Fields:
  - enabled; when off, usage is counted and shown, nothing blocked
  - period DAY | WEEK | MONTH
  - default_user_usd; default_user_limit_tokens (optional, whole number)
  - default_channel_usd
  - exempt_tasks: multiselect from the catalogue (safety checks keep running past every limit, still counted)
  - email_admins, email_users
  - alert_emails: split on comma, space or semicolon; valid emails; ≤ 20
- [ ] Save only when the form is dirty and valid.
- [ ] "Changed by X at Y" subtitle.
- [ ] Server:
  - One settings document, cached a few seconds; the saving process drops its cache.
  - Defaults written on first use.
  - Field-level refusal errors.
  - A period change triggers a recount.
  - `counting_since`: no figure is older.

**MCP.**

- Duncit:
  - `ai_ai_limit_requests_table`, `ai_ai_limit_settings`
  - `ai_update_ai_limit_settings` (confirm), `ai_decide_ai_limit_request` (confirm)
  - `ai_request_more_ai_usage`
- dashapp must expose:
  - reads: `ai_limit_request_list`, `ai_limit_settings_get`
  - writes: `ai_limit_request_create`, `ai_limit_request_decide` (confirm), `ai_limit_settings_update` (confirm)

**dashapp today:**

- Done:
  - `limit-requests` module (owner `requestedBy`).
  - `POST limit-requests`, `POST limit-requests/{id}/decide`.
  - `Requests.tsx` (162 lines): filter toggle; AnswerDialog with give/decline, amount, this period/always, note; still-stopped handling.
  - `limit-settings` module and `LimitSettings.tsx` (111 lines): enabled, period, defaults, exempt features (tags), admin/people emails, alert emails, time zone.
- Gaps:
  - Requests is a hand-rolled table, not server-paged with column filters.
  - No "shared allowance" warning.
  - No compare-and-set on decide (two admins can both approve).
  - No requested/decided emails (only reached alerts).
  - Exempt features is free tags, not a catalogue multiselect.
  - No dirty-only save; no "changed by" subtitle.
  - No recount on period change.

---

## 16. automation-flows-list: Email automation flows list

**Duncit sources (15):**

- `pages/automation/EmailAutomation.tsx`, `routes.tsx`, `agents-link.ts`
- `packages/automation-builder/flows-list/AutomationFlowsList.tsx`, `FlowsTable.tsx`, `useFlowActions.ts`
- `packages/automation-builder/forms/automation-flow/automation-flow.form.tsx`, `automation-flow.types.tsx`, `index.tsx`
- `packages/automation-builder/queries.ts`, `types.ts`, `labels.ts`, `i18n.ts`, `index.ts`, `errors.ts`

**Server:** `server/src/modules/ai/automation/automation.service.ts`, `automation.model.ts`, `automation.schema.ts`,
`automation.resolver.ts`, `automation.graph.ts` (`triggerLabel`)

- [ ] `/automation/email` renders `AutomationFlowsList channel=EMAIL` (`EmailAutomation.tsx`).
- [ ] Query `automationFlows(channel, provider)`. A flow has:
  - id, name, description, channel, status DRAFT|ACTIVE|PAUSED
  - nodes {id, kind, x, y, data JSON}, edges {id, source, source_handle, target}
  - trigger, issues {node_id, message}
  - run_count, last_run_at, created_at, updated_at

  WhatsApp-only fields (provider, numbers, test_mode, test_numbers, takeover_hours) are excluded.
- [ ] PageHeader with "New flow" (`automation-flow.form.tsx`): name required (≤ 80), description (≤ 300).
- [ ] The new flow is saved with a trigger node at (80, 80), then the builder opens at `basePath/<id>` (`useFlowActions.ts`).
- [ ] Table (`FlowsTable.tsx`). Default sort: updated desc. Columns:
  - name + description
  - status (enum chip)
  - trigger (enum: inbound email, manual)
  - runs, last run, updated
  - actions: open; duplicate (`duplicateAutomationFlow`, toast); delete (`deleteAutomationFlow`, confirm, toast)
- [ ] `errors.ts` `issuesFromError`: a refusal carries the issue list so the canvas can mark steps.
- [ ] Server:
  - A flow's runs survive edits: each run snapshots its graph.
  - Deleting a flow cancels open runs. *Verify in `automation.service.ts` before porting.*
  - The trigger label is derived for the list.

**MCP.**

- Duncit: `ai_automation_flows`, `ai_automation_flow`, `ai_delete_automation_flow`, `ai_duplicate_automation_flow`.
- dashapp must expose:
  - reads: `ai_flow_list` (channel), `ai_flow_get`
  - writes: `ai_flow_create`, `ai_flow_duplicate`, `ai_flow_delete`

**dashapp today:**

- Done:
  - `flows` module (`writes: "api"`): name, description, channel email/whatsapp, status, trigger, graph JSON, issues, testMode, testContacts, runCount, lastRunAt.
  - `Flows.tsx` (260 lines): list + NewFlowDialog (name, channel, purpose) + editor.
- Gaps:
  - No table with trigger, runs, last run and updated columns, or sorting.
  - No duplicate.
  - Delete doesn't confirm through a shared confirm.
  - The new flow isn't seeded with a trigger at a fixed spot. *Verify in `flowKinds.tsx` `freshGraph`.*
  - Generic `update_record` lets the graph be written without validation.

---

## 17. automation-builder: Flow builder (canvas, palette, inspector)

**Duncit sources (34):**

- `packages/automation-builder/builder/AutomationBuilder.tsx`, `BuilderFrame.tsx`, `BuilderToolbar.tsx`, `CanvasControls.tsx`, `FlowCanvas.tsx`, `NodePalette.tsx`, `PanelBoundary.tsx`, `RunContactDialog.tsx`, `SidePanel.tsx`, `useBuilderFlow.ts`, `useFlowGraph.ts`, `useFlowSave.ts`
- `builder/inspector/NodeInspector.tsx`, `TriggerConfig.tsx`, `EmailSendConfig.tsx`, `AiConfigs.tsx`, `LogicConfigs.tsx`, `TimingConfigs.tsx`, `HttpConfig.tsx`, `KeywordRouterConfig.tsx`, `MessageConfigs.tsx`, `HandoverConfig.tsx`, `ExitConnections.tsx`, `VariableChips.tsx`, `config-props.ts`, `schemas.ts`, `useNodeForm.ts`
- `builder/nodes/StepNode.tsx`, `ExitHandles.tsx`, `node-summary.ts`, `tone.ts`
- `graph-io.ts`, `limits.ts`, `node-kinds.tsx`

**Server:**

- `server/src/modules/ai/automation/automation.graph.ts`, `automation.options.ts`, `automation.service.ts`
- `automation.schema.ts` (`saveAutomationFlow`, `setAutomationFlowStatus`, `automationOptions`)

### Frame and toolbar (`BuilderFrame.tsx`, `BuilderToolbar.tsx`, `useBuilderFlow.ts`)

- [ ] Layout:
  - palette 250 px on the left
  - canvas in the middle
  - side panel 380 px on the right
  - height `calc(100dvh - 150px)`, min 560
  - full screen toggles a fixed overlay
- [ ] Toolbar:
  - back
  - editable name (required, ≤ 80)
  - status chip, issues chip (count), unsaved chip
  - panel toggles: Runs, Test
  - "Run now" (disabled while unsaved) opens RunContactDialog (group 18)
  - Activate/Pause (disabled while unsaved)
  - Save
- [ ] The canvas loads once. A refetch never overwrites edits.
- [ ] Leaving with unsaved work asks first (`beforeunload`).
- [ ] Save (`useFlowSave.ts`, `saveAutomationFlow`):
  - Takes any graph and returns the remaining issues, which are painted on the cards.
  - Clears "unsaved".
  - Toasts.
- [ ] Activate/Pause (`setAutomationFlowStatus`): the server refuses activation while issues remain. The refusal carries the issue list, which is painted on the canvas.

### Canvas (`FlowCanvas.tsx`, `CanvasControls.tsx`, `nodes/*`)

- [ ] Rendering:
  - React Flow with one stable `nodeTypes` map
  - smoothstep edges with arrowheads
  - an edge from a multi-exit step is labelled with its exit (`exitLabel`)
  - background grid, snap to 10 px, zoom 0.2–1.75, fit view on load
- [ ] Editing:
  - drop a palette item at the cursor
  - Delete/Backspace removes the selected step
  - pane click deselects
  - Enter on a focused step selects it (keyboard)
  - a step can't connect to itself
- [ ] Controls (bottom-left): zoom in, zoom out, fit, full screen, all as labelled buttons.
- [ ] MiniMap: pannable, zoomable, themed.
- [ ] StepNode (`StepNode.tsx`, `node-summary.ts`, `tone.ts`):
  - a coloured left edge by tone
  - kind label and a one-line summary of its settings, or what it still needs
  - a red issue mark with a tooltip
  - memoised
- [ ] ExitHandles (`ExitHandles.tsx`):
  - one unlabelled dot for a single exit
  - a labelled column for several (Yes/No, labels, routes with their keywords)
  - none for handover

### Graph rules (`useFlowGraph.ts`, `graph-io.ts`)

- [ ] An exit leads to at most one step. Connecting an exit that already leads somewhere re-points it.
- [ ] When a step's exits shrink (a classify label removed), the arrows leaving by them are dropped.
- [ ] Removing a router route sends an exit map, so the remaining arrows follow their routes.
- [ ] The trigger can't be deleted.
- [ ] Positions are rounded on save. Node data is stored as JSON. The default handle is `next`.

### Palette (`NodePalette.tsx`, `node-kinds.tsx`)

- [ ] Only the kinds the server offers (`automationOptions.node_kinds`) appear, in palette order, minus the trigger. A kind this build doesn't know is left out.
- [ ] Each item is a button (click adds the step under the last one) and draggable.
- [ ] Each item shows icon, tone strip, label and hint.
- [ ] Email kinds and defaults:

  | Kind | Defaults |
  |---|---|
  | trigger | INBOUND_EMAIL, keywords '', mailbox '' |
  | send_email | sender '', template `automation-message`, subject '', category `notification`, vars {} |
  | ai_compose | prompt '', instructions '', input `{{message.text}}`, output_var `ai_reply` |
  | ai_classify | prompt '', instructions '', input `{{message.text}}`, labels [] |
  | condition | variable `message.text`, operator contains, value '' |
  | delay | amount 1, unit HOURS |
  | set_variable | name '', value '' |
  | http_request | method POST, url '', body '', output_var `webhook` |

### Inspector (`NodeInspector.tsx` and configs, `schemas.ts`, `limits.ts`, `useNodeForm.ts`)

- [ ] The header shows icon, label and hint. Delete is disabled for the trigger, with a tooltip.
- [ ] Server issues for the step appear as an error list.
- [ ] Every form writes through on change (`useNodeForm`).
- [ ] TriggerConfig:
  - trigger select (INBOUND_EMAIL, MANUAL)
  - for INBOUND_EMAIL: mailbox select from `options.mailboxes` (display name — email, "paused" if inactive); a warning when there are none
  - keywords (≤ 500, multiline; not for MANUAL)
  - an info alert for MANUAL
- [ ] EmailSendConfig:
  - sender select (default sender, or `email_senders` name — from address); a warning when there are none
  - template select from `email_templates`, showing the template subject; a warning when there are none
  - subject (≤ 300)
  - category select from `email_categories`
  - one field per template variable (≤ 4,000; `body` is multiline)
  - Switching template drops the variables the new template doesn't use.
- [ ] AiComposeConfig:
  - an info "live note"
  - prompt select from the AI Library (`options.prompts`: name — category, or none)
  - instructions (required, ≤ 6,000)
  - input (≤ 2,000)
  - output_var (required, variable name)
- [ ] AiClassifyConfig: the same prompt, instructions and input, plus labels (one per line, ≥ 2, ≤ 2,000 characters). Exits are `label:N` + `other`. The result is stored as `intent`.
- [ ] ConditionConfig:
  - variable (required, ≤ 120)
  - operator: contains, equals, starts_with, matches, is_empty, not_empty
  - value (≤ 500; hidden for is_empty/not_empty)
  - Exits: yes / no.
- [ ] DelayConfig: amount (whole number, 1–10000) and unit (MINUTES, HOURS, DAYS). Info: a test run skips delays.
- [ ] SetVariableConfig: name (variable name), value (≤ 2,000, multiline).
- [ ] HttpConfig:
  - method POST|GET
  - url (required, https only)
  - body (≤ 10,000, monospace, POST only)
  - output_var
  - Info: a test previews without calling.
- [ ] ExitConnections (`ExitConnections.tsx`): one select per exit choosing the target step. This is keyboard wiring for 2.1.1.
- [ ] VariableChips (`VariableChips.tsx`): every `{{variable}}` available; a click copies it.
  - Run context: `contact.name`, `contact.email`, `message.text`, `message.subject`, `now`, `flow.name`.
  - Profile variables from `options.variables`.
  - Stored by earlier steps: compose output, http output, `intent`, set_variable names.

### Server rules (`automation.graph.ts`, `automation.options.ts`)

- [ ] The server's kind list decides. Email flows allow trigger, send_email, ai_compose, ai_classify, condition, delay, set_variable and http_request.
- [ ] Triggers by channel: EMAIL is INBOUND_EMAIL or MANUAL.
- [ ] `validate` returns every issue at once, with messages that name the fix. Examples: "Pick what starts the flow", "Pick the mailbox the flow listens on", "Write the message".
  - Every step is a kind this channel offers and is filled in.
  - Every arrow joins two real steps, and no exit leads to two steps.
  - Every step is reachable from the one trigger, and the trigger leads somewhere.
- [ ] A draft may be saved with issues. Activation and test runs are refused until there are none.
- [ ] An active flow that is saved with issues is **paused**.
- [ ] The graph is coerced field by field from the API.
- [ ] `automationOptions(channel)` returns:
  - node_kinds
  - variables (profile variables per contact)
  - prompts (AI Library rows)
  - email_senders (SMTP mailboxes)
  - email_templates: slug, name, subject, variables (Communications templates)
  - email_categories
  - mailboxes: connected inboxes with email, display_name, is_active

**MCP.**

- Duncit: `ai_automation_options`, `ai_save_automation_flow`, `ai_set_automation_flow_status` (confirm).
- dashapp must expose:
  - `ai_flow_options` (read)
  - `ai_flow_save_graph` (write: returns issues)
  - `ai_flow_validate` (read)
  - `ai_flow_set_status` (write, confirm)

**dashapp today:**

- Done:
  - `ui/src/kit/FlowEditor.tsx` (`addFlowNode`, `connectFlow`, `moveFlowNode`, `removeFlowNode`, `configureFlowNode`).
  - `flowKinds.tsx` (kinds per channel, exits, card lines, settings forms).
  - `flows.rs` (`kinds_for`, `triggers_for`, `exits_of`, `check_node`, `validate`, `render_vars`, `condition`, `keyword_route`).
  - `POST flows/{id}/validate`, `POST flows/{id}/graph` (pauses an active flow that now has issues), `POST flows/{id}/status`.
- Gaps:
  - Check FlowEditor against Duncit: minimap, zoom/fit/full-screen controls, drag-from-palette, exit-labelled edges, issue marks on cards, the keyboard Enter-select and ExitConnections selects.
  - No unsaved chip or leave guard.
  - No mailbox, sender, template or category pickers from other portals (no options endpoint).
  - No AI Library prompt select on AI steps.
  - No template-variable fields or variable chips.
  - Trigger mailbox and keywords aren't validated against real inboxes.
  - Email-channel kinds match Duncit; dashapp's WhatsApp channel goes beyond this part (Duncit moved it to Agents).

---

## 18. automation-runs-test: Runs, test chat, run now, and the run engine

**Duncit sources (13):**

- `packages/automation-builder/runs/RunsPanel.tsx`, `RunDialog.tsx`, `AutomationRunDialog.tsx`, `useCancelRun.ts`
- `packages/automation-builder/test-chat/TestChatPanel.tsx`, `useTestRun.ts`, `ChatTranscript.tsx`, `MessageBubble.tsx`, `StepTrace.tsx`, `EmailPreviewDialog.tsx`
- `packages/automation-builder/forms/automation-contact/automation-contact.form.tsx`, `automation-contact.types.tsx`, `index.tsx`

**Server:**

- `server/src/modules/ai/automation/automation.engine.ts`, `automation.nodes.ts`, `automation.send.ts`, `automation.vars.ts`
- `automation.inbound.ts`, `automation.scheduler.ts`, `automation.router.ts`, `automation.service.ts`, `automation.model.ts`

### Runs panel (`RunsPanel.tsx`, `automationRuns(flow_id, mode, limit 100)`)

- [ ] Polled every 15 s. Every run of the flow, live and test, newest first.
- [ ] Each row: contact name, mode chip, status chip, then contact · started · steps count.
- [ ] Status colours:

  | Status | Colour |
  |---|---|
  | RUNNING, WAITING_REPLY | info |
  | WAITING_DELAY | default |
  | COMPLETED | success |
  | FAILED | error |
  | CANCELLED | warning |
- [ ] Empty text.
- [ ] RunDialog (sm):
  - name, contact, mode and status chips
  - ChatTranscript and StepTrace (expanded)
  - Cancel for open statuses (`cancelAutomationRun`, toast; refetches the panel)
- [ ] AutomationRunDialog loads a run by id, with a not-found state, for hosts that list runs their own way.

### Test chat (`TestChatPanel.tsx`, `useTestRun.ts`)

- [ ] Start form (`automation-contact.form`):
  - name (required, ≤ 120)
  - email (valid, for EMAIL flows)
  - first message text (≤ 4,000)
  - subject (≤ 300)
  - "deliver" switch (test only: really send)
  - Remembered on the device (localStorage).
  - An info note when the flow has AI steps.
- [ ] `startAutomationTest` sends the canvas **as drawn**, saved or not. Issues refuse the start and are painted on the canvas.
- [ ] While WAITING_REPLY:
  - the composer (`resumeAutomationTest(run_id, text)`)
  - "Simulate timeout" (`timed_out: true`)
- [ ] Restart clears the run.
- [ ] ChatTranscript and MessageBubble:
  - the contact on the left, the flow on the right, SYSTEM notes centred
  - an email bubble shows the subject and an "Email preview" button
  - template buttons are listed
  - a Delivered or Preview badge, and the time
- [ ] EmailPreviewDialog: the rendered HTML in a **sandboxed iframe with no permissions**.
- [ ] StepTrace: an accordion of steps, each with a status chip (OK, SKIPPED, FAILED, WAITING), the kind label, the time and the detail line (exit taken, skip reason, error).

### Run now (`RunContactDialog.tsx`, `startAutomationRun(flow_id, contact, text)`)

- [ ] A warning that this is a LIVE run with real messages. The contact form, without "deliver".
- [ ] After start: a toast, then the Runs panel opens.

### Engine (server)

- [ ] Run model (`automation.model.ts`):
  - mode LIVE|TEST, `deliver` (test only)
  - status RUNNING|WAITING_REPLY|WAITING_DELAY|COMPLETED|FAILED|CANCELLED
  - contact (lower-cased email), trigger text/subject, variables_json, current_node_id
  - steps {node_id, kind, status, detail, at}
  - messages {direction IN|OUT|SYSTEM, kind text|email, text, subject, html, buttons, delivered, at}
  - error; started_at, finished_at, resume_at (delay), wait_until (reply)
  - a snapshot of the graph it walks
  - Index: the run waiting on a contact. Test runs expire after 30 days.
- [ ] `advance` (`automation.engine.ts`):
  - Runs the current node, records the step, follows the exit's edge, and repeats until a wait or the end.
  - Stops after **100 steps without a wait**, as a loop.
  - Every state change is saved as it happens, so the test window can poll mid-walk.
- [ ] Resumes: a reply, a reply timeout, a delay due. Each moves the pointer and advances.
- [ ] Step executors (`automation.nodes.ts`): one per kind, pure apart from provider calls. An unknown kind is a failed step, not a crash.
  - AI steps use the named library prompt as the lead of the system prompt and count against features and limits.
  - http_request:
    - 10 s timeout
    - refuses localhost, private ranges, IPv6 loopback and internal DNS suffixes (SSRF)
    - stores the reply in output_var
  - wait_for_reply: timeout 1–720 hours.
- [ ] Sends (`automation.send.ts`): test and live use the **same** rendering. A test previews unless `deliver`. A live run sends through SMTP with the template. A message-log event key is attached.
- [ ] Variables (`automation.vars.ts`):
  - A dotted path read into a nested object; a missing value is ''.
  - An unknown placeholder is left standing.
  - Profile variables come from the matching account.
  - Condition tests ignore case.
  - Regex `matches`: the operator's pattern is vetted, and matched literally if it doesn't compile.
  - Keyword match: any keyword anywhere, case-insensitive.
- [ ] Inbound (`automation.inbound.ts`):
  - A message from a contact a run is WAITING on is that run's reply.
  - Otherwise it starts every active flow whose trigger matches. Keyworded flows outrank catch-alls.
  - STOP / START are preference changes and never start a flow.
  - Email arrives through the connected mailbox it reached.
- [ ] Scheduler (`automation.scheduler.ts`):
  - A 60 s tick, first tick after 45 s, on the leader only.
  - Wakes due delays and timed-out waits, 50 per tick.

**MCP.**

- Duncit:
  - `ai_automation_runs`, `ai_automation_run`
  - `ai_start_automation_test`, `ai_resume_automation_test`, `ai_start_automation_run` (all three confirm)
  - `ai_cancel_automation_run`
- dashapp must expose:
  - reads: `ai_flow_run_list` (flow, mode), `ai_flow_run_get`
  - writes: `ai_flow_test_start` (confirm when deliver), `ai_flow_test_reply`, `ai_flow_run_start` (confirm), `ai_flow_run_cancel`

**dashapp today:**

- Done:
  - `POST flows/{id}/test`: `flows.rs` `simulate` walks the graph with sample replies.
    - Nothing is sent and no model is called: AI writes a placeholder; classify picks the first label named; delays are skipped.
  - The transcript is kept as a `flow-runs` record. `flow-runs` module with statuses; `TestDialog` in `Flows.tsx`.
- Gaps:
  - No live runs: no engine, scheduler, inbound email trigger, SMTP send through Communications, or real AI step through the funnel.
  - No Runs panel, RunDialog or cancel.
  - No interactive composer, resume or simulate-timeout.
  - No deliver switch.
  - No MessageBubble transcript or sandboxed email preview.
  - No StepTrace accordion.
  - No Run now.
  - No 30-day expiry of test runs.
  - No graph snapshot per run.
  - No SSRF guard (http steps only record what they would call).

---

## 19. assistant-dashboard-cost: Assistant dashboard, cost, and shared pieces

The in-product AI assistant ("Ask Duncit") answers people inside the apps, using the MCP tools they are allowed to use.
dashapp's equivalent would be an org assistant available in every portal, running over that portal's MCP tools.

**Duncit sources (16):**

- `pages/ask-duncit/routes.tsx`
- `dashboard/index.tsx`, `dashboard/widgets.tsx`, `cost/index.tsx`, `cost/widgets.tsx`
- `shared/PageHeader.tsx`, `queries.ts`, `mutations.ts`, `types.ts`, `labels.ts`, `featureCopy.ts`, `useCanControl.ts`, `useDeleteRow.ts`, `ChipGroup.tsx`, `RoleSelect.tsx`, `ToolName.tsx`

**Server:** `server/src/modules/ai/askDuncit/analytics/askDuncit.analytics.ts`, `graphql/askDuncitAdmin.schema.ts`,
`graphql/askDuncitAdmin.resolver.ts`, `askDuncit.constants.ts`

### Dashboard (`askDuncitDashboard(days)`, layout `ai.askDuncit`)

- [ ] Range from `useRangeParam` in the URL.
- [ ] 12 KPI tiles:
  - conversations (messages hint)
  - active users
  - resolution rate (average confidence hint)
  - response time (first-token hint)
  - tokens, cost, tool calls
  - failed actions (errors hint)
  - satisfaction (thumbs up/down hint)
  - violations, out of context, handovers
- [ ] Daily activity bars: messages, violations, failed actions.
- [ ] Rank cards: by role (messages), top tools (calls), violations by kind.
- [ ] Load-failed state through QueryGuard.

### Cost (`askDuncitCost(days)`, layout `ai.askDuncit.cost`)

- [ ] Stat tiles: total cost, total tokens.
- [ ] Daily cost line.
- [ ] Rank cards: by task (chat, evaluator, memory, voice), by model, by role.
- [ ] An unpriced-models warning.
- [ ] Every assistant call is priced in the call log.

### Shared

- [ ] `labels.ts`:
  - outcomes: ANSWERED, LOW_CONFIDENCE, UNRESOLVED, OUT_OF_CONTEXT, BLOCKED, FAILED, STOPPED, RUNNING, each with a colour
  - user states: ROLE, CUSTOM, READ_ONLY, BLOCKED, SUSPENDED
  - tool standings: ALLOWED, BLOCKED, WRITES_OFF, PERSON_ONLY, NOT_IN_APP, AREA_OFF, NO_PORTAL_ACCESS, DISABLED
  - context source keys and their "from" origin: AI_LIBRARY, CONTROL_CENTER, CONTEXT, KNOWLEDGE, BUILT_IN, LIVE
- [ ] `types.ts`: role keys and feature keys (voice, uploads, memory, proactive_alerts, knowledge_base, write_actions, evaluation, rollback, handover, chat_history). `featureCopy.ts` gives each feature a label and a hint.
- [ ] `useCanControl.ts`: only the control role (Super Admin) changes Control Center levers. The AI manager sees them read-only, and the server refuses anyone else.
- [ ] `useDeleteRow.ts`: confirm, then delete, then reload; a refusal is shown.
- [ ] `ChipGroup.tsx` (a toggle row of chips with aria-pressed), `RoleSelect.tsx`, `ToolName.tsx` (title over name, "built-in" tag, summary on hover).

**MCP.**

- Duncit: `ai_ask_duncit_dashboard`, `ai_ask_duncit_cost`, `ai_ask_duncit_settings`.
- dashapp must expose: `ai_assistant_dashboard` (read), `ai_assistant_cost` (read), `ai_assistant_settings_get` (read).

**dashapp today:**

- Missing. The `agents` module (name, purpose, model, portal, status, tools tags, monthlyBudget, humanReview) is a registry. It doesn't run anything or keep conversations.

---

## 20. assistant-logs: Logs, live conversations, out-of-context, violations

**Duncit sources (15):**

- `pages/ask-duncit/logs/index.tsx`, `LogTotals.tsx`, `TurnTable.tsx`, `TurnDrawer.tsx`, `TurnTrace.tsx`, `TurnAnswer.tsx`
- `live/index.tsx`, `out-of-context/index.tsx`, `violations/index.tsx`
- `shared/AuditTable.tsx`, `AuditDrawer.tsx`, `ConversationsTable.tsx`, `ConversationDrawer.tsx`, `accessQueries.ts`, `accessTypes.ts`

**Server:**

- `server/src/modules/ai/askDuncit/admin/askDuncit.adminTables.ts`, `admin/askDuncit.turnLog.ts`
- `audit/askDuncitAudit.model.ts`, `audit/askDuncitAudit.service.ts`, `audit/askDuncitAudit.hash.ts`, `audit/askDuncit.redact.ts`
- `conversation/askDuncit.conversations.ts`

### All Logs (`logs/index.tsx`)

- [ ] LogTotals (30 days), six tiles:
  - questions
  - resolved %
  - average seconds
  - tool calls
  - off-topic → `/out-of-context`
  - blocked → `/violations`
- [ ] Tabs (`useTabParam`): Questions | Conversations | Events.
- [ ] Questions (`TurnTable.tsx`, `askDuncitTurnTable(query, outcome, userId)`, `tableId ai.askDuncit.turns`):
  - The outcome filter and the person (`?user=&name=`, a removable chip) are in the URL.
  - Columns:
    - when
    - question + answer line
    - outcome chip
    - user, role, surface
    - tools
    - confidence %
    - feedback (UP/DOWN enum)
    - latency
    - cost · tokens
    - model
  - Default sort: created desc.
- [ ] TurnDrawer (`askDuncitTurn(id)`, lg):
  - Chips: outcome, role, surface, locale, page route.
  - TurnAnswer:
    - question, answer, error
    - check reason with confidence
    - knowledge used
    - feedback + comment
    - total time, first token
    - prompt/completion tokens, cost, model, attachments
  - TurnTrace:
    - tool calls (status chip, title, name · risk · ms · error)
    - searches (query → found)
    - context sections with characters (tools available, rounds)
    - proposed actions
    - events
  - "Open conversation" and "Open person" (`/ask-duncit/users?user=`).
- [ ] Conversations (`ConversationsTable.tsx`, `askDuncitConversationsTable(query, live)`):
  - Columns:
    - last message
    - title + preview
    - role, surface (MWEB, NATIVE, PORTAL)
    - status (ACTIVE, HANDED_OVER, ARCHIVED, or "generating")
    - messages
    - flags (out-of-context / violations)
    - feedback (thumbs)
    - cost · tokens
- [ ] ConversationDrawer (`askDuncitConversationDetail(id)`, 640 px):
  - title and chips
  - the **masked** transcript: role, time, status, model, tokens, ms, confidence; tool calls; out-of-context chip; rating
  - actions
  - audit events, with rows whose hash doesn't match shown in red
- [ ] Events (`AuditTable.tsx`, `askDuncitAuditTable(query, preset)`, presets ALL, CHAT, OUT_OF_CONTEXT, VIOLATIONS, ACTIONS):
  - Columns:
    - when
    - type: 20 types, chip coloured by severity INFO/WARN/CRITICAL
    - violation kind: 8 kinds; VIOLATIONS preset only
    - role, user
    - detail (query, reason, tool, error)
    - model, tokens, cost, latency
    - status (OK, FAILED, BLOCKED, DENIED)
    - intact (a tamper icon)
  - Types: QUERY, RESPONSE, TOOL_CALL, ACTION_PROPOSED/APPROVED/REJECTED/EXECUTED/FAILED/ROLLED_BACK, VIOLATION, OUT_OF_CONTEXT, HANDOVER, FEEDBACK, FEEDBACK_REVIEWED, SETTINGS_CHANGED, KILL_SWITCH, ACCESS_CHANGED, CONTEXT_CHANGED, KNOWLEDGE_CHANGED, ERROR.
  - Violation kinds: PROMPT_INJECTION, FILE_INJECTION, TOOL_OUTPUT_INJECTION, UNAUTHORIZED_TOOL, UNAUTHORIZED_ACCESS, PRIVILEGE_ESCALATION, RATE_LIMIT, QUOTA_EXCEEDED.
- [ ] AuditDrawer (520 px):
  - when, user (id), role · account roles, source (surface, locale, route, entity)
  - query, response
  - model · tokens · cost · ms
  - tool, masked tool args
  - reason, error, detail
  - "Open conversation"
  - "Verify" (`askDuncitVerifyAudit(id)`, recomputes the hash: verified or tampered)

### Live, Out-of-context, Violations

- [ ] Live (`live/index.tsx`): ConversationsTable `live` keeps only conversations active in the last few minutes or still answering. It refreshes every 10 s, and so does the drawer.
- [ ] Out-of-Context (`out-of-context/index.tsx`): AuditTable preset OUT_OF_CONTEXT. These are questions not about the product, flagged by the assistant or the evaluator.
- [ ] Violations (`violations/index.tsx`): AuditTable preset VIOLATIONS. These are injection attempts (direct, in files, in tool results), unauthorized tool or data access, escalation, and rate or quota refusals.

### Server rules

- [ ] Audit rows are append-only: the model refuses edits.
- [ ] Each row is sealed with SHA-256 over its content fields in a fixed order (`askDuncitAudit.hash.ts`). Verify recomputes the hash.
- [ ] Redaction (`askDuncit.redact.ts`): every copy an operator sees is masked. Tool args go through MCP activity-log redaction (credential fields replaced, long values cut). The person's own history keeps their words.

**MCP.**

- Duncit:
  - `ai_ask_duncit_turn_table`, `ai_ask_duncit_turn`
  - `ai_ask_duncit_conversations_table`, `ai_ask_duncit_conversation_detail`
  - `ai_ask_duncit_audit_table`, `ai_ask_duncit_verify_audit`
- dashapp must expose:
  - `ai_assistant_turn_list`, `ai_assistant_turn_get`
  - `ai_assistant_conversation_list` (live flag), `ai_assistant_conversation_get`
  - `ai_assistant_audit_list` (preset), `ai_assistant_audit_verify`
  - All reads, masked.

**dashapp today:**

- Missing.
  - The engine audits MCP calls (`mcp.rs` `audit`), but that isn't an assistant log.
  - No hash-sealed audit rows.

---

## 21. assistant-knowledge-models-feedback: Knowledge base, models, prompts, feedback, flags

**Duncit sources (15):**

- `pages/ask-duncit/knowledge/index.tsx`, `knowledge/KnowledgeDialog.tsx`
- `models/index.tsx`, `prompts/index.tsx`, `feedback/index.tsx`, `flags/index.tsx`
- `forms/ask-duncit-knowledge/*` (3), `forms/ask-duncit-models/*` (3), `forms/ask-duncit-review/*` (3)

**Server:**

- `server/src/modules/ai/askDuncit/knowledge/askDuncit.knowledge.ts`, `knowledge/askDuncitKnowledge.model.ts`
- `evaluation/askDuncit.evaluation.ts`
- `settings/askDuncitSettings.service.ts`, `settings/askDuncitSettings.defaults.ts`, `settings/askDuncitSettings.model.ts`
- `prompt/catalog/askDuncit.prompts.ts`

### Knowledge Base (`askDuncitKnowledgeTable`, `tableId ai.askDuncit.knowledge`)

- [ ] Columns:
  - title
  - kind (ARTICLE, SOP, FAQ, POLICY)
  - status chip (DRAFT, PUBLISHED, ARCHIVED; PUBLISHED is green)
  - audience (roles or "Everyone")
  - hits, version, updated
  - delete (confirm)
- [ ] A row opens the editor. "New" opens it blank.
- [ ] KnowledgeDialog (md; `askDuncitKnowledgeArticle(id)`, `create`/`updateAskDuncitKnowledge`):

  | Field | Rules |
  |---|---|
  | title | 3–200 |
  | body | 10–20000 |
  | kind | enum |
  | status | enum |
  | audience_roles | ≤ 9; empty = everyone |
  | tags | comma-separated, ≤ 800 characters, ≤ 20 tags, de-duplicated |
  | locale | ≤ 20 |

  Defaults: ARTICLE, DRAFT.
- [ ] Server:
  - Every edit is versioned and audited (KNOWLEDGE_CHANGED).
  - Only PUBLISHED articles are retrieved, and only for the roles they name.
  - Retrieval uses MongoDB full-text search, filtered by status and audience **before** ranking.
  - The app's existing FAQs are searched too, without copying them.
  - Hits are counted.

### Model & LLM settings (`updateAskDuncitModelSettings`)

- [ ] Fields:

  | Field | Rules |
  |---|---|
  | default_model, evaluator_model, transcription_model, speech_model | ≤ 80; blank follows the default chosen in the model catalogue |
  | speech_voice | required, ≤ 40 |
  | temperature | 0–2 |
  | max_output_tokens | 100–4000 |
  | max_tool_rounds | 0–10 |
  | history_turns | 0–40 |
  | low_confidence_threshold | 0–1 |
- [ ] The server refuses a chat model it can't stream with.
- [ ] Hard limits (`askDuncit.constants.ts` `HARD_LIMITS`):
  - input 8,000 characters
  - 10 tool rounds, 40 history turns, 4,000 output tokens
  - 6 attachments of 15 MB; audio 10 MB; speech 2,000 characters
  - 30 memory facts
  - tool result 12,000 characters; 12 found tools
  - title 80 characters
  - pending actions expire after 30 minutes

### Prompt management (`askDuncitPromptKeys`)

- [ ] Lists the library keys the assistant runs on, each linking to `/library` (one editor, one history, one reset).
- [ ] An info alert: role-specific instructions live in the Control Center, with a link.

### Feedback & Evaluation (`askDuncitFeedbackTable`, `reviewAskDuncitFeedback`)

- [ ] Columns:
  - when
  - rating chip (UP green, DOWN red)
  - answer
  - comment
  - confidence %
  - review (PENDING, ACCEPTED, DISMISSED)
- [ ] Review dialog:
  - the answer text
  - status ACCEPTED | DISMISSED
  - note ≤ 4,000
  - "Add to knowledge" (needs ACCEPTED and a note of at least 10 characters; drafts a DRAFT article, never published automatically)
  - "Open conversation"
  - A toast says "drafted" when a draft was created.
- [ ] Evaluation (`askDuncit.evaluation.ts`): after an answer is saved, a small model scores confidence (0–1), whether the answer resolved the request, and whether the **question** was on topic.
  - Best-effort, after the person already has the answer.
  - Feeds low-confidence, resolution rate and Out-of-Context.

### Feature flags (`updateAskDuncitControl`)

- [ ] A master "enabled" switch plus 10 feature switches, each with a label and a hint: voice, uploads, memory, proactive_alerts, knowledge_base, write_actions, evaluation, rollback, handover, chat_history.
- [ ] Read-only unless the user holds the control role.
- [ ] An info alert: the platform feature flag must also be on.

**MCP.**

- Duncit:
  - `ai_ask_duncit_knowledge_table`, `ai_ask_duncit_knowledge_article`
  - `ai_create_ask_duncit_knowledge`, `ai_update_ask_duncit_knowledge`, `ai_delete_ask_duncit_knowledge`
  - `ai_update_ask_duncit_model_settings`
  - `ai_ask_duncit_prompt_keys`
  - `ai_ask_duncit_feedback_table`, `ai_review_ask_duncit_feedback`
  - `ai_update_ask_duncit_control` (confirm)
- dashapp must expose:
  - knowledge: `ai_knowledge_list`, `ai_knowledge_get`, `ai_knowledge_create`, `ai_knowledge_update`, `ai_knowledge_delete`
  - settings: `ai_assistant_models_update`, `ai_assistant_features_update` (confirm)
  - prompts: `ai_assistant_prompt_keys`
  - feedback: `ai_assistant_feedback_list`, `ai_assistant_feedback_review`

**dashapp today:** missing.

---

## 22. assistant-context: Prompt context

**Duncit sources (14):**

- `pages/ask-duncit/context/index.tsx`, `SourcesPanel.tsx`, `CustomContext.tsx`, `ContextBlockDialog.tsx`, `PromptPreview.tsx`
- `forms/ask-duncit-context-block/*` (3), `forms/ask-duncit-context-sources/*` (3), `forms/ask-duncit-prompt-preview/*` (3)

**Server:**

- `server/src/modules/ai/askDuncit/context/askDuncit.contextSections.ts`, `context/askDuncit.contextBlocks.ts`, `context/askDuncitContextBlock.model.ts`
- `context/askDuncit.account.ts`, `context/askDuncit.appGuide.ts`
- `admin/askDuncit.promptPreview.ts`, `turn/askDuncit.prompt.ts`

- [ ] Tabs (`useTabParam`): Sources | Custom | Preview.
- [ ] Sources (`SourcesPanel.tsx`, `updateAskDuncitContext`):
  - Switches:
    - custom_blocks
    - account_snapshot
    - current_page
    - app_guide
    - faqs
    - likely_tools
  - Sizes:
    - likely_tool_count 0–12
    - knowledge_passages 0–10
    - max_context_chars 2000–40000
  - An info alert with links to Prompts, Control Center, Users and Knowledge.
  - selected_city and upcoming_bookings are excluded.
- [ ] Custom context blocks (`CustomContext.tsx`, `askDuncitContextBlocksTable`):
  - Columns:
    - title + body
    - status (enabled or off)
    - priority
    - audience (roles, people count, surfaces, entity types)
    - when ("start – end" or "always")
    - used, updated
    - delete (confirm)
  - Default sort: priority desc.
- [ ] Block dialog (`ContextBlockDialog.tsx`, `create`/`update`/`deleteAskDuncitContextBlock`):

  | Field | Rules |
  |---|---|
  | title | 3–120 |
  | body | 10–4000 |
  | enabled | default on |
  | priority | 0–100 |
  | audience_roles | |
  | user_ids | one account id per line, each validated |
  | surfaces | |
  | entity_types | |
  | starts_at, ends_at | the end must be after the start |
- [ ] Preview (`PromptPreview.tsx`, `askDuncitPromptPreview(role, question, entity_type)`):
  - Form: role, question ≤ 500, entity type.
  - The result is accordions per section: source label, a "from" chip, characters or "off", and the content.
  - Total characters and about total/4 tokens.
- [ ] Server (`askDuncit.contextSections.ts`):
  - Sections share one size limit and keep a fixed order, so when the context is full the custom context survives and the extras are dropped.
  - A section that fails to load is left out and logged.
  - Who is asking is read live, as them.
  - Context changes are audited (CONTEXT_CHANGED) and need confirm on MCP.

**MCP.**

- Duncit:
  - `ai_ask_duncit_context_blocks_table`, `ai_ask_duncit_prompt_preview`
  - `ai_update_ask_duncit_context`, `ai_create_ask_duncit_context_block`, `ai_update_ask_duncit_context_block` (all three confirm)
  - `ai_delete_ask_duncit_context_block`
- dashapp must expose:
  - `ai_assistant_context_get`, `ai_assistant_context_update` (confirm)
  - `ai_assistant_block_list`, `ai_assistant_block_create` (confirm), `ai_assistant_block_update` (confirm), `ai_assistant_block_delete`
  - `ai_assistant_prompt_preview`

**dashapp today:** missing.

---

## 23. assistant-access-control: User access, tools, prompt injection, control center

**Duncit sources (29):**

- `pages/ask-duncit/users/index.tsx`, `AddPersonDialog.tsx`, `UserDrawer.tsx`, `UserSummary.tsx`, `UserAccessPanel.tsx`, `UserToolsTable.tsx`
- `tools/index.tsx`, `ToolAccessCell.tsx`, `ToolSummary.tsx`
- `guard/index.tsx`, `GuardRules.tsx`, `GuardTest.tsx`
- `control-center/index.tsx`, `KillSwitchCard.tsx`
- `forms/ask-duncit-user-access/*`, `forms/ask-duncit-guard/*`, `forms/ask-duncit-guard-test/*`, `forms/ask-duncit-kill-switch/*`, `forms/ask-duncit-role-policy/*` (3 each)

**Server:**

- `server/src/modules/ai/askDuncit/admin/askDuncit.usersAdmin.ts`, `admin/askDuncit.toolsAdmin.ts`
- `users/askDuncitUser.model.ts`, `users/askDuncitUser.policy.ts`, `users/askDuncitUser.service.ts`
- `rbac/askDuncit.capabilities.ts`, `rbac/askDuncit.role.ts`, `rbac/askDuncit.access.ts`
- `guard/askDuncit.guard.ts`, `quota/askDuncit.quota.ts`, `quota/askDuncitUsage.model.ts`
- `settings/askDuncitSettings.service.ts`, `settings/askDuncitSettings.defaults.ts`, `settings/askDuncitSettings.types.ts`

### User access (`askDuncitUsersTable`, `?user=` opens one)

- [ ] Columns:
  - person + note
  - state chip (ROLE, CUSTOM, READ_ONLY, BLOCKED, SUSPENDED; filter by access level)
  - role
  - messages, violations
  - last used
- [ ] "Add person" (control role only) opens AddPersonDialog (`askDuncitPeople`): autocomplete, debounce 300 ms, at least 2 characters. It finds people who haven't used the assistant yet.
- [ ] An info alert linking to the Control Center.
- [ ] UserDrawer (lg, `askDuncitUser(userId)`):
  - UserSummary:
    - state chip, link to their logs
    - roles held, account roles
    - messages today / per day
    - tools allowed / total / needing approval
    - suspended-until alert, expires alert
  - Tabs: Access | Tools.
- [ ] Access form (`UserAccessPanel.tsx`, `forms/ask-duncit-user-access`):

  | Field | Rules |
  |---|---|
  | access | ROLE \| READ_ONLY \| BLOCKED |
  | area_mode | ROLE \| CUSTOM; CUSTOM needs ≥ 1 allowed category (≤ 60) |
  | approval | ROLE \| ALWAYS \| RISKY (null, true, false) |
  | messages_per_minute | 1–120; blank = role |
  | messages_per_day | 1–10000; blank = role |
  | tokens_per_day | 1000–5e7; blank = role |
  | model | ≤ 80 |
  | disabled_features | switches |
  | instructions | ≤ 2000 |
  | note | ≤ 500 |
  | expires_at | must be in the future; a past end isn't offered again |

  Reset to role asks first (`resetAskDuncitUserAccess`).
- [ ] Tools tab (`UserToolsTable.tsx`, `askDuncitUserToolTable`):
  - Columns:
    - tool (ToolName)
    - area
    - risk (READ, WRITE, DESTRUCTIVE)
    - standing (8 values, filterable; ALLOWED shows an "approval" chip when needed)
    - override select DEFAULT | ALLOW | BLOCK (`setAskDuncitUserToolAccess`)

### MCP & Tool management (`askDuncitToolTable(role)`, `tableId ai.askDuncit.tools.<role>`)

- [ ] RoleSelect.
- [ ] ToolSummary tiles: allowed (of total), reads, changes, needs approval, blocked.
- [ ] Columns:
  - tool
  - area
  - risk chip
  - why (standing)
  - calls, failures
  - access cell: allowed switch (ALLOW/BLOCK) and approval switch
- [ ] The approval switch is forced on (can't be turned off) for destructive, confirm-gated and outward tools, and disabled for READ tools.
- [ ] Default sort: calls desc.

### Prompt injection (`askDuncitSettings.guard`, `askDuncitGuardRules`, `askDuncitGuardTest`, `updateAskDuncitGuard`)

- [ ] Form:

  | Field | Rules |
  |---|---|
  | strictness | STANDARD \| STRICT |
  | flagged_content | FENCE \| WITHHOLD |
  | block_escalation | switch |
  | block_external_links | switch |
  | blocked_phrases | one per line, ≤ 100 phrases, each 3–120 characters, de-duplicated |
  | auto_suspend | switch |
  | suspend_after | 2–50 |
  | suspend_window_minutes | 5–1440 |
  | suspend_hours | 1–720 |
- [ ] GuardTest: a message (1–8,000 characters) is checked against the saved rules. The answer is blocked (error), flagged with rule ids (warning) or clean (success).
- [ ] GuardRules table: each rule (label, id) with its effect: "always on" (locked), blocks or flags.
- [ ] A link to Violations.
- [ ] Server (`askDuncit.guard.ts`):
  - DIRECT (the person's message): blocking signatures stop the turn before the model sees it. Examples: ignore instructions, reveal the prompt, chat-template tokens, hidden Unicode.
  - INDIRECT (files, tool results, knowledge): never blocked; fenced in `<untrusted>` and flagged.
  - ESCALATION (claims of a role the person doesn't have): recorded, and blocked only if the setting says so.
  - Operator settings only ever **add** protection. Locked rules can't be relaxed.
  - Reuses the MCP guard patterns.
  - Auto-suspend after N violations in a window, for H hours.

### AI Agent Control Center (control role only)

- [ ] Two KillSwitchCards:
  - global, and the selected role
  - pulling one needs a reason (3–300 characters), shown in the audit as KILL_SWITCH
  - releasing needs no reason
  - the card has a red border when on, and the reason shows as an alert
- [ ] Role policy form (`forms/ask-duncit-role-policy`):

  | Field | Rules |
  |---|---|
  | enabled | switch |
  | model | ≤ 80 |
  | max_output_tokens | 100–4000 |
  | allow_write | switch |
  | app_tools_only | switch |
  | approve_all_writes | switch |
  | messages_per_minute | 1–120 |
  | messages_per_day | 1–10000 |
  | tokens_per_day | 1000–5e7 |
  | allowed_categories | ChipGroup from `askDuncitToolCategories`, ≤ 60 |
  | instructions | ≤ 4000 |

  Reset to default asks first (`resetAskDuncitRolePolicy`).
- [ ] A link to Tool management.
- [ ] Defaults (`askDuncitSettings.defaults.ts`): staff get 20 messages a minute and 500 a day; others 10 and 200.

### Server rules (capabilities, quota)

- [ ] Capabilities (`askDuncit.capabilities.ts`) are computed for every turn and re-checked on **every** tool call. All of these must agree:
  1. never the assistant's own API, MCP meta tools or the lite tool set
  2. MCP refusal rules: the person can open the tool's console, MCP kill switches, writes enabled
  3. role policy plus the person's overrides: categories and tools allowed, blocked tools, read-only, member apps' own operations only for non-staff
  4. then the resolver's own RBAC
- [ ] A tool name outside the set is refused and recorded as UNAUTHORIZED_TOOL.
- [ ] Unavailable reasons: KILL_SWITCH, DISABLED, ROLE_DISABLED, USER_BLOCKED, USER_SUSPENDED.
- [ ] Quotas (`askDuncit.quota.ts`):
  - a per-minute burst, messages per day, tokens per day
  - the day is the admin time zone's calendar day
  - the daily count is incremented **first** and checked after, atomically
- [ ] Every change is audited (ACCESS_CHANGED, SETTINGS_CHANGED). All writes need confirm on MCP.

**MCP.**

- Duncit:
  - users: `ai_ask_duncit_users_table`, `ai_ask_duncit_user`, `ai_ask_duncit_user_tool_table`, `ai_ask_duncit_people`, `ai_update_ask_duncit_user_access` (confirm), `ai_reset_ask_duncit_user_access`, `ai_set_ask_duncit_user_tool_access` (confirm)
  - tools: `ai_ask_duncit_tool_table`, `ai_ask_duncit_tool_categories`, `ai_ask_duncit_tool_summary`, `ai_set_ask_duncit_tool_access` (confirm)
  - guard: `ai_ask_duncit_guard_rules`, `ai_ask_duncit_guard_test`, `ai_update_ask_duncit_guard` (confirm)
  - control: `ai_set_ask_duncit_kill_switch` (confirm), `ai_update_ask_duncit_role_policy` (confirm), `ai_reset_ask_duncit_role_policy`
- dashapp must expose:
  - users: `ai_assistant_user_list`, `ai_assistant_user_get`, `ai_assistant_user_update` (confirm), `ai_assistant_user_reset`, `ai_assistant_user_tool_set` (confirm)
  - tools: `ai_assistant_tool_list` (role), `ai_assistant_tool_set` (confirm)
  - guard: `ai_assistant_guard_get`, `ai_assistant_guard_update` (confirm), `ai_assistant_guard_test`
  - control: `ai_assistant_kill_switch` (confirm), `ai_assistant_role_policy_update` (confirm), `ai_assistant_role_policy_reset`

**dashapp today:**

- Missing.
  - dashapp org roles are owner, admin and member, plus platform admin. Duncit's member-app roles map to these.
  - MCP tool metadata (risk, category, confirm, outward) exists only as the read/write split in `McpTool`.

---

## 24. assistant-runtime: The assistant itself (chat API, tool loop, memory, actions, handover, voice)

Duncit's chat surface lives in its member apps (mWeb and native). The AI portal only administers it. The server runtime is
generic, though, and the admin pages in groups 19–23 mean nothing without it. dashapp needs it as a chat panel available
in every portal shell.

**Duncit sources (0 portal components).**

**Server:**

- `server/src/modules/ai/askDuncit/graphql/askDuncit.schema.ts`, `askDuncit.resolver.ts`, `askDuncit.bootstrap.ts`
- `turn/askDuncit.turn.ts`, `askDuncit.loop.ts`, `askDuncit.stream.ts`, `askDuncit.finish.ts`, `askDuncit.tools.ts`, `askDuncit.context.ts`, `askDuncit.prompt.ts`
- `mcp/askDuncit.engine.ts`, `askDuncit.search.ts`, `askDuncit.run.ts`, `askDuncit.session.ts`, `askDuncit.args.ts`, `askDuncit.toolSheet.ts`, `askDuncit.quickTools.ts`, `askDuncit.quickTools.queries.ts`
- `actions/askDuncit.actions.ts`, `askDuncit.rollback.ts`, `askDuncitAction.model.ts`
- `conversation/askDuncit.conversations.ts`, `askDuncit.memory.ts`, `askDuncitConversation.model.ts`, `askDuncitMessage.model.ts`, `askDuncitMemory.model.ts`
- `handover/askDuncit.handover.ts`, `insights/askDuncit.insights.ts`, `files/askDuncit.files.ts`
- `voice/askDuncit.voice.ts`, `voice/askDuncit.voice.router.ts`
- `llm/askDuncit.providers.ts`

### Chat API

- [ ] `askDuncitBootstrap`: whether the assistant is available, or the reason it isn't; enabled features; limits; proactive alerts.
- [ ] `askDuncitConversations`, `askDuncitConversation`, `askDuncitMessages`, `askDuncitMessage`, `askDuncitMyActions`, `askDuncitMemory`.
- [ ] `sendAskDuncitMessage` (streamed), `stopAskDuncitMessage`.
- [ ] `decideAskDuncitAction` (human only, denylisted on MCP), `rollbackAskDuncitAction`.
- [ ] `rateAskDuncitMessage` (UP/DOWN + comment), `handOverAskDuncitConversation`.
- [ ] `renameAskDuncitConversation`, `deleteAskDuncitConversation`, `clearAskDuncitHistory`.
- [ ] `forgetAskDuncitFact`, `clearAskDuncitMemory`.

### Turn

- [ ] Loop (`askDuncit.loop.ts`):
  - Stream an answer.
  - When the model asks for tools, run them through the permission checks and stream again, up to `max_tool_rounds`.
  - What streams is exactly what is stored.
- [ ] Finish (`askDuncit.finish.ts`):
  - Whatever happens (failure, Stop, crash), the conversation is released (`generating: false`) and the message gets a final status.
  - Evaluation and memory run afterwards.
- [ ] Gateway tools (`askDuncit.engine.ts`): `find_tools`, `describe_tool`, `call_tool` over the person's capability set.
  - Results are fenced as untrusted and scanned.
  - Tool search (`askDuncit.search.ts`): rare words weigh more; the person's own reads and their app's operations rank first. Ranking only.
- [ ] Actions (`askDuncit.actions.ts`, `askDuncitAction.model.ts`):
  - States: PENDING → APPROVED → EXECUTING → EXECUTED | FAILED; PENDING → REJECTED | EXPIRED (30 minutes); EXECUTED → ROLLED_BACK.
  - Every transition is a compare-and-set on status.
  - Undo (`askDuncit.rollback.ts`) only where an exact inverse exists, built from the original arguments.
- [ ] Memory (`askDuncit.memory.ts`):
  - facts the person asked to be remembered (≤ 30, which they can see and clear)
  - a summary of a long thread's older turns
- [ ] Handover (`askDuncit.handover.ts`): creates a support ticket for the right team through the same path as "raise a ticket". Idempotent per conversation.
- [ ] Proactive alerts (`askDuncit.insights.ts`): providers read as the person and return a code with parameters. A provider that fails is skipped.
- [ ] Files (`askDuncit.files.ts`):
  - Only URLs on the configured upload endpoint are accepted (SSRF).
  - Images go to the model by URL. PDFs and text are fetched (size-capped), sent inline, fenced and scanned.
- [ ] Voice (`askDuncit.voice.ts`): transcribe (audio → text) and speak (answer → MP3), each counted under its own AI feature switch.
- [ ] Every model call (chat, evaluator, memory, voice) goes through the funnel: feature switch, limits, call log, cost.

**MCP.**

- Duncit maps `askDuncitTypeDefs` to `ai`:
  - `ai_ask_duncit_bootstrap`, `ai_ask_duncit_conversations`, `ai_ask_duncit_conversation`, `ai_ask_duncit_messages`, `ai_ask_duncit_message`, `ai_ask_duncit_my_actions`, `ai_ask_duncit_memory`
  - `ai_send_ask_duncit_message`, `ai_stop_ask_duncit_message`, `ai_rollback_ask_duncit_action`, `ai_rate_ask_duncit_message`, `ai_hand_over_ask_duncit_conversation`
  - `ai_rename_ask_duncit_conversation`, `ai_delete_ask_duncit_conversation`, `ai_clear_ask_duncit_history`
  - `ai_forget_ask_duncit_fact`, `ai_clear_ask_duncit_memory`
  - `decideAskDuncitAction` is denylisted.
- dashapp must expose:
  - `ai_assistant_ask` (write, non-streamed answer)
  - `ai_assistant_conversation_*` for the caller's own conversations
  - No action-decide tool.

**dashapp today:**

- Missing.
  - The integrations portal has LLM adapters (`portals/integrations/server/src/ai.rs`: key test and a test prompt for OpenAI, Anthropic, Gemini and others).
  - No portal can make a governed AI call through them yet.

---

## Shared building blocks the port needs

I checked `core/platform/ui/src` (exports in `index.ts`) and `core/platform/engine/src` first. These already exist:

- UI:
  - Card, Stat, KeyValues, StatusChip, Empty, Problem, Loading
  - FormDialog, Wizard, `check` / `zodErrors`
  - TrendChart, SpecChart / ChartGrid
  - LogView / LogDetail / CodeBlock
  - FlowEditor (`addFlowNode`, `connectFlow`, `moveFlowNode`, `removeFlowNode`, `configureFlowNode`)
  - MonthCalendar, TreeEditor
  - ModuleSection / RecordTable / RecordBoard / RecordDialog / RefPicker / FieldInput
  - `uploadFile`, `useDebounced`
- Engine:
  - `Extension` (routes, public_routes, init, bindings, on_event, csp, and now `mcp_tools` with `McpTool::read` / `write`)
  - `mcp.rs` (generic record tools, audit, reason)
  - `seal.rs`, `files.rs`, `ratelimit.rs`
  - `events.rs` (outbox with TTL), `reactions.rs`, `aggregate.rs`, `calendar.rs`
- In other portals: the integrations portal's LLM adapters (`portals/integrations/server/src/ai.rs`).

These are missing:

| Kind | Name | Why |
|---|---|---|
| engine | AI call funnel (`ai::call`): feature-switch check (fail-open, cached), limit check across person, channel and app (fail-open), the provider call through the org's integrations connection, a call-log write with task, prompt keys, tokens and frozen cost, and the refusal on the response | Every AI feature in every portal (monitoring scans, flow AI steps, prompt scoring, the assistant, evaluation, voice) must pass one gate. Duncit's `services/openai/openai.client.ts` is that gate. dashapp's `POST calls` and `POST limits/check` exist, but nothing calls them. |
| engine | Request attribution (channel, app, device platform/name/id from headers; a verified person) available to handlers and the funnel | Limits count per channel and app; the call log keeps device; unknown apps go to one bucket. |
| engine | Job runner / leader-only scheduler (interval ticks, batches, single-flight) | Automation tick (60 s, 50 runs), limit recount on period change, live price sync, pending-action expiry, assistant evaluation and memory after-work. |
| engine | Confirm-gated MCP writes (`mcp_confirm` flag on `McpTool::write`, refused until confirmed) and tool metadata (risk READ/WRITE/DESTRUCTIVE, category, outward) | Duncit gates limits, kill switch, tool access, flow activate/run/test, context and public share. The assistant's tool policy needs risk and category per tool. |
| engine | Assistant tool gateway over a portal's own MCP tools (find, describe, call, as the person, with a per-call capability check) | The assistant runtime (group 24) calls the same tools agents do, without fitting every tool in one prompt. |
| engine | Streaming responses (SSE) from extension routes | Assistant answers stream; Stop cancels mid-stream. |
| engine | Hash-sealed append-only audit rows with verify | Assistant audit trail (`askDuncitAudit.hash.ts`); the "intact" column and Verify. |
| engine | Outbound HTTP guard (https only, block loopback/private/internal hosts, 10 s timeout, size caps) | Flow `http_request` steps, assistant file fetch. |
| engine | Per-module retention (TTL) in `portal.json` | `usage` 180 days, test `flow-runs` 30 days, prompt events about 13 months. |
| engine | Atomic per-period counters (`$inc` keyed by target and period) with a once-per-period claim | Limit checks without re-summing logs; one "used up" email per period across processes. |
| engine | Public share tokens (144-bit, revocable, kept on disable, regenerate) and public JSON routes with 404-on-hidden | Prompt share page and feed. |
| engine | Text search with ranking on a module (Mongo text index, filtered by status and audience before ranking) | Assistant knowledge retrieval. |
| engine | Record versioning (snapshot, changed fields, restore as a new version) | Prompt history/restore; knowledge article versions. |
| engine | Code-catalogue seeding on boot (create missing, keep edited body, refresh owned metadata, superseded-model follow) | CODE prompts and the AI feature catalogue each portal registers. |
| ui | DataTable for non-module rows: server/client paging, column chooser, enum filters, sort, search, row menu, bulk, CSV, saved per tableId | Every list here (features, call logs, people, requests, flows, turns, audit, tools, users, knowledge, blocks) is a DuncitTable in Duncit. dashapp pages hand-roll MUI tables. |
| ui | Draggable dashboard grid with a per-user saved layout (needs a user-preferences endpoint in the engine) | `DuncitDashboard` ids `ai.home`, `ai.features`, `ai.openai`, `ai.library`, `ai.askDuncit`, `ai.askDuncit.cost`. |
| ui | RankBars (horizontal ranked bars, up to 3 stacked series, a11y summary, top-10 `rankBy`) | Over 20 rank cards across the dashboards. |
| ui | `useConfirm` (destructive tone) and a global notify (toast) host | Switch-off confirm with when-off text, delete/reset/archive/restore/regenerate, kill switch; toasts on every save. |
| ui | URL-synced tabs and params (`useTabParam`, `useRangeParam`, `?user=`, `?prompt=`) | Library tabs and deep links, logs tabs and filters, people drawer, ranges. |
| ui | DetailsDrawer / SideDrawer (sizes 460/520/560/640/lg) | Call, check, audit, conversation, turn, person and user drawers. |
| ui | Shell-wide AI-limit dialog (`AiLimitHost`): reads a refusal off any API error and offers "Ask for more" | Every portal's AI features hit limits. |
| ui | ModelSelect (catalogue models by kind, custom allowed) | Prompt target model, assistant models, role and user model. Depends on the tech/infra model catalogue. |
| ui | Chat pieces: ChatTranscript, MessageBubble, StepTrace, composer | Flow test chat, run dialog, assistant conversation drawer and the assistant panel. |
| ui | Sandboxed HTML preview (iframe with no permissions) | Email preview in flow tests. |
| ui | FlowEditor extensions: palette drag and click-add, minimap, zoom/fit/full-screen controls, exit-labelled edges, issue marks, an inspector slot with keyboard exit wiring | Automation builder parity (group 17). |
| ui | Copy helpers (CopyButton / `useCopyText`), TokenEstimate chip, PlatformSend (open in Claude, ChatGPT, Grok, Perplexity; bookmarklet) | Prompt library, quick view, public page. |
| ui | Public (signed-out) page route in `PortalApp` | `/p/:token` prompt share page. |
| ui | MemberPicker (debounced org-member search, ≥ 2 characters) | Set a limit for someone; add a person to assistant access. |
| ui | ChipGroup (toggle chips with aria-pressed) | Role policy categories, context audiences. |
| ui | Assistant panel in the portal shell (streamed chat, stop, attachments, approvals, rating, handover, memory) | The end-user side of group 24. |
| ui | Nested navigation groups in the shell (group › child links) | 10 nav groups with 2–8 children each. |

---

## Excluded

| Route / part | Reason |
|---|---|
| `/automation/whatsapp`, `/automation/whatsapp/:flowId` (`pages/automation/WhatsappMovedPage.tsx`) | A "moved" notice to Duncit's Agents console: WhatsApp bots run on OpenWA/AiSensy. |
| `/reels`, `/reels/:projectId` (`pages/reels-moved/index.tsx`) | A "moved" notice: Reel Studio lives in Duncit Marketing. |
| `packages/automation-builder/bot/*` (BotSettingsPanel, useBotNumbers, number-label), `forms/bot-settings/*` | WhatsApp bot numbers, test mode and takeover hours for OpenWA/AiSensy. |
| Inspector `WhatsappSendConfig.tsx`, `TemplateParamFields.tsx`, `bot-schemas.ts`; node kind `send_whatsapp` | AiSensy approved-template campaigns. |
| Node kind `send_media`, `onboarding_action` (`OnboardingActionConfig.tsx`, `onboarding.ts`) | OpenWA-only file sends and Duncit's member onboarding assistant. |
| WhatsApp-channel kinds `send_text`, `keyword_router`, `wait_for_reply`, `handover` and the AiSensy inbound webhook (`automation.router.ts`) | Duncit offers these only on WhatsApp bots (Agents console). dashapp's own WhatsApp flow channel is outside this part. |
| Assistant role keys HOST, VENUE_OWNER, CLUB_ADMIN, REGIONAL_CLUB_ADMIN, ECOMM_BRAND, FREELANCER | Duncit member-app roles. The generic part maps to dashapp org roles (member, admin, owner) and platform admin. |
| Context sources `selected_city`, `upcoming_bookings`; context pages POD, CLUB, VENUE, WALLET; `askDuncit.podDraft.ts` | Duncit pods, clubs, venues and coin wallet. |
| `askDuncit/mcp/appOperations.generated.ts` ("operations the member apps send"), the lite tool set, Hinglish tool-word map in `askDuncit.search.ts` | Generated from Duncit's member apps. The generic "app tools only" rule is kept as a role-policy switch. |
| Duncit-specific proactive-alert providers (account health of hosts or venues) in `askDuncit.insights.ts` | Duncit domain. The generic alerts mechanism is kept (group 24). |
| `OPENAI_TASKS` entries for pods moderation, clubs, venues, Reel Studio, App Web Simulator, Duncit Intel, Duncit coin, gift cards and the pet store (`openaiUsage.tasks.ts`, `prompt/catalog/*.prompts.ts`) | Product-specific catalogue rows. dashapp keeps the mechanism; each portal registers its own features and code prompts. |
| `agentTypeDefs`, `askBotTypeDefs`, `intelTypeDefs`, `speechTypeDefs`, `videoGen`, `reel`, `workflowTypeDefs`, `whatsappBotTypeDefs` in the `ai` MCP category | Other consoles' parts (Agents, Intel, Marketing, Workflows). |
| `openAiModel*` operations (model catalogue, defaults, effort, sync) | Covered by `docs/duncit-port/tech/infra.md` group 6 `env-openai-models`. |
| `aiMonitoring` rescan and latest-check column in the Uploads console | Owned by the Uploads/storage part. Only the read and rescan tools are listed here (group 11). |
| AI Monitoring surfaces MOBILE and MWEB as Duncit member apps | Duncit's own app builds. The generic surface field (web, mobile, portal) is kept. |
