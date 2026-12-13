# Marketing parity: competitors, app occasions, website experience, audience lists, outreach

The deep-port checklist for one part of Duncit's Marketing portal. It covers seven page folders: `competitors`,
`occasions-page`, `website-experience`, `website-campaigns`, `website-occasions`, `target-audience-page` and
`outreach-page`. It also covers the server modules, MCP tools and shared packages those pages use. Other parts of the
Marketing portal have their own files in this folder.

How to read it:

- Paths that start with `pages/` are under `duncit-all/portals/marketing/src/pages/`.
- Paths that start with `srv/` are under `duncit-all/server/src/modules/crm/marketing/`.
- Paths that start with `mcp/` are under `duncit-all/server/src/microservices/mcp/catalog/`.
- Paths that start with `pkg/` are under `duncit-all/packages/`.
- dashapp paths are relative to `dashapp.cloud/core/platform/`.
- Duncit MCP tools are made one per GraphQL field, named `toolNameFor(category, field)` (`mcp/naming.ts`). Every
  typedef in scope is category `marketing`, except branding, which is `platform` (`mcp/categories.ts`), so
  `competitorDashboard` becomes `marketing_competitor_dashboard`.
- Status is one of three values. `missing`: dashapp has nothing for it. `shallow`: dashapp has part of it. `equivalent`:
  dashapp matches it.
- Each checklist line is one thing the port must have. Tick it when dashapp has it at the same depth.

The dashapp target is Rust (axum, MongoDB, the engine `Extension`), React 19 and MUI 9 on `@dashapp/platform-ui`.
Domain words are made generic. "Duncit websites" becomes "the organization's websites" from the website portal. "Duncit
accounts" becomes "the organization's contacts and app users". "Leads" becomes "marketing contacts / CRM leads".

## Groups at a glance

| # | Group id | Duncit routes | Components | dashapp status |
| --- | --- | --- | --- | --- |
| 1 | `competitors-dashboard-analysis` | `/competitors`, `/competitors/analysis` | 14 | missing |
| 2 | `competitors-list-detail-sources` | `/competitors/all`, `/competitors/all/:competitorId` | 24 | missing |
| 3 | `competitors-suggestions` | `/competitors/suggestions` | 12 | missing |
| 4 | `competitors-settings-businesses` | `/competitors/settings` | 11 | missing |
| 5 | `app-occasions-live-themes-schedule` | `/occasions/app` (tabs live, themes, schedule) | 25 | missing |
| 6 | `app-occasions-look-editor` | `/occasions/app/themes/new`, `/occasions/app/themes/:key` | 24 | missing |
| 7 | `app-occasions-app-icons` | `/occasions/app?tab=app-icons` | 5 | missing |
| 8 | `website-experience-editor` | `/campaigns/website/new`, `/campaigns/website/:id/edit`, `/occasions/website/new`, `/occasions/website/:id/edit` | 26 | missing |
| 9 | `website-experience-records-preview-lifecycle` | `/campaigns/website/:id`, `/occasions/website/:id`, list rows | 22 | missing |
| 10 | `website-experience-safety-analytics-calendar` | overview, calendar and analytics tabs of both systems | 14 | missing |
| 11 | `website-campaigns` | `/campaigns/website` and its tabs | 22 | missing |
| 12 | `website-occasions` | `/occasions/website` and its tabs | 15 | missing |
| 13 | `audience-lists` | `/audience/in-app`, `/audience/in-app/new`, `/audience/crm`, `/audience/:listId` | 30 | shallow |
| 14 | `outreach-sequences` | `/outreach/sequences` (tabs sequences, enrollments, tasks) | 22 | shallow |

dashapp limits that shape every group:

- Marketing already has 16 modules (`portals/marketing/portal.json`). `scripts/check-portals.mjs` allows at most 20
  (`MAX_MODULES = 20`). Groups 1 to 12 alone need far more than 4 collections. They must be extension-owned
  collections, a new portal, or the cap must change. See "Shared building blocks".
- The engine has an MCP hook for portal features (`engine/src/extension.rs` `Extension::mcp_tools`, `engine/src/mcp.rs`
  `McpTool`). The marketing extension implements no tools, so today only the generic record tools reach these
  features (`list_records`, `get_record`, `create_record`, `update_record`, `delete_record`, `summary`).

---

## 1. Competitors: dashboard and analysis (`competitors-dashboard-analysis`)

Routes: `/competitors` (dashboard; `?business=<id>`; window 7, 30 or 90 days) and `/competitors/analysis`
(`?business=`). Defined in `pages/competitors/routes.tsx` and `pages/competitors/paths.ts`.

Sources: `pages/competitors/{CompetitorsLayout,RankedTable,bits,rhf-fields,routes}.tsx`,
`pages/competitors/{format,limits,copy,queries,types,paths,useAction,useBaseline,useBusinesses,usePolling}.ts`,
`pages/competitors/dashboard/*`, `pages/competitors/analysis/*`.
Server: `srv/competitors/competitor.{dashboard,analysis,score,scoring,results.model,view,scheduler,jobs,first,context,intel}.ts`.

### Screens

Shared frame (`CompetitorsLayout.tsx`, `useBusinesses.ts`, `usePolling.ts`, `useAction.ts`, `bits.tsx`, `format.ts`)

- [ ] Page header with title and subtitle, plus the RunsGuide intro: dismissible summary, three steps and a guided
  tour. It is borrowed from the activity page (`pages/competitors/CompetitorsLayout.tsx`).
- [ ] Business picker (a select of the businesses the team compares). The chosen business is kept in the URL as
  `?business=`. Each page reads one business (`useBusinesses.ts`).
- [ ] Error alert with Retry when businesses fail to load (`CompetitorsLayout.tsx`).
- [ ] "No business" empty state. Managers get an "Add business" button that opens BusinessForm
  (`CompetitorsLayout.tsx`).
- [ ] Polling every 8 s (`POLL_MS 8000`) while any business is syncing or comparing. Polling stops when the work ends
  (`usePolling.ts`, `useBusinesses.ts`).
- [ ] Toast after each action, with the server's message on failure (`useAction.ts`).
- [ ] ScoreChip colours: 70 or more green, 40 or more amber, below 40 red, null reads "not measured" (`bits.tsx`).
- [ ] DimensionName shows the dimension name and a help tip with what it measures. OutLink opens an external link in
  a new tab with a link icon. EvidenceList and Bullets render lists. useOwnTint tints our own row (`bits.tsx`).
- [ ] Formatters: score (0 decimals), out-of, number (compact), percent, signed change, and rank ("#3 of 7")
  (`format.ts`).
- [ ] RankedTable columns, in order: position; name (a link to the competitor unless the row is our own); overall
  score chip; the page's own columns; coverage %. Our own row is tinted (`RankedTable.tsx`).

Dashboard (`dashboard/index.tsx`, `DashboardBody.tsx`, `DashboardCharts.tsx`, `BusinessScoresTable.tsx`, `RankingTable.tsx`, `TopPostsTable.tsx`)

- [ ] Window toggle for 7, 30 or 90 days. The server clamps the window to 7–180 days (`dashboard/index.tsx`,
  `srv/competitors/competitor.dashboard.ts`).
- [ ] "Sync now" button for the business. It is refused with CONFLICT "being read already" while a sync runs
  (`dashboard/index.tsx`).
- [ ] KPI tile "Own score", with coverage % as its hint (`DashboardBody.tsx`).
- [ ] KPI tile "Competitors": the active competitors in the business.
- [ ] KPI tile "Sources", with the failing sources as its hint.
- [ ] KPI tile "New items": items first seen in the window.
- [ ] KPI tile "Found": discovery candidates with status NEW.
- [ ] KPI tile "Open suggestions": statuses NEW, PLANNED and IN_PROGRESS.
- [ ] "Last read" line (the latest sync time) and next-step buttons: add a competitor, compare now, see suggestions
  (`DashboardBody.tsx`).
- [ ] BusinessScoresTable, one row per business. Columns: name (a link to the analysis), own score, rank, average,
  best score, best name, competitors, open suggestions (`BusinessScoresTable.tsx`).
- [ ] Empty state when the business has no competitors yet, with an Add action (`DashboardBody.tsx`).
- [ ] RankingTable is RankedTable with extra columns: followers, growth % (30 days), engagement %, posts per week
  (`RankingTable.tsx`).
- [ ] Chart "Score trend" (line). Series: own, best competitor and competitor average, one point per day from the daily
  CompetitorScore rows (`DashboardCharts.tsx`).
- [ ] Chart "By dimension" (bars). Series: own, best and average, only for dimensions that were measured.
- [ ] Chart "Audience trend" (line): own followers against all competitors' followers per day.
- [ ] Chart "Audience share" (bars): the top 10 by followers.
- [ ] Chart "Source kinds" (bars): how many sources of each kind.
- [ ] LatestCard: the headline and summary of the newest comparison, with a link to the analysis page
  (`DashboardBody.tsx`).
- [ ] TopPostsTable: the 8 items ranked by `likes + 3*comments + views/20` within the window. Columns: competitor,
  post (link), network, likes, comments, views, published (`TopPostsTable.tsx`, `competitor.dashboard.ts` `TOP_ITEMS`).

Analysis (`analysis/index.tsx`, `AnalysisView.tsx`, `ScoreMatrix.tsx`)

- [ ] "Compare now" (managers only). It starts the analysis. The page polls while `comparing`, and the server answers
  CONFLICT "being compared already" while one runs (`analysis/index.tsx`).
- [ ] StateLine: an info alert while running, a warning with `analysis_error` after a failure, and the next analysis
  time (`analysis/index.tsx`).
- [ ] ScoreMatrix: one row per competitor plus our own. One column per dimension whose weight is above 0, headed
  "name (weight)". Cells are score chips (`ScoreMatrix.tsx`).
- [ ] History picker over the last 20 comparisons (`competitor_analyses`) (`analysis/index.tsx`).
- [ ] AnalysisView shows:
  - headline;
  - subtitle: date, own score, and how many suggestions were added;
  - summary;
  - SWOT bullets (strengths, weaknesses, opportunities, threats; at most 5 each);
  - a "written by AI" note;
  - PointCards with an area chip, an impact chip, links to the named competitors, "they do", "we do", "gap",
    "recommendation" and evidence references `[C1-3]` resolved to items.

  (`AnalysisView.tsx`)

### Server behaviour

- [ ] Scoring is by rule, with no AI (`srv/competitors/competitor.scoring.ts`, `competitor.score.ts`):
  - REACH: `log(followers)` against the biggest in the business.
  - ENGAGEMENT: `(1-exp(-eng/2.5))*100`.
  - ACTIVITY: 70% posts per week (7 a week counts as full) and 30% recency (30 days without a post is stale).
  - GROWTH: `50 + 10*pct` over 30 days, from the nearest snapshot within ±10 days.
  - CONTENT: the average of formats/4 and avg_views against the biggest.
  - WEB: `web_score`, from the 12 website checks.
  - REPUTATION: Bayesian, with a prior of 4 stars from 20 ratings, then `(r-1)/4*100`.
  - COMMUNITY: members and messages per week against the biggest.
- [ ] Each dimension is clamped to 0–100, and a null dimension is left out. Overall is the weighted mean of the measured
  dimensions. `coverage_pct` is the share of weight that was measured. Equal scores share a rank, and null has no rank
  (`competitor.scoring.ts`).
- [ ] Default weights: REACH 20, ENGAGEMENT 20, ACTIVITY 15, GROWTH 10, CONTENT 10, WEB 10, REPUTATION 10, COMMUNITY 5.
  A business may use its own weights (`competitor.settings.ts`).
- [ ] One CompetitorScore row per business, owner (OWN or COMPETITOR id) and day. `last_score` is copied onto the
  competitor row (`competitor.results.model.ts`).
- [ ] Analysis has three steps:
  1. Score the business.
  2. Run the AI prompt `competitors.compare` over at most 12 competitors, with evidence references. It returns at most
     10 points and a SWOT of at most 5 items each.
  3. Run the AI prompt `competitors.suggest` to add suggestions, de-duplicated by a sha256 key of the meaningful title
     words. A duplicate raises `times_suggested`.

  A failure is retried after 1 day. Otherwise the next analysis is after `analysis_every_days`
  (`competitor.analysis.ts`, `competitor.suggestions.ts`).
- [ ] Scheduler: every 15 minutes, first run after 4 minutes, on the cluster leader. Passes, in order:
  - syncPass: at most 6 due subjects;
  - analysisPass: at most 1 business;
  - discoveryPass: at most 1, and only when the search provider is configured.

  Each pass has its own switch in settings (`competitor.scheduler.ts`, `competitor.jobs.ts`).
- [ ] Leases: sync 30 min and analysis 20 min. A second start gets CONFLICT (`competitor.jobs.ts`).
- [ ] `ensureFirstBusiness` makes the first business once, from the brand name, the website URL and every connected
  social account (`competitor.first.ts`).
- [ ] Each pass runs as a marketing run with steps (`withRun` / `run.step`), shown on the Activity page
  (`srv/runs/marketingRun.service.ts`).
- [ ] Permissions:
  - TEAM (SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR): every read.
  - MANAGERS (the same without MARKETING_EDITOR): run analysis.

  (`srv/competitors/competitor.resolver.ts`)

### MCP

- [ ] Duncit reads (`mcp/docs/competitors.docs.ts`): `marketing_competitor_dashboard`, `marketing_competitor_comparison`,
  `marketing_competitor_analyses`, `marketing_competitor_businesses`.
- [ ] Duncit writes: `marketing_run_competitor_analysis`, `marketing_sync_competitor_business`.
- [ ] dashapp must expose these through `Extension::mcp_tools`:
  - reads `competitors_dashboard` (business, days), `competitors_comparison` (business: the score matrix and ranks) and
    `competitors_analyses` (business, limit);
  - writes `competitors_run_analysis` and `competitors_sync_business`.

### dashapp today

