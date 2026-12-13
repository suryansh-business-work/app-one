# Analytics portal parity: product, alerts, mails, dashboards and store data

This checklist covers the Duncit Analytics console except Clickstream & Behaviour (`portals/analytics/src/pages/clickstream`, which has its own checklist). It covers:

- the console shell;
- the shared dashboard frame behind about 50 entity dashboards, and every generic dashboard;
- the Product pages: overview, screens, clickstream, events, sessions, users, time spent, funnels and retention;
- Alerts and Analytics mails;
- App Insights and App Downloads;
- Google Analytics.

Each line is one thing dashapp must have before the Analytics portal matches Duncit. Tick it when the dashapp portal does the same.

Conventions:

- Duncit paths are relative to the Duncit repository root, for example `portals/analytics/src/pages/analytics-alerts/AlertsTable.tsx` or `server/src/modules/platform/analytics/alerts/analyticsAlert.check.ts`.
- dashapp paths are relative to `core/`, for example `platform/portals/analytics/web/src/Alerts.tsx`.
- Duncit MCP tool names are generated, never hand-written. They are `<category>_<snake_case(field)>`, made by `server/src/microservices/mcp/catalog/naming.ts`. Every type def in this part is in category `analytics` (`server/src/microservices/mcp/catalog/categories.ts`: `analyticsTypeDefs`, `entityAnalyticsTypeDefs`, `productAnalyticsTypeDefs`, `analyticsMailTypeDefs`, `analyticsAlertTypeDefs`, `appInsightsTypeDefs`, `appDownloadsTypeDefs`, `googleAnalyticsTypeDefs`). So `createAnalyticsAlert` becomes `analytics_create_analytics_alert`.
- MCP risk rules (`catalog/risk.ts`): a tool whose name has `delete`, `remove`, `reset`, `backfill` and similar words is DESTRUCTIVE and refuses to run without `mcp_confirm: true`. The apps' own event calls (`recordAppEvents`, `recordAppEvent`, `recordActivePing`) are never tools (`catalog/denylist.ts`).
- Role gate: every Analytics read and write in Duncit needs `ANALYTICS_ROLES` (`SUPER_ADMIN`, `ANALYTICS_MANAGER`, from `server/src/modules/platform/analytics/entity/entityAnalytics.resolver.ts`). `entityReaders` widens this per dashboard; see Group 2. In dashapp, read is portal access and write is `canManage` (owner or admin).
- Dashboard lines (Groups 3 to 18) were read from each dashboard's copy file (`portals/analytics/src/pages/entity-analytics/platform-copy/<name>.ts`) and its server builder (`server/src/modules/platform/analytics/entity/<name>.analytics.ts`). Each line reads `key` **Title** (format and flags): the Duncit hint, quoted as written, so it still says "Duncit" where the Duncit copy does; read it as "the org". The flags are:
  - "lower is better": `higherIsBetter: false`.
  - "live": the tile has no previous value and reads "live count".
  - "all time": breakdown scope `ALL_TIME`.
  - "ordered": the slices keep their own order.
  - "series built by a helper in the server file": the trend's series come from a helper function. The hint says what they are.
- Status words: **missing** means dashapp has nothing for it. **shallow** means dashapp has a smaller version and the gaps are listed. **equivalent** means only small gaps are left.
- dashapp has a hard rule: portals never call each other. Every dashboard figure that Duncit reads from another module's collection must reach the Analytics portal as an event (`subscribe: ["#"]` in `platform/portals/analytics/portal.json`), either as a reaction into an analytics module or through the extension's `on_event` into the portal's own collections. The "dashapp source" line of each dashboard names the dashapp portal whose events carry the data.

## Duncit-only parts dropped from this part

Whole routes, never ported (each is also listed in `excluded` of the structured answer):

- `/pods` (PODS): pods are Duncit events with seats, hosts and venues.
- `/clubs` (CLUBS): Duncit clubs that run pods.
- `/club-admins` (CLUB_ADMINS): Duncit club admins.
- `/hosts` (HOSTS): Duncit pod hosts.
- `/venues` (VENUES): Duncit partner venues.
- `/rewards` (REWARDS): Duncit Coins.
- `/shop` (SHOP): Pod Shop, which sells to pod guests.
- `/pet-store` (PET_STORE): the Duncit pet store.
- `/venue-services` (VENUE_SERVICES): venue rentals and table food orders.
- `/incentives` (INCENTIVES): gift cards and partner commission offers.
- `/challenges` (CHALLENGES): pod challenges.
- `/gig-jobs` (GIG_JOBS): the gig marketplace that hosts, venues and brands post to.
- `/sales/onboarding` (ONBOARDING): onboarding meetings and surveys for hosts, venues and club admins.
- `/tech/app-releases` (APP_RELEASES): Duncit's own mobile app builds and releases.
- `/clickstream/*` (Clickstream & Behaviour): out of scope here, because the clickstream checklist covers it.

Parts dropped inside screens that are kept:

