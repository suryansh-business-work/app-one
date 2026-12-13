# Marketing: campaigns, audiences and the console shell (parity checklist)

This checklist covers part of Duncit's Marketing console: multi-channel campaigns (email, WhatsApp, app notifications, app pop-ups, app statuses and social posts), campaign settings, audiences (hub, CRM audience builder, found contacts), Activity, Approvals and My tasks (the run log), the Official status page, the Integrations settings page, the top-level dashboard and the portal shell. It lists everything dashapp needs to rebuild these features at full depth, with a Rust backend and a React + MUI UI. You should not need to open Duncit to do it.

Path prefixes used below:

| Prefix | Folder |
| --- | --- |
| `D/` | `duncit-all/portals/marketing/src/` (Duncit console, React + MUI + Apollo) |
| `DS/` | `duncit-all/server/src/modules/crm/marketing/` (Duncit GraphQL server) |
| `DE/` | `duncit-all/server/src/modules/engagement/` |
| `DP/` | `duncit-all/packages/` (shared Duncit packages) |
| `DM/` | `duncit-all/server/src/microservices/mcp/` (Duncit MCP gateway) |
| `P/` | `dashapp.cloud/core/platform/` (dashapp platform) |
| `PM/` | `P/portals/marketing/` (dashapp marketing portal: `portal.json`, `web/src`, `server/src`) |

**How Duncit names MCP tools.** Duncit builds one MCP tool for each GraphQL field: `<category>_<snake_case(field)>` (`DM/catalog/naming.ts`, `toolNameFor`). Every type definition in this area maps to the `marketing` category (`DM/catalog/categories.ts`), with three exceptions: `officialStatusTypeDefs` maps to `platform`, and `waCampaignTypeDefs` maps to `communications`. So `campaignsTable` becomes `marketing_campaigns_table`, and `marketingRunsTable` becomes `marketing_marketing_runs_table`. Two fields are left out on purpose (`DM/catalog/denylist.ts`): `campaignRecipientsCsv` (a bulk download of addresses) and `recordAppCampaignEvent` (reported by the app itself).

**dashapp MCP today.** The engine serves generic record tools: `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`. Since `P/engine/src/mcp.rs` added `call_extension`, an extension can also declare tools of its own through `Extension::mcp_tools()` (`P/engine/src/extension.rs`), built with `McpTool::read` / `McpTool::write`. **The marketing extension (`PM/server/src`) declares none.** Every "MCP dashapp must expose" line below is a `mcp_tools()` entry the marketing extension needs to add. Write tools take `org` and `reason`.

Status legend: **missing** (nothing comparable in dashapp), **shallow** (a module or page exists but lacks most of the behaviour), **equivalent** (done).

---

## Summary

| # | Group id | Title | Duncit files | dashapp status |
| --- | --- | --- | --- | --- |
| 1 | shell-nav-alerts | Console shell, navigation, alert bell | 34 | shallow |
| 2 | marketing-dashboard | Marketing dashboard (home) | 14 | shallow |
| 3 | campaigns-core | Campaign model, engine, list, detail, actions, campaign dashboard, person history | 48 (+ `DP/campaign-history`, 20) | missing |
| 4 | campaign-wizard-audience | Campaign wizard framework and audience step | 35 | missing |
| 5 | email-campaigns | Email campaigns (MJML, rich, text) | 20 | missing |
| 6 | whatsapp-campaigns | WhatsApp campaigns (AiSensy templates, cost, wallet, rates) | 58 | missing |
| 7 | app-campaigns | App notification, pop-up and status campaigns | 44 | shallow |
| 8 | social-campaigns | Social campaigns (multi-post, multi-account, insights) | 50 | shallow |
| 9 | campaign-settings | Campaign settings (quiet hours, speeds, caps, attribution, WhatsApp rates) | 8 | missing |
| 10 | activity-runs | Activity: the run log, run drawer, approval, cancel, retry | 20 | shallow |
| 11 | approvals | Approvals page (runs waiting on a person) | 2 | shallow |
| 12 | my-tasks | My tasks page (my open runs) | 2 | shallow |
| 13 | audiences-hub | Audiences hub (in-app and CRM kinds) | 5 | shallow |
| 14 | crm-audience-builder | CRM audience builder and CRM list detail | 23 | shallow |
| 15 | found-contacts | Found contacts (contact mapping for a list) | 9 | missing |
| 16 | leads-shared | Lead owner dialog and lead enums | 4 | missing |
| 17 | official-status | Official status (in-app stories) admin page | 9 | missing |
| 18 | integrations-settings | Settings › Integrations (per-network app keys, redirect and webhook URLs) | 6 | shallow |
| 19 | member-contacts | Member contacts analytics (mounted page) | 1 | missing |

---

## Shared building blocks missing from dashapp

I checked `P/ui/src` (kit, records, sections, charts, shell) and `P/engine/src` first. dashapp already has: `Wizard` (linear stepper), `FormDialog`, `KeyValues`, `Stat`, `StatusChip`, `Card`, `KpiTiles`, `SpecChart`/`ChartGrid`, `TrendChart`, `MonthCalendar`, `LogView`, `FlowEditor`, `TreeEditor`, `RecordTable` (paged, sortable, no selection), `RecordBoard`, `ModuleToolbar` (search, filters, deleted toggle, table/board view), `RefPicker`, `FileInput`, a generic table list API, and extension MCP tools. Only what is missing is listed here.