- Status: **missing**. There is no competitor module, page, extension route or job in
  `portals/marketing/{portal.json,web/src,server/src}`. The CRM's `competitor` option in `portals/crm/portal.json` is
  only a lead-source value.
- [ ] Gap: collections `competitor-businesses`, `competitor-scores` (daily), `competitor-analyses`,
  `competitor-snapshots`.
- [ ] Gap: scoring engine (8 dimensions, weights, coverage, ranks) in Rust.
- [ ] Gap: the 15-minute scheduler with leases, and the runs shown in Activity.
- [ ] Gap: AI compare and suggest through the AI portal (feature keys, prompts, limits, call recording).
- [ ] Gap: dashboard page with KPI tiles and five charts (ui `ChartGrid` / `SpecChart` can draw them), analysis page,
  history picker, polling.
- [ ] Gap: the MCP tools above.

Size: 14 components (dashboard 6, analysis 3, frame 5).

---

## 2. Competitors: list, detail, sources and discovery (`competitors-list-detail-sources`)

Routes: `/competitors/all` (tabs `tracked` and `found`, `?selectedtab=found`) and `/competitors/all/:competitorId`
(`pages/competitors/routes.tsx`).

Sources: `pages/competitors/list/{index,TrackedTab,FoundTab,SearchPanel,competitorColumns,candidateColumns}.tsx`,
`pages/competitors/detail/{index,OverviewTab,ScoresCard,SourcesPanel,SourceCard,ContentTab}.tsx`,
`pages/competitors/competitor-form/*`, `pages/competitors/source-form/*`, `pages/competitors/search-form/*`.
Server: `srv/competitors/competitor.{service,validate,sync,links,web,context,discovery,view,model,types}.ts`,
`srv/competitors/readers/{index,instagram.reader,youtube.reader,website.reader,listing.reader,own.reader,reader.posts}.ts`.

### Entities and enums (`pages/competitors/types.ts`, `srv/competitors/competitor.types.ts`)

- [ ] Competitor:
  - name, city, description, notes;
  - business_ids[];
  - status ACTIVE, PAUSED or ARCHIVED;
  - origin MANUAL or FOUND;
  - logo_url, last_score;
  - source_count, failing_sources;
  - last_synced_at, next_sync_at, syncing;
  - context: AI summary, positioning, audience, pricing, tone, offers, themes, recent moves, strengths, weaknesses,
    context_error.
- [ ] Source:
  - owner COMPETITOR or OWN;
  - kind, one of 14: INSTAGRAM, YOUTUBE, WEBSITE, FACEBOOK, THREADS, X, LINKEDIN, PINTEREST, TELEGRAM, WHATSAPP_GROUP,
    GOOGLE_PLACE, PLAY_STORE, APP_STORE, REFERENCE;
  - read way OFFICIAL_API, CONNECTED_ACCOUNT, PUBLIC_PAGE, WEB_SEARCH or WHATSAPP;
  - status NEW, OK, PARTIAL, UNREADABLE or FAILED;
  - link, label, active, found (auto-attached), message, last_read_at;
  - metrics: the 15 keys followers, posts_total, posts_per_week, days_since_last_post, engagement_rate_pct, avg_likes,
    avg_comments, avg_views, video_share_pct, rating, rating_count, members, messages_per_week, pages, web_score;
  - checks: https, title, description, share_card, mobile, canonical, structured_data, sitemap, app_links,
    call_to_action, pricing, blog.
- [ ] Item: kind POST, VIDEO, PAGE, MESSAGE or RESULT; network, link, text, likes, comments, views, published_at,
  purge_at.
- [ ] Candidate: name, fit score, why, city, place links, status NEW, ADDED or DISMISSED, found_on.
- [ ] Search: brief, status RUNNING, DONE or FAILED, found and added counts, started and ended.

### Screens

Tracked tab (`list/TrackedTab.tsx`, `list/competitorColumns.tsx`)

- [ ] Server-paged table. Columns:
  - name with logo avatar;
  - score chip;
  - businesses;
  - city;
  - accounts, shown as "N (M failing)";
  - status chip;
  - last read;
  - added (hidden by default).
- [ ] Default sort `last_score desc`. Search on name, city and description. Filters on status, business, city and
  origin (`COMPETITOR_TABLE` in `srv/competitors/competitor.view.ts`).
- [ ] Row click opens the detail page. The "Add competitor" button opens CompetitorDialog.
- [ ] Row menu:
  - Sync now;
  - Pause or Resume;
  - Archive;
  - Delete (managers only, after a confirm that warns sources go and suggestions lose the link).
- [ ] Polls while any row is syncing.
- [ ] Empty state with Add.

Found tab (`list/FoundTab.tsx`, `list/SearchPanel.tsx`, `list/candidateColumns.tsx`, `search-form/*`)

- [ ] SearchPanel, managers only. SearchForm has `brief` (at most 500 characters; blank means a general search) and a
  Start button. Below it are the last 3 searches with a status chip, found and added counts and times. The candidate
  table refetches when a search ends.
- [ ] Candidates table. Columns: name, fit score, why, city, place links, status chip, found on.
- [ ] Row actions: Add (creates a competitor with origin FOUND) and Dismiss (only while NEW). Bulk dismiss is
  `dismiss_competitor_candidates`.
- [ ] Filters on status and search. `CANDIDATE_TABLE` gives the sort and filter fields.

Detail (`detail/index.tsx`, `OverviewTab.tsx`, `ScoresCard.tsx`, `SourcesPanel.tsx`, `SourceCard.tsx`, `ContentTab.tsx`)

- [ ] BackHeader with a "last read" eyebrow, the name, and Edit and Sync now buttons.
- [ ] Info alert when the competitor is not ACTIVE.
- [ ] Tabs: Overview, Sources (N), Content, Suggestions.
- [ ] Overview: one ScoresCard per business. Each shows the score against our own, the rank, coverage, and a bar per
  dimension with the own value marked.
- [ ] Overview: ContextCard with the AI summary, positioning, audience, pricing, tone, offers, themes, recent moves,
  strengths and weaknesses, or `context_error`.
- [ ] Overview: audience trend over 90 days (line) and our notes.
- [ ] Sources tab, one SourceCard per source, showing:
  - kind and how it is read;
  - last read and status chip;
  - the link, and a "found" chip when auto-attached;
  - the reader's message;
  - a metrics grid (only the filled keys);
  - check chips (passed or failed);
  - an "active" switch;
  - Remove (confirmed; soft-remove).
- [ ] "Add source" opens SourceDialog.
- [ ] Content tab: items table. Columns: post link, network, kind, likes, comments, views, published. Default sort
  `published desc` (`ITEM_TABLE`).
- [ ] Suggestions tab: SuggestionsTable filtered to `competitor_id` (group 3).

Forms

- [ ] CompetitorForm (`competitor-form/competitor.types.tsx`):
  - name: text, required, 2–80.
  - city: text, at most 60, with a hint.
  - business_ids: multi-select, at least 1.
  - status: select. Edit only.
  - links: longtext, one per line, at most 25, each at most 500. New only. A new competitor is read straight away.
  - description: at most 1000.
  - notes: at most 2000.
- [ ] SourceForm (`source-form/source.types.tsx`, `PickFields.tsx`):
  - `way` is LINK or ACCOUNT. ACCOUNT is offered only when owner is OWN.
  - LINK: link (required, at most 500) and kind (AUTO or any kind except WHATSAPP_GROUP). GOOGLE_PLACE needs no link
    and defaults to `https://maps.google.com/`.
  - ACCOUNT: an autocomplete over the organization's connected social accounts (`competitor_own_accounts`).
  - label: at most 80.
  - The WhatsApp way is excluded (see Exclusions).

### Server behaviour

- [ ] Limits: 20 businesses, 100 competitors, 25 sources per competitor, bulk changes of 100. Each is refused with a
  message naming the field (`competitor.validate.ts`).
- [ ] Sync (`competitor.sync.ts`):
  - It reads each active source with its reader.
  - Items are upserted with `purge_at` set from the retention days, and one snapshot is kept per day.
  - Competitor counts are updated: `source_count`, `failing_sources`, `logo_url`.
  - `next_sync_at` doubles with each failure in a row (up to 2^6) and is capped at one week.
- [ ] Links a competitor's own site names become FOUND sources, up to 25, when `auto_attach_links` is on
  (`competitor.links.ts`).
- [ ] Context is refreshed by AI unless it was refreshed in the last 48 h. It runs only when what was read changed
  (`competitor.context.ts`).
- [ ] Readers (`readers/*`, `competitor.web.ts`):
  - Instagram and YouTube: official API.
  - Website and Reference: public page. robots.txt is respected, the target is SSRF-checked, timeout 12 s, cap 1.5 MB,
    at most `pages_per_site` pages, and the 12 website checks are scored into `web_score`.
  - Facebook, Threads, X, LinkedIn, Pinterest: web search.
  - Telegram: public page.
  - Google Place: by search.
  - Play Store: public page.
  - App Store: official lookup.
  - Own connected account: from stored sync data.
- [ ] Discovery (`competitor.discovery.ts`):
  1. The AI plans at most 5 queries.
  2. The search provider (Serper) returns at most 60 results.
  3. The AI picks candidates. Anything already tracked by name or account is skipped.

  Rules:
  - Only one RUNNING search at a time (CONFLICT).
  - A search running for more than 15 minutes is marked FAILED.
  - No provider gives NOT_CONFIGURED.
  - A failure is retried the next day.
- [ ] Adding a candidate is refused if any of its accounts is already tracked. The new competitor is origin FOUND.
- [ ] Deleting a competitor:
  - its sources are removed;
  - it is taken off suggestions;
  - its candidates are dismissed;
  - scores are refreshed.
- [ ] Read data is indexed into the AI knowledge index when `intel_index` is on (`competitor.intel.ts`).
- [ ] Permissions:
  - TEAM: create and update competitors, add, update and remove sources, sync, add candidates, dismiss.
  - MANAGERS: delete a competitor, start a search.

### MCP

- [ ] Duncit reads: `marketing_competitors_table`, `marketing_competitor_detail`, `marketing_competitor_items_table`,
  `marketing_competitor_candidates_table`, `marketing_competitor_searches`, `marketing_competitor_own_accounts`.
- [ ] Duncit writes: `marketing_create_competitor`, `marketing_update_competitor`, `marketing_delete_competitor`,
  `marketing_add_competitor_source`, `marketing_update_competitor_source`, `marketing_remove_competitor_source`,
  `marketing_sync_competitor`, `marketing_start_competitor_search`, `marketing_add_competitor_candidate`,
  `marketing_dismiss_competitor_candidates`.
- [ ] dashapp must expose:
  - reads `competitors_list` (paged, search, filters), `competitors_get` (with sources, context and scores),
    `competitors_items` (paged), `competitors_candidates`, `competitors_searches`;
  - writes `competitors_create`, `competitors_update`, `competitors_delete`, `competitors_add_source`,
    `competitors_update_source`, `competitors_remove_source`, `competitors_sync`, `competitors_start_search`,
    `competitors_add_candidate`, `competitors_dismiss_candidates`.

### dashapp today

- Status: **missing**.
- [ ] Gap: collections `competitors`, `competitor-sources`, `competitor-items`, `competitor-candidates`,
  `competitor-searches`.
- [ ] Gap: the readers in Rust. They need a safe fetch (SSRF guard, robots, limits), a search provider in Integrations,
  and the Instagram and YouTube APIs through Integrations' connected accounts.
- [ ] Gap: list page (two tabs, server table, row menu, polling), detail page with four tabs, SourceCard, the three
  forms.
- [ ] Gap: discovery flow with AI and search.

Size: 24 components (list 6, detail 6, competitor-form 4, source-form 5, search-form 3).

---

## 3. Competitors: suggestions (`competitors-suggestions`)

Route: `/competitors/suggestions` (`?business=`). Also embedded in the competitor detail page's Suggestions tab.

Sources: `pages/competitors/suggestions/{index,SuggestionsTable,suggestionColumns,BulkBar,SuggestionDrawer}.tsx`,
`pages/competitors/suggestion-form/*`, `pages/competitors/suggestion-work-form/*`. Server:
`srv/competitors/competitor.suggestions.ts`, `competitor.service.ts`, `competitor.view.ts` (`SUGGESTION_TABLE`).

### Screens

- [ ] Server table. Columns:
  - what (a link that opens the drawer);
  - area chip, from 10 areas: CONTENT, ADS, OFFER, PRODUCT, COMMUNITY, PARTNERSHIP, WEBSITE, SEO, REPUTATION, OTHER;
  - impact chip (LOW, MEDIUM, HIGH);
  - effort;
  - status chip (NEW, PLANNED, IN_PROGRESS, DONE, DISMISSED);
  - competitors (names);
  - owner;
  - due;
  - times suggested;
  - added.

  (`suggestionColumns.tsx`)
- [ ] Default sort `impact desc`. Filters on status, area, impact, owner and competitor. Search on title and detail.
- [ ] Row menu moves the suggestion to each other status. Delete is for managers, after a confirm.
- [ ] Row selection opens BulkBar: "Set status" for every ticked row, at most 100 (`BulkBar.tsx`).
- [ ] "Add suggestion" button opens SuggestionDialog (`suggestion-form/SuggestionDialog.tsx`).
- [ ] SuggestionForm fields:
  - title: required, 3–160.
  - detail: at most 2000.
  - area: default CONTENT.
  - impact: default MEDIUM.
  - effort: default MEDIUM.
- [ ] SuggestionDrawer (DetailsDrawer) shows:
  - title, area, impact and effort;
  - origin (AI analysis or manual), times suggested, linked competitors and evidence;
  - WorkForm.

  (`SuggestionDrawer.tsx`)
- [ ] WorkForm (`suggestion-work-form/work.types.tsx`):
  - status;
  - impact;
  - effort;
  - assignee: autocomplete of the people who can open the portal (`AUDIENCE_LIST_OWNERS`);
  - due date: clearable;
  - note: at most 2000.
- [ ] Empty state.

### Server behaviour