- Product > Users profile: the `pods_created` and `pods_joined` tiles. Product funnels: the `POD_CREATED` and `POD_JOINED` outcomes. The timeline "outcomes" filter: `pod_created` and `pod_joined`.
- Users dashboard: the `booking_users`, `booking_conversion` and `new_user_activation` tiles become a generic "key action" (the org's purchase or chosen event). The `pet_owners` breakdown is dropped.
- Revenue: the pod money waterfall (`fin_payout_split`) is dropped. The Duncit purposes (pod tickets, pet store, gift cards, Duncit Coins) are dropped. "Top pods" becomes a generic top-items list.
- Payouts: pod payout releases to hosts, venues and club admins are dropped. Partner withdrawals and send-money stay.
- Expenses: pod expenses are dropped. Payment health: pod backouts and the pod leaderboard are dropped.
- Logs: gift card, Duncit Coin and pod monitoring logs are dropped.
- Calls & Outreach: the OpenWA linked WhatsApp accounts and bulk sends are dropped.
- Support: pod SOS alerts are dropped. Legal and Trust & Safety: pod, club and venue targets are dropped.
- Analytics mails and alerts: the dashboard list loses the excluded dashboards above.
- Product > Time spent: the CRM app's platforms (`crm_android`, `crm_ios`) are Duncit's staff app and do not exist in dashapp.
- Google Analytics: the fixed `TrackedWebsite` enum (`MAIN`, `PARTNERS`, `ADS`, `EARNWITH`, `STATUS`, `ECOMM`) is Duncit's own websites. In dashapp it becomes the org's website sites (`website` portal `sites` records).

Inside the dashboard lists below, a line marked **Dropped** has no checkbox. A line marked **Generic** keeps the figure and says how it changes.

---

## Group 1: shell — Console shell, navigation and sign-in

Routes: `/login`, `/profile`, and `*`, which redirects to `/users` (`ANALYTICS_PAGES[0].path`). Also the sidebar of every route below.

Sources:

- `portals/analytics/src/App.tsx`
- `portals/analytics/src/main.tsx`
- `portals/analytics/src/runtime.ts`
- `portals/analytics/src/config/app-config.ts`
- `portals/analytics/src/pages/ListBody.tsx`
- `portals/analytics/src/pages/settings-cells.tsx`
- shared packages: `packages/shell` (AppShell, `createAuthed`, LoginPage, profile page), `packages/app-settings` (i18n, date format), `packages/logs`, `packages/user-context`

Size: 3 own components (App, ListBody, settings-cell renderers) on top of the shared shell.

### Shell

- [ ] Portal key `analytics`, accent colour `#c026d3`, token key `analytics_token`. Required role `ANALYTICS_MANAGER`, which can be overridden with `VITE_REQUIRED_ROLES` (`config/app-config.ts`).
- [ ] `mountPortal` with an i18n fallback catalogue (`ANALYTICS_CONSOLE_CATALOGUE`), the logs portal hook and a session user loader (`main.tsx`). `createPortalRuntime` (`runtime.ts`).
- [ ] Sign-in page: the shared LoginPage with the console's login image. A profile page at `/profile`. Unknown routes redirect to the first dashboard (`/users`).
- [ ] Every page is wrapped in `createAuthed`: the shell with sidebar, top bar and role gate (`App.tsx`).
- [ ] The sidebar has 17 groups in this order, with every route under it (`config/app-config.ts`):
  - **Business:** Users, Ads (`/advertising`). The Duncit-only entries are dropped, see above.
  - **Sales:** CRM Leads (`/sales/leads`), Calls & Outreach (`/sales/outreach`).
  - **Finance:** Revenue (`/revenue`), Payouts (`/finance/payouts`), Expenses (`/finance/expenses`), Payment Health (`/finance/payment-health`).
  - **Product:** Overview, Screens, Clickstream, Funnels, Retention, Sessions, Time spent, Users, Events (`/product/*`).
  - **App Insights:** `/app-insights`.
  - **App Downloads:** `/app-downloads`.
  - **Google Analytics:** Insights (`/google-analytics`), Website tags (`/google-analytics/tags`).
  - **Growth:** Funnel, Marketing, Contacts, Communications, Email validations, Campaigns, Social, Content Studio, Website forms (`/growth/*`).
  - **Support:** Desk, Legal, Learnings, Trust & Safety (`/support/*`).
  - **Team:** HR (`/team/hr`), Targets (`/team/targets`).
  - **AI:** AI usage (`/tech/ai-usage`), Limits, Ask (assistant), MCP, Intel, Speech (`/ai/*`).
  - **Tech:** Database, Env keys, API, Server, Logs, Uploads, Background jobs (`/tech/*`).
  - **Costing:** WhatsApp (`/costing/whatsapp`), OpenAI (`/costing/openai`).
  - **Security:** SonarQube (`/security/sonarqube`), Sign-in (`/security/sign-in`).
  - **Testing:** Unit coverage, Stress, E2E, Unit runs, Manual (`/testing/*`).
  - **Settings:** Analytics mails (`/settings/analytics-mails`), Alerts (`/settings/alerts`).
  - Clickstream & Behaviour also sits in the sidebar; another checklist covers it.
- [ ] Routing (`App.tsx`): every `ANALYTICS_PAGES` entry except `APP_DOWNLOADS` mounts `<EntityAnalyticsPage key={path} page>`. The `key` makes a new page reset its own state. `PRODUCT_ROUTES`, `GOOGLE_ANALYTICS_ROUTES`, `/app-insights`, `/app-downloads`, `/settings/analytics-mails` and `/settings/alerts` have their own pages.

### Shared list helpers

- [ ] `ListBody`: a loading state, then an error with a Retry button, then the body (`pages/ListBody.tsx`).
- [ ] Settings table cells (`pages/settings-cells.tsx`):
  - `makeRenderTwoLine`: a primary line and a secondary line.
  - `makeRenderActive`: an ACTIVE or PAUSED chip.
  - `makeRenderLastRun`: a status chip with the error as a tooltip, the time, or "never".
  - `makeRenderRowButtons`: run, edit and delete icon buttons. Run is disabled while a run is going.

### Server

- [ ] The console reads with the session's roles. A user without `ANALYTICS_MANAGER` or `SUPER_ADMIN` is refused by the shell before any page loads.

### MCP

- Duncit: the shell has no tools of its own.
- [ ] dashapp: no tool needed. `describe_portal` (engine) already lists the sections.

### dashapp today

Status: **shallow**.

- `platform/portals/analytics/portal.json` has 21 flat sections: overview, product, events, sessions, screens, clickstream, funnels, retention, time-spent, users, tracking, growth, revenue, costs, goals, testing, activity, alerts, mails, reports and deliveries. They are served by `PortalApp` (`platform/ui/src/PortalApp.tsx`) with SSO sign-in and the shared shell (`platform/ui/src/shell/*`).
- Gaps:
  - [ ] Sidebar groups. dashapp sections are one flat list; Duncit has the 17 groups above.
  - [ ] About 45 dashboard routes. dashapp has 5 dashboards (product, growth, revenue, costs, testing) against Duncit's 50 or so kept dashboards.
  - [ ] The default landing route. Duncit opens the Users dashboard; dashapp opens the generic overview.
  - [ ] Shared settings-table cell renderers (two-line cell, active chip, last-run chip with tooltip, row icon buttons).

---

## Group 2: dashboard-frame — Entity dashboard frame, targets and the dashboard engine

Routes: every dashboard route in Groups 3 to 10, plus `/product/overview`, `/app-insights`, `/app-downloads` and `/google-analytics`.

Sources:

- Client: `portals/analytics/src/pages/entity-analytics/`
  - `EntityAnalyticsPage.tsx`, `PageControls.tsx`, `PeriodControls.tsx`, `FilterSelects.tsx`
  - `KpiTile.tsx`, `KpiTarget.tsx`, `TargetDialog.tsx`, `analytics-target/analytics-target.form.tsx`, `analytics-target/analytics-target.types.tsx`, `analytics-target/index.tsx`
  - `DetailsLink.tsx`, `OutcomeChip.tsx`, `BreakdownChart.tsx`, `TrendChart.tsx`, `LeaderboardTable.tsx`, `widgets.tsx`
  - `pages.ts`, `page-sections.ts`, `period-state.ts`, `period-presets.ts`, `queries.ts`, `format.ts`, `chart-theme.ts`
  - `slice-label.ts`, `slice-copy.ts`, `copy.ts`, `platform-copy/index.ts`, `platform-copy/types.ts`
  - shared package `packages/dashboard` (DuncitDashboard)
- Server: `server/src/modules/platform/analytics/entity/`
  - `entityAnalytics.service.ts` (the LOADERS map of 66 entities), `entityAnalytics.resolver.ts`, `entityAnalytics.schema.ts`
  - `window.ts`, `links.ts`, `shapes.ts`, `signals.ts`
- Goals: `server/src/modules/platform/analytics/goals/analyticsTarget.service.ts`, `analyticsTarget.model.ts`

Size: 16 components (13 `.tsx` in the folder and 3 in `analytics-target/`), about 69 helper and copy files (58 of them in `platform-copy/`), and the shared dashboard grid.

### Page spec

- [ ] Every dashboard is one `AnalyticsPageSpec` (`pages.ts`) with these fields:
  - `path`, `entity`, `title`, `subtitle` and `dashboardId` (the key its saved layout is stored under);
  - `periodless`, which hides the period controls (DATABASE);
  - `cityFilter`, which shows the city select (PODS and CLUBS only, both dropped);
  - `platformFilter`, which shows the platform select (PRODUCT);
  - `note`, a standing info alert above the grid saying what the page leaves out (PRODUCT, APP_DOWNLOADS, CONTACTS, APP_INSIGHTS, GOOGLE_ANALYTICS).
- [ ] Sidebar placement of each dashboard (`page-sections.ts`).

### Page layout (`EntityAnalyticsPage.tsx`)

- [ ] Header: title, subtitle, a `note` alert, and slots for the page's own `intro`, `actions` and `footer(period)`. App Insights, App Downloads and Google Analytics use the slots.
- [ ] Controls row (`PageControls.tsx`): period controls, compare select, the optional city, platform and site filters, and a "More details" button. The button opens the payload's `details_url` in a new tab.
- [ ] Loading: the first load shows a page loader. A reload keeps the previous numbers on screen under a top progress bar.
- [ ] Error: an alert titled "could not load" with the API message and a Retry button.
- [ ] The grid is the rearrangeable dashboard (`DuncitDashboard`):
  - Each person's layout is saved under `dashboardId`.
  - Widget ids are `kpi-<key>`, `trend-<key>`, `breakdown-<key>` and `leaderboard-<key>`.
  - Default layout on 12 columns:
    - KPI tiles are 3x2, four to a row, bare (no card).
    - Trends are 6x5, two to a row. A lone last trend spans 12.
    - Breakdowns are 4x5, three to a row.
    - The leaderboard is 12x8.
  - (`widgets.tsx`, `buildAnalyticsWidgets`)
- [ ] The dashboard can be downloaded as an image (shared dashboard toolbar; the App Insights doc mentions "the dashboard's own image download").

### Period and filters

- [ ] Period presets as toggles: 7, 30 and 90 days, and 12 months (`PeriodControls.tsx`, `period-presets.ts`).
- [ ] Calendar toggles: This month, Last month, Month (a year and month picker), and Custom.
  - Custom has From and To date pickers with `disableFuture`, and To has `minDate` = From.
  - A range applies only when it is complete and valid: both dates set, From not after To, at most 366 days, nothing in the future (`period-state.ts`).
- [ ] Compare select: PREVIOUS (the period of equal length just before) or YEAR (the same dates a year earlier) (`FilterSelects.tsx` CompareSelect).
- [ ] Platform select: All, Android, iOS, Web, mWeb (`FilterSelects.tsx` PlatformSelect, `PLATFORM_OPTIONS`).
- [ ] City select, read from `analyticsCities` (active locations). Only the dropped PODS and CLUBS use it. Keep the slot for any org dashboard that has a place field.
- [ ] Site select (Google Analytics, Group 18).

### KPI tile (`KpiTile.tsx`)

- [ ] Title, with an info icon whose tooltip is the hint text.
- [ ] Value formatted by its format (see Formatting below).
- [ ] Delta line, from `kpiDelta` (`format.ts`):
  - It reads "vs previous N days" or "vs last year".
  - A PERCENT tile moves in "points". A GRADE tile shows a plain difference. When the previous value is 0, the delta is shown plain. Otherwise it is a percent change.
  - A difference under 0.05 counts as flat.
  - Good or bad colour comes from `higher_is_better`. An arrow icon goes with it, so colour is never the only cue.
- [ ] A live tile (`previous === null`) reads "live count" instead of a delta.
- [ ] Target line (`KpiTarget.tsx`): shown when a goal is set. It shows the percent of goal (value / target), and met or not met:
  - met is value >= target when higher is better;
  - met is value <= target when lower is better.
- [ ] Target flag button: opens the target dialog. It is hidden while a site is chosen (Google Analytics), because a goal belongs to a tile, not to a website.
- [ ] Details link (`DetailsLink.tsx`): the tile's own `url`, or the page link (`linkEverything` fills widgets that have none of their own).

### Target dialog (`TargetDialog.tsx`, `analytics-target/*`)

- [ ] One number field, "goal": required, >= 0, any step.
- [ ] Buttons: Clear (only when a goal exists), Cancel, Save.
- [ ] Save calls `setAnalyticsTarget(entity, key, value)` and Clear calls it with `value: null`. Both refetch `ENTITY_ANALYTICS` and show a "saved" or "cleared" toast.

### Charts and tables

- [ ] Trend chart (`TrendChart.tsx`):
  - A line chart of up to 3 series on one axis, height 260.
  - Bucket labels follow the granularity: DAY up to 31 days, WEEK up to 120 days, MONTH beyond.
  - Values use the trend's format. Series names come from `SERIES_COPY`, or else from the KPI with the same key.
- [ ] Breakdown chart (`BreakdownChart.tsx`):
  - `ordered` slices draw vertical bars in their own order.
  - Otherwise slices draw horizontal bars sorted descending, height max(160, n x 30 + 40).
  - With no data the chart says "no data".
  - A scope chip shows "All time" for an `ALL_TIME` breakdown, or "Top ten" when the slices carry data labels.
- [ ] Slice labels (`slice-label.ts`), first match wins:
  1. the data label;
  2. "none";
  3. an hour-of-day clock label;
  4. a language or country name through `Intl.DisplayNames`;
  5. the copy map (`slice-copy.ts`).
- [ ] Leaderboard (`LeaderboardTable.tsx`):
  - DuncitTable in client mode, with search.
  - A rank `#` column, then a name column with a caption line and a link, then value columns in their own formats.
  - An OUTCOME column shows a chip (`OutcomeChip.tsx`: 1 = passed, 0 = failed, null = none).
  - Default sort by rank.
- [ ] Chart theme (`chart-theme.ts`): series colours that work in light and dark mode.

### Formatting (`format.ts`)

- [ ] Formats: COUNT, PERCENT, CURRENCY, RATING, DAYS, DECIMAL, BYTES, DURATION (ms), GRADE (1 = A to 5 = E), USD and OUTCOME.
- [ ] en-IN grouping. Currency is compact and uses the finance settings' currency. Null shows an em dash. Durations are written in ms, sec or min. USD has 4 decimals under $1.

### Server: the dashboard payload (`entityAnalytics.schema.ts`, `entityAnalytics.service.ts`)

- [ ] Query `entityAnalytics(entity, days, from, to, compare, city, platform, site)` returns:
  - `period`: days, from, to, granularity;
  - `kpis`: key, value, previous, format, higher_is_better, url, target, target_goal;
  - `trends`: key, format, granularity, buckets, series of key and values, url;
  - `breakdowns`: key, format, scope WINDOW or ALL_TIME, ordered, slices of key, label and value;
  - `leaderboard`: key, columns of key and format, rows of id, name, caption, values and url;
  - `details_url`.
- [ ] Period rules (`window.ts`):
  - Days are clamped to 7 to 365, default 30.
  - A custom range is `yyyy-MM-dd`, at most 366 days, never in the future.
  - Days are cut in the admin time zone. Comparison is the previous window or the same dates last year.
  - Helpers: `seriesFromDays` fills gaps with zeros; also `cumulative`, `distinctSeries`, `bucketSeries` and `inEitherPeriod`.
- [ ] Shape helpers (`shapes.ts`): `kpi`, `trend`, `breakdown`, `pct`, `mean`, `fixedSlices`, `topSlices`, `rankedSlices`, `bandSlices` and `tally`. A KPI with `previous = null` is a live count.
- [ ] Readers per dashboard (`entityReaders`):
  - default: SUPER_ADMIN and ANALYTICS_MANAGER;
  - LOGS adds LOGS_READER;
  - USERS adds CITY_ADMIN, ZONAL_ADMIN and SUPPORT_USER, with `readScope` (place-limited);
  - SONARQUBE adds TECH_MANAGER and TESTS_MANAGER;
  - COMMUNICATIONS adds COMMUNICATIONS_MANAGER;
  - CONTACTS adds MARKETING_MANAGER.
- [ ] Filter support:
  - CITY_ENTITIES (PODS, CLUBS) take `city`.
  - PLATFORM_ENTITIES (PRODUCT) take `platform` (ios, android, web, mweb).
  - SITE_ENTITIES (GOOGLE_ANALYTICS) take `site`.
  - Any other filter is ignored.
- [ ] Page links (`links.ts` PAGE_LINKS): a "more details" console link per entity, which points at the operational console that owns the data. `linkEverything` puts it on every widget that has no link of its own.
- [ ] `analyticsCities`: the active locations, for the city select.

### Server: targets (`goals/analyticsTarget.*`)

- [ ] Model `AnalyticsTarget`: entity, kpi_key and value, with a unique index on (entity, kpi_key).
- [ ] Key regex `^[a-z][a-z\d_]{1,63}$`. The value must be >= 0. A null value clears the goal.
- [ ] Scaling:
  - COUNT, CURRENCY and USD tiles with a non-null previous are monthly goals, scaled by days / 30. USD rounds to cents and the others round to integers.
  - Rates and live counts are compared as set.
  - The payload carries `target` (scaled) and `target_goal` (as set).
- [ ] `setAnalyticsTarget` is allowed to the dashboard's `entityReaders`.

### MCP

- Duncit tools:
  - `analytics_entity_analytics`: read; any dashboard, any period, compare and filters.
  - `analytics_analytics_cities`: read.
  - `analytics_set_analytics_target`: write.
- dashapp must expose (extension tools, `Extension::mcp_tools`):
  - [ ] `analytics_list_dashboards`: read; dashboard keys, titles, route and filters.
  - [ ] `analytics_dashboard`: read; area, days or from/to, compare, platform and site, returning the full payload with targets.
  - [ ] `analytics_set_target`: write; area, tile key and value, where null clears.
  - [ ] `analytics_list_targets`: read.

### dashapp today

Status: **shallow**.

- What exists:
  - `platform/portals/analytics/web/src/Shared.tsx`: `BoardView`, `TileCard`, `TileGrid`, `TrendCard`, `CountList`, `Loaded`.
  - `platform/portals/analytics/web/src/Period.tsx`: `PeriodBar` with presets 7, 30, 90 and 365, a custom from/to (at most a year, not in the future) and a platform select.
  - `platform/portals/analytics/web/src/Dashboards.tsx`.
  - Server: `platform/portals/analytics/server/src/period.rs` (windows compared with the period before, day/week/month granularity, viewer UTC offset), `boards.rs` (5 areas: product, growth, revenue, costs, testing) and `business.rs` (Tile, Trend, Breakdown, Board, Table).
  - The `goals` module in `portal.json` is a manual OKR list (name, metric, portal, target, current, period, due date, owner, status). It is not a per-tile target.
- Gaps:
  - [ ] Year-over-year comparison (compare = YEAR).
  - [ ] The This month, Last month and month-picker presets, and a 12-months toggle.
  - [ ] Per-tile targets: a `_targets` collection, monthly scaling, a target line and flag, and the target dialog.
  - [ ] A rearrangeable grid with each person's saved layout and the default layout rules.
  - [ ] Formats GRADE, OUTCOME, BYTES, USD, RATING and DECIMAL. dashapp knows number, currency, percent, duration, seconds and days.
  - [ ] Live-count tiles (previous null reads "live count").
  - [ ] Breakdown scope (ALL_TIME), `ordered`, and horizontal sorted bars with scope chips. dashapp shows breakdowns as plain count lists.
  - [ ] Leaderboard rows with caption, link, rank, search, sort and outcome chips. dashapp's table is name plus numbers.
  - [ ] Details links per tile and per page.
  - [ ] Keeping the previous data under a progress bar while reloading.
  - [ ] Image download of the dashboard.
  - [ ] The page `note` alert, and the intro, actions and footer slots.
  - [ ] Per-dashboard readers. dashapp has one read rule for the whole portal.
  - [ ] MCP tools for dashboards and targets. The analytics extension has no `mcp_tools` today.

---

## Group 3: business-dashboards — Users and Ads dashboards

Routes: `/users` (USERS), `/advertising` (ADS).

Sources:

- `portals/analytics/src/pages/entity-analytics/copy.ts` (USERS copy: KPI_COPY, TREND_COPY, BREAKDOWN_COPY, LEADERBOARD_COPY, COLUMN_COPY)
- `portals/analytics/src/pages/entity-analytics/slice-copy.ts`
- `portals/analytics/src/pages/entity-analytics/platform-copy/ads.ts`
- `server/src/modules/platform/analytics/entity/users.analytics.ts`, `users.breakdowns.ts`, `users.data.ts`, `users.health.ts`
- `server/src/modules/platform/analytics/entity/ads.analytics.ts`, `ads.data.ts`
- `server/src/modules/platform/analytics/analytics.place.ts` (place scope for city and zonal admins)

Size: 0 own components (the frame draws them). 2 dashboards and 2 copy files.

### Users (`/users`, entity USERS, dashboardId `analytics.users`)

dashapp source: analytics events (`sign_up`, sign-in, identify) plus the admin portal's members and sign-ins. The readers include a place-limited scope for city and zonal admins, which becomes the dashapp member scope.

- KPI tiles (13):
  - [ ] `users_total` **Members** (COUNT, live): every account that has not been deleted.
  - [ ] `new_signups` **New sign-ups** (COUNT): accounts created in this period.
  - [ ] `active_users` **Active members** (COUNT): signed-in members the app saw on at least one day of this period.
  - [ ] `active_devices` **Active devices** (COUNT): devices that opened the app in this period, signed in or not.
  - [ ] `avg_daily_active` **Daily active members** (DECIMAL): the average number of signed-in members seen per day.
  - [ ] `stickiness` **Stickiness** (PERCENT): daily active members as a share of everyone active in the period.
  - [ ] `retention_rate` **Retention** (PERCENT): of the members active in the previous period, the share seen again in this one. Its previous value compares the earliest period with the one before.
  - [ ] `booking_users` **Members who booked** (COUNT). **Generic:** members who did the org's key action (purchase).
  - [ ] `booking_conversion` **Booking conversion** (PERCENT). **Generic:** active members who did the key action.
  - [ ] `new_user_activation` **New member activation** (PERCENT). **Generic:** new sign-ups who did the key action within the period.
  - [ ] `phone_verified_share` **Verified phone numbers** (PERCENT, live): members whose phone answered a one-time code.
  - [ ] `inactive_accounts` **Inactive or suspended** (COUNT, lower is better, live): accounts switched off or suspended by an admin.
  - [ ] `users_with_issues` **Accounts with data issues** (COUNT, lower is better, live): live accounts missing a name, email or phone, sharing one with another account, or whose own contacts disagree (`users.health.ts`).
- Trends (3):
  - [ ] `user_activity` **Active members and devices** (COUNT; series active_users, active_devices).
  - [ ] `signups` **New sign-ups** (COUNT; series new_signups).
  - [ ] `accounts_total` **Accounts over time** (COUNT; series accounts_total, cumulative from the accounts created before the window).
- Breakdowns (11, slices from `slice-copy.ts`):
  - [ ] `activity_frequency` **How often members come back**: days_1, days_2_3, days_4_7, days_8_14, days_15_plus.
  - [ ] `top_screens` **Most opened screens** (named by data).
  - [ ] `users_by_city` **Members by city** (named by data).
  - [ ] `user_age` **Members by age**: age_under_18, age_18_24, age_25_34, age_35_44, age_45_54, age_55_plus.
  - [ ] `user_gender` **Members by gender**: FEMALE, MALE, OTHER.
  - **Dropped** (Duncit-only, pets): `pet_owners` **Pet owners**.
  - [ ] `user_language` **Members by language** (language names through `Intl.DisplayNames`).
  - [ ] `sign_in_method` **How members sign in**: GOOGLE, APPLE, TRUECALLER, EMAIL, OTP. **Generic:** the sign-in methods the org enables.
  - [ ] `user_platforms` **Where members use the app**: ANDROID, IOS, WEB.
  - [ ] `last_seen` **When members were last seen** (all time): seen_today, seen_1_7, seen_8_30, seen_31_90, seen_over_90.
  - [ ] `user_data_issues` **Contact data issues**: MISSING_NAME, MISSING_EMAIL, MISSING_PHONE, DUPLICATE_EMAIL, DUPLICATE_PHONE, CONTACT_MISMATCH.
- Leaderboard:
  - [ ] `most_active_members` **Most active members**: the ten members seen on the most days in this period, and how long ago each was last seen. Columns: `active_days` (Days active) and `days_since_seen` (Days since last seen). Empty text: `analytics.leaderboard.membersEmpty`.

### Ads (`/advertising`, entity ADS, dashboardId `analytics.ads`)

dashapp source: none yet. dashapp has no ad-request module: advertisers asking for ad placements that Marketing approves. It needs a marketing `ad-requests` module first (status, placement, kind, media, quoted cost, approved cost, start and end dates).

- KPI tiles (12):
  - [ ] `ads_submitted` **Ads submitted** (COUNT): Ad requests sent for review in the period.
  - [ ] `ads_approved` **Ads approved** (COUNT): Ad requests Marketing approved in the period, whenever they were sent.
  - [ ] `ads_rejected` **Ads rejected** (COUNT, lower is better): Ad requests Marketing rejected in the period, whenever they were sent.
  - [ ] `ads_approval_rate` **Approval rate** (PERCENT): Share of the ads reviewed in the period that were approved.
  - [ ] `ads_review_days` **Days to review** (DAYS, lower is better): Average days from an ad being sent to Marketing’s decision, for decisions made in the period.
  - [ ] `ads_estimated` **Estimated cost** (CURRENCY): What the ads submitted in the period were quoted when they were sent.
  - [ ] `ads_approved_cost` **Approved cost** (CURRENCY): What the ads approved in the period are billed, as fixed at approval.
  - [ ] `ads_pending` **Waiting for review** (COUNT, lower is better, live): Ad requests Marketing has not decided on right now.
  - [ ] `ads_overdue` **Waiting past their start** (COUNT, lower is better, live): Ad requests still waiting for review right now although their start date has passed.
  - [ ] `ads_live` **Live now** (COUNT, live): Approved ads showing right now.
  - [ ] `ads_live_value` **Value of live ads** (CURRENCY, live): The approved cost of the ads showing right now.
  - [ ] `ads_scheduled` **Scheduled** (COUNT, live): Approved ads whose start date is still to come.
- Trends (2):
  - [ ] `ads_requests` **Requests and decisions** (COUNT; series `ads_submitted` (Ads submitted), `ads_approved` (Ads approved), `ads_rejected` (Ads rejected)): Ads submitted, approved and rejected in each interval.
  - [ ] `ads_worth` **What ads are worth** (CURRENCY; series `ads_estimated` (Estimated cost), `ads_approved_cost` (Approved cost)): Estimated cost of the ads submitted, and approved cost of the ads approved, in each interval.
- Breakdowns (5):
  - [ ] `ads_by_status` **Submitted ads by status now** (COUNT, ordered): slices `PENDING` Waiting for review, `APPROVED` Scheduled, `LIVE` Live, `EXPIRED` Ended, `REJECTED` Rejected.
  - [ ] `ads_by_position` **Submitted ads by placement** (COUNT): slices `AUTO` Auto (all placements), `HOME_BOTTOM` Home bottom, `SIDEBAR` Sidebar, `EXPLORE_SCROLL` Explore scroll, `STATUS` Stories, `VENUE_LIST` Venue list, `CLUB_LIST` Club list, `POD_LIST` Pod list, `POD_DETAILS` Pod details. **Generic:** the org's own ad slots; VENUE_LIST, CLUB_LIST, POD_LIST and POD_DETAILS are dropped.
  - [ ] `ads_worth_by_position` **Estimated cost by placement** (CURRENCY): slices `AUTO` Auto (all placements), `HOME_BOTTOM` Home bottom, `SIDEBAR` Sidebar, `EXPLORE_SCROLL` Explore scroll, `STATUS` Stories, `VENUE_LIST` Venue list, `CLUB_LIST` Club list, `POD_LIST` Pod list, `POD_DETAILS` Pod details. **Generic:** the org's own ad slots; VENUE_LIST, CLUB_LIST, POD_LIST and POD_DETAILS are dropped.
  - [ ] `ads_by_kind` **Submitted ads by kind** (COUNT): slices `PLACEMENT` Placement, `PRODUCT_AD` Product ad, `BRAND_AD` Brand ad.
  - [ ] `ads_by_media` **Submitted ads by media** (COUNT): slices `IMAGE` Image, `VIDEO` Video.
- Leaderboard (1):
  - [ ] `ads_top_advertisers` **Top advertisers**: name column "Advertiser". The ten advertisers whose ads submitted in the period were quoted the most, and what has been decided on those ads so far. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `ads_submitted` Submitted, `ads_approved` Approved, `ads_rejected` Rejected, `ads_estimated` Estimated cost, `ads_approved_cost` Approved cost.

### Server

- [ ] USERS is place-scoped: `readScope` limits city and zonal admins to their place (`analytics.place.ts`, `users.analytics.ts`).
- [ ] ADS live counts (pending, overdue, live, scheduled) are read now. Their period counts use the decision date ("whenever they were sent").

### MCP

- Duncit: `analytics_entity_analytics` with `entity: USERS` or `entity: ADS`.
- [ ] dashapp: `analytics_dashboard` with `area: users` or `area: ads` (Group 2).

### dashapp today

Status: **missing**.

- No Users dashboard exists. `platform/portals/analytics/web/src/Users.tsx` is the Product > Users explorer (Group 12), not this dashboard.
- No Ads dashboard and no ad-request records exist.
- Gaps:
  - [ ] A users board in `boards.rs` fed by sign-up, sign-in and identify events.
  - [ ] Account-health checks: missing contact, duplicate contact, mismatch.
  - [ ] An ads board fed by marketing ad-request events.

---

## Group 4: sales-dashboards — CRM Leads and Calls & Outreach dashboards

Routes: `/sales/leads` (CRM_LEADS), `/sales/outreach` (CRM_OUTREACH).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/crm-leads.ts`, `crm-outreach.ts`
- `server/src/modules/platform/analytics/entity/crmLeads.analytics.ts`, `crmLeads.data.ts`
- `server/src/modules/platform/analytics/entity/crmOutreach.analytics.ts`, `crmOutreach.data.ts`, `crmOutreach.whatsapp.ts`

Size: 0 own components. 2 dashboards and 2 copy files.

dashapp source: the `crm` portal (`leads`, `deals`, `contacts`, `calls`, `reminders`, `broadcasts`, `broadcast-messages`, `lead-research`, `email-checks`) and the `communications` portal (`calls`, `messages`).

### CRM Leads (`/sales/leads`)

- KPI tiles (13):
  - [ ] `lead_total` **Total leads** (COUNT, live): Every lead in the CRM, whenever it was added: venue, host, brand, creator and community leads plus the WhatsApp leads, all added together.
  - [ ] `lead_new` **New leads** (COUNT): Venue, host, brand, creator and community leads added to the CRM in this period.
  - [ ] `lead_open` **Open leads now** (COUNT, live): Leads of every type that are neither won nor lost right now, however old they are.
  - [ ] `lead_won_rate` **Won share** (PERCENT): Share of the leads added in this period that stand on the Won stage now. The CRM keeps no date for a win, so newer leads have had less time.
  - [ ] `lead_quality_score` **Average quality score** (DECIMAL): Average Lead Quality Score, out of 100, of the leads added in this period that have been scored.
  - [ ] `lead_qualified_rate` **Qualified share** (PERCENT): Share of the scored leads added in this period that the published quality model marks as qualified.
  - [ ] `lead_unassigned` **Open leads with no owner** (COUNT, lower is better, live): Open leads that nobody in the CRM team is assigned to right now.
  - [ ] `lead_high_priority` **High-priority open leads** (COUNT, live): Open leads marked High priority right now.
  - [ ] `lead_late_follow_ups` **Late follow-ups** (COUNT, lower is better, live): Open leads whose next follow-up date has passed.
  - [ ] `lead_on_duncit` **Leads already on Duncit** (COUNT, live): Leads of any age with a contact whose email or phone number belongs to a Duncit account. **Generic:** leads whose email or phone belongs to an account in the org's app.
  - [ ] `lead_candidates` **Researched candidates** (COUNT): Candidates Lead Research found in this period, whatever was decided about them.
  - [ ] `lead_candidates_added` **Candidates added to the CRM** (COUNT): Researched candidates approved into the CRM in this period, whenever they were found.
  - [ ] `lead_research_queue` **Candidates waiting for review** (COUNT, lower is better, live): Researched candidates nobody has added or rejected yet.
- Trends (3):
  - [ ] `lead_added` **Leads added** (COUNT; series `lead_new` (New leads), `lead_qualified` (Qualified), `lead_won` (Won)): Leads added to the CRM, with how many of them are qualified and how many are won now.
  - [ ] `lead_by_kind` **Leads added by type** (COUNT; series `lead_venue` (Venue leads), `lead_host` (Host leads), lead_other(Brand, creator and community leads)): Venue leads, host leads, and brand, creator and community leads together, on the day they were added. **Generic:** the CRM's own lead types.
  - [ ] `lead_research` **Lead Research** (COUNT; series `lead_candidates` (Researched candidates), `lead_candidates_added` (Candidates added to the CRM), `lead_candidates_rejected` (Candidates rejected)): Candidates found, and candidates added to the CRM or rejected, on the day it happened.
- Breakdowns (7):
  - [ ] `lead_by_type` **New leads by type** (COUNT): slices `VENUE_LEAD` Venue, `HOST_LEAD` Host, `ECOMM_LEAD` Brand, `CREATOR_LEAD` Creator, `COMMUNITY_LEAD` Community. **Generic:** the CRM's own lead types.
  - [ ] `lead_total_by_type` **All leads by type** (COUNT, all time): slices `VENUE_LEAD` Venue, `HOST_LEAD` Host, `ECOMM_LEAD` Brand, `CREATOR_LEAD` Creator, `COMMUNITY_LEAD` Community, `WHATSAPP_LEAD` WhatsApp. **Generic:** the CRM's own lead types; WHATSAPP_LEAD (OpenWA) is dropped.
  - [ ] `lead_by_status` **Where all leads stand now** (COUNT): slices `New` New, `Contacted` Contacted, `Qualified` Qualified, `Follow-up` Follow-up, `Negotiation` Negotiation, `Won` Won, `Lost` Lost.
  - [ ] `lead_by_source` **Where new leads come from** (COUNT): slices named by the data.
  - [ ] `lead_by_city` **New leads by city** (COUNT): slices named by the data.
  - [ ] `lead_quality_bands` **Scored leads by quality score** (COUNT, all time, ordered): slices `0` 0 to 19, `1` 20 to 39, `2` 40 to 59, `3` 60 to 79, `4` 80 to 100.
  - [ ] `lead_candidate_status` **What became of this period’s candidates** (COUNT, ordered): slices `NEW` Waiting for review, `ADDED` Added to the CRM, `REJECTED` Rejected, `DUPLICATE` Already in the CRM.
- Leaderboard (1):
  - [ ] `lead_owners` **Lead owners**: name column "Owner". CRM team members ranked by the leads added in this period that are assigned to them. Open, won and late count leads of any age. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `lead_qualified` Qualified, `lead_won` Won, `lead_venue` Venue leads, `lead_host` Host leads, `lead_other` Brand, creator and community leads, `lead_candidates_rejected` Candidates rejected.
- [ ] Leaderboard column labels: `lead_owner_added` Added this period, `lead_owner_open` Open now, `lead_owner_won` Won, `lead_owner_late` Late follow-ups.

### Calls & Outreach (`/sales/outreach`)

- KPI tiles (12):
  - [ ] `out_calls` **Calls** (COUNT): Calls with leads logged in this period, made or taken: from the portal, by AI and on team members’ own phones.
  - [ ] `out_connect_rate` **Connected share** (PERCENT): Share of the calls that ended in this period that were answered. Calls nobody reported the end of are left out.
  - [ ] `out_call_length` **Average call length** (DURATION): Average length of this period’s answered calls. Answered calls with no duration reported are left out.
  - [ ] `out_emails` **Emails sent** (COUNT): Emails the CRM team sent to leads in this period, failed ones left out.
  - [ ] `out_emails_failed` **Emails failed** (COUNT, lower is better): Emails to leads in this period that could not be sent.
  - **Dropped** (Duncit-only: OpenWA linked WhatsApp accounts): `out_wa_sent` **WhatsApp messages sent**.
  - **Dropped** (Duncit-only: OpenWA linked WhatsApp accounts): `out_wa_received` **WhatsApp messages received**.
  - **Dropped** (Duncit-only: OpenWA bulk sends): `out_bulk_sent` **Bulk messages sent**.
  - **Dropped** (Duncit-only: OpenWA bulk sends): `out_bulk_reply_rate` **Bulk reply rate**.
  - **Dropped** (Duncit-only: OpenWA WhatsApp opt-outs): `out_opt_outs` **WhatsApp opt-outs**.
  - [ ] `out_reminders_kept` **Reminders done** (PERCENT): Share of the reminders that fell due in this period that are ticked off now.
  - [ ] `out_reminders_overdue` **Overdue reminders** (COUNT, lower is better, live): Reminders past their due time that nobody has ticked off, however old they are.
- Trends (3):
  - [ ] `out_contacts` **Calls, emails and messages** (COUNT; series `out_calls` (Calls), `out_emails` (Emails sent), `out_wa_sent` (WhatsApp messages sent)): Calls logged, emails sent and one-to-one WhatsApp messages sent. **Generic:** calls and emails; the OpenWA WhatsApp series is dropped.
  - **Dropped** (Duncit-only: OpenWA linked WhatsApp accounts): `out_whatsapp` **WhatsApp conversations**.
  - [ ] `out_follow_ups` **Notes and reminders** (COUNT; series `out_notes` (Notes written), `out_reminders_due` (Reminders due), `out_reminders_done` (Reminders done)): Manual logs written on leads, reminders that fell due, and how many of those are done now.
- Breakdowns (6):
  - [ ] `out_call_outcome` **How calls ended** (COUNT): slices `COMPLETED` Answered, `NO_ANSWER` No answer, `BUSY` Busy, `FAILED` Failed, `UNFINISHED` End not reported.
  - [ ] `out_call_mode` **How calls were made** (COUNT): slices `PORTAL` CRM portal, `AI` AI call, `DEVICE` Own phone (CRM app), `OTHER` Calling provider.
  - [ ] `out_call_direction` **Calls made and taken** (COUNT): slices `OUTBOUND` Made, `INBOUND` Taken.
  - [ ] `out_call_sentiment` **How calls felt, from their AI summary** (COUNT): slices `POSITIVE` Positive, `NEUTRAL` Neutral, `NEGATIVE` Negative, `MIXED` Mixed.
  - [ ] `out_by_lead_type` **Calls and emails by lead type** (COUNT): slices `VENUE_LEAD` Venue, `HOST_LEAD` Host, `ECOMM_LEAD` Brand, `CREATOR_LEAD` Creator, `COMMUNITY_LEAD` Community. **Generic:** the CRM's own lead types.
  - **Dropped** (Duncit-only: OpenWA bulk sends): `out_bulk_outcome` **Bulk send recipients**.
- Leaderboard (1):
  - [ ] `out_staff` **Busiest team members**: name column "Team member". Team members ranked by the calls and emails they made and the WhatsApp messages and notes they wrote in this period. Bulk sends are not counted. Talk time only breaks ties. Empty text: "Nothing to show for this period yet." **Generic:** calls, emails and notes; the WhatsApp column is dropped.
- [ ] Series labels: `out_notes` Notes written, `out_reminders_due` Reminders due, `out_reminders_done` Reminders done.
- [ ] Leaderboard column labels: `out_staff_calls` Calls, `out_staff_talk` Talk time, `out_staff_emails` Emails, `out_staff_whatsapp` WhatsApp messages, `out_staff_notes` Notes.

### MCP

- Duncit: `analytics_entity_analytics` (entity CRM_LEADS or CRM_OUTREACH).
- [ ] dashapp: `analytics_dashboard` (area `crm-leads` or `crm-outreach`).

### dashapp today

Status: **missing**.

- Analytics has no CRM board. The CRM portal's own summary widgets are per-portal KPIs, not this dashboard.
- Gaps:
  - [ ] CRM lead and outreach events folded into analytics collections.
  - [ ] Both boards.
  - [ ] Staff leaderboards (busiest team members, owners).

---

## Group 5: finance-dashboards — Revenue, Payouts, Expenses and Payment Health

Routes: `/revenue` (REVENUE), `/finance/payouts` (PAYOUTS), `/finance/expenses` (EXPENSES), `/finance/payment-health` (PAYMENT_HEALTH).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/revenue.ts`, `payouts.ts`, `expenses.ts`, `payment-health.ts`
- `server/src/modules/platform/analytics/entity/revenue.*`, `payouts.*`, `expenses.*`, `paymentHealth.*`

Size: 0 own components. 4 dashboards and 4 copy files.

dashapp source: the `finance` portal (`invoices`, `payments`, `failed-payments`, `refunds`, `payouts`, `withdrawals`, `transfers`, `expenses`, `ledger`, `payroll`), the `employee` portal (`expense-claims`), the `logs` portal (`payment-logs`) and the `tech` portal (`payment-gateways`). The analytics `revenue` module is already fed by a `finance.invoices.updated` (paid) reaction.

### Revenue (`/revenue`)

- KPI tiles (12):
  - [ ] `fin_collected` **Collected** (CURRENCY): Money taken by payments made in this period, including payments refunded since.
  - [ ] `fin_refunds` **Refunds** (COUNT, lower is better): Payments that had money paid back to the buyer in this period, in full or in part.
  - [ ] `fin_refunded` **Refunded** (CURRENCY, lower is better): Money paid back to buyers in this period, counted on the day it was returned.
  - [ ] `fin_refund_rate` **Refund rate** (PERCENT, lower is better): Money refunded in this period as a share of the money collected in it.
  - [ ] `fin_net_revenue` **Net revenue** (CURRENCY): Money collected less money refunded in this period.
  - [ ] `fin_duncit_revenue` **Duncit commission and fees** (CURRENCY): What Duncit earned on the pods whose payouts Finance approved in this period: the platform fee and the host and venue commissions. The club admin’s cut and GST are not part of it. **Generic:** the org's own commission and fees on partner sales (marketplace orgs only).
  - [ ] `fin_gst` **GST collected** (CURRENCY): GST on payments made in this period, including payments refunded since. It goes to the government and is never Duncit revenue. **Generic:** tax collected, with the tax name from the finance settings.
  - [ ] `fin_avg_payment` **Average payment** (CURRENCY): Money collected divided by the number of successful payments.
  - [ ] `fin_paying_users` **Paying members** (COUNT): Different people who made at least one successful payment in this period. A guest checkout counts once per email.
  - [ ] `fin_success_rate` **Payment success rate** (PERCENT): Successful payments out of the payments that succeeded or failed. Checkouts still waiting are left out.
  - [ ] `fin_payouts_released` **Payouts approved** (CURRENCY): Host, venue, club admin, brand and rented-item payouts Finance approved in this period. **Generic:** partner payouts approved (finance `payouts`).
  - [ ] `fin_payouts_pending` **Payouts waiting** (CURRENCY, lower is better, live): Payout requests waiting for Finance to approve them right now. **Generic:** partner payouts waiting (finance `payouts`).
- Trends (3):
  - [ ] `fin_money` **Money in and out** (CURRENCY; series `fin_collected` (Collected), `fin_refunded` (Refunded), `fin_net_revenue` (Net revenue)): Money collected, money refunded and the difference, in each step.
  - [ ] `fin_payments` **Payments** (COUNT; series `fin_successful` (Successful), `fin_failed` (Failed), `fin_refunds` (Refunds)): Successful and failed payments made in each step, and the refunds paid back in it.
  - [ ] `fin_payouts` **Payouts** (CURRENCY; series `fin_duncit_revenue` (Duncit commission and fees), `fin_payouts_released` (Payouts approved), `fin_withdrawals_paid` (Withdrawals paid)): Duncit commission and fees and partner payouts approved in each step, and the withdrawals transferred to partners in it. **Generic:** series are partner payouts approved and withdrawals paid; no pod commission series.
- Breakdowns (6):
  - [ ] `fin_by_city` **Pod ticket money by city** (CURRENCY): slices named by the data. **Generic:** money by place, not pod tickets.
  - [ ] `fin_by_category` **Pod ticket money by category** (CURRENCY): slices named by the data. **Generic:** money by product category, not pod tickets.
  - [ ] `fin_by_method` **Payments by method** (COUNT): slices `RAZORPAY` Razorpay, `COD` Cash on delivery, `COINS` Duncit Coins only, `COUPON` Coupon only, `DUMMY` Test gateway. **Generic:** the org's gateways and methods; the COINS slice is dropped.
  - [ ] `fin_by_purpose` **Money by what was bought** (CURRENCY): slices `POD` Pod tickets, `PRODUCT` Pod shop orders, `PET_STORE` Pet store orders, `GIFT_CARD` Gift cards, `OTHER` Other. **Generic:** the org's purposes; the POD, PET_STORE and GIFT_CARD slices are dropped.
  - **Dropped** (Duncit-only: the pod money waterfall between hosts, venues, club admins, brands and Duncit): `fin_payout_split` **Where settled money went**.
  - [ ] `fin_payouts_owed` **Money owed to partners** (CURRENCY, all time, ordered): slices `releases_pending` Waiting for approval, `wallet_balance` In partner wallets, `withdrawals_pending` Waiting for transfer.
- Leaderboard (1):
  - [ ] `fin_top_pods` **Top pods by money collected**: name column "Pod". The ten pods whose tickets took the most money in this period. Empty text: "Nothing to show for this period yet." **Generic:** top products or customers by money collected.
- [ ] Series labels: `fin_successful` Successful, `fin_failed` Failed, `fin_withdrawals_paid` Withdrawals paid.
- [ ] Leaderboard column labels: `fin_col_collected` Collected, `fin_col_payments` Payments, `fin_col_avg_payment` Average payment, `fin_col_refunded` Refunded.

### Payouts (`/finance/payouts`)

- KPI tiles (12):
  - [ ] `pay_requested` **Withdrawals requested** (COUNT): Withdrawals partners asked for in this period.
  - [ ] `pay_requested_amount` **Amount requested** (CURRENCY): What partners asked to withdraw in this period, before Finance approved less or none of it.
  - [ ] `pay_paid` **Withdrawals paid** (COUNT): Withdrawals transferred to partners in this period, whenever they were asked for.
  - [ ] `pay_paid_amount` **Amount paid** (CURRENCY): Money transferred to partners by the withdrawals paid in this period.
  - [ ] `pay_days_to_pay` **Days to pay** (DAYS, lower is better): Average days from a withdrawal being asked for to it being paid, for withdrawals paid in this period.
  - [ ] `pay_waiting` **Withdrawals waiting** (COUNT, lower is better, live): Withdrawals not paid or rejected right now: waiting for a decision, on their way, or failed at the bank.
  - [ ] `pay_due` **Past their payout date** (COUNT, lower is better, live): Withdrawals still waiting right now although the payout date they were given has come.
  - [ ] `pay_failures` **Payouts that failed** (COUNT, lower is better): Withdrawal and Send Money payouts Razorpay could not complete in this period. Each try that failed counts.
  - [ ] `pay_success_rate` **Payout success rate** (PERCENT): Withdrawal and Send Money payouts that reached the bank, out of the tries Razorpay finished in this period.
  - [ ] `pay_sent_amount` **Sent by hand** (CURRENCY): Money Finance sent with Send Money that was paid in this period. Salaries are left out.
  - **Dropped** (Duncit-only: pod payout releases to hosts, venues and club admins): `pay_release_days` **Days to review a payout**.
  - **Dropped** (Duncit-only: pod payout releases): `pay_releases_waiting` **Payouts to review**.
- Trends (3):
  - [ ] `pay_withdrawals` **Withdrawals** (COUNT; series `pay_requested` (Withdrawals requested), `pay_paid` (Withdrawals paid), `pay_rejected` (Rejected)): Withdrawals asked for, paid and rejected in each step.
  - [ ] `pay_money_out` **Money out** (CURRENCY; series `pay_paid_amount` (Amount paid), `pay_sent_amount` (Sent by hand)): Money paid to partners and money sent with Send Money in each step. Salaries are left out.
  - **Dropped** (Duncit-only: pod payout releases): `pay_releases` **Pod payouts**.
- Breakdowns (6):
  - [ ] `pay_by_decision` **Decisions on withdrawals requested** (COUNT): slices `PENDING` Waiting for Finance, `APPROVED` Approved, `PARTIALLY_APPROVED` Partly approved, `REJECTED` Rejected.
  - [ ] `pay_by_payment` **Payment of withdrawals requested** (COUNT): slices `PROCESSING` On its way, `PAID` Paid, `FAILED` Failed.
  - **Dropped** (Duncit-only: Duncit partner roles (host, venue owner, brand, club admin)): `pay_by_role` **Money paid by kind of partner**.
  - **Dropped** (Duncit-only: pod payout releases): `pay_release_status` **Pod payouts requested, by status**.
  - **Dropped** (Duncit-only: pod payout releases): `pay_release_kinds` **Pod payouts waiting, by who is paid**.
  - [ ] `pay_send_categories` **Sent by hand, by reason** (CURRENCY): slices `REFUND` Refund, `REIMBURSEMENT` Reimbursement, `ADJUSTMENT` Adjustment, `OTHER` Other.
- Leaderboard (1):
  - **Dropped** (Duncit-only: pods): `pay_top_pods` **Pods that paid out the most**.
- [ ] Series labels: `pay_rejected` Rejected, `pay_releases_raised` Requested, `pay_releases_approved` Approved, `pay_releases_rejected` Rejected.
- [ ] Leaderboard column labels: `pay_col_released` Approved, `pay_col_payouts` Payouts, `pay_col_requested` Requested, `pay_col_cut` Taken off.

### Expenses (`/finance/expenses`)

- KPI tiles (12):
  - [ ] `exp_company` **Duncit expenses** (CURRENCY, lower is better): Expenses in the company ledger dated in this period, before any refund. Pod expenses and employee claims are counted apart. **Generic:** company expenses (finance `expenses`).
  - [ ] `exp_refunds` **Refunds received** (CURRENCY): Money that came back on the Duncit expenses dated in this period.
  - [ ] `exp_compensated` **Compensated** (CURRENCY): Compensation recorded on the Duncit expenses dated in this period.
  - [ ] `exp_owed` **Compensation owed** (CURRENCY, lower is better, live): What is still to be compensated on every Duncit expense right now. Rejected expenses are left out.
  - **Dropped** (Duncit-only: pod expenses): `exp_pods` **Pod expenses**.
  - **Dropped** (Duncit-only: pod expenses): `exp_pod_average` **Average per pod**.
  - [ ] `exp_missing_bills` **Pod expenses without a bill** (COUNT, lower is better): Pod expenses dated in this period that have no bill or invoice uploaded. **Generic:** any expense without a bill or invoice, not pod expenses.
  - [ ] `exp_claims` **Claims filed** (COUNT, lower is better): Employee expense claims filed in this period.
  - [ ] `exp_claim_amount` **Amount claimed** (CURRENCY, lower is better): What employees claimed back in this period.
  - [ ] `exp_claim_approved` **Amount approved** (CURRENCY, lower is better): Money on the employee claims Finance approved in this period, whenever they were filed. It is paid out through the company ledger.
  - [ ] `exp_claims_waiting` **Claims to decide** (COUNT, lower is better, live): Employee claims waiting for Finance right now.
  - [ ] `exp_claim_days` **Days to decide a claim** (DAYS, lower is better): Average days from a claim being filed to Finance deciding on it, for decisions made in this period.
- Trends (3):
  - [ ] `exp_spend` **Spending** (CURRENCY; series `exp_company` (Duncit expenses), `exp_pods` (Pod expenses)): Duncit expenses and pod expenses in each step, on the date the money was spent. **Generic:** company expenses only; no pod series.
  - [ ] `exp_claim_money` **Claimed and approved** (CURRENCY; series `exp_claim_amount` (Amount claimed), `exp_claim_approved` (Amount approved)): Money employees claimed and money Finance approved in each step.
  - [ ] `exp_claim_flow` **Claims** (COUNT; series `exp_claims` (Claims filed), `exp_claims_approved` (Approved), `exp_claims_rejected` (Rejected)): Employee claims filed, approved and rejected in each step.
- Breakdowns (6):
  - [ ] `exp_by_relation` **Duncit expenses by what they were for** (COUNT): slices named by the data. **Generic:** company expenses by what they were for.
  - [ ] `exp_by_method` **Duncit expenses by payment method** (COUNT): slices named by the data. **Generic:** company expenses.
  - [ ] `exp_compensation` **Duncit expenses by compensation** (CURRENCY, ordered): slices `PENDING` Not compensated yet, `PARTIAL` Partly compensated, `FULL` Fully compensated, `REJECTED` Rejected. **Generic:** company expenses.
  - **Dropped** (Duncit-only: pod expenses): `exp_pod_categories` **Pod expenses by category**.
  - **Dropped** (Duncit-only: pod expenses): `exp_pod_cities` **Pod expenses by city**.
  - [ ] `exp_claim_categories` **Amount claimed by category** (CURRENCY): slices `TRAVEL` Travel, `FUEL` Fuel, `MEALS` Meals, `ACCOMMODATION` Accommodation, `OFFICE_SUPPLIES` Office supplies, `SOFTWARE` Software, `INTERNET` Internet, `PHONE` Phone, `TRAINING` Training, `CLIENT_ENTERTAINMENT` Client entertainment, `MEDICAL` Medical, `OTHER` Other.
- Leaderboard (1):
  - [ ] `exp_top_categories` **Duncit expenses by category**: name column "Category". The ten categories the company ledger spent the most on in this period. Empty text: "Nothing to show for this period yet." **Generic:** company expenses.
- [ ] Series labels: `exp_claims_approved` Approved, `exp_claims_rejected` Rejected.
- [ ] Leaderboard column labels: `exp_col_amount` Spent, `exp_col_share` Share of spending, `exp_col_count` Expenses, `exp_col_average` Average, `exp_col_refunds` Refunds received.

### Payment Health (`/finance/payment-health`)

- KPI tiles (12):
  - [ ] `pmt_started` **Checkouts started** (COUNT): Online checkouts started in this period. Cash on delivery is left out.
  - [ ] `pmt_completion_rate` **Checkouts paid** (PERCENT): Share of the checkouts started in this period that were paid, payments refunded since included. Checkouts left unfinished count against it.
  - [ ] `pmt_unbooked` **Paid but not booked** (COUNT, lower is better): Checkouts from this period where the money was taken and the booking could not be made, refunded since or not. **Generic:** paid but not fulfilled (order or booking never made).
  - [ ] `pmt_failed_cases` **Failed payment cases** (COUNT, lower is better): Cases opened in this period for payments that did not end in a booking.
  - [ ] `pmt_open_cases` **Cases open** (COUNT, lower is better, live): Failed payment cases nobody has closed right now.
  - [ ] `pmt_resolve_days` **Days to close a case** (DAYS, lower is better): Average days from a case being opened to it being refunded, booked, rejected or marked not refundable, for cases closed in this period.
  - [ ] `pmt_webhook_errors` **Webhook errors** (COUNT, lower is better): Razorpay deliveries received in this period that could not be handled.
  - [ ] `pmt_refunds` **Gateway refunds** (COUNT, lower is better): Refunds of pod payments recorded in this period to go back through Razorpay. **Generic:** every gateway refund, not pod payments only.
  - [ ] `pmt_refund_amount` **Gateway refund money** (CURRENCY, lower is better): Money on the gateway refunds recorded in this period, confirmed or still to be.
  - [ ] `pmt_refund_time` **Time to refund** (DURATION, lower is better): Middle wait from a gateway refund being recorded to Razorpay confirming it, for refunds confirmed in this period.
  - [ ] `pmt_refunds_pending` **Refunds not confirmed** (COUNT, lower is better, live): Gateway refunds Razorpay has not confirmed right now, the ones that failed included.
  - **Dropped** (Duncit-only: pod seat backouts): `pmt_backouts_due` **Backout refunds due**.
- Trends (3):
  - [ ] `pmt_checkouts` **Checkouts** (COUNT; series `pmt_started` (Checkouts started), `pmt_captured` (Paid), `pmt_unfinished` (Left unfinished)): Checkouts started, paid and left unfinished, by the step they started in.
  - [ ] `pmt_trouble` **What went wrong** (COUNT; series `pmt_failed_cases` (Failed payment cases), `pmt_unbooked` (Paid but not booked), `pmt_refunds` (Gateway refunds)): Failed payment cases opened, payments taken with no booking, and gateway refunds recorded in each step. **Generic:** "no booking" becomes "not fulfilled".
  - [ ] `pmt_webhooks` **Razorpay webhooks** (COUNT; series `pmt_webhooks_received` (Received), `pmt_webhook_errors` (Webhook errors)): Deliveries received in each step, and the ones that could not be handled.
- Breakdowns (6):
  - [ ] `pmt_by_outcome` **How checkouts ended** (COUNT, ordered): slices `SUCCESS` Paid, `REFUNDED` Paid and refunded, `FAILED` Failed, `PENDING` Left unfinished, `UNBOOKED` Paid, not booked, not refunded.
  - [ ] `pmt_failure_reasons` **Why payments failed** (COUNT): slices named by the data.
  - [ ] `pmt_case_results` **Failed payment cases by result** (COUNT, ordered): slices `OPEN` Open, `REFUNDED` Refunded, `NOT_REFUNDABLE` Not refundable, `REJECTED` Rejected, `BOOKED` Booked after all.
  - [ ] `pmt_refund_status` **Gateway refunds by status** (COUNT, ordered): slices `QUEUED` Waiting to be sent, `SENDING` Being sent, `PROCESSING` Accepted by Razorpay, `SUCCEEDED` Confirmed, `FAILED` Failed, to be retried, `RECONCILIATION_REQUIRED` Needs Finance.
  - [ ] `pmt_refund_sources` **Gateway refund money by cause** (CURRENCY): slices `POD_CANCELLATION` Pod cancelled, `FINANCE_REFUND` Refunded by Finance, `BACKOUT` Backout, `RENTAL` Rented item. **Generic:** the org's refund causes; the POD_CANCELLATION and BACKOUT slices are dropped.
  - **Dropped** (Duncit-only: pod seat backouts): `pmt_backout_status` **Backouts by status**.
- Leaderboard (1):
  - **Dropped** (Duncit-only: pods): `pmt_top_pods` **Pods with the most failed payments**.
- [ ] Series labels: `pmt_captured` Paid, `pmt_unfinished` Left unfinished, `pmt_webhooks_received` Received.
- [ ] Leaderboard column labels: `pmt_col_cases` Cases, `pmt_col_open` Still open, `pmt_col_attempts` Failed tries, `pmt_col_amount` Money involved.

### Server

- [ ] Money is in the finance settings' currency. GST (tax) is counted apart and is never revenue.
- [ ] A refund counts on the day it was returned. "Collected" includes payments refunded since.

### MCP

- Duncit: `analytics_entity_analytics` (REVENUE, PAYOUTS, EXPENSES, PAYMENT_HEALTH).
- [ ] dashapp: `analytics_dashboard` with each area.

### dashapp today

Status: **shallow**.

- `platform/portals/analytics/web/src/Dashboards.tsx` `Revenue` and `boards.rs` `revenue()` read the analytics `revenue` module: collected, net, refund rate, success rate, average payment, and payments per day.
- `portal.json` KPIs `collected` and `payment-success`, and widgets `payments-per-day` and `revenue-by-method`.
- Gaps:
  - [ ] Every Payouts, Expenses and Payment Health tile, trend, breakdown and leaderboard listed above.
  - [ ] Revenue's refunds count, refunded amount, commission, GST, paying members, payouts approved and waiting, the three trends, the breakdowns by city, category and purpose, and the top-items leaderboard.
  - [ ] Finance events for payouts, withdrawals, transfers, expenses, failed payments and refunds reaching analytics (`portal.json` reactions or `on_event`).

---

## Group 6: growth-dashboards — Growth funnel, Marketing, Contacts, Communications, Email validations, Campaigns, Social, Content Studio and Website forms

Routes:

- `/growth/funnel` (FUNNEL)
- `/growth/marketing` (MARKETING)
- `/growth/contacts` (CONTACTS)
- `/growth/communications` (COMMUNICATIONS)
- `/growth/email-validations` (EMAIL_VALIDATIONS)
- `/growth/campaigns` (CAMPAIGNS)
- `/growth/social` (SOCIAL)
- `/growth/content-studio` (CONTENT_STUDIO)
- `/growth/website-forms` (WEBSITE_FORMS)

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/` `funnel.ts`, `marketing.ts`, `contacts.ts`, `communications.ts`, `email-validations.ts`, `campaigns.ts`, `social.ts`, `content-studio.ts`, `website-forms.ts`
- `server/src/modules/platform/analytics/entity/` `funnel.*` (with `funnel.cohorts.ts`), `marketing.*`, `contacts.*` (with `contacts.members.ts`), `communications.*`, `emailValidations.*`, `campaigns.*`, `social.*` (with `social.inbox.ts`, `social.sections.ts`), `contentStudio.*`, `websiteForms.*`

Size: 0 own components. 9 dashboards and 9 copy files.

dashapp source:

- `marketing` portal: `campaigns`, `content`, `channels`, `posts`, `audiences`, `contacts`, `links`, `sequences`, `enrollments`, `inbox`, `media`, `banners`.
- `communications` portal: `messages`, `templates`, `otp-logs`, `calls`, `preference-changes`.
- `admin` portal: `email-validations`. `crm` portal: `email-checks`.
- `website` portal: `submissions`, `applications`, `subscribers`.
- analytics events: `sign_up`, `purchase`.

### Growth funnel (`/growth/funnel`)

- KPI tiles (7):
  - [ ] `fun_signups` **Sign-ups** (COUNT): Accounts created in this period — the people every other figure on this page follows.
  - [ ] `fun_return_rate` **Came back** (PERCENT): Share of this period's sign-ups the app saw signed in on at least two different days.
  - [ ] `fun_bookers` **Booked** (COUNT): This period's sign-ups who have booked at least one seat since joining. **Generic:** "booked" becomes the first purchase (`purchase` event).
  - [ ] `fun_first_booking_rate` **Sign-up to booking** (PERCENT): Share of this period's sign-ups who have booked at least once since joining. **Generic:** sign-up to first purchase.
  - [ ] `fun_repeat_rate` **Booked again** (PERCENT): Of the sign-ups who booked, the share who have booked a second time. **Generic:** second purchase.
  - [ ] `fun_signup_to_repeat` **Sign-up to repeat booking** (PERCENT): Share of this period's sign-ups who have booked twice or more. **Generic:** sign-up to repeat purchase.
  - [ ] `fun_days_to_first_booking` **Days to first booking** (DAYS, lower is better): On average, how many days passed between signing up and booking the first seat. **Generic:** days to first purchase.
- Trends (2):
  - [ ] `fun_cohort` **Sign-ups and bookers** (COUNT; series `fun_signups` (Sign-ups), `fun_bookers` (Booked)): Sign-ups in each step, beside how many of them have booked since. **Generic:** purchasers, not bookers.
  - [ ] `fun_conversion` **Conversion by sign-up date** (PERCENT; series `fun_return_rate` (Came back), `fun_first_booking_rate` (Sign-up to booking)): For each step's sign-ups, the share who came back and the share who booked. Recent steps have had less time. **Generic:** sign-up to first purchase.
- Breakdowns (3):
  - [ ] `fun_steps` **The funnel** (COUNT, ordered): slices `fun_signed_up` Signed up, `fun_came_back` Came back, `fun_booked_once` Booked once, `fun_booked_twice` Booked twice. **Generic:** booked once and twice become purchased once and twice.
  - [ ] `fun_days_to_book` **Time to first booking** (COUNT, ordered): slices `fun_same_day` Same day, `fun_1_2_days` 1–2 days, `fun_3_7_days` 3–7 days, `fun_8_30_days` 8–30 days, `fun_31_plus_days` Over 30 days. **Generic:** time to first purchase.
  - [ ] `fun_bookings_per_member` **Bookings per new member** (COUNT, ordered): slices `fun_bookings_0` None yet, `fun_bookings_1` 1 booking, `fun_bookings_2_4` 2–4 bookings, `fun_bookings_5_plus` 5 or more. **Generic:** purchases per new member.
- Leaderboard (1):
  - [ ] `fun_cohorts` **Weekly retention**: name column "Joined in week of". Each week's sign-ups and the share the app saw again 1, 2, 4 and 8 weeks later. A blank week has not happened yet. Empty text: "Nothing to show for this period yet." **Generic:** the booked column becomes purchased.
- [ ] Leaderboard column labels: `fun_cohort_size` Sign-ups, `fun_week_1` Week 1, `fun_week_2` Week 2, `fun_week_4` Week 4, `fun_week_8` Week 8, `fun_cohort_booked` Booked.

### Marketing (`/growth/marketing`)

- KPI tiles (12):
  - [ ] `mkt_links_created` **Links created** (COUNT): Short links created in the period, including the ones created when members shared something.
  - [ ] `mkt_clicks` **Link clicks** (COUNT): Clicks on short links in the period.
  - [ ] `mkt_signups` **Sign-ups from links** (COUNT): Clicks in the period whose visitor went on to create an account.
  - [ ] `mkt_signup_rate` **Sign-up rate** (PERCENT): Share of the period's link clicks that led to a new account.
  - [ ] `mkt_bookings` **Payments from links** (COUNT): Payments made in the period that were credited to a link the buyer clicked in the 30 days before paying. **Generic:** payments from links (finance payments carrying the link).
  - [ ] `mkt_link_revenue` **Money from links** (CURRENCY): The value of the payments made in the period that were credited to a link.
  - [ ] `mkt_coupons_redeemed` **Coupons redeemed** (COUNT): Paid checkouts in the period that used a coupon code, refunded ones included.
  - [ ] `mkt_discount_given` **Coupon discount** (CURRENCY, lower is better): Money taken off those checkouts by their coupon codes.
  - [ ] `mkt_waitlist_joins` **Waitlist sign-ups** (COUNT): Members who asked, in the period, to be told when a city launches. **Generic:** only for orgs that run a launch waitlist per place.
  - [ ] `mkt_cities_launched` **Cities launched** (COUNT, live): Active cities that are open on Duncit right now. **Generic:** places the org has opened (admin `locations`).
  - [ ] `mkt_cities_waiting` **Cities waiting** (COUNT, live): Active cities that still show their subscribe-for-launch page right now. **Generic:** places with a launch waitlist.
  - [ ] `mkt_campaigns_sent` **Email campaigns sent** (COUNT): Marketing email campaigns that finished sending in the period.
- Trends (3):
  - [ ] `mkt_traffic` **Link traffic** (COUNT; series `mkt_clicks` (Link clicks), `mkt_signups` (Sign-ups from links)): Link clicks, and the clicks that led to a new account, in each interval.
  - [ ] `mkt_results` **What marketing brought in** (COUNT; series `mkt_bookings` (Payments from links), `mkt_coupons_redeemed` (Coupons redeemed), `mkt_waitlist_joins` (Waitlist sign-ups)): Payments credited to links, coupons redeemed and waitlist sign-ups in each interval.
  - [ ] `mkt_money` **Link money and coupon cost** (CURRENCY; series `mkt_link_revenue` (Money from links), `mkt_discount_given` (Coupon discount)): Money from payments credited to links, against the discount coupon codes gave away, in each interval.
- Breakdowns (6):
  - [ ] `mkt_clicks_by_source` **Clicks by source** (COUNT): slices named by the data.
  - [ ] `mkt_clicks_by_medium` **Clicks by medium** (COUNT): slices named by the data.
  - [ ] `mkt_click_funnel` **How far clicks got** (COUNT, ordered): slices `CLICKED` Clicked, `LANDED` Landed, `SIGNED_UP` Signed up, `SURVEY_DONE` Finished the survey, `VIEWED_POD` Viewed a pod, `CHECKOUT_STARTED` Started checkout, `PAID` Paid. **Generic:** the VIEWED_POD step becomes "viewed a product".
  - [ ] `mkt_coupons_by_code` **Redemptions by coupon** (COUNT): slices named by the data.
  - [ ] `mkt_waitlist_by_city` **Waitlist by city** (COUNT): slices named by the data. **Generic:** waitlist per place.
  - [ ] `mkt_waitlist_progress` **Progress to the launch goal** (PERCENT, all time): slices named by the data. **Generic:** launch goal per place.
- Leaderboard (1):
  - [ ] `mkt_top_links` **Top links**: name column "Link". The ten most-clicked links in the period, with the sign-ups, payments and money those clicks went on to bring in. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `mkt_clicks` Clicks, `mkt_signups` Sign-ups, `mkt_paid_clicks` Clicks that paid, `mkt_earned` Earned.

### Contacts (`/growth/contacts`)

Page note: counts only. Phone-book names and numbers are never shown. Members who declined analytics are counted but not named. Readers add MARKETING_MANAGER.

**Generic:** dashapp has no member phone-book sync or member invites yet. Every tile needs a contacts-sync and invite feature in the org's member app, reported by events. Until then, this dashboard has nothing to read.

- KPI tiles (12):
  - [ ] `ctc_syncing_members` **Members who synced** (COUNT, live): Members with a contacts sync on file right now.
  - [ ] `ctc_synced_contacts` **Synced contacts** (COUNT, live): Phone-book entries across every member’s latest sync, right now.
  - [ ] `ctc_matched_contacts` **Contacts already on Duncit** (COUNT, live): Synced contacts that matched an existing Duncit account, right now. **Generic:** contacts that already have an account in the org's app.
  - [ ] `ctc_match_rate` **Match rate** (PERCENT): The share of synced contacts that were already on Duncit.
  - [ ] `ctc_recent_syncs` **Members who synced in the period** (COUNT, live): Members whose most recent sync landed in this period. A later sync replaces an earlier one, so there is no comparison.
  - [ ] `ctc_new_connections` **New connections found** (COUNT): Contacts found on Duncit for the first time in this period.
  - [ ] `ctc_invites_sent` **Invites sent** (COUNT): WhatsApp invites members sent to contacts in this period that went out.
  - [ ] `ctc_invites_failed` **Invites failed** (COUNT, lower is better): WhatsApp invites tried in this period that failed to send.
  - [ ] `ctc_inviters` **Members who invited** (COUNT): Different members who had at least one invite go out in this period.
  - [ ] `ctc_invites_joined` **Invited and joined** (COUNT): Numbers first invited in this period that have since signed up on Duncit.
  - [ ] `ctc_invite_conversion` **Invite conversion** (PERCENT): Invited numbers that signed up, as a share of the invites that went out.
  - [ ] `ctc_invite_cost` **Invite cost** (CURRENCY, lower is better): What the invites that went out in this period cost, at the WhatsApp rate frozen on each message.
- Trends (2):
  - [ ] `ctc_syncs` **Syncs and connections** (COUNT; series `ctc_recent_syncs` (Members who synced in the period), `ctc_new_connections` (New connections found)): Members whose latest sync landed in each step, and contacts found on Duncit for the first time.
  - [ ] `ctc_invites` **Invites** (COUNT; series `ctc_invites_sent` (Invites sent), `ctc_invites_failed` (Invites failed), `ctc_invites_joined` (Invited and joined)): Invites that went out and failed in each step, and invited people who signed up, by sign-up day.
- Breakdowns (3):
  - [ ] `ctc_invite_outcomes` **Invites by result** (COUNT): slices `SENT` Sent, `FAILED` Failed, `SKIPPED` Skipped.
  - [ ] `ctc_phone_book_size` **Members by phone-book size** (COUNT): slices `book_0` Empty, `book_1_49` 1–49 contacts, `book_50_199` 50–199 contacts, `book_200_499` 200–499 contacts, `book_500_999` 500–999 contacts, `book_1000_plus` 1,000+ contacts.
  - [ ] `ctc_found_per_member` **Members by contacts already on Duncit** (COUNT): slices `found_0` None, `found_1_4` 1–4, `found_5_19` 5–19, `found_20_49` 20–49, `found_50_plus` 50+. **Generic:** contacts that already have an account in the org's app.
- Leaderboard (1):
  - [ ] `ctc_top_members` **Members who synced or invited**: name column "Member". Up to 25 members who sent the most invites or synced the biggest phone books in this period. Members who declined analytics are not listed. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `ctc_invites_sent` Invites sent, `ctc_invites_joined` Joined, `ctc_synced_contacts` Contacts synced, `ctc_matched_contacts` Already on Duncit, `ctc_days_since_sync` Days since last sync.

### Communications (`/growth/communications`)

Readers add COMMUNICATIONS_MANAGER.

- KPI tiles (12):
  - [ ] `com_emails_sent` **Emails sent** (COUNT): Emails the provider accepted in the period.
  - [ ] `com_emails_failed` **Emails failed** (COUNT, lower is better): Emails tried in the period that failed: no recipient, no provider, a refusal or a template error.
  - [ ] `com_emails_skipped` **Emails skipped** (COUNT, lower is better): Emails deliberately not sent in the period, such as a switched-off template or a blocked address.
  - [ ] `com_email_delivery_rate` **Email success rate** (PERCENT): Share of the emails tried in the period that the provider accepted. Skipped emails are left out.
  - [ ] `com_whatsapp_sent` **WhatsApp messages sent** (COUNT): Automatic and campaign WhatsApp messages that went out in the period.
  - [ ] `com_whatsapp_failed` **WhatsApp messages failed** (COUNT, lower is better): WhatsApp messages tried in the period that were refused or failed.
  - [ ] `com_whatsapp_cost` **WhatsApp cost** (CURRENCY, lower is better): What the WhatsApp messages sent in the period cost, at the rate fixed on each when it was sent.
  - [ ] `com_whatsapp_delivery_rate` **WhatsApp success rate** (PERCENT): Share of the WhatsApp messages tried in the period that went out. Skipped messages are left out.
  - [ ] `com_notifications` **Notifications** (COUNT): In-app notifications created in the period, whether sent by staff or by the platform.
  - [ ] `com_push_delivered` **Pushes delivered** (COUNT): Push messages delivered to devices for the notifications created in the period.
  - [ ] `com_push_failed` **Pushes failed** (COUNT, lower is better): Push messages for the period's notifications that could not be delivered.
  - [ ] `com_crm_outreach` **CRM emails and calls** (COUNT): Emails and calls staff made to leads from the CRM in the period. Calls leads made to us and campaign emails are not counted.
- Trends (3):
  - [ ] `com_emails` **Emails** (COUNT; series built by a helper in the server file): Emails sent, failed and skipped in each interval.
  - [ ] `com_whatsapp` **WhatsApp messages** (COUNT; series built by a helper in the server file): Automatic and campaign WhatsApp messages sent, failed and skipped in each interval.
  - [ ] `com_notifications` **Notifications and pushes** (COUNT; series `com_notifications` (Notifications), `com_push_delivered` (Pushes delivered), `com_push_failed` (Pushes failed)): Notifications created, and the pushes delivered and failed for them, in each interval.
- Breakdowns (5):
  - [ ] `com_emails_by_category` **Emails sent by category** (COUNT): slices `transactional` Transactional, `authentication` Sign-in and security, `marketing` Marketing, `service` Service, `notification` Notification, `support` Support, `billing` Billing, `legal` Legal, `internal` Internal.
  - [ ] `com_emails_by_source` **Emails sent by source** (COUNT): slices `SERVER` Server, `NATIVE` App, `MWEB` Mobile web, `WEBSITE` Website, `PORTAL` Portals, `CRM` CRM, `TEST` Test sends.
  - [ ] `com_whatsapp_by_category` **WhatsApp messages by category** (COUNT): slices `MARKETING` Marketing, `UTILITY` Utility, `AUTHENTICATION` Authentication, `SERVICE` Service.
  - [ ] `com_whatsapp_by_campaign` **WhatsApp messages by campaign** (COUNT): slices named by the data.
  - [ ] `com_notifications_by_scope` **Notifications by audience** (COUNT): slices `GLOBAL` Everyone, `LOCATION` A city, `ZONE` A zone, `USER` Chosen people, `AUDIENCE_LIST` An audience list. **Generic:** LOCATION and ZONE become the org's places.
- Leaderboard (1):
  - [ ] `com_top_templates` **Busiest email templates**: name column "Template". The ten templates that tried to send the most email in the period, and how those sends went. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `com_whatsapp_skipped` Skipped.
- [ ] Leaderboard column labels: `com_emails_sent` Sent, `com_emails_failed` Failed, `com_emails_skipped` Skipped, `com_email_delivery_rate` Success rate, `com_send_time` Send time.

### Email validations (`/growth/email-validations`)

- KPI tiles (8):
  - [ ] `ev_validations` **Validations** (COUNT): Email checks run in this period, from every console, re-runs included.
  - [ ] `ev_unique_emails` **Addresses checked** (COUNT): Different email addresses validated in this period. One address checked several times counts once.
  - [ ] `ev_valid_rate` **Valid rate** (PERCENT): Share of this period’s checks whose final status was Valid.
  - [ ] `ev_valid` **Valid** (COUNT): Checks where the mail server confirmed the mailbox exists.
  - [ ] `ev_risky` **Risky** (COUNT, lower is better): Checks that could deliver but are doubtful (catch-all, disposable, role or full inbox) or that the mail server would not confirm.
  - [ ] `ev_invalid` **Invalid** (COUNT, lower is better): Checks of malformed addresses, domains with no mail server, or mailboxes that do not exist.
  - [ ] `ev_revalidations` **Re-validations** (COUNT): Checks run again from Admin > Email Validations. The earlier result is kept.
  - [ ] `ev_typos` **Likely typos** (COUNT, lower is better): Checks where the address looked like a typo and a correction was suggested, such as gmial.com for gmail.com.
- Trends (2):
  - [ ] `ev_verdicts` **Results over time** (COUNT; series `ev_valid` (Valid), `ev_risky` (Risky), `ev_invalid` (Invalid)): Valid, risky and invalid results by day.
  - [ ] `ev_activity` **Validation activity** (COUNT; series `ev_validations` (Validations), `ev_revalidations` (Re-validations)): Checks run, and how many of them were re-runs, by day.
- Breakdowns (4):
  - [ ] `ev_by_verdict` **Results** (COUNT, ordered): slices `VALID` Valid, `RISKY` Risky, `INVALID` Invalid.
  - [ ] `ev_by_portal` **Checks by console** (COUNT): slices named by the data.
  - [ ] `ev_failed_checks` **Checks that failed** (COUNT, ordered): slices `SYNTAX` Address format, `MAIL_SERVER` Mail server (MX), `SMTP_CONNECTION` Server reachable, `MAILBOX_EXISTS` Mailbox exists, `MAILBOX_ENABLED` Mailbox enabled, `INBOX_HAS_SPACE` Inbox has space, `NOT_CATCH_ALL` Not catch-all, `NOT_DISPOSABLE` Not disposable, `NOT_ROLE_ACCOUNT` Not a role address.
  - [ ] `ev_by_source` **How checks were run** (COUNT): slices `SINGLE` One address, `BULK` Bulk upload, `REVALIDATE` Re-validation.
- Leaderboard (1):
  - [ ] `ev_top_portals` **Consoles that validate the most**: name column "Console". Each console’s checks in this period and how they turned out. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `ev_validations` Checks, `ev_valid` Valid, `ev_risky` Risky, `ev_invalid` Invalid, `ev_valid_rate` Valid rate.

### Campaigns (`/growth/campaigns`)

- KPI tiles (12):
  - [ ] `cmp_campaigns` **Campaigns** (COUNT): Campaigns of every channel that started in the period. Drafts, scheduled and cancelled ones are left out.
  - [ ] `cmp_sent` **Messages sent** (COUNT): People the period’s email, WhatsApp and app campaigns were sent to.
  - [ ] `cmp_delivered` **Messages delivered** (COUNT): Messages of those campaigns that got to the person. For email, the mail server taking it is all that is known.
  - [ ] `cmp_delivery_rate` **Delivery rate** (PERCENT): Share of the messages sent that were delivered.
  - [ ] `cmp_open_rate` **Open rate** (PERCENT): Share of the messages delivered that were opened, read or seen. Opens by a mail server are not counted.
  - [ ] `cmp_click_rate` **Click rate** (PERCENT): Share of the messages delivered whose link somebody followed.
  - [ ] `cmp_failed` **Messages failed** (COUNT, lower is better): Messages of the period’s campaigns that could not be sent.
  - [ ] `cmp_unsubscribed` **Unsubscribed** (COUNT, lower is better): People who asked for no more marketing messages from one of the period’s email or WhatsApp campaigns. App campaigns have nothing to leave.
  - [ ] `cmp_posts` **Posts published** (COUNT): Posts of the period’s social campaigns that are out, once for each account.
  - [ ] `cmp_post_reach` **Reached by posts** (COUNT): People the networks say those posts reached, or their views where a network gives no reach. A network that reports neither adds nothing.
  - [ ] `cmp_conversions` **Conversions** (COUNT): Sign-ups, bookings and payments that followed a click on one of the period’s campaigns.
  - [ ] `cmp_revenue` **Revenue** (CURRENCY): Money from those bookings and payments.
- Trends (3):
  - [ ] `cmp_messages` **Messages sent** (COUNT; series `cmp_sent` (Messages sent), `cmp_delivered` (Messages delivered), `cmp_failed` (Messages failed)): Messages sent, delivered and failed, on the day their campaign started.
  - [ ] `cmp_engagement` **Opens and clicks** (COUNT; series `cmp_opened` (Opens), `cmp_clicked` (Clicks)): What people did with the period’s messages, on the day they did it. Every open and click counts, so one person can count more than once.
  - [ ] `cmp_launches` **Campaigns and posts** (COUNT; series `cmp_campaigns` (Campaigns), `cmp_posts` (Posts published)): Campaigns that started in each interval, and the posts of the social ones.
- Breakdowns (6):
  - [ ] `cmp_by_channel` **Campaigns by channel** (COUNT): slices `EMAIL` Email, `WHATSAPP` WhatsApp, `NOTIFICATION` Notification, `POPUP` App popup, `STATUS` Status, `INSTAGRAM` Instagram, `FACEBOOK` Facebook, `THREADS` Threads, `YOUTUBE` YouTube, `LINKEDIN` LinkedIn, `X` X.
  - [ ] `cmp_by_status` **All campaigns by status** (COUNT, all time, ordered): slices `DRAFT` Draft, `SCHEDULED` Scheduled, `SENDING` Going out, `PAUSED` Paused, `SENT` Sent, `PARTIAL` Partly sent, `FAILED` Failed, `CANCELLED` Cancelled, `LIVE` Live, `ENDED` Ended.
  - [ ] `cmp_sent_by_channel` **Messages sent by channel** (COUNT): slices `EMAIL` Email, `WHATSAPP` WhatsApp, `NOTIFICATION` Notification, `POPUP` App popup, `STATUS` Status.
  - [ ] `cmp_open_rate_by_channel` **Open rate by channel** (PERCENT): slices `EMAIL` Email, `WHATSAPP` WhatsApp, `NOTIFICATION` Notification, `POPUP` App popup, `STATUS` Status.
  - [ ] `cmp_reach_by_network` **Reach of posts by network** (COUNT): slices `INSTAGRAM` Instagram, `FACEBOOK` Facebook, `THREADS` Threads, `YOUTUBE` YouTube, `LINKEDIN` LinkedIn, `X` X.
  - [ ] `cmp_left_out` **Why people were left out** (COUNT): slices `NO_EMAIL` No email address, `INVALID_EMAIL` Email address does not work, `NO_NUMBER` No phone or WhatsApp number, `INVALID_NUMBER` Number cannot be dialled, `NOT_ON_WHATSAPP` Not on WhatsApp, `NO_NAME` No name on record, `MISSING_VARIABLE` A variable would be empty, `DUPLICATE` Same person twice, `OPTED_OUT` Opted out, `DO_NOT_CAMPAIGN` Flagged in the CRM, `WEEKLY_CAP` Weekly limit reached, `RECENTLY_MESSAGED` Emailed recently, `EARLIER_RUN` Reached by an earlier run, `NO_ACCOUNT` No Duncit account, `ACCOUNT_INACTIVE` Account not active, `NO_DEVICE` None of the chosen devices, `EXCLUDED` In a list left out, `REMOVED` Taken out by hand, `CANCELLED` Cancelled before their turn.
- Leaderboard (1):
  - [ ] `cmp_top_campaigns` **Top campaigns**: name column "Campaign". The ten campaigns of the period that led to the most, then got the most clicks and opens. A post is delivered to nobody, and its opens are the people it reached. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `cmp_opened` Opens, `cmp_clicked` Clicks.
- [ ] Leaderboard column labels: `cmp_delivered` Delivered, `cmp_opened` Opened or reached, `cmp_clicked` Clicked, `cmp_conversions` Conversions, `cmp_revenue` Revenue.

### Social (`/growth/social`)

- KPI tiles (12):
  - [ ] `soc_connected` **Connected accounts** (COUNT, live): Social accounts connected and working right now.
  - [ ] `soc_attention` **Accounts that need attention** (COUNT, lower is better, live): Accounts right now that have expired, gave an error or failed their daily check.
  - [ ] `soc_followers` **Followers** (COUNT, live): Followers of every account right now, as the networks last reported them.
  - [ ] `soc_follower_growth` **Follower growth** (COUNT): Followers gained, less the ones lost, between the first and the last reading of the period. An account first read in the period counts from its first reading.
  - [ ] `soc_published` **Posts published** (COUNT): Posts written in Duncit that went out in the period, even to only some of their accounts.
  - [ ] `soc_engagement` **Engagement** (COUNT): Likes, comments and shares on every post that went out in the period on the accounts connected now, wherever it was written.
  - [ ] `soc_deleted_posts` **Posts taken down** (COUNT, lower is better): Posts of social campaigns noticed in the period to be gone from their network. No network says who took a post down.
  - [ ] `soc_messages` **Messages received** (COUNT): Direct messages people sent in the period.
  - [ ] `soc_reply_time` **Time to reply** (DURATION, lower is better): Median time from a person’s last message to the next reply in the same chat, when both came in the period. Automatic replies count, and messages nobody has answered do not.
  - [ ] `soc_unread_chats` **Unread chats** (COUNT, lower is better, live): Chats right now with a message nobody has read.
  - [ ] `soc_comments` **Comments received** (COUNT): Comments left in the period on the posts of the accounts connected now.
  - [ ] `soc_auto_replies` **Automatic replies** (COUNT): Replies that went out by themselves in the period, in chats and on comments of the accounts connected now.
- Trends (3):
  - [ ] `soc_audience` **Followers over time** (COUNT; series `soc_followers` (Followers)): Followers at the end of each interval, from the last reading of every account. It is 0 until an account was first read.
  - [ ] `soc_reactions` **Engagement and views** (COUNT; series `soc_engagement` (Engagement), `soc_views` (Views)): Engagement and views of the posts that went out in each interval. A network that reports no views adds none.
  - [ ] `soc_inbox` **Messages and comments** (COUNT; series `soc_messages` (Messages received), `soc_replies` (Replies sent), `soc_comments` (Comments received)): Direct messages received, replies sent and comments received in each interval.
- Breakdowns (6):
  - [ ] `soc_accounts_by_network` **Accounts by network** (COUNT, all time): slices `INSTAGRAM` Instagram, `FACEBOOK` Facebook, `THREADS` Threads, `YOUTUBE` YouTube, `LINKEDIN` LinkedIn, `X` X.
  - [ ] `soc_posts_by_status` **All posts by status** (COUNT, all time, ordered): slices `DRAFT` Draft, `PENDING_APPROVAL` Waiting for approval, `SCHEDULED` Scheduled, `PUBLISHING` Going out, `PUBLISHED` Published, `PARTIAL` Partly published, `FAILED` Failed.
  - [ ] `soc_post_insights` **What post insights say** (COUNT): slices `views` Views, `reach` Reach, `engagement` Engagement, `likes` Likes, `comments` Comments, `shares` Shares, `saves` Saves, `link_clicks` Link clicks, `post_clicks` Post clicks, `profile_visits` Profile visits, `follows` Follows, `video_views` Video views.
  - [ ] `soc_comment_status` **Comments by status** (COUNT): slices `OPEN` Open, `REPLIED` Replied, `DONE` Done, `SPAM` Spam.
  - [ ] `soc_comment_feeling` **Comments by feeling** (COUNT): slices `POSITIVE` Positive, `NEUTRAL` Neutral, `NEGATIVE` Negative.
  - [ ] `soc_post_quality` **Post quality scores** (COUNT): slices `quality_0` Under 40, `quality_40` 40 to 59, `quality_60` 60 to 79, `quality_80` 80 and over.
- Leaderboard (1):
  - [ ] `soc_top_accounts` **Top accounts**: name column "Account". The ten accounts whose posts of the period got the most engagement. Views are empty where the network reported none. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `soc_views` Views, `soc_replies` Replies sent.
- [ ] Leaderboard column labels: `soc_engagement` Engagement, `soc_posts` Posts, `soc_views` Views, `soc_followers` Followers, `soc_growth` Follower growth.

### Content Studio (`/growth/content-studio`)

- KPI tiles (12):
  - [ ] `cst_reels` **Reels made** (COUNT): Reels started in Reel Studio in the period.
  - [ ] `cst_reels_posted` **Reels posted** (COUNT): Different reels that went out on a social account in the period.
  - [ ] `cst_reel_views` **Reel views** (COUNT): Views the networks reported for those posts so far. A network that reports no views adds none.
  - [ ] `cst_exports` **Exports** (COUNT): Reel exports started in the period, in the browser or in the cloud.
  - [ ] `cst_export_success` **Export success rate** (PERCENT): Share of the period’s finished exports that gave a file. Cancelled ones and ones still going are left out.
  - [ ] `cst_export_time` **Time to export** (DURATION, lower is better): Median time from starting an export to its file being stored, for the period’s exports that gave one.
  - [ ] `cst_banners` **Pod banners made** (COUNT): Pod banners made in the period. Deleted ones are not counted. **Generic:** product or event banners, not pods.
  - [ ] `cst_media_added` **Images added** (COUNT): Images added to the Media Library in the period that are still in it.
  - [ ] `cst_promos` **Pod promotions published** (COUNT): Pod promotions whose post went out in the period. **Generic:** product promotions, not pods.
  - [ ] `cst_promo_bookings` **Bookings from promotions** (COUNT): Bookings by people who had followed the link of one of those promotions, as last read. **Generic:** purchases from promotions.
  - [ ] `cst_promo_revenue` **Money from promotions** (CURRENCY): Payments credited to the links of those promotions, as last read. **Generic:** money from promotions.
  - [ ] `cst_looks_scheduled` **Occasion looks scheduled** (COUNT, live): Occasion looks right now whose dates are switched on and not over yet. **Generic:** seasonal looks for the org's own calendar.
- Trends (3):
  - [ ] `cst_made` **What was made** (COUNT; series `cst_reels` (Reels made), `cst_banners` (Pod banners made), `cst_media_added` (Images added)): Reels and pod banners made, and Media Library images added, in each interval.
  - [ ] `cst_export_results` **Reel exports** (COUNT; series `cst_exports_ready` (Gave a file), `cst_exports_failed` (Failed)): Exports started in each interval that gave a file, and the ones that failed.
  - [ ] `cst_promotions` **Pod promotions** (COUNT; series `cst_promos` (Pod promotions published), `cst_promo_bookings` (Bookings from promotions)): Pod promotions published in each interval, and the bookings their links have brought in. **Generic:** product promotions.
- Breakdowns (6):
  - [ ] `cst_exports_by_status` **Exports by status** (COUNT, ordered): slices `QUEUED` Waiting, `RENDERING` Rendering, `UPLOADING` Uploading, `READY` Ready, `FAILED` Failed, `CANCELLED` Cancelled.
  - [ ] `cst_exports_by_engine` **Exports by where they ran** (COUNT): slices `BROWSER` Browser, `CLOUD` Cloud.
  - [ ] `cst_banners_by_size` **Pod banners by size** (COUNT): slices `PORTRAIT` Portrait, `SQUARE` Square, `STORY` Story, `LANDSCAPE` Landscape. **Generic:** banners by size.
  - [ ] `cst_media_by_kind` **Media Library by kind** (COUNT, all time): slices `LOGO` Logos, `BACKGROUND` Backgrounds, `PHOTO` Photos, `STICKER` Stickers, `VIDEO` Videos, `AUDIO` Sounds.
  - [ ] `cst_promos_by_status` **All pod promotions by status** (COUNT, all time, ordered): slices `PLANNED` Planned, `BANNER_READY` Banner ready, `SCHEDULED` Scheduled, `PUBLISHED` Published, `SKIPPED` Skipped, `FAILED` Failed, `CANCELLED` Cancelled. **Generic:** promotions by status.
  - [ ] `cst_looks_by_region` **Occasion looks by region** (COUNT, all time): slices `INDIAN` Indian festivals, `NATIONAL` National days, `WESTERN` Western festivals, `GLOBAL` Global days, `CUSTOM` Custom looks. **Generic:** the org's own occasion groups.
- Leaderboard (1):
  - [ ] `cst_top_reels` **Top reels**: name column "Reel". The ten most viewed reels posted in the period, over every account they went out on. A deleted reel is shown by its id. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `cst_exports_ready` Gave a file, `cst_exports_failed` Failed.
- [ ] Leaderboard column labels: `cst_reel_networks` Accounts, `cst_reel_views` Views, `cst_reel_engagement` Engagement.

### Website forms (`/growth/website-forms`)

- KPI tiles (10):
  - [ ] `web_forms` **Forms received** (COUNT): Newsletter sign-ups, contact messages and job applications received in the period.
  - [ ] `web_signups` **Newsletter sign-ups** (COUNT): Email addresses that joined the newsletter in the period. Somebody who comes back keeps the date they first joined.
  - [ ] `web_unsubscribes` **Newsletter unsubscribes** (COUNT, lower is better): People who left the newsletter in the period and have not come back.
  - [ ] `web_subscribers` **Subscribers** (COUNT, live): People on the newsletter right now.
  - [ ] `web_messages` **Contact messages** (COUNT): Messages sent through the contact form in the period.
  - [ ] `web_messages_open` **Messages open** (COUNT, lower is better, live): Contact messages right now that are new or in progress.
  - [ ] `web_closed_rate` **Messages dealt with** (PERCENT): Share of the period’s contact messages that are resolved or archived by now.
  - [ ] `web_ticket_rate` **Messages that reached Support** (PERCENT): Share of the period’s contact messages that became a Support ticket.
  - [ ] `web_applications` **Job applications** (COUNT): Applications sent from the careers page in the period.
  - [ ] `web_applications_new` **Applications not reviewed** (COUNT, lower is better, live): Job applications right now that are still new.
- Trends (2):
  - [ ] `web_received` **Forms received** (COUNT; series `web_messages` (Contact messages), `web_applications` (Job applications)): Newsletter sign-ups, contact messages and job applications received in each interval.
  - [ ] `web_list` **Newsletter joins and leaves** (COUNT; series `web_unsubscribes` (Newsletter unsubscribes)): People who joined the newsletter in each interval, and people who left it.
- Breakdowns (5):
  - [ ] `web_by_form` **Forms by kind** (COUNT): slices `SIGNUP` Newsletter sign-ups, `MESSAGE` Contact messages, `APPLICATION` Job applications.
  - [ ] `web_signups_by_source` **Sign-ups by source** (COUNT): slices `WEBSITE_FOOTER` Website footer, `WEBSITE_PAGE` Website page, `MWEB` Mobile website, `ADMIN` Added by staff, `OTHER` Other.
  - [ ] `web_messages_by_status` **Contact messages by status now** (COUNT, ordered): slices `NEW` New, `IN_PROGRESS` In progress, `RESOLVED` Resolved, `ARCHIVED` Archived.
  - [ ] `web_messages_by_ticket` **Contact messages with a ticket** (COUNT): slices `TICKET` Support ticket raised, `NO_TICKET` No ticket.
  - [ ] `web_applications_by_status` **Job applications by status now** (COUNT, ordered): slices `NEW` New, `SHORTLISTED` Shortlisted, `REJECTED` Rejected, `HIRED` Hired.
- Leaderboard (1):
  - [ ] `web_top_roles` **Top roles**: name column "Role". The ten roles most people applied for in the period, and where those applications stand now. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `web_applications` Applications, `web_shortlisted` Shortlisted, `web_hired` Hired, `web_rejected` Rejected.

### MCP

- Duncit: `analytics_entity_analytics` (one entity per dashboard).
- [ ] dashapp: `analytics_dashboard` with each area.

### dashapp today

Status: **shallow**.

- `platform/portals/analytics/web/src/Dashboards.tsx` `Growth` and `boards.rs` `growth()`/`members()`: sign-ups, return rate, first purchase and repeat purchase, read from `sign_up` and `purchase` events. That is part of FUNNEL.
- Gaps:
  - [ ] FUNNEL's days to first purchase, conversion by sign-up date, time-to-first-purchase bands, purchases per new member, and the weekly cohort leaderboard.
  - [ ] Every other growth dashboard listed above.
  - [ ] Events from the marketing, communications, website and admin portals reaching analytics.

---

## Group 7: support-team-dashboards — Support desk, Legal, Learnings, Trust & Safety, HR and Staff targets

Routes: `/support/desk` (SUPPORT), `/support/legal` (LEGAL), `/support/learnings` (LEARNINGS), `/support/trust-safety` (TRUST_SAFETY), `/team/hr` (HR), `/team/targets` (STAFF_TARGETS).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/` `support.ts`, `legal.ts`, `learnings.ts`, `trust-safety.ts`, `hr.ts`, `staff-targets.ts`
- `server/src/modules/platform/analytics/entity/` `support.*`, `legal.*`, `learnings.*`, `trustSafety.*` (with `trustSafety.sections.ts`), `hr.*`, `staffTargets.*`

Size: 0 own components. 6 dashboards and 6 copy files.

dashapp source:

- `support` portal: `tickets`, `ticket-replies`, `callbacks`, `chats`, `faqs`, `learnings`, `learning-topics`, `learning-activity`, `problems`.
- `legal` portal: `grievances`, `notices`, `acceptances`, `appeals`, `policies`, `compliance`.
- `tech` portal: `blocked-clients`, `deletion-requests`.
- `hr` portal: `employees`, `candidates`, `reviews`, `targets`, `leave`, `payroll-runs`.
- `employee` portal: `targets`, `leave-requests`, `expense-claims`.

### Support desk (`/support/desk`)

- KPI tiles (12):
  - [ ] `sup_tickets_opened` **Tickets opened** (COUNT, lower is better): Support tickets raised in this period from the app, the website or the support mailbox.
  - [ ] `sup_tickets_resolved` **Tickets resolved** (COUNT): Tickets marked resolved or closed in this period, whenever they were opened.
  - [ ] `sup_backlog` **Open tickets now** (COUNT, lower is better, live): Tickets that are open or waiting on the member right now, however old they are.
  - [ ] `sup_first_reply` **Time to first reply** (DURATION, lower is better): For tickets opened in this period, the median time until somebody at support first replied. Tickets nobody has answered yet are left out.
  - [ ] `sup_resolve_time` **Time to resolve** (DURATION, lower is better): For tickets resolved or closed in this period, the median time from being opened to being resolved.
  - [ ] `sup_reopened` **Tickets reopened** (COUNT, lower is better): Times a resolved ticket was reopened with the Reopen button in this period. A member's reply that reopens a ticket is not counted.
  - [ ] `sup_csat` **Support rating** (RATING): Average score out of 5 that members gave resolved tickets and chats in this period.
  - [ ] `sup_chats_started` **Chats started** (COUNT, lower is better): Chat with us conversations members started in this period.
  - [ ] `sup_chats_answered` **Chats taken by support** (COUNT): Chats started in this period that a person from support took over from the assistant.
  - [ ] `sup_callbacks` **Callback requests** (COUNT, lower is better): Requests for a call back that members made in this period.
  - **Dropped** (Duncit-only: pod SOS alerts): `sup_sos_alerts` **SOS alerts**.
  - [ ] `sup_problems_reported` **Problems reported** (COUNT, lower is better): Reports sent with Report a problem in this period, including ones that arrived by email.
- Trends (3):
  - [ ] `sup_tickets` **Tickets** (COUNT; series `sup_tickets_opened` (Tickets opened), `sup_tickets_resolved` (Tickets resolved), `sup_reopened` (Tickets reopened)): Tickets opened, resolved and reopened in each step.
  - [ ] `sup_response_times` **Response times** (DURATION; series `sup_first_reply` (Time to first reply), `sup_resolve_time` (Time to resolve)): Median time to the first reply for tickets opened in each step, and median time to resolve for tickets resolved in each step.
  - [ ] `sup_contacts` **Chats, callbacks and SOS alerts** (COUNT; series `sup_chats_started` (Chats started), `sup_callbacks` (Callback requests), `sup_sos_alerts` (SOS alerts)): Chats started, callback requests and SOS alerts in each step. **Generic:** chats and callbacks; the SOS series is dropped.
- Breakdowns (6):
  - [ ] `sup_by_category` **Tickets by topic** (COUNT): slices `GENERAL` General, `PAYMENT` Payment, `BOOKING` Booking, `SAFETY` Safety, `TECHNICAL` Technical, `OTHER` Other. **Generic:** the BOOKING slice becomes ORDER.
  - [ ] `sup_by_channel` **Tickets by where they came from** (COUNT): slices `APP` App, `WEBSITE` Website, `EMAIL` Email, `STORE` Pet store. **Generic:** the STORE (pet store) slice is dropped.
  - [ ] `sup_by_priority` **Tickets by priority** (COUNT): slices `HIGH` High, `MEDIUM` Medium, `LOW` Low.
  - [ ] `sup_by_status` **Where this period's tickets stand now** (COUNT): slices `OPEN` Open, `PENDING` Waiting on member, `RESOLVED` Resolved, `CLOSED` Closed.
  - [ ] `sup_problem_categories` **Reported problems by category** (COUNT): slices named by the data.
  - [ ] `sup_rating_stars` **Support ratings by stars** (COUNT): slices `1` 1 star, `2` 2 stars, `3` 3 stars, `4` 4 stars, `5` 5 stars.
- Leaderboard (1):
  - [ ] `sup_agents` **Support team**: name column "Team member". People at support ranked by the tickets, chats, callbacks and SOS alerts they handled in this period. Replies only break ties. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `sup_tickets_handled` Tickets replied to, `sup_replies` Replies, `sup_chats_handled` Chats taken, `sup_callbacks_made` Callbacks made, `sup_sos_resolved` SOS resolved.

### Legal (`/support/legal`)

- KPI tiles (12):
  - [ ] `leg_grievances_filed` **Grievances filed** (COUNT, lower is better): Grievances raised in this period from the app, the website, a portal or the grievance mailbox.
  - [ ] `leg_grievances_resolved` **Grievances resolved** (COUNT): Grievances marked resolved in this period, whenever they were filed. Rejected ones are not counted.
  - [ ] `leg_grievances_open` **Open grievances now** (COUNT, lower is better, live): Grievances that are received or in review right now, however old they are.
  - [ ] `leg_grievances_overdue` **Past the 15-day deadline** (COUNT, lower is better, live): Open grievances filed more than 15 days ago, the time the IT Rules, 2021 allow to dispose of a complaint.
  - [ ] `leg_grievance_days` **Days to close a grievance** (DAYS, lower is better): For grievances resolved or rejected in this period, the average number of days from being filed to being closed.
  - [ ] `leg_reports_filed` **Content reports** (COUNT, lower is better): Reports members made in this period about a story, post, pod, club, profile or product.
  - [ ] `leg_reports_open` **Reports waiting now** (COUNT, lower is better, live): Content reports that are received or in review right now, however old they are.
  - [ ] `leg_sent_for_signing` **Sent for signing** (COUNT): Contracts and legal documents whose first signatory was added in this period.
  - [ ] `leg_signed` **Fully signed** (COUNT): Contracts and legal documents whose last signatory signed in this period.
  - [ ] `leg_signing_days` **Days to sign** (DAYS, lower is better): For contracts and documents fully signed in this period, the average number of days from the first signatory being added to the last signature.
  - [ ] `leg_awaiting_signature` **Awaiting signature now** (COUNT, lower is better, live): Contracts and legal documents with a signatory added that are not fully signed right now.
  - [ ] `leg_policy_acceptance` **Accepted current policies** (PERCENT): Share of accounts that have accepted every policy asked for at signup in the wording it has today.
- Trends (3):
  - [ ] `leg_grievances` **Grievances** (COUNT; series `leg_grievances_filed` (Grievances filed), `leg_grievances_resolved` (Grievances resolved), `leg_grievances_rejected` (Rejected)): Grievances filed in each step, and the ones resolved or rejected in each step.
  - [ ] `leg_reports` **Content reports** (COUNT; series `leg_reports_filed` (Content reports), `leg_reports_actioned` (Actioned), `leg_reports_dismissed` (Dismissed)): Content reports made in each step, and the ones actioned or dismissed in each step.
  - [ ] `leg_acceptances` **Policy acceptances** (COUNT; series `leg_accepted_at_signup` (At signup), `leg_accepted_in_account` (From the account), `leg_accepted_by_brands` (By brand partners)): Policy acceptances recorded in each step: given while signing up, later from the account, or signed by a brand partner.
- Breakdowns (6):
  - [ ] `leg_grievance_status` **Where this period's grievances stand now** (COUNT, ordered): slices `RECEIVED` Received, `IN_REVIEW` In review, `RESOLVED` Resolved, `REJECTED` Rejected.
  - [ ] `leg_grievance_source` **Grievances by where they came from** (COUNT): slices `APP` App, `WEBSITE` Website, `PORTAL` Portal, `EMAIL` Email.
  - [ ] `leg_grievance_escalation` **Grievances naming a support ticket** (COUNT, ordered): slices `leg_with_ticket` Names a support ticket, `leg_without_ticket` No support ticket.
  - [ ] `leg_report_reason` **Content reports by reason** (COUNT): slices `SPAM` Spam, `NUDITY` Nudity, `VIOLENCE` Violence, `HATE` Hate, `HARASSMENT` Harassment, `MISINFORMATION` Misinformation, `SCAM` Scam, `OTHER` Other.
  - [ ] `leg_report_outcome` **Where this period's reports stand now** (COUNT, ordered): slices `RECEIVED` Received, `IN_REVIEW` In review, `ACTIONED` Actioned, `DISMISSED` Dismissed.
  - [ ] `leg_report_target` **Content reports by what was reported** (COUNT): slices `STORY` Story, `POST` Post, `POD` Pod, `CLUB` Club, `PROFILE` Profile, `PRODUCT` Product, `MESSAGE` Message, `TUTORIAL` Learning video. **Generic:** the POD and CLUB slices are dropped.
- Leaderboard (1):
  - [ ] `leg_policies` **Policy acceptance**: name column "Policy". Each policy asked for at signup, with how many accounts have and have not accepted its current wording. The one most accounts still owe is first. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `leg_grievances_rejected` Rejected, `leg_reports_actioned` Actioned, `leg_reports_dismissed` Dismissed, `leg_accepted_at_signup` At signup, `leg_accepted_in_account` From the account, `leg_accepted_by_brands` By brand partners.
- [ ] Leaderboard column labels: `leg_accepted` Accepted, `leg_pending` Still to accept, `leg_acceptance_rate` Accepted share, `leg_wordings` Wordings.

### Learnings (`/support/learnings`)

- KPI tiles (12):
  - [ ] `lrn_views` **Views** (COUNT): Videos watched in this period. A member counts once per video, the first time.
  - [ ] `lrn_viewers` **Viewers** (COUNT): Different members who watched at least one video for the first time in this period.
  - [ ] `lrn_plays` **Plays** (COUNT): Times a video was started. A member counts once per video and day.
  - [ ] `lrn_completion_rate` **Completion rate** (PERCENT): Views played to the end, as a share of plays. Never above 100%.
  - [ ] `lrn_likes` **Likes** (COUNT): Likes given in this period that are still there.
  - [ ] `lrn_saves` **Saves** (COUNT): Bookmarks made in this period that are still there.
  - [ ] `lrn_comments` **Comments** (COUNT): Comments written in this period, deleted ones left out.
  - [ ] `lrn_shares` **Shares** (COUNT): Times a video link was handed out. A member counts once per video and day.
  - [ ] `lrn_downloads` **Downloads** (COUNT): Times a video was saved to a phone or computer. A member counts once per video and day.
  - [ ] `lrn_helpful_rate` **Found helpful** (PERCENT): Share of the answers to "was this helpful" given in this period that said yes.
  - [ ] `lrn_link_clicks` **Shared link clicks** (COUNT): Clicks on the tracked share links of every video in this period.
  - [ ] `lrn_published` **Published videos** (COUNT, live): Videos members can watch right now.
- Trends (3):
  - [ ] `lrn_watching` **Watching** (COUNT; series `lrn_plays` (Plays), `lrn_views` (Views), `lrn_completed` (Played to the end)): Videos started, watched for the first time and played to the end in each step.
  - [ ] `lrn_engagement` **Likes, saves and comments** (COUNT; series `lrn_likes` (Likes), `lrn_saves` (Saves), `lrn_comments` (Comments)): What members left on the videos in each step.
  - [ ] `lrn_reach` **Passed on** (COUNT; series `lrn_shares` (Shares), `lrn_downloads` (Downloads), `lrn_link_clicks` (Shared link clicks)): Shares, downloads and clicks on shared links in each step.
- Breakdowns (5):
  - [ ] `lrn_views_by_topic` **Views by topic** (COUNT): slices named by the data.
  - [ ] `lrn_views_by_language` **Views by language** (COUNT): slices `en` English, `hi` Hindi.
  - [ ] `lrn_completion` **How views ended** (COUNT, ordered): slices `COMPLETED` Played to the end, `NOT_COMPLETED` Marked as watched.
  - [ ] `lrn_ratings` **Was this helpful** (COUNT, ordered): slices `HELPFUL` Helpful, `NOT_HELPFUL` Not helpful.
  - [ ] `lrn_videos_by_topic` **Published videos by topic** (COUNT, all time): slices named by the data.
- Leaderboard (1):
  - [ ] `lrn_top_videos` **Most watched videos**: name column "Video". The ten videos with the most views in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `lrn_completed` Played to the end.
- [ ] Leaderboard column labels: `lrn_views` Views, `lrn_plays` Plays, `lrn_likes` Likes, `lrn_saves` Saves, `lrn_shares` Shares, `lrn_helpful_rate` Found helpful.

### Trust & Safety (`/support/trust-safety`)

- KPI tiles (12):
  - [ ] `tns_deletions_requested` **Deletion requests** (COUNT, lower is better): Members who asked for their account to be deleted in this period.
  - [ ] `tns_deletions_completed` **Accounts deleted** (COUNT, lower is better): Requests carried out in this period, by the scheduled run or by staff.
  - [ ] `tns_deletions_called_off` **Requests called off** (COUNT): Requests cancelled by the member or turned down by staff in this period.
  - [ ] `tns_deletions_waiting` **Deletions waiting** (COUNT, lower is better, live): Open deletion requests right now.
  - [ ] `tns_deductions` **Health deductions** (COUNT, lower is better): Times account health points were taken from a member or a venue in this period, given back later or not. **Generic:** deductions on member accounts only.
  - [ ] `tns_appeals` **Appeals filed** (COUNT, lower is better): Appeals against a deduction filed in this period.
  - [ ] `tns_appeal_accept_rate` **Appeals accepted** (PERCENT): Share of the appeals decided in this period that were accepted.
  - [ ] `tns_appeals_waiting` **Appeals waiting** (COUNT, lower is better, live): Appeals waiting for a decision right now.
  - [ ] `tns_blocks` **Blocks** (COUNT, lower is better): Times a member blocked another in this period. Blocking the same member again counts once, the last time.
  - [ ] `tns_verifications` **Verifications submitted** (COUNT): Identity and address checks submitted for the first time in this period.
  - [ ] `tns_verification_rate` **Verifications approved** (PERCENT): Share of the checks reviewed in this period that were approved.
  - [ ] `tns_verifications_waiting` **Verifications waiting** (COUNT, lower is better, live): Checks waiting for a review right now.
- Trends (3):
  - [ ] `tns_deletions` **Account deletions** (COUNT; series `tns_deletions_requested` (Deletion requests), `tns_deletions_completed` (Accounts deleted), `tns_deletions_called_off` (Requests called off)): Requests made, carried out and called off in each step.
  - [ ] `tns_health` **Account health** (COUNT; series `tns_deductions` (Health deductions), `tns_appeals` (Appeals filed), `tns_appeals_accepted` (Appeals accepted)): Deductions made, appeals filed and appeals accepted in each step. **Generic:** member account health only.
  - [ ] `tns_safety` **Blocks and verifications** (COUNT; series `tns_blocks` (Blocks), `tns_unblocks` (Unblocks), `tns_verifications` (Verifications submitted)): Members blocked and unblocked, and checks submitted, in each step.
- Breakdowns (6):
  - [ ] `tns_deletion_status` **Requests made in this period, by status** (COUNT, ordered): slices `PENDING` Waiting, `COMPLETED` Deleted, `CANCELLED` Cancelled by the member, `REJECTED` Turned down.
  - [ ] `tns_deletion_reason` **Requests with a reason** (COUNT): slices `GIVEN` Reason given, `NOT_GIVEN` No reason given.
  - [ ] `tns_deletion_queue` **Open requests by when they are due** (COUNT, all time, ordered): slices `OVERDUE` Already due, `THIS_WEEK` In the next 7 days, `LATER` Later.
  - [ ] `tns_deduction_subject` **Who lost points** (COUNT): slices `USER` Members, `VENUE` Venues. **Generic:** the VENUE slice is dropped.
  - [ ] `tns_appeal_status` **Appeals filed in this period, by status** (COUNT, ordered): slices `PENDING` Waiting, `ACCEPTED` Accepted, `DENIED` Denied.
  - [ ] `tns_verification_status` **Verifications by status** (COUNT, all time, ordered): slices `PENDING` Waiting, `APPROVED` Approved, `REJECTED` Rejected.
- Leaderboard (1):
  - [ ] `tns_reviewers` **Who decided**: name column "Staff member". The ten staff members who closed the most deletion requests, appeals and verifications in this period. The scheduled deletion run is left out. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `tns_appeals_accepted` Appeals accepted, `tns_unblocks` Unblocks.
- [ ] Leaderboard column labels: `tns_decisions` Decisions, `tns_deletions` Deletions, `tns_appeals` Appeals, `tns_verifications` Verifications.

### HR (`/team/hr`)

- KPI tiles (11):
  - [ ] `hr_headcount` **Headcount** (COUNT, live): People with an HR record who have not left, right now, including those on notice.
  - [ ] `hr_on_notice` **On notice** (COUNT, lower is better, live): People serving notice right now.
  - [ ] `hr_joiners` **Joiners** (COUNT): People whose joining date falls in the period.
  - [ ] `hr_leavers` **Leavers** (COUNT, lower is better): People who have left and whose last working day falls in the period.
  - [ ] `hr_leave_requests` **Leave requests** (COUNT): Leave requests made in the period, whenever the leave itself is.
  - [ ] `hr_leave_days` **Days on leave** (DAYS, lower is better): Working days of approved leave that fall in the period, across the whole team. Weekly offs and holidays are not counted.
  - [ ] `hr_leave_approval_rate` **Leave approval rate** (PERCENT): Share of the leave requests decided in the period that were approved. Requests cancelled since are left out.
  - [ ] `hr_leave_decision_days` **Days to decide leave** (DAYS, lower is better): Average days from a leave request to its decision, for decisions made in the period.
  - [ ] `hr_leave_pending` **Leave waiting** (COUNT, lower is better, live): Leave requests nobody has decided on right now.
  - [ ] `hr_bank_requests` **Bank change requests** (COUNT): Requests in the period to have pay sent to a different bank account.
  - [ ] `hr_bank_pending` **Bank changes waiting** (COUNT, lower is better, live): Bank change requests waiting for HR right now.
- Trends (3):
  - [ ] `hr_movement` **Joiners and leavers** (COUNT; series `hr_joiners` (Joiners), `hr_leavers` (Leavers)): People joining, and people leaving, in each interval.
  - [ ] `hr_days_off` **Days on leave over time** (DAYS; series `hr_leave_days` (Days on leave)): Working days of approved leave taken in each interval, across the whole team.
  - [ ] `hr_requests` **Requests to HR** (COUNT; series `hr_leave_requests` (Leave requests), `hr_bank_requests` (Bank change requests)): Leave requests and bank change requests made in each interval.
- Breakdowns (6):
  - [ ] `hr_by_department` **Team by department** (COUNT): slices named by the data.
  - [ ] `hr_by_employment_type` **Team by employment type** (COUNT): slices `FULL_TIME` Full time, `PART_TIME` Part time, `CONTRACT` Contract, `INTERN` Intern, `CONSULTANT` Consultant.
  - [ ] `hr_by_tenure` **Team by time here** (COUNT, all time, ordered): slices `m0` Under 6 months, `m6` 6 to 12 months, `m12` 1 to 2 years, `m24` 2 to 5 years, `m60` 5 years or more.
  - [ ] `hr_leave_by_status` **Leave requests by status** (COUNT, ordered): slices `PENDING` Waiting, `APPROVED` Approved, `REJECTED` Rejected, `CANCELLED` Cancelled.
  - [ ] `hr_leave_by_type` **Days on leave by type** (DAYS): slices named by the data.
  - [ ] `hr_bank_by_status` **Bank change requests by status** (COUNT, ordered): slices `PENDING` Waiting, `APPROVED` Approved, `REJECTED` Rejected, `CANCELLED` Cancelled.
- Leaderboard (1):
  - [ ] `hr_top_departments` **Departments**: name column "Department". The ten largest departments right now, with who joined and left each in the period. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `hr_headcount` Headcount, `hr_joiners` Joiners, `hr_leavers` Leavers.

### Staff targets (`/team/targets`)

- KPI tiles (12):
  - [ ] `tgt_set` **Targets set** (COUNT): Monthly targets given to an employee in the period, whichever month they are for.
  - [ ] `tgt_reported` **Reports sent** (COUNT): Targets whose employee last sent their report in the period.
  - [ ] `tgt_met` **Targets met** (COUNT): Reports sent in the period that say the target is 100% complete.
  - [ ] `tgt_met_rate` **Met rate** (PERCENT): Share of the reports sent in the period that say 100% complete.
  - [ ] `tgt_avg_completion` **Average completion** (PERCENT): Average completion in the reports sent in the period, as employees reported it.
  - [ ] `tgt_missed` **Targets missed** (COUNT, lower is better): Targets whose last day to report, grace days included, passed in the period and that still have no report.
  - [ ] `tgt_report_rate` **Report rate** (PERCENT): Share of the targets whose last day to report passed in the period that have a report by now.
  - [ ] `tgt_reviewed` **Reports reviewed** (COUNT): Reports reviewed in the period.
  - [ ] `tgt_review_days` **Days to review** (DAYS, lower is better): Average days from a report being sent to its review, for reviews given in the period.
  - [ ] `tgt_month_total` **Targets this month** (COUNT, live): Targets set for the current calendar month, right now.
  - [ ] `tgt_waiting_review` **Waiting for review** (COUNT, lower is better, live): Reports nobody has reviewed yet, right now, for any month.
  - [ ] `tgt_reminders_due` **Reminders running** (COUNT, lower is better, live): Targets with no report whose month-end reminder is running right now.
- Trends (3):
  - [ ] `tgt_activity` **Targets over time** (COUNT; series `tgt_set` (Targets set), `tgt_reported` (Reports sent), `tgt_reviewed` (Reports reviewed)): Targets set, reports sent and reports reviewed in each interval.
  - [ ] `tgt_results` **Met, below and missed** (COUNT; series `tgt_met` (Targets met), `tgt_below` (Below 100%), `tgt_missed` (Targets missed)): Reports at 100%, reports below it, and targets whose last day to report passed without one, in each interval.
  - [ ] `tgt_completion` **Average completion over time** (PERCENT; series `tgt_avg_completion` (Average completion)): Average completion of the reports sent in each interval. 0 where none was sent.
- Breakdowns (4):
  - [ ] `tgt_by_status` **This month’s targets by status** (COUNT, all time, ordered): slices `ASSIGNED` No report yet, `SUBMITTED` Waiting for review, `REVIEWED` Reviewed.
  - [ ] `tgt_by_completion` **Reports by completion** (COUNT, ordered): slices `p0` 0%, `p1` 1 to 49%, `p50` 50 to 79%, `p80` 80 to 99%, `p100` 100%.
  - [ ] `tgt_by_month` **Average completion by month** (PERCENT, ordered): slices named by the data.
  - [ ] `tgt_goals_by_unit` **Goals by unit** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `tgt_top_departments` **Departments**: name column "Department". The ten departments that reported most in the period. People whose HR record names no department are left out. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `tgt_below` Below 100%.
- [ ] Leaderboard column labels: `tgt_reported` Reports, `tgt_met` Met, `tgt_met_rate` Met rate, `tgt_avg_completion` Average completion, `tgt_missed` Missed.

### MCP

- Duncit: `analytics_entity_analytics` (SUPPORT, LEGAL, LEARNINGS, TRUST_SAFETY, HR, STAFF_TARGETS).
- [ ] dashapp: `analytics_dashboard` with each area.

### dashapp today

Status: **missing**. No board reads support, legal, HR or employee events.

- Gaps:
  - [ ] All six boards.
  - [ ] The event contracts from support, legal, hr and employee into analytics.

---

## Group 8: ai-dashboards — AI usage, AI limits, Ask (assistant), MCP usage, Intel and Speech

Routes: `/tech/ai-usage` (AI_USAGE), `/ai/limits` (AI_LIMITS), `/ai/ask-duncit` (ASK_DUNCIT), `/ai/mcp` (MCP_USAGE), `/ai/intel` (INTEL), `/ai/speech` (SPEECH).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/` `ai-usage.ts`, `ai-limits.ts`, `ask-duncit.ts`, `mcp-usage.ts`, `intel.ts`, `speech.ts`
- `server/src/modules/platform/analytics/entity/` `aiUsage.*`, `aiLimits.*`, `askDuncit.*`, `mcpUsage.*`, `intel.*`, `speech.*`

Size: 0 own components. 6 dashboards and 6 copy files.

dashapp source:

- `ai` portal: `usage`, `rate-cards`, `features`, `agents`, `flows`, `flow-runs`, `limits`, `limit-requests`, `limit-alerts`, `checks`.
- MCP calls of every portal. Today these are only in each portal's local `_mcp_audit` collection, with no org and no event.
- `communications` portal: `calls`, for speech.

**Generic:** "Ask Duncit" is the in-app AI assistant; in dashapp it is "AI assistant". "Duncit Intel" is the staff knowledge search; in dashapp it is "Knowledge search".

### AI usage (`/tech/ai-usage`)

- KPI tiles (11):
  - [ ] `ai_requests` **OpenAI requests** (COUNT): Requests the platform made to OpenAI in this period, including ones that failed or were never sent because no key is set.
  - [ ] `ai_input_tokens` **Input tokens** (COUNT): Prompt tokens sent to OpenAI in this period.
  - [ ] `ai_output_tokens` **Output tokens** (COUNT): Tokens OpenAI wrote back in this period.
  - [ ] `ai_cost` **Spend (US cents)** (DECIMAL, lower is better): What this period's requests cost, in US cents, priced at the rate card in force when each was made. A model with no rate counts as zero.
  - [ ] `ai_failed` **Failed requests** (COUNT, lower is better): Requests in this period that came back with no answer: they failed, or were never sent because no key is set.
  - [ ] `ai_failure_rate` **Failure rate** (PERCENT, lower is better): Share of this period's OpenAI requests that came back with no answer.
  - [ ] `ai_latency` **Average answer time** (DURATION, lower is better): Average time an answered OpenAI request took in this period.
  - [ ] `ai_images_scanned` **Images checked** (COUNT): Uploaded images AI Monitoring logged for a check in this period.
  - [ ] `ai_images_flagged` **Images flagged** (COUNT, lower is better): Images checked in this period whose verdict was passed to a person to review, or blocked.
  - [ ] `ai_ask_bot_answers` **Ask Bot answers** (COUNT): Questions the navigation Ask Bot sent to OpenAI in this period.
  - [ ] `ai_agent_turns` **Agent console turns** (COUNT): Turns the Agent console sent to OpenAI in this period.
- Trends (3):
  - [ ] `ai_requests` **OpenAI requests** (COUNT; series `ai_answered` (Answered), `ai_failed` (Failed requests)): Requests answered and requests that came back with no answer, in each step.
  - [ ] `ai_tokens` **Tokens** (COUNT; series `ai_input_tokens` (Input tokens), `ai_output_tokens` (Output tokens)): Input and output tokens in each step.
  - [ ] `ai_cost` **Spend** (DECIMAL; series `ai_cost` (Spend (US cents))): What the requests in each step cost, in US cents.
- Breakdowns (6):
  - [ ] `ai_cost_by_module` **Spend by area (US cents)** (DECIMAL): slices named by the data.
  - [ ] `ai_cost_by_model` **Spend by model (US cents)** (DECIMAL): slices named by the data.
  - [ ] `ai_request_status` **Requests by outcome** (COUNT): slices `SUCCESS` Answered, `FAILED` Failed, `SKIPPED` Not sent.
  - [ ] `ai_scan_risk` **Image checks by risk** (COUNT): slices `PENDING` Not checked yet, `LOW` Low risk, `MEDIUM` Medium risk, `HIGH` High risk.
  - [ ] `ai_scan_action` **Image checks by action taken** (COUNT): slices `NONE` No action yet, `ALLOWED` Allowed, `FLAGGED` Flagged for review, `BLOCKED` Blocked.
  - [ ] `ai_scans_by_surface` **Image checks by where they were uploaded** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `ai_tasks` **Costliest AI tasks**: name column "Task". The ten tasks that cost the most in this period, with their requests, tokens, failure rate and average answer time. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `ai_answered` Answered.
- [ ] Leaderboard column labels: `ai_task_requests` Requests, `ai_task_tokens` Tokens, `ai_task_cost` Spend (US cents), `ai_task_failure_rate` Failure rate, `ai_task_latency` Average answer time.

### AI limits (`/ai/limits`)

- KPI tiles (12):
  - [ ] `lim_refused` **AI calls refused** (COUNT, lower is better): AI calls stopped before they were sent in this period: a limit was used up, AI was switched off, or no AI key was set.
  - [ ] `lim_refused_people` **People refused** (COUNT, lower is better): Different people with an AI call that was refused in this period.
  - [ ] `lim_blocked_now` **Refused by a limit now** (COUNT, lower is better, live): Calls refused because a person, channel or app had used up its limit or was switched off, since the current limit period started.
  - [ ] `lim_limits_reached` **Limits used up** (COUNT, lower is better): Limits of a person, channel or app that ran out in this period. One that was given more room afterwards is left out.
  - [ ] `lim_people_near` **People near their limit** (COUNT, lower is better): People who have used most of their AI limit but still have some left.
  - [ ] `lim_people_reached` **People over their limit** (COUNT, lower is better): People who have used all of their AI limit, so their next AI call is refused.
  - [ ] `lim_people_blocked` **People switched off** (COUNT, lower is better): People an admin has switched AI off for.
  - [ ] `lim_requests` **Requests for more** (COUNT, lower is better): Requests for more AI usage filed in this period.
  - [ ] `lim_requests_pending` **Requests waiting** (COUNT, lower is better, live): Requests for more AI usage nobody has answered yet.
  - [ ] `lim_approval_rate` **Approval rate** (PERCENT): Share of the requests answered in this period that were approved.
  - [ ] `lim_granted` **Extra usage granted** (USD, lower is better): US dollars of extra AI usage approved in this period.
  - [ ] `lim_own_calls` **Own subscription calls** (COUNT): Tool calls made in this period by people’s own AI apps, such as Claude or ChatGPT. Duncit pays nothing for those conversations and no limit applies to them. **Generic:** calls from people's own AI apps through the org's MCP.
- Trends (3):
  - [ ] `lim_refusals` **Refused calls and used up limits** (COUNT; series `lim_refused` (AI calls refused), `lim_limits_reached` (Limits used up)): AI calls stopped before they were sent, and limits that ran out, in each step.
  - [ ] `lim_requests` **Requests for more usage** (COUNT; series `lim_requests` (Requests for more), `lim_approved` (Approved), `lim_rejected` (Rejected)): Requests filed, approved and rejected in each step.
  - [ ] `lim_work` **Duncit’s AI and people’s own AI** (COUNT; series `lim_duncit_calls` (Calls on Duncit’s key), `lim_own_calls` (Own subscription calls)): AI calls sent on Duncit’s key beside tool calls made by people’s own AI apps. **Generic:** the org's AI key beside people's own AI apps.
- Breakdowns (6):
  - [ ] `lim_people_state` **People by where their limit stands** (COUNT, all time, ordered): slices `OK` Within limit, `NEAR` Nearly used, `REACHED` Used up, `BLOCKED` Switched off, `UNLIMITED` No limit.
  - [ ] `lim_budget_used` **Budget used now by channel** (PERCENT, all time): slices `MWEB` mWeb, `NATIVE` Native app, `PORTAL` Portals, `SYSTEM` Background work, `OTHER` Other.
  - [ ] `lim_spend_by_channel` **Spend by channel** (USD): slices `MWEB` mWeb, `NATIVE` Native app, `PORTAL` Portals, `SYSTEM` Background work, `OTHER` Other.
  - [ ] `lim_refused_by_app` **Refused calls by app** (COUNT): slices named by the data.
  - [ ] `lim_request_status` **Requests by answer** (COUNT, ordered): slices `PENDING` Waiting, `APPROVED` Approved, `REJECTED` Rejected.
  - [ ] `lim_own_by_client` **Own subscription calls by AI app** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `lim_top_apps` **Apps and portals that spend the most**: name column "App or portal". The ten apps and portals whose AI calls cost the most in this period. The last column is how much of the app’s own limit is used now, for apps that have one. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `lim_approved` Approved, `lim_rejected` Rejected, `lim_duncit_calls` Calls on Duncit’s key.
- [ ] Leaderboard column labels: `lim_app_spend` Spend, `lim_app_calls` Calls, `lim_app_refused` Refused, `lim_app_people` People, `lim_app_limit_used` Limit used now.

### AI assistant (`/ai/ask-duncit`)

- KPI tiles (12):
  - [ ] `ask_conversations` **Conversations** (COUNT): Conversations started with Ask Duncit in this period.
  - [ ] `ask_messages` **Questions asked** (COUNT): Questions sent to Ask Duncit in this period, including ones it refused.
  - [ ] `ask_people` **People** (COUNT): Different people who asked something in this period.
  - [ ] `ask_resolution_rate` **Resolved rate** (PERCENT): Share of the checked answers in this period that settled the question.
  - [ ] `ask_satisfaction` **Satisfaction** (PERCENT): Share of the rated answers in this period that got a thumbs up.
  - [ ] `ask_response_time` **Response time** (DURATION): Average time Ask Duncit took to finish an answer in this period.
  - [ ] `ask_tool_calls` **Tool calls** (COUNT): Times the assistant looked something up or used a tool for a person in this period.
  - [ ] `ask_actions_done` **Changes made** (COUNT): Changes a person approved in this period and Ask Duncit carried out.
  - [ ] `ask_out_of_context` **Out of context** (COUNT, lower is better): Questions in this period that were not about Duncit.
  - [ ] `ask_violations` **Security violations** (COUNT, lower is better): Attempts in this period to misuse the assistant or reach something the person may not, and calls over a usage limit.
  - [ ] `ask_handovers` **Handed to a person** (COUNT, lower is better): Conversations passed to a Duncit team in this period.
  - [ ] `ask_cost` **Cost** (USD): What Ask Duncit’s AI calls cost in this period, in US dollars: answers, checks, memory and voice.
- Trends (3):
  - [ ] `ask_activity` **Use of Ask Duncit** (COUNT; series `ask_messages` (Questions asked), `ask_conversations` (Conversations), `ask_tool_calls` (Tool calls)): Questions asked, conversations started and tool calls made in each step. **Generic:** use of the AI assistant.
  - [ ] `ask_problems` **Refused and failed** (COUNT; series `ask_out_of_context` (Out of context), `ask_violations` (Security violations), `ask_errors` (Failed answers)): Out of context questions, security violations and answers that failed in each step.
  - [ ] `ask_cost` **Cost** (USD; series `ask_cost` (Cost)): What Ask Duncit’s AI calls cost in each step, in US dollars.
- Breakdowns (6):
  - [ ] `ask_by_surface` **Questions by where they were asked** (COUNT): slices `MWEB` mWeb, `NATIVE` Native app, `PORTAL` Portals.
  - [ ] `ask_by_role` **Questions by role** (COUNT): slices `MEMBER` Member, `HOST` Host, `VENUE_OWNER` Venue owner, `CLUB_ADMIN` Club admin, `REGIONAL_CLUB_ADMIN` Regional club admin, `ECOMM_BRAND` Partner brand, `FREELANCER` Freelancer, `STAFF` Staff, `SUPER_ADMIN` Super admin. **Generic:** the org's own roles.
  - [ ] `ask_tool_results` **Tool calls by result** (COUNT, ordered): slices `OK` Worked, `FAILED` Failed, `BLOCKED` Blocked, `DENIED` Not allowed.
  - [ ] `ask_actions` **Proposed changes by what happened** (COUNT, ordered): slices `PENDING` Waiting for approval, `APPROVED` Approved, `EXECUTING` Running, `EXECUTED` Done, `FAILED` Failed, `REJECTED` Rejected, `EXPIRED` Expired, `ROLLED_BACK` Undone.
  - [ ] `ask_violation_kinds` **Security violations by kind** (COUNT): slices `PROMPT_INJECTION` Prompt injection, `FILE_INJECTION` Injection in a file, `TOOL_OUTPUT_INJECTION` Injection in a tool result, `UNAUTHORIZED_TOOL` Tool not allowed, `UNAUTHORIZED_ACCESS` Data not allowed, `PRIVILEGE_ESCALATION` Claimed another role, `RATE_LIMIT` Too many messages, `QUOTA_EXCEEDED` Daily limit used up.
  - [ ] `ask_feedback` **Ratings** (COUNT, ordered): slices `UP` Thumbs up, `DOWN` Thumbs down.
- Leaderboard (1):
  - [ ] `ask_top_tools` **Most used tools**: name column "Tool". The ten tools Ask Duncit called the most in this period, with how many people they were for, how often they failed and how long they took. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `ask_errors` Failed answers.
- [ ] Leaderboard column labels: `ask_tool_uses` Calls, `ask_tool_people` People, `ask_tool_failed` Failed, `ask_tool_failure_rate` Failure rate, `ask_tool_time` Average time.

### MCP usage (`/ai/mcp`)

- KPI tiles (12):
  - [ ] `mcp_calls` **Tool calls** (COUNT): Tool calls made in this period by connected AI apps and by Duncit’s own assistants.
  - [ ] `mcp_people` **People** (COUNT): Different people a tool call was made for in this period.
  - [ ] `mcp_tools_used` **Tools used** (COUNT): Different tools called at least once in this period.
  - [ ] `mcp_success_rate` **Success rate** (PERCENT): Share of this period’s tool calls that went through.
  - [ ] `mcp_failed` **Failed calls** (COUNT, lower is better): Tool calls in this period that failed or were sent with missing or wrong values.
  - [ ] `mcp_refused` **Refused calls** (COUNT, lower is better): Tool calls in this period the person was not allowed to make, or that the safety guard blocked.
  - [ ] `mcp_response_time` **Response time** (DURATION, lower is better): Average time a tool call took in this period.
  - [ ] `mcp_writes` **Changes** (COUNT): Calls in this period to tools that create or edit something, whether or not they went through.
  - [ ] `mcp_destructive` **Destructive calls** (COUNT, lower is better): Calls in this period to tools that remove, cancel, refund or overwrite something, whether or not they went through.
  - [ ] `mcp_flagged` **Flagged by the guard** (COUNT, lower is better): Tool calls in this period with text that reads like instructions to an AI.
  - [ ] `mcp_connections` **Active connections** (COUNT, live): Connections people approved that still work: not ended and not expired.
  - [ ] `mcp_new_connections` **New connections** (COUNT): Connections approved in this period. One that ended more than 90 days ago is no longer kept.
- Trends (3):
  - [ ] `mcp_results` **Calls by result** (COUNT; series `mcp_ok` (Went through), `mcp_failed` (Failed calls), `mcp_refused` (Refused calls)): Tool calls that went through, failed and were refused in each step.
  - [ ] `mcp_changes` **Changes and destructive calls** (COUNT; series `mcp_writes` (Changes), `mcp_destructive` (Destructive calls)): Calls to tools that create or edit something, and to tools that remove or overwrite something.
  - [ ] `mcp_response_time` **Response time** (DURATION; series `mcp_response_time` (Response time)): Average time a tool call took in each step.
- Breakdowns (6):
  - [ ] `mcp_by_status` **Calls by result** (COUNT, ordered): slices `OK` Went through, `ERROR` Failed, `INVALID` Wrong or missing values, `DENIED` Not allowed, `BLOCKED` Blocked by the guard.
  - [ ] `mcp_by_risk` **Calls by what the tool does** (COUNT, ordered): slices `READ` Reads, `WRITE` Creates or edits, `DESTRUCTIVE` Removes or overwrites, `UNKNOWN` No such tool.
  - [ ] `mcp_by_category` **Calls by area** (COUNT): slices `unknown` No such tool.
  - [ ] `mcp_by_connector` **Calls by connector** (COUNT): slices `gateway` Gateway (all consoles).
  - [ ] `mcp_by_client` **Calls by AI app** (COUNT): slices named by the data.
  - [ ] `mcp_errors` **Why calls did not go through** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `mcp_top_tools` **Most used tools**: name column "Tool". The ten tools called the most in this period, with how many people they were for, how they ended and how long they took. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `mcp_ok` Went through.
- [ ] Leaderboard column labels: `mcp_tool_calls` Calls, `mcp_tool_people` People, `mcp_tool_failed` Failed, `mcp_tool_refused` Refused, `mcp_tool_success` Success rate, `mcp_tool_time` Average time.

### Knowledge search (`/ai/intel`)

- KPI tiles (12):
  - [ ] `itl_documents` **Documents indexed** (COUNT): Documents Duncit Intel can search: files, code, messages, database descriptions and competitors.
  - [ ] `itl_documents_new` **New documents** (COUNT): Documents first indexed in this period that are still in the index.
  - [ ] `itl_documents_failed` **Documents that failed** (COUNT, lower is better): Documents that could not be indexed, so they cannot be found.
  - [ ] `itl_questions` **Questions answered** (COUNT): Questions staff asked Duncit Intel in this period, including ones whose answer failed.
  - [ ] `itl_people` **People** (COUNT): Different people who asked Duncit Intel something in this period.
  - [ ] `itl_failed_answers` **Failed answers** (COUNT, lower is better): Questions in this period that ended with an error instead of an answer.
  - [ ] `itl_syncs` **Syncs** (COUNT): Connector syncs that ended in this period. Skipped syncs and ones cut off by a restart are not counted.
  - [ ] `itl_sync_success_rate` **Sync success rate** (PERCENT): Share of this period’s syncs that did not fail.
  - [ ] `itl_sync_time` **Average sync time** (DURATION, lower is better, live): How long a finished sync took on average, over the runs still kept (the last 30 days).
  - [ ] `itl_approvals` **Changes proposed** (COUNT): Changes the assistant proposed in this period, each of which a person must approve before it runs.
  - [ ] `itl_approvals_pending` **Waiting for approval** (COUNT, lower is better, live): Proposed changes nobody has approved or rejected yet.
  - [ ] `itl_connectors_error` **Connectors with an error** (COUNT, lower is better, live): Connectors whose last sync failed.
- Trends (3):
  - [ ] `itl_use` **Questions and failed answers** (COUNT; series `itl_questions` (Questions answered), `itl_failed_answers` (Failed answers)): Questions staff asked Duncit Intel, and the ones that ended with an error, in each step.
  - [ ] `itl_syncs` **Syncs by result** (COUNT; series `itl_sync_ok` (Worked), `itl_sync_failed` (Failed)): Connector syncs that worked and that failed in each step.
  - [ ] `itl_documents_new` **New documents** (COUNT; series `itl_documents_new` (New documents)): Documents first indexed in each step that are still in the index.
- Breakdowns (6):
  - [ ] `itl_docs_by_source` **Indexed documents by source** (COUNT): slices `MONGODB` MongoDB, `MCP` MCP, `GITHUB` GitHub, `SLACK` Slack, `GMAIL` Gmail, `MEDIA` Uploaded files, `COMPETITORS` Competitors.
  - [ ] `itl_docs_by_scope` **Indexed documents by environment** (COUNT): slices `STAGING` Staging, `PRODUCTION` Production, `SHARED` Shared.
  - [ ] `itl_run_results` **Sync runs of the last 30 days by result** (COUNT, all time, ordered): slices `SUCCESS` Worked, `PARTIAL` Partly worked, `FAILED` Failed, `SKIPPED` Skipped, `QUEUED` Waiting, `RUNNING` Running.
  - [ ] `itl_approval_status` **Proposed changes by what happened** (COUNT, ordered): slices `PENDING` Waiting, `EXECUTING` Running, `EXECUTED` Done, `FAILED` Failed, `REJECTED` Rejected, `EXPIRED` Expired.
  - [ ] `itl_files` **Uploaded files by whether they can be searched** (COUNT, all time, ordered): slices `INDEXED` Searchable, `PENDING` Waiting, `INDEXING` Being read, `FAILED` Failed, `SKIPPED` Not read.
  - [ ] `itl_connector_states` **Connectors by state** (COUNT, all time, ordered): slices `OK` Working, `SYNCING` Syncing, `IDLE` Not synced, `ERROR` Error.
- Leaderboard (1):
  - [ ] `itl_top_connectors` **Connectors with the most documents**: name column "Connector". The ten connectors with the most indexed documents, with their sync runs of the last 30 days: how many ran and failed, documents written, and the average time of a finished run. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `itl_sync_ok` Worked, `itl_sync_failed` Failed.
- [ ] Leaderboard column labels: `itl_connector_documents` Documents, `itl_connector_runs` Runs, `itl_connector_failed` Failed, `itl_connector_written` Documents written, `itl_connector_time` Average time.

### Speech (`/ai/speech`)

- KPI tiles (12):
  - [ ] `spc_jobs` **Transcriptions** (COUNT): Recordings and voice messages sent to be turned into text in this period.
  - [ ] `spc_completed` **Completed** (COUNT): Transcriptions asked for in this period that were completed.
  - [ ] `spc_failed` **Failed** (COUNT, lower is better): Transcriptions asked for in this period that failed.
  - [ ] `spc_failure_rate` **Failure rate** (PERCENT, lower is better): Failed transcriptions as a share of the completed and failed ones asked for in this period.
  - [ ] `spc_minutes` **Audio minutes** (DECIMAL): Minutes of audio transcribed for this period’s jobs. A recording answered from an earlier transcript adds none.
  - [ ] `spc_processing_time` **Processing time** (DURATION): Average time from starting a completed transcription to finishing it.
  - [ ] `spc_speed` **Time per audio length** (PERCENT, lower is better): Processing time as a share of the length of the audio. 25% means an hour of audio took 15 minutes.
  - [ ] `spc_wait` **Time in the queue** (DURATION, lower is better): Average time a recording waited before its transcription started. Voice messages do not wait.
  - [ ] `spc_cached` **Answered from cache** (COUNT): Transcriptions in this period whose recording had already been transcribed.
  - [ ] `spc_active` **Waiting or running** (COUNT, lower is better, live): Recordings waiting for an engine or being transcribed.
  - [ ] `spc_analyses` **Transcripts analysed** (COUNT): Transcripts AI read in this period for a summary, action items and scores.
  - [ ] `spc_analyses_failed` **Analyses that failed** (COUNT, lower is better): Transcripts in this period AI could not read.
- Trends (3):
  - [ ] `spc_results` **Transcriptions by result** (COUNT; series `spc_completed` (Completed), `spc_failed` (Failed), `spc_cancelled` (Cancelled)): Transcriptions completed, failed and cancelled, by when they were asked for.
  - [ ] `spc_minutes` **Audio minutes** (DECIMAL; series `spc_minutes` (Audio minutes)): Minutes of audio transcribed for the jobs asked for in each step.
  - [ ] `spc_analyses` **Transcript analyses** (COUNT; series `spc_analyses` (Transcripts analysed), `spc_analyses_failed` (Analyses that failed)): Transcripts AI read, and ones it could not read, in each step.
- Breakdowns (5):
  - [ ] `spc_by_status` **Transcriptions by state** (COUNT, ordered): slices `QUEUED` Waiting, `PREPROCESSING` Preparing, `TRANSCRIBING` Transcribing, `DIARIZING` Telling speakers apart, `ANALYZING` Analysing, `COMPLETED` Completed, `FAILED` Failed, `CANCELLED` Cancelled.
  - [ ] `spc_by_provider` **Transcriptions by engine** (COUNT): slices `LOCAL_WHISPER` Duncit’s own engine, `SARVAM` Sarvam, `OPENAI` OpenAI. **Generic:** the org's transcription engines (self-hosted, Sarvam, OpenAI).
  - [ ] `spc_by_language` **Completed transcriptions by language** (COUNT): slices named by the data.
  - [ ] `spc_by_portal` **Transcriptions by console or app** (COUNT): slices named by the data.
  - [ ] `spc_errors` **Why transcriptions failed** (COUNT): slices `NO_PROVIDER` No engine available, `INTEGRATION_OFF` Feature switched off, `MEDIA_UNAVAILABLE` Recording not found, `FILE_TOO_LARGE` File too large, `DURATION_LIMIT` Recording too long, `UNSUPPORTED_MEDIA` File type not supported, `NOTHING_HEARD` No speech heard, `PROVIDER_UNAVAILABLE` Engine not reachable, `PROVIDER_REJECTED` Refused by the engine, `TIMED_OUT` Took too long, `QUEUE_FULL` Queue full, `INTERNAL` Unexpected error.
- Leaderboard (1):
  - [ ] `spc_top_features` **Features that use transcription the most**: name column "Feature". The ten features with the most transcriptions in this period, how they ended, the audio minutes, and the average processing time of a completed one. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `spc_cancelled` Cancelled.
- [ ] Leaderboard column labels: `spc_feature_jobs` Transcriptions, `spc_feature_completed` Completed, `spc_feature_failed` Failed, `spc_feature_minutes` Audio minutes, `spc_feature_time` Processing time.

### MCP

- Duncit: `analytics_entity_analytics` (AI_USAGE, AI_LIMITS, ASK_DUNCIT, MCP_USAGE, INTEL, SPEECH).
- [ ] dashapp: `analytics_dashboard` with each area.

### dashapp today

Status: **missing**.

- The `costs` module (category `ai`), fed by the `ai.usage.created` reaction, gives an AI spend total on the Costs board (`Dashboards.tsx` `Costs`). Nothing else exists.
- Gaps:
  - [ ] All six boards.
  - [ ] An engine event for every MCP call, carrying org, portal, tool, outcome and duration, so MCP usage can be counted.

---

## Group 9: tech-dashboards — Database, Env keys, API, Server, Logs, Uploads and Background jobs

Routes: `/tech/database` (DATABASE, no period), `/tech/env-keys` (ENV_KEYS), `/tech/api` (API_PERFORMANCE), `/tech/server` (SERVER), `/tech/logs` (LOGS, readers add LOGS_READER), `/tech/uploads` (UPLOADS), `/tech/background-jobs` (BACKGROUND_JOBS).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/` `database.ts`, `env-keys.ts`, `api-performance.ts`, `server.ts`, `logs.ts`, `uploads.ts`, `background-jobs.ts`
- `server/src/modules/platform/analytics/entity/` `database.analytics.ts`, `envKeys.*`, `apiPerformance.*`, `server.*`, `logs.*`, `uploads.*`, `backgroundJobs.*`

Size: 0 own components. 7 dashboards and 7 copy files.

dashapp source:

- `tech` portal: `env-keys`, `incidents`, `runtime-errors`, `backups`, `status-reports`, `rate-limit-rules`, `blocked-clients`.
- `logs` portal: `telemetry`, `blocked-requests`, `message-logs`, `payment-logs`.
- `developers` portal: `api-requests`, `integration-logs`.
- The engine's files, for uploads.
- No source exists yet for database size or host CPU, memory and disk.

### Database (`/tech/database`, periodless)

- KPI tiles (8):
  - [ ] `db_documents` **Documents** (COUNT, live): Every document across every collection in the live database.
  - [ ] `db_collections` **Collections** (COUNT, live): Collections in the database, system collections left out.
  - [ ] `db_data_size` **Data size** (BYTES, live): The documents themselves, before compression.
  - [ ] `db_storage_size` **Storage on disk** (BYTES, live): What the documents take on disk after compression, free space inside the files included.
  - [ ] `db_index_size` **Index size** (BYTES, live): What every index takes on disk.
  - [ ] `db_avg_document` **Average document** (BYTES, live): The mean size of one document.
  - [ ] `db_ping` **Ping** (DURATION, lower is better, live): How long the database took to answer this server just now.
  - [ ] `db_disk_used` **Disk used** (PERCENT, lower is better): How full the disk the database lives on is.
- Breakdowns (4):
  - [ ] `db_storage_by_collection` **Largest collections** (BYTES, all time): slices named by the data.
  - [ ] `db_documents_by_collection` **Most documents** (COUNT, all time): slices named by the data.
  - [ ] `db_space_split` **Data and indexes** (BYTES, all time, ordered): slices `data` Data, `indexes` Indexes.
  - [ ] `db_connection_events` **Connection events since this server started** (COUNT, all time, ordered): slices `CONNECTED` Connected, `CONNECT_FAILED` Connect failed, `DISCONNECTED` Disconnected, `RECONNECTED` Reconnected, `ERROR` Error, `CLOSED` Closed.
- Leaderboard (1):
  - [ ] `db_collections` **Largest collections**: name column "Collection". The ten collections taking the most space, data and indexes together. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `documents` Documents, `data_size` Data, `storage_size` Storage, `index_size` Index size, `indexes` Indexes, `avg_document` Avg document.

### Env keys (`/tech/env-keys`)

- KPI tiles (9):
  - [ ] `env_entries` **Entries** (COUNT, live): Every credential set saved in Tech > Environment Variables.
  - [ ] `env_new_entries` **New entries** (COUNT): Entries added in this period.
  - [ ] `env_active` **Active entries** (COUNT, live): Entries switched on. A switched-off entry is never read.
  - [ ] `env_services_ready` **Services connected** (COUNT, live): Services with an active default entry — the one the platform actually reads.
  - [ ] `env_services_missing` **Services not connected** (COUNT, lower is better, live): Services with no active default entry, so every feature that needs one is off.
  - [ ] `env_passing` **Passing** (COUNT, live): Active entries whose last Test in Tech > Environment Variables succeeded.
  - [ ] `env_failing` **Failing tests** (COUNT, lower is better, live): Active entries whose last test failed.
  - [ ] `env_untested` **Never tested** (COUNT, lower is better, live): Active entries nobody has tested yet.
  - [ ] `env_tested` **Tested this period** (COUNT, live): Active entries whose last test ran in this period.
- Trends (2):
  - [ ] `env_activity` **Added and tested** (COUNT; series `env_new_entries` (New entries), `env_tested` (Tested)): Entries added, beside entries whose last test fell in each step.
  - [ ] `env_growth` **Entries over time** (COUNT; series `env_entries` (Entries)): How many entries existed at the end of each step.
- Breakdowns (5):
  - [ ] `env_by_category` **Entries per service** (COUNT, all time): slices named by the data.
  - [ ] `env_test_health` **Last test result** (COUNT, all time, ordered): slices `PASSING` Passing, `FAILING` Failing, `UNTESTED` Never tested.
  - [ ] `env_status` **Entry status** (COUNT, all time, ordered): slices `DEFAULT` Active default, `ACTIVE` Active, not default, `INACTIVE` Switched off.
  - [ ] `env_test_age` **Last tested** (COUNT, all time, ordered): slices `tested_7d` Within 7 days, `tested_30d` 8–30 days ago, `tested_90d` 31–90 days ago, `tested_older` Over 90 days ago, `tested_never` Never.
  - [ ] `env_by_portal` **Entries per portal** (COUNT, all time): slices named by the data.
- Leaderboard (1):
  - [ ] `env_entry_health` **Which credentials work**: name column "Entry". Every active entry and what its last Test said, failing and never tested first. Empty text: "No active entries in Tech > Environment Variables yet."
- [ ] Series labels: `env_tested` Tested.
- [ ] Leaderboard column labels: `env_result` Last test, `env_tested_days_ago` Days since tested, `env_portals` Portals.

### API performance (`/tech/api`)

- KPI tiles (10):
  - [ ] `api_requests` **Requests** (COUNT): GraphQL requests the API answered in this period, as counted by the GraphQL Monitor.
  - [ ] `api_failed_requests` **Failed requests** (COUNT, lower is better): Requests that answered with at least one error.
  - [ ] `api_error_rate` **Error rate** (PERCENT, lower is better): Share of requests that answered with at least one error.
  - [ ] `api_p50` **Median response time** (DURATION, lower is better): Half of all requests were answered within this time.
  - [ ] `api_p95` **p95 response time** (DURATION, lower is better): The time 95% of requests were answered within.
  - [ ] `api_p99` **p99 response time** (DURATION, lower is better): The time 99% of requests were answered within. The slowest 1% took longer.
  - [ ] `api_cache_rate` **Answered from cache** (PERCENT): Share of requests the response cache answered without running the operation.
  - [ ] `api_operations` **Operations called** (COUNT): Different GraphQL operations that received at least one request in this period.
  - [ ] `api_rate_limit_blocks` **Rate-limit blocks** (COUNT, lower is better): Times the rate limiter refused a caller. The same caller refused by the same rule again within 10 seconds counts once.
  - [ ] `api_monitored_breaches` **Monitored breaches** (COUNT, lower is better): Times a caller went over a limit on a monitor-only rule, so the request still went through. Repeats within 10 seconds count once.
- Trends (3):
  - [ ] `api_traffic` **Traffic** (COUNT; series `api_requests` (Requests), `api_failed_requests` (Failed requests)): Requests and failed requests in each step.
  - [ ] `api_latency` **Response times** (DURATION; series `api_p50` (Median response time), `api_p95` (p95 response time), `api_p99` (p99 response time)): p50, p95 and p99 of every request answered in each step.
  - [ ] `api_rate_limiting` **Rate limiting** (COUNT; series `api_rate_limit_blocks` (Rate-limit blocks), `api_monitored_breaches` (Monitored breaches)): Rate-limit blocks and monitored breaches recorded in each step.
- Breakdowns (5):
  - [ ] `api_busiest_operations` **Busiest operations** (COUNT): slices named by the data.
  - [ ] `api_latency_bands` **Requests by response time** (COUNT, ordered): slices `lat_under_100` Under 100 ms, `lat_100_300` 100 to 300 ms, `lat_300_1000` 300 ms to 1 s, `lat_1000_3000` 1 to 3 s, `lat_over_3000` Over 3 s.
  - [ ] `api_errors_by_code` **Errors by code** (COUNT): slices named by the data.
  - [ ] `api_requests_by_client` **Requests by client** (COUNT): slices named by the data.
  - [ ] `api_top_blocked_callers` **Most blocked callers** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `api_slowest_operations` **Slowest operations**: name column "Operation". The ten operations with the highest p95 response time in this period. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `api_requests` Requests, `api_error_rate` Error rate, `api_p50` p50, `api_p95` p95, `api_p99` p99.

### Server (`/tech/server`)

- KPI tiles (12):
  - [ ] `srv_cpu_avg` **Average CPU** (PERCENT, lower is better): Host CPU use, averaged over every five-minute sample in this period.
  - [ ] `srv_cpu_peak` **Peak CPU** (PERCENT, lower is better): The highest CPU use any five-minute sample recorded in this period.
  - [ ] `srv_memory_avg` **Average memory** (PERCENT, lower is better): Host memory in use, averaged over every five-minute sample in this period.
  - [ ] `srv_disk_used` **Disk used** (PERCENT, lower is better): Share of the host disk in use at the last sample of this period.
  - [ ] `srv_event_loop_p99` **Event-loop delay (p99)** (DURATION, lower is better): How long the API's event loop was held up at the 99th percentile, averaged over the samples in this period.
  - [ ] `srv_api_p95` **API p95 response time** (DURATION, lower is better): The time 95% of API requests were answered within, weighted by the traffic each sample carried.
  - [ ] `srv_errors_5xx` **5xx errors** (COUNT, lower is better): API responses with a 5xx server error status in this period.
  - [ ] `srv_uptime` **API uptime** (PERCENT): Share of the status page's checks of the API that succeeded in this period.
  - [ ] `srv_probe_failures` **Failed status checks** (COUNT, lower is better): Status page checks of any monitored service that failed in this period.
  - [ ] `srv_error_logs` **Error logs** (COUNT, lower is better): Error logs the server, portals and apps wrote in this period.
  - [ ] `srv_warn_logs` **Warning logs** (COUNT, lower is better): Warning logs the server, portals and apps wrote in this period, when warnings are kept in Tech > Telemetry > Logs Settings.
  - [ ] `srv_status_reports` **Status reports** (COUNT, lower is better): Problems people reported on the status page in this period.
- Trends (3):
  - [ ] `srv_resources` **Resource use** (PERCENT; series `srv_cpu_avg` (Average CPU), `srv_memory_avg` (Average memory), `srv_disk_used` (Disk used)): Average CPU and memory in each step, and disk used at its end.
  - [ ] `srv_latency` **Response times** (DURATION; series `srv_api_avg` (Average response time), `srv_api_p95` (API p95 response time), `srv_event_loop_p99` (Event-loop delay (p99))): Average and p95 API response time, and the event-loop delay, in each step.
  - [ ] `srv_errors` **Errors** (COUNT; series `srv_errors_5xx` (5xx errors), `srv_error_logs` (Error logs), `srv_warn_logs` (Warning logs)): 5xx responses, error logs and warning logs in each step.
- Breakdowns (4):
  - [ ] `srv_error_sources` **Error logs by source** (COUNT): slices named by the data.
  - [ ] `srv_probe_failures_by_service` **Failed checks by service** (COUNT): slices named by the data.
  - [ ] `srv_reports_by_impact` **Status reports by problem** (COUNT): slices `CANNOT_ACCESS` Cannot access, `ERRORS` Errors, `SLOW` Slow, `LOGIN` Login, `PAYMENT` Payment, `OTHER` Other.
  - [ ] `srv_reports_by_status` **Status reports by status** (COUNT): slices `NEW` New, `IN_PROGRESS` In progress, `RESOLVED` Resolved, `CLOSED` Closed.
- Leaderboard (1):
  - [ ] `srv_containers` **Heaviest containers**: name column "Container". The ten containers with the highest memory peak in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `srv_api_avg` Average response time.
- [ ] Leaderboard column labels: `srv_container_cpu_avg` Average CPU, `srv_container_cpu_peak` Peak CPU, `srv_container_memory_avg` Average memory, `srv_container_memory_peak` Peak memory.

### Logs (`/tech/logs`)

- KPI tiles (15):
  - [ ] `log_entries` **Log entries** (COUNT): Rows written to every log below in this period, all logs together.
  - [ ] `log_problems` **Problems logged** (COUNT, lower is better): Error logs, failed AI calls, failed image checks, failed emails and WhatsApp messages, failed payments and high-risk pod changes in this period. **Generic:** gift card, coin and pod monitoring problems are dropped.
  - [ ] `log_problem_rate` **Problem rate** (PERCENT, lower is better): Problems as a share of the rows in the logs that can go wrong. Ledgers such as coins and gift cards are left out. **Generic:** only the logs dashapp keeps.
  - [ ] `log_telemetry` **Telemetry logs** (COUNT): Warnings and errors the server, the apps and the consoles reported in this period. Better direction is set per log source.
  - [ ] `log_rate_limit` **Rate-limit blocks** (COUNT): Requests a rate-limit rule blocked, or would have blocked in monitor mode, in this period. Better direction is set per log source.
  - [ ] `log_openai` **OpenAI calls** (COUNT): Requests the platform made to OpenAI in this period. Better direction is set per log source.
  - [ ] `log_ai_monitoring` **AI image checks** (COUNT): Uploaded images sent for an AI safety check in this period. Better direction is set per log source.
  - [ ] `log_email` **Emails** (COUNT): Emails the platform tried to send in this period, whatever became of them. Better direction is set per log source.
  - [ ] `log_whatsapp` **WhatsApp messages** (COUNT): Automatic WhatsApp messages the platform tried to send in this period. Better direction is set per log source.
  - [ ] `log_payment` **Payments** (COUNT): Payments started in this period, whatever became of them. Better direction is set per log source.
  - [ ] `log_refund` **Refunds** (COUNT): Payments refunded in full or in part in this period. Better direction is set per log source.
  - **Dropped** (Duncit-only: gift cards): `log_gift_card` **Gift card transactions**.
  - **Dropped** (Duncit-only: Duncit Coins): `log_coin` **Coin transactions**.
  - [ ] `log_policy` **Policy acceptances** (COUNT): Times a member accepted a policy in this period. Better direction is set per log source.
  - **Dropped** (Duncit-only: pod monitoring): `log_pod_audit` **Pod monitoring**.
- Trends (7):
  - [ ] `log_volume` **Log volume** (COUNT; series `log_entries` (Log entries), `log_problems` (Problems logged)): Rows written to every log in each step, and how many of them were problems.
  - [ ] `log_tech` **Tech logs** (COUNT; series built by a helper in the server file): Telemetry logs, the errors among them, and rate-limit blocks in each step.
  - [ ] `log_ai` **AI logs** (COUNT; series built by a helper in the server file): OpenAI calls, the ones that failed, and AI image checks in each step.
  - [ ] `log_comms` **Communication logs** (COUNT; series `log_sends_failed` (Failed sends)): Emails and WhatsApp messages tried in each step, and how many of them failed.
  - [ ] `log_money` **Payment logs** (COUNT; series built by a helper in the server file): Payments started, the ones that failed, and refunds in each step.
  - **Dropped** (Duncit-only: coin and gift card ledgers): `log_ledgers` **Coin and gift card logs**.
  - [ ] `log_trust` **Legal and pod monitoring logs** (COUNT; series built by a helper in the server file): Policy acceptances, pod changes recorded for review, and the high-risk ones in each step. **Generic:** policy acceptances only; pod monitoring series are dropped.
- Breakdowns (14):
  - [ ] `log_by_source` **Log entries by log** (COUNT): slices `telemetry` Telemetry, `rate_limit` Rate-limit blocks, `openai` OpenAI calls, `ai_monitoring` AI image checks, `email` Emails, `whatsapp` WhatsApp, `payment` Payments, `refund` Refunds, `gift_card` Gift cards, `coin` Coins, `policy` Policy acceptances, `pod_audit` Pod monitoring. **Generic:** the gift_card, coin and pod_audit slices are dropped.
  - [ ] `log_problems_by_source` **Problems by log** (COUNT): slices `telemetry` Telemetry, `rate_limit` Rate-limit blocks, `openai` OpenAI calls, `ai_monitoring` AI image checks, `email` Emails, `whatsapp` WhatsApp, `payment` Payments, `refund` Refunds, `gift_card` Gift cards, `coin` Coins, `policy` Policy acceptances, `pod_audit` Pod monitoring. **Generic:** the gift_card, coin and pod_audit slices are dropped.
  - [ ] `log_telemetry_status` **Telemetry logs by level** (COUNT): slices `error` Error, `warn` Warning, `info` Info, `debug` Debug.
  - [ ] `log_rate_limit_status` **Rate-limit blocks by mode** (COUNT): slices `ENFORCE` Blocked, `MONITOR` Monitored only.
  - [ ] `log_openai_status` **OpenAI calls by result** (COUNT): slices `SUCCESS` Succeeded, `FAILED` Failed, `SKIPPED` Skipped.
  - [ ] `log_ai_monitoring_status` **AI image checks by result** (COUNT): slices `PENDING` Pending, `COMPLETED` Checked, `FAILED` Failed, `SKIPPED` Skipped.
  - [ ] `log_email_status` **Emails by result** (COUNT): slices `SENT` Sent, `SKIPPED` Skipped, `FAILED` Failed.
  - [ ] `log_whatsapp_status` **WhatsApp messages by result** (COUNT): slices `SENDING` Sending, `SENT` Sent, `SKIPPED` Skipped, `FAILED` Failed.
  - [ ] `log_payment_status` **Payments by status** (COUNT): slices `PENDING` Pending, `SUCCESS` Paid, `FAILED` Failed, `REFUNDED` Refunded.
  - [ ] `log_refund_status` **Refunds by kind** (COUNT): slices `REFUNDED` Full refund, `SUCCESS` Partial refund.
  - **Dropped** (Duncit-only: gift cards): `log_gift_card_status` **Gift card transactions by kind**.
  - **Dropped** (Duncit-only: Duncit Coins): `log_coin_status` **Coin transactions by kind**.
  - [ ] `log_policy_status` **Policy acceptances by how they were given** (COUNT): slices `SIGNUP_FORM` Signup form, `GOOGLE_SIGNUP` Google sign-up, `APPLE_SIGNUP` Apple sign-up, `ACCOUNT` From the account, `BRAND_CONSENT` Brand consent.
  - **Dropped** (Duncit-only: pod monitoring): `log_pod_audit_status` **Pod monitoring by AI risk**.
- [ ] Series labels: `log_telemetry_errors` Errors, `log_openai_failed` Failed calls, `log_sends_failed` Failed sends, `log_payment_failed` Failed payments, `log_pod_high_risk` High-risk changes.

### Uploads (`/tech/uploads`)

- KPI tiles (9):
  - [ ] `upl_files` **Files stored** (COUNT, live): Files stored right now, deleted ones left out.
  - [ ] `upl_bytes` **Space used** (BYTES, lower is better, live): Size of the files stored right now.
  - [ ] `upl_vps_share` **On the VPS** (PERCENT): Share of the stored space that is on the Duncit VPS. The rest is on ImageKit. **Generic:** share on each of the org's file stores.
  - [ ] `upl_uploaded` **Files uploaded** (COUNT): Files uploaded in this period, including ones deleted since.
  - [ ] `upl_uploaded_bytes` **Size uploaded** (BYTES): Size of the files uploaded in this period.
  - [ ] `upl_avg_size` **Average file size** (BYTES, lower is better): Average size of the files uploaded in this period.
  - [ ] `upl_uploaders` **People uploading** (COUNT): Different signed-in people who uploaded a file in this period.
  - [ ] `upl_deleted` **Files deleted** (COUNT, lower is better): Files deleted in this period, whenever they were uploaded.
  - [ ] `upl_sessions_failed` **Failed large uploads** (COUNT, lower is better, live): One-time links and uploads sent in parts that failed or ran out of time. Only about a day is kept.
- Trends (3):
  - [ ] `upl_activity` **Uploads and deletions** (COUNT; series `upl_uploaded` (Files uploaded), `upl_deleted` (Files deleted)): Files uploaded and files deleted in each step.
  - [ ] `upl_volume` **Size uploaded** (BYTES; series `upl_uploaded_bytes` (Size uploaded)): Size of the files uploaded in each step.
  - [ ] `upl_stores` **Where uploads went** (COUNT; series `upl_to_imagekit` (ImageKit), `upl_to_vps` (VPS)): Files sent to ImageKit and to the VPS in each step.
- Breakdowns (6):
  - [ ] `upl_by_kind` **Files by kind** (COUNT, all time): slices `IMAGE` Images, `VIDEO` Videos, `AUDIO` Audio, `DOCUMENT` Documents, `ARCHIVE` Archives, `OTHER` Other.
  - [ ] `upl_by_store` **Space by store** (BYTES, all time): slices `IMAGEKIT` ImageKit, `VPS` VPS. **Generic:** the engine's file stores, not ImageKit and the VPS.
  - [ ] `upl_by_surface` **Files by app** (COUNT, all time): slices `PORTALS` Consoles, `MOBILE` Mobile app, `MWEB` mWeb, `MCP` MCP, `SYSTEM` System.
  - [ ] `upl_by_source` **How files arrived** (COUNT, all time): slices `UPLOAD` Uploaded, `IMPORT` Copied from a link, `REEL_EXPORT` Reel export, `APP_BUILD` App build, `MCP` Sent through MCP, `BACKFILL` Found in the store.
  - [ ] `upl_sessions` **Recent links and uploads in parts** (COUNT, all time, ordered): slices `OPEN` Open, `PROCESSING` Being stored, `COMPLETED` Completed, `FAILED` Failed or expired, `CANCELLED` Cancelled.
  - [ ] `upl_relocations` **Latest Media Organizer run** (COUNT, all time, ordered): slices `PENDING` Waiting to move, `DONE` Moved, `IN_PLACE` Already in place, `SHARED` Used by several owners, `FAILED` Could not be moved, `ROLLED_BACK` Moved back.
- Leaderboard (1):
  - [ ] `upl_origins` **Where files come from**: name column "App or console". The ten apps and consoles that uploaded the most files in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `upl_to_imagekit` ImageKit, `upl_to_vps` VPS.
- [ ] Leaderboard column labels: `upl_uploaded` Files, `upl_uploaded_bytes` Size, `upl_images` Images, `upl_videos` Videos, `upl_deleted_since` Deleted since.

### Background jobs (`/tech/background-jobs`)

- KPI tiles (12):
  - [ ] `job_running` **Jobs running** (COUNT, live): Long jobs running right now.
  - [ ] `job_finished` **Jobs finished** (COUNT, live): Jobs that ended in the last 7 days, whatever the outcome. Older ones are not kept.
  - [ ] `job_failed` **Jobs failed** (COUNT, lower is better): Jobs that stopped with an error in the last 7 days.
  - [ ] `job_run_time` **Average job time** (DURATION, lower is better, live): How long the jobs completed in the last 7 days took, start to end.
  - [ ] `job_backups` **Database backups** (COUNT): Backups this server started in this period. Archives uploaded by hand are left out.
  - [ ] `job_backup_success` **Backups that worked** (PERCENT): Share of the backups that ended in this period that succeeded.
  - [ ] `job_backup_age` **Newest backup** (DAYS, lower is better, live): How long ago the newest successful backup was finished.
  - [ ] `job_backup_size` **Newest backup size** (BYTES, live): Size of the newest successful backup.
  - [ ] `job_backup_time` **Average backup time** (DURATION, lower is better): How long a successful backup took in this period, start to end.
  - [ ] `job_clones` **Copies to staging** (COUNT): Copies of production into staging started in this period.
  - [ ] `job_clones_failed` **Copies failed** (COUNT, lower is better): Copies into staging started in this period that failed.
  - [ ] `job_restores` **Restores** (COUNT, lower is better): Database restores started in this period.
- Trends (3):
  - [ ] `job_backups` **Backups** (COUNT; series `job_backups_succeeded` (Succeeded), `job_backups_failed` (Failed)): Backups that succeeded and failed in each step.
  - [ ] `job_backup_sizes` **Backup size** (BYTES; series `job_avg_backup_size` (Average size)): Average size of the successful backups in each step.
  - [ ] `job_copies` **Copies and restores** (COUNT; series `job_clones` (Copies to staging), `job_restores` (Restores)): Copies into staging and database restores started in each step.
- Breakdowns (5):
  - [ ] `job_by_kind` **Jobs on record by kind** (COUNT): slices `BULK_DELETE` Bulk delete, `AI_TRANSLATE` AI translation, `MEDIA_ORGANIZE` Media Organizer, `EMAIL_VERIFY` Email validation, `LEAD_QUALITY_RECALC` Lead score recalculation, `LEAD_DISCOVERY` Lead search, `CLICKSTREAM_DELETE` Clickstream data deletion.
  - [ ] `job_by_status` **Jobs on record by outcome** (COUNT, all time, ordered): slices `RUNNING` Running, `COMPLETED` Completed, `FAILED` Failed, `CANCELLED` Cancelled.
  - [ ] `job_backup_status` **Backups by outcome** (COUNT, ordered): slices `RUNNING` Running, `SUCCEEDED` Succeeded, `FAILED` Failed.
  - [ ] `job_backup_trigger` **How backups started** (COUNT): slices `SCHEDULED` On schedule, `MANUAL` By hand, `UPLOADED` Uploaded archive.
  - [ ] `job_clone_status` **Copies to staging by outcome** (COUNT, ordered): slices `RUNNING` Running, `SUCCEEDED` Succeeded, `FAILED` Failed.
- Leaderboard (1):
  - [ ] `job_people` **Who runs jobs**: name column "Staff member". The ten people with the most jobs on record. Finished jobs are kept for 7 days. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `job_backups_succeeded` Succeeded, `job_backups_failed` Failed, `job_avg_backup_size` Average size.
- [ ] Leaderboard column labels: `job_started` Jobs, `job_completed` Completed, `job_failed` Failed, `job_rows` Rows done, `job_run_time` Average time.

### MCP

- Duncit: `analytics_entity_analytics` (DATABASE, ENV_KEYS, API_PERFORMANCE, SERVER, LOGS, UPLOADS, BACKGROUND_JOBS).
- [ ] dashapp: `analytics_dashboard` with each area.

### dashapp today

Status: **missing**.

- Gaps:
  - [ ] All seven boards.
  - [ ] Engine metrics with no source today: collection sizes per org, host CPU, memory and disk samples, a job-run log, and file upload events.

---

## Group 10: costing-security-testing-dashboards — WhatsApp and OpenAI costs, SonarQube, Sign-in security and the five testing dashboards

Routes: `/costing/whatsapp` (WHATSAPP_COSTS), `/costing/openai` (OPENAI_COSTS), `/security/sonarqube` (SONARQUBE, readers add TECH_MANAGER and TESTS_MANAGER), `/security/sign-in` (SIGN_IN_SECURITY), `/testing/unit-coverage` (TEST_COVERAGE), `/testing/stress` (STRESS_TESTS), `/testing/e2e` (E2E_TESTS), `/testing/unit-runs` (UNIT_TESTS), `/testing/manual` (MANUAL_TESTS).

Sources:

- `portals/analytics/src/pages/entity-analytics/platform-copy/` `whatsapp-costs.ts`, `openai-costs.ts`, `sonarqube.ts`, `sign-in-security.ts`, `coverage.ts`, `stress.ts`, `e2e.ts`, `unit-tests.ts`, `manual-tests.ts`
- `server/src/modules/platform/analytics/entity/` `whatsappCosts.analytics.ts`, `openaiCosts.analytics.ts`, `sonar.*` (with `sonar.links.ts`, `sonar.workspaces.ts`), `signInSecurity.*` (with `signInSecurity.sections.ts`), `coverage.analytics.ts`, `stress.*`, `e2e.*`, `unitTests.*`, `manualTests.*` (with `manualTests.sections.ts`)

Size: 0 own components. 9 dashboards and 9 copy files.

dashapp source:

- analytics `costs` module (messaging and ai categories) and analytics `test-runs` module (unit, e2e and stress runs from CI).
- `communications` portal: `messages` with their cost.
- `ai` portal: `usage`.
- `tech` portal: `login-verifications`, `issues`.
- `admin` portal: sign-ins.
- An `integrations` code-quality provider, which does not exist yet.

### WhatsApp costs (`/costing/whatsapp`)

- KPI tiles (8):
  - [ ] `wa_cost_spend` **WhatsApp spend** (CURRENCY, lower is better): What the WhatsApp messages sent in this period cost, each at the rate it was sent at.
  - [ ] `wa_cost_per_day` **Spend per day** (CURRENCY, lower is better): This period's WhatsApp spend divided by its days.
  - [ ] `wa_cost_messages` **Billed messages** (COUNT): WhatsApp messages that went out in this period. Failed and skipped ones are not billed.
  - [ ] `wa_cost_per_100` **Cost per 100 messages** (CURRENCY, lower is better): What a hundred messages cost on average in this period.
  - [ ] `wa_cost_automatic_spend` **Automatic messages** (CURRENCY, lower is better): Spend on messages Duncit sent by itself, with one-time codes and tests.
  - [ ] `wa_cost_campaign_spend` **Marketing campaigns** (CURRENCY, lower is better): Spend on marketing campaigns created in this period.
  - [ ] `wa_cost_campaigns` **Campaigns sent** (COUNT): Marketing campaigns created in this period that sent at least one message.
  - [ ] `wa_cost_zero_rate` **Sent at no charge** (COUNT, lower is better): Messages sent at a zero rate: a free category, or one AiSensy never reported. Check the rate card if these should cost something.
- Trends (2):
  - [ ] `wa_cost_spend` **WhatsApp spend** (CURRENCY; series `wa_cost_automatic_spend` (Automatic messages), `wa_cost_campaign_spend` (Marketing campaigns)): What the automatic messages and the marketing campaigns cost in each step.
  - [ ] `wa_cost_messages` **Billed messages** (COUNT; series `wa_cost_automatic_messages` (Automatic messages), `wa_cost_campaign_messages` (Campaign messages)): Automatic and campaign messages that went out in each step.
- Breakdowns (4):
  - [ ] `wa_cost_by_category` **Spend by template category** (CURRENCY): slices `MARKETING` Marketing, `UTILITY` Utility, `AUTHENTICATION` Authentication, `SERVICE` Service.
  - [ ] `wa_cost_messages_by_category` **Messages by template category** (COUNT): slices `MARKETING` Marketing, `UTILITY` Utility, `AUTHENTICATION` Authentication, `SERVICE` Service.
  - [ ] `wa_cost_by_source` **Spend by where messages come from** (CURRENCY): slices `AUTOMATIC` Automatic messages, `CAMPAIGNS` Marketing campaigns, `OTP` One-time codes, `TESTS` Tests.
  - [ ] `wa_cost_messages_by_source` **Messages by where they come from** (COUNT): slices `AUTOMATIC` Automatic messages, `CAMPAIGNS` Marketing campaigns, `OTP` One-time codes, `TESTS` Tests.
- Leaderboard (1):
  - [ ] `wa_cost_items` **Where the money went**: name column "Message or campaign". The ten automatic messages and campaigns that cost the most in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `wa_cost_automatic_messages` Automatic messages, `wa_cost_campaign_messages` Campaign messages.
- [ ] Leaderboard column labels: `cost_messages` Messages, `cost_spend` Spend, `cost_share` Share of spend.

### OpenAI costs (`/costing/openai`)

- KPI tiles (7):
  - [ ] `oai_cost_spend` **OpenAI spend** (USD, lower is better): What this period's OpenAI requests cost in US dollars, at the rate card in force when each was made.
  - [ ] `oai_cost_per_day` **Spend per day** (USD, lower is better): This period's OpenAI spend divided by its days.
  - [ ] `oai_cost_requests` **Requests** (COUNT): Requests the platform made to OpenAI in this period, including ones that failed.
  - [ ] `oai_cost_per_1k_requests` **Cost per 1,000 requests** (USD, lower is better): What a thousand requests cost on average in this period.
  - [ ] `oai_cost_tokens` **Tokens** (COUNT): Input and output tokens together in this period.
  - [ ] `oai_cost_per_1m_tokens` **Cost per million tokens** (USD, lower is better): The blended rate this period paid for a million tokens, across every model.
  - [ ] `oai_cost_unpriced` **Unpriced requests** (COUNT, lower is better): Answered requests counted at zero because their cost is not known: the model has no rate on the OpenAI dashboard, or it is billed by the minute or character, like voice. The spend above is short by these.
- Trends (2):
  - [ ] `oai_cost_spend` **OpenAI spend** (USD; series `oai_cost_spend` (OpenAI spend)): What the OpenAI requests in each step cost, in US dollars.
  - [ ] `oai_cost_tokens` **Tokens** (COUNT; series `ai_input_tokens`, `ai_output_tokens`): Input and output tokens in each step — what the spend is made of.
- Breakdowns (2):
  - [ ] `oai_cost_by_model` **Spend by model** (USD): slices named by the data.
  - [ ] `oai_cost_by_module` **Spend by area** (USD): slices named by the data.
- Leaderboard (1):
  - [ ] `oai_cost_tasks` **Costliest tasks**: name column "Task". The ten OpenAI tasks that cost the most in this period. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `cost_requests` Requests, `cost_tokens` Tokens.

### SonarQube (`/security/sonarqube`)

- KPI tiles (8):
  - [ ] `sonar_security_issues` **Security issues** (COUNT, lower is better): Open issues that affect security, in the last scan.
  - [ ] `sonar_hotspots` **Hotspots to review** (COUNT, lower is better): Security-sensitive code SonarQube asks a person to look at.
  - [ ] `sonar_hotspots_reviewed` **Hotspots reviewed** (PERCENT): Share of security hotspots a person has already reviewed.
  - [ ] `sonar_security_rating` **Security grade** (GRADE, lower is better): SonarQube’s security rating, from A (best) to E.
  - [ ] `sonar_reliability_issues` **Reliability issues** (COUNT, lower is better): Open issues that can make the code behave wrongly.
  - [ ] `sonar_maintainability_issues` **Maintainability issues** (COUNT, lower is better): Open issues that make the code harder to change.
  - [ ] `sonar_duplication` **Duplicated lines** (PERCENT, lower is better): Share of lines that are repeated elsewhere in the code.
  - [ ] `sonar_gate_failing` **Failing gate conditions** (COUNT, lower is better, live): Quality gate conditions the last scan failed. Zero means the gate passed.
- Trends (2):
  - [ ] `sonar_security` **Security over time** (COUNT; series built by a helper in the server file): Security issues and hotspots left standing after each scan.
  - [ ] `sonar_quality` **Reliability and maintainability over time** (COUNT; series built by a helper in the server file): Open reliability and maintainability issues after each scan.
- Breakdowns (4):
  - [ ] `sonar_issues_by_quality` **Open issues by quality** (COUNT, all time, ordered): slices `SECURITY` Security, `RELIABILITY` Reliability, `MAINTAINABILITY` Maintainability.
  - [ ] `sonar_issues_by_severity` **Open issues by severity** (COUNT, all time, ordered): slices `BLOCKER` Blocker, `HIGH` High, `MEDIUM` Medium, `LOW` Low, `INFO` Info.
  - [ ] `sonar_top_rules` **Rules with the most issues** (COUNT, all time): slices named by the data.
  - [ ] `sonar_issues_by_area` **Open issues by area** (COUNT, all time): slices named by the data.
- Leaderboard (1):
  - [ ] `sonar_workspaces` **Workspaces with the most issues**: name column "Workspace". The ten workspaces with the most open issues in the last scan. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `issues` Open issues, `security_issues` Security, `hotspots` Hotspots, `reliability_issues` Reliability, `maintainability_issues` Maintainability, `lines_of_code` Lines of code.

### Sign-in security (`/security/sign-in`)

- KPI tiles (12):
  - [ ] `sec_logins` **Sign-ins** (COUNT): Successful sign-ins in this period, on every app and console. Only 90 days are kept.
  - [ ] `sec_accounts` **Accounts signing in** (COUNT): Different accounts that signed in during this period.
  - [ ] `sec_portal_logins` **Console sign-ins** (COUNT): Sign-ins made on a console in this period.
  - [ ] `sec_two_factor` **Authenticator apps** (COUNT, live): Accounts that use an authenticator app right now.
  - [ ] `sec_locked` **Locked accounts** (COUNT, lower is better, live): Accounts locked right now after too many wrong authenticator codes.
  - [ ] `sec_checks` **Security checks** (COUNT): Security Verifications answered on the consoles in this period, refusals included. Only 180 days are kept.
  - [ ] `sec_check_rate` **Checks passed** (PERCENT): Share of the checks in this period that let the person in.
  - [ ] `sec_requests` **Location exceptions asked** (COUNT, lower is better): Requests for another way to verify, made in this period by people who did not share a location.
  - [ ] `sec_requests_waiting` **Exceptions waiting** (COUNT, lower is better, live): Requests waiting for a decision right now.
  - [ ] `sec_request_wait` **Time to decide** (DURATION, lower is better): How long the requests decided in this period had waited, on average.
  - [ ] `sec_codes_sent` **Codes in the last hour** (COUNT, live): One-time codes sent in the last hour. Older ones are not kept.
  - [ ] `sec_code_rate` **Codes used** (PERCENT): Share of the codes sent in the last hour that were typed correctly.
- Trends (3):
  - [ ] `sec_signins` **Sign-ins** (COUNT; series `sec_logins` (Sign-ins), `sec_portal_logins` (Console sign-ins)): All sign-ins, and the ones made on a console, in each step.
  - [ ] `sec_check_results` **Security checks** (COUNT; series `sec_verified` (Passed with a location), `sec_exceptions` (Passed by exception), `sec_denied` (Location declined)): Checks passed with a location, passed by exception and refused in each step.
  - [ ] `sec_request_flow` **Location exceptions** (COUNT; series `sec_requests` (Location exceptions asked), `sec_requests_decided` (Decided)): Requests made and decided in each step.
- Breakdowns (6):
  - [ ] `sec_by_method` **Sign-ins by method** (COUNT): slices `EMAIL` Email and password, `GOOGLE` Google, `APPLE` Apple, `OTP` One-time code, `TRUECALLER` Truecaller. **Generic:** the sign-in methods the org enables.
  - [ ] `sec_by_surface` **Sign-ins by place** (COUNT): slices `NATIVE` Mobile app, `MWEB` mWeb, `PORTAL` Consoles, `WEBSITE` Websites, `OTHER` Other or not recorded.
  - [ ] `sec_check_result` **Security checks by result** (COUNT, ordered): slices `VERIFIED` Passed with a location, `EXCEPTION_APPROVED` Passed by exception, `LOCATION_DENIED` Location declined.
  - [ ] `sec_request_status` **Exceptions by status** (COUNT, ordered): slices `PENDING` Waiting, `APPROVED` Approved, not used yet, `REJECTED` Rejected, `USED` Approved and used, `EXPIRED` Approved, then expired.
  - [ ] `sec_location_error` **Why no location was shared** (COUNT): slices `PERMISSION_DENIED` Permission refused, `POSITION_UNAVAILABLE` Location not available, `TIMEOUT` Took too long, `UNSUPPORTED` Browser cannot share it.
  - [ ] `sec_codes_by_channel` **Codes in the last hour by channel** (COUNT, all time): slices `SMS` SMS, `WHATSAPP` WhatsApp, `EMAIL` Email.
- Leaderboard (1):
  - [ ] `sec_consoles` **Consoles by security checks**: name column "Console". The ten consoles with the most checks in this period and how they went. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `sec_verified` Passed with a location, `sec_exceptions` Passed by exception, `sec_denied` Location declined, `sec_requests_decided` Decided.
- [ ] Leaderboard column labels: `sec_checks` Checks, `sec_verified` With a location, `sec_exceptions` By exception, `sec_denied` Declined, `sec_check_rate` Passed.

### Unit coverage (`/testing/unit-coverage`)

- KPI tiles (8):
  - [ ] `cov_overall` **Coverage** (PERCENT): Lines and branches the unit tests run, as SonarQube measures it.
  - [ ] `cov_lines` **Line coverage** (PERCENT): Share of coverable lines the unit tests run.
  - [ ] `cov_branches` **Branch coverage** (PERCENT): Share of branches — each side of an if — the unit tests take.
  - [ ] `cov_new_code` **New code coverage** (PERCENT): Coverage of the code changed since the new-code baseline. This is what the quality gate checks.
  - [ ] `cov_uncovered_lines` **Uncovered lines** (COUNT, lower is better): Coverable lines no unit test runs.
  - [ ] `cov_uncovered_conditions` **Uncovered branches** (COUNT, lower is better): Branches no unit test takes.
  - [ ] `cov_lines_to_cover` **Lines to cover** (COUNT): Every line a unit test could run.
  - [ ] `cov_full_workspaces` **Workspaces at 100%** (COUNT, live): Workspaces whose unit tests run every line and branch.
- Trends (2):
  - [ ] `cov_trend` **Coverage over time** (PERCENT; series built by a helper in the server file): Coverage after each scan.
  - [ ] `cov_uncovered` **Uncovered code over time** (COUNT; series built by a helper in the server file): Uncovered lines and branches after each scan.
- Breakdowns (3):
  - [ ] `cov_by_area` **Coverage by area** (PERCENT, all time): slices named by the data.
  - [ ] `cov_bands` **Workspaces by coverage** (COUNT, all time, ordered): slices `cov_0_49` Under 50%, `cov_50_79` 50–79%, `cov_80_99` 80–99%, `cov_100` 100%.
  - [ ] `cov_uncovered_by_area` **Uncovered lines by area** (COUNT, all time): slices named by the data.
- Leaderboard (1):
  - [ ] `cov_workspaces` **Coverage by workspace**: name column "Workspace". Every workspace with code to test, the most uncovered lines first. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `coverage` Coverage, `line_coverage` Lines, `branch_coverage` Branches, `uncovered_lines` Uncovered lines, `lines_to_cover` Lines to cover.

### Stress tests (`/testing/stress`)

- KPI tiles (8):
  - [ ] `stress_runs` **Runs** (COUNT): Stress runs started in this period.
  - [ ] `stress_completion_rate` **Completed** (PERCENT): Share of finished runs that ran to the end rather than being aborted or failing.
  - [ ] `stress_peak_users` **Peak virtual users** (COUNT): The most simulated users any run reached.
  - [ ] `stress_peak_rps` **Peak requests per second** (DECIMAL): The highest request rate any run reached.
  - [ ] `stress_p95` **p95 response time** (DURATION, lower is better): The time 95% of requests were answered within, averaged over the runs.
  - [ ] `stress_error_rate` **Error rate** (PERCENT, lower is better): Share of requests that failed, averaged over the runs.
  - [ ] `stress_requests` **Requests sent** (COUNT): Every request the runs sent, added up.
  - [ ] `stress_safe_users` **Safe concurrent users** (COUNT): What the newest verdict says the platform holds comfortably at once.
- Trends (3):
  - [ ] `stress_runs` **Runs by outcome** (COUNT; series `stress_completed` (Completed), `stress_aborted` (Aborted), `stress_failed` (Failed)): Runs started in each step, by how they ended.
  - [ ] `stress_latency` **Response times** (DURATION; series `stress_p50` (p50), `stress_p95` (p95), `stress_p99` (p99)): p50, p95 and p99, averaged over the runs started in each step.
  - [ ] `stress_load` **Load reached** (COUNT; series `stress_peak_users` (Peak virtual users), `stress_peak_rps` (Peak requests per second)): The most virtual users and requests per second any run in each step reached.
- Breakdowns (3):
  - [ ] `stress_status` **Runs by outcome** (COUNT, ordered): slices `COMPLETED` Completed, `ABORTED` Aborted, `FAILED` Failed, `LIVE` Still running.
  - [ ] `stress_verdict` **Verdict** (COUNT, ordered): slices `HEALTHY` Healthy, `STRAINED` Strained, `OVERLOADED` Overloaded, `INCONCLUSIVE` Inconclusive, `NONE` No verdict.
  - [ ] `stress_scale` **Runs by size** (COUNT, ordered): slices `scale_1_50` Up to 50 users, `scale_51_200` 51–200 users, `scale_201_500` 201–500 users, `scale_501_plus` Over 500 users.
- Leaderboard (1):
  - [ ] `stress_endpoints` **Slowest endpoints under load**: name column "Endpoint". The ten endpoints with the highest p95 across the runs in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `stress_completed` Completed, `stress_aborted` Aborted, `stress_failed` Failed, `stress_p50` p50, `stress_p95` p95, `stress_p99` p99.
- [ ] Leaderboard column labels: `requests` Requests, `error_rate` Error rate, `p95` p95, `p99` p99.

### E2E tests (`/testing/e2e`)

- KPI tiles (8):
  - [ ] `e2e_runs` **Runs** (COUNT): E2E runs started in this period.
  - [ ] `e2e_run_pass_rate` **Runs passed** (PERCENT): Share of finished runs where every suite passed.
  - [ ] `e2e_tests` **Tests run** (COUNT): Test cases executed across every run.
  - [ ] `e2e_test_pass_rate` **Tests passed** (PERCENT): Share of test cases that passed.
  - [ ] `e2e_failed_tests` **Failed tests** (COUNT, lower is better): Test cases that failed, added up across runs.
  - [ ] `e2e_skipped_tests` **Skipped tests** (COUNT, lower is better): Test cases that were skipped, added up across runs.
  - [ ] `e2e_avg_duration` **Average run time** (DURATION, lower is better): How long a finished run took, start to end.
  - [ ] `e2e_suites_failed` **Failed suites** (COUNT, lower is better): Suites that went red, added up across runs.
- Trends (3):
  - [ ] `e2e_runs` **Runs passed and failed** (COUNT; series `e2e_runs_passed` (Passed), `e2e_runs_failed` (Failed)): Finished runs started in each step.
  - [ ] `e2e_test_results` **Test results** (COUNT; series `e2e_tests_passed` (Passed), `e2e_failed_tests` (Failed), `e2e_skipped_tests` (Skipped)): Passed, failed and skipped tests in each step.
  - [ ] `e2e_duration` **Run time** (DURATION; series `e2e_avg_duration` (Average run time)): Average run time of the runs finished in each step.
- Breakdowns (4):
  - [ ] `e2e_status` **Runs by outcome** (COUNT, ordered): slices `SUCCESS` Passed, `FAILED` Failed, `RUNNING` Running, `QUEUED` Queued.
  - [ ] `e2e_trigger` **How runs started** (COUNT, ordered): slices `SCHEDULE` Schedule, `PORTAL` Tech portal, `MANUAL` Manual.
  - [ ] `e2e_branch` **Runs by branch** (COUNT): slices named by the data.
  - [ ] `e2e_suite_failures` **Failed runs by suite** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `e2e_suites` **Suites**: name column "Suite". Every suite that ran in this period, least reliable first. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `e2e_runs_passed` Passed, `e2e_runs_failed` Failed, `e2e_tests_passed` Passed, `e2e_failed_tests` Failed, `e2e_skipped_tests` Skipped.
- [ ] Leaderboard column labels: `runs` Runs, `pass_rate` Pass rate, `tests` Tests, `failed_tests` Failed tests, `avg_duration` Avg run time.

### Unit test runs (`/testing/unit-runs`)

- KPI tiles (10):
  - [ ] `utr_runs` **Runs** (COUNT): Unit test runs recorded in this period.
  - [ ] `utr_run_pass_rate` **Runs passed** (PERCENT): Share of finished runs that passed. A running or cancelled run is neither.
  - [ ] `utr_cancelled` **Runs cancelled** (COUNT, lower is better): Runs that were cancelled, or closed because they went quiet.
  - [ ] `utr_tests` **Tests run** (COUNT): Tests reported across every run.
  - [ ] `utr_test_pass_rate` **Tests passed** (PERCENT): Share of the tests that passed, out of those that passed or failed.
  - [ ] `utr_failed_tests` **Failed tests** (COUNT, lower is better): Tests that failed, added up across runs.
  - [ ] `utr_skipped_tests` **Skipped tests** (COUNT, lower is better): Tests that were skipped, added up across runs.
  - [ ] `utr_suites_failed` **Failed suites** (COUNT, lower is better): Test suites that failed, added up across runs.
  - [ ] `utr_avg_duration` **Average run time** (DURATION, lower is better): How long a finished run took, start to end.
  - [ ] `utr_line_coverage` **Line coverage** (PERCENT): Lines covered in the newest finished run that measured any. SonarQube has its own page.
- Trends (3):
  - [ ] `utr_runs` **Runs by outcome** (COUNT; series `utr_runs_passed` (Passed), `utr_runs_failed` (Failed), `utr_cancelled` (Runs cancelled)): Runs that passed, failed and were cancelled in each step.
  - [ ] `utr_results` **Test results** (COUNT; series `utr_tests_passed` (Passed tests), `utr_failed_tests` (Failed tests), `utr_skipped_tests` (Skipped tests)): Passed, failed and skipped tests in each step.
  - [ ] `utr_duration` **Run time** (DURATION; series `utr_avg_duration` (Average run time)): Average run time of the finished runs in each step.
- Breakdowns (6):
  - [ ] `utr_status` **Runs by outcome** (COUNT): slices `QUEUED` Queued, `RUNNING` Running, `PASSED` Passed, `FAILED` Failed, `CANCELLED` Cancelled.
  - [ ] `utr_trigger` **How runs started** (COUNT): slices `PUSH` Code push, `SCHEDULE` On schedule, `PORTAL` From the console, `MANUAL` By hand.
  - [ ] `utr_workflow` **Runs by workflow** (COUNT): slices `SONAR` SonarQube scan, `COVERAGE` Coverage run.
  - [ ] `utr_branch` **Runs by branch** (COUNT): slices named by the data.
  - [ ] `utr_workspace_status` **Workspace results** (COUNT): slices `PASSED` Passed, `FAILED` Failed, `ERROR` No results, `REUSED` Reused from an earlier run, `NO_TESTS` No tests.
  - [ ] `utr_failures` **Failed tests by workspace** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `utr_workspaces` **Least reliable workspaces**: name column "Workspace". The ten workspaces whose suites failed most often in this period. A reused result is not a run. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `utr_runs_passed` Passed, `utr_runs_failed` Failed, `utr_tests_passed` Passed tests.
- [ ] Leaderboard column labels: `utr_times_run` Runs, `utr_run_pass_rate` Runs passed, `utr_failed_tests` Failed tests, `utr_avg_duration` Average time, `utr_line_coverage` Line coverage.

### Manual tests (`/testing/manual`)

- KPI tiles (11):
  - [ ] `man_cases` **Cases** (COUNT, live): Cases on the board right now.
  - [ ] `man_pass_rate` **Pass rate** (PERCENT): Share of the cases in a passed or failed column that passed, right now.
  - [ ] `man_open_bugs` **Open bugs** (COUNT, lower is better, live): Bugs on the board that are not in a passed column.
  - [ ] `man_overdue` **Overdue cases** (COUNT, lower is better, live): Cases whose due day has passed and that have neither passed nor failed.
  - [ ] `man_created` **Cases added** (COUNT): Cases added to the board in this period.
  - [ ] `man_executed` **Cases run** (COUNT, live): Cases that last landed in a passed or failed column in this period. Only the last time is kept.
  - [ ] `man_reports` **Regression reports** (COUNT): Reports built in this period, one for each automated run with an earlier run to compare.
  - [ ] `man_clean_rate` **Clean reports** (PERCENT): Share of the reports that found nothing newly broken.
  - [ ] `man_regressed` **Regressed tests** (COUNT, lower is better): Tests that passed before and fail now, added up across reports.
  - [ ] `man_new_failing` **New tests failing** (COUNT, lower is better): New tests that fail, added up across reports.
  - [ ] `man_fixed` **Fixed tests** (COUNT): Tests that failed before and pass now, added up across reports.
- Trends (3):
  - [ ] `man_activity` **Cases added and run** (COUNT; series `man_created` (Cases added), `man_executed` (Cases run)): Cases added to the board and cases run in each step.
  - [ ] `man_report_results` **Regression reports** (COUNT; series `man_reports_clean` (Clean), `man_reports_regressed` (Newly broken)): Clean reports and reports with something newly broken in each step.
  - [ ] `man_test_changes` **What the reports found** (COUNT; series `man_regressed` (Regressed tests), `man_new_failing` (New tests failing), `man_fixed` (Fixed tests)): Tests that regressed, new tests that fail and tests that were fixed in each step.
- Breakdowns (6):
  - [ ] `man_by_category` **Cases by status** (COUNT): slices `TODO` To do, `IN_PROGRESS` In progress, `IN_REVIEW` In review, `PASSED` Passed, `FAILED` Failed, `BLOCKED` Blocked.
  - [ ] `man_by_priority` **Cases by priority** (COUNT): slices `LOWEST` Lowest, `LOW` Low, `MEDIUM` Medium, `HIGH` High, `HIGHEST` Highest.
  - [ ] `man_by_type` **Cases by type** (COUNT): slices `TEST_CASE` Test case, `BUG` Bug, `REGRESSION` Regression, `EXPLORATORY` Exploratory, `TASK` Task.
  - [ ] `man_by_surface` **Cases by app** (COUNT): slices named by the data.
  - [ ] `man_report_kind` **Reports by kind of run** (COUNT): slices `UNIT` Unit tests, `E2E` E2E tests.
  - [ ] `man_buckets` **What the reports found** (COUNT): slices `REGRESSED` Regressed, `FIXED` Fixed, `STILL_FAILING` Still failing, `NEW_FAILING` New and failing, `NEW_TESTS` New tests, `REMOVED_TESTS` Removed tests.
- Leaderboard (1):
  - [ ] `man_testers` **Testers**: name column "Tester". The ten people with the most cases, how those stand now, and how many they ran in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `man_reports_clean` Clean, `man_reports_regressed` Newly broken.
- [ ] Leaderboard column labels: `man_assigned` Cases, `man_passed` Passed, `man_failed` Failed, `man_blocked` Blocked, `man_executed` Run.

### MCP

- Duncit: `analytics_entity_analytics` (each entity).
- [ ] dashapp: `analytics_dashboard` with each area.
- [ ] dashapp: the `test-runs` and `costs` modules are covered by the generic record tools (`list_records`, `create_record` and the rest).

### dashapp today

Status: **shallow**.

- `Dashboards.tsx` `Costs` and `boards.rs` `costs()`: total, AI and messaging spend, from the `costs` module.
- `Dashboards.tsx` `Testing` and `boards.rs` `testing()`, with suite tabs for unit, e2e and stress: run pass rate, test pass rate, failed tests, coverage, stress error rate and p95, from the `test-runs` module.
- Gaps:
  - [ ] The per-message WhatsApp cost tiles: billed messages, per day, zero-rated messages, and the split by category and campaign.
  - [ ] OpenAI cost by model and feature.
  - [ ] SonarQube (needs a code-quality integration).
  - [ ] Sign-in security.
  - [ ] Manual tests (a test-case and test-run module).
  - [ ] Each testing tile, trend, breakdown and leaderboard listed above that `boards.rs` `testing()` does not compute.

---

## Group 11: product-explorer — Product overview, Screens, Clickstream, Events, and event ingest

Routes: `/product/overview` (PRODUCT dashboard), `/product/screens`, `/product/clickstream`, `/product/events` (`portals/analytics/src/pages/product/routes.tsx`).

Sources:

- `portals/analytics/src/pages/product/`
  - Shared: `ProductPage.tsx`, `ProductFilterBar.tsx`, `useProductFilter.ts`, `DetailDrawer.tsx`, `EventTimeline.tsx`, `labels.ts`, `page-copy.ts`, `product-trend.ts`, `queries.ts`, `routes.tsx`
  - Screens: `screens/ScreensPage.tsx`, `screens/ScreenDetail.tsx`, `screens/screen-columns.ts`
  - Clickstream: `clickstream/ClickstreamPage.tsx`, `clickstream/ElementDetail.tsx`, `clickstream/element-columns.ts`
  - Events: `events/EventsPage.tsx`, `events/EventDetail.tsx`, `events/event-columns.ts`
- `portals/analytics/src/pages/entity-analytics/platform-copy/product.ts`
- Server: `server/src/modules/platform/analytics/product/`
  - `product.resolver.ts`, `product.schema.ts`, `product.filter.ts`
  - `product.screens.ts`, `product.elements.ts`, `product.events.ts`, `product.details.ts`
  - `product.counts.ts`, `product.series.ts`, `product.identity.ts`
- Server: `server/src/modules/platform/analytics/entity/product.analytics.ts`, `product.data.ts`
- Server: `server/src/modules/platform/analytics/`
  - `analytics.ingest.ts`, `analytics.privacy.ts`, `analytics.validator.ts`
  - `appEvent.model.ts`, `appEvent.platform.ts`, `appSession.model.ts`, `appSession.rollup.ts`
  - `analytics.retention.ts`, `activeUser.model.ts`

Size: 13 components (4 shared, 3 Screens, 3 Clickstream, 3 Events) plus 6 helpers.

### Shared Product frame

- [ ] `ProductPage`: a page header (title, subtitle, actions), then a standing info alert (the page's note on how its numbers are counted), then the body. Copy comes from `page-copy.ts`: title, subtitle and note for screens, clickstream, funnels, retention, sessions, timeSpent, users and events.
- [ ] `ProductFilterBar`: the same `PeriodControls` as the dashboards (presets, month, custom range) and the platform select.
- [ ] `useProductFilter`: sends `{days}` or `{from, to}`, plus `platform`.
- [ ] `DetailDrawer`: anchored right, full width on mobile and 640 px on desktop.
  - Title and subtitle, which break long words.
  - A close button.
  - Its own loading and error states.
  - `role="region"` with an aria-label.
- [ ] `EventTimeline`: a dense list, oldest to newest as given.
  - Each line shows: the event name in bold, then a CLIENT chip (default) or a SERVER chip (success), then the date and time, "screen · label", and "spent <duration>".
  - Its empty text reads "nothing yet".
  - A server outcome is marked apart from a click, so a tap on "Pay" never reads as a payment.
- [ ] `labels.ts`:
  - platform labels;
  - previous-screen counts, where an empty key is named "session start";
  - `asDuration`, `asPercent` and `asCount`, shared with the dashboard formats.

### Product overview (`/product/overview`, entity PRODUCT, platform filter, note)

Page note: counted from the app's own events on the web and native app, with each person's analytics consent. People who never allowed analytics are not counted.

- KPI tiles (16):
  - [ ] `prd_registered_users` **Registered members** (COUNT, live): Every member account that is not deleted, right now.
  - [ ] `prd_active_users` **Active people** (COUNT): People who used the app in the period: members, plus devices nobody has signed in on. A device someone signed in on counts as that member.
  - [ ] `prd_dau` **Daily active (average)** (DECIMAL): People active on a day, averaged over the days of the period.
  - [ ] `prd_wau` **Weekly active** (COUNT): People active in the last 7 days of the period.
  - [ ] `prd_mau` **Monthly active** (COUNT): People active in the last 30 days of the period.
  - [ ] `prd_new_users` **New people** (COUNT): People the app had never seen before the period began (over the 13 months it keeps).
  - [ ] `prd_returning_users` **Returning people** (COUNT): Active people who had used the app before the period began.
  - [ ] `prd_new_devices` **New devices** (COUNT): Devices whose first tracked event falls in the period — first opens, as far as tracking can tell. Store installs are not shown: they need the stores’ own reports.
  - [ ] `prd_sessions` **Sessions** (COUNT): App sessions that began in the period. A session ends after 30 minutes without activity.
  - [ ] `prd_avg_session` **Average session** (DURATION): From the first event of a session to its last. A session of one event lasts 0.
  - [ ] `prd_screens_per_session` **Screens per session** (DECIMAL): Screen views per session, on average.
  - [ ] `prd_conversion_rate` **Paying members** (PERCENT): Of the signed-in members active in the period, the share who paid for something in it — counted from payments the server confirmed, never from a tap on Pay.
  - [ ] `prd_d1_retention` **Day 1 retention** (PERCENT): Of the people new in the period, the share who came back the next day. Shown once a cohort has reached that day.
  - [ ] `prd_d7_retention` **Day 7 retention** (PERCENT): Of the people new in the period, the share active again exactly 7 days later.
  - [ ] `prd_d30_retention` **Day 30 retention** (PERCENT): Of the people new in the period, the share active again exactly 30 days later. Appears once a cohort is 30 days old.
  - [ ] `prd_churn_rate` **Churn** (PERCENT, lower is better): Of the people active in the period before, the share not seen at all in this one.
- Trends (2):
  - [ ] `prd_people_trend` **People using the app** (COUNT; series built by a helper in the server file): Active, new and returning people in each day, week or month of the period.
  - [ ] `prd_sessions_trend` **Sessions** (COUNT; series built by a helper in the server file): App sessions begun in each day, week or month.
- Breakdowns (5):
  - [ ] `prd_platforms` **Sessions by platform** (COUNT): slices `ios` iOS app, `android` Android app, `web` App on the web, `mweb` mWeb.
  - [ ] `prd_app_versions` **Sessions by app version** (COUNT): slices named by the data.
  - [ ] `prd_device_types` **Sessions by device** (COUNT): slices `phone` Phone, `tablet` Tablet, `desktop` Desktop.
  - [ ] `prd_os_versions` **Sessions by OS version** (COUNT): slices named by the data.
  - [ ] `prd_entry_screens` **Where sessions begin** (COUNT): slices named by the data.
- Leaderboard (1):
  - [ ] `prd_top_screens` **Most viewed screens**: name column "Screen". The ten screens with the most views in the period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `prd_series_active` Active, `prd_series_new` New, `prd_series_returning` Returning, `prd_series_sessions` Sessions, `prd_series_views` Views, `prd_series_users` People, `prd_series_clicks` Presses, `prd_series_time_total` Time in app, `prd_series_time_avg_daily` Average per member per day.
- [ ] Leaderboard column labels: `prd_col_views` Views, `prd_col_users` People, `prd_col_avg_time` Avg time, `prd_col_exit_rate` Exit rate.

### Screens (`/product/screens`)

- [ ] DuncitTable in server mode, tableId `analytics-product-screens`. Search placeholder "search screens". Default sort views descending. Empty text. A row click opens the screen's detail drawer (`screens/ScreensPage.tsx`).
- [ ] Columns (`screens/screen-columns.ts`). All are sortable; "filterable" means the server can filter on the column.
  - Screen: text, flex 2.
  - Views: number, filterable.
  - Unique users: number, filterable.
  - Avg time: duration, not filterable.
  - Total time: duration, hidden by default.
  - Entries: number, not filterable.
  - Exits: number, not filterable.
  - Exit rate: percent, filterable.
  - Bounce rate: percent, not filterable.
- [ ] Screen detail drawer (`screens/ScreenDetail.tsx`):
  - Subtitle "N views · avg time".
  - A trend chart of two series, views and people, per bucket.
  - Four distribution cards: "Came from" (previous screens, where empty is "session start"), "Went next" (next screens), "Pressed" (elements) and "Platforms".
- [ ] Server rules (`product/product.screens.ts`, `product.details.ts`):
  - Avg time is foreground time per view. The next screen view, or the app going to the background, closes the time.
  - Exit rate is the share of the screen's views that ended a session.
  - Bounce rate is the share of sessions that began on the screen and saw nothing else.
  - The list is read from the events, so a new screen appears the day someone opens it.
  - Distinct people are stitched: a device someone signed in on counts as that member (`product.identity.ts`).

### Clickstream (`/product/clickstream`)

- [ ] DuncitTable in server mode, tableId `analytics-product-clickstream`. Row id is screen + key. Default sort clicks descending. Search. A row click opens the element drawer (`clickstream/ClickstreamPage.tsx`).
- [ ] Columns (`clickstream/element-columns.ts`):
  - Element name: not filterable.
  - Element id: hidden, not sortable.
  - Screen: filterable.
  - Element type: filterable.
  - Clicks.
  - Unique users.
  - Repeat clicks: not filterable.
  - Screen views: not filterable.
  - CTR (percent).
- [ ] Element detail drawer (`clickstream/ElementDetail.tsx`):
  - Title is the element name or key.
  - Subtitle "on screen · clicks · people".
  - A trend chart of clicks and people.
  - A platforms distribution card.
- [ ] Server rules (`product/product.elements.ts`):
  - The element key is its id, or its label when it has no id. So the same "Join" on two screens is two rows.
  - CTR = clicks / views of the screen it sits on, in the same period and narrowing.
  - Repeat clicks = clicks - unique users.

### Events (`/product/events`)

- [ ] A distribution card, "How often each event happens": the top 12 event names of the period (`productEventNames`). Its empty text and loading text are shown as needed.
- [ ] DuncitTable in server mode, tableId `analytics-product-events`. Default sort time descending. Search. A row click opens the event drawer (`events/EventsPage.tsx`).
- [ ] Pinned URL filters: `?user=` and `?session=` add `user_id eq` and `session_id eq` external filters. These are the links Sessions and Users open.
- [ ] Columns (`events/event-columns.ts`):
  - Time: a date column with date and time.
  - Event: text.
  - Screen: text.
  - Element: not sortable, not filterable.
  - Element id: hidden, not sortable.
  - Platform: an enum filter with the platform options.
  - App version: not sortable.
  - Person: shows the user id or "visitor". Not sortable, not filterable.
  - Session: hidden, not sortable.
- [ ] Event detail drawer (`events/EventDetail.tsx`):
  - Info rows: time, screen, previous screen, element, element id, element type, element text, duration, platform, app version, person (or "visitor"), device, session and path. An empty value shows an em dash.
  - A "Properties" block: pretty-printed JSON, or the raw text when it is not JSON.
- [ ] Server rules (`product/product.events.ts`):
  - Rows from before the event taxonomy carry only their coarse `event_type`, which reads as the names it maps to.
  - `productEventNames` and `productScreenNames` are the period's names with counts, most frequent first.

### Event ingest and storage (server)

- [ ] Ingest (`analytics.ingest.ts`, `analytics.validator.ts`):
  - At most 50 events a batch.
  - Event name matches `^[a-z][a-z0-9_]{1,63}$`.
  - Platforms: ios, android, web, mweb, crm_android and crm_ios. The CRM ones are Duncit's staff app and are dropped.
  - One upsert per (device, client event id), so a resent batch stores nothing twice.
  - A device clock up to 5 minutes ahead is accepted; beyond that the event is stamped now. Events older than 7 days are dropped. A duration over 6 hours is a clock jump.
  - The network metadata switch stores network fields only while it is on.
- [ ] Privacy (`analytics.privacy.ts`):
  - A property whose name holds a secret word (card number, OTP, password and so on) is never stored.
  - Content keys (`message`, `body`, `content`, `text`, `comment`, `note`, `query_text`) are never stored.
  - Property keys match `^[a-z][a-z0-9_]{0,39}$`. At most 20 properties, each text at most 200 characters.
  - Emails become `[email]`. Runs of 4 or more digits become `#`.
  - Text is walked token by token, with no backtracking regex.
- [ ] Event model (`appEvent.model.ts`):
  - Fields: user_id (null for a visitor), device_id, event_type (PAGE_VIEW, IMPRESSION, CLICK, TOUCH, EVENT), event_name, client_event_id, session_id, platform, app_version, screen_name, previous_screen, element id, type, name and text, path, duration_ms, metadata, micro, occurred_at.
  - `data_class`: BASIC is kept 395 days; RAW, PERFORMANCE and ERROR are the other classes.
- [ ] Session rollup (`appSession.model.ts`, `appSession.rollup.ts`):
  - A session is cut after 30 minutes without activity.
  - Its fields: started and ended, duration (first event to last), foreground_ms (each stretch capped at 30 minutes), events, screen views, clicks, error count, frustration count, entry and exit screen, and entry_at and exit_at.
  - A member who signs in mid-session owns the session from then on.
  - The rollup also notes phones seen for the first time, for App Downloads.
- [ ] Retention sweep (`analytics.retention.ts`): events, sessions and daily active pings are kept 395 days and swept daily, first sweep 15 minutes after boot.
- [ ] Daily active pings (`activeUser.model.ts`): `recordActivePing` per device, user and day.

### MCP

- Duncit tools: `analytics_product_screens_table`, `analytics_product_screen`, `analytics_product_elements_table`, `analytics_product_element`, `analytics_product_events_table`, `analytics_product_event_names`, `analytics_product_screen_names`, and `analytics_entity_analytics` (PRODUCT). All are read-only. The apps' own `recordAppEvents`, `recordAppEvent` and `recordActivePing` are denylisted.
- dashapp must expose:
  - [ ] `analytics_screens`: read; period, platform, sort and page.
  - [ ] `analytics_screen`: read; one screen's detail.
  - [ ] `analytics_elements`: read.
  - [ ] `analytics_element`: read.
  - [ ] `analytics_events`: read; filters for name, user, session and screen, paged.
  - [ ] `analytics_event`: read; one event with its properties.
  - [ ] `analytics_event_names`: read.
  - [ ] `analytics_dashboard` with area `product`.
  - [ ] Ingestion keys stay out of MCP, as in Duncit: an agent never sends events.

### dashapp today

Status: **shallow**.

- Web: `platform/portals/analytics/web/src/ProductOverview.tsx`, `Screens.tsx` (Screens and Clickstream), `Events.tsx` and `Tracking.tsx` (sources and ingestion keys).
- Server: `platform/portals/analytics/server/src/product.rs` (identity stitching, screen rows, screen time, element rows, count series), `ingest.rs` (batch rules, redaction, session rollup), `store.rs` and `routes.rs` (`/analytics/ingest`, `.../product`, `.../events`, `.../screens`, `.../elements`).
- Gaps:
  - [ ] Server-side paging, sorting, per-column filters, column chooser and saved table state on all three tables. dashapp reads a capped list and shows a "truncated" note.
  - [ ] Screens: show the Entries, Exits and Total time (hidden by default) columns. `ScreenRow` in `product.rs` already computes them, but `Screens.tsx` shows only screen, views, people, average time, exit rate and bounce rate.
  - [ ] Screens detail in a drawer opened by the row, with distribution bars. `Screens.tsx` draws the same trend and the four lists (came from, went to, clicked here, platforms) as plain count lists under the table.
  - [ ] Clickstream: the per-element detail drawer (trend of clicks and people, platforms). dashapp shows one overall clicks trend only.
  - [ ] Events: dashapp lists event names with one name's trend and latest sends. Duncit is a per-event table (time, event, screen, element, platform, app version, person, session) with `?user=` and `?session=` pins and an event drawer that shows every field and the properties JSON.
  - [ ] Product overview: d1, d7 and d30 retention, churn, the paying-members rate, new devices, WAU and MAU, and screens per session tiles; breakdowns by app version, device type, OS version and entry screen; the top-screens leaderboard with exit rate.
  - [ ] Product MCP tools.

---

## Group 12: product-people — Sessions, Users and Time spent

Routes: `/product/sessions`, `/product/users` (with `?user=`), `/product/time-spent`.

Sources:

- `portals/analytics/src/pages/product/sessions/SessionsPage.tsx`, `SessionDetail.tsx`, `session-columns.ts`
- `portals/analytics/src/pages/product/users/UsersPage.tsx`, `UserSearch.tsx`, `UserProfileCard.tsx`, `UserAppTimeCard.tsx`, `UserTimeline.tsx`
- `portals/analytics/src/pages/product/time-spent/TimeSpentPage.tsx`, `TimeSpentSummary.tsx`, `time-spent-columns.ts`, `time-spent-copy.ts`
- Server: `server/src/modules/platform/analytics/product/`
  - `product.sessions.ts`, `product.users.ts`, `product.timeline.ts`, `product.outcomes.ts`
  - `product.timeSpent.ts`, `product.timeSpent.calc.ts`, `product.timeSpent.access.ts`

Size: 12 components (3 Sessions, 5 Users, 4 Time spent).

### Sessions (`/product/sessions`)

- [ ] DuncitTable in server mode, tableId `analytics-product-sessions`. Default sort started descending. Search. A row click opens the session drawer.
- [ ] Columns (`sessions/session-columns.ts`):
  - Started: date and time.
  - Person: the user name, or "visitor". Not sortable, not filterable.
  - Platform: enum filter.
  - App version.
  - Duration.
  - Screens: screen views.
  - Events: not filterable.
  - Entry screen: not sortable.
  - Exit screen: not sortable.
- [ ] Session drawer (`sessions/SessionDetail.tsx`):
  - Title "Session" and subtitle the session id.
  - Info rows:
    - person, linked to `/product/users?user=<id>`, or "visitor";
    - platform, app version, duration, screens, entry screen, exit screen.
  - The event timeline (CLIENT events, with element name, id or text as the label, and spent time).
  - "Not found" when the id has no session.
- [ ] Server rules (`product/product.sessions.ts`):
  - A session is cut on the device after 30 minutes idle. Its length runs from the first event to the last, so a one-event session lasts 0.
  - At most 1000 events of a session come back.

### Users (`/product/users`)

- [ ] The member is in the URL (`?user=`), so sessions, events and time spent link straight here (`users/UsersPage.tsx`).
- [ ] With no member chosen, an info alert says "pick a member".
- [ ] Search (`users/UserSearch.tsx`):
  - An Autocomplete, debounced 300 ms, needing 2 or more characters.
  - It matches name, username, email, phone or id, and returns at most ten.
  - Contacts are shown masked, as "name · contact".
  - Messages: "type to search" and "no match".
- [ ] Profile (`users/UserProfileCard.tsx`):
  - A section card titled with the name (or id), subtitle the id.
  - Info rows: registered, first seen, last seen, platform, app version, city, country, first touch and last touch (the earliest and latest short-link click bound to the member).
  - Tiles: sessions, screen views, events, features used and payments completed.
  - **Dropped** (Duncit-only, pods): the pods created and pods joined tiles.
  - A "Top screens" distribution card (`top_features`).
- [ ] Time in app card (`users/UserAppTimeCard.tsx`):
  - Tiles:
    - today, last 7 days, this month, lifetime;
    - average per active day, with the hint "active N of 30 days";
    - average session, average per active month, last 30 days.
  - A Daily/Monthly toggle draws the trend: 30 daily bars or 12 monthly bars.
  - With no sessions, an info alert says so.
- [ ] Timeline (`users/UserTimeline.tsx`):
  - Newest first, 100 a page, with a "Load older" button that passes `before` = the last entry's time.
  - A kind filter:
    - All;
    - Screens (`screen_view`);
    - Clicks (`element_click`);
    - App (`app_open`, `app_background`, `app_foreground`);
    - Search (`search_performed`);
    - Outcomes (`signed_up`, `payment_succeeded`, `payment_failed`, `payment_refunded`).
  - Errors for the first page and for older pages.
- [ ] Server rules:
  - Membership: every signed-in event of the member, plus signed-out events on their devices (`product/product.users.ts` `memberEventMatch`).
  - Outcomes are read from the records that are the outcome, never from a click: sign-up, and payment paid, failed or refunded (`product.outcomes.ts`). The timeline merges them as SERVER entries (`product.timeline.ts`): default limit 100, max 300, outcomes read back to the oldest event on the page or a month.
  - Never shown: a chat message, a password or a payment credential.
  - `userAppTime` readers are SUPER_ADMIN, CITY_ADMIN (members of their own city only) and ANALYTICS_MANAGER (`product.timeSpent.access.ts`).

### Time spent (`/product/time-spent`)

- [ ] Eight tiles, each with a hint (`time-spent/TimeSpentSummary.tsx`): average daily per member, average monthly per member, average per member, average session, total time, active members, average days active, and sessions.
- [ ] Two trend cards: average daily time per member, and total time. Both are DURATION series on the window's buckets.
- [ ] Distribution: member-days by daily-time band: under 1 minute, 1 to 5, 5 to 15, 15 to 30 and 30 to 60 minutes, and over 60 (`time-spent-copy.ts` BAND_COPY).
- [ ] Distribution: time by platform, with durations formatted.
- [ ] A members table in server mode, tableId `analytics-product-time-spent-users` (`time-spent/time-spent-columns.ts`):
  - Columns: person (name or id), total time, average daily, active days, sessions, average session (not filterable), last seen.
  - Default sort total descending.
  - A row click goes to `/product/users?user=<id>`.
- [ ] Server rules (`product.timeSpent.ts`, `product.timeSpent.calc.ts`):
  - Only signed-in members on the member app's platforms count. Visitors and the staff app are left out.
  - A session's time is `foreground_ms`, or its span on older sessions. A session counts on the calendar day it began, in the admin zone.
  - Averages are over member-days.
  - The member card has 30 daily bars and 12 monthly bars.
  - The name search matches at most 500 members.

### MCP

- Duncit tools: `analytics_product_sessions_table`, `analytics_product_session`, `analytics_product_user`, `analytics_product_user_timeline`, `analytics_product_user_search`, `analytics_product_time_spent`, `analytics_product_time_spent_users_table` and `analytics_user_app_time`, all read.
- dashapp must expose:
  - [ ] `analytics_sessions`: read, paged.
  - [ ] `analytics_session`: read; with its events.
  - [ ] `analytics_user_search`: read.
  - [ ] `analytics_user`: read; profile and time.
  - [ ] `analytics_user_timeline`: read; kind and before.
  - [ ] `analytics_time_spent`: read.
  - [ ] `analytics_time_spent_members`: read, paged.

### dashapp today

Status: **shallow**.

- Web: `platform/portals/analytics/web/src/Sessions.tsx` (a session list and session dialog with timeline), `Users.tsx` (a people list, find by id, a profile dialog with a daily-time chart and latest steps) and `TimeSpent.tsx` (4 stats, 4 charts, a people table).
- Server: `product.rs` (`member_app_time`, `platform_shares`, `DAILY_BANDS`, `band_of`) and `routes.rs` (`.../sessions`, `.../sessions/{id}`, `.../users`, `.../users/{actor}`, `.../time-spent`).
- Gaps:
  - [ ] Server-side paging, filters and sort on the sessions, members and time-spent tables.
  - [ ] Detail as drawers, and URL-addressable users (`?user=`).
  - [ ] Person links from a session to the user, and from the user to their events.
  - [ ] User search by name, email or phone with masked contacts. dashapp finds by id only, because ingest carries no profile.
  - [ ] Profile facts: registered, city, country, first and last touch.
  - [ ] Profile tiles: features used, payments completed.
  - [ ] The monthly toggle and the full set of 8 time tiles.
  - [ ] Timeline kind filters and "load older" paging.
  - [ ] Server-confirmed outcomes in the timeline (from finance payments and sign-up events).
  - [ ] Time spent: the average monthly per member, active members, average days active and last seen tiles and columns.
  - [ ] Time spent: a row click to the user.
  - [ ] Product MCP tools.

---

## Group 13: product-funnels-retention — Funnels and Retention

Routes: `/product/funnels`, `/product/retention`.

Sources:

- `portals/analytics/src/pages/product/funnels/FunnelsPage.tsx`, `FunnelResult.tsx`
- `portals/analytics/src/pages/product/funnels/funnel-form/funnel-form.form.tsx`, `StepRow.tsx`, `funnel-form.types.tsx`, `index.tsx`
- `portals/analytics/src/pages/product/retention/RetentionPage.tsx`, `cohort-columns.tsx`
- Server: `server/src/modules/platform/analytics/product/product.funnel.ts`, `product.funnel.calc.ts`, `product.retention.ts`, `product.retention.calc.ts`, `product.outcomes.ts`

Size: 8 components.

### Funnels (`/product/funnels`)

- [ ] A "Funnel builder" section card holding the form (`funnels/FunnelsPage.tsx`). The steps are kept when the period or platform changes, and the result re-reads by itself.
- [ ] Form (`funnel-form/funnel-form.form.tsx`, `funnel-form.types.tsx`):
  - Steps: 2 to 8. Each step has a kind (SCREEN, EVENT, ELEMENT or OUTCOME) and a value, which is required and trimmed.
  - An "Add step" button (disabled at 8) adds a SCREEN step. Each row has a remove icon, disabled at 2 steps.
  - Window days: a number from 1 to 30, required. An empty box is NaN, so it shows the error rather than a silent 0.
  - A Run button, which shows loading while the funnel runs.
  - The step-count error shows as an alert.
- [ ] Step row (`funnel-form/StepRow.tsx`):
  - A kind select labelled "Step N kind".
  - The value:
    - OUTCOME: a select of outcomes (signed up, payment succeeded, payment failed, payment refunded). **Dropped** (Duncit-only): pod created, pod joined.
    - SCREEN: a free-solo Autocomplete over the period's screen names.
    - EVENT: a free-solo Autocomplete over the period's event names.
    - ELEMENT: free text.
- [ ] Starter funnel: `app_open` (EVENT), then signed up, then (dropped: pod joined), then payment succeeded (OUTCOMEs), with a 7-day window.
- [ ] Result (`funnels/FunnelResult.tsx`):
  - A "truncated" warning when the read was capped.
  - A distribution card, "Funnel (N-day window)", with the people who entered each step.
  - A table (client mode, page size 10) with these columns:
    - step, written "1. Kind: value";
    - entered;
    - from previous (%);
    - from start (%);
    - dropped;
    - median time from previous.
- [ ] Server rules:
  - Calculation (`product.funnel.calc.ts`):
    - A person enters at their FIRST step-1 occurrence in the period.
    - Each next step counts at its earliest occurrence at or after the step before, and no later than window after entry. Order is strict.
    - Conversion from previous and from start are percents. Dropped = previous step's people - this step's people. The median gap is in ms.
  - Reading (`product.funnel.ts`):
    - Platform and version narrow the client steps only; an outcome step is never narrowed.
    - At most 200,000 rows are read per client step, and the answer says it was truncated.
    - The default window is 7 days. A person who entered on the last day has the whole window, up to now.

### Retention (`/product/retention`)

- [ ] Controls (`retention/RetentionPage.tsx`):
  - the product filter bar;
  - a basis toggle: First seen or Signed up;
  - a granularity toggle: By day or By week (default week).
- [ ] When day is asked but the server answered by week (a period over 62 days), an info alert says "read by week".
- [ ] A cohort table, client mode, page size 50, its key changed by granularity (`retention/cohort-columns.tsx`):
  - First row: Average (a size-weighted average across cohorts).
  - Columns: cohort (a date), size, then one column per offset: D1, D3, D7, D14 and D30, or W1 to W8.
  - Heat cells: shade alpha 0.08 + value/100 (at most 0.85), with contrast text above 55%. "Not yet" is blank, never 0.
- [ ] Server rules (`product.retention.calc.ts`, `product.retention.ts`):
  - DAY cohorts use classic day-N retention: active again exactly N days later.
  - WEEK cohorts start on the Monday. Week N counts any activity in the Nth week after.
  - A cell whose day has not come yet is null.
  - Activity is any tracked event, narrowed by platform and version. Visitors are stitched to members by device.

### MCP

- Duncit tools: `analytics_product_funnel` (steps, window_days, filter) and `analytics_product_retention` (basis, granularity, filter), both read.
- dashapp must expose:
  - [ ] `analytics_funnel`: read; an ad-hoc steps list or a saved funnel id.
  - [ ] `analytics_retention`: read.
  - [ ] Saved funnels (`funnels` module) through the generic record tools.

### dashapp today

Status: **shallow**.

- Web: `platform/portals/analytics/web/src/Funnels.tsx` (a saved-funnel picker, steps as text lines `event:`, `screen:` and `element:`, "days to finish", a result chart and table) and `Retention.tsx` (a basis select, a weekly switch, a shaded cohort table with an average row).
- Server: `product.rs` (`parse_steps`, `check_steps`, `journey_of`, `compute_funnel`, `compute_retention`, `DAY_OFFSETS`, `WEEK_OFFSETS`).
- The `funnels` module saves funnels; Duncit does not.
- Gaps:
  - [ ] OUTCOME steps read from server records (sign-up, payment succeeded, failed or refunded, from finance events).
  - [ ] A row-per-step builder with a kind select and value autocomplete from the period's event and screen names, plus add and remove limits.
  - [ ] The starter funnel.
  - [ ] Truncation per step at 200,000 rows.
  - [ ] Retention: the "read by week" fallback note over 62 days.
  - [ ] Funnel and retention MCP tools.

---

## Group 14: alerts — Analytics alerts

Route: `/settings/alerts`.

Sources:

- `portals/analytics/src/pages/analytics-alerts/`
  - `AnalyticsAlertsPage.tsx`, `AlertsTable.tsx`, `AlertDialog.tsx`, `alert-errors.ts`, `queries.ts`, `useAlertActions.ts`
  - `analytics-alert/analytics-alert.form.tsx`, `TileFields.tsx`, `RuleFields.tsx`, `RecipientsField.tsx`, `analytics-alert.types.tsx`, `useDashboardTiles.ts`, `index.tsx`
- Server: `server/src/modules/platform/analytics/alerts/`
  - `analyticsAlert.model.ts`, `analyticsAlert.service.ts`, `analyticsAlert.check.ts`, `analyticsAlert.notice.ts`
  - `analyticsAlert.scheduler.ts`, `analyticsAlert.resolver.ts`, `analyticsAlert.schema.ts`

Size: 13 components and hooks (9 `.tsx`, 4 `.ts`).

### List

- [ ] A SectionCard with an "Add alert" button (`AnalyticsAlertsPage.tsx`).
- [ ] DuncitTable in client mode, tableId `analytics-alerts`. Search by name. Default sort name ascending. Empty text (`AlertsTable.tsx`).
- [ ] Columns:
  - Alert: the name, with the caption "tile · dashboard".
  - Rule: "condition threshold", with % for the change conditions.
  - Period: 7, 30, 90 or 365 days, as a label.
  - Recipients: "N people", plus "+ Slack".
  - State: an Active or Paused chip.
  - Last check: a status chip (OK, TRIGGERED or ERROR) with the error as a tooltip, and the time.
  - Actions: Check now (run icon), Edit, Remove.
- [ ] Error words (`alert-errors.ts`): TILE_GONE (the tile is no longer on its dashboard), NO_COMPARISON (no earlier figure), LOAD_FAILED (the dashboard could not be read).
- [ ] Remove asks first in a destructive confirm dialog (`useAlertActions.ts`).
- [ ] Check now toasts: ok; tripped and notified; tripped and not sent; error.

### Create and edit (`AlertDialog.tsx`, md; `analytics-alert/*`)

- [ ] Name: required, at most 120 characters.
- [ ] Dashboard: a select over every analytics page. Changing it clears the tile (`TileFields.tsx`).
- [ ] Tile: a select over that dashboard's KPIs, read by `useDashboardTiles` with `entityAnalytics(entity, days: 30)`. A tile is live when its previous is null. The tile is required.
- [ ] Condition: ABOVE, BELOW, RISES_BY or FALLS_BY. RISES_BY and FALLS_BY are disabled for a live tile (`RuleFields.tsx`).
- [ ] Threshold: required, a number. It must be greater than 0 for RISES_BY and FALLS_BY, and shows a % adornment for them.
- [ ] Period: days, a select of 7, 30, 90 or 365, default 7.
- [ ] Recipients (`RecipientsField.tsx`):
  - An Autocomplete with free-solo chips.
  - Pasted text is split on whitespace, commas and semicolons, then deduplicated.
  - Each must be a valid email. At most 20.
- [ ] Switches: Slack (post to the default channel) and Active (default true).
- [ ] An alert needs emails or Slack, or the form shows an error (`analytics-alert.types.tsx` refine).
- [ ] Defaults (`emptyAlert`). The form maps to and from the alert (`toAlertValues`, `toAlertInput`, where threshold is sent as a number).

### Server

- [ ] Model `AnalyticsAlert` (`analyticsAlert.model.ts`):
  - name, entity, kpi_key, condition, threshold, days, emails, slack, is_active, created_by;
  - last_checked_at, last_value, last_status (OK, TRIGGERED or ERROR), last_error, last_notified_at.
- [ ] The service validates input the same way as the form. An update resets the `last_*` fields (`analyticsAlert.service.ts`).
- [ ] Check (`analyticsAlert.check.ts`):
  - It loads the dashboard for `days` and finds the tile. A missing tile is TILE_GONE and a failed load is LOAD_FAILED.
  - changePct = (value - previous) / |previous| x 100. It is null when previous is null or 0, which gives NO_COMPARISON for the change conditions.
  - ABOVE trips when value > threshold. BELOW trips when value < threshold. RISES_BY trips when change >= threshold. FALLS_BY trips when -change >= threshold.
- [ ] Notices are sent on the first trip, then every 24 hours while the alert stays tripped. Check now forces a notice.
- [ ] Notice (`analyticsAlert.notice.ts`):
  - An `analytics-alert` email to each recipient, in their own locale. Variables: alert_name, tile_label, value_label, rule_label, change_label, period_label, details_url, recipient_name.
  - A Slack post to the default channel.
  - Currency comes from the finance settings.
- [ ] Scheduler (`analyticsAlert.scheduler.ts`):
  - Ticks every 5 minutes, first after 240 seconds.
  - Each active alert is checked at most hourly, and is claimed before it is read.
- [ ] GraphQL (`analyticsAlert.schema.ts`, `analyticsAlert.resolver.ts`):
  - Queries and mutations: `analyticsAlerts`, `createAnalyticsAlert`, `updateAnalyticsAlert`, `deleteAnalyticsAlert`, `checkAnalyticsAlertNow`, `setAnalyticsTarget`.
  - Role: ANALYTICS_ROLES. Targets use `entityReaders`.

### MCP

- Duncit tools:
  - `analytics_analytics_alerts`: read.
  - `analytics_create_analytics_alert`: write.
  - `analytics_update_analytics_alert`: write.
  - `analytics_delete_analytics_alert`: destructive, confirm.
  - `analytics_check_analytics_alert_now`: write, sends mail.
- dashapp:
  - [ ] Generic `list_records`, `get_record`, `create_record`, `update_record` and `delete_record` on module `alerts` already exist.
  - [ ] Add `analytics_alert_state`: read; last status, value, error and notified time for each alert.
  - [ ] Add `analytics_check_alert`: write; check now and report the verdict.
  - [ ] Add `analytics_alert_tiles`: read; the tiles of any dashboard, with live flags.

### dashapp today

Status: **shallow**.

- Web: `platform/portals/analytics/web/src/Alerts.tsx`. A status table (name, watches, status chip, last checked, Check now) above the generic `alerts` records list.
- Module `alerts` in `portal.json`: name; tile (a select of 23 fixed tiles over product, growth, revenue, costs and testing); condition (above, below, rises-by, falls-by); threshold; days; recipients (tags); active.
- Server: `platform/portals/analytics/server/src/alerts.rs`:
  - `judge`, `owes_notice`, `notice`, `claim`, `check`, `check_due`;
  - hourly checks with a claim, a notice at the trip and then daily;
  - state in `_alert_state`;
  - error codes tile-gone, no-comparison, load-failed and bad-condition.
  - Notices go to the `deliveries` module, which the Communications portal sends.
- Gaps:
  - [ ] Any tile of any dashboard: a dashboard select, then the tile from that board's live tiles. dashapp has 23 fixed tiles.
  - [ ] Disable change conditions for live tiles, and require threshold > 0 for change conditions.
  - [ ] Validate recipients: valid emails, at most 20, paste-splitting chips, deduplicated.
  - [ ] A Slack channel switch, posting through the Communications `slack-messages` module.
  - [ ] The rule "emails or Slack required".
  - [ ] Table columns: period, recipient count with "+ Slack", an active chip, and a last-check chip with the error tooltip.
  - [ ] Edit and remove in the row, with a destructive confirm, and a custom alert dialog in place of the generic record form.
  - [ ] Notices in the recipient's locale, an HTML template with details link, value, rule, change and period labels, and the currency from finance settings.
  - [ ] Reset the last state on edit, and record `created_by`.
  - [ ] Alert MCP extension tools.

---

## Group 15: mails — Analytics mails (scheduled reports)

Route: `/settings/analytics-mails`.

Sources:

- `portals/analytics/src/pages/analytics-mails/`
  - `AnalyticsMailsPage.tsx`, `ScheduleCard.tsx`, `SubscribersCard.tsx`, `SubscribersTable.tsx`, `SubscriberDialog.tsx`, `useSubscriberActions.ts`, `queries.ts`, `weekdays.ts`
  - `analytics-mail-schedule/analytics-mail-schedule.form.tsx`, `analytics-mail-schedule.types.tsx`, `index.tsx`
  - `analytics-mail-subscriber/analytics-mail-subscriber.form.tsx`, `DashboardPicker.tsx`, `analytics-mail-subscriber.types.tsx`, `index.tsx`
- Server: `server/src/modules/platform/analytics/mail/`
  - `analyticsMail.model.ts`, `analyticsMail.service.ts`, `analyticsMail.send.ts`, `analyticsMail.scheduler.ts`
  - `analyticsMail.report.ts`, `analyticsMail.html.ts`, `analyticsMail.pdf.ts`, `analyticsMail.summary.ts`, `analyticsMail.notice.ts`
  - `analyticsMail.pages.ts`, `analyticsMail.copy.ts`, `analyticsMail.format.ts`
  - `analyticsMail.resolver.ts`, `analyticsMail.schema.ts`

Size: 15 components and hooks (12 `.tsx`, 3 `.ts`).

### Schedule card

- [ ] Enabled switch. While it is off, an info alert says sending is paused (`ScheduleCard.tsx`, `analytics-mail-schedule.form.tsx`).
- [ ] Time of day: a TimePicker in `HH:mm`. The hint shows the platform zone. Default `09:00` (`DEFAULT_SEND_TIME`, `TIME_OF_DAY_PATTERN`).
- [ ] Weekday: a select of 0 to 6, Sunday first, named through `Intl` (`weekdays.ts`). Default 1. Used only by weekly subscribers.
- [ ] Save refetches the subscriptions, because next-send times change.

### Subscribers card

- [ ] An Add button. DuncitTable, tableId `analytics-mail-subscribers`. Search by name and email (`SubscribersTable.tsx`).
- [ ] Columns:
  - Subscriber: name and email.
  - Dashboards: "N of total".
  - Frequency: Daily or Weekly.
  - Period.
  - State: an active chip.
  - Last sent: a SENT, FAILED or SKIPPED chip with the error as a tooltip, and the time.
  - Next send: a time, or "not scheduled".
  - Actions: Send now, Edit, Remove. Remove asks in a confirm dialog.
- [ ] Send now shows the server's `{ok, message}` as a success or error toast (`useSubscriberActions.ts`).

### Subscriber form (`SubscriberDialog.tsx`, `analytics-mail-subscriber/*`)

- [ ] Name: required, at most 120 characters.
- [ ] Email: a valid email, at most 254 characters, unique on the server.
- [ ] Frequency: DAILY or WEEKLY, default WEEKLY.
- [ ] Period: days, 7, 30, 90 or 365, default 7.
- [ ] Dashboard picker (`DashboardPicker.tsx`):
  - A checkbox for every dashboard, plus "All dashboards" with an indeterminate state.
  - At least one is required. They are stored in sidebar order. Default: all.
- [ ] AI summary switch, default true. Active switch, default true.

### Server

- [ ] Settings singleton: enabled (default false), time_of_day `09:00`, weekday 1, time_zone (read only, the platform zone) (`analyticsMail.model.ts`).
- [ ] `present()` computes `next_send_at` with `nextRunAt`. It is null while sending is off or the subscriber is paused (`analyticsMail.service.ts`).
- [ ] Creating a subscriber sends the `analytics-subscribed` notice (`analyticsMail.notice.ts`):
  - The schedule label is "paused", or daily at a time and zone, or weekly on a weekday name in the reader's locale.
  - It also carries a period label, the dashboards list and the console link.
- [ ] Scheduler (`analyticsMail.scheduler.ts`):
  - Ticks every 60 seconds, first after 180 seconds.
  - `isDue` is measured from `last_sent_at`, or from `created_at`, so the first report is the first slot after creation.
  - The row is claimed before sending. A server that was down sends late.
- [ ] Report (`analyticsMail.report.ts`):
  - `cachedBoards` loads each dashboard and period once per run.
  - Dashboards are read in sidebar order, 6 at a time.
  - Each section has a title, a console link, the KPIs (title, value, change text, tone) and a ranking table of up to 10 rows.
  - A dashboard that fails becomes a section error while the rest still goes.
  - The period label shows days and from/to dates. There is also a generated time.
- [ ] AI summary (`analyticsMail.summary.ts`):
  - Uses the prompts `analytics.report_summary` and `analytics.report_summary.user`, at temperature 0.2 with a JSON answer.
  - The answer has a headline, up to 4 highlights, up to 4 concerns and up to 3 things to watch.
  - Without OpenAI, or with a bad answer, the report goes without a summary.
  - The summary is cached per pages, days, frequency and locale.
- [ ] HTML body (`analyticsMail.html.ts`):
  - The AI summary first, marked "AI-written".
  - Then each section: KPI rows with value and a signed change in tone colours (WCAG AA), errors in red, and an "open" link.
  - Every data string is escaped.
- [ ] PDF (`analyticsMail.pdf.ts`):
  - A cover band with the brand logo, or the brand name, and a heading.
  - Meta: title, period, generated, prepared for.
  - The summary, then each dashboard with its tiles two to a row and its ranking table.
  - Page breaks, and WinAnsi-safe text.
  - Brand name and logo come from the finance settings.
- [ ] Send (`analyticsMail.send.ts`):
  - The `analytics-report` template, with variables name, report_title, period_label, dashboards_count, analytics_html and analytics_url.
  - Attachment `duncit-analytics-YYYY-MM-DD.pdf`, which becomes `<org>-analytics-YYYY-MM-DD.pdf` in dashapp.
  - It records last_status (SENT, FAILED or SKIPPED) and last_error.
- [ ] Formatting is the same as the console (`analyticsMail.format.ts`). A minus is written as a hyphen for the PDF font.
- [ ] Links (`analyticsMail.pages.ts`):
  - Each dashboard's console path and copy namespace.
  - Staging mails link to staging.
  - Periods are 7, 30, 90 and 365.
- [ ] GraphQL (`analyticsMail.schema.ts`):
  - Queries: `analyticsMailSettings`, `analyticsMailSubscriptions`.
  - Mutations: `updateAnalyticsMailSettings`, `createAnalyticsMailSubscription`, `updateAnalyticsMailSubscription`, `deleteAnalyticsMailSubscription`, `sendAnalyticsMailNow`.

### MCP

- Duncit tools:
  - `analytics_analytics_mail_settings`: read.
  - `analytics_analytics_mail_subscriptions`: read.
  - `analytics_update_analytics_mail_settings`: write.
  - `analytics_create_analytics_mail_subscription`: write.
  - `analytics_update_analytics_mail_subscription`: write.
  - `analytics_delete_analytics_mail_subscription`: destructive.
  - `analytics_send_analytics_mail_now`: write, sends mail.
- dashapp:
  - [ ] Generic record tools on `mail-subscribers` already exist.
  - [ ] Add `analytics_mail_settings`: read.
  - [ ] Add `analytics_update_mail_settings`: write.
  - [ ] Add `analytics_send_mail_now`: write.
  - [ ] Add `analytics_mail_state`: read; last sent, status, error and next send.

### dashapp today

Status: **shallow**.

- Web: `platform/portals/analytics/web/src/Mails.tsx`. A schedule form (enabled, `HH:MM`, weekday, UTC offset), a subscribers table (who, dashboards, how often, last sent, Send now), and the generic `mail-subscribers` records list.
- Module `mail-subscribers`: name, email, pages (5: product, growth, revenue, costs, testing), frequency, days, active.
- Server: `platform/portals/analytics/server/src/mails.rs` (`parse_time`, `check_schedule`, `last_due_at`, `is_due`, `compose`, `send`, `run_due`). It writes a plain-text body to the `deliveries` module. A Communications reaction sets sent or failed back on the delivery.
- Gaps:
  - [ ] The AI summary (ask the AI portal through an event and wait for its answer).
  - [ ] A PDF attachment with brand logo and name.
  - [ ] An HTML body with tone-coloured changes and ranking tables.
  - [ ] Section errors that do not stop the report.
  - [ ] The subscribed notice email.
  - [ ] `next_send_at` and its column.
  - [ ] last_status SENT, FAILED or SKIPPED, with the error.
  - [ ] A unique email per org.
  - [ ] A dashboard picker with "All" and an indeterminate state, over all dashboards (dashapp has 5).
  - [ ] The ai_summary switch.
  - [ ] A TimePicker in place of the free-text time.
  - [ ] A custom subscriber dialog in place of the generic record form.
  - [ ] Delete with confirm in the row.
  - [ ] Mail MCP extension tools.

---

## Group 16: app-insights — App Insights (Google Play and App Store statistics)

Route: `/app-insights` with `?selectedtab=overview|google-play|app-store`.

Sources:

- `portals/analytics/src/pages/app-insights/`
  - `AppInsightsPage.tsx`, `ConfigurationRequired.tsx`, `DailyDataTable.tsx`, `IntegrationCard.tsx`, `StatusChip.tsx`, `SyncButton.tsx`, `SyncLogTable.tsx`
  - `daily-columns.ts`, `period-range.ts`, `queries.ts`, `sync-log-columns.tsx`, `tabs.ts`, `useAppInsightsStatus.ts`
- `portals/analytics/src/pages/entity-analytics/platform-copy/app-insights.ts`
- Server: `server/src/modules/platform/analytics/appInsights/`
  - `README.md`, `appInsights.config.ts`, `appInsights.csv.ts`, `appInsights.http.ts`, `appInsights.metrics.ts`, `appInsights.model.ts`, `appInsights.read.ts`
  - `appInsights.resolver.ts`, `appInsights.scheduler.ts`, `appInsights.schema.ts`, `appInsights.status.ts`, `appInsights.store.ts`, `appInsights.sync.ts`
  - `appStore.reports.ts`, `appStore.reviews.ts`, `appStore.sync.ts`, `googlePlay.probe.ts`, `googlePlay.reports.ts`, `googlePlay.sync.ts`
- Server: `server/src/modules/platform/analytics/entity/appInsightsOverview.analytics.ts`, `appInsightsAndroid.analytics.ts`, `appInsightsIos.analytics.ts`, `appInsights.data.ts`, `appInsights.kpis.ts`

Size: 13 components and hooks (8 `.tsx`, 5 `.ts`).

**Generic:** any org that ships a mobile app connects its own Play Console and App Store Connect. Duncit reads the credentials from Tech > Environment Variables; dashapp keeps them in the Integrations portal (`app-store` and `play-store` slots).

### Page

- [ ] Three tabs (`tabs.ts`), kept in the URL (`?selectedtab=`). Each tab is its own entity dashboard with its own saved layout:
  - Overview: entity APP_INSIGHTS, both stores.
  - Google Play: APP_INSIGHTS_ANDROID.
  - App Store: APP_INSIGHTS_IOS.
- [ ] Above the tabs, one integration card per store (`IntegrationCard.tsx`):
  - the store name and status chip;
  - "last synced <time>" or "never synced";
  - "data from <first day> to <last day>" or "no data";
  - on ERROR, the last error as `role="status"`.
- [ ] Status chip (`StatusChip.tsx`), each with its own icon, so colour is never the only cue:
  - CONNECTED: success.
  - DISCONNECTED: outlined.
  - SYNCING: info.
  - ERROR: error.
  - PENDING ("waiting for first sync"): warning.
- [ ] Configuration required (`ConfigurationRequired.tsx`). When a tab's store is not configured, the tab shows a warning alert per store and no numbers:
  - what to set;
  - the missing fields named for people: service account JSON, package name, reports bucket, issuer id, key id, private key, bundle id;
  - the problem text;
  - an "Open setup" button to `setup_url`.
- [ ] When the status fails to load: a page loader, then an error alert with Retry.
- [ ] Sync now (`SyncButton.tsx`):
  - It syncs the tab's store, or both stores on Overview, in the background, and toasts "sync started".
  - The cards turn to SYNCING. While a store is syncing the status is polled every 5 seconds. When the last sync ends, the dashboard, daily tables and sync log refetch (`useAppInsightsStatus.ts`, `APP_INSIGHTS_QUERIES`).
  - A refusal (synced moments ago, already syncing) is shown in the server's words.
- [ ] Below the dashboard, a daily data table per connected store (`DailyDataTable.tsx`, `daily-columns.ts`):
  - A dimension toggle: Total, Country, Version or Device. The key column is shown when the dimension is not Total.
  - Google Play columns: new installs, device installs, uninstalls, user uninstalls, upgrades, active devices (30 days), total installs, crashes, ANRs, daily rating, total rating, and reviews for 1 to 5 stars.
  - App Store columns: first downloads, redownloads, updates, installs, deletions, sessions, active devices (daily), crashes, and reviews for 1 to 5 stars.
  - A metric the store does not report reads blank, never 0.
  - Search by day and key. Default sort day descending.
  - CSV and JSON download from the table toolbar.
  - The period is the dashboard's period (`period-range.ts`).
- [ ] Sync log table, the last 100 syncs (`SyncLogTable.tsx`, `sync-log-columns.tsx`):
  - started;
  - store;
  - trigger (SCHEDULE or MANUAL);
  - outcome chip (RUNNING, SUCCESS or FAILED);
  - duration;
  - sources read, sources skipped, rows written, API calls, retries;
  - message.

### Dashboards (entities APP_INSIGHTS, APP_INSIGHTS_ANDROID, APP_INSIGHTS_IOS)

Keys `ai_*` are the Overview tab, `ai_play_*` the Google Play tab and `ai_ios_*` the App Store tab. The prefix is "app insights", not AI.

- KPI tiles (27):
  - [ ] `ai_new_installs` **New installs** (COUNT): Google Play new users plus App Store first-time downloads: each store’s count of someone getting the app for the first time.
  - [ ] `ai_new_installs_android` **New installs (Android)** (COUNT): Google Play users who installed the app on their first device.
  - [ ] `ai_new_installs_ios` **New installs (iOS)** (COUNT): App Store first-time downloads.
  - [ ] `ai_android_share` **Android share of new installs** (PERCENT, live): The share of this period’s new installs that came from Google Play.
  - [ ] `ai_uninstalls` **Uninstalls** (COUNT, lower is better): Google Play device uninstalls plus App Store deletions.
  - [ ] `ai_crashes` **Crashes** (COUNT, lower is better): Crash reports from both stores, from users who share diagnostics.
  - [ ] `ai_play_review_avg` **Google Play review rating** (RATING): The average star of Google Play reviews received in this period.
  - [ ] `ai_ios_review_avg` **App Store review rating** (RATING): The average star of App Store reviews received in this period.
  - [ ] `ai_play_total_installs` **Total user installs** (COUNT): Every user who has ever installed the app from Google Play, on the last day of the period.
  - [ ] `ai_play_new_installs` **New users** (COUNT): Users who installed the app on their first device.
  - [ ] `ai_play_uninstalls` **Device uninstalls** (COUNT, lower is better): Devices the app was removed from.
  - [ ] `ai_play_updates` **Device upgrades** (COUNT): Devices that updated the app.
  - [ ] `ai_play_active_devices` **Active devices (30 days)** (COUNT): Devices with the app installed that were online in the last 30 days, on the last day of the period.
  - [ ] `ai_play_crashes` **Crashes** (COUNT, lower is better): Crashes reported by Android devices whose users share diagnostics.
  - [ ] `ai_play_anrs` **ANRs** (COUNT, lower is better): Times the app stopped responding on Android devices whose users share diagnostics.
  - [ ] `ai_play_rating` **Total average rating** (RATING): Google’s lifetime average rating, on the last day of the period.
  - [ ] `ai_play_reviews` **Reviews received** (COUNT): Google Play reviews submitted in this period.
  - [ ] `ai_play_daily_rating` **Average daily rating** (RATING): The mean of Google’s daily average rating across the period.
  - [ ] `ai_ios_first_downloads` **First-time downloads** (COUNT): Apple accounts downloading the app for the first time.
  - [ ] `ai_ios_redownloads` **Redownloads** (COUNT): Apple accounts downloading the app again.
  - [ ] `ai_ios_updates` **Updates** (COUNT): Automatic and manual app updates.
  - [ ] `ai_ios_installs` **Installations** (COUNT): Times the app was installed on a device.
  - [ ] `ai_ios_deletions` **Deletions** (COUNT, lower is better): Times the app was deleted from a device.
  - [ ] `ai_ios_active_devices` **Active devices per day** (DECIMAL): The average number of devices that opened the app each day. Approximate: Apple’s per-slice unique devices added up.
  - [ ] `ai_ios_sessions` **Sessions** (COUNT): Times the app was opened.
  - [ ] `ai_ios_crashes` **Crashes** (COUNT, lower is better): Crashes reported by iOS devices whose users share analytics.
  - [ ] `ai_ios_reviews` **Reviews received** (COUNT): App Store customer reviews written in this period.
- Trends (12):
  - [ ] `ai_new_installs_by_store` **New installs by store** (COUNT; series built by a helper in the server file): Google Play new users and App Store first-time downloads in each step.
  - [ ] `ai_uninstalls_by_store` **Uninstalls by store** (COUNT; series built by a helper in the server file): Google Play device uninstalls and App Store deletions in each step.
  - [ ] `ai_crashes_by_store` **Crashes by store** (COUNT; series built by a helper in the server file): Crash reports from each store in each step.
  - [ ] `ai_play_installs` **Installs, uninstalls and upgrades** (COUNT; series built by a helper in the server file): New users, device uninstalls and device upgrades in each step.
  - [ ] `ai_play_active_devices` **Active devices** (COUNT; series built by a helper in the server file): Devices online in the last 30 days, on the last day of each step.
  - [ ] `ai_play_stability` **Crashes and ANRs** (COUNT; series built by a helper in the server file): Crashes and app-not-responding events in each step.
  - [ ] `ai_play_daily_rating` **Daily rating** (COUNT; series built by a helper in the server file): Google’s daily average rating, averaged over each step.
  - [ ] `ai_ios_downloads` **Downloads** (COUNT; series built by a helper in the server file): First-time downloads and redownloads in each step.
  - [ ] `ai_ios_installs` **Installations and deletions** (COUNT; series built by a helper in the server file): Installations and deletions in each step.
  - [ ] `ai_ios_sessions` **Sessions** (COUNT; series built by a helper in the server file): Times the app was opened in each step.
  - [ ] `ai_ios_active_devices` **Active devices** (COUNT; series built by a helper in the server file): The average number of devices that opened the app each day, per step.
  - [ ] `ai_ios_crashes` **Crashes** (COUNT; series built by a helper in the server file): Crashes reported in each step.
- Breakdowns (9):
  - [ ] `ai_installs_by_store` **New installs by store** (COUNT): slices `ANDROID` Android, `IOS` iOS.
  - [ ] `ai_top_countries` **Top countries by new installs** (COUNT): slices named by the data.
  - [ ] `ai_reviews_by_store` **Reviews by store** (COUNT): slices `ANDROID` Android, `IOS` iOS.
  - [ ] `ai_play_rating_distribution` **Reviews by star** (COUNT): slices `1` 1 star, `2` 2 stars, `3` 3 stars, `4` 4 stars, `5` 5 stars.
  - [ ] `ai_play_top_countries` **Top countries by new users** (COUNT): slices named by the data.
  - [ ] `ai_play_versions_active` **Active devices by version code** (COUNT): slices named by the data.
  - [ ] `ai_ios_rating_distribution` **Reviews by star** (COUNT): slices `1` 1 star, `2` 2 stars, `3` 3 stars, `4` 4 stars, `5` 5 stars.
  - [ ] `ai_ios_top_territories` **Top territories by first-time downloads** (COUNT): slices named by the data.
  - [ ] `ai_ios_download_types` **Downloads by type** (COUNT): slices `FIRST` First-time download, `REDOWNLOAD` Redownload, `UPDATE` Update.
- Leaderboards (3):
  - [ ] `ai_countries` **Countries**: name column "Country". New installs per country on each store in this period. Empty text: "Nothing to show for this period yet."
  - [ ] `ai_play_versions` **App versions**: name column "Version code". Each version code’s active devices on the last day, with its installs, crashes and ANRs in this period. Empty text: "Nothing to show for this period yet."
  - [ ] `ai_ios_versions` **App versions**: name column "Version". Each app version’s sessions, installations and crashes in this period. Empty text: "Nothing to show for this period yet."
- [ ] Series labels: `ai_store_android` Google Play, `ai_store_ios` App Store.
- [ ] Leaderboard column labels: `ai_country_android` Google Play, `ai_country_ios` App Store, `ai_country_total` Total, `ai_ver_active_devices` Active devices, `ai_ver_installs` Installs, `ai_ver_crashes` Crashes, `ai_ver_anrs` ANRs, `ai_ver_sessions` Sessions.

### Server

- [ ] Sync (`appInsights.sync.ts`, `appInsights.scheduler.ts`):
  - Ticks hourly, first after 4 minutes.
  - A store syncs when its last success is 6 hours old, or 1 hour after a failure.
  - Sync now is refused within 5 minutes of the last attempt.
  - One store syncs at a time across the cluster: the state document is the lock, taken over after 30 minutes.
- [ ] Google Play (`googlePlay.*`, `appInsights.csv.ts`):
  - Monthly bulk report CSVs (UTF-16) in the Play reports Cloud Storage bucket: `stats/installs` (overview, country, device, app_version), `stats/crashes` (overview, app_version), `stats/ratings` (overview), and `reviews`.
  - `bucketName()` accepts a pasted `gs://` URI.
  - The connection test checks the bucket too (`googlePlay.probe.ts`).
- [ ] App Store (`appStore.*`):
  - The first sync creates an ONGOING Analytics Reports request and a ONE_TIME_SNAPSHOT request. Both ids are kept and reused.
  - Reports read: App Downloads (by territory, version and device), Installation and Deletion, Sessions, Crashes, and customer reviews, as gzip TSV segments.
  - A refused snapshot still lets the sync succeed, with a message.
- [ ] Idempotency (`appInsights.store.ts`):
  - A source already read (GCS generation, or Apple instance id) is skipped.
  - A report read again replaces exactly the metrics it owns over its days.
- [ ] HTTP (`appInsights.http.ts`): retries on 429, 5xx and dropped connections, honouring Retry-After, with 1, 2 and 4 second backoff. Writes retry only on 429.
- [ ] Each metric keeps its own store's definition (`appInsights.metrics.ts`). The Overview adds up only like measures (new installs, uninstalls, crashes), never active devices or ratings.
- [ ] Store days keep the store's own calendar: Play is America/Los_Angeles and Apple is UTC.
  - `reported_through` is the newest day the store has published.
  - For Apple, a day at least 3 days (`APPLE_SETTLE_DAYS`) before the last success also counts as published.
- [ ] Status (`appInsights.status.ts`): CONNECTED, DISCONNECTED, SYNCING, ERROR, PENDING. It never carries a credential.
- [ ] Sync log rows are kept 90 days. They have a credential-free message and say who started the sync.
- [ ] Roles: SUPER_ADMIN and ANALYTICS_MANAGER, checked before anything else, so a refused caller learns nothing.
- [ ] Store revenue is not synced.

### MCP

- Duncit tools:
  - `analytics_app_insights_status`: read.
  - `analytics_app_insights_sync_logs`: read; store and limit, at most 200.
  - `analytics_app_insights_daily`: read; store, from, to and dimension, at most a year.
  - `analytics_sync_app_insights`: write.
  - `analytics_entity_analytics`: APP_INSIGHTS, APP_INSIGHTS_ANDROID, APP_INSIGHTS_IOS.
- dashapp must expose:
  - [ ] `analytics_store_status`: read.
  - [ ] `analytics_store_sync_logs`: read.
  - [ ] `analytics_store_daily`: read.
  - [ ] `analytics_sync_stores`: write.
  - [ ] `analytics_dashboard` with the area `app-insights`, `app-insights-android` or `app-insights-ios`.

### dashapp today

Status: **missing**.

- The integrations portal has `app-store` and `play-store` slots (`platform/portals/integrations/providers.json`) for builds and releases, with no provider for store statistics.
- Gaps:
  - [ ] Provider adapters for the Play bulk-reports bucket and the App Store Connect Analytics Reports API, in Integrations.
  - [ ] An event contract that hands report rows to Analytics.
  - [ ] `_store_days`, `_store_sources`, `_store_state` and `_store_sync_logs` collections.
  - [ ] The scheduler with a lock.
  - [ ] The three boards.
  - [ ] The page with its tabs, cards, configuration-required state, Sync now, daily tables and sync log.

---

## Group 17: app-downloads — App Downloads

Route: `/app-downloads` with `?platform=ANDROID|IOS`.

Sources:

- `portals/analytics/src/pages/app-downloads/`
  - `AppDownloadsPage.tsx`, `BackfillDialog.tsx`, `BreakdownTables.tsx`, `ConversionPanel.tsx`, `DailyTable.tsx`, `DownloadSections.tsx`, `HealthStrip.tsx`
  - `PlatformSelect.tsx`, `StoreHealthCard.tsx`, `SummaryTable.tsx`, `SyncActions.tsx`
  - `labels.ts`, `queries.ts`, `rows.ts`, `useDownloadStatus.ts`, `usePlatformParam.ts`
- `portals/analytics/src/pages/entity-analytics/platform-copy/app-downloads.ts`
- Server: `server/src/modules/platform/analytics/appDownloads/`
  - `README.md`, `appDownloads.actions.ts`, `appDownloads.breakdown.ts`, `appDownloads.conversion.ts`, `appDownloads.coverage.ts`, `appDownloads.daily.ts`, `appDownloads.days.ts`, `appDownloads.health.ts`
  - `appDownloads.observed.ts`, `appDownloads.resolver.ts`, `appDownloads.schema.ts`, `appDownloads.store.ts`, `appDownloads.summary.ts`, `appDownloads.trends.ts`
  - `appInstall.model.ts`, `appInstall.record.ts`
- Server: `server/src/modules/platform/analytics/entity/appDownloads.analytics.ts`

Size: 16 components and hooks (11 `.tsx`, 5 `.ts`).

### Page

- [ ] Page note: store downloads come from each store's own reports, synced every 6 hours, and follow the store's calendar day. Stores publish 1 to 3 days late, so today is never reported yet. First opens, registrations and active users are the org's own counts on its own days, and are never added to store downloads.
- [ ] Intro: a health strip (`HealthStrip.tsx`) with one card per store and an "observed by us" card. On a status error, an alert with Retry.
- [ ] Store health card (`StoreHealthCard.tsx`):
  - a health chip: OK (success), STALE (warning), FAILING (error), WAITING (info) or NOT_CONFIGURED (default);
  - "reported through <day> (<zone>)" or "not published yet";
  - data age in days;
  - last success, or never;
  - next sync;
  - the missing fields when not configured;
  - on FAILING, the last error as `role="status"`;
  - a setup link when the health is not OK.
- [ ] Observed card: installs tracked, and the last first open (or "none yet").
- [ ] Actions: the platform select (`PlatformSelect.tsx`: Both, Android or iOS, kept in the URL by `usePlatformParam.ts`), Sync now, and Backfill history (`SyncActions.tsx`).
- [ ] Backfill dialog (`BackfillDialog.tsx`):
  - A confirm dialog with a body text and an "Also rebuild first opens from stored sessions" checkbox, default checked.
  - The result toast lists the stores started, the skipped reasons, and the number of observed installs seeded.
- [ ] Status polling while syncing, every 5 seconds, then a refetch of every query on the page (`useDownloadStatus.ts`).
- [ ] The entity dashboard (APP_DOWNLOADS) sits in the middle. Below it (`DownloadSections.tsx`):
  - [ ] Summary table (`SummaryTable.tsx`):
    - Rows: Today, Yesterday, Last 7, Last 30, Last 90 and Lifetime.
    - Columns:
      - the period;
      - Android downloads and Android first-time;
      - iOS downloads, iOS first-time and iOS redownloads;
      - store total (only when both platforms are shown);
      - first opens, registrations, phone verified, active users.
    - A note naming the zone.
  - [ ] Conversion panel (`ConversionPanel.tsx`): three estimate cards, each with a hint that shows its parts:
    - download to registration;
    - first open to sign-in;
    - registration to phone verified.
    - A null estimate reads "unavailable".
  - [ ] Daily table (`DailyTable.tsx`):
    - Day by day, newest first, up to 100 days. Longer ranges show the newest 100 and say so.
    - The same columns as the summary, without the store total.
    - CSV download from the toolbar.
  - [ ] Breakdown tables (`BreakdownTables.tsx`): Countries and Devices. Columns: platform, source (Store or Observed), key, value. Default sort value descending.
  - [ ] The sync log (the App Insights `SyncLogTable`, both stores).
- [ ] Store cells (`labels.ts` `figureText`, `rows.ts`):
  - A day the store has not published shows its state in words: Not reported yet, No history, Not configured, or Integration error. It never shows 0.
  - A PARTIAL figure shows "value (reported N of M days)".

### Dashboard (entity APP_DOWNLOADS)

- KPI tiles (9):
  - [ ] `ad_store_downloads` **Store downloads** (COUNT): Google Play device installs plus App Store first-time downloads and redownloads, on the days the stores have published.
  - [ ] `ad_store_downloads_android` **Google Play downloads** (COUNT): Google Play’s Daily Device Installs, reinstalls included, on the days Google has published.
  - [ ] `ad_store_downloads_ios` **App Store downloads** (COUNT): App Store first-time downloads and redownloads, on the days Apple has published.
  - [ ] `ad_first_opens` **First opens** (COUNT): Installs Duncit saw opening the app for the first time. Needs analytics consent; not a store download. **Generic:** installs the org's app reported opening for the first time.
  - [ ] `ad_registrations` **Registrations** (COUNT): Accounts created in the period.
  - [ ] `ad_phone_verified` **Phone verified** (COUNT): Accounts created in the period whose phone is verified now.
  - [ ] `ad_download_to_registration` **Download → registration** (PERCENT): App registrations as a share of first-time store downloads. An estimate, shown once every store has reported the whole period.
  - [ ] `ad_store_data_age` **Store data age** (DAYS, lower is better, live): Days between today and the oldest store’s newest published day.
  - [ ] `ad_stores_not_ok` **Stores needing attention** (COUNT, lower is better, live): Stores whose data is late, whose sync is failing or that are not connected.
- Trends (3):
  - [ ] `ad_store_downloads_by_platform` **Store downloads by platform** (COUNT; series built by a helper in the server file): Official store downloads per day, Google Play and App Store. Days not published yet read 0 here; the table below says which.
  - [ ] `ad_first_opens_by_platform` **First opens by platform** (COUNT; series `ad_store_android` (Android), `ad_store_ios` (iOS)): Installs Duncit saw opening the app for the first time, per platform.
  - [ ] `ad_registrations` **Registrations** (COUNT; series `ad_registrations` (Registrations)): Accounts created per day.
- Breakdowns (2):
  - [ ] `ad_store_downloads_by_platform` **Store downloads by platform** (COUNT): slices `ANDROID` Android, `IOS` iOS.
  - [ ] `ad_first_opens_by_platform` **First opens by platform** (COUNT): slices `ANDROID` Android, `IOS` iOS.
- [ ] Series labels: `ad_store_android` Android, `ad_store_ios` iOS, `ad_registrations` Registrations.

### Server

- [ ] Definitions (`appDownloads/README.md`):
  - **Google Play downloads** are Daily Device Installs. First-time is Daily User Installs. Google reports no redownloads (null).
  - **App Store downloads** are first-time downloads plus redownloads.
  - **First opens** are devices seen opening the iOS or Android app for the first time (`appInstall.record.ts`). This needs analytics consent.
  - **Registrations** are accounts created; per platform, the accounts that have used that app.
  - **Phone verified** counts those whose phone is verified now.
  - **Active users** and **active installations** are signed-in members and devices with an app session.
- [ ] Data states per figure (`appDownloads.coverage.ts`): REPORTED, PARTIAL, NOT_YET_REPORTED, NO_HISTORY, NOT_CONFIGURED, INTEGRATION_ERROR.
  - A REPORTED day with no row is a real 0.
  - Combined totals and the download-to-registration estimate exist only when every store asked for is REPORTED.
- [ ] Health (`appDownloads.health.ts`):
  - STALE when the newest published day is older than 4 days for Play, or 5 days for Apple.
  - FAILING when the last sync failed. WAITING when nothing is published yet.
- [ ] Conversion (`appDownloads.conversion.ts`):
  - download to registration = registrations by people who used the app / the stores' first-time downloads;
  - first open to sign-in = the share of the range's first-seen installs that a member signed in on;
  - registration to phone verified.
- [ ] Observed figures are cut on the admin's days (`appDownloads.observed.ts`). Lifetime has null active counts.
- [ ] Backfill (`appDownloads.actions.ts`): forget the read sources and the review watermark, sync at once, and optionally seed `app_installs` from stored sessions. Days are replaced, never added twice.
- [ ] Notifications: the APP_DOWNLOADS dashboard feeds mails and alerts. `ad_store_data_age` alerts on stale data and `ad_stores_not_ok` alerts on a failing integration.
- [ ] Roles: SUPER_ADMIN and ANALYTICS_MANAGER, checked first.

### MCP

- Duncit tools:
  - `analytics_get_app_downloads`: read, paged days.
  - `analytics_get_today_downloads`: read.
  - `analytics_get_download_summary`: read.
  - `analytics_get_download_trends`: read; granularity and compare.
  - `analytics_get_platform_download_breakdown`: read.
  - `analytics_get_download_conversion`: read.
  - `analytics_get_app_store_integration_status`: read.
  - `analytics_get_download_sync_logs`: read; store and outcome, paged.
  - `analytics_sync_app_downloads`: write.
  - `analytics_backfill_download_history`: destructive, confirm.
- dashapp must expose:
  - [ ] `analytics_downloads_days`: read.
  - [ ] `analytics_downloads_today`: read.
  - [ ] `analytics_downloads_summary`: read.
  - [ ] `analytics_downloads_trends`: read.
  - [ ] `analytics_downloads_breakdown`: read.
  - [ ] `analytics_downloads_conversion`: read.
  - [ ] `analytics_downloads_status`: read.
  - [ ] `analytics_downloads_sync_logs`: read.
  - [ ] `analytics_sync_downloads`: write.
  - [ ] `analytics_backfill_downloads`: write; asks for confirmation.

### dashapp today

Status: **missing**.

- dashapp's session rollup (`ingest.rs`) has no first-open install record, and nothing reads store reports.
- Gaps:
  - [ ] Everything in this group. It depends on Group 16's store data.
  - [ ] An `_installs` collection filled by the session rollup.
  - [ ] Registration and phone-verified figures from sign-up events.

---

## Group 18: google-analytics — Google Analytics insights and website tags

Routes: `/google-analytics?site=<site>` (Insights), `/google-analytics/tags` (Website tags).

Sources:

- `portals/analytics/src/pages/google-analytics/`
  - `routes.tsx`, `paths.ts`, `queries.ts`, `google-analytics-copy.ts`, `useGoogleAnalyticsActions.ts`
  - `GoogleAnalyticsTagsPage.tsx`, `GoogleAnalyticsTable.tsx`, `GoogleAnalyticsDialog.tsx`
  - `google-analytics-site/google-analytics-site.form.tsx`, `google-analytics-site.types.ts`, `index.ts`
  - `insights/GoogleAnalyticsInsightsPage.tsx`, `insights/SetupNotice.tsx`, `insights/SiteSelect.tsx`, `insights/useInsightsSite.ts`, `insights/page.ts`
- `portals/analytics/src/pages/entity-analytics/platform-copy/google-analytics.ts`
- Server: `server/src/modules/platform/googleAnalytics/`
  - `README.md`, `googleAnalytics.gateway.ts`, `googleAnalytics.model.ts`, `googleAnalytics.resolver.ts`
  - `googleAnalytics.schema.ts`, `googleAnalytics.service.ts`, `googleAnalytics.source.ts`
- Server: `server/src/modules/platform/analytics/entity/googleAnalytics.analytics.ts`

Size: 16 components and helpers (8 `.tsx`, 8 `.ts`).

### Website tags (`/google-analytics/tags`)

- [ ] Page header "Website tags", with a QueryGuard for loading and error (`GoogleAnalyticsTagsPage.tsx`).
- [ ] Table, tableId `tech-google-analytics`, client mode. One row per website, whether or not it has a tag (`GoogleAnalyticsTable.tsx`).
  - Columns:
    - Website: an enum filter.
    - Measurement id: monospace.
    - Status: LIVE (info), OFF (warning) or NOT_SET (default), with an enum filter.
    - Updated: a date.
    - Actions: an Insights icon, Edit, and Delete. Delete is disabled with the reason "no tag to remove" when the row has no tag.
  - Search by website name and id. A row click opens the website's insights.
  - Toolbar: "Add tag", disabled when every website already has one.
- [ ] Dialog, sm (`GoogleAnalyticsDialog.tsx`, `google-analytics-site/*`). The title is "Add tag" or "Edit tag".
  - Fields:
    - Website: a select, required, locked when editing. When adding, it lists only the untagged websites.
    - Measurement id: required, upper-cased, matching `GA_MEASUREMENT_ID` (`G-XXXXXXXXXX`), with autocomplete and spellcheck off.
    - Enabled: a switch with a hint ("Off keeps the id but stops loading the tag").
  - An operation error shows inline. Save shows a spinner.
  - A blank tag starts enabled.
- [ ] Remove asks in a destructive confirm: "Remove tag <id> from <website>?". Toasts for saved and deleted. Every write refetches the list (`useGoogleAnalyticsActions.ts`).

### Insights (`/google-analytics`)

- [ ] It reads `googleAnalyticsSites` and `googleAnalyticsConnection`. While loading it shows a header and a loader. On an error, an alert with Retry (`insights/GoogleAnalyticsInsightsPage.tsx`).
- [ ] Website select in the page actions (`insights/SiteSelect.tsx`).
  - The shown site is the one in `?site=`, or the first with a tag, or the first there is (`useInsightsSite.ts`).
- [ ] When the website has a tag and the connection is configured, it shows the GOOGLE_ANALYTICS entity dashboard with `site`.
- [ ] Otherwise it shows setup notices and never numbers (`insights/SetupNotice.tsx`):
  - No tag: "<website> has no tag", with an "Open website tags" button.
  - Not connected: a warning with the problem, the setup steps, and an "Open setup" button. The steps:
    1. A Cloud project with the Admin and Data APIs enabled.
    2. A service account key pasted in setup.
    3. The account added as a Viewer on each property.

### Dashboard (entity GOOGLE_ANALYTICS)

Page note: read live from Google Analytics and kept for 5 minutes. Days follow the property's time zone, and Google is still counting today. Only consenting visitors are counted. Tiles carry no goals.

- KPI tiles (11):
  - [ ] `ga_active_now` **On the website now** (COUNT, live): People active on the website in the last 30 minutes.
  - [ ] `ga_users` **Active users** (COUNT): People who had an engaged visit, or visited for the first time, in this period.
  - [ ] `ga_new_users` **New users** (COUNT): People who visited the website for the first time in this period.
  - [ ] `ga_sessions` **Sessions** (COUNT): Visits that began in this period.
  - [ ] `ga_page_views` **Page views** (COUNT): Pages opened, repeat views included.
  - [ ] `ga_pages_per_session` **Pages per session** (DECIMAL): Page views divided by sessions.
  - [ ] `ga_session_duration` **Average session** (DURATION): How long a visit lasted on average.
  - [ ] `ga_engagement_rate` **Engagement rate** (PERCENT): Visits longer than 10 seconds, with a key event, or with two or more pages, out of all visits.
  - [ ] `ga_bounce_rate` **Bounce rate** (PERCENT, lower is better): Visits that were not engaged, out of all visits.
  - [ ] `ga_events` **Events** (COUNT): Everything Google Analytics recorded: page views, scrolls, clicks and the rest.
  - [ ] `ga_key_events` **Key events** (COUNT): Events marked as key in Google Analytics, such as a sign-up.
- Trends (4):
  - [ ] `ga_audience` **Visitors** (COUNT; series `ga_users` (Active users), `ga_new_users` (New users)): Active and new users in each step. Someone who visits twice in a step counts once.
  - [ ] `ga_traffic` **Sessions and page views** (COUNT; series `ga_sessions` (Sessions), `ga_page_views` (Page views)): Visits begun and pages opened in each step.
  - [ ] `ga_engagement` **Engagement rate** (PERCENT; series `ga_engagement_rate` (Engagement rate)): The share of each step’s visits that were engaged.
  - [ ] `ga_duration` **Average session** (DURATION; series `ga_session_duration` (Average session)): How long a visit lasted on average in each step.
- Breakdowns (7):
  - [ ] `ga_channels` **How people arrive** (COUNT): slices named by the data.
  - [ ] `ga_sources` **Sources and mediums** (COUNT): slices named by the data.
  - [ ] `ga_countries` **Countries** (COUNT): slices named by the data.
  - [ ] `ga_cities` **Cities** (COUNT): slices named by the data.
  - [ ] `ga_devices` **Devices** (COUNT): slices `desktop` Desktop, `mobile` Mobile, `tablet` Tablet, `smart tv` Smart TV.
  - [ ] `ga_browsers` **Browsers** (COUNT): slices named by the data.
  - [ ] `ga_visitors` **New and returning visitors** (COUNT): slices `new` New, `returning` Returning.
- Leaderboard (1):
  - [ ] `ga_pages` **Top pages**: name column "Page". The ten pages opened most in this period, with the time a person was engaged on each. Empty text: "Nothing to show for this period yet."
- [ ] Leaderboard column labels: `ga_page_col_views` Views, `ga_page_col_users` Users, `ga_page_col_engagement` Engaged time.

### Server

- [ ] Model: one tag per website, `{site, measurement_id, enabled, updated_at}`. A website without a document reads as "no tag" (`googleAnalytics.model.ts`, `googleAnalytics.service.ts`).
- [ ] The public query `googleAnalyticsTag(site)` gives the id the website loads, or null when there is none or it is off. The websites call it on every page.
- [ ] Connection (`googleAnalyticsConnection`): configured, client_email (the account to add as a Viewer), problem, setup_url. It never returns the key.
- [ ] Gateway (`googleAnalytics.gateway.ts`):
  - The Admin API lists the web streams the account can read, and joins a measurement id to its numeric property.
  - The Data API batches at most 5 reports per call.
  - "Active now" is the last 30 minutes.
  - The connection test signs in, lists the streams and reads one number.
- [ ] Caching (`googleAnalytics.source.ts`): tokens for 1 hour, reports for 5 minutes, "now" for 1 minute, the website list for 10 minutes. The cache key changes with the key, so a rotated key never reuses old answers.
- [ ] Weeks and months are Google's own groups, so a person counts once in each. A mail or alert that names no website reads the main site.
- [ ] Roles: SUPER_ADMIN and ANALYTICS_MANAGER. Managing tags also allows TECH_MANAGER.

### MCP

- Duncit tools:
  - `analytics_google_analytics_sites`: read.
  - `analytics_google_analytics_connection`: read.
  - `analytics_google_analytics_tag`: read; public.
  - `analytics_save_google_analytics_site`: write.
  - `analytics_delete_google_analytics_site`: destructive, confirm.
  - `analytics_entity_analytics`: GOOGLE_ANALYTICS with `site`.
- dashapp must expose:
  - [ ] `analytics_ga_sites`: read.
  - [ ] `analytics_ga_connection`: read.
  - [ ] `analytics_save_ga_tag`: write.
  - [ ] `analytics_delete_ga_tag`: write; asks for confirmation.
  - [ ] `analytics_dashboard` with area `google-analytics` and a `site`.

### dashapp today

Status: **missing**.

- The integrations portal has an `analytics` slot ("Where product and website events are counted") but no Google Analytics provider. The website portal has `sites`, but no GA tag field and no public tag read.
- Gaps:
  - [ ] A GA4 provider (service account key, Admin and Data API) in Integrations.
  - [ ] A tag per website site, with a public read for the website portal.
  - [ ] The insights board.
  - [ ] Both pages.
  - [ ] The MCP tools.

---

## Shared building blocks missing in dashapp

These were checked against `core/platform/ui/src` and `core/platform/engine/src`.

- The ui package today exports: Card, Empty, KeyValues, Loading, Problem, Stat, StatusChip, ChartGrid, SpecChart, TrendChart, FormDialog, MonthCalendar, TreeEditor, Wizard, FieldInput, ModuleSection, SectionHeader, LogView, FlowEditor and `useDebounced`.
- The engine today has: `Extension` with `routes`, `public_routes`, `init`, `on_event`, `bindings`, `csp` and `mcp_tools`; generic MCP tools; aggregate KPIs and charts; reactions; and the events outbox.

### ui

- [ ] **Data table with server mode.** It needs:
  - paging, sorting and typed per-column filters (text, number, enum, date) answered by the server;
  - global search;
  - a column chooser with hidden-by-default columns;
  - state saved per `tableId`;
  - external pinned filters (`?user=` and `?session=`);
  - row click;
  - an actions column with disabled reasons;
  - CSV and JSON export;
  - empty and loading text;
  - a client mode with the same features over an array.

  Duncit uses it on every list in this part. What dashapp has today:
  - `RecordTable` (`platform/ui/src/records/RecordTable.tsx`) pages and sorts module records, but only inside `ModuleSection`.
  - `LogView` (`platform/ui/src/kit/LogView.tsx`) pages a module with pinned filters, tabs and a detail drawer.
  - Neither can read an extension endpoint such as `/analytics/sessions`, so the analytics custom pages use bare MUI tables.
  - Neither has typed column filters, a column chooser, saved state or export.
- [ ] **Detail drawer:** right-anchored, 640 px, with title and subtitle, close, its own loading and error states, and region semantics. Exported on its own. Today the only drawer is the one inside `LogView` (560 px, module records only).
- [ ] **Distribution card:** labelled horizontal bars with counts, a value formatter and empty text.
- [ ] **Dashboard grid:** a rearrangeable and resizable widget grid with each person's layout saved per dashboard id, default layout rules, reset, and image download.
- [ ] **Entity analytics frame:**
  - period controls: presets, This month and Last month, a month picker, and a custom range with date pickers;
  - a compare select (previous or year);
  - filter slots (platform, site, place);
  - a KPI tile with delta, target line, info tooltip and details link;
  - the target dialog;
  - a breakdown bar chart (ordered or sorted, with scope chip);
  - a leaderboard table;
  - an outcome chip;
  - a top progress bar that keeps previous data.
- [ ] **Cohort heatmap cell:** shade by value with contrast text, where null is blank.
- [ ] **Tabs bound to the URL** (`?selectedtab=`).
- [ ] **Confirm dialog and `useConfirm`** with a destructive style.
- [ ] **Toasts** (`notifySuccess` and `notifyError`) that any custom page can raise. Today only `ModuleSection` has its own Snackbar, for record saves and undo.
- [ ] **Email chips input:** free-solo multi Autocomplete that splits pasted text on whitespace, commas and semicolons, deduplicates, validates emails and has a maximum count.
- [ ] **Time picker** (`HH:mm`) and **month picker** (MUI X pickers). dashapp uses text and date inputs.
- [ ] **Async search Autocomplete:** debounced, with a minimum length, masked results, and "type to search" and "no match" texts.
- [ ] **Status chip with an icon per state,** so colour is never the only cue.

### engine

- [ ] **Analytics payload with compare.** The aggregate types (`engine/src/aggregate.rs`) need:
  - previous-period and same-period-last-year values;
  - live counts;
  - per-tile targets with monthly scaling;
  - breakdown scope and ordering;
  - leaderboards with links and captions;
  - formats GRADE, OUTCOME, BYTES, USD, RATING and DECIMAL;
  - granularity DAY, WEEK and MONTH by period length.

  This lets every portal's dashboards and the analytics boards share one shape.
- [ ] **Scheduled jobs in extensions with a cluster claim and a job-run log:**
  - hourly alerts and the minute mail tick;
  - hourly store syncs with a 30-minute lock takeover;
  - a daily retention sweep.

  The Background jobs dashboard reads the log.
- [ ] **PDF rendering** of reports, with brand logo, tables and page breaks.
- [ ] **Mail with HTML and an attachment** through the deliveries and Communications event contract. Today a delivery is a plain-text `body`.
- [ ] **Cross-portal request and reply over events.** The AI summary from the AI portal, and the store and GA reports from Integrations, are asked by event and answered by event on the source record.
- [ ] **An MCP call event** (org, portal, tool, outcome, duration), so MCP usage can be counted. Today calls are written to each portal's local `_mcp_audit` collection only.
- [ ] **Per-section readers** (custom roles per dashboard), and a **member scope** (place-limited readers) for the Users dashboard.
- [ ] **Data-retention sweep helper** for event collections (395 days by default).