### ui (`P/ui/src`)
- [ ] **RecordDetailPage**: a route `/o/:org/:section/:id` with a back link, eyebrow, title, state chip, action buttons, a facts strip, URL-bound tabs (`?tab=`) and polling while a record is busy. Today dashapp has only `/o/:org/:section` and `RecordDialog` (`P/ui/src/PortalApp.tsx`). Duncit reference: `D/pages/campaigns/detail/*`.
- [ ] **DataTable v2**: server-paged; a saved layout per `tableId` (column order, hidden columns, widths) in user prefs; a column chooser; enum, date and number column filters; a row menu with destructive actions; tick selection with "select all N matching" and "select rows from–to" (`SelectRowsDialog`); a bulk action bar; an empty state; a CSV export hook. Duncit reference: `@duncit/table` (`DuncitTable`, `useRowSelection`, `actionsColumn`, `dateColumn`). `RecordTable` has none of the selection, layout or bulk features.
- [ ] **useConfirm / ConfirmDialog**: a promise-based confirm with title, message (ReactNode), confirm and cancel labels, destructive colour, a busy label and an error slot. Duncit reference: `@duncit/dialogs` `useConfirm`.
- [ ] **Global notify host**: toasts for success, error and info, callable from anywhere (`notifySuccess`, `notifyError`). Today `ModuleSection` keeps a local Snackbar.
- [ ] **Side Drawer panel**: right-anchored, 640 px wide (full width on mobile), labelled title, close button. Used for the run drawer, the recipient drawer and the audience people drawer.
- [ ] **Wizard v2**: non-linear MUI Stepper with the step in the URL (`?step=`); the next step opens only after the current step's check passes; submit jumps to the first incomplete step; heading focus moves on step change; a leave guard (`beforeunload` plus in-app link interception with a "discard changes?" confirm); a secondary action per step ("Save draft"); an error alert; server-refusal mapping (`extensions.field` → form field and step). Duncit reference: `D/pages/campaigns/wizard/CampaignWizard.tsx`, `useLeaveGuard.ts`, `useServerRefusal.ts`, `useWizardStep.ts`. The current `P/ui/src/kit/Wizard.tsx` is linear, keeps its step in memory, and has no guard and no draft action.
- [ ] **Charts**: a funnel (stages with "% of previous" and a bar relative to the first stage); a weekday × hour heatmap (7×24 table, Monday first, best hour); a distribution card (top-N buckets with bars); KPI tiles with change versus the previous period (arrow plus %); a timeline that fills gaps hourly or daily (cap 2000 points). Duncit reference: `D/pages/campaigns/charts/*`, `D/pages/campaigns/detail/CampaignFunnel.tsx`.
- [ ] **Draggable dashboard grid**: widgets that can be reordered and resized, with a per-user saved layout keyed by dashboard id (`@duncit/dashboard` `DuncitDashboard`, id `marketing.overview`).
- [ ] **Email editors**: an MJML code editor (Monaco, with Format, Verify and "Write with AI" buttons), an MJML visual designer (grapesjs-mjml), a rich text editor (bold, italic, lists, links, images; the server whitelists tags), a plain textarea, and a sandboxed HTML preview iframe with a desktop / mobile (390 px) toggle. Duncit reference: `D/pages/campaigns/email/content/*`, `D/components/MjmlAiButton.tsx`, `D/pages/campaigns/shared/CampaignHtmlFrame.tsx`.
- [ ] **MediaPickerDialog / MediaPickerField**: pick from the media library or upload; a folder (`/campaigns`, `/notifications`, `/app-popups`, `/official-status`); `accept` (image/*, video/*); orientation; upload size caps per surface. Duncit reference: `D/components/MediaPickerDialog.tsx`, `D/components/MediaPickerField.tsx`, `@duncit/media-picker`.
- [ ] **ZonedDateTimeField / MomentField**: a date-time picker in the org's time zone with a minimum ("from") moment; **TimeOfDayField** (HH:mm). Duncit reference: `D/components/DateTimeField.tsx`, `D/pages/campaigns/shared/ZonedTimeField.tsx`, `D/pages/campaigns/wizard/MomentField.tsx`.
- [ ] **Device previews**: `PhoneFrame` (a phone with screen content and a screen-reader label), a push-notification preview (iOS puts the picture beside the text, Android and web put it below), an in-app inbox row, a pop-up over the app with a close button, a status slide (image or playable video), and a WhatsApp template bubble (header media, body with `{{n}}` filled in, buttons). Duncit reference: `D/pages/campaigns/app/parts/*`, `TemplateSample` from the Communications console.
- [ ] **CSV download helper**: RFC 4180 quoting, with formula-injection escaping (a cell starting with `= + - @` gets a leading `'`).
- [ ] **PageIntro + spotlight tour**: a dismissible intro with summary and steps, and a per-user tour over `data-tour` anchors. Duncit reference: `D/pages/activity-page/RunsGuide.tsx`, `PortalTourStep`.
- [ ] **CopyButton / CopyUrlCard**: a read-only field with Copy that shows "Copied" and stays selectable when the clipboard is refused.
- [ ] **AlertBell**: header bell with a badge (max 99), a list popover, a sound menu, a kinds menu, and a single ringing tab chosen through a localStorage claim (see group 1).
- [ ] **Sidebar nav v2**: badges per item, a per-item three-dot menu, groups filtered by role and channel, and nested groups (Campaigns › App campaign › Notifications).
- [ ] **URL-bound tabs** (`useTabParam`, `?selectedtab=` / `?tab=`), and **grouped async Autocomplete** (groups, disabled options, secondary text, reload on open).
- [ ] **StatCard** that links to a filtered list (`to`), with a loading state.

### engine (`P/engine/src`)
- [ ] **Per-portal role seats**: dashapp org roles are only `owner | admin | member` plus `canManage`. Marketing needs seats with action-level gates: manager (launch, approve, settings, rates), editor (social only, needs approval), reader (read runs), and CRM-contact readers (unmasked email and phone). Duncit reference: MANAGER_ROLES, `CAMPAIGN_ROLES`, `CRM_AUDIENCE_ROLES`, `READS_CONTACTS`, run `READ` / `ACT` lists.
- [ ] **Field masking by seat**: return masked email and phone unless the caller holds a contacts-read seat (`DS/crmAudience/crmAudience.access.ts` `readsContacts`, `contactView`).
- [ ] **Table-query helper for extension collections**: the same `q/page/pageSize/sort/dir/f.<field>` contract (search fields, sort whitelist, enum, string, date and number filters, default sort) for collections the extension owns (recipients, events, runs, found contacts). Duncit reference: `TableEntityConfig` in `DS/runs/marketingRun.service.ts`.
- [ ] **Sub-minute job scheduler with leases**: jobs with their own intervals (10 s, 2 min, 5 min, 15 min, hourly, daily); a lease per job so only one replica runs it; row claiming (`PENDING → SENDING` with `claimed_at`) and stuck-row recovery (more than 10 min → FAILED "Interrupted"). Today `PM/server/src/jobs.rs` runs one 5-minute tick.
- [ ] **Per-channel send budget**: a per-minute rate shared across all campaigns of one channel and org, spent each tick.
- [ ] **Org time zone and quiet-hours utility** (overnight windows such as 21:00–09:00) that returns `hold_until`.
- [ ] **Tracking toolkit** (public routes): open pixel, click redirect with a per-recipient key, tracked image proxy, short per-person link, one-click List-Unsubscribe (POST) and an unsubscribe page (GET). It also needs **visitor classification**, so machine opens and clicks (Apple Mail privacy proxy, security scanners) are kept but not counted, and **UTM tagging** of own-domain links. Duncit reference: `DS/tracking.router.ts`, `DS/campaigns/campaignVisitor.ts`, `DS/campaigns/campaignUtm.ts`.
- [ ] **Run framework**: `withRun` / `continueRun` with steps (key, label, status, tool, input and output summary, error, ms), an API call log (service, method, URL, status, ms, summary; never tokens or bodies), cost (tokens in and out, amount, currency), an approval gate (`AWAITING_APPROVAL` plus decision listeners), `cancel_requested`, a retry-handler registry, and a parent run id. Today `PM/server/src/common.rs` `log_run` stores label, ok and detail only.
- [ ] **Per-user preference store**: alert prefs, "seen up to" markers, mute-until times, dismissed intros and tours, table layouts.
- [ ] **Org settings singleton pattern**: one settings document per org with defaults, ranges validated on the server, cached for 15 s, and read by jobs. Campaign settings and WhatsApp rates both need it.

---

## Excluded routes and Duncit-only parts

| Route or part | Reason |
| --- | --- |
| `/coupons/*` | Redirects to Duncit Loyalty (MovedToLoyalty); coupons are another portal's scope. |
| `/campaigns/mail-preferences` | Redirects to Communications (MovedToCommunications); mail preferences live there. |
| `/social/inbox`, `/social/accounts`, `/social-accounts`, `/social-calendar` | Redirects into inbox, social-accounts and social-calendar, which other agents own. |
| `/dms/*` (overview, chat, automation, followers) | direct-messages: another agent's scope. |
| `/studio/*`, `/reels/*`, `/video-generation/*` | reels and video-generation: another agent's scope. |
| `/outreach`, `/agents`, `/competitors/*` | outreach, agents and competitors: other agents' scope. |
| `/short-links/*`, `/external-links` | short-links and external-links: another agent's scope. |
| `/occasions/*`, `/website-campaigns/*`, `/website-occasions/*` | occasions and website-*: another agent's scope. |
| `/ads-approvals`, `/live-ads`, `/ads-settings` | ads-* and live-ads: another agent's scope. The Approvals page only links to `/ads-approvals`. |
| `/analytics/overview`, `/analytics/social`, `/analytics/content`, `/analytics/funnel`, `/analytics/automation` | analytics-* pages: another agent's scope. `/analytics/contacts` is kept (group 19). |
| `/banners/*`, `/media-library`, `/google-drive`, `/pod-promos` | banners, media-library, google-drive and pod-promos: other agents' scope. |
| `/audience/in-app`, `/audience/in-app/new`, the in-app half of `/audience/:listId` | target-audience-page (in-app list builder and detail): another agent's scope. The CRM half of `/audience/:listId` (CrmListDetail) is kept in group 14. |
| `/notifications`, `/app-popups` (old paths) and the NOTIFICATION / POPUP "Earlier" tabs | They render notifications-page and app-popups-page, which another agent owns. Only the redirect to `/campaigns/app/*` is kept. |
| Social campaign "From a pod" source (`D/pages/campaigns/social/posts/sources/PodDialog.tsx`, `previewPodPromo`, `postFromPod`, `pod_id`) | Duncit pods. Keep the Idea and Reel sources. |
| `D/components/PodTitleCell.tsx` | Duncit pods. |
| Email preview cards POD / CLUB (`marketingCampaignPreviewCards`, `content_*` variables in `DS/campaigns/email/email.render.ts`) | Duncit pods and clubs; already dead in Duncit. |
| Conversions through pod bookings and pod views (`DS/campaigns/campaignConversions.ts`; social link columns `pod_views`, `bookings`) | Duncit pods. Generalize to "signed up, ordered or paid within the attribution window" against dashapp finance or orders events. |
| CRM lead types VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, CREATOR_LEAD, COMMUNITY_LEAD, WA_USER_LEAD and their field sets (venue_types, capacity_*, space_type, amenities, event_suitability, pricing_models, expected_charges, host_*, community_*, niches, followers_count, engagement_rate, collaboration_types, business_type, product_categories, monthly_orders, price_range, gst_applicable, `wa_*` OpenWA fields) | Duncit lead taxonomy and OpenWA. Keep the generic lead fields (group 14) and let dashapp CRM lead "types" be configurable. |
| Found-contact sources HOST, VENUE, VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, INSTAGRAM_LEAD, INSTAGRAM_CHAT | Duncit records. Keep USER (account), CRM lead, marketing contact and social chat as generic sources. |
| Official status scoping by Duncit cities (`locations` query) | Duncit city list. Generalize to org-defined regions or segments. |
| Alert kind AD_REQUEST and dashboard "Live ads" tile | Ads belong to another agent; keep them as optional cards fed by that portal. |
| Dashboard lead section from Instagram leads (`IgLeadModel`, fit_score ≥ 70) | Outreach and IG leads belong to another agent; the card can read the outreach portal later. |
| App push "devices" fed by the Duncit mobile app build (NO_DEVICE from Duncit device tokens) | Duncit app builds. Keep the generic device model (WEB, ANDROID, IOS tokens registered by any client app). |

---

## 1. shell-nav-alerts: console shell, navigation and alert bell

**Routes and sources**
- [ ] `D/App.tsx`: the routes in scope are `/login`, `/profile`, `/` (dashboard), `/tasks`, `/approvals`, `/activity`, `/audience`, `/audience/crm`, `/audience/crm/new`, `/audience/new` → redirect, `/audience/:listId`, `campaignRoutes(authed)`, `/settings/integrations`, `/analytics/contacts`, `/contacts` → `/analytics/contacts`, the redirects listed under exclusions, and `*` → `/`. `NotifyHost` is mounted once.
- [ ] `D/main.tsx` (mountPortal with i18n bundles), `D/apollo.ts` (type policies), `D/pages/LoginPage.tsx`.
- [ ] `D/config/app-config.ts`: portal key `marketing`, required roles MARKETING_MANAGER and MARKETING_EDITOR, accent colours, token key.
- [ ] `D/config/url-configs.ts`: graphqlUrl, loyaltyUrl, communicationsUrl, mwebUrl, storeUrl.
- [ ] `D/config/nav.ts`: `buildNav(roles, channels, deleted, handlers)`.
  - Groups in order: OVERVIEW (Dashboard `/`, My tasks `/tasks`, Approvals `/approvals`, Activity `/activity`), DIRECT_MESSAGES, PUBLISHING, CREATE, OUTREACH, AUTOMATION, CAMPAIGNS, COMPETITORS, ADS, TOOLS, ANALYTICS (includes "Member contacts" `/analytics/contacts`), SETTINGS (Social accounts, Integrations), OCCASIONS.
  - CAMPAIGNS group: Dashboard `/campaigns`; Audiences `/audience`; Emails `/campaigns/email`; WhatsApp `/campaigns/whatsapp`; App campaign › Notifications, App popups and Custom status (`/campaigns/app/notifications|popups|status`); Socials campaign › Instagram, Facebook, Threads, YouTube, LinkedIn and X (`/campaigns/social/<net>`), each with a deleted-posts badge and a three-dot menu; Website campaigns; Campaign settings `/campaigns/settings`.
  - MANAGER_ROLES = SUPER_ADMIN, MARKETING_MANAGER. Editors lose Approvals and Integrations. The Campaigns group is filtered by `mayUseChannel`: an editor sees only the social channels (plus website if allowed).
- [ ] `D/config/nav-menus.ts`: `chatMenu` (show unread, mark all read) and `deletedMenu` (show `?deleted=1`, mark seen).
- [ ] `D/lib/routes.ts`: INTEGRATIONS_PATH, SOCIAL_ACCOUNTS_PATH, VIDEO_GENERATION_PATH, APPROVALS_PATH, DM paths, and `integrationsPath(category)` → `?selectedtab=`.
- [ ] `D/lib/reach.ts`: `peopleCount`, `peopleLabel`, `audienceOptionLabel`. Also `D/lib/session.ts` and `D/lib/visibility.ts`.
- [ ] `D/components/AppShell.tsx`, `useNavMenuHandlers.ts`, `Redirect.tsx` (keeps query and hash), `MovedPages.tsx`, `InboxRedirect.tsx`, `DateTimeField.tsx`, `CollaboratorsField.tsx` + `collaborators.ts` (Instagram handles, capped per network), `MediaPickerField.tsx`, `MediaPickerDialog.tsx`, `MjmlAiButton.tsx`, and `components/alerts/*`.

**Screens**
- [ ] AppShell polls `SOCIAL_CHAT_NAV` (unread DMs per network) and `SOCIAL_CAMPAIGN_DELETED` (deleted campaign posts per network) every 60 s. It skips a poll while the tab is hidden and turns the results into sidebar badges.
- [ ] Nav menu handlers: mutation `markSocialConversationsRead(platform)` and mutation `acknowledgeSocialChannelDeletions(channel)`. Each item's three-dot menu offers "Show unread / Mark all read" or "Show deleted (`?deleted=1`) / Mark seen".
- [ ] **Alert bell** in the header (`D/components/alerts/*`):
  - Kinds: DM, COMMENT, AI_HANDOVER, APPROVAL, POST_FAILED, POST_PUBLISHED, POST_DELETED, ACCOUNT_TROUBLE, AD_REQUEST. APPROVAL and AD_REQUEST are shown to managers only.
  - Query `marketingAlerts` returns `{items{id,kind,at,ref_id,platform,account_name,who,text,unread},unread,prefs{muted,muted_until,off_kinds}}`.
  - Polls every 15 s, also while the tab is hidden. Shows the last 7 days, newest first. A user who never opened the bell is shown only the last day. The badge stops at 99.
  - Opening the bell calls `markMarketingAlertsSeen(up_to = newest at)`. The server never moves the marker past now or back before an earlier marker.
  - A new item plays a ping unless muted. Only one tab rings (a localStorage claim with expiry). A toast appears on arrival ("N new" when several arrive).
  - Each row links to where the item is handled (`alertPath`): DM → chat, COMMENT → inbox, APPROVAL → `/approvals`, POST_* → the post or calendar, ACCOUNT_TROUBLE → social accounts.
  - Sound menu: unmute, mute 1 h, mute 8 h, mute always, test sound. It calls `saveMarketingAlertPrefs(input{mute: OFF|HOUR|EIGHT_HOURS|ALWAYS, off_kinds})`.
  - Kinds menu: one checkbox per kind (`off_kinds`).
- [ ] MjmlAiButton: mutation `aiCreateOrUpdateMjml(input:{prompt, current_mjml})`. A popover with an instruction textarea replaces the MJML in the editor with the AI result.

**Server behaviour**
- [ ] `DS/alerts/alert.sources.ts`: one source per kind, read from the social chat, comment, run, scheduled post, account and ad collections.
  - Connecting an account reads its history; only items newer than the connection count as news.
  - The account answering under its own post is not news.
  - AI_HANDOVER text is why the AI stopped.
  - ACCOUNT_TROUBLE repeats once a day until the account is fixed.
- [ ] `DS/alerts/alert.prefs.ts`: model `marketing_alert_prefs` per user `{seen_up_to, muted, muted_until, off_kinds}`.

**MCP**
- [ ] Duncit: `marketing_marketing_alerts`, `marketing_mark_marketing_alerts_seen`, `marketing_save_marketing_alert_prefs` (`DM/catalog/docs/marketing-alerts.docs.ts`).
- [ ] dashapp must expose: `marketing_alerts` (read: items for a user, kinds, since), `marketing_alerts_mark_seen` (write), `marketing_alert_prefs_get` and `marketing_alert_prefs_set` (write).

**dashapp today**
- [ ] `P/ui/src/shell/Shell.tsx`: generic sidebar from `portal.json` sections (groups Plan, Audience, ...), with no badges, no per-item menus, no role or channel filtering and no bell. `PM/web/src/main.tsx` mounts `PortalApp` with `custom`.
- Status: **shallow**.

**Gaps**
- [ ] Alert bell: model, sources, prefs, polling, sound, single ringing tab, per-kind toggles.
- [ ] Sidebar badges (unread DMs, deleted social posts) and per-item three-dot menus.
- [ ] Nested nav groups (Campaigns › App campaign / Socials campaign) and role- and channel-filtered nav (editor sees only social campaigns).
- [ ] Redirects for old paths (`/notifications`, `/app-popups`, `/status`, `/contacts`, `/audience/new`) that keep the query string and hash.
- [ ] AI "write MJML" endpoint (the AI portal is the provider) and the button.
- [ ] Shared fields: DateTimeField, CollaboratorsField (handle list, capped by the network's `maxCollaborators`), MediaPicker.

**Size**: 34 Duncit files (App.tsx, main.tsx, apollo.ts, LoginPage.tsx, 4 config, 5 lib, 22 components).

---

## 2. marketing-dashboard: Marketing dashboard (home `/`)

**Routes and sources**
- [ ] `/` → `D/pages/dashboard-page/DashboardPage/DashboardPage.tsx`, `kpiWidgets.tsx`, `insightWidgets.tsx`, `breakdownWidgets.tsx`, `CampaignPerformanceCard.tsx`, `InsightsCard.tsx`, `KpiCard.tsx`, `TopLinksCard.tsx`, `TrendCard.tsx`, `WorkloadCard.tsx`, `insights.ts`, `links.ts`, `queries.ts`.
- [ ] Server: `DS/marketingDashboard.service.ts` (`marketingDashboardService.overview(days = 30)`), and `marketingAnalyticsOverview(trend)` from analytics.

**Screens**
- [ ] Query `MarketingDashboard` → `marketingDashboard(days: 30)`:
  - `links{total_clicks, unique_visitors, conversions, revenue, conversion_rate, active, total, daily[{date,count}], platforms[{label,count}], countries[{label,count}], top[{id,label,code,clicks,revenue}]}`
  - `campaigns{sent, scheduled, failed, recipients, opens, clicks, open_rate, click_rate, recent[{campaign_id,name,sent_at,recipient_count,open_count,click_count,open_rate}]}`
  - `audience{lists}`, `ads{live,pending}`
  - `social{connected, attention, posts, engagement, views, by_platform, published, upcoming, failed}`
  - `runs{awaiting_approval, running, completed, failed, spend}`
  - `inbox{open, flagged, unassigned, mine, open_dms}`
  
  Also `marketingAnalyticsOverview` with a daily trend `{engagement, new_leads, clicks}`.
- [ ] A draggable widget grid (`DuncitDashboard` id `marketing.overview`, layout saved per user) holding seven KPI tiles:
  1. Link clicks (hint: unique visitors).
  2. Revenue from links (hint: paid count and conversion %).
  3. Emails delivered (hint: campaigns and open %).
  4. Live ads (hint: pending; links to `/ads-approvals` when anything is pending, otherwise `/live-ads`).
  5. Connected accounts (hint: "none connected" / "N need attention" / "all healthy").
  6. Engagement (hint: posts and views).
  7. Posts published (hint: upcoming and failed).
- [ ] InsightsCard ("worth acting on"), from `insights.ts`. Rules in order:
  - failedPosts (error); accountsAttention (error); campaignsFailed (error); approvalsWaiting (warning).
  - inboxFlagged, inboxUnassigned, inboxMine (warning).
  - scheduling: `connectAccount` (info) when 0 accounts are connected, otherwise `nothingScheduled` (warning) when 0 posts are upcoming.
  - engagementTrend: week on week over the last 14 whole days, today excluded. A change of 10 % or more counts: up is success, down is info.
  - linkConversion: needs at least 50 clicks. No conversions is a warning; otherwise info with the rate.
  - emailRates: needs at least 50 recipients.
  - bestNetwork: needs at least 2 networks.
  - aiSpend.
  
  Items are sorted by severity (error > warning > info > success), stable within a severity, at most 6. `approvalsPath(canApprove)` returns `/approvals` for managers and `/activity?status=AWAITING_APPROVAL` for others.
- [ ] WorkloadCard (inbox open, flagged, unassigned, mine, open DMs) and the publishing pipeline card (published, upcoming, failed).
- [ ] Engagement trend line chart: 3 series (engagement, new leads, clicks) plus a totals line.
- [ ] Clicks-over-time card (daily); TopLinksCard ("Busiest links": bars relative to the top link, revenue shown); CampaignPerformanceCard ("Recent campaigns": open-rate bar capped at 100 %, "View all" → `/campaigns`).
- [ ] Breakdown cards:
  - "Where clicks came from" (platforms) and "Countries".
  - "What is set up": active and total short links, saved audience lists, campaigns scheduled and failed.
  - "Engagement by network".
  - "Automation": runs awaiting, running, completed and failed, plus AI spend in $.

**Server behaviour**
- [ ] The window is `days` (30) for activity figures; standing figures are unwindowed (active links, pending ads, connected accounts, saved lists).
- [ ] `rate(part, whole)` is a percentage to one decimal, and 0 when `whole` is 0.
- [ ] Links: clicks where `clicked_at ≥ since`. Unique visitors are distinct non-null `ip_hash`. A click is "paid" when `converted_amount > 0`; revenue is the sum of `converted_amount`. Daily counts use `%Y-%m-%d`. Platform and country breakdowns are the top 6. Top links are the top 5 by clicks; a deleted link shows the label "Deleted link".
- [ ] Campaigns: SENT in the window gives sent, recipients, opens and clicks; scheduled and failed are standing counts; the recent list is the last 5 SENT.
- [ ] Social:
  - connected = accounts with status CONNECTED.
  - attention = accounts EXPIRED or ERROR, or `health_ok = false`.
  - posts, engagement and views come from published posts in the window; null views count as 0.
  - by_platform = engagement per platform (zeros dropped).
  - published = scheduled posts PUBLISHED or PARTIAL in the window; upcoming = SCHEDULED at or after now; failed = FAILED or PARTIAL.
- [ ] Runs: `runFigures(since)` gives standing awaiting and running counts, plus completed, failed and spend in the window.

**MCP**
- [ ] Duncit: `marketing_marketing_dashboard(days)` and `marketing_marketing_analytics_overview(input)`.
- [ ] dashapp must expose: `marketing_dashboard` (read: days) returning the same sections, and `marketing_insights` (read: the rule list with severity and link).

**dashapp today**
- [ ] `PM/portal.json` overview section: KPIs active campaigns, spend, link clicks, contacts, leads from campaigns, content due, posts scheduled, posts failed, approvals waiting, plus widgets. `PM/server/src/api_insights.rs` has `/o/{org}/insights` (a "worth acting on" list, publishing pipeline and busiest links over 30 days) and `/o/{org}/analytics`.
- Status: **shallow**.

**Gaps**
- [ ] One dashboard endpoint with every section above (links with unique visitors, revenue and conversion; campaigns with real recipients, opens and clicks from the campaign engine; social health; runs with spend; inbox workload).
- [ ] The full insight rule set with the thresholds above (14-day week-on-week, ≥ 50 clicks, ≥ 50 recipients, ≥ 2 networks, AI spend), at most 6, sorted by severity, with role-aware approval links.
- [ ] Draggable per-user layout, the engagement trend with three series plus total, busiest links with revenue, recent campaigns with open-rate bars, and the "what is set up" and automation cards.

**Size**: 14 Duncit files.

---

## 3. campaigns-core: campaign model, engine, list, detail, actions, campaign dashboard and person history

**Routes and sources**
- [ ] `D/pages/campaigns/routes.tsx`:
  - `/campaigns` (dashboard) and `/campaigns/settings`.
  - Per channel: `/campaigns/email`, `/campaigns/whatsapp`, `/campaigns/app/notifications`, `/campaigns/app/popups`, `/campaigns/app/status`, `/campaigns/social/{instagram|facebook|threads|youtube|linkedin|x}`.
  - Each channel has `/new`, `/:id/edit`, `/:id`, and `/new?from=<id>` (duplicate).
  - Old `/notifications`, `/app-popups` and `/status` redirect.
- [ ] `D/pages/campaigns/channels.ts`, `registry.tsx` (per channel: Wizard, Content panel, Overview panel, Earlier tab, Notice), `labels.ts`, `queries.ts`, `rates.ts` (number, percent and money formatting: `useCampaignNumbers`), `time.ts`.
- [ ] List: `D/pages/campaigns/list/CampaignListPage.tsx`, `CampaignTable.tsx`, `campaign-columns.tsx`, `CampaignListKpis.tsx`, `ChannelCampaignsPage.tsx`, `AudienceCampaigns.tsx`.
- [ ] Detail: `D/pages/campaigns/detail/CampaignDetailPage.tsx`, `CampaignHeader.tsx`, `CampaignWarnings.tsx`, `CampaignTabs.tsx`, `OverviewTab.tsx`, `CampaignFunnel.tsx`, `LinksTab.tsx`, `AudienceTab.tsx`, plus the recipients tab, the recipient drawer and the save-audience dialog.
- [ ] Dashboard: `D/pages/campaigns/dashboard/CampaignDashboardPage.tsx`, `DashboardBody.tsx`, `ChannelBreakdown.tsx`, `CampaignListCard.tsx`, `figure-tiles.ts`, `halves.ts`, `list-lines.ts`, `queries.ts`.
- [ ] Charts: `D/pages/campaigns/charts/HeatmapCard.tsx`, `heat.ts`, `TimelineCard.tsx`, `timeline.ts`.
- [ ] Shared: `D/pages/campaigns/shared/useCampaignActions.tsx`, `action-copy.ts`, `SkipReasons.tsx`, `CampaignHtmlFrame.tsx`, `ZonedTimeField.tsx`, `text-links.ts`, `history.ts`.
- [ ] Person history package: `DP/campaign-history/src/*` (`CampaignHistory`, `CampaignHistoryView`, `CampaignList`, `CampaignRow`, `CampaignRowStory`, `CampaignSummaryStrip`, `ChannelFilter`, `details/*`, `parts/*`, `useCampaignHistory.ts`). It shows every campaign one person (an account or a CRM lead) was part of.
- [ ] Server:
  - `DS/campaigns/campaign.types.ts`, `campaign.access.ts`, `campaign.limits.ts`, `campaign.input.ts`, `campaign.resolver.ts`, `campaign.schema.ts`.
  - `campaignCommon.ts`, `campaignService.ts`, `campaignStore.ts`, `campaignStores.ts`, `campaignEngine.ts`, `campaignTick.ts`.
  - `campaignCheck.ts`, `campaignAudience.ts`, `campaignAudiencePeople.ts`, `campaignByHand.ts`, `campaignPeople.ts`, `campaignNames.ts`, `campaignMessages.ts`.
  - `campaignDashboard.ts`, `campaignConversions.ts`, `campaignHistory.ts`, `campaignEvent.model.ts`, `campaignEvent.service.ts`, `campaignUtm.ts`, `campaignVisitor.ts`, `campaignText.ts`, `campaignSettings.*`.
  - `DS/tracking.router.ts`, `DS/tracking.service.ts`.

**Data model (entities)**
- [ ] **Campaign**:
  - `id`, `channel` (EMAIL, WHATSAPP, NOTIFICATION, POPUP, STATUS, INSTAGRAM, FACEBOOK, THREADS, YOUTUBE, LINKEDIN, X).
  - `name` (3–120), `description` (≤ 600).
  - `state` (DRAFT, SCHEDULED, SENDING, PAUSED, SENT, PARTIAL, FAILED, CANCELLED, LIVE, ENDED).
  - `scheduled_at`, `started_at`, `finished_at`, `ends_at` (popup and status), `hold_until`, `hold_reason` (APPROVAL, QUIET_HOURS), `error`.
  - `audience` snapshot taken at launch: `{list_id, name, kind, mode, lead_types, search, filters, crm_match, crm_groups, excluded}`.
  - `exclude_list_ids` (≤ 20), `removed_people`, `forced_people` (≤ 1000 by hand).
  - `check{total, reachable, skips[{reason,count}]}`.
  - `stats{audience, reach, sent, delivered, opened, clicked, replied, dismissed, unsubscribed, skipped, failed, pending, conversions, revenue, cost, currency, machine_opens, followers, out, reached, comments}`.
  - `created_by`, `created_at`, `deleted` (social posts deleted on the network).
- [ ] **Recipient row** (one per person per campaign):
  - person key `TYPE:<24-hex or 6–15 digits>`; type USER, SUBSCRIBER, CONTACT or a CRM lead type; name, address (email or number).
  - `status` (PENDING, SENDING, SENT, SKIPPED, FAILED) and `reason`, one of: NO_EMAIL, INVALID_EMAIL, NO_NUMBER, INVALID_NUMBER, NOT_ON_WHATSAPP, NO_NAME, MISSING_VARIABLE, DUPLICATE, OPTED_OUT, DO_NOT_CAMPAIGN, WEEKLY_CAP, RECENTLY_MESSAGED, EARLIER_RUN, NO_ACCOUNT, ACCOUNT_INACTIVE, NO_DEVICE, EXCLUDED, REMOVED, CANCELLED.
  - `found_via` (contact found in another record); `by_hand` (FORCED or REMOVED).
  - Times: sent, delivered, opened, clicked, replied, unsubscribed; open count and click count.
  - `push_devices`, `dismissed`, `cost`, `conversions`, `revenue`, `claimed_at`.
- [ ] **Event**: kind (DELIVERED, OPENED, VIEWED, CLICKED, DISMISSED, REPLIED, UNSUBSCRIBED); source (PIXEL, IMAGE, LINK, APP, AISENSY, MAIL_APP, PAGE); `machine` flag; device, OS, browser, city, country, platform; link index and URL; at.
- [ ] **Campaign link**: index, url, kind (LINK, CTA, UNSUBSCRIBE, BUTTON, TEXT), clicks, people, last click.
- [ ] Audience kinds: LIST, ALL_USERS, SUBSCRIBERS, PEOPLE, NUMBERS, FOLLOWERS. Devices: WEB, ANDROID, IOS.

**State machine and actions** (`messageActions`, enforced again by the server `act()`; any action not in `actions` is refused)

| State | Message campaigns (EMAIL, WHATSAPP, NOTIFICATION) |
| --- | --- |
| DRAFT | EDIT, LAUNCH, DUPLICATE, DELETE |
| SCHEDULED | EDIT, LAUNCH (now), CANCEL, DUPLICATE |
| SENDING | PAUSE, CANCEL, DUPLICATE |
| PAUSED | RESUME, CANCEL, DUPLICATE |
| any other | RETRY when failed > 0 and the state is not CANCELLED; DUPLICATE; DELETE when sent = 0 |

- [ ] POPUP and STATUS: SENDING → CANCEL, DUPLICATE. LIVE → END, DUPLICATE. Every other state follows the message rules.
- [ ] Social: DRAFT and SCHEDULED as above. SENDING → CANCEL, DUPLICATE. PARTIAL or FAILED → RETRY (if failed), DUPLICATE, DELETE (if sent = 0). Other states → DUPLICATE, plus DELETE when CANCELLED with sent = 0.
- [ ] `launchTime`: LATER must be in the future; NOW starts it on the next tick.

**Screens**
- [ ] **Campaign dashboard** `/campaigns` (`campaignDashboard(from, to, channels)`):
  - AnalyticsFilterBar date range (≤ 366 days); "New <channel>" buttons for the channels the seat may write.
  - The client asks for two halves: messages (EMAIL, WHATSAPP, NOTIFICATION, POPUP, STATUS) and posts (social).
  - Message headline tiles: Campaigns, Sent, Delivered %, Opened %, Clicked %, Unsubscribed, Failed, Conversions, Revenue, Cost. Each shows the change versus the previous window of the same length.
  - Post headline tiles: Campaigns, Out, Reached, Link clicks, Click %, Comments, Failed, Conversions, Revenue.
  - Four list cards: Top (by conversions×1e6 + clicked×1e3 + opened, top 8), Upcoming (SCHEDULED by due time), Running (SENDING, LIVE), Needs you (PAUSED, FAILED). Plus a drafts count alert.
  - ChannelBreakdown: a bar chart plus a table; a row opens its channel.
  - TimelineCard: hourly for windows of 2 days or less, otherwise daily; gaps filled; cap 2000 points.
  - HeatmapCard: weekday × hour, Monday first, best hour called out.
- [ ] **Campaign list** per channel (`ChannelCampaignsPage`):
  - Tabs Campaigns and Earlier (Earlier only for app channels), a channel Notice (social: what to fix on the network), and a KPI strip over the last 30 days (`CAMPAIGN_HEADLINE`).
  - A "New" button when the seat may write the channel; a social `?deleted=1` filter chip ("Showing campaigns with posts deleted on the network", clearable).
  - Empty states: no campaigns yet (with a create button) and nothing matches.
- [ ] **CampaignTable** (`campaignsTable(channels, list_id, query, deleted_only)`):
  - Server-paged DuncitTable, layout saved by tableId, search over name, description and audience name, default sort `created_at desc`. A row click opens the detail.
  - Row menu shows the allowed actions; DELETE and CANCEL are destructive.
  - Columns: name (description under it); channel (only when several channels are listed); state chip plus DeletedChip; audience (name and list kind).
  - Message columns: reach, sent, delivered, opened % (count under it), clicked %, unsubscribed, skipped, failed.
  - Post columns: followers, out, reached, clicked %, comments, failed.
  - Then: conversions; cost (WhatsApp); ends_at (pop-up, status); scheduled_at; sent_at (finished); created_at; created_by.
- [ ] **AudienceCampaigns**: on a list's page, the non-social campaigns sent to that list (`campaignsTable(list_id)`).
- [ ] **Campaign detail** `/campaigns/<channel>/:id` (`campaignDetail(channel, id)`, polled every 10 s while SENDING):
  - Breadcrumbs.
  - CampaignHeader: back link, channel eyebrow link, state chip, deleted chip, action buttons, description, and facts (audience link, scheduled, started, finished, ends, created by, created).
  - CampaignWarnings: `error`; `hold_reason` APPROVAL (with a link to Approvals for managers); QUIET_HOURS or "held until …"; progress while sending ("N of M sent").
  - Tabs in the URL:
    - **Overview**: the channel's Overview panel, the funnel, the timeline, KPI tiles per channel type, the heatmap, and 7 distribution cards (devices, systems, browsers, cities, countries, platforms, top 5 links).
      - Message funnel: Audience → Reach → Sent → Delivered → Opened → Clicked → Conversions.
      - Post funnel: Followers → Reached → Clicked → Conversions.
      - Message tiles: opens, clicks, replied, unsubscribed, skipped, failed, machine opens, revenue, cost. App tiles: opens, clicks, skipped, failed, revenue. Post tiles: out, link clicks, failed, revenue.
    - **Recipients** (not for social): filter chips with counts (`campaignRecipientsTable(which)`).
      - EMAIL: ALL, SENT, OPENED, NOT_OPENED, CLICKED, NOT_CLICKED, UNSUBSCRIBED, CONVERTED, SKIPPED, FAILED, PENDING.
      - WHATSAPP adds DELIVERED and REPLIED.
      - APP has DELIVERED and DISMISSED and no UNSUBSCRIBED.
      - Columns: name, address (masked, not sortable), type, found-address source, status chip, reason, sent, opened, open count, clicked, click count, channel extras (push devices / dismissed; unsubscribed for email; delivered, replied, unsubscribed and cost for WhatsApp), conversions, revenue. Default sort `sent_at desc`.
      - Toolbar "Save as audience" opens SaveAudienceDialog: name 3–120, default "<campaign>: <filter>". It calls `createAudienceFromCampaign` and creates a FIXED list of CRM leads or IN_APP users, whichever is the majority.
      - Toolbar "Download CSV" (`campaignRecipientsCsv`): everyone matching the filter, RFC 4180, formula injection escaped. Columns: Name, Type, Address, Status, Left out because, Reason, Sent, Delivered, Opened, Opens, Clicked, Clicks, Replied, Unsubscribed, Conversions, Revenue.
      - A row opens RecipientDrawer (`campaignRecipient`): notice, facts, push devices, and the CampaignStory event timeline (up to 500 events; machine events excluded).
    - **Links**: url, kind, clicks, people, last click; a client-side table with search.
    - **Content**: the channel's Content panel.
    - **Audience** (not for social): snapshot facts (name with link, kind, mode, search), lead types, filter chips, excluded lists, skip reasons (SkipReasons).
- [ ] **useCampaignActions**: EDIT and DUPLICATE navigate. Every other action asks in a confirm dialog with its own copy (CANCEL, END and DELETE are destructive), runs the mutation (LAUNCH uses schedule NOW), shows a toast and refreshes.
- [ ] **Person campaign history** (`DP/campaign-history`), for a contact or lead detail page:
  - A summary strip (`userCampaignSummary` / `leadCampaignSummary`) and a channel filter.
  - A paged list of campaigns (`userCampaigns` / `leadCampaigns`); each accordion row shows status and reason.
  - Opening a row loads the story (`userCampaignEvents` / `leadCampaignEvents`); nothing is loaded for someone who was left out.
  - A refused state when the viewer may not see the person.

**Server behaviour**
- [ ] Roles:
  - CAMPAIGN_ROLES = SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER.
  - WhatsApp also allows COMMUNICATIONS_MANAGER.
  - Social also allows MARKETING_EDITOR, whose posts must wait for approval.
  - Settings and approving: SUPER_ADMIN or MARKETING_MANAGER.
  - CRM lists need a CRM audience seat. Lead addresses are masked for seats without contacts-read.
- [ ] Limits (`campaign.limits.ts`): name 3–120; description ≤ 600; excluded lists ≤ 20; picked by hand ≤ 1000; audience name ≥ 3; dashboard window ≤ 366 days. Channel limits are in groups 5–8.
- [ ] Engine tick (`campaignEngine.ts`):
  1. Promote due SCHEDULED campaigns to SENDING.
  2. Prepare: write a row for every person (PENDING, or SKIPPED with a reason). Store `check`. If nobody is reachable, set FAILED with the first reason.
  3. Send a batch. The budget is per_minute × tick length, shared across the channel's campaigns. Each row is claimed as SENDING before the send (no double sends). Rows stuck for more than 10 min become FAILED "Interrupted". Quiet hours set `hold_until` with QUIET_HOURS unless `ignore_quiet`. A channel gate (wallet, provider) can PAUSE with an error.
  4. Finish: SENT if anyone was reached (PARTIAL for social when some posts failed), otherwise FAILED with the first reason.
- [ ] Jobs (`campaignTick.ts`): email, WhatsApp and app engines every 10 s; WhatsApp outcomes every 2 min; WhatsApp delivery reconcile every 5 min; delivery health every 15 min; social on its own tick; conversions every 15 min; orphans hourly (SENDING with no engine for more than 1 h → FAILED).
- [ ] Reach rules (`DS/campaigns/reach/*.ts`):
  - Email: ACCOUNT_INACTIVE, NO_EMAIL, INVALID_EMAIL (lead email verification failed), REMOVED, EXCLUDED (on an excluded list), DUPLICATE (same address), OPTED_OUT (mail preference "marketing"), RECENTLY_MESSAGED (frequency cap, waivable).
  - App: NO_ACCOUNT, DUPLICATE, EXCLUDED, ACCOUNT_INACTIVE, NO_DEVICE. Push counts per device; `without_push`.
  - WhatsApp: see group 6.
- [ ] Waivable reasons (can be forced back in): EXCLUDED, INVALID_EMAIL, NOT_ON_WHATSAPP, NO_NAME, WEEKLY_CAP, RECENTLY_MESSAGED, NO_DEVICE. Removed wins over forced.
- [ ] Conversions (`campaignConversions.ts`): a clicker who later signs up, orders or pays inside `attribution_days` counts once; revenue is the amount. Generalize away from Duncit pods and payments.
- [ ] UTM (`campaignUtm.ts`):
  - source by channel: email, whatsapp, push, app_popup, app_status, or the network name; medium = `campaign`; campaign = slug of the name plus the first 6 characters of the id.
  - Applied only to own domains, and only when `utm_enabled`. Existing tags are kept.
- [ ] Tracking routes (`DS/tracking.router.ts`):
  - `GET /o/:campaignId?k=` open pixel; `GET /c/:campaignId/:index?k=` click redirect; `GET /i/:campaignId/:index` tracked image.
  - `GET /w/:code` WhatsApp per-person short link.
  - `POST /u/:campaignId` one-click List-Unsubscribe; `GET /u/:campaignId` unsubscribe page.
  - A click with no open before it records an open too.
  - `campaignVisitor.ts` classifies machine opens and clicks (kept, never counted).
- [ ] Campaign dashboard (`campaignDashboard.ts`):
  - "Went out" states: SENDING, PAUSED, SENT, PARTIAL, LIVE, ENDED, FAILED.
  - Rates: delivery = delivered/sent; open = opened/delivered; click = clicked/delivered; unsubscribe = unsubscribed/delivered; conversion = conversions/clicked. Post rates are relative to reached.
  - Outputs: by_channel, daily timeline, heatmap, top, upcoming, running, attention, drafts.
- [ ] `createAudienceFromCampaign(id, which, name)` builds a FIXED list from the rows matching the filter.
- [ ] DELETE is allowed only when nothing was sent; a deleted campaign is soft-deleted.

**MCP**
- [ ] Duncit (`DM/catalog/docs/campaigns.docs.ts`):
  - Reads: `marketing_campaigns_table`, `marketing_campaign_detail`, `marketing_campaign_recipients_table`, `marketing_campaign_recipient`, `marketing_campaign_dashboard`, `marketing_campaign_audience_check`, `marketing_campaign_audience_people`, `marketing_user_campaigns`, `marketing_user_campaign_summary`, `marketing_user_campaign_events`, `marketing_lead_campaigns`, `marketing_lead_campaign_summary`, `marketing_lead_campaign_events`.
  - Writes: `marketing_launch_campaign`, `marketing_pause_campaign`, `marketing_resume_campaign`, `marketing_cancel_campaign`, `marketing_end_campaign`, `marketing_retry_campaign`, `marketing_delete_campaign`, `marketing_create_audience_from_campaign`.
  - `campaignRecipientsCsv` is denylisted.
- [ ] dashapp must expose:
  - Reads: `campaigns_list` (channel, state, list_id, deleted_only, q, page), `campaign_get` (detail with stats, check, audience snapshot, links), `campaign_recipients` (which, q, page), `campaign_recipient` (with events), `campaign_dashboard` (from, to, channels), `person_campaigns` / `person_campaign_summary` / `person_campaign_events` (contact or lead id).
  - Writes: `campaign_launch` (when NOW|LATER, at), `campaign_pause`, `campaign_resume`, `campaign_cancel`, `campaign_end`, `campaign_retry`, `campaign_delete`, `campaign_save_as_audience` (which, name).

**dashapp today**
- [ ] `PM/portal.json` module `campaigns`: name, channel (email, social, search-ads, display-ads, whatsapp, sms, push, events, content, other), status (planned, active, paused, completed, failed, cancelled), goal, audience ref, budget, spend, leads, recipients, opens, clicks, unsubscribes, sentAt, startDate, endDate, owner. Plain CRUD; the counters are typed by hand.
- [ ] No campaign engine, recipient rows, events, tracking routes, actions, detail page or campaign dashboard. Sequences (`PM/server/src/sequences.rs`, `api_outreach.rs`) send one-to-one steps, not campaigns.
- Status: **missing**.

**Gaps**
- [ ] Extension-owned collections: `campaigns` (or `writes: "extension"` on the module), `campaign_recipients`, `campaign_events`, `campaign_links`.
- [ ] The state machine with server-enforced actions, and the engine (prepare, claim, budget, quiet hours, gates, finish), with the jobs and intervals above.
- [ ] Reach and skip reasons, waivable reasons, forced and removed people, the audience snapshot at launch.
- [ ] Tracking public routes, machine classification, UTM, conversions.
- [ ] Campaign dashboard (two halves, previous-window change, heatmap, timeline, top / upcoming / running / attention lists).
- [ ] List page with the KPI strip, per-channel columns and row actions; detail page with 5 tabs, funnel, distribution cards, recipients filter chips with counts, CSV, save-as-audience and recipient drawer.
- [ ] Person campaign history on dashapp CRM lead and contact detail pages.
- [ ] All MCP tools above.

**Size**: 48 Duncit files in `D/pages/campaigns/{root,list,detail,dashboard,charts,shared}`, plus 20 in `DP/campaign-history`.

---

## 4. campaign-wizard-audience: campaign wizard framework and audience step

**Routes and sources**
- [ ] `D/pages/campaigns/wizard/CampaignWizard.tsx`, `CampaignWizardPage.tsx`, `DetailsStep.tsx`, `ScheduleFields.tsx`, `MomentField.tsx`, `ReviewStep.tsx`, `schema.ts`, `useCampaignForm.tsx`, `useCampaignLaunch.ts`, `useLeaveGuard.ts`, `useReviewBasics.ts`, `useServerRefusal.ts`, `useSettledQuery.ts`, `useWizardStep.ts`, `field-place.ts`, `launch-copy.ts`.
- [ ] Audience: `D/pages/campaigns/wizard/audience/AudienceStep.tsx`, `AudienceField.tsx`, `ExcludeListsField.tsx`, `DevicesField.tsx`, `UnnamedField.tsx`, `AudienceCheckPanel.tsx`, `CheckAnswer.tsx`, `AppReach.tsx`, `WhatsappReach.tsx`, `audience.ts`, `check-copy.ts`, `option-copy.tsx`, `useAudienceGate.ts`, and `people/AudiencePeopleDrawer.tsx`, `PeopleTable.tsx`, `people-columns.tsx`, `moves.ts`, `people-copy.ts`, `useMovePeople.ts`.
- [ ] Server: `DS/campaigns/campaignCheck.ts`, `campaignAudience.ts`, `campaignAudiencePeople.ts`, `campaignByHand.ts`.

**Screens**
- [ ] CampaignWizardPage has three modes:
  - blank;
  - edit (`/:id/edit`; only DRAFT or SCHEDULED, anything else redirects to the detail page);
  - copy (`?from=`; name "Copy of X", schedule reset to NOW, social posts become new and unbooked).
- [ ] CampaignWizard behaviour:
  - Non-linear MUI Stepper with `?step=`; the next step opens only after the current one checks.
  - Submit jumps to the first incomplete step. Focus moves to the step heading.
  - Leave guard: `beforeunload` plus link interception, with a confirm to discard.
  - Error alert; Back and Next; a secondary "Save draft" on the draft step.
- [ ] `useCampaignForm` builds the standard steps (Audience, Details, channel content, Review). Saving then launching always saves a draft first (the save mutation per channel), then calls `launchCampaign(id, schedule)`, then navigates to the detail page. `useServerRefusal` maps `extensions.field` to the form field and its step.
- [ ] DetailsStep: name (required, 3–120) and description (multiline, ≤ 600).
- [ ] ScheduleFields:
  - Radio NOW / LATER / DRAFT. LATER shows a MomentField (future time, admin's time zone).
  - When quiet hours are on in settings, an info alert ("between 21:00 and 09:00 messages wait") and an `ignore_quiet` switch appear. Social, popup and status have no quiet hours.
- [ ] ReviewStep:
  - Facts: name, description, audience, excluded lists.
  - Estimates: gets it, left out, added by hand, time to send = ceil(reachable / per_minute) minutes.
  - Schedule fields and the channel preview.
  - Final confirm names the number of people (and the cost for WhatsApp).
- [ ] AudienceField:
  - Autocomplete grouped into Ready-made (ALL_USERS, SUBSCRIBERS, depending on the channel), In-app lists, CRM lists (only for CRM seats) and Kept (PEOPLE / NUMBERS, when an existing campaign already holds them).
  - Each option shows its member count and mode (LIVE / FIXED / GROWING). The list reloads when the field opens (`campaignAudienceLists`).
  - A "Create new audience" link opens in a new tab.
- [ ] ExcludeListsField: multi-select, ≤ 20, without the chosen list.
- [ ] DevicesField (app channels): WEB, ANDROID, IOS toggles; at least 1; the default comes from settings `app_devices`.
- [ ] UnnamedField (WhatsApp): "Also send to people with no name on record" (`include_unnamed`).
- [ ] AudienceCheckPanel (`campaignAudienceCheck(input)`):
  - Debounced 400 ms. The sentence "X picked, Y can get it, Z left out", with a progress bar.
  - AppReach: accounts, no account, push per device, without push.
  - WhatsappReach: named, unnamed, fallbacks used, per-variable coverage.
  - FoundReach: reached only because a contact was found, by source.
  - Skip reasons with counts.
  - When anyone is left out, an "I understand N will not get it" checkbox is required.
  - Gate states: CHECKING, FAILED, NOBODY, NOT_AGREED.
  - A "Check again" button, and "See people", which opens the drawer.
- [ ] AudiencePeopleDrawer (`campaignAudiencePeople(part REACHED|LEFT_OUT)`):
  - Tabs "Gets it" and "Left out" with counts; a warning when someone was forced in.
  - PeopleTable: server-paged with selection; columns name, address, type, reason, by hand, action.
  - Moves: REMOVE (from Gets it), RESTORE (a removed person), FORCE (a waivable left-out person; the confirm mentions the WhatsApp charge), UNFORCE.
  - Bulk add or remove; the cap is 1000 by hand.

**Server behaviour**
- [ ] `campaignAudienceCheck` returns `{total, reachable, skips, unnamed, variables[{name,count}], fallbacks, app{accounts, no_account, push_by_device, without_push}, found[{source,count}]}` for the audience input plus channel asks (devices, template params, include_unnamed).
- [ ] `campaignByHand`: person keys are validated; forced people must have a waivable reason; removed wins over forced; at most 1000.
- [ ] The audience snapshot is stored at launch so later list edits do not change what the campaign was sent to.

**MCP**
- [ ] Duncit: `marketing_campaign_audience_check`, `marketing_campaign_audience_people`, plus `marketing_audience_lists(kinds)` for the picker.
- [ ] dashapp must expose: `campaign_audience_check` (read: channel, audience, devices, params) and `campaign_audience_people` (read: part, q, page). By-hand moves go through `campaign_save_*` (`removed_people`, `forced_people`).

**dashapp today**
- [ ] `P/ui/src/kit/Wizard.tsx` (linear, no URL step, no guard). `PM/server/src/api_audiences.rs` `/audiences/preview` counts a definition, but there is no per-channel reachability check.
- Status: **missing**.

**Gaps**
- [ ] Wizard v2 (see shared needs) and the generic `useCampaignForm` steps.
- [ ] The audience check endpoint with skip reasons, by channel.
- [ ] The people drawer with move semantics, and the agree gate.
- [ ] The grouped audience picker with counts and modes, the exclude lists, devices and the unnamed toggle.
- [ ] Review estimates including time to send, and the final confirm.

**Size**: 35 Duncit files.

---

## 5. email-campaigns: email campaigns

**Routes and sources**
- [ ] `/campaigns/email`, `/campaigns/email/new`, `/campaigns/email/:id/edit`, `/campaigns/email/:id`.
- [ ] `D/pages/campaigns/email/EmailWizardPage.tsx`, `EmailContentPanel.tsx`, `email-copy.ts`, `queries.ts`; `content/EmailContentStep.tsx`, `BodyEditor.tsx`, `MjmlBody.tsx`, `DesignBody.tsx`, `EmailPreviewPanel.tsx`, `useEmailPreview.ts`, `VariablesPicker.tsx`, `TrackingNote.tsx`, `SendTestDialog.tsx`; `email-campaign-form/email-campaign.form.tsx`, `email-campaign.types.tsx`, `useEmailReview.ts`; `test-email-form/test-email.form.tsx`, `test-email.types.tsx`.
- [ ] Server: `DS/campaigns/email/email.service.ts`, `email.content.ts`, `email.render.ts`, `email.engine.ts`, `email.tracking.ts`, `DS/campaigns/reach/email.reach.ts`.

**Screens**
- [ ] Wizard steps: Audience (ready-made ALL_USERS and SUBSCRIBERS) → Details → Content → Review. The draft step is Content.
- [ ] Content fields:
  - `subject`: required, 3–180.
  - `preheader`: ≤ 200.
  - `reply_to`: optional, a valid email.
  - Editor toggle CODE / DESIGN / RICH / TEXT. CODE and DESIGN share the MJML body, which must be at least 20 characters and contain `<mjml`. RICH must contain text or an image. TEXT must not be empty. Each editor keeps its own body when toggling.
  - CODE: Monaco with Format, Verify (server errors listed) and AI (MjmlAiButton). DESIGN: grapesjs MJML designer. RICH: rich text input. TEXT: textarea.
  - The default body is a starter MJML.
- [ ] VariablesPicker: `{{name}}` and `{{name|fallback}}`. Chips copy to the clipboard. Variables: first_name, last_name, full_name, city, state.
- [ ] TrackingNote: says links are tracked per person and own-domain links get `utm_source=email&utm_medium=campaign&utm_campaign=…` (or "tags off" when `utm_enabled` is false).
- [ ] Live preview: `previewEmailCampaign` debounced 500 ms → `{subject, html, errors, variables, unknown_variables, size_kb}`; a desktop / mobile (390 px) toggle; unknown variables are warned; size shown in KB.
- [ ] SendTestDialog: addresses one per line, ≤ 10, defaulting to settings `email_test_to`. `sendEmailCampaignTest(input, to)` → count sent; nothing is tracked.
- [ ] Review rows add subject, preheader, reply-to (falls back to the settings `email_reply_to`) and written-as (CODE, DESIGN, RICH or TEXT).
- [ ] Content tab (detail): subject, preheader, reply-to, written-as and the rendered HTML (the stored render once sent; a preview while DRAFT or SCHEDULED).

**Server behaviour**
- [ ] `saveEmailCampaign(input)` is editable while DRAFT or SCHEDULED. Input: `{id?, name, description, audience{kind, list_id, exclude_list_ids, removed, forced}, subject, preheader, reply_to, body_mode MJML|RICH|TEXT, body, ignore_quiet, schedule}`.
- [ ] `launchEmailCampaign` is refused when it would reach nobody (the refusal names the field).
- [ ] `retryEmail`: tries failed rows and rows never reached again. Anyone who got one, opted out or may have got one is not written to again.
- [ ] Content (`email.content.ts`):
  - All three modes become one MJML document with the same header, footer, tracking and unsubscribe.
  - Rich text is cleaned to a tag whitelist with safe URLs (`https?:`, `mailto:`, `tel:` or a merge variable).
  - Plain text becomes paragraphs with links made clickable.
  - The preheader is hidden text.
  - Merge `{{var|fallback}}`: values are HTML-escaped; unknown variables are reported.
- [ ] Engine (`email.engine.ts`):
  - Renders once per campaign and stores it (a tracked-copy cache of 32).
  - Each recipient gets personal links (`/c/:id/:index?k=`), a personal pixel and personal images.
  - `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
  - Each email is logged on the lead's own timeline.
  - The per-minute rate comes from settings `email_per_minute`. The frequency cap `email_cap_count` within `email_cap_days` skips with RECENTLY_MESSAGED.
- [ ] Tracking (`email.tracking.ts`):
  - The first open is stamped once; a click with no open records an open; machine opens and clicks are kept but not counted.
  - `noteUnsubscribed` sets the mail preference "marketing" off and records UNSUBSCRIBED once.
  - A mail app's own unsubscribe button (POST) leaves with no page in between.

**MCP**
- [ ] Duncit: `marketing_save_email_campaign`, `marketing_send_email_campaign_test`, `marketing_preview_email_campaign`, `marketing_email_campaign_variables`.
- [ ] dashapp must expose: `email_campaign_save` (write), `email_campaign_preview` (read: subject, preheader, body_mode, body), `email_campaign_variables` (read), `email_campaign_send_test` (write: to[] ≤ 10).

**dashapp today**
- [ ] Nothing for email campaigns. The communications portal has `templates` and `fragments`, and `PM/server/src/api_preferences.rs` has mail preferences and `/p/{org}/unsubscribe`, both of which can be reused.
- Status: **missing**.

**Gaps**
- [ ] MJML rendering in Rust (call an MJML service or use the `mrml` crate), rich-text sanitizer, text-to-HTML, merge variables with fallbacks.
- [ ] Preview endpoint with errors and size; test send; personal tracking links and pixel; List-Unsubscribe headers.
- [ ] The four editors in the UI, with a variables picker and a desktop / mobile preview.
- [ ] Frequency cap and the reply-to fallback from settings.

**Size**: 20 Duncit files.

---

## 6. whatsapp-campaigns: WhatsApp campaigns (AiSensy)

**Routes and sources**
- [ ] `/campaigns/whatsapp` (`new`, `:id/edit`, `:id`).
- [ ] `D/pages/campaigns/whatsapp/`:
  - `WhatsappWizardPage.tsx`, `WhatsappContentPanel.tsx`, `WhatsappOverview.tsx`, `LeftOutCard.tsx`, `communications.ts` (mounts the Communications console's AiSensy catalogue, forms and preview), `whatsapp-copy.ts`, `queries.ts`.
  - `message/`: `MessageStep.tsx`, `MessageFields.tsx`, `CampaignCard.tsx`, `CampaignField.tsx`, `TemplateFacts.tsx`, `ValuesField.tsx`, `FilledFromField.tsx`, `FallbackField.tsx`, `VariableMenu.tsx`, `ButtonsField.tsx`, `LinksCard.tsx`, `LinkList.tsx`, `MessagePreview.tsx`, `SendTest.tsx`, `SendTestDialog.tsx`, `SubmittedTemplates.tsx`, `AisensyForms.tsx`, `useAisensy.ts`, `variables.ts`, `links.ts`, `coverage.ts`, `picker-options.ts`.
  - `cost/`: `CostCard.tsx`, `CostBreakdown.tsx`, `CostAlerts.tsx`, `WalletAlerts.tsx`, `TestCost.tsx`, `PerDayLabel.tsx`, `cost-copy.ts`, `useMoney.ts`, `useWhatsappCost.ts`.
  - `rates/`: `RatesCard.tsx`, `ObservedRatesCard.tsx`, `ApplyObservedRates.tsx`, `rates-copy.ts`, `roles.ts`, `whatsapp-rates-form/*`.
  - `content/`: `ContentFacts.tsx`, `SyncCard.tsx`.
  - `overview/overview-tiles.ts`, `test-whatsapp-form/*`, `whatsapp-campaign-form/whatsapp-campaign.form.tsx`, `whatsapp-campaign.types.tsx`, `useWhatsappReview.tsx`, `ReviewExtras.tsx`, `RepeatCard.tsx`.
- [ ] Server:
  - `DS/campaigns/whatsapp/whatsapp.service.ts`, `whatsapp.engine.ts`, `whatsapp.store.ts`, `whatsapp.links.ts`, `whatsapp.tracking.ts`, `whatsapp.outcomes.ts`, `whatsapp.rates.ts`, `whatsapp.wallet.ts`, `whatsapp.limit.ts`, `whatsapp.tryout.ts`, `waMessagingLimit.model.ts`, `whatsapp.campaign.schema.ts`, `whatsapp.campaign.resolver.ts`.
  - `DS/campaigns/reach/whatsapp.reach.ts`, `DS/waPricing.model.ts`, `DS/waMarketingCap.ts`, `DS/waCampaign.series.ts`.

**Screens**
- [ ] Wizard: Audience (ready-made ALL_USERS, plus the kept PEOPLE / NUMBERS; UnnamedField) → Details → Message → Review.
  - The Message step checks the message fields. When values name a person's variables, it also requires the audience gate (people missing a variable are agreed to here).
  - The Review step also checks `repeat_every_days` and refuses when `blocked` (the wallet cannot pay, strict mode, NOW).
- [ ] **CampaignCard**:
  - Title, plus a "Read again" button that refetches the AiSensy catalogue.
  - Warning when no API key is set ("the Tech portal holds no key"). AisensySection explains an empty catalogue (not configured, loading, error, none).
  - CampaignField: an Autocomplete of AiSensy campaigns grouped "Ready to send" (LIVE) and "Not ready" (disabled). Each option shows "template · category" and a status chip. Problems: wait (loading), unreadable (AiSensy refused or not configured), gone, not live (status), template not approved (status).
  - TemplateFacts: template name, status chips (campaign is X, template is Y), category, price per message (up to 4 decimals with the currency symbol), language, parameter count.
  - Buttons "Create AiSensy campaign" and "Create template" open the Communications forms (CreateCampaignForm with orphan and bound approved templates; CreateTemplateForm with category MARKETING).
  - SubmittedTemplates: per template submitted from here, REJECTED → error; not approved → info "in review"; APPROVED → success with a "Create campaign" action.
- [ ] **MessageFields**:
  - Info when the template is unknown.
  - MediaField (header media URL and filename; a document header is a link) plus a media picker (image/* or video/* by `header_format`; folder `/campaigns`), shown when `template.needs_media` or the campaign has its own media.
  - ValuesField (`{{1}}…{{n}}` from the template body): per value, "Filled from" select (typed text, or a variable: first_name, last_name, full_name, record_name, city, area, state; each with "N of M have it" coverage), the text box, a variable menu to insert, and per used variable a FallbackField ("What people without a <field> read"; hint "N have none and will read the fallback" / "N will be left out").
  - ButtonsField per CTA button with a URL. If the button opens our own tracked short base (`url_param > 0` and `url` starts with `whatsappTrackedBase`), the box asks for a page URL ("Page for <text>", which must be a public http(s) URL). Otherwise it asks for the value standing in the link (`{{1}}` of the button URL).
  - Limits: value ≤ 1024; link ≤ 2048; media filename ≤ 255.
- [ ] **LinksCard**: every link in the message with how it is tracked (PERSON = who followed and when; BUTTON = AiSensy says who pressed, not which button). The UTM note. The tracked-button pattern `<base>{{1}}` with a copy button and instructions.
- [ ] **MessagePreview** (sticky): TemplateSample with params filled (links shown as the reader's own code), a "Show as somebody with no details" fallbacks switch, and a "links are shortened per person" note.
- [ ] **SendTest / SendTestDialog**:
  - Says a test is a real, paid message, with TestCost: the price for 1 message, with tax, or "free", or "unknown", plus a wallet shortfall warning.
  - Switch "Send as somebody with no name" (only when a fallback exists).
  - Form: name (required, ≤ 120, defaults to the user), country code (dial code regex, default +91), number (required; at least 10 digits with the code; E.164; an Indian number must be a mobile). A pasted number that already starts with its country code is accepted.
  - `sendWhatsappCampaignTest(input{...message, to, as_unnamed})`.
- [ ] **Review extras**:
  - RepeatCard (only for a LIST audience): "Repeat every N days" (0–90; 0 or empty = once).
  - LeftOutCard (skip reasons).
  - **CostCard**: "Refresh wallet" re-reads AiSensy fresh; a "Change rates" link → `/campaigns/settings?selectedtab=whatsapp`.
    - Lines: "N messages × category @ rate" = subtotal; "includes platform fee"; tax %; total.
    - Wallet lines: balance now (checked at), balance after, people per 24 h (limit, or unlimited / not set / unknown).
    - Alerts: price unknown; free; short ("wallet has X, needs Y, missing Z", followed by "cannot start" when strict and NOW, "will pause when it runs out" when strict and LATER, or "some will fail" when not strict); wallet not configured or unreadable; wallet low (≤ `whatsapp_low_wallet`); number quality RED; wallet low after this send; over the daily messaging limit.
  - The MessagePreview again.
- [ ] Review rows: AiSensy campaign, template, category, every value `{{n}}`, every button ("Page for X" or "Value for X"), people with no name (included or left out), media link, repeat (every N days or once). Estimates add unnamed count, per message and total. The final confirm note includes the unnamed note and the cost.
- [ ] **Overview panel** (not for DRAFT; polled every 10 s while SENDING):
  - Spent tiles: spent (sent count), rate per message (category), per click, per conversion, wallet before.
  - While SCHEDULED, SENDING or PAUSED it adds: still to come (pending × rate), wallet now, people per day (tier).
  - The LeftOutCard.
- [ ] **Content panel**:
  - ContentFacts: AiSensy campaign, template, category, media, repeat, people with no name, ignore quiet hours.
  - SentMessage preview (buttons with our page show "own code").
  - Links: saved links while DRAFT or SCHEDULED; sent links (LINK, CTA, TEXT kinds) after.
  - SyncCard (after sending): whether AiSensy reports per message (tracked or untracked), last read, "Read now" (`syncWhatsappCampaign`), and the sync error.

**Server behaviour**
- [ ] `saveWhatsappCampaign(input)`: `{id?, name, description, audience (incl. people[] and numbers[{name, extension, number}] for kept kinds), wa_campaign_name, template_params[], media{url, filename}?, buttons[{index, value, url}], repeat_every_days (LIST only, 0–90), include_unnamed, ignore_quiet, schedule}`. On save the server stores `template_name`, `template_category`, `msg_rate`, `wallet_before`, `series_id`, `tracked`, `synced_at` and `sync_error`.
- [ ] Reach (`whatsapp.reach.ts`): NO_NUMBER, INVALID_NUMBER, NOT_ON_WHATSAPP, NO_NAME (unless `include_unnamed`; unnamed people are filed under their number), MISSING_VARIABLE (a variable would be empty and has no fallback), DUPLICATE (one message per number), DO_NOT_CAMPAIGN (CRM flag), OPTED_OUT (asked to stop), WEEKLY_CAP (marketing messages per number per week across campaigns and automations; `marketing_weekly_cap`, 0 = no limit), EARLIER_RUN (already reached by an earlier run of a repeating series), EXCLUDED, REMOVED.
- [ ] Series (`waCampaign.series.ts`): a repeating campaign on a list creates the next run every N days for whoever is on the list then; each run is a new campaign at that day's rate.
- [ ] Wallet (`whatsapp.wallet.ts`): `{configured, error, balance, currency, checked_at, low, low_at, quality, tier, daily_limit, daily_limit_state UNLIMITED|NOT_SET|UNKNOWN}`, read at most once a minute (`fresh` forces a read).
  - Estimate: `whatsappEstimate(wa_campaign_name, messages)` → `{template_name, category, messages, rate, subtotal, tax_percent, tax, total, currency, wallet, enough, balance_after, over_daily_limit}`.
  - Messaging limit order: Meta live, then the last webhook report, then the AiSensy tier.
- [ ] Rates (`whatsapp.rates.ts`, `waPricing.model.ts`):
  - Typed rates (0–10000 each): `marketing_per_msg`, `utility_per_msg`, `authentication_per_msg`, `service_per_msg`, `platform_fee_per_msg`.
  - `tax_percent` 0–100; `marketing_weekly_cap` 0–50 (whole number); `currency_symbol` 1–4 characters; `source` TYPED or AISENSY; `updated_at`.
  - Observed rates: real bills from AiSensy over the last N days (default 30, 1–90) give per-category `per_message` and sample size. `applyObservedWhatsappRates(days)` sets the rates to what was billed; the fee is already in the bill.
  - Edit seats: SUPER_ADMIN, MARKETING_MANAGER, COMMUNICATIONS_MANAGER.
- [ ] Engine: sends through the AiSensy campaign API. Button and text links are swapped for per-person tracked short links (`/w/:code`). With strict wallet mode (`whatsapp_block_low_wallet`), a NOW launch is refused and a running campaign pauses when the wallet cannot pay. The rate comes from `whatsapp_per_minute`.
- [ ] Outcomes (`whatsapp.outcomes.ts`):
  - Delivered, read, replied, button pressed, failed (not paid), each recorded once.
  - Polled every few minutes on the first day and hourly after; AiSensy receipts posted by webhook are taken too.
  - A STOP reply soon after a message counts as an unsubscribe for that campaign.
  - Figures are matched to the nearest send when one AiSensy campaign was sent twice in a day; clock skew is allowed.
- [ ] Test (`whatsapp.tryout.ts`): one real message to one number; nothing tracked.
- [ ] `syncWhatsappCampaign(id)` reads outcomes now and returns the campaign (with `sync_error`).

**MCP**
- [ ] Duncit (`DM/catalog/docs/campaigns-whatsapp.docs.ts`):
  - Reads: `marketing_whatsapp_wallet`, `marketing_whatsapp_estimate`, `marketing_whatsapp_rates`, `marketing_whatsapp_observed_rates`, `marketing_whatsapp_tracked_base`, plus `communications_wa_campaign_configured` and `communications_wa_campaign_variables`.
  - Writes: `marketing_save_whatsapp_campaign`, `marketing_send_whatsapp_campaign_test`, `marketing_update_whatsapp_rates`, `marketing_apply_observed_whatsapp_rates`, `marketing_sync_whatsapp_campaign`.
- [ ] dashapp must expose:
  - Reads: `whatsapp_catalogue` (provider campaigns and templates with status), `whatsapp_wallet` (fresh), `whatsapp_estimate` (campaign, messages), `whatsapp_rates`, `whatsapp_observed_rates` (days), `whatsapp_variables`.
  - Writes: `whatsapp_campaign_save`, `whatsapp_campaign_send_test` (to, as_unnamed), `whatsapp_rates_update`, `whatsapp_rates_apply_observed` (days), `whatsapp_campaign_sync`.

**dashapp today**
- [ ] `P/portals/integrations/server/src/messaging.rs` has an AiSensy adapter. `PM/server/src/sequences.rs` and `api_outreach.rs` send WhatsApp steps one to one. There is no WhatsApp campaign, template catalogue, wallet, estimate, rates or outcomes.
- Status: **missing**.

**Gaps**
- [ ] Integrations portal: expose AiSensy campaigns and templates, wallet, bills and receipts through a cross-portal API.
- [ ] Marketing: the WhatsApp campaign entity, series, per-person tracked links, wallet gate, rates and observed rates, outcomes polling and webhook intake, the weekly cap, the test send.
- [ ] UI: every component listed above, including the variables-with-fallback editor, cost card and template preview.

**Size**: 58 Duncit files.

---

## 7. app-campaigns: app notification, pop-up and status campaigns

**Routes and sources**
- [ ] `/campaigns/app/notifications`, `/campaigns/app/popups`, `/campaigns/app/status` (each with `new`, `:id/edit`, `:id`).
- [ ] `D/pages/campaigns/app/`:
  - `app-copy.ts`, `app-rules.ts`, `queries.ts`.
  - `wizard/AppWizardPage.tsx`, `useAppForm.tsx`, `useShownForm.tsx`, `useAppReview.tsx`, `app-schema.ts`, `EndCard.tsx`, `TrackingNote.tsx`.
  - `notification/NotificationWizardPage.tsx`, `NotificationContentStep.tsx`, `NotificationContentPanel.tsx`, `NotificationPreview.tsx`, `SendTest.tsx`, `notification-campaign-form/*`.
  - `popup/PopupWizardPage.tsx`, `PopupContentStep.tsx`, `PopupContentPanel.tsx`, `PopupPreview.tsx`, `popup-campaign-form/*`.
  - `status/StatusWizardPage.tsx`, `StatusContentStep.tsx`, `StatusContentPanel.tsx`, `StatusMediaField.tsx`, `StatusPreview.tsx`, `status-campaign-form/*`.
  - `overview/NotificationOverview.tsx`, `ShownOverview.tsx`, `app-tiles.ts`.
  - `parts/ContentPanel.tsx`, `DeviceList.tsx`, `Facts.tsx`, `NoMedia.tsx`, `PhoneFrame.tsx`, `PictureField.tsx`, `ShownFacts.tsx`, `WriteAndLook.tsx`.
- [ ] Server: `DS/campaigns/app/app.service.ts`, `app.engine.ts`, `app.plan.ts`, `app.content.ts`, `app.live.ts`, `app.gate.ts`, `app.viewer.ts`, `app.tracking.ts`, `app.history.ts`, `app.store.ts`, `appCampaign.model.ts`, `appCampaignRecipient.model.ts`, `app.schema.ts`, `app.resolver.ts`, `DS/campaigns/reach/app.reach.ts`.

**Screens**
- [ ] AppWizardPage: a new campaign waits for settings `app_devices` to set its default devices.
- [ ] Steps: Audience (ready-made ALL_USERS; DevicesField, at least 1) → Details → Content → Review.
- [ ] Notification content (WriteAndLook: the form on one side, a sticky preview on the other):
  - `title`: required, 3–120.
  - `body`: required, multiline, 5–1000.
  - `image_url`: uploaded picture only, ≤ 600, PictureField folder `/notifications`.
  - `link_url`: an app path `/…` or a public URL, ≤ 600.
  - TrackingNote (`utm_source=push`).
  - `silent` switch: "only in their notifications, no push".
  - SendTest: "Send to my devices" runs the content check, then `sendAppCampaignTest(input)`, which sends to the caller only and tracks nothing.
- [ ] Notification preview: the push on the selected device (iOS: picture beside the text; Android and web: picture below) and the in-app notifications row.
- [ ] Pop-up content:
  - `image_url`: required, uploaded, ≤ 600, folder `/app-popups`.
  - `cta_label` ≤ 60 and `cta_url` ≤ 500 (an app path or public URL). Both or neither: a label with no link, or a link with no label, is refused.
  - `close_button_enabled` switch, default true.
  - Preview: the pop-up over the app with the close button in its corner.
- [ ] Status content:
  - StatusMediaField: picker folder `/official-status`, portrait; the media type is read off the file (IMAGE or VIDEO); the hint gives the image and video MB caps; required, ≤ 600.
  - `caption` ≤ 300.
  - `link_url`: an `https://` URL or an app path; no spaces; ≤ 600.
  - Preview: a status slide on the home screen (image, or a playable video).
- [ ] EndCard (pop-up and status; on the Review step): radio "After N days (settings `popup_days`)" / "At a moment" (MomentField after the start) / "Until someone ends it". The end must come after the start.
- [ ] Review rows: devices plus the content rows (notification: title, message, link, push or silent; pop-up: button, button link, close button; status: media, caption, link). Pop-up and status have no quiet hours.
- [ ] Overview panel (not for DRAFT):
  - Notification tiles: in their inbox (sent); push delivered and push refused (not shown when silent); LeftOutCard. Polled every 10 s while SENDING.
  - Pop-up and status tiles: shown to; closed (pop-up, `dismissed`); on air until (while LIVE: date, or "until ended"); LeftOutCard.
- [ ] Content panel: Facts / ShownFacts (devices, content rows, ends) plus the preview.
- [ ] Earlier tab: notifications-page and app-popups-page (excluded); STATUS uses `D/pages/status-page` (group 17).

**Server behaviour**
- [ ] `saveAppCampaign(input: AppCampaignInput{id?, channel NOTIFICATION|POPUP|STATUS, name, description, audience, devices[], notification?, popup?, status?, ends_at?, open_ended?, ignore_quiet, schedule})`. Only the channel's own content is stored.
- [ ] Notification engine: an inbox entry for each account; a push to each registered device on the chosen platforms unless silent. `push_delivered` and `push_failed` are per device. Rate: `app_per_minute`. Quiet hours apply.
- [ ] Pop-up and status (`app.live.ts`):
  - Going LIVE flips the state; the next step writes what apps read. When it stops: the picked moment, when ended, or `popup_days` after going live. An open-ended pop-up closes at the maximum date.
  - `endCampaign` switches it off; a job ends whatever has had its time.
- [ ] Live CRM lists are re-read periodically, so new matches (or leads who just got an account) start seeing a live campaign.
- [ ] `app.gate.ts` decides who sees a live pop-up or status (audience, devices, excluded, removed).
- [ ] `recordAppCampaignEvent` (from the apps): VIEWED, CLICKED, DISMISSED (source APP).

**MCP**
- [ ] Duncit: `marketing_save_app_campaign`, `marketing_send_app_campaign_test` (`DM/catalog/docs/campaigns-app.docs.ts`). Lifecycle uses the core action tools.
- [ ] dashapp must expose: `app_campaign_save` (write), `app_campaign_send_test` (write), and a public `app_campaign_event` route (not MCP) for client apps.

**dashapp today**
- [ ] `PM/portal.json` module `notifications`: title, kind (push, in-app, popup), body, image, linkUrl, audience ref, platform (all, ios, android, web), startAt, endAt, ctaLabel, ctaUrl, closeButton, silent, enabled, status (draft, scheduled, live, sent, ended), delivered, failed, campaign ref.
- [ ] `PM/server/src/jobs.rs` `app_messages` makes notifications go live and end. `PM/server/src/api_public.rs` serves `/p/{org}/popups`, `/p/{org}/popups/{id}/image` and `/p/{org}/popups/{id}/seen`.
- Status: **shallow**.

**Gaps**
- [ ] A per-recipient engine (inbox rows, per-device push results), the reach check (NO_ACCOUNT, NO_DEVICE), devices multi-select instead of a single platform, status (stories) as a third kind, the end mode (days / at / open), and the per-campaign wizard with previews.
- [ ] A send-test-to-me endpoint, the app event intake with VIEWED, CLICKED and DISMISSED, the overview tiles, and live-list re-reading for live campaigns.

**Size**: 44 Duncit files.

---

## 8. social-campaigns: social campaigns

**Routes and sources**
- [ ] `/campaigns/social/{instagram|facebook|threads|youtube|linkedin|x}` (with `new`, `:id/edit`, `:id`), and `?deleted=1` on the list.
- [ ] `D/pages/campaigns/social/`:
  - `SocialWizardPage.tsx`, `SocialContentPanel.tsx`, `SocialOverview.tsx`, `SocialNotice.tsx`, `social-copy.ts`, `queries.ts`.
  - `accounts/AccountsStep.tsx`, `AccountChoice.tsx`, `useNetworkAccounts.ts`.
  - `posts/PostsStep.tsx`, `PostCard.tsx`, `PostSummary.tsx`, `PostDialog.tsx`, `post-values.ts`, `post-sources.ts`, `post-list.ts`, `usePostList.ts`, `sources/IdeaDialog.tsx`, `ReelDialog.tsx`, `SourceDialog.tsx`, `useMakePost.ts` (PodDialog is excluded).
  - `campaign-post-form/*`, `social-campaign-form/social-campaign.form.tsx`, `social-campaign.types.tsx`, `outcome.ts`, `useSocialLaunch.ts`, `useSocialReview.ts`.
  - `review/ApprovalCard.tsx`, `ReviewPosts.tsx`.
  - `deleted/DeletedChip.tsx`, `DeletedPosts.tsx`.
  - `notice/FixList.tsx`, `fixes.ts`, `useNetwork.ts`.
  - `overview/AccountsTable.tsx`, `GapList.tsx`, `LinksCard.tsx`, `PostsTable.tsx`, `ReadCard.tsx`, `SentimentCard.tsx`, `TrendCards.tsx`, `figure-columns.tsx`, `figures.ts`, `useFigureFormat.ts`, `useIsAhead.ts`, `useSocialInsights.ts`.
- [ ] Server: `DS/campaigns/social/social.service.ts`, `social.input.ts`, `social.posts.ts`, `social.state.ts`, `social.store.ts`, `social.tick.ts`, `social.refresh.ts`, `social.reader.ts`, `social.record.ts`, `social.report.ts`, `social.figures.ts`, `social.links.ts`, `social.clicks.ts`, `social.presence.ts`, `social.networks.ts`, `socialCampaign.model.ts`, `socialPostInsight.model.ts`, `insights/*`, `social.schema.ts`, `social.resolver.ts`.

**Screens**
- [ ] Wizard steps: Accounts → Details → Posts → Review. Submit label and icon follow the outcome. A "Save draft" secondary button on the Posts step needs only a valid name, description and goal.
- [ ] AccountsStep:
  - The network's connected accounts as checkboxes: avatar, name, handle, followers, status chip.
  - An account that is not CONNECTED cannot be picked; it says "sync failed" or "expired" with a link to Social accounts (new tab).
  - Accounts that disappeared get a "Take out" action.
  - Empty state with "Open social accounts". A "Check again" reload.
  - `account_ids` 1–20, all usable.
  - Goal (≤ 200; "what it should bring in").
- [ ] PostsStep:
  - Info: "every link becomes a tracked link".
  - Buttons: Create post; From an idea (IdeaDialog → `postFromIdea`, `idea_id`); From a reel (ReelDialog → `reelProjects` / `reelProject`; the reel's caption and hashtags for the network; post type REEL where supported; `reel_project_id`).
  - Up to 30 posts. A live status line; an empty state.
  - PostCard: edit, duplicate (a new post that goes out with the campaign), move earlier or later (keyboard-accessible buttons), remove.
  - PostSummary: cover thumbnail; "Post N"; Ready / Not ready chip; media count; post type; links count; when ("goes out at …" or "with the campaign"); text clamped to 4 lines; PlatformChecks (text length, media count, collaborator count per network); a lacks list (composer schema problems, plus "add the reel's video").
  - PostDialog: the composer's own form for one network (text, media, post_type FEED / REEL / STORY per network, first_comment, collaborators, `scheduled_at` own time or with the campaign).
- [ ] Review:
  - Rows: accounts, goal, posts count, links count.
  - ScheduleFields with no quiet hours.
  - ApprovalCard: "Needs approval" switch. For a seat that may not publish alone (editor) it is always on and disabled, with an explanation.
  - ReviewPosts: each post summarised.
- [ ] Outcome (`outcome.ts`): DRAFT; APPROVAL (needs approval); NOW (NOW and at least one post has no own time); BOOKED (otherwise; the first time is the earliest post or campaign time).
  - Confirm copy per outcome: "Send N posts for approval?", "Publish N posts now on <accounts>?", "Book N posts from <time>?".
  - Done toast per outcome.
  - A refusal can carry `extensions.campaign_id` (the campaign is saved anyway) and `field` (mapped to the step).
- [ ] Notice / FixList (on the list and the detail page): per network, what to put right (`socialCampaignNetworks` → missing fixes with gap, why and accounts). Each fix links to its place: ACCOUNTS (RECONNECT, NO_ACCOUNT, DISCONNECTED), GUIDE (MISSING_PERMISSION, API_NOT_ENABLED, ACCESS_LEVEL) or KEYS (NOT_CONFIGURED, API_VERSION → Integrations tab of the network's category).
- [ ] Overview (`socialCampaignInsights(channel, id)`):
  - ReadCard: "what <network> says"; last read and next read; "Read now" (`refreshSocialCampaignInsights`), limited to once a minute, with the network's own RATE_LIMITED reason shown.
  - Figure tiles: VIEWS, REACH, ENGAGEMENT, LIKES, COMMENTS, SHARES, SAVES, LINK_CLICKS, POST_CLICKS, PROFILE_VISITS, FOLLOWS, VIDEO_VIEWS, WATCH_TIME_S, AVG_WATCH_S, plus engagement rate. "Partly" when read from only some posts.
  - GapList: why a figure is missing (a missing figure is never a zero). Gaps: NOT_SUPPORTED, MISSING_PERMISSION, RECONNECT, DISCONNECTED, NO_ACCOUNT, NOT_CONFIGURED, API_NOT_ENABLED, API_VERSION, ACCESS_LEVEL, TOO_OLD, NOT_ENOUGH_DATA, NOT_YET, RATE_LIMITED, POST_NOT_FOUND, NO_POST_ID, UNAVAILABLE.
  - TrendCards: charts for seen (views and reach), did (engagement, likes, comments, shares, saves, clicks) and followers, plus a day-by-day table (day, every metric, visitors, followers).
  - LinksCard: tiles for link clicks, people, conversions and revenue. A table: url, short URL, clicks, people, signups, checkouts, payments, revenue, last click. Generalize Duncit's pod views and bookings.
  - SentimentCard: positive, neutral and negative comments, plus flagged and pending counts.
  - PostsTable: post (permalink), account, published, presence (up / gone chip / dash), engagement rate, and figure columns (main ones shown, the rest in the column menu).
  - AccountsTable: account, status (or "no longer connected"), followers, followers at launch, gained, and figure columns.
  - DeletedPosts alert: posts taken down on the network ("between last seen and found gone"), with a "Got it" button (`acknowledgeSocialCampaignDeletions`).
- [ ] Content panel: per post, where it is out and why not (per account target status), everything it shows, the first comment and the goal. Failed targets can be retried (core RETRY).

**Server behaviour**
- [ ] `saveSocialCampaign(input{id?, channel, name, description, goal, account_ids, posts[{id?, text, media[], post_type, first_comment, collaborators[], scheduled_at|null, idea_id?, reel_project_id?}], needs_approval, schedule})`.
  - Saves, then publishes, books, sends for approval or keeps, in one request.
  - The plan keeps post order and each post's own time. A post follows the campaign time unless it has its own.
  - Posts live in the publishing scheduled-posts collection with a campaign link, so the calendar shows them.
  - An editor's campaign always needs approval: a run in AWAITING_APPROVAL holds the campaign with `hold_reason` APPROVAL.
- [ ] State (`social.state.ts`): SENDING while posts are going out; SENT when all are published; PARTIAL when some targets failed; FAILED when none went out.
- [ ] Insights (`social.tick.ts`, `social.refresh.ts`, `social.reader.ts`):
  - Read every `social_sync_hours` for `social_insight_days` after publish; manual refresh at most once a minute.
  - Followers at launch are snapshotted.
  - Presence check: last seen and deleted_at. A deletion raises POST_DELETED and the sidebar badge until acknowledged (per campaign, or per channel via `acknowledgeSocialChannelDeletions`).
- [ ] Links (`social.links.ts`, `social.clicks.ts`): each distinct link in the posts becomes a tracked short link of the campaign; clicks are attributed.
- [ ] `socialCampaignDeletedPosts` drives the nav badges.

**MCP**
- [ ] Duncit (`DM/catalog/docs/campaigns-social.docs.ts`):
  - Reads: `marketing_social_campaign_networks`, `marketing_social_campaign_insights`, `marketing_social_campaign_deleted_posts`.
  - Writes: `marketing_save_social_campaign`, `marketing_refresh_social_campaign_insights`, `marketing_acknowledge_social_campaign_deletions`, `marketing_acknowledge_social_channel_deletions`.
- [ ] dashapp must expose:
  - Reads: `social_campaign_networks` (fixes), `social_campaign_insights`, `social_campaign_deleted_posts`.
  - Writes: `social_campaign_save`, `social_campaign_refresh_insights`, `social_campaign_ack_deletions` (id or channel).

**dashapp today**
- [ ] `PM/portal.json` modules `posts` (one network, one account, campaign ref, status draft / pending-approval / scheduled / queued / published / failed, likes, comments, shares, views), `channels` (accounts with followers, token, sync), `approvals`, and the Calendar page. Routes: `posts/{id}/submit`, `approvals/{id}/decide`, `calendar`. Jobs: `publish_due`, `snapshot_followers`.
- Status: **shallow**.

**Gaps**
- [ ] A social campaign entity grouping 1–30 ordered posts across 1–20 accounts of one network, with a goal and per-post own times.
- [ ] Sources from ideas and reels; the outcome-based launch (draft, approval, now, booked) with the editor's forced approval.
- [ ] Network fix notices; the insights reader with figures and gaps, trend, links with conversions, sentiment, presence and deletion tracking, and acknowledgements; nav badges.

**Size**: 50 Duncit files (49 in scope once PodDialog is excluded).

---

## 9. campaign-settings: campaign settings

**Routes and sources**
- [ ] `/campaigns/settings` with `?selectedtab=general|email|whatsapp|app|social`.
- [ ] `D/pages/campaigns/settings/CampaignSettingsPage.tsx`, `WhatsappRatesPanel.tsx`, `settings-copy.ts`, `queries.ts`, `campaign-settings-form/campaign-settings.form.tsx`, `campaign-settings.types.tsx`, `fields.tsx`. Also uses `whatsapp/rates/*` and AisensyWalletCard.
- [ ] Server: `DS/campaigns/campaignSettings.model.ts`, `campaignSettings.service.ts`.

**Screens**
- [ ] PageHeader. A read-only info alert for seats that cannot edit. URL tabs General, Email, WhatsApp, App, Social. Each tab is its own form that saves only its fields (`toSettingsInput(values, section)`); Save is disabled until something changes.
- [ ] General:

| Field | Type | Default | Range |
| --- | --- | --- | --- |
| quiet_enabled | switch | false | — |
| quiet_from | HH:mm | 21:00 | — |
| quiet_to | HH:mm | 09:00 | — |
| attribution_days | integer | 7 | 1–90 |
| utm_enabled | switch | true | — |

- [ ] Email:

| Field | Type | Default | Range |
| --- | --- | --- | --- |
| email_per_minute | integer | 120 | 1–1000 |
| email_reply_to | email or empty | '' | — |
| email_cap_count | integer | 0 | 0–50 (0 = no cap) |
| email_cap_days | integer | 7 | 1–90 |
| email_test_to | one address per line | [] | ≤ 10 valid |

- [ ] WhatsApp:

| Field | Type | Default | Range |
| --- | --- | --- | --- |
| whatsapp_per_minute | integer | 60 | 1–600 |
| whatsapp_low_wallet | decimal | 500 | 0–10,000,000 |
| whatsapp_block_low_wallet | switch | true | — |

  Below the form, WhatsappRatesPanel shows: the AiSensy wallet card; RatesCard (the form from group 6 with a live example "1,000 marketing messages cost ₹X" = (marketing + fee) × 1000 × (1 + tax/100); read-only for seats outside the rate seats); ObservedRatesCard (per-category billed rate from AiSensy bills, with ApplyObservedRates, whose confirm lists "Marketing becomes ₹x" per category).
- [ ] App:

| Field | Type | Default | Range |
| --- | --- | --- | --- |
| app_per_minute | integer | 3000 | 1–100,000 |
| popup_days | integer | 7 | 1–365 |
| app_devices | DevicesField | all | at least 1 |

- [ ] Social:

| Field | Type | Default | Range |
| --- | --- | --- | --- |
| social_sync_hours | integer | 6 | 1–168 |
| social_insight_days | integer | 60 | 1–365 |

**Server behaviour**
- [ ] One settings document; defaults as above; ranges validated by the server; cached for 15 s. `quietUntil` handles overnight windows. Edit seats: SUPER_ADMIN, MARKETING_MANAGER. Everyone with campaign access may read.

**MCP**
- [ ] Duncit: `marketing_campaign_settings`, `marketing_update_campaign_settings`.
- [ ] dashapp must expose: `campaign_settings_get` (read) and `campaign_settings_update` (write: partial; ranges enforced).

**dashapp today**
- [ ] Sequences carry their own `quietStart`, `quietEnd`, `utcOffsetMinutes` and `dailyLimit`. There are no org-wide campaign settings.
- Status: **missing**.

**Gaps**
- [ ] A settings singleton with every field above, a tabbed page, per-tab save, seat gating, and the WhatsApp rates panel.

**Size**: 8 Duncit files.

---

## 10. activity-runs: Activity (the run log)

**Routes and sources**
- [ ] `/activity` with `?status=`, `?workflow=` and `?mine=1` pins.
- [ ] `D/pages/activity-page/ActivityPage.tsx`, `RunsBoard.tsx`, `RunsTable.tsx`, `RunsLegend.tsx`, `RunsGuide.tsx`, `RunDrawer.tsx`, `RunSummary.tsx`, `RunSummaryCards.tsx`, `RunApproval.tsx`, `RunActions.tsx`, `RunSteps.tsx`, `RunApiLog.tsx`, `RunStatusChip.tsx`, `runColumns.tsx`, `runFilters.ts`, `runFormat.ts`, `useRunActions.ts`, `copy.ts`, `queries.ts`.
- [ ] Server: `DS/runs/marketingRun.model.ts`, `marketingRun.service.ts`, `marketingRun.schema.ts`, `marketingRun.resolver.ts`.

**Entity: MarketingRun**
- [ ] `workflow`: SOCIAL_PUBLISH, SOCIAL_SYNC, SOCIAL_HEALTH, INBOX_REPLY, REEL, LEAD_SEARCH, LEAD_IMPORT, OUTREACH, AGENT, ORCHESTRATOR, CAMPAIGN, POD_PROMO (Duncit; drop), COMPETITOR, OTHER.
- [ ] `trigger`: USER, SCHEDULE, WEBHOOK, AGENT, SYSTEM. `actor{kind USER|AGENT|SYSTEM, id, name, email}`.
- [ ] `status`: PENDING, RUNNING, AWAITING_APPROVAL, COMPLETED, PARTIAL, FAILED, CANCELLED.
- [ ] `name`, `started_at`, `finished_at`, `created_at`, `retries`, `error` (≤ 1000), `parent_run_id`, `cancel_requested`, `can_retry`.
- [ ] `approval{required, requested_at, decision APPROVED|REJECTED|CHANGES_REQUESTED, decided_by, decided_by_name, decided_at, note}`.
- [ ] `cost{tokens_in, tokens_out, amount, currency}`.
- [ ] `steps[{key, label, status PENDING|RUNNING|OK|FAILED|SKIPPED|WAITING, tool, input_summary, output_summary (≤ 500), error, started_at, finished_at, ms}]`.
- [ ] `api_log[{at, service, method, url, status, ms, summary}]` (never tokens or full bodies).
- [ ] `links{account_id, campaign_id, lead_id, post_id}`.

**Screens**
- [ ] ActivityPage: PageHeader; RunsGuide (a dismissible intro with summary and 3 steps, plus a spotlight tour over the anchors `runs-table`, `runs-status` and `runs-details`); RunsBoard with pins from the URL. Pinning "mine" waits until the user id is known.
- [ ] RunsLegend: status chips with their colours, and "click a row or the eye to see details".
- [ ] RunsTable (`marketingRunsTable(query)`, server-paged, layout id per page):
  - Columns: name (no sort or filter); workflow (enum filter, sortable); status (enum, chip, sortable); actor (`actor_kind` enum filter; name or kind label); trigger (enum filter); started (date); finished (date, sortable); duration ("850 ms", "12s", "3m 20s", "1h 5m"); created (hidden; the paging key); actions (eye button).
  - A row click opens the drawer.
- [ ] RunDrawer (`marketingRun(id)`, cache-and-network):
  - Title and status chip; close.
  - RunSummary: error alert; "cancel requested" info while open; workflow, trigger, actor (and email), started (or "not started"), finished, duration, retries (if > 0), parent run (monospace), cost line (tokens in and out, and amount with currency when > 0).
  - RunApproval (only when required): requested, decision chip or "pending", decided by, decided at, note.
  - RunActions:
    - Retry, when `can_retry`.
    - Cancel, when open; asks to confirm; stops at once if not running, otherwise after the current step.
    - Decide, when AWAITING_APPROVAL and the seat is a manager: Approve, or Reject / Request changes with a required note ("Say why"); the note is what the requester reads.
    - Each action shows a toast and refreshes both the drawer and the grid.
  - RunSteps: an ordered list of steps with status chip, label, duration, tool (monospace), input and output summaries, error.
  - RunApiLog: a table of calls (at, service, method, URL, status, ms, summary).

**Server behaviour**
- [ ] `withRun(input, body)`: start (PENDING, or AWAITING_APPROVAL when approval is needed), then `beginRun` (RUNNING). Steps are recorded with `recordStep` (replacing the same key), and `logApi` and `addCost` are available. The final status comes from the steps (COMPLETED, PARTIAL when some failed, FAILED when the body threw). The thrown error is recorded and rethrown.
- [ ] `registerRunHandlers(workflow, {onDecision, retry})` and `addRunDecisionListener`. Without a retry handler, `can_retry` is false.
- [ ] `decideRun`: only from AWAITING_APPROVAL; a note is required unless APPROVED. APPROVED → PENDING and the workflow continues in the background; otherwise CANCELLED with `finished_at`.
- [ ] `cancelRun`: only for open runs. Not running → CANCELLED at once; running → `cancel_requested`, checked at the next step.
- [ ] `retryRun`: only FAILED or PARTIAL with a handler → PENDING, `retries` + 1, error cleared.
- [ ] Table config: search over name, error and actor name; sort by created_at, finished_at, status, workflow; filters workflow, status, trigger, actor_id, actor_kind, account_id, campaign_id, lead_id, post_id, parent_run_id, created_at; default `created_at desc`.
- [ ] Seats: READ = SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR, MARKETING_READER. ACT (decide, cancel, retry) = SUPER_ADMIN, MARKETING_MANAGER.
- [ ] `marketingRunSummary`: awaiting_approval, running, failed_7d (FAILED or PARTIAL in the last 7 days), mine_open (the caller's PENDING, RUNNING or AWAITING_APPROVAL runs).
- [ ] Nothing is ever deleted: the run log is the audit trail.

**MCP**
- [ ] Duncit: `marketing_marketing_runs_table`, `marketing_marketing_run`, `marketing_marketing_run_summary`, `marketing_decide_marketing_run`, `marketing_cancel_marketing_run`, `marketing_retry_marketing_run`.
- [ ] dashapp must expose:
  - Reads: `runs_list` (status, workflow, trigger, actor_id, campaign_id, q, page), `run_get` (steps, api_log, cost, approval), `runs_summary`.
  - Writes: `run_decide` (decision, note), `run_cancel`, `run_retry`.

**dashapp today**
- [ ] `PM/server/src/common.rs` `log_run(workflow, name, trigger, started, steps[{label, ok, detail}])`, with status completed, failed or partial only. `PM/server/src/api_insights.rs` `GET /o/{org}/runs?status&workflow&page` (50 a page, counts by status). `PM/web/src/Activity.tsx` lists the runs.
- Status: **shallow**.

**Gaps**
- [ ] The full run model (actor, trigger, PENDING / RUNNING / AWAITING_APPROVAL / CANCELLED, approval, cost, api_log, step status and tool, input and output, ms, parent).
- [ ] decide, cancel and retry with handlers; summary counts; the drawer; the legend and tour; table column filters; URL pins (`?mine=1`, `?status`, `?workflow`).

**Size**: 20 Duncit files.

---

## 11. approvals: Approvals page

**Routes and sources**
- [ ] `/approvals` (managers only in the nav). `D/pages/approvals-page/ApprovalsPage.tsx`, `index.tsx`.

**Screens**
- [ ] PageHeader; RunsGuide (id `marketing.approvals`; tour over the table, status and details anchors).
- [ ] RunSummaryCards: Awaiting (`awaiting_approval`), Running (`running`), Failed this week (`failed_7d` → `/activity?status=FAILED`).
- [ ] An "Ads have their own review queue" card with a link to `/ads-approvals` (ads belong to another agent).
- [ ] RunsBoard with `tableId="marketing-approvals"` pinned to `status = AWAITING_APPROVAL`, and an empty text. Deciding happens in the run drawer (group 10).

**Server behaviour**: as in group 10 (`decideMarketingRun`). Social campaigns needing approval and editor posts create AWAITING_APPROVAL runs whose decision continues the publish (`hold_reason` APPROVAL is cleared).

**MCP**: as in group 10 (`run_decide`, plus `runs_list` with status=AWAITING_APPROVAL).

**dashapp today**
- [ ] `PM/portal.json` module `approvals` (kind post, campaign, content, banner, coupon or other; status pending, approved, changes-requested or rejected; reviewer; decidedBy). `PM/web/src/Approvals.tsx`; routes `approvals/summary` and `approvals/{id}/decide`. A record-based queue, not run-based.
- Status: **shallow**.

**Gaps**
- [ ] Either back approvals with runs (preferred, matching Duncit), or link approval records to runs and campaigns so deciding continues the held campaign or post.
- [ ] Summary cards with links, the guide and tour, and the drawer view of what is being approved (steps and inputs).

**Size**: 2 Duncit files.

---

## 12. my-tasks: My tasks page

**Routes and sources**
- [ ] `/tasks`. `D/pages/tasks-page/TasksPage.tsx`, `index.tsx`.

**Screens**
- [ ] PageHeader; RunsGuide (id `marketing.tasks`).
- [ ] RunSummaryCards: Approvals waiting (→ `/approvals`), My open runs (`mine_open` → `/activity?mine=1`), Failed this week (→ `/activity?status=FAILED`).
- [ ] RunsBoard with `tableId="marketing-tasks"` pinned to `actor_id = me` and status in PENDING, RUNNING or AWAITING_APPROVAL. A progress bar shows until the user id is known.

**MCP**: `runs_list` (actor_id = caller, open) and `runs_summary`.

**dashapp today**
- [ ] `PM/portal.json` module `tasks` (outreach to-dos: todo, email, whatsapp or dm; assignee; due; contact; enrollment) with `tasks/{id}/complete`. That is a different concept (sequence tasks). There is no "my open runs" view.
- Status: **shallow**.

**Gaps**
- [ ] A "my tasks" page combining runs started by me that are still open, approvals waiting on me, and failed runs this week. Optionally merge in my assigned outreach tasks as a second card.

**Size**: 2 Duncit files.

---

## 13. audiences-hub: Audiences hub

**Routes and sources**
- [ ] `/audience` (hub). `D/pages/audiences-page/index.tsx`, `AudienceKindCard.tsx`, `mode.ts`, `paths.ts`, `queries.ts`. Server: `DS/audienceList.model.ts`, `audienceList.service.ts`, `audienceList.access.ts`, `audienceList.scheduler.ts`, `audienceMember.model.ts`, `audienceMember.service.ts`.

**Screens**
- [ ] PageHeader. Two AudienceKindCards:
  - In-app users: icon, title, text, a count chip ("1 list" / "N lists" via `audienceListsTable(kind: IN_APP, page_size 1).total`), "View lists" → `/audience/in-app`, "Create list" → `/audience/in-app/new`.
  - CRM leads: shown only for CRM audience seats (SUPER_ADMIN, MARKETING_MANAGER, CRM_MANAGER), otherwise an info alert. "View lists" → `/audience/crm`, "Create list" → `/audience/crm/new`.
- [ ] Modes (`mode.ts`), in the order the form offers them:
  - LIVE: members re-evaluated on every read.
  - FIXED: a snapshot at save; "Fixed on <date>".
  - GROWING: keeps everyone who ever matched; "New matches last added <date>".
- [ ] `/audience/crm` reuses the AudienceListsPage of the target-audience folder with `kind=CRM` (another agent's list page; the CRM list detail is in group 14).

**Server behaviour**
- [ ] An audience list stores criteria, not members (LIVE); FIXED and GROWING store member refs.
- [ ] `audienceList.scheduler.ts`: hourly (first run after 3 min): grow GROWING lists with new matches (someone who matches for only one day is still caught), and run the contact mapping for every list so "new contacts found" is known before anyone opens it.
- [ ] `audienceListOwners`: everyone who can open the portal (readable by SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER). The owner is stored as id plus name.

**MCP**
- [ ] Duncit: `marketing_audience_lists_table(kind)`, `marketing_audience_list`, `marketing_audience_lists(kinds)`, `marketing_audience_list_owners`.
- [ ] dashapp must expose: `audiences_list` (kind, q, page), `audience_get` (with counts), `audience_owners`, plus generic create, update and delete through record tools, or `audience_save` (write) when the extension owns the writes.

**dashapp today**
- [ ] `PM/portal.json` module `audiences` (kind segment, crm or list; mode live, fixed or growing; match; rules; search; owner; memberCount; syncedAt). `PM/web/src/Audiences.tsx`. Routes `audiences/preview`, `{id}/members` (GET, POST), `{id}/candidates`, `{id}/refresh`, `{id}/duplicate`. Job `refresh_audiences` hourly.
- Status: **shallow** (close for in-app lists; the hub with per-kind cards and seat gating is missing).

**Gaps**
- [ ] A hub page with per-kind cards, counts and seat gating.
- [ ] An owner picker sourced from portal members.
- [ ] "Fixed on" and "New matches last added" texts.
- [ ] Contact mapping in the hourly job (group 15).

**Size**: 5 Duncit files.

---

## 14. crm-audience-builder: CRM audience builder and CRM list detail

**Routes and sources**
- [ ] `/audience/crm/new` → `D/pages/crm-audience-page/CreateCrmAudiencePage.tsx`; the CRM half of `/audience/:listId` → `CrmListDetail.tsx`.
- [ ] `D/pages/crm-audience-page/AudiencePreview.tsx`, `CountsPanel.tsx`, `LeadTable.tsx`, `lead-columns.tsx`, `MemberBulkBar.tsx`, `RemovableMembers.tsx`, `field-labels.ts`, `labels.ts`, `queries.ts`, `rule-summary.ts`, `types.ts`; `crm-audience-form/crm-audience.form.tsx`, `crm-audience.types.tsx`, `GroupCard.tsx`, `RuleRow.tsx`, `RuleValue.tsx`, `MatchSelect.tsx`, `LeadTypesField.tsx`, `SearchField.tsx`, `rule-problem.ts`, `index.tsx`.
- [ ] Server: `DS/crmAudience/crmAudience.service.ts`, `crmAudience.fields.ts`, `crmAudience.compile.ts`, `crmAudience.conditions.ts`, `crmAudience.query.ts`, `crmAudience.validate.ts`, `crmAudience.plain.ts`, `crmAudience.lookups.ts`, `crmAudience.custom.ts`, `crmAudience.source.ts`, `crmAudience.contact.ts`, `crmAudience.removal.ts`, `crmAudience.access.ts`, `crmAudience.schema.ts`, `crmAudience.resolver.ts` (`crmAudience.wa.ts` is OpenWA: excluded).

**Screens**
- [ ] CreateCrmAudiencePage: BackHeader (a dirty form asks before leaving: "Leave without saving?" / "Discard filters") and a 2-step Stepper.
  - Step 1 "Choose leads" stays mounted when going to step 2 and back. It holds CrmAudienceForm and AudiencePreview. Next is disabled until the fields have loaded.
  - Step 2 "Name it": AudienceListForm (shared with target-audience): name, description, owner (defaults to me), mode LIVE / FIXED / GROWING. Back and Save. Save calls `createCrmAudienceList(input{name, description, owner, owner_user_id, mode, definition})`, then shows a toast and goes to `/audience/crm`.
- [ ] CrmAudienceForm:
  - LeadTypesField: multi-select of lead types (at least 1; default the first type). Generalize to dashapp CRM lead types or pipelines.
  - SearchField: ≤ 200 characters.
  - MatchSelect for groups (ALL or ANY), shown when there are 2 or more groups. "No filters: everyone of these types" when there are none.
  - GroupCard (≤ 10): its own ALL / ANY, RuleRows (≤ 20), add rule, remove group.
  - RuleRow: field select (grouped by `group`; only fields valid for the chosen lead types), op select (the field's `ops`), RuleValue.
- [ ] RuleValue by op and kind:
  - `in`, `not_in` → multi-select of options (filtered by lead type).
  - `contains`, `not_contains` → text.
  - `gte`, `lte` → number.
  - `last_days`, `not_last_days`, `next_days` → whole days 1–3650.
  - `between` → two numbers (low ≤ high) or two dates (yyyy-MM-dd, low ≤ high).
  - `near` → city, area and radius 0.5–50 km.
  - `is_true`, `is_false`, `today`, `overdue`, `set`, `not_set`, `ever`, `never` → no value.
  
  Problems (`rule-problem.ts`): field, op, values, text, number, numbers, dates, days, near, each with its own message.
- [ ] AudiencePreview: debounced 500 ms. Only a valid definition is asked for; otherwise "finish the filters to see who matches". CountsPanel and a LeadTable of the preview.
- [ ] CountsPanel: total, by type (chips), with email, with WhatsApp, unique emails.
- [ ] LeadTable (`crmAudiencePreviewTable` / `crmAudienceMembersTable`):
  - tableId `marketing-crm-audience-leads`; default sort `created_at desc`; a masked-contacts note for seats without contacts-read.
  - Columns: lead (name, with area and city under it); type (enum); status (stage name); priority; quality score; email (masked); phone (masked); found contacts (members only); source; assigned to; last activity; created.
- [ ] CrmListDetail:
  - AudienceListHeader with chips: lead types, "searched for …", "no filters: everyone", and each group summary in words ("City is any of Pune, Mumbai and …", joined "or" / "and").
  - CountsPanel (`crmAudienceCounts(list_id)`).
  - ContactMapPanel (group 15).
  - FIXED: an info note ("a fixed list keeps who was saved") and a read-only table. LIVE / GROWING: RemovableMembers.
- [ ] RemovableMembers:
  - MemberBulkBar: status ("N selected", "rows a–b selected" or "none selected"); "Select all N" (all matching the search and filters); "Select rows…" (a row-range dialog); Clear; and a destructive "Remove from list".
  - The confirm ("Remove N leads?") explains that the leads stay in the CRM. Then `removeCrmAudienceMembers(list_id, selection{members[{lead_type,id}] | all_matching+query | query+row_from+row_to}, expected)`, a toast, and all active queries are refetched.

**Server behaviour**
- [ ] `crmAudienceFields`: each field is `{key, group, kind BOOLEAN|ENUM|TEXT|NUMBER|DATE|ACTIVITY|FOLLOW_UP|NEAR, ops[], lead_types[], label (custom fields), options[{value,label,lead_types}]}`.
  - Options are the values really stored, merged across types. Assignees are the current owners; quality classes come from the score model; stages are each lead type's configured stages.
  - Generic keys to port: has_email, has_mobile, has_whatsapp, has_instagram, has_facebook, has_youtube, has_linkedin, has_website, email_quality, email_opted_out, whatsapp_opted_out, lead_status, priority, lead_source, assigned_to, tags, city, area, near, super_category, category, sub_category, quality_score, quality_classification, quality_qualification, quality_verification, last_activity, last_call, last_email, last_note, last_inbound, follow_up, created_at, updated_at, is_member, member_platform, member_last_active, campaign_email, campaign_whatsapp, campaign_opened, campaign_clicked, is_duplicate, plus CRM custom fields.
- [ ] `crmAudience.validate.ts` holds the same rules as the client (≤ 10 groups, ≤ 20 rules, search ≤ 200, op valid for the field, values valid). `compile` turns a definition into a per-type query; `near` does a geo radius.
- [ ] `crmAudiencePreview(definition)` returns counts. `crmAudiencePreviewTable(definition, query)` is paged. `crmAudienceCounts(list_id)`. `crmAudienceMembersTable(list_id, query)` includes `found_contacts`.
- [ ] `compiledList`: LIVE re-runs the filters minus the removed leads; FIXED and GROWING read the stored members minus the removed leads.
- [ ] Removal (`crmAudience.removal.ts`): only for LIVE or GROWING. `expected` must equal the selection's current size, or nothing is removed. Removed leads are excluded from future matches and campaigns. The CRM lead itself is untouched.
- [ ] Seats: CRM_AUDIENCE_ROLES = SUPER_ADMIN, MARKETING_MANAGER, CRM_MANAGER. A WhatsApp send also allows COMMUNICATIONS_MANAGER. READS_CONTACTS = SUPER_ADMIN, CRM_MANAGER (everyone else sees masked email and phone).

**MCP**
- [ ] Duncit: `marketing_crm_audience_fields`, `marketing_crm_audience_preview`, `marketing_crm_audience_preview_table`, `marketing_crm_audience_members_table`, `marketing_crm_audience_counts`, `marketing_create_crm_audience_list`, `marketing_remove_crm_audience_members`.
- [ ] dashapp must expose:
  - Reads: `crm_audience_fields`, `crm_audience_preview` (definition → counts), `crm_audience_preview_leads` (definition, page), `crm_audience_members` (list_id, page), `crm_audience_counts`.
  - Writes: `crm_audience_create` (name, mode, owner, definition), `crm_audience_remove_members` (selection, expected).

**dashapp today**
- [ ] `PM/server/src/audiences.rs`: a `crm` kind list looks only at contacts mirrored from the CRM. It filters a fixed contact field set (contains, not_contains, set, between, next_days, ...). There is no per-lead-type field catalogue, no counts by type, no near or geo filter, no masking and no removal by selection with `expected`.
- Status: **shallow**.

**Gaps**
- [ ] A CRM field catalogue endpoint (from the dashapp CRM portal: leads with stages, sources, assignees, scores, custom fields), generic over lead types or pipelines.
- [ ] All ops above, including near, activity and follow-up; preview counts by type, with email, with WhatsApp and unique emails; the masked lead table.
- [ ] The 2-step create page with a leave guard; the detail page with group summaries in words; removal by ticks, all matching or a row range, with the `expected` guard.

**Size**: 23 Duncit files.

---

## 15. found-contacts: contact mapping for a list

**Routes and sources**
- [ ] Rendered on list detail pages (CRM and in-app) and in the audience check. `D/pages/found-contacts/ContactMapPanel.tsx`, `FoundChips.tsx`, `FoundContactsTable.tsx`, `FoundReach.tsx`, `MappedCell.tsx`, `columns.tsx`, `labels.ts`, `queries.ts`, `types.ts`.
- [ ] Server: `DS/contactMap/contactMap.service.ts`, `contactMap.match.ts`, `contactMap.people.ts`, `contactMap.records.ts`, `contactMap.types.ts`, `audienceContact.model.ts`, `audienceContact.service.ts`, `contactMap.schema.ts`, `contactMap.resolver.ts`.

**Screens**
- [ ] ContactMapPanel (SectionCard "Contacts found elsewhere"):
  - Subtitle "checked <time>"; action "Look again" (`refreshAudienceContacts`), with a busy state; an intro text; an error alert.
  - A live region with: a success alert "N people have new contacts" with "Mark as read" (`markAudienceContactsSeen`); "nothing found"; or count chips (per kind found: emails, numbers, Instagram, accounts; per source).
  - "Show contacts" / "Hide" toggles FoundContactsTable (`audienceContactsTable(list_id, query)`).
- [ ] Columns (`columns.tsx`): person; what was found (enum EMAIL, NUMBER, INSTAGRAM, ACCOUNT); contact (chip with icon; Instagram opens the profile; ACCOUNT shows "has an account"); matched on (enum NUMBER, EMAIL, INSTAGRAM); found in (enum source plus the source record name); found on (date). Member tables add a "Found contacts" column of chips, each with a tooltip "Same <via> in <source>".
- [ ] FoundReach (in the audience check): "N reached only because a contact was found", by source.

**Server behaviour**
- [ ] Matching (`contactMap.match.ts`): two records are the same person by an equal number (with country code), an equal email or an equal Instagram handle; a shared name is never enough. A number or address that leads to more than 3 different contacts is a shared desk and is ignored. Two rounds: a number leads to an address, and the address leads to a handle.
- [ ] Eligible people: no closed accounts and nobody who opted out.
- [ ] Sources (generic): USER (account), CRM lead, MARKETING_LEAD (marketing contact), social chat. Each found contact keeps `{id, name, found, value (masked unless contacts-read), via, source, source_name, found_at}`.
- [ ] `audienceContactMap(list_id)` → `{list_id, checked_at, people, new_people, found[{found,count}], sources[{source,count}]}`. The hourly scheduler refreshes every list. Campaign reach uses found contacts and records `found_via` on the recipient.

**MCP**
- [ ] Duncit (`DM/catalog/docs/audience-contacts.docs.ts`): `marketing_audience_contact_map`, `marketing_audience_contacts_table`, `marketing_refresh_audience_contacts`, `marketing_mark_audience_contacts_seen`.
- [ ] dashapp must expose: `audience_contact_map` (read), `audience_found_contacts` (read: page, filters), `audience_contacts_refresh` (write), `audience_contacts_mark_seen` (write).

**dashapp today**: nothing. Status: **missing**.

**Gaps**
- [ ] The matcher across dashapp records (contacts, CRM leads, accounts, social chats), the storage model, the hourly refresh, the counts, the new-people marker, the panel, the table and chips, and reach integration.

**Size**: 9 Duncit files.

---

## 16. leads-shared: lead owner dialog and lead enums

**Routes and sources**
- [ ] `D/pages/leads-shared/LeadOwnerDialog.tsx`, `copy.ts`, `roles.ts`, `types.ts`. Used by outreach (another agent) and by audience lists.

**Screens**
- [ ] LeadOwnerDialog: the title is the question; an Autocomplete of owners (`audienceListOwners`: everyone who can open the portal); helper text; Cancel and Save (busy). The dialog closes only when the save succeeds. An owner who has since lost access shows blank and is kept until someone else is picked.
- [ ] Enums and labels: pipeline (VENUE, HOST, BRAND, INFLUENCER, ADVERTISER, GENERAL; generalize to a configurable list); stage (NEW, CONTACTED, REPLIED, QUALIFIED, CONVERTED, LOST; CONVERTED and LOST are final); source (INSTAGRAM, GOOGLE_PLACES, WEB_SEARCH, IMPORT, MANUAL).
- [ ] `canPickOwner`: SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER.

**MCP**
- [ ] Duncit: `marketing_audience_list_owners`.
- [ ] dashapp must expose `portal_members` (read; owner candidates). Owner changes go through the owning record's update tool.

**dashapp today**: contacts and audiences have `owner: email` as free text. Status: **missing**.

**Gaps**
- [ ] An owner picker sourced from portal members (id plus display name), kept when the owner loses access; seat-gated.

**Size**: 4 Duncit files.

---

## 17. official-status: Official status (in-app stories) admin

**Routes and sources**
- [ ] `/status` (old) → `/campaigns/app/status`. The Earlier tab of STATUS renders `D/pages/status-page/StatusPage.tsx`, `StatusTable.tsx`, `queries.ts`, `status-form/status.form.tsx`, `status.types.tsx`, `StatusMediaField.tsx`, `StatusScopeFields.tsx`, `StatusExpiryFields.tsx`, `index.tsx`.
- [ ] Server: `DE/officialStatus/officialStatus.schema.ts`, `officialStatus.resolver.ts` (and its service and validator).

**Screens**
- [ ] StatusPage: an intro, a "New status" button, and a create/edit dialog ("New status" / "Edit status"; submit "Create status" / "Save changes"). Toasts "Status created" / "Status updated". Delete asks to confirm ("Delete '<title>'?").
- [ ] StatusTable (`officialStatusesTable(query)`, server-paged; search; default sort `created_at desc`; empty text "No statuses yet"):
  - Columns: status (thumbnail 36×48: image, or a video icon; plus title); scope (Global, or city names); expiry (Never / Expired / date); live (chip Live / Off / Expired); views (`view_count`); published by; created.
  - Row actions: edit and delete.
- [ ] Form (RHF + Zod, mirroring the server validator):

| Field | Rule | Default |
| --- | --- | --- |
| title | 2–120 | — |
| media_url | required, http(s), ≤ 600, from the picker | — |
| media_type | IMAGE / VIDEO, from the file | IMAGE |
| caption | ≤ 300 | '' |
| link_url | an app path or `https://`; empty allowed | '' |
| scope | GLOBAL / LOCATION; LOCATION needs ≥ 1 city (`locations`) | GLOBAL |
| expiry | HOURS_24 / NEVER / CUSTOM; CUSTOM needs a future date and time | HOURS_24 |
| is_active | switch | true |

  Editing a row reopens a stored expiry as CUSTOM at the stored date (never back to HOURS_24, so the deadline does not move).

**Server behaviour**
- [ ] `createOfficialStatus` and `updateOfficialStatus(input)` turn `expiry` into `expires_at` (now + 24 h, null, or the custom time). `deleteOfficialStatus`.
- [ ] `is_live` = active and (no expiry or expiry in the future).
- [ ] `recordOfficialStatusView` (from apps) increments `view_count`.
- [ ] Seat: MARKETING_WRITE roles.

**MCP**
- [ ] Duncit: `platform_official_statuses_table`, `platform_official_statuses`, `platform_create_official_status`, `platform_update_official_status`, `platform_delete_official_status`.
- [ ] dashapp must expose: `statuses_list` (read), `status_create`, `status_update`, `status_delete` (writes). Or model it as a module with the generic record tools, plus a public view-count route.

**dashapp today**: no stories or status kind (`notifications.kind` is push, in-app or popup). Status: **missing**.

**Gaps**
- [ ] A module or collection for statuses with scope by org-defined regions (generalized from cities); the expiry logic; live computation; a public feed and view-count routes for client apps; the table with thumbnails and the form above.

**Size**: 9 Duncit files.

---

## 18. integrations-settings: Settings › Integrations

**Routes and sources**
- [ ] `/settings/integrations?selectedtab=<category>` (managers only). `D/pages/settings-page/IntegrationsPage.tsx`, `integrations-tabs.ts`, `CopyUrlCard.tsx`, `RedirectUrlCard.tsx`, `WebhookUrlCard.tsx`, `queries.ts`. It mounts the Tech console's `EnvAccessGate` and `EnvVariablesTab`.

**Screens**
- [ ] URL tabs, one per category:
  - SOCIAL_INSTAGRAM (Instagram, unified-login hint).
  - SOCIAL_FACEBOOK (labelled "Meta": one grant brings a Page and its Instagram).
  - SOCIAL_THREADS, SOCIAL_YOUTUBE, SOCIAL_LINKEDIN, SOCIAL_X.
  - SERPER (web search keys), ANTHROPIC (AI keys).
- [ ] Each tab shows:
  - Its hint text, and for social apps "each network is its own app".
  - Behind EnvAccessGate (an emailed root-admin code): RedirectUrlCard for social tabs (`socialRedirectUri`: one OAuth callback for all networks; a copy button; a note) and WebhookUrlCard for Instagram and Facebook (`socialWebhookUrl`: paste into Meta Webhooks with the verify token).
  - EnvVariablesTab for that category (keys, values masked, test and rotate).
- [ ] CopyUrlCard: a read-only field, Copy shows "Copied", an error state, and a note.

**Server behaviour**
- [ ] A marketing manager may reach only these env categories (the server confines access). Redirect and webhook URLs are derived from the public base URL.

**MCP**
- [ ] Duncit: `marketing_social_redirect_uri`, `marketing_social_webhook_url` (env variables are under the tech category and out of this scope).
- [ ] dashapp must expose: `social_redirect_uri` and `social_webhook_url` (read). Key management stays in the integrations portal's own tools.

**dashapp today**
- [ ] The integrations portal holds provider connections (`P/portals/integrations`, `adapters.rs`, `messaging.rs`). Marketing has no settings page that shows per-network app keys, redirect and webhook URLs, or a per-category editor.
- Status: **shallow**.

**Gaps**
- [ ] A marketing settings page that deep-links into the integrations portal's per-provider connection for each network, Serper and Anthropic (or the AI portal); copy cards for the OAuth redirect and Meta webhook URLs; a guard for secret edits.

**Size**: 6 Duncit files.

---

## 19. member-contacts: member contacts analytics

**Routes and sources**
- [ ] `/analytics/contacts` (`/contacts` redirects). `D/pages/contacts-page/index.tsx` mounts the Analytics console's `EntityAnalyticsPage` with `CONTACTS_PAGE`. The layout id is shared, so a layout saved in one console applies in the other.

**Screens**
- [ ] Counts of members' phone-book syncs and of the invites they sent. No phone-book person is ever shown (the page says so). Charts and tables come from the Analytics console page definition.

**MCP**: provided by the Analytics category in Duncit (out of this scope). dashapp: a read tool on the analytics portal.

**dashapp today**: nothing in marketing. Status: **missing**.

**Gaps**
- [ ] A section in marketing that embeds or links to the dashapp analytics portal's contacts page (synced contacts and invites as counts only). Keep one implementation; do not duplicate it here.

**Size**: 1 Duncit file.