- [ ] AI suggestions are de-duplicated by a sha256 key of the meaningful title words. A duplicate increments
  `times_suggested` and adds competitors (`competitor.suggestions.ts`).
- [ ] Bulk update at most 100 at once. Delete is MANAGERS only. Create and update are TEAM
  (`competitor.resolver.ts`).
- [ ] Deleting a competitor removes it from every suggestion's competitor list.

### MCP

- [ ] Duncit: `marketing_competitor_suggestions_table`, `marketing_create_competitor_suggestion`,
  `marketing_update_competitor_suggestions` (bulk), `marketing_delete_competitor_suggestion`.
- [ ] dashapp must expose: `competitors_suggestions` (read, paged, filters), `competitors_create_suggestion`,
  `competitors_update_suggestions` (ids[], patch), `competitors_delete_suggestion`.

### dashapp today

- Status: **missing**. Generic records could hold the suggestions (marketing `tasks` is not the same entity).
- [ ] Gap: the suggestions collection.
- [ ] Gap: table with bulk status change (ui has no bulk selection), drawer with the work form (ui has no side drawer),
  the assignee picker from portal members.

Size: 12 components (suggestions 5, suggestion-form 4, suggestion-work-form 3).

---

## 4. Competitors: settings and businesses (`competitors-settings-businesses`)

Route: `/competitors/settings`, with tabs sync, ai, weights, businesses and intel. Read-only for non-managers.

Sources: `pages/competitors/settings/{index,ConnectionsCard,BusinessesTab,BusinessCard}.tsx`,
`pages/competitors/settings-form/{settings.form,settings.types,weights.form,index}.tsx`,
`pages/competitors/business-form/*`, `pages/competitors/limits.ts`. Server: `srv/competitors/competitor.settings.ts`,
`competitor.service.ts`, `competitor.first.ts`.

### Screens

- [ ] Sync tab, ConnectionsCard: whether the search provider, Instagram, YouTube and WhatsApp are ready, each with a
  "connect" link to where it is set up (`ConnectionsCard.tsx`).
- [ ] Sync tab, switches: `sync_enabled`, `auto_attach_links`.
- [ ] Sync tab, numbers, each with its range:
  - `sync_every_hours`: 6–168, default 24;
  - `posts_per_source`: 5–100, default 25;
  - `pages_per_site`: 1–30, default 8;
  - `retention_days`: 30–730, default 180.

  (`settings-form/settings.types.tsx`, `limits.ts`)
- [ ] AI tab, switches: `analysis_enabled`, `discovery_enabled`.
- [ ] AI tab, numbers:
  - `analysis_every_days`: 1–30, default 7;
  - `suggestions_per_analysis`: 3–20, default 8;
  - `discovery_every_days`: 7–90, default 14;
  - `candidates_per_search`: 5–40, default 15.
- [ ] Weights tab: 8 number fields, each 0–100. At least one must be above 0 (`settings-form/weights.form.tsx`).
- [ ] Businesses tab: one BusinessCard per business with three folds:
  - details;
  - own accounts: SourcesPanel with owner OWN;
  - weights: an "own weights" switch, otherwise the business follows settings.

  Delete business is refused while some competitor belongs only to it. There is an "Add business" button
  (`BusinessesTab.tsx`, `BusinessCard.tsx`).
- [ ] BusinessForm (`business-form/business.types.tsx`):
  - name: 2–80;
  - description: at most 1000;
  - keywords: chips, at most 30, each at most 60;
  - cities: chips, at most 30, each at most 60;
  - `is_active`: switch.
- [ ] Intel tab: indexed document count and switches `intel_index` and `intel_own_knowledge`.

### Server behaviour

- [ ] A stored setting outside its limits falls back to its default (`competitor.settings.ts`).
- [ ] Save and delete business, and update settings, are MANAGERS only. Reading is TEAM.
- [ ] The first business is made once, from the brand and the connected accounts (`competitor.first.ts`).

### MCP

- [ ] Duncit: `marketing_competitor_settings`, `marketing_update_competitor_settings`,
  `marketing_competitor_businesses`, `marketing_save_competitor_business`, `marketing_delete_competitor_business`,
  `marketing_competitor_own_sources`.
- [ ] dashapp must expose: `competitors_settings` and `competitors_update_settings`, `competitors_businesses`,
  `competitors_save_business` and `competitors_delete_business`.

### dashapp today

- Status: **missing**.
- [ ] Gap: a settings singleton record with range-checked defaults.
- [ ] Gap: businesses collection.
- [ ] Gap: settings page with five tabs, chips inputs, folds.
- [ ] Gap: Integrations readiness lookup (search provider, Instagram, YouTube).

Size: 11 components (settings 4, settings-form 4, business-form 3).

---

## 5. App occasions: live, looks gallery and schedule (`app-occasions-live-themes-schedule`)

A festive look (palette, particles, flyers, fireworks, overlays, garland, greeting) that the organization's apps and
mobile web wear. It is pinned by hand or switched by dated windows.

Routes:

- `/occasions/app`, tabs `live`, `themes`, `schedule` and `app-icons`. The `store` tab is excluded.
- `/occasions` and `/occasions/themes/*` redirect here.

(`pages/occasions-page/routes.tsx`, `paths.ts`)

Sources: `pages/occasions-page/{OccasionsPage,index,rhf-fields,routes}.tsx`, `copy.ts`, `queries.ts`, `paths.ts`,
`live/*`, `live-mode-form/*`, `themes/*`, `duplicate-look-form/*`, `schedule/*`, `schedule-form/*`, `preview/*`.
Server: `srv/occasions/occasion.{service,validate,types,model,schema,resolver,palettes,catalogue,catalogue.build,catalogue.indian,catalogue.world}.ts`.

### Entities (`srv/occasions/occasion.types.ts`, `occasion.model.ts`)

- [ ] Look (OccasionTheme):
  - key (unique slug made from the name; `-2`, `-3` and so on on a clash);
  - name, description;
  - region: INDIAN, NATIONAL, WESTERN, GLOBAL or CUSTOM;
  - color_mode: AUTO, LIGHT or DARK;
  - palette_light and palette_dark, 19 tokens each: bg, surface, soft, ink, muted, border, inputBorder, primary,
    primaryHover, primaryActive, onPrimary, accent, onAccent, brand, success, warning, error, info, onSemantic;
  - particles[], flyers[], fireworks, overlays[], garland, greeting;
  - starts_at, ends_at, schedule_enabled, sort_order;
  - is_builtin, is_archived, updated_at.
- [ ] Occasion settings singleton: mode NORMAL, MANUAL or SCHEDULE, and `manual_key`.

### Screens

Live tab (`live/LiveTab.tsx`, `live/LiveHero.tsx`, `live/useSetLiveMode.ts`, `live-mode-form/*`)

- [ ] LiveHero:
  - a large phone preview with a light/dark toggle, pinned when the look sets its own colour mode;
  - name and description, or "house look" when none;
  - a source chip (MANUAL, SCHEDULE, PREVIEW, NONE) and a mode chip;
  - the greeting;
  - the next change time (`next_change_at`);
  - "Open on mobile web" (`<mweb>/?occasion=<key>`);
  - an Edit link.
- [ ] LiveModeForm:
  - radio cards for NORMAL (house look), MANUAL (pin one look) and SCHEDULE (dated windows);
  - MANUAL needs a non-archived look picked;
  - every change is confirmed, with a message for each mode.

Looks gallery (`themes/{ThemesTab,ThemesToolbar,ThemeCard,ThemeCardMenu,filterThemes,useThemeActions}`)

- [ ] Toolbar:
  - search on name, description and key;
  - a "show archived" switch;
  - a "New look" button;
  - region filter chips.
- [ ] Looks are grouped by region in REGION_ORDER, with a count per region. Inside a region they sort by `sort_order`,
  then by name (`occasion.service.ts` `list`).
- [ ] ThemeCard:
  - a still phone preview;
  - a "Live now" chip;
  - name and a 2-line description;
  - palette swatches;
  - a date chip (filled when the schedule is on, outlined when off);
  - a "Built-in" chip and an "Archived" chip.
- [ ] Card actions:
  - Preview, which opens PreviewDialog (`preview/PreviewDialog.tsx`);
  - Edit;
  - "Apply now", shown when the look is not archived and not live. It pins MANUAL after a confirm.
- [ ] Card menu:
  - Duplicate: DuplicateLookForm asks for a name (at most 60, default "Copy of ..."), then opens the copy's editor.
  - Archive or Unarchive.
  - Reset: built-in only, after a warning confirm.
  - Delete: custom only, after a destructive confirm.

Schedule tab (`schedule/{ScheduleTab,ScheduleItem,scheduleOrder}`, `schedule-form/*`)

- [ ] Alert: dates count only in SCHEDULE mode, with a "change mode" link.
- [ ] Rows in this order:
  1. RUNNING;
  2. UPCOMING, by start;
  3. ENDED, the most recent end first;
  4. UNSCHEDULED, by name.

  (`scheduleOrder.ts`)
- [ ] Each row shows a colour stripe, the window text, a state chip, an on/off chip, a priority chip and an Edit
  button.
- [ ] ScheduleForm dialog:
  - `starts_at`: datetime;
  - `ends_at`: datetime;
  - `sort_order`: integer from −1000 to 1000;
  - `schedule_enabled`: switch.

  Both dates are required when enabled, and the end must be after the start (`schedule-form/schedule.types.tsx`,
  `occasion.validate.ts`).

Preview pieces (`preview/{PhonePreview,PaletteSwatches,ModeToggle,PreviewDialog,palette,token-copy,usePreviewMode}`)

- [ ] PhonePreview: a device frame that draws the app's home screen with the look's palette and its animated layers
  (particles, flyers, fireworks, overlays, garland). It has a still mode for cards.
- [ ] PaletteSwatches, the ModeToggle (light/dark), and the token names in words (`token-copy.ts`).

### Server behaviour (`occasion.service.ts`, `occasion.validate.ts`)

- [ ] `live(preview?)` works out what the apps wear now:
  - A `preview` key shows that look with source PREVIEW. Nothing changes for anyone else.
  - In MANUAL mode, the pinned look if it is not archived, otherwise NONE.
  - In SCHEDULE mode, among the enabled, non-archived windows open now (on the application clock), the higher
    `sort_order` wins and a tie goes to the later start. `next_change_at` is the next window edge.
  - In NORMAL mode, NONE.
- [ ] The application clock may be a custom test time from settings, and the scheduled look follows it (`appNowMs`).
- [ ] `occasionLive` is public. Apps paint the look before sign-in. Every other call needs SUPER_ADMIN, CITY_ADMIN or
  MARKETING_MANAGER (`occasion.resolver.ts`).
- [ ] Archiving or deleting the pinned look is refused: "This look is live right now. Switch the apps to another look
  first".
- [ ] Built-in looks cannot be deleted; they are archived instead. Reset puts the shipped values back and keeps the
  schedule.
- [ ] Duplicate copies a look as region CUSTOM with the schedule off.
- [ ] `seedBuiltins` adds the shipped catalogue of Indian and world festivals (`occasion.catalogue.*`) on start and never
  overwrites a look that exists.
- [ ] Setting the live mode is logged with the actor (`logs.server.info('occasions','liveChanged')`).

### MCP

- [ ] Duncit: `marketing_occasion_themes`, `marketing_occasion_theme`, `marketing_occasion_live` (also on shared
  connectors, `mcp/connector-shared.ts`), `marketing_occasion_settings`, `marketing_duplicate_occasion_theme`,
  `marketing_reset_occasion_theme`, `marketing_archive_occasion_theme`, `marketing_delete_occasion_theme`,
  `marketing_set_occasion_schedule`, `marketing_set_occasion_live`.
- [ ] dashapp must expose:
  - reads `occasions_looks`, `occasions_look`, `occasions_live` (preview key optional);
  - writes `occasions_duplicate_look`, `occasions_reset_look`, `occasions_archive_look`, `occasions_delete_look`,
    `occasions_set_schedule`, `occasions_set_live`.

### dashapp today

- Status: **missing**. dashapp has organization branding colours (`portals/admin`, `settings/branding`) but no festive
  looks, live mode or schedule. Nothing in the client app or the portals reads a live look.
- [ ] Gap: looks collection, settings singleton, the shipped catalogue seed.
- [ ] Gap: the public `GET /api/public/o/{org}/occasions/live` route (`Extension::public_routes`), with short caching.
- [ ] Gap: a renderer for the client app and web (particles, flyers, fireworks, overlays, garland), shared with the
  preview.
- [ ] Gap: the three tabs, PhonePreview, the schedule ordering.

Size: 25 components (root 4, live 2, live-mode-form 3, themes 4, duplicate-look-form 3, schedule 2, schedule-form 3,
preview 4).

---

## 6. App occasions: look editor (`app-occasions-look-editor`)

Routes: `/occasions/app/themes/new` and `/occasions/app/themes/:key` (`pages/occasions-page/routes.tsx`).

Sources: `pages/occasions-page/editor/{OccasionThemeEditorPage,index}.tsx` and every file in
`pages/occasions-page/occasion-theme-form/`:

- ArtworkThumb, AtmosphereSection, BasicsSection, ColorField, ColorInput, ColorListField, ColoursSection,
  ContrastChip, EditorPreview, FireworksSection, FlyerFields, FlyersSection, GarlandSection, LayerList,
  PaletteFields, ParticleLayerFields, ParticlesSection, ShapePicker, SliderField;
- `form-copy.ts`, `new-layers.ts`, `occasion-theme.form.tsx`, `occasion-theme.limits.ts`,
  `occasion-theme.mapping.ts`, `occasion-theme.schema.ts`, `occasion-theme.types.tsx`, `useSeedColor.ts`.

Server: `srv/occasions/occasion.validate.ts` (`lookFrom`, `keyFrom`), `occasion.service.ts` (`save`).

### Screens

- [ ] BackHeader. The form is on the left and a live EditorPreview (PhonePreview) is on the right, sticky on wide
  screens (`OccasionThemeEditorPage.tsx`, `EditorPreview.tsx`).
- [ ] Sticky action bar:
  - Cancel, with a discard confirm when there are unsaved changes;
  - Save, which goes back to the gallery;
  - "Save & apply now", which confirms, saves, pins MANUAL and opens the Live tab.
- [ ] Basics section (`BasicsSection.tsx`):
  - name: required, at most 60;
  - region: select;
  - description: at most 280;
  - greeting: at most 80;
  - colour mode: AUTO, LIGHT or DARK.
- [ ] Colours section (`ColoursSection.tsx`, `PaletteFields.tsx`, `ColorField.tsx`, `ColorInput.tsx`,
  `ContrastChip.tsx`, `useSeedColor.ts`):
  - a light/dark toggle, each with an error flag;
  - the 10 key tokens, and the other 9 in a collapse;
  - each colour field shows the house value as its placeholder and accepts a hex value only;
  - contrast chips (WCAG ratio) for primary/onPrimary and accent/onAccent;
  - seed from one colour.
- [ ] Particles section (`ParticlesSection.tsx`, `ParticleLayerFields.tsx`, `ShapePicker.tsx`, `LayerList.tsx`,
  `SliderField.tsx`), up to 4 layers. Each layer has:
  - ShapePicker over 30 shapes (CIRCLE ... MARIGOLD);
  - colours: 1–8;
  - motion: FALL, RISE, DRIFT or TWINKLE;
  - count: slider 0–160;
  - size: pair 2–120 (minimum 2–96, maximum at least the minimum);
  - speed: 1–600;
  - opacity: 0.05–1;
  - custom SVG paths: at most 6 lines, each at most 4000 characters, path commands only.

  A layer needs at least one shape or path. Default layer: count 30, size [6, 14], speed 40, opacity 0.9
  (`new-layers.ts`).
- [ ] Flyers section (`FlyersSection.tsx`, `FlyerFields.tsx`, `ArtworkThumb.tsx`), up to 3. Each flyer has:
  - artwork: SANTA_SLEIGH, WITCH_BROOM, KITE, HOT_AIR_BALLOON, SHOOTING_STAR, CUSTOM (layers of path, fill, stroke,
    stroke_width, x, y, which an agent can write) or IMAGE (an https image from the media picker, folder
    `/occasions/flyers`);
  - direction: LTR or RTL;
  - trail colour;
  - altitude: pair 0–90;
  - size: 24–480;
  - duration: 2–60 s;
  - interval: 2–600 s and at least the duration;
  - bob: 0–60.

  Default flyer: altitude [10, 25], size 160, duration 12, interval 30, bob 8.
- [ ] Fireworks section (`FireworksSection.tsx`):
  - enabled;
  - colours: required when enabled;
  - bursts a minute: 1–60, default 12;
  - sparks: 6–60, default 28;
  - radius: 20–300, default 90.
- [ ] Atmosphere section (`AtmosphereSection.tsx`), up to 3 washes. Each has a style (GLOW_TOP, VIGNETTE or FOG), a
  colour and an opacity of 0–1 (default 0.2).
- [ ] Garland section (`GarlandSection.tsx`): style NONE, STRING_LIGHTS, BUNTING, MARIGOLD, SPIDER_WEB or ICICLES,
  plus colours (`ColorListField.tsx`).
- [ ] The form-to-API mapping sends only the fields that changed when editing (`occasion-theme.mapping.ts`).

### Server behaviour

- [ ] `save(key?, input)`:
  - with no key, it creates a look from BLANK_LOOK (house palettes, nothing on screen) and makes the key unique;
  - with a key, it changes only the fields sent;
  - `runValidators` is on.
- [ ] Validation (`occasion.validate.ts`), each failure refused with a field-named message:
  - a colour must be hex `#RRGGBB`;
  - path data is length- and pattern-checked;
  - numbers are clamped to their ranges;
  - a flyer image must be an `https://` URL;
  - IMAGE needs an image, and CUSTOM needs at least one layer;
  - fireworks need a colour when enabled;
  - a look needs a name with at least one letter or digit.

### MCP

- [ ] Duncit: `marketing_save_occasion_theme` (key optional, input), with the reads from group 5.
- [ ] dashapp must expose `occasions_save_look` (create or partial update, the same validation).

### dashapp today

- Status: **missing**.
- [ ] Gap: the editor page with a live preview.
- [ ] Gap: colour field with contrast check, colour list, range sliders, shape picker, layer lists, media picker into a
  folder, and a discard guard.
- [ ] Gap: server validation in Rust.

Size: 24 components (editor 2, occasion-theme-form 22).

---

## 7. App occasions: app icons (`app-occasions-app-icons`)

Route: `/occasions/app?tab=app-icons`.

Sources: `pages/occasions-page/app-icons/{AppIconsTab.tsx,queries.ts}` and
`pages/occasions-page/app-icons/occasion-icons-form/{occasion-icons.form,occasion-icons.types,OccasionIconRow,index}.tsx`.
Server: branding settings (`server/src/modules/platform/settings/settings.schema.ts`, field
`branding.occasional_icons`, mutation `updateOccasionalIcons`).

### Screens

- [ ] A list of icon windows, at most `MAX_ICONS`. Each row (`OccasionIconRow.tsx`) has:
  - slug: required, URL slug;
  - label: at most 60;
  - `starts_at` and `ends_at`: required, end after start;
  - `icon_url`: an upload through the media picker;
  - `is_active`: switch;
  - `sort_order`: whole number.
- [ ] Add, remove and reorder rows, then save the whole list (`occasion-icons.form.tsx`).
- [ ] The generic part is kept: dated icon windows with a priority and an active switch, served to the organization's
  apps. `fallback_icon` is dropped (see Exclusions).

### MCP

- [ ] Duncit: `platform_branding` (read) and `platform_update_occasional_icons` (write; self-service list in
  `mcp/self-service.ts`).
- [ ] dashapp must expose `occasions_app_icons` and `occasions_set_app_icons`.

### dashapp today

- Status: **missing**. Admin branding (`portals/admin`, `GET/PUT settings/branding`) holds one logo and colours, and no
  dated icons.
- [ ] Gap: an icon-windows list, and the public read that apps use to pick today's icon.

Size: 5 components.

---

## 8. Website experience: editor and component forms (`website-experience-editor`)

Website campaigns and website occasions share one engine: records made of components placed on the organization's
websites, with rules, schedules, versions, a live preview and conflict checks. This group is the shared editor.

Routes: `/campaigns/website/new` (`?template=`), `/campaigns/website/:id/edit`, `/occasions/website/new`
(`?template=`) and `/occasions/website/:id/edit` (`pages/website-experience/paths.ts`).

Sources:

- `pages/website-experience/editor/`: ExperienceEditor, EditorPage, `component-names.ts`, `record.types.ts`,
  `useEditorRound.ts`, `useLocalDraft.ts`, `useRecordForm.ts`, `useSaveRecord.ts`;
- `editor/fields/`: PagesField, SitesField, TimezoneField;
- `editor/steps/`: AddComponentDialog, ComponentAccordions, ComponentRow, PlacementSelect, PlacementStep, ReviewStep,
  RulesForm, SharedBasics, SummaryRows;
- `pages/website-experience/component-form/`: FieldInput, MomentInZone, OverrideFields, RegistryFields, SectionsField,
  `component.form.tsx`, `component.types.tsx`, `names.ts`;
- `pages/website-experience/{registry,values,errors,types}.ts`, `copy/*`, `issues/*`, `conflicts/*`.

Server: `srv/websiteExperience/shared/wx.{registry,registry.campaign,registry.occasion,fields,values,component,content,errors,conflicts,sites,types}.ts`.

### Registry the editor is built from (`registry.ts`, `srv/websiteExperience/shared/wx.registry*.ts`, `wx.fields.ts`)

- [ ] Component definition:
  - type, kind (CAMPAIGN or OCCASION);
  - category: PROMOTION, DECORATIVE, BRANDING or INTERACTIVE;
  - layer: FLOW, FLOATING, BLOCKING, DECORATION, THEME or PAGE;
  - allowed placements;
  - group (one of a group shows at a time);
  - intrusive, dismissible;
  - triggers, devices;
  - fields[];
  - help.
- [ ] 13 campaign components: ANNOUNCEMENT_BAR, HERO_BANNER, PROMO_POPUP, EXIT_INTENT_POPUP, FLOATING_CTA,
  INLINE_BANNER, COUNTDOWN_BANNER, STICKY_BOTTOM_BAR, LEAD_FORM, SLIDE_IN_CARD, VIDEO_BANNER, TAKEOVER, LANDING_PAGE.
- [ ] 23 occasion components: GREETING_STRIP, FESTIVE_BAR, HEADER_GARLAND, HEADER_ARTWORK, BACKGROUND,
  FOOTER_DECORATION, CORNER_DECORATION, CONFETTI, FLOATING_ELEMENTS, FESTIVE_ICONS, SEASONAL_ILLUSTRATION,
  THEME_OVERRIDE, ACCENT_COLORS, LOGO_VARIANT, HERO_ARTWORK, GREETING_TEXT, SEASONAL_BANNER, OCCASION_BADGE,
  GREETING_POPUP, CELEBRATION_CARD, OCCASION_COUNTDOWN, OCCASION_CTA, CELEBRATION_PAGE.
- [ ] Placements: TOP_BAR, HEADER, HERO, INLINE_PRIMARY, INLINE_SECONDARY, FOOTER, FLOATING, POPUP, OVERLAY,
  STICKY_BOTTOM, PAGE.
- [ ] Field types: TEXT, LONG_TEXT, LINK, IMAGE, VIDEO, COLOR, COLORS, NUMBER, BOOLEAN, DATETIME, ENUM, ENUM_LIST,
  SLUG, SECTIONS.
- [ ] Field groups: CONTENT, ACTION, MEDIA, APPEARANCE, COUNTDOWN, FORM, EFFECT, PAGE.
- [ ] Each field may have required, max_length, min/max, options, a default (JSON), help, and
  `depends_on {field, values}` (`*` means "is filled").
- [ ] The value keys (fragment `COMPONENT_VALUES` in `queries.ts`):
  - content: eyebrow, heading, body, badge;
  - actions: cta_label, cta_url, secondary_cta_label, secondary_cta_url;
  - image: image_desktop, image_mobile, image_alt, image_position;
  - video: video_url, video_poster, video_loop, video_transcript;
  - appearance: theme, background_color, text_color, button_color, align, size, position, sticky;
  - countdown: show_countdown, countdown_to, countdown_end, countdown_end_text;
  - form: show_form, lead_type, form_fields (EMAIL, PHONE, CITY, ADDRESS, ORGANISATION, INSTAGRAM, MESSAGE),
    form_submit_label, form_consent, form_success_heading, form_success_body;
  - page: page_slug, page_seo_title, page_seo_description, sections[{heading, body, image_url}];
  - effects: shapes, colors, motion, intensity, garland_style, overlay_style, overlay_color, side, corners;
  - branding: light_primary, dark_primary, light_background, dark_background, logo_light, logo_dark.
- [ ] Client rules (`registry.ts`):
  - `isFieldShown`: conditional fields, chained through hidden parents.
  - `layerAt`: POPUP is always BLOCKING, and FLOATING placed inline becomes FLOW.
  - `triggersAt`: only FLOATING and BLOCKING take triggers; the rest is IMMEDIATE.
  - `hasFrequency`: not for THEME or PAGE.
  - `canClose`, and `canConvert` (has an ACTION or FORM field and is not a PAGE).
  - `placementsFor`: placements every chosen site supports.
  - `componentsFor`.
  - `pageOptions`: pages reachable for a placement, with `/*` patterns.

### Screens

- [ ] Split screen: the wizard on the left and PreviewPanel on the right (sticky on large screens)
  (`ExperienceEditor.tsx`).
- [ ] Six steps (`STEP_KEYS`): basics, placement, content, rules, schedule, review. "openAll" lets the person jump to any
  step. Each step validates on leave (`checkStep`).
- [ ] Basics (`SharedBasics.tsx`, `fields/SitesField.tsx`):
  - name;
  - description;
  - sites: multi-select of the organization's websites.

  Campaigns add objective, goal and UTM; occasions add type and pages (groups 11 and 12).
- [ ] Placement (`steps/PlacementStep.tsx`, `ComponentRow.tsx`, `PlacementSelect.tsx`, `AddComponentDialog.tsx`,
  `fields/PagesField.tsx`):
  - the list of components, each with an on/off switch, placement select, pages, excluded pages, and move up, move
    down and remove (confirmed);
  - "Add component" opens a dialog of the components that fit every chosen site, grouped by category with help;
  - only one PAGE component is allowed per record.
- [ ] Content (`ComponentAccordions.tsx`, `component-form/*`): one accordion per component. RegistryFields draws each
  shown field with FieldInput by type:
  - text and long text with a counter;
  - link;
  - image upload (media folder per system);
  - video;
  - colour, and a colour list;
  - number, boolean;
  - datetime in a time zone (`MomentInZone.tsx`);
  - enum, and an enum list;
  - slug;
  - sections (`SectionsField.tsx`: a repeatable list of heading, body and image).
- [ ] OverrideFields: values that differ on one website, for CONTENT, ACTION, MEDIA and APPEARANCE fields only
  (`OverrideFields.tsx`).
- [ ] Rules (`steps/RulesForm.tsx`):
  - devices: multi-select, disabled when the type has one device;
  - trigger: IMMEDIATE, DELAY (seconds, default 5), SCROLL (percent, default 40) or EXIT_INTENT, offered only for
    FLOATING and BLOCKING;
  - frequency: EVERY_VISIT, ONCE_PER_SESSION or ONCE_PER_PERIOD (hours, default 24);
  - `max_views`: 0 means no limit;
  - dismissible, and `dismiss_hours` (a dialog always closes);
  - `suppress_after_conversion`: campaigns only, and only for a component that can convert;
  - an "intrusive" note.
- [ ] Schedule: `starts_at` and `ends_at` (MomentInZone), time zone (`fields/TimezoneField.tsx`), and priority (whole
  number). Occasions add recurrence and windows.
- [ ] Review (`steps/ReviewStep.tsx`, `SummaryRows.tsx`): a summary of every step. ConflictList shows what it would meet
  on the websites: severity, site, placement, the other record and component, who wins, the reason and a suggestion.
  IssueList shows every mistake under its step, with a link to that step.
- [ ] Save draft, and "Save & publish" (publishers only). Publish asks to accept WARNING conflicts. A BLOCKING conflict
  refuses publishing (`useSaveRecord.ts`, `conflicts/useConflicts.tsx`).
- [ ] A new record gets its own address after the first save (`replace` navigation). A retry is safe with `client_key`
  (`useSaveRecord.ts`).
- [ ] Local autosave: the form is kept in localStorage 1 s after the last change. A "found draft" alert offers Restore or
  Discard and says when it was older than the saved version (`useLocalDraft.ts`, `FoundDraft` in `ExperienceEditor.tsx`).
- [ ] Version conflict: when somebody saved in between, a dialog offers to reload the newest. It is destructive when
  unsaved work would be lost (`useVersionConflict.ts`).
- [ ] Server issues are put on their fields. Each path is mapped to its step (`errors.ts` `formPath`, `stepOf`).

### Server behaviour

- [ ] Values are cleaned per the registry. A field that is not shown is not stored. An empty text can clear a default
  (`wx.values.ts`, `values.ts`).
- [ ] Publish checks (`srv/websiteExperience/shared/wx.publish.ts`):
  - at least one site;
  - at least one enabled component;
  - a countdown target must be in the future;
  - two live pages of one kind cannot share a `page_slug` on one site.
- [ ] Conflicts (`wx.conflicts.ts`):
  - When two components meet: the same group, the same site, a page both reach (patterns, exclusions), a device both
    show on, and live windows that overlap.
  - Who wins: campaigns before occasions, then the higher priority, then the later start, then the id.
  - Two TAKEOVERs of the same kind and priority are BLOCKING. Everything else is a WARNING with a reason and a
    suggestion.
  - `refuseConflicts` throws code CONFLICTS with the list.
- [ ] `validateWebsiteCampaign` and `validateWebsiteOccasion` check a draft without saving. They return the issues and
  the conflicts.

### MCP

- [ ] Duncit: `marketing_website_experience_components` (kind, type), `marketing_website_experience_sites`,
  `marketing_validate_website_campaign`, `marketing_validate_website_occasion`, `marketing_create_website_campaign`,
  `marketing_update_website_campaign`, `marketing_create_website_occasion`, `marketing_update_website_occasion`
  (`mcp/docs/website-experience.docs.ts`).
- [ ] dashapp must expose:
  - reads `web_experience_components`, `web_experience_sites`;
  - `web_campaigns_validate` and `web_occasions_validate`, which return issues and conflicts;
  - writes `web_campaigns_create`, `web_campaigns_update` (with `expected_version`), `web_occasions_create`,
    `web_occasions_update`.

### dashapp today

- Status: **missing**. The website portal (`portals/website`) has sites, pages, components (fragments) and a block
  designer, but no campaign or occasion overlays, no component registry with placements or rules, and no injected
  runtime.
- [ ] Gap: a registry of components, placements, fields and rules in Rust, served to the editor.
- [ ] Gap: the site catalogue (sites, pages, placements) read from the website portal's sites and pages. This must go
  through an API or event, not a direct collection read.
- [ ] Gap: the six-step wizard with jump-to-step on server issues, local autosave, the version-conflict dialog, the
  conflict and issue lists.
- [ ] Gap: field inputs for colour, colour list, sections repeater, datetime in a time zone, slug, and the media picker.

Size: 26 components (editor 14, component-form 8, issues 2, conflicts 2).

---

## 9. Website experience: record pages, preview and lifecycle (`website-experience-records-preview-lifecycle`)

Routes: `/campaigns/website/:id` and `/occasions/website/:id` (detail), plus the row menus of both lists.

Sources:

- `pages/website-experience/ExperiencePage.tsx`;
- `detail/{RecordPage,RecordHeader,ComponentsCard,PreviewTab}.tsx`;
- `list/{RecordTable,record-columns}.tsx`;
- `lifecycle/`: ScheduleDialog, `action-copy.tsx`, `actions.ts`, `useLifecycle.ts`, `schedule-form/*`;
- `preview/`: PreviewPanel, PreviewToolbar, PreviewFrame, PreviewCombine, PreviewSimulate, PreviewReport, `bridge.ts`,
  `sizes.ts`, `usePreviewControls.ts`, `usePreviewDraft.ts`, `usePreviewLink.ts`, `useSiteFrame.ts`;
- `versions/VersionsTab.tsx`, `logs/{LogsTable,LogDrawer}.tsx`, `templates/TemplateGrid.tsx`;
- `system.ts`, `useExperience.ts`, `useVersionConflict.ts`, `paths.ts`.

Server: `srv/websiteExperience/shared/wx.{records,schedule,status,publish,preview,log,live,public,router,access,view,models,items,links}.ts`.

### Screens

- [ ] System frame (`ExperiencePage.tsx`):
  - permissions are loaded first (Loader);
  - no view permission shows the NoAccess empty state;
  - PageHeader with "New ..." for creators;
  - a dismissible PageIntro (summary and 3 steps);
  - tabs kept in the URL.
- [ ] Record list (`list/RecordTable.tsx`, `record-columns.tsx`), a server table with default sort `updated_at desc`.
  Shared columns:
  - name (link), with an "Unpublished changes" chip;
  - status chip (DRAFT, SCHEDULED, ACTIVE, PAUSED, EXPIRED, ARCHIVED);
  - websites (enum filter);
  - components (enum filter, "type of component");
  - priority (hidden);
  - updated.

  Plus a row menu of the allowed actions.
- [ ] Actions (`lifecycle/actions.ts`): EDIT, PUBLISH, SCHEDULE, PAUSE, RESUME, ENABLE, DISABLE, DUPLICATE, ARCHIVE,
  DELETE.
- [ ] When each action is offered:
  - PUBLISH: a draft, or unpublished changes.
  - SCHEDULE: DRAFT, SCHEDULED or EXPIRED, with no recurrence.
  - PAUSE: SCHEDULED or ACTIVE.
  - RESUME: PAUSED and not switched off.
  - ENABLE and DISABLE: occasions only.
  - ARCHIVE: not a draft without history.
  - DELETE: a draft with no history.
- [ ] Each action needs a permission: edit, publish or create.
- [ ] Every action except Edit and Schedule asks first. The confirm names the record and its sites. ARCHIVE and DELETE
  are destructive. A toast follows (`lifecycle/action-copy.tsx`, `useLifecycle.ts`).
- [ ] ScheduleDialog / ScheduleForm (`lifecycle/schedule-form/schedule.types.tsx`): `starts_at` (required, in the
  future) and `ends_at`. The end is required for occasions, and must be after the start. The time zone is the
  record's. Scheduling publishes, and accepts conflicts after asking.
- [ ] Duplicate opens the copy. A version conflict on any action offers a reload.
- [ ] Record page (`detail/RecordPage.tsx`, `RecordHeader.tsx`):
  - QueryGuard (loading, error, not found);
  - BackHeader with an eyebrow, the name and a status chip;
  - action buttons for the allowed actions;
  - an info alert "unpublished changes" while the working copy differs from the live one;
  - a warning "switched off" for an occasion that is off;
  - tabs per system.
- [ ] ComponentsCard (`detail/ComponentsCard.tsx`): each component with its placement, pages ("every page"), devices,
  an on/off chip and "differs on <sites>".
- [ ] Preview tab (`detail/PreviewTab.tsx`): the saved record on its websites, plus its own page when it has a
  `page_slug`.
- [ ] PreviewPanel (`preview/*`):
  - Toolbar: website, page (from the site's pages plus the record's own page), screen DESKTOP 1280x800, TABLET
    820x1080, MOBILE 390x844 or CUSTOM (240–3840), view ENABLED or ORIGINAL, theme light or dark, reload, open in a new
    tab, full screen.
  - The frame is scaled to fit.
  - PreviewCombine: a "with what is live now" switch, plus pickers for other campaigns and occasions.
  - PreviewSimulate, for all components or one: TRIGGER, SCROLL, EXIT_INTENT, DISMISS, COUNTDOWN_END, RESET.
  - PreviewReport: what was drawn, what was hidden and why, and what broke.
  - The preview link (`websiteExperiencePreview`) is signed and expiring, and is renewed before it runs out. The
    unsaved draft is sent as `websiteExperienceDraft`.
  - The bridge only accepts postMessage from the opened site's origin and frame (`bridge.ts`).
- [ ] Versions tab (`versions/VersionsTab.tsx`): table of version, status (live, working, was live, saved), name, why
  (CREATED, SAVED, PUBLISHED, ROLLED_BACK_TO_n), saved by, saved at. Row menu "Roll back" is confirmed. Default sort
  `version desc`.
- [ ] Logs tab (`logs/LogsTable.tsx`, `LogDrawer.tsx`):
  - table of when, name, action (enum filter), who, source (PORTAL or MCP), websites, status and version;
  - filtered to one record on its page;
  - search, default sort `created_at desc`;
  - a row opens a DetailsDrawer with who, when, source, websites, status, version and a field-by-field before and after
    diff (CodeBlock).
- [ ] Templates (`templates/TemplateGrid.tsx`): cards with a name, what each is for and "Use", which opens
  `.../new?template=<key>`. Empty state.

### Server behaviour

- [ ] Each record has a working copy (`content`) and a live copy (`live`). It also has a state (DRAFT, LIVE, PAUSED or
  ARCHIVED), plus `version`, `live_version`, `live_windows`, `live_slug` and `published_at` (`wx.records.ts`,
  `wx.models.ts`).
- [ ] Status is computed from state, `enabled` and the windows on the server clock. No job is needed to start or end
  (`wx.schedule.ts` `statusOf`). The table's status filter is turned into the same rule for the database
  (`wx.status.ts`, `statusFilter`).
- [ ] Every write carries `expected_version`. A mismatch is VERSION_CONFLICT, and an archived record is refused
  (`write`).
- [ ] Moves:
  - PAUSED: from LIVE.
  - RESUMED: from PAUSED.
  - ARCHIVED: from DRAFT, LIVE or PAUSED.
  - Enable and disable keep the dates.
- [ ] Delete is refused unless the record is a draft that was never published and has no figures.
- [ ] Versions keep the newest 50 that were never published, and every published one. Rollback brings a version back as
  the working copy. A LIVE record publishes it at once after the publish checks.
- [ ] Every change writes a log row: action, actor, source PORTAL or MCP, sites, status, version, and the before/after
  diff (`wx.log.ts`).
- [ ] `client_key` makes create idempotent per person, including the race on the duplicate key.
- [ ] Public API (`wx.router.ts`, `wx.public.ts`):
  - `GET /config?site&path`: the live items for a page, with cache `max-age` up to 20 s, shortened to the next change.
  - `GET /landing?site&kind&slug`: a record's own page.
  - `POST /preview {token, path}`: no-store, noindex, 401 when expired.
- [ ] Live set cache: it is forgotten on every write (`wx.live.ts` `forgetLive`).
- [ ] Permissions (`wx.access.ts`):
  - CAMPAIGN_ and OCCASION_ VIEW, CREATE, EDIT and ANALYTICS: editors (SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER,
    MARKETING_EDITOR).
  - PUBLISH: publishers (the same without MARKETING_EDITOR).
  - EMERGENCY_SWITCH: SUPER_ADMIN and MARKETING_MANAGER.
  - `websiteExperiencePermissions` returns what the caller holds.

### MCP

- [ ] Duncit:
  - `marketing_website_experience_permissions`, `marketing_website_experience_preview`,
    `marketing_website_experience_draft`, `marketing_website_experience_active` (site, path);
  - per system: `..._table`, single read, `..._versions`, `..._logs_table`, duplicate, publish, schedule, pause,
    resume, archive, rollback, delete draft;
  - occasions also have `marketing_set_website_occasion_enabled`.
- [ ] dashapp must expose, for both systems:
  - `web_<system>_list`, `web_<system>_get`, `web_<system>_versions`, `web_<system>_logs`;
  - `web_<system>_duplicate`, `web_<system>_publish` (`accept_conflicts`), `web_<system>_schedule`,
    `web_<system>_pause`, `web_<system>_resume`, `web_<system>_archive`, `web_<system>_rollback`,
    `web_<system>_delete_draft`;
  - `web_occasions_set_enabled`;
  - `web_experience_active` and `web_experience_preview_link`.

### dashapp today

- Status: **missing**.
- [ ] Gap: the working/live copy lifecycle, computed status, version store and rollback, and the change log with diffs.
  The engine record has `version` for optimistic concurrency, but no version history.
- [ ] Gap: public config, landing and preview routes. A runtime script must be added to the website portal's published
  pages and to external sites.
- [ ] Gap: the preview panel with the site frame bridge and simulations. The website portal's designer preview is
  sandboxed and runs no scripts.
- [ ] Gap: the row-action menus, the schedule dialog and the versions, logs and templates tabs.

Size: 22 components (preview 6, lifecycle 5, detail 4, list 2, versions 1, logs 2, templates 1, frame 1).

---

## 10. Website experience: safety, health, analytics and calendar (`website-experience-safety-analytics-calendar`)

Shown on the Overview, Calendar and Analytics tabs of both systems.

Sources:

- `pages/website-experience/safeguards/{SafetyCard,FormDialog}.tsx`;
- `safeguards/safeguards-form/*`, `safeguards/switch-form/*`;
- `overview/{HealthCard,RecordListCard}.tsx`;
- `analytics/{AnalyticsFrame,Breakdown}.tsx`, `analytics/{slices,useExperienceWindow}.ts`;
- `calendar/{ExperienceCalendar,CalendarDay}.tsx`, `calendar/calendar.ts`.

Server: `srv/websiteExperience/shared/wx.{settings,health,figures,models,live}.ts`.

### Screens

- [ ] SafetyCard (`safeguards/SafetyCard.tsx`), one per system:
  - an emergency switch with its state, and when off: the reason, who and when;
  - "Visitor safeguards": a cooldown of N seconds between intrusive components, and at most M intrusive components per
    page.
- [ ] SwitchForm: `reason`, required, 3–300 characters. It is confirmed and switches the whole system off or on for
  every website (`switch-form/switch.types.tsx`).
- [ ] SafeguardsForm (`safeguards-form/safeguards.types.tsx`):
  - `cooldown_seconds`: whole number 0–600;
  - `max_intrusive`: whole number 0–10.
- [ ] HealthCard (`overview/HealthCard.tsx`), one row per website:
  - loads today;
  - render errors today;
  - last error, with its time;
  - silent places: placements no page has reported for a week.
- [ ] RecordListCard (`overview/RecordListCard.tsx`): a few records by name, with status chip, sites and a note (ends at
  or starts at). Used for "Running" and "Upcoming".
- [ ] Calendar (`calendar/ExperienceCalendar.tsx`, `CalendarDay.tsx`):
  - a month grid (a table of 7 columns, not an ARIA grid);
  - previous, next and today;
  - each day shows its entries as chips that open the record, then "+N more";
  - on a phone, the days with entries are listed one under another;
  - empty state.
- [ ] Analytics frame (`analytics/AnalyticsFrame.tsx`, `useExperienceWindow.ts`):
  - a day range and a website multi-select (none means all), kept in the URL;
  - loading, error and "nothing counted" states;
  - a consent note: only visitors who allowed analytics are counted.
- [ ] Breakdown (`analytics/Breakdown.tsx`, `slices.ts`): a figure set split by one slice (record, website, page,
  device, component, variant, day). The first up to three figures are drawn as bars, and every figure is in a table. A
  page with no known path is "other page".

### Server behaviour

- [ ] Settings singleton (`wx.settings.ts`):
  - the campaigns switch and the occasions switch, each with reason, changed_by and changed_at;
  - `cooldown_seconds` and `max_intrusive`.

  Each change writes a log row (SWITCHED_ON or OFF, SAFEGUARDS_CHANGED) and clears the live cache. A switch change is
  logged at warn level.
- [ ] Events (`wx.figures.ts`):
  - types: ELIGIBLE, IMPRESSION, CLICK, CTA_CLICK, DISMISS, INTERACTION, RENDER_ERROR;
  - sent in batches of at most 50 events, with a batch id (at most 64) that is claimed once;
  - a message is at most 300;
  - only events for live records count;
  - counters are kept per day, record, component, variant, site, page and device;
  - a CTA click is a conversion when the goal is CTA_CLICK.
- [ ] Health (`wx.health.ts`): loads and render errors per site per day. The last time each placement was seen comes
  from the batches.
- [ ] Calendar queries return every day a record shows between two days, repeats included.

### MCP

- [ ] Duncit:
  - reads `marketing_website_experience_settings`, `marketing_website_experience_health`,
    `marketing_website_experience_conflicts` (site, include_drafts), `marketing_website_campaign_calendar`,
    `marketing_website_occasion_calendar`;
  - writes `marketing_set_website_experience_switch`, `marketing_update_website_experience_safeguards`.
- [ ] `recordWebsiteExperienceEvents` is deliberately not an MCP tool (`mcp/denylist.ts`).
- [ ] dashapp must expose:
  - `web_experience_settings`, `web_experience_set_switch` (reason required), `web_experience_set_safeguards`;
  - `web_experience_health`, `web_experience_conflicts`;
  - `web_campaigns_calendar` and `web_occasions_calendar`.

### dashapp today

- Status: **missing**. The ui `MonthCalendar` exists and could draw the calendar. ui `KpiTiles`, `ChartGrid` and
  `SpecChart` can draw the figures.
- [ ] Gap: the event ingestion public route (rate limited, consent flag, batch idempotency), daily counter rows and the
  health rows.
- [ ] Gap: the settings singleton with switches and safeguards, the SafetyCard, the HealthCard, and the Breakdown
  component (bars plus table).

Size: 14 components (safeguards 8, overview 2, analytics 2, calendar 2).

---

## 11. Website campaigns (`website-campaigns`)

Routes:

- `/campaigns/website`, with tabs overview, all, calendar, placements, templates, analytics and logs;
- `/campaigns/website/new` (`?template=`);
- `/campaigns/website/:id/edit`;
- `/campaigns/website/:id`, with tabs overview, preview, leads, analytics, versions and logs.

(`pages/website-campaigns/routes.tsx`, `index.tsx`, `detail/index.tsx`)

Sources:

- `pages/website-campaigns/{index,routes}.tsx`, `{copy,queries,system}.ts`;
- `analytics/CampaignAnalytics.tsx`;
- `detail/{index,CampaignOverviewTab,VariantsCard}.tsx`;
- `editor/index.tsx`;
- `leads/LeadsTable.tsx`;
- `list/campaign-columns.tsx`;
- `overview/CampaignOverview.tsx`;
- `placements/{PlacementsTab,PlacesTable}.tsx`, `placements/active.ts`;
- `templates/CampaignTemplates.tsx`;
- `website-campaign-form/{BasicsStep,GoalNotice,ScheduleStep,VariantCard,VariantsSection,index,website-campaign.form,website-campaign.types}.tsx`.

Server: `srv/websiteExperience/campaigns/wxCampaign.{service,content,model,schema,resolver,leads,analytics,templates,view}.ts`.

### Screens

- [ ] Overview (`overview/CampaignOverview.tsx`):
  - KPI tiles: active, scheduled, draft, paused, expired, archived;
  - KPI tiles: impressions, clicks and conversions over 30 days;
  - Running and Upcoming lists;
  - SafetyCard and HealthCard (group 10).
- [ ] All (`list/campaign-columns.tsx`): the shared columns, plus objective (enum filter), starts ("starts on publish"
  when empty) and ends ("runs until paused" when empty).
- [ ] Calendar: the shared calendar (group 10).
- [ ] Placements (`placements/PlacementsTab.tsx`, `PlacesTable.tsx`, `active.ts`):
  - a website and page picker;
  - a table of every place: placement, what is there now (winner first, each linking to its record, read from
    `websiteExperienceActive`), the components it takes, the pages it exists on, last seen (or "not seen");
  - a Conflicts card with an "include drafts" switch and an empty state.
- [ ] Templates (`templates/CampaignTemplates.tsx`): a website filter (all or one), then TemplateGrid.
- [ ] Analytics (`analytics/CampaignAnalytics.tsx`, needs CAMPAIGN_ANALYTICS):
  - KPI tiles: impressions, unique impressions, CTR (`clicks/impressions`), submissions, conversions, conversion rate
    (`conversions/unique_impressions`), each with a hint;
  - figures by campaign, website, page, device, component, variant and day: impressions, unique, clicks, CTA clicks,
    CTR, dismissals, submissions, conversions, conversion rate.

  (`srv/websiteExperience/campaigns/wxCampaign.analytics.ts`)
- [ ] Logs: the shared logs table.
- [ ] Detail Overview (`detail/CampaignOverviewTab.tsx`):
  - About: websites, objective, goal, starts, ends, time zone, priority, UTM campaign, version, live version, published
    at, updated;
  - the live dates line;
  - ComponentsCard;
  - VariantsCard.
- [ ] VariantsCard (`detail/VariantsCard.tsx`):
  - each variant's key and name, and its share of visitors;
  - the winner chip;
  - "Pick" for publishers, confirmed: everybody gets this variant from now on;
  - "Run the test again" clears the winner;
  - "Test running" or "decided" text.
- [ ] Leads tab (`leads/LeadsTable.tsx`), a server table filtered to the campaign:
  - columns: sent at, name, email, phone, lead type (enum), outcome (CREATED, DUPLICATE, CONTACT or FAILED, as a chip),
    website, page, variant;
  - search on name and city;
  - a row opens a drawer with every answer, the UTM values and a link to the CRM lead.
- [ ] Editor extras (`website-campaign-form/*`):
  - BasicsStep: objective. Generic values are kept: APP_DOWNLOADS, REFERRALS, USER_ACQUISITION, CITY_LAUNCH, OFFER,
    FEATURE_ANNOUNCEMENT, ADVERTISER_ACQUISITION, BRAND_PARTNERSHIP, SUBSCRIPTION_OFFER, DEMO_BOOKING,
    LEAD_GENERATION, OTHER.
  - goal: LEAD or CTA_CLICK. GoalNotice explains the goal. LEAD needs a component with `form_fields`. CTA_CLICK needs
    one with `cta_url`.
  - `utm_campaign`: at most 80, slug-like.
  - ScheduleStep: starts (empty means on publish), ends (empty means runs until paused), time zone, priority.
  - VariantsSection and VariantCard: A/B variants A–D. Each has a name (at most 40) and a weight (1–100). The weights
    must total 100, and are split evenly when a variant is added. A variant overrides component values, for
    overridable fields only.

  (`website-campaign.types.tsx`)

### Server behaviour

- [ ] Content: name, description, objective, sites, components, variants, `winner_variant`, `starts_at`, `ends_at`,
  timezone, priority, `utm_campaign`, goal (`srv/websiteExperience/shared/wx.types.ts` `CampaignContent`,
  `wxCampaign.content.ts`).
- [ ] A campaign may have no end (evergreen). Its live windows are the start and end, and the start is the publish time
  when it is empty.
- [ ] `setWebsiteCampaignWinner(variant | null)` changes the working copy and the live copy at once (`amendRecord`).
- [ ] Leads (`wxCampaign.leads.ts`):
  - submitted from the website (public, `submitWebsiteCampaignLead`, not an MCP tool);
  - answers are checked against the form's fields: name at most 120, email at most 160, phone `^\+?\d{8,15}$`, city
    at most 80, address at most 300, organisation at most 120, instagram at most 120, message at most 2000;
  - consent is required;
  - the enquiry is always kept, with campaign, component, variant, site, path, device and UTM;
  - it is then delivered: a CRM lead of the form's type (CREATED), or added as a note to an existing lead that matches
    by phone or email (DUPLICATE), or a support contact message for GENERAL (CONTACT). A failure is written beside it.
- [ ] Templates per site, with objective and components (`wxCampaign.templates.ts`). Overview counts per status and 30
  days of figures (`wxCampaign.view.ts`).

### MCP

- [ ] Duncit: `marketing_website_campaigns_table`, `marketing_website_campaign`, `marketing_website_campaign_overview`,
  `marketing_website_campaign_templates`, `marketing_website_campaign_analytics`,
  `marketing_website_campaign_leads_table`, `marketing_set_website_campaign_winner`, plus the lifecycle tools of group 9.
- [ ] dashapp must expose: `web_campaigns_overview`, `web_campaigns_templates`, `web_campaigns_analytics` (days, sites,
  campaign), `web_campaigns_leads` (paged, filters), `web_campaigns_set_winner`, plus the group 8 and 9 tools.

### dashapp today

- Status: **missing**. Marketing `campaigns` (`portals/marketing/portal.json`) is a channel campaign plan (email,
  social, ads), not an on-site campaign. Website `submissions` holds contact-form posts, not campaign leads with
  variants.
- [ ] Gap: collections `web-campaigns`, `web-campaign-leads`, `web-experience-versions`, `web-experience-logs`,
  `web-experience-stats`.
- [ ] Gap: A/B variants with weights and a winner.
- [ ] Gap: lead delivery to CRM. This must go through an event the CRM handles (no cross-portal write), with duplicate
  matching.
- [ ] Gap: the placements tab, the campaign analytics and every tab above.

Size: 22 components (root 2, analytics 1, detail 3, editor 1, leads 1, list 1, overview 1, placements 2, templates 1,
form 8).

---

## 12. Website occasions (`website-occasions`)

Routes:

- `/occasions/website`, with tabs overview, all, calendar, templates, analytics and logs;
- `/occasions/website/new` (`?template=`);
- `/occasions/website/:id/edit`;
- `/occasions/website/:id`, with tabs overview, preview, analytics, versions and logs.

Sources:

- `pages/website-occasions/{index,routes}.tsx`, `{copy,queries,system}.ts`;
- `analytics/OccasionAnalytics.tsx`;
- `detail/{index,OccasionOverviewTab}.tsx`;
- `editor/index.tsx`;
- `list/occasion-columns.tsx`;
- `overview/OccasionOverview.tsx`;
- `templates/OccasionTemplates.tsx`;
- `website-occasion-form/{BasicsStep,ScheduleStep,WindowsField,index,website-occasion.form,website-occasion.types}.tsx`.

Server: `srv/websiteExperience/occasions/wxOccasion.{service,content,model,schema,resolver,templates,view}.ts`.

### Screens

- [ ] Overview:
  - KPI tiles: active, scheduled, draft, paused, expired, archived;
  - KPI tiles: eligible visits, impressions and interactions over 30 days;
  - Running and Upcoming lists with the current window;
  - SafetyCard and HealthCard.
- [ ] All (`list/occasion-columns.tsx`): the shared columns, plus occasion type (enum filter from
  `websiteOccasionTypes`), the current or next window ("from - to") and recurrence.
- [ ] Calendar ("every day it shows, repeats included"), Templates (OccasionTemplates over TemplateGrid), Logs.
- [ ] Analytics (`analytics/OccasionAnalytics.tsx`):
  - KPI tiles: eligible visits, impressions, unique, interactions, CTA clicks, dismissals, each with a hint;
  - a by-day chart, and breakdowns by occasion, website, page, device and component.
- [ ] Detail Overview (`detail/OccasionOverviewTab.tsx`): websites, type, recurrence, current window, time zone,
  priority, pages ("every page"), excluded pages, version, live version, published at, updated. Plus ComponentsCard.
- [ ] Detail actions add Enable and Disable. Off takes the occasion off the websites and keeps its dates.
- [ ] Editor extras (`website-occasion-form/*`):
  - BasicsStep: occasion type (required). A type whose date moves from year to year is marked "movable". Pages and
    excluded pages apply to the whole occasion.
  - ScheduleStep: recurrence NONE, ANNUAL or CUSTOM. ANNUAL is refused for a movable type.
  - NONE and ANNUAL take `starts_at` and `ends_at` (required, in the time zone).
  - CUSTOM takes WindowsField: up to 15 windows, each with a start and an end. Windows must not overlap, and each must
    be at most 60 days.
  - An end must not be in the past for NONE.

  (`website-occasion.types.tsx`)

### Server behaviour

- [ ] Content: name, `occasion_type`, description, sites, components, pages, `exclude_pages`, `starts_at`, `ends_at`,
  timezone, recurrence, windows, priority (`wx.types.ts` `OccasionContent`).
- [ ] Windows (`wx.schedule.ts` `occasionWindows`):
  - NONE: one window.
  - ANNUAL: the same calendar dates in the zone for 15 years ahead. 29 February becomes the 28th.
  - CUSTOM: the listed windows, sorted.
- [ ] Occasions lose to campaigns in every conflict.
- [ ] Types (`websiteOccasionTypes`) carry a key, a name and `movable`.
- [ ] Templates (`wxOccasion.templates.ts`): diwali, holi, christmas, new_year, independence_day, republic_day,
  valentines_day, raksha_bandhan, eid, navratri, friendship_day, city_celebration, local_festival. Each has a greeting,
  a popup line, light and dark colours, a wash, shapes, colours, motion and a garland. `duncit_anniversary` becomes a
  generic "brand anniversary".

### MCP

- [ ] Duncit: `marketing_website_occasions_table`, `marketing_website_occasion`, `marketing_website_occasion_overview`,
  `marketing_website_occasion_types`, `marketing_website_occasion_templates`, `marketing_website_occasion_analytics`,
  `marketing_set_website_occasion_enabled`, plus the lifecycle tools of group 9.
- [ ] dashapp must expose: `web_occasions_overview`, `web_occasions_types`, `web_occasions_templates`,
  `web_occasions_analytics`, `web_occasions_set_enabled`, plus the group 8 and 9 tools.

### dashapp today

- Status: **missing**.
- [ ] Gap: the `web-occasions` collection, recurrence windows computed in Rust (time-zone aware), the types catalogue,
  the templates seed, and all the tabs and forms above.

Size: 15 components (root 2, analytics 1, detail 2, editor 1, list 1, overview 1, templates 1, form 6).

---

## 13. Audience lists (`audience-lists`)

Routes:

- `/audience/in-app`: lists of app accounts (contacts in dashapp);
- `/audience/in-app/new`: the create wizard;
- `/audience/crm`: lists of CRM leads;
- `/audience/:listId`: one list of either kind.

The hub `/audience` and `/audience/crm/new` are covered by other groups (`pages/target-audience-page`).

Sources:

- `pages/target-audience-page/`: AudienceListsPage, CreateAudienceListPage, AudienceListDetailPage,
  AudienceListHeader, InAppListDetail, AudiencePicker, AudienceTable, RemoveMemberDialog, WizardActions,
  `audience-list-columns.tsx`, `criterion-label.ts`, `helpers.ts`, `queries.ts`;
- `add-users-dialog/*`, `audience-filters/*`, `audience-list-form/*`, `columns/*`, `duplicate-list-form/*`.

Server: `srv/audienceList.{service,model,scheduler,access}.ts`, `srv/audienceMember.{model,service}.ts`,
`srv/audience.{service,account,booking,campaigns}.ts`, and the CRM lists in `srv/crmAudience/*`.

### Screens

- [ ] Lists page per kind (`AudienceListsPage.tsx`, `audience-list-columns.tsx`):
  - BackHeader to the hub, and "Create list";
  - a server-paged table (`audienceListsTable(kind)`) with search and default sort `created_at desc`.
- [ ] List table columns:
  - list (name in bold, description below);
  - owner;
  - members (a chip; "people" or "leads");
  - criteria: In-App shows "Everyone" or "N filters" (a saved search counts as a filter); CRM shows the lead types;
  - found contacts (the contact map; see the contact-map part);
  - updates (mode);
  - created;
  - actions: Duplicate and Delete (confirmed; the error is shown in the dialog).
- [ ] Create wizard, In-App (`CreateAudienceListPage.tsx`, `WizardActions.tsx`, `AudiencePicker.tsx`,
  `AudienceTable.tsx`):
  - Step 1 "Who": FilterSidebar, plus a live server table of who matches with search. It shows the matched count and
    stays mounted so the filters survive.
  - Step 2 "About": AudienceListForm.
  - Leaving with filters set asks to confirm.
- [ ] FilterSidebar sections (`audience-filters/{sections,FilterSidebar,buildFilters,types,since}.ts*`,
  `controls/{ranges,selects,since,bind}.tsx`). Generic filters kept:
  - age range, gender, language;
  - country, state, city, postcode;
  - push reachable;
  - WhatsApp verified, email verified and phone verified (tri-state);
  - has email, has phone, has WhatsApp number;
  - email opted out, WhatsApp opted out;
  - interests, status, roles;
  - signed in with;
  - profile visibility;
  - onboarding survey completed, first-time user;
  - joined date range, last active date range;
  - last used (since N days), apps used;
  - campaign received, opened and clicked (since N days).

  Each tri-state is "any", "yes" or "no". An unset control adds no filter.
- [ ] AudienceListForm (`audience-list-form/audience-list.types.tsx`, `ModeField.tsx`, `OwnerField.tsx`):
  - name: required, at most 120;
  - description: at most 500;
  - owner: required. An autocomplete of the people who can open the portal (`AUDIENCE_LIST_OWNERS`), showing name,
    email and an "Admin" chip. It is stored as the account id.
  - mode: LIVE (default), FIXED or GROWING, as radio cards with explanations. It cannot change later.
- [ ] Detail page (`AudienceListDetailPage.tsx`, `AudienceListHeader.tsx`):
  - QueryGuard (load failed, "no longer exists");
  - header: back to the kind's list, "owned by", a size chip ("N now" or "N fixed"), a mode chip, and "synced at" for
    FIXED and GROWING.
- [ ] In-App detail (`InAppListDetail.tsx`):
  - chips for "N added by hand", "N removed by hand", "searched for ..." and each criterion in words
    (`criterion-label.ts`), or "No filters: everyone";
  - the members table (`audienceListMembersTable`);
  - "Add user" (hidden for FIXED);
  - a row action Remove.
- [ ] Member table columns (`columns/{groups,account-columns,cells,index,types}.tsx`):
  - person (name, email);
  - phone;
  - age;
  - city, state, postcode, country;
  - push reachable;
  - WhatsApp;
  - roles;
  - last active;
  - joined;
  - status (enum);
  - email verified, phone verified;
  - language;
  - signed in with.
- [ ] AddUsersDialog (`add-users-dialog/{AddUsersDialog,UserPickList}.tsx`):
  - search by name, email or phone over the candidates (`audienceListCandidatesTable`), paged;
  - a checkbox list with "N selected";
  - two empty texts: "no one matches that search" and "everyone is already in this list";
  - the picked people stay in the list whatever the filters say.
- [ ] RemoveMemberDialog: confirmed. The removed person stays out even if they match.
- [ ] DuplicateListForm (`duplicate-list-form/duplicate-list.types.tsx`): a name (required, at most 120) for a FIXED copy
  of who is in the list now.

### Server behaviour

- [ ] Modes (`srv/audienceList.service.ts`):
  - LIVE re-runs the criteria on every read, plus added minus removed.
  - FIXED stores the matches at creation and never changes. Adding or removing people is refused.
  - GROWING keeps everybody who ever matched. A read adds new matches when the stored ones are older than 10 minutes.
- [ ] An hourly job (first run after 3 minutes) adds new matches to GROWING lists and maps contacts
  (`srv/audienceList.scheduler.ts`).
- [ ] Validation: a name and an owner are required. A CRM list refuses account operations ("This list holds CRM
  leads").
- [ ] Deleting a list, or reading one that no longer exists, matches nobody. It never throws on an app launch
  (`matchesUser`).
- [ ] Duplicate makes a FIXED copy of the members at this moment.
- [ ] Access (`srv/audienceList.access.ts`):
  - In-App lists: SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER.
  - Any list: those plus CRM_MANAGER.
  - A CRM list also needs CRM audience access.
- [ ] Counting is one query per list, for a page of 25. The size of a list that cannot be counted is shown as none, and
  the failure is logged.

### MCP

- [ ] Duncit:
  - reads `marketing_audience_lists_table` (kind), `marketing_audience_list`, `marketing_audience_list_owners`,
    `marketing_audience_table`, `marketing_audience_list_members_table`, `marketing_audience_list_candidates_table`,
    `marketing_audience_filter_options`;
  - writes `marketing_create_audience_list`, `marketing_duplicate_audience_list_as_fixed`,
    `marketing_add_audience_list_members`, `marketing_remove_audience_list_member`, `marketing_delete_audience_list`.
  - Field docs are in `mcp/docs/audience-contacts.docs.ts`.
- [ ] dashapp must expose, through `Extension::mcp_tools`:
  - `audiences_preview` (rules, which returns count and sample);
  - `audiences_members` (paged, search);
  - `audiences_candidates`;
  - `audiences_add_members` and `audiences_remove_member`;
  - `audiences_refresh`, `audiences_duplicate_fixed`;
  - `audiences_owners`.

  Today only the generic record tools cover the `audiences` module.

### dashapp today

- Status: **shallow**. What exists:
  - `portals/marketing/web/src/Audiences.tsx`: a list, a two-step NewAudience wizard with KINDS segment, crm or list,
    a GroupsEditor (rule groups with all/any), MODES live, fixed or growing, the detail with people, search, remove,
    AddPeople, and DuplicateDialog;
  - `server/src/api_audiences.rs`: `POST audiences/preview`, `GET/POST audiences/{id}/members`,
    `GET audiences/{id}/candidates`, `POST audiences/{id}/refresh`, `POST audiences/{id}/duplicate`;
  - `server/src/audiences.rs` and `rules.rs`;
  - the hourly refresh in `jobs.rs`.
- [ ] Gap: the lists table is a plain table of at most 100 rows (`pageSize: 100`). It has no search, no column sort or
  filter, no paging, and no row Duplicate action.
- [ ] Gap: no separate pages or routes per kind, as Duncit has `/audience/in-app` and `/audience/crm`. There is no
  deep-linkable `/audience/:listId`, because the view is held in component state.
- [ ] Gap: owner is free text (`Audiences.tsx` "Owner" TextField). Duncit picks from the people who can open the portal
  and stores the id.
- [ ] Gap: no filter sidebar with the criteria catalogue above. The rules editor is generic field/op/value only, with no
  tri-state controls, no "since N days" engagement filters, and no live match table while building.
- [ ] Gap: no "N added by hand" or "N removed by hand" chips, and no criterion chips in words on the detail.
- [ ] Gap: the member table shows few columns. It has none of the account columns above, and no column chooser.
- [ ] Gap: no leave-with-filters confirm, and no "found contacts" column (contact-map part).
- [ ] Gap: no MCP tools beyond the generic records.

Size: 30 components (root 10, add-users-dialog 2, audience-filters 6, audience-list-form 5, columns 4,
duplicate-list-form 3).

---

## 14. Outreach sequences (`outreach-sequences`)

Route: `/outreach/sequences`, with tabs sequences, enrollments and tasks. `?sequence=<id>` and `?status=` pin the
enrollments tab (`pages/outreach-page/OutreachPage.tsx`).

Sources:

- `pages/outreach-page/{OutreachPage,index}.tsx`, `{copy,queries,roles}.ts`;
- `sequences/{SequencesTab,SequenceCard,SequenceEditorDialog}.tsx`;
- `sequence-form/{sequence.form,sequence.types,StepList,StepCard,DraftStepButton,WaTemplateField,SequenceSettingsFields,index}.tsx`;
- `enroll-form/{EnrollDialog,enroll.form,enroll.types,index}.tsx`;
- `enrollments/{EnrollmentsTab,enrollmentColumns,EnrollmentActions}.tsx`;
- `tasks/{TasksTab,TaskCard}.tsx`.

Server: `srv/outreach/outreach.{service,runner,send,inbound,draft,templates,validate,types,model,schema,resolver}.ts`.

### Screens

- [ ] Page header, plus RunsGuide (summary, 3 steps, a 2-step tour) and tabs kept in the URL (`OutreachPage.tsx`).
- [ ] Sequences tab (`sequences/SequencesTab.tsx`, `SequenceCard.tsx`):
  - a hint line, "New sequence", and an empty state;
  - one card per sequence. The card has an on/off switch (managers) or chip; the steps as a numbered row of chips
    ("1 Email", "2 Wait"); a meta line (pipeline or "any", daily limit, quiet hours); a count chip per status; Enroll
    (managers); and "See N enrollments", which opens the enrollments tab pinned to the sequence.
- [ ] SequenceEditorDialog, built from `sequence-form/*`. SequenceSettingsFields:
  - name: 1–80;
  - pipeline: the generic pipelines (BRAND, INFLUENCER, ADVERTISER, GENERAL) or "any";
  - description: at most 300;
  - daily limit: 1–500, default 50;
  - quiet start hour: 0–23, default 21;
  - quiet end hour: 0–23, default 9;
  - stop on reply: default on.
- [ ] StepList and StepCard: 1–20 steps, each added by kind (EMAIL, WHATSAPP, DM_TASK, WAIT), with move up, move down
  and remove (not the last). Per kind:
  - EMAIL: subject (required, at most 150) and body (required, at most 4000).
  - DM_TASK: body (required, at most 4000).
  - WAIT: wait days (1–60, default 2).
  - WHATSAPP: WaTemplateField, which picks from the WhatsApp templates (approved ones selectable; an unapproved one
    shows its status), and params (at most 10, each at most 200, the template's own count).

  Variables `{name}` and `{company}` are explained.
- [ ] DraftStepButton: "Draft with AI" fills one step's fields. It is only offered for a saved sequence and a step
  already saved with that kind. Nothing is saved until the sequence is saved.
- [ ] EnrollDialog (`enroll-form/*`):
  - filter by pipeline (fixed to the sequence's pipeline when it has one), stage (only stages that can still be
    enrolled: not converted or lost) and city (at most 80);
  - a live count of how many leads the filter takes (`outreachEnrollCount`), with an error state;
  - Enroll, then a result: joined, already in, not taken.
- [ ] Enrollments tab (`enrollments/EnrollmentsTab.tsx`, `enrollmentColumns.tsx`, `EnrollmentActions.tsx`):
  - a server table with search on lead name or company, default sort `created_at desc`, and URL pins;
  - columns: lead (name, company), sequence, status chip (ACTIVE, PAUSED, REPLIED, OPTED_OUT, DONE, FAILED),
    "step N of M", next at, and the last event in words (ENROLLED, SENT, SKIPPED, FAILED, TASK, TASK_DONE, REPLIED,
    OPTED_OUT, PAUSED, RESUMED, DONE);
  - manager actions: Pause (ACTIVE), Resume (PAUSED or FAILED), Remove (confirmed).
- [ ] Tasks tab (`tasks/TasksTab.tsx`, `TaskCard.tsx`):
  - one card per DM to send by hand: the lead, the sequence and step number, the owner (or unassigned), the words, and
    "Open Instagram @handle" (or "no handle");
  - "Mark done" with an optional note;
  - a hint and an empty state.

### Server behaviour

- [ ] Runner (`outreach.runner.ts`):
  - a tick every 5 minutes, first after 90 s, on the cluster leader;
  - each tick takes the due enrollments sequence by sequence, outside quiet hours (equal hours means no quiet window)
    and within what is left of the day's limit;
  - each tick is recorded as one OUTREACH run with a step per send. A tick with nothing due records no run.
- [ ] A send happens once per (enrollment, step). It is claimed by inserting a send row under a unique index before
  anything leaves.
- [ ] `precheck` skips a step when the lead opted out or has no address for the channel (`outreach.send.ts`).
- [ ] An email is sent through the mailer as HTML. A WhatsApp message is sent through Communications' approved template,
  and the log event is OUTREACH.
- [ ] A DM_TASK step makes a task and waits for it to be done.
- [ ] After a step, the enrollment moves to the next step that reaches the lead (past waits), or to DONE. The first
  message moves a NEW lead to CONTACTED. Every send goes on the lead's history.
- [ ] Inbound (`outreach.inbound.ts`): replies come from the WhatsApp webhook, the connected mailbox and Instagram DMs.
  - An opt-out ends the lead's enrollments as OPTED_OUT.
  - Any other reply sets REPLIED and, when `stop_on_reply` is on, stops the enrollment.
  - An unmatched reply is logged, never thrown.
- [ ] Enrolling takes only open leads (not converted or lost) of the sequence's pipeline. The result is joined, already
  in, or not taken (`outreach.service.ts`).
- [ ] Switching a sequence on validates it (`cleanSequence`).
- [ ] The AI draft (`outreach.draft.ts`) writes one step's words, for the sequence or for one lead. It saves nothing.
- [ ] Permissions (`outreach.types.ts`):
  - OUTREACH_READ: SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR. It covers reads, saving a sequence,
    drafting and completing a task.
  - OUTREACH_MANAGE: SUPER_ADMIN, MARKETING_MANAGER. It covers switching on and off, enrolling, and pause, resume and
    remove.

### MCP

- [ ] Duncit:
  - reads `marketing_outreach_sequences`, `marketing_outreach_enrollments_table`, `marketing_outreach_tasks`,
    `marketing_outreach_wa_templates`, `marketing_outreach_enroll_count`;
  - writes `marketing_save_outreach_sequence`, `marketing_set_outreach_sequence_active`, `marketing_enroll_leads`,
    `marketing_pause_enrollment`, `marketing_resume_enrollment`, `marketing_remove_enrollment`,
    `marketing_complete_outreach_task`, `marketing_draft_sequence_step`.
- [ ] dashapp must expose:
  - `sequences_overview`, `sequences_check` (validate steps), `sequences_switch`;
  - `sequences_enroll_count` and `sequences_enroll`;
  - `enrollments_pause`, `enrollments_resume`, `enrollments_remove`;
  - `tasks_complete`;
  - `sequences_draft_step` (AI);
  - `whatsapp_templates`, read from Communications.

### dashapp today

- Status: **shallow**. What exists:
  - `portals/marketing/web/src/Sequences.tsx`: tabs Sequences and DM tasks; SequenceDialog with steps email, WhatsApp,
    task and wait; daily limit, quiet hours, stop on reply; EnrollDialog by stage and city with a preview; DoneDialog
    with a note;
  - `server/src/api_outreach.rs`: `sequences/check`, `overview`, `run`, `{id}/switch`, `{id}/enroll`,
    `enrollments/{id}/{pause,resume,remove}`, `tasks/{id}/complete`;
  - `sequences.rs`: step checks, `MAX_WAIT_DAYS 60`, the transition rules;
  - the 5-minute job in `jobs.rs`;
  - `enrollments` and `tasks` modules.
- [ ] Gap: no Enrollments tab inside the page. Enrollments are only the generic module page. There are no URL pins
  (`?sequence=`, `?status=`), no "step N of M" or "last event in words" columns, and no history timeline view of
  `history`.
- [ ] Gap: the WhatsApp step takes a free-text template name and newline params. There is no picker over approved
  Communications templates, no param count check, and no unapproved status.
- [ ] Gap: no move-up or move-down of steps, no numbered step chips on the card, and no "See N enrollments" link.
- [ ] Gap: no "Draft with AI" for a step.
- [ ] Gap: enroll is by contact stage and city. There is no pipeline restriction on the sequence, no fixed-pipeline
  filter, and no "joined / already in / not taken" result.
- [ ] Gap: DM task cards have no "Open Instagram @handle" link and no owner line.
- [ ] Gap: no RunsGuide intro or tour, and no OUTREACH run per tick with a step per send in Activity.
- [ ] Gap: no MCP tools beyond the generic records.

Size: 22 components (root 2, enroll-form 4, enrollments 3, sequence-form 8, sequences 3, tasks 2).

---

## Excluded from the port

| Route or feature | Reason |
| --- | --- |
| `/occasions/app?tab=store` (`pages/occasions-page/store/*`, `storeOccasions`, `storeSaveOccasions`) | Looks for Duncit's own pet store at ecomm.duncit.com. This is pet store domain. |
| `/occasions` (redirect to `/occasions/app`) | A redirect only, with no screen. |
| `/occasions/themes/new`, `/occasions/themes/:key` (redirects) | Old addresses that redirect to `/occasions/app/themes/*`, with no screen. |
| `/audience/new` (redirect to `/audience/in-app/new`) | A redirect only, with no screen. |
| Competitor WhatsApp-group sources (the SourceForm WHATSAPP way, `marketing_competitor_whatsapp_groups`, `srv/competitors/competitor.whatsapp.ts`, settings `read_whatsapp` and `messages_per_group`, the WhatsApp row of ConnectionsCard) | They read groups through Duncit's OpenWA gateway. A later port could read groups through the Integrations WhatsApp providers. |
| App icon `fallback_icon` (`pages/occasions-page/app-icons/occasion-icons-form`) | It names icon slugs built into Duncit's own native app builds. The dated icon-URL windows are kept. |
| Website campaign lead types VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, CREATOR_LEAD, COMMUNITY_LEAD (`srv/websiteExperience/shared/wx.fields.ts`, `wxCampaign.leads.ts`) | Duncit's host, venue, ecomm and prospect lead kinds. Kept: GENERAL (a contact enquiry) and "CRM lead". |
| Website campaign objectives POD_BOOKINGS, HOST_ONBOARDING, VENUE_ONBOARDING, CREATOR_ACQUISITION, COMMUNITY_ONBOARDING (`wx.types.ts` `WX_OBJECTIVES`) | Duncit pods, hosts, venues and its creator and community programmes. The generic objectives are kept. |
| Duncit's four fixed websites MAIN, EARNWITH, ADS, PARTNERS and their page catalogue (`srv/websiteExperience/shared/wx.sites.ts`) | Duncit's own sites. dashapp reads the organization's sites and pages from the website portal instead. |
| Website occasion template `duncit_anniversary` (`wxOccasion.templates.ts`) | Duncit's own brand date. It becomes a generic "brand anniversary" template. |
| Audience filters `isHost`, `isVenueOwner`, `isEcommPartner`, `hasBooked`, `bookedFrom`/`bookedTo`, `attendedMin`/`attendedMax`, `zone` (`pages/target-audience-page/audience-filters/*`, `srv/audience.booking.ts`) | Hosts, venues, the ecomm store, pod bookings and Duncit's city zones. The generic profile, contact, opt-out, activity and engagement filters are kept. |
| Outreach pipelines VENUE and HOST (`pages/outreach-page/sequence-form/sequence.types.tsx` `PIPELINE_VALUES`) | Duncit's venue and host lead pipelines. BRAND, INFLUENCER, ADVERTISER and GENERAL are kept. |

## Shared building blocks the deep port needs

Missing from `engine/` and `ui/` (dashapp `core/platform`):

### Engine

- [ ] Room for feature collections beyond 20 modules. Today `MAX_MODULES = 20` and marketing has 16. Groups 1–12 need
  about 30 collections. Either let an extension own collections that are not modules (with indexes and soft delete), or
  split these features into their own portal.
- [ ] Marketing's `Extension::mcp_tools`. The hook exists (`engine/src/extension.rs`, `engine/src/mcp.rs` `McpTool`),
  but no portal implements it yet. Every group's read and write tools listed above need it.
- [ ] A leader-leased job runner. Each job needs an interval, a first delay, a lease per subject (sync 30 min, analysis
  20 min), backoff doubling up to a cap, and a run log with steps that Activity reads. Duncit's `startClusterJob` plus
  `withRun`/`run.step` play this role.
- [ ] An LLM call helper tied to the AI portal. It covers the feature switch, the limits check, prompts by key
  (`competitors.compare`, `competitors.suggest`, `competitors.context`, `competitors.discovery`, `outreach.draft`), call
  recording and JSON output parsing.
- [ ] A safe outbound fetch: SSRF guard, robots.txt, a 12 s timeout, a 1.5 MB cap, redirects checked. Plus a web search
  provider (Serper) and the Instagram and YouTube readers through Integrations' connected accounts.
- [ ] Record version history: keep N unpublished versions and every published one, roll back, and keep a working copy
  and a live copy. The engine has optimistic `version` only.
- [ ] Field-path validation errors. Each issue needs a `path` and a message, plus codes VERSION_CONFLICT and
  CONFLICTS, so the ui can put issues on fields and steps.
- [ ] Signed, expiring preview tokens for public preview routes (`seal.rs` is encryption at rest, not a token signer).
- [ ] Public event ingestion: batch idempotency by batch id, a consent flag, per-day counter rows, and health rows.
  It must be rate limited, building on `ratelimit.rs`.
- [ ] Time-zone-aware recurrence: yearly windows for 15 years with the 29 February rule, window overlap and next-edge
  helpers.
- [ ] A people picker source: the members who can open a portal, with id, name, email and admin flag. It is used for
  list owners and suggestion assignees.
- [ ] Cross-portal contracts by event. Marketing reads the website portal's sites and pages, delivers campaign leads to
  the CRM (with duplicate matching), reads WhatsApp templates from Communications, and has inbound replies passed to
  outreach. All of this is by event or API, never by direct collection access.

### UI

- [ ] A server table like DuncitTable (`pkg/table/src`):
  - server paging;
  - per-column filter popovers (`header/ColumnFilterPopover.tsx`) and active filter chips;
  - column visibility and density saved per table (`useTablePrefs.ts`);
  - a row menu column;
  - row selection with a bulk action bar;
  - export (`export/tableExport.ts`);
  - a change-log drawer (`changeLog/*`);
  - the table API dialog (`tableApi/*`).

  ui `RecordTable` and `ModuleToolbar` lack all of these.
- [ ] A side DetailsDrawer with InfoRow. It is used for the suggestion drawer, the log drawer and the lead drawer.
- [ ] A record page frame:
  - BackHeader (eyebrow, back link, actions);
  - tabs synced to `?tab=` (`useTabParam`, `pkg/tabs`);
  - QueryGuard (loading, error, not found).
- [ ] A promise-based confirm (`useConfirm`) with a destructive style, and a toast notifier (`notifySuccess`,
  `notifyError`).
- [ ] Intro and tour. PageIntro or RunsGuide holds a dismissible summary, steps and a guided tour (`pkg/tours`).
- [ ] A polling hook that runs only while some work is running.
- [ ] A local draft autosave hook (localStorage, 1 s debounce, a "found draft" restore or discard).
- [ ] Wizard upgrades: open-all steps, check per step, jump to the step of a server issue, and a secondary "Save draft"
  action. The ui `Wizard` is linear.
- [ ] Inputs:
  - colour field (hex) with a contrast-ratio chip;
  - colour list;
  - range slider and range pair;
  - icon or shape grid picker;
  - chips input with limits;
  - datetime in a time zone, and a time zone select;
  - slug input;
  - sections repeater with move up and down;
  - a media-library picker that returns an https URL into a folder (ui has `FileInput` and `uploadFile` only).
- [ ] Device preview: a PhonePreview frame for app looks, and a website preview frame with sizes, scaling, a postMessage
  bridge, simulations and a report.
- [ ] A version history table with roll back, and a before/after diff view. ui `CodeBlock` and `LogDetail` are only
  parts of this.
- [ ] A Breakdown component: the top figures as bars plus a table of every figure. KPI tiles with hints (ui `KpiTiles`
  is close).
- [ ] A month calendar with entry chips, "+N more" and a phone list layout. ui `MonthCalendar` needs the folding and
  the list layout.
