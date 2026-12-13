# CRM portal, part "leads": Duncit parity checklist

Scope: everything in Duncit `portals/crm/src/pages/` for leads-dashboard, leads-funnel, ManageDynamicFieldsPage,
lead-stages-settings, prospect-leads (creator and community leads), user-leads, reminders, public-survey, dashboard,
download-app, host-leads, venue-leads and ecomm-leads, plus the components, lib, config and `packages/*` code those pages
use, and the portal shell. Lead research, lead quality analytics and settings, tools, data, email templates and call
prompts are covered in other files of this folder.

Paths:
- Duncit paths are relative to `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/` (read-only, never changed).
- dashapp paths are relative to `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/`.
- Duncit server code lives in `server/src/modules/crm/<module>/`; GraphQL MCP tools are generated as
  `<category>_<snake_case(field)>`, so `crmReminders` is `crm_crm_reminders` and `createCreatorLead` is
  `crm_create_creator_lead`. Every CRM operation is gated to `CRM_RW = ['SUPER_ADMIN','CRM_MANAGER']`.

Target stack: Rust (`portal-engine` + the CRM extension in `portals/crm/server`), React 19 + MUI on `@dashapp/platform-ui`,
MCP through the engine (`engine/src/mcp.rs`) plus extension tools (`McpTool::read/write`, write tools need a `reason`
and are audited in `_mcp_audit`).

What dashapp has today (read for this file):
- `portals/crm/portal.json`: modules leads, deals, contacts, calls, reminders, email-templates, call-scripts, broadcasts,
  broadcast-messages (extension-written), lead-research, email-checks (extension-written); 8 KPIs; 6 widgets; 21 sections
  grouped Leads / Sales / Outreach / Tools / Settings.
- `portals/crm/server/src/routes.rs` (2004 lines): `settings/stages`, `settings/fields`, `settings/email`, `quality/*`,
  `leads/{id}` (detail), `leads/{id}/stage`, `leads/{id}/custom`, `leads/{id}/evidence`, `leads/{id}/checks`, `pipeline`,
  `dashboard`, `funnel`, `duplicates`, `research/{id}/promote|reject`, `tools/move|import|verify`, `templates/render`,
  `broadcasts/{id}/preview|queue|cancel`.
- `portals/crm/server/src/stages.rs` (1230 lines) mirrors Duncit's stage model: outcomes open/won/lost, phases
  marketing/sales, 8 tones, 2-20 stages, name 40, description 240, exit criteria 500, target days up to 365, funnel with
  stints, bottleneck (min 5 leads).
- `portals/crm/web/src/`: LeadsDashboard, Funnel, LeadStages, CustomFields, Reminders, Pipeline, LeadDetail, Import,
  Broadcasts, MoveLeads, EmailVerifier, Research, Quality*, EmailSettings, csv.ts, api.ts.
- The CRM extension defines **no MCP tools of its own**. MCP clients only get the engine's generic
  list/get/create/update/delete_record and summary on the plain modules.
- The leads module is one flat record: name, company, leadType (business/individual/partner/reseller/creator/community/
  other), email, phone, whatsapp, website, socialProfile, city, area, pipelineStage, stage (new/contacted/qualified/
  converted/lost), priority, leadSource, owner (free text), nextFollowUp, value, tags, doNotContact, score,
  classification, qualification, lostReason, customFields, notes.

Legend: `- [ ]` is work still to do in dashapp for parity. "Status" uses missing / shallow / equivalent.

---

## Summary

| # | Group id | Duncit routes | Components | dashapp status |
|---|---|---|---|---|
| 1 | portal-shell | `/login`, `/profile`, `*`, nav | 16 | shallow |
| 2 | crm-home-dashboard | `/` | 10 | shallow |
| 3 | leads-dashboard | `/leads-dashboard` | 12 | shallow |
| 4 | leads-funnel | `/leads-funnel` | 19 | shallow |
| 5 | lead-stages-settings | `/settings/lead-stages` | 17 | shallow |
| 6 | dynamic-fields | `/settings/dynamic-fields` | 7 | shallow |
| 7 | lead-list | `/creator-leads`, `/community-leads` (+ generic part of venue/host/ecomm lists) | 24 | shallow |
| 8 | lead-editor | `/creator-leads/new`, `/creator-leads/:id`, community equivalents | 45 | shallow |
| 9 | lead-detail | `/creator-leads/:id/view`, `/community-leads/:id/view` | 22 | shallow |
| 10 | lead-quality-tab | detail `?selectedtab=quality` | 30 | shallow |
| 11 | communications-log | detail `?selectedtab=communications` | 7 | missing |
| 12 | email-compose | detail hero and contacts tab | 9 | missing |
| 13 | lead-calls | detail hero and contacts tab | 29 | shallow |
| 14 | manual-logs | detail `?selectedtab=manual-logs` | 10 | missing |
| 15 | reminders | `/reminders`, detail `?selectedtab=reminders` | 10 | shallow |
| 16 | lead-media | detail `?selectedtab=media` | 16 | missing |
| 17 | ask-ai | detail "Ask AI" drawer | 10 | missing |
| 18 | social-chats | detail `?selectedtab=chats` | 10 | missing |
| 19 | lead-surveys | `/s/:token`, venue/host/ecomm survey tab, external surveys tab | 15 | missing |
| 20 | audience-broadcasts | `/user-leads`, `/user-leads/:id`, `/user-leads/broadcasts/:id` | 82 | shallow |
| 21 | lead-import-ai-fill | venue/host/ecomm list toolbar | 9 | shallow |
| 22 | website-pages | venue/host/ecomm detail `?selectedtab=website` | 6 | missing |

---

## 1. Portal shell and navigation (`portal-shell`)

Routes: `/login`, `/profile`, `*` (not found), and the nav tree.
Sources: `portals/crm/src/App.tsx`, `portals/crm/src/main.tsx`, `portals/crm/src/apollo.ts`, `portals/crm/src/theme.ts`,
`portals/crm/src/components/AppShell.tsx`, `portals/crm/src/pages/LoginPage.tsx`, `portals/crm/src/config/app-config.ts`,
`portals/crm/src/config/url-configs.ts`, `portals/crm/src/config/colorThemes.ts`, `portals/crm/src/lib/session.ts`,
`portals/crm/src/components/email-status/*` (6 files), `portals/crm/src/components/StatusChips.tsx`,
`portals/crm/src/components/ExternalLink.tsx`, `portals/crm/src/lib/stageTone.ts`, `portals/crm/src/components/StageToneDot.tsx`.

Screens
- [ ] Nav tree (`portals/crm/src/config/app-config.ts`): Dashboard; Leads group (per-type lead lists, Lead Research,
  Quality Analytics, Leads Dashboard, CRM Leads Funnel, Settings sub-group with Lead Quality Score and Lead Stages);
  User Leads group (WhatsApp Leads); Tools group; Reminders; Data group; Email Templates group (Templates, Settings);
  AI Call Prompts group; Settings group (Dynamic Fields). For dashapp the per-type entries become one entry per lead
  type configured by the org, and nesting needs two levels (Leads > Settings > Lead Stages).
- [ ] Login page (`portals/crm/src/pages/LoginPage.tsx`, `config/app-config.ts`): split layout with a login image
  (env `VITE_LOGIN_IMAGE`), portal name, tagline, promo title and promo text; required roles default `CRM_MANAGER`
  (env `VITE_REQUIRED_ROLES` overrides); token key `crm_token`; colour-mode key `crm_color_mode`. dashapp uses the
  shared sign-in, so only the portal promo copy and required-role gate are left.
- [ ] Colour themes (`portals/crm/src/config/colorThemes.ts`): the CRM offers named colour themes, and the accent follows
  the picked one; stored per user.
- [ ] Profile page at `/profile` (shell package `PortalAppShell` `profileTo`).
- [ ] Not-found route `*` inside the shell.
- [x] Email status badge provider (`portals/crm/src/components/email-status/EmailStatusProvider.tsx`,
  `emailStatusStore.ts`, `EmailStatusBadge.tsx`, `EmailStatusChip.tsx`, `useEmailStatus.ts`):
  - every email shown anywhere (table cells, contact cards, compose "To") gets a badge;
  - all badges in one render are batched into one lookup, at most 200 addresses per request;
  - statuses VERIFIED (success, tick), RISKY (warning), INVALID (error), UNKNOWN (default), NOT_CHECKED (default);
    a failed lookup shows nothing;
  - tooltip shows "checked at <date>" or "click to check", plus "did you mean <suggestion>";
  - clicking runs a check now and stops the click from opening the row or card; a spinner shows while checking.
- [x] Stage tone dot and status chips (`lib/stageTone.ts`, `components/StageToneDot.tsx`, `components/StatusChips.tsx`):
  the 8 stage tones map to theme colours; StatusChip and PriorityChip are used in tables, hero and dashboards.
- [ ] Global call session provider (one call window for the whole portal, see group 13).

Server behaviour
- [ ] Session gate: only users with the required role reach the portal; sign-out clears the token.
- [x] Email status lookup endpoint used by the badge: many addresses in, latest check per address out
  (Duncit `server/src/modules/crm/emailVerification/`).

MCP
- Duncit: none for the shell itself.
- [x] dashapp: `crm_email_statuses` (read: latest verification for up to 200 emails).

dashapp today
- `ui/src/shell/Shell.tsx`, `ui/src/shell/ThemeToggle.tsx`, `ui/src/shell/UserMenu.tsx`, `ui/src/shell/OrgSwitcher.tsx`,
  `portals/crm/portal.json` `sections` (one level of `group` headings).
- Status: shallow.
- Gaps: one nav level only; no named colour themes; no email status badge anywhere except the Email Verifier tool;
  no global call window.

Size: 16 Duncit components.

---

## 2. CRM home dashboard (`crm-home-dashboard`)

Route: `/`. Sources: `portals/crm/src/pages/dashboard/*` (KpiCards, PriorityChart, RangeFilter, ServicesChart,
StageChart, SuperCategoryChart, dashboardAggregations, dashboardConfig, index, useDashboardData).

Generic part kept; dropped: the venue and host counts (the data is loaded from the venue and host lead lists only).

Screens
- [ ] Range filter (`RangeFilter.tsx`): toggle buttons today / week / month / year / all / custom; custom shows From and
  To date pickers.
- [ ] KPI cards (`KpiCards.tsx`): a count per lead type (Duncit shows venue and host), total leads, won rate
  (`conversionRate`, whole percent), services offered (count of distinct services on the leads).
- [ ] Stage chart (`StageChart.tsx`): bar of leads per stage.
- [ ] Priority chart (`PriorityChart.tsx`): doughnut High / Medium / Low.
- [ ] Super-category chart (`SuperCategoryChart.tsx`, `aggregateSuperCategories`): bar by category; in dashapp this is
  "by category" for whatever category field the org uses.
- [ ] Services chart (`ServicesChart.tsx`): polar area of the most common services offered.
- [ ] Dashboard grid (shared `@duncit/dashboard` DuncitDashboard): widgets can be dragged and resized ("customise"),
  the layout is saved per user, "reset" restores the default, and each widget and the whole board can be downloaded as
  a PNG.

Server behaviour
- [ ] Aggregations over all lead types in the chosen range, computed on the server (Duncit computes them in the browser
  from full lead lists; dashapp should not).

MCP
- Duncit: none specific (uses the venue and host lead list queries).
- [ ] dashapp: `crm_home_summary` (read: the same numbers for a range).

dashapp today
- `portals/crm/portal.json` `kpis` (Open leads, Follow-ups due, Open pipeline, Won value, Win rate, Deals past close
  date, Qualified leads, Reminders pending) and `widgets` (Pipeline by stage, Leads by source, New leads per day,
  Expected closings, Leads by type, Lead qualification), drawn by `ui/src/sections/OverviewSection.tsx` with
  `ui/src/charts/KpiTiles.tsx` and `ui/src/charts/SpecChart.tsx`.
- Status: shallow.
- Gaps: no range filter; no priority, category or services charts; no customisable grid, saved per-user layout, reset or
  PNG export.

Size: 10 Duncit components.

---

## 3. Leads dashboard (`leads-dashboard`)

Route: `/leads-dashboard`. Sources: `portals/crm/src/pages/leads-dashboard/*` (DashboardBody, DashboardTiles, NoData,
SliceBars, SliceDoughnut, TrendChart, WhatsappWidget, dashboardColumns, dashboardInput, index, useDashboardWidgets,
widgetRows), `portals/crm/src/api/leadsDashboard.gql.ts`; server `server/src/modules/crm/leadDashboard/`
(leadDashboard.compute.ts, leadDashboard.pipeline.ts, leadDashboard.resolver.ts, leadDashboard.schema.ts,
leadDashboard.service.ts). Duncit docs: catalog doc `crm-leads-dashboard`.

Screens
- [ ] Tabs in the URL (`?selectedtab=`): All types, then one per lead type.
- [ ] Filters: From, To (yyyy-MM-dd in the admin's time zone, To not before From), lead source (select with an "Any"
  option), city (text), assignee (CRM staff select with "Anyone"), priority (Low/Medium/High or any).
- [ ] Tiles (`DashboardTiles.tsx`): grand total (all leads plus WhatsApp audience, with a hint), total, open, won, lost,
  conversion rate, win rate, unassigned, high priority, overdue follow-ups, scored, qualified, average quality score.
- [ ] Trend (`TrendChart.tsx`): stacked bars of leads added per period, one series per lead type plus a "won" series;
  bucket chosen by the server: DAY up to 62 days, WEEK (from Monday) up to 731 days, otherwise MONTH; at most 400 points;
  a caption names the bucket.
- [ ] By type (`SliceDoughnut`): one slice per lead type plus WhatsApp leads when counted.
- [ ] Stages (`SliceBars`): leads standing on each stage now, in a merged stage order, in each stage's tone; statuses
  that are no longer a stage come last, neutral.
- [ ] Priorities doughnut: High, Medium, Low, other stored values, then "none".
- [ ] Quality doughnut: bands B0 (0-19) to B4 (80-100), then UNSCORED.
- [ ] Sources and cities bars: top 10 by count, then "other" (the rest) and "none" (blank); cities fold case.
- [ ] Follow-ups bars (open leads): OVERDUE, TODAY, UPCOMING, NONE.
- [ ] Ages bars (open leads by days since added): D0_7, D8_30, D31_90, D90_PLUS.
- [ ] Contact coverage bars scaled to total: with phone, with email, with Instagram, with website.
- [ ] WhatsApp widget: total, replied, converted, not interested, by stage; hidden (null) when a type, assignee, source or
  priority filter is set.
- [ ] Types table (`dashboardColumns.tsx`): type, total, open, won, lost, conversion, average quality; searchable;
  default sort total descending.
- [ ] Owners table: owner, total, open, won, overdue; top 10 by leads; leads with only an old free-text owner are filed
  under that text.
- [ ] Empty state (`NoData.tsx`) and the shared dashboard grid (drag, resize, saved layout, PNG).

Server behaviour
- [ ] One aggregation per type with `$facet` (`leadDashboard.pipeline.ts`): totals, trend by `$dateTrunc` in the admin
  time zone, stages, priorities, sources, cities, quality bands, follow-ups, ages, contact coverage, owners.
- [ ] conversion_rate = won / total (null with no leads); win_rate = won / (won + lost) (null when none closed).
- [ ] Unassigned = open leads with no assignee; high_priority = open leads of High; overdue = open leads whose follow-up
  date has passed.
- [ ] `generated_at` timestamp on the answer.

MCP
- Duncit: `crm_crm_leads_dashboard`.
- [ ] dashapp: `crm_leads_dashboard` (read, same filters and fields).

dashapp today
- `portals/crm/web/src/LeadsDashboard.tsx`, `portals/crm/server/src/routes.rs` (`dashboard`),
  `portals/crm/server/src/analytics.rs`.
- Status: shallow.
- Gaps: only a lead-type filter (no dates, source, city, assignee or priority); fixed 30-day trend, no bucket choice;
  no quality bands, ages, contact coverage, owners table or WhatsApp audience block (check each against the current
  answer); no grid customisation or PNG; no MCP tool.

Size: 12 Duncit components (plus 5 server files).

---

## 4. Leads funnel (`leads-funnel`)

Route: `/leads-funnel`. Sources: `portals/crm/src/pages/leads-funnel/*` (FunnelBody, FunnelChart, FunnelContent,
FunnelInsightsCard, FunnelKpis, FunnelSideCards, FunnelSkeleton, FunnelStageTable, FunnelStep, InsightsResult,
funnelColumns, funnelFormat, funnelInput, index), `portals/crm/src/forms/lead-funnel-filters/*` (form, schema, types),
`portals/crm/src/lib/stageTone.ts`, `portals/crm/src/components/StageToneDot.tsx`; server
`server/src/modules/crm/leadStage/leadFunnel.compute.ts`, `leadFunnel.merge.ts`, `leadFunnel.service.ts`,
`leadFunnel.ai.ts`. Duncit docs: catalog doc `crm-lead-funnel`.

Screens
- [ ] Tabs in the URL: All types, then one per lead type (`funnelInput.ts`).
- [ ] Filters form (`forms/lead-funnel-filters/*`): From, To (date; "To before From" error), source (with "Any source"),
  city, assignee (with "Anyone"); Apply button; only set filters are sent; dates as yyyy-MM-dd.
- [ ] KPI tiles (`FunnelKpis.tsx`), each with an info hint: leads, open, won, lost, win rate, conversion, expected wins
  (one decimal), average days to win, stale. A null rate reads "Not enough data", never 0%.
- [ ] Funnel chart (`FunnelChart.tsx`, `FunnelStep.tsx`): SVG trapezoids, one per open stage plus won, width by
  "reached", stage tone colour, with Marketing and Sales brackets beside the steps.
- [ ] Stage table (`funnelColumns.tsx`): stage (tone dot), phase (enum Marketing/Sales), here now, reached, conversion
  from previous, drop-off, lost here, stale, average days in stage, win chance %.
- [ ] Lost card (`FunnelSideCards.tsx`): one row per lost stage with its count; "none" text.
- [ ] By-type card (All tab only): per type leads, won, lead-to-win rate.
- [ ] AI insights card (`FunnelInsightsCard.tsx`, `InsightsResult.tsx`): "Get insights" button; shows a summary, up to 5
  actions (title, detail, stage, priority) and up to 3 risks; labelled as advice.
- [ ] Notices: truncated (more than 50,000 leads), unstaged count (leads whose status is no longer a stage), bottleneck
  stage.
- [ ] Loading skeleton (`FunnelSkeleton.tsx`).

Server behaviour
- [ ] Reach rule (`leadFunnel.compute.ts`): a lead counts for every stage up to the furthest it reached; a lost lead
  counts up to the open stage it was lost from; stints from the stage history give days per stage.
- [ ] Stale: an open lead whose time in the current stage exceeds that stage's `target_days`.
- [ ] Expected wins = sum of current-stage probability / 100.
- [ ] Bottleneck: the lowest conversion among stages with at least 5 leads arriving.
- [ ] Cap: at most 50,000 leads read (`MAX_FUNNEL_LEADS`), newest first, then `truncated: true`.
- [ ] All-types funnel merges each type's stage list into one order (`leadFunnel.merge.ts`).
- [ ] AI insights (`leadFunnel.ai.ts`): prompt key `crm.lead_funnel_insights`, strict JSON, invalid answers refused.

MCP
- Duncit: `crm_crm_lead_funnel`, `crm_crm_lead_funnel_insights`.
- [ ] dashapp: `crm_lead_funnel` (read, filters as above), `crm_lead_funnel_insights` (read, AI advice).

dashapp today
- `portals/crm/web/src/Funnel.tsx`, `portals/crm/server/src/stages.rs` (`funnel`, `bottleneck_of`, stints),
  route `funnel`.
- Status: shallow.
- Gaps: one org-wide pipeline, so no per-type tabs or merged all-types funnel; no date/source/city/assignee filters;
  no trapezoid chart with phase brackets; no AI insights; no truncation notice; no MCP tool.

Size: 19 Duncit components.

---

## 5. Lead stages settings (`lead-stages-settings`)

Route: `/settings/lead-stages`. Sources: `portals/crm/src/pages/lead-stages-settings/*` (LeadStagesEditor, index,
useLeadStagesActions), `portals/crm/src/forms/lead-stages/*` (14 files: StageCard, ReassignDialog, SuggestStagesDialog,
schema, types and helpers), `portals/crm/src/api/leadStages.gql.ts`; server `server/src/modules/crm/leadStage/`
(leadStage.defaults.ts, leadStage.model.ts, leadStage.rules.ts, leadStage.save.ts, leadStage.service.ts,
leadStage.status.ts, leadStage.schema.ts, leadStage.resolver.ts).

Screens
- [ ] One tab per lead type; each type has its own ordered stage list.
- [x] Stage card fields: name (required, max 40, unique per type), description (max 240), exit criteria (max 500),
  tone (PRIMARY, INFO, ACCENT, SECONDARY, WARNING, SUCCESS, ERROR, NEUTRAL), phase (MARKETING or SALES; closed stages are
  forced to SALES), outcome (OPEN, WON, LOST), win chance 0-100 whole (OPEN only; WON is 100, LOST 0), target days 1-365
  (OPEN only), lead count on the stage.
- [x] Reorder by move up/down; add an open stage; add a lost stage; remove a stage.
- [x] Live issues list while editing (rule codes below); Save disabled while there are issues; Discard restores the
  saved list.
- [x] Reassign dialog: when a removed stage still has leads, pick the stage those leads move to.
- [x] Suggest stages dialog: optional goal (max 600 chars), the AI proposes a list for the type; nothing is saved until
  the user applies and saves.

Server behaviour
- [x] Rules (`leadStage.rules.ts`): 2-20 stages; exactly one WON stage (WON_COUNT); at least one OPEN stage (NO_OPEN);
  closed stages come after open ones (CLOSED_BEFORE_OPEN); codes NAME_REQUIRED, NAME_TOO_LONG, NAME_DUPLICATE,
  DESCRIPTION_TOO_LONG, EXIT_CRITERIA_TOO_LONG, BAD_TONE, BAD_PHASE, BAD_OUTCOME, BAD_PROBABILITY, BAD_TARGET_DAYS,
  TOO_FEW, TOO_MANY.
- [ ] Save (`leadStage.save.ts`): renamed stages carry their leads to the new name; a removed stage with leads needs a
  reassign target (STAGE_HAS_LEADS); at most a fixed number of leads may move in one save (TOO_MANY_LEADS); writes in one
  transaction; a concurrent change is refused (CONFLICT).
- [x] Defaults (`leadStage.defaults.ts`): New (INFO, MARKETING, 5%, 2 days), Contacted (ACCENT, MARKETING, 15%, 5),
  Qualified (SECONDARY, SALES, 30%, 7), Follow-up (PRIMARY, SALES, 45%, 7), Negotiation (WARNING, SALES, 70%, 14),
  Won (SUCCESS, WON), Lost (ERROR, LOST).
- [x] Forward-only status (`leadStage.status.ts`): once saved in a stage a lead can only move to a later stage
  (EARLIER_STAGE); `crmLeadStatus` lists each stage with `allowed`; the change records history (STATUS_CHANGED);
  unknown stage is refused (UNKNOWN_STAGE_ID, STAGE_REQUIRED).
- [x] AI suggest: prompt `crm.lead_stages.suggest`; the answer must pass the same rules or is refused; goal over 600
  chars refused (GOAL_TOO_LONG).

MCP
- Duncit: `crm_crm_lead_stages`, `crm_save_crm_lead_stages` (needs confirm), `crm_suggest_crm_lead_stages`,
  `crm_crm_lead_status`, `crm_set_crm_lead_status` (needs confirm).
- [x] dashapp: `crm_list_stages` (read, per lead type, with counts), `crm_save_stages` (write, whole list plus
  reassign), `crm_suggest_stages` (read), `crm_lead_status` (read: current stage and allowed moves),
  `crm_move_lead_stage` (write, version-checked).

dashapp today
- `portals/crm/web/src/LeadStages.tsx`, `portals/crm/server/src/stages.rs`, routes `settings/stages` (with `reassign`)
  and `leads/{id}/stage`.
- Status: shallow.
- Gaps: one pipeline per org instead of per lead type; any stage may be picked (no forward-only rule); no AI suggest;
  no MCP tools.

Size: 17 Duncit components.

---

## 6. Dynamic fields (`dynamic-fields`)

Route: `/settings/dynamic-fields`. Sources: `portals/crm/src/pages/ManageDynamicFieldsPage/*` (DynamicFieldForm,
DynamicFieldOptionsEditor, DynamicFieldsTable, dynamicFieldDraft, index), `portals/crm/src/forms/fields/DynamicFieldsRenderer.tsx`,
`portals/crm/src/forms/fields/DynamicDateField.tsx`, `portals/crm/src/components/DynamicValuesView.tsx`.

Screens
- [x] Table: drag handle plus up/down buttons; label with "required" and "multi" chips and the hint below; kind; applies-to
  chips; active switch (saves at once); edit and delete (confirm dialog).
- [x] Form dialog: label (required; key derived as lowercase_underscores at creation and never changed), kind
  text / textarea / number / boolean / date / select, single or multi toggle for select, placeholder, default value,
  hint, options editor (rows of value + label, add/remove; select needs at least one), applies to lead types (at least
  one), required, active.
- [x] Renderer on the lead form: shows the default until the user types; multi-select renders chips; date uses a date
  picker; required fields validated.
- [ ] Values view on the detail page (`DynamicValuesView.tsx`): label / value rows, booleans as Yes/No, multi as chips,
  empty state.

Server behaviour
- [x] Duplicate key is refused (CONFLICT); reorder sets `sort_order` to the list index; inactive fields are hidden
  from forms but their saved values are kept.

MCP
- Duncit: `crm_crm_dynamic_fields`, `crm_create_crm_dynamic_field`, `crm_update_crm_dynamic_field`,
  `crm_delete_crm_dynamic_field`, `crm_reorder_crm_dynamic_fields`.
- [x] dashapp: `crm_list_custom_fields` (read), `crm_save_custom_field` (write), `crm_delete_custom_field` (write),
  `crm_reorder_custom_fields` (write), `crm_set_lead_custom_values` (write, validated per lead type).

dashapp today
- `portals/crm/web/src/CustomFields.tsx`, route `settings/fields`, route `leads/{id}/custom`, `rules::check_custom`.
- Status: shallow.
- Gaps: no reorder; no delete; options are "one per line" (no separate value and label); no single/multi control or
  default value input in the form even though the type carries `multi` and `defaultValue`; values on the lead are one
  `customFields` JSON text field; no MCP tools.

Size: 7 Duncit components.

---

## 7. Lead list (`lead-list`)

Routes: `/creator-leads`, `/community-leads`; generic parts of `/venue-leads`, `/host-leads`, `/ecomm-leads` lists.
Sources: `portals/crm/src/pages/prospect-leads/*` (list page part), `portals/crm/src/components/lead-table/*`
(11 files: CrmLeadsTable, leadColumns, QualityScoreCell, QualityQuickView, RecalculateScoresAction, lowQualityRowStyle
and helpers), `portals/crm/src/components/nearby-leads/*` (4), `portals/crm/src/forms/nearby-leads/*` (5),
`portals/crm/src/hooks/useNearbyLeads.ts`, `portals/crm/src/components/LeadsToolbar.tsx`,
`portals/crm/src/components/lead-quality/*` (2); server `server/src/modules/crm/prospectLead/`,
`server/src/modules/crm/leadGeo/`, `server/src/modules/crm/leadDuplicate/`, `leadTableConfig`.

Screens
- [x] Page header: title and subtitle per lead type; "New" button; error Alert; delete confirm then a toast.
- [x] Table with a saved-view id per type (`tableId` crm-<type>-leads): saved views, column chooser, server-side paging,
  sort and filter.
- [x] Default sort `next_follow_up_date` ascending; `distance_km` ascending while a nearby search is on.
- [x] Search box "Search name, city, phone or email" (server fields: name, city, contacts.mobile_number,
  contacts.email, plus per-type extras: creator handle and platform; community type and platform).
- [x] Columns (`leadColumns.tsx`):
  - Name, with the first contact's mobile beneath and a "Duplicate" chip when `is_duplicate`;
  - per-type column (creator primary platform; community type; host type; ecomm brand);
  - Email with the email status badge; City;
  - Status (enum from the type's stages, StatusChip); Priority (enum, PriorityChip);
  - Category (hidden by default, enum);
  - Assigned to (enum of staff; sorts by name; filters by `assigned_user_id`);
  - Next follow-up (date); Created (date);
  - Quality score (number): ring that opens the detail at `?selectedtab=quality`, classification label, qualification
    chip, and a quick-view popover with the per-criterion breakdown;
  - hidden enum filters: qualification, verification (plus server filters classification and failed gates);
  - per-type numbers: creator followers count; community member count (sort and filter);
  - Distance (only during a nearby search): one decimal under 10 km, with precision PIN / AREA / CITY;
  - Actions: view, edit, delete.
- [x] Row click opens the detail page; rows with a quality score below 50 are tinted red.
- [x] Toolbar: Nearby leads control, Recalculate scores (confirm, then a background job with progress in a jobs
  drawer), plus page actions (import, fill with AI on some types: group 21).
- [x] Nearby leads form (`forms/nearby-leads/*`): source "me" or "place" (toggle buttons); city and area from the
  admin location list (city required when source is place); radius slider 0.5-50 km, step 0.5, marks
  1/2/5/10/25/50, default 5; browser geolocation with high accuracy and a 15 s timeout; a radar animation shown for at
  least 1.2 s; result text none / one / many plus "N leads have no location"; an active-search chip that clears it.
- [x] Empty state per type with the "New" call to action.

Server behaviour
- [x] Table config per type: search, sort and filter fields as listed; default sort next follow-up ascending.
- [ ] Geo (`leadGeo`): 2dsphere index; point from the map link, else area, else city (precision PIN / AREA / CITY);
  radius 0.5-50 km; backfill in batches of 1000; a stale point is unset when city, area or map link change.
- [x] Duplicate flags on rows (`withDuplicateFlags`): phone by last 10 digits (at least 7), email lowercased, website
  host + path; across every lead type.
- [x] Recalculate scores: background job over the type's leads (quality model from the quality-settings group).

MCP
- Duncit: `crm_creator_leads_table`, `crm_community_leads_table`, `crm_delete_creator_lead`,
  `crm_delete_community_lead`; hand-written `search_crm_leads`, `check_lead_duplicates`, `recalculate_lead_scores`.
- [x] dashapp: `crm_search_leads` (read: type, q, stage, priority, assignee, source, city, quality filters, near
  point and radius, sort, page), `crm_check_duplicates` (read), `crm_recalculate_scores` (write, starts a job),
  `crm_job_status` (read), `crm_delete_lead` (write).

dashapp today
- leads module through `ui/src/sections/ModuleSection.tsx`, `ui/src/records/RecordTable.tsx`,
  `ui/src/records/ModuleToolbar.tsx`, `ui/src/records/RecordBoard.tsx`; `portals/crm/web/src/Pipeline.tsx`;
  route `duplicates`.
- Status: shallow.
- Gaps: one list for every type (type is a filter), no per-type columns; server filters only type, q, owner text and
  "today"; no saved views, column chooser, bulk select or export; no duplicate chip; no quality ring, quick view or red
  low-quality rows; no nearby search or distance column; no recalculate-all job or jobs drawer; assignee is free text.

Size: 24 Duncit components.

---

## 8. Lead editor (`lead-editor`)

Routes: `/creator-leads/new`, `/creator-leads/:id`, `/community-leads/new`, `/community-leads/:id`.
Sources: `portals/crm/src/pages/prospect-leads/*` (editor page, ProspectLeadForm), `portals/crm/src/forms/prospect-lead/*`
(12), `portals/crm/src/forms/fields/*` (24: AssigneeField, CategorySelectors, CheckboxGroupField, ContactsField,
DateField, DynamicDateField, DynamicFieldsRenderer, FieldGrid, ImageUploadField, LeadServicesSection, LeadSocialSection,
LeadStatusField, LocationField, MediaUploadField, MultiSelectField, PhoneField, RichTextField, SelectField,
ServicesOfferedPicker, SocialLinksField, SuperCategoryField, SwitchField, TagsField; LinkedHostsField is Duncit-only),
`portals/crm/src/forms/validation/*` (3), `portals/crm/src/forms/useLeadFormSubmit.ts`, `portals/crm/src/forms/flattenErrors.ts`,
`portals/crm/src/hooks/useLeadEditorFlow.ts`, `portals/crm/src/hooks/useLeadDuplicates.ts`,
`portals/crm/src/hooks/useCrmStaffSearch.ts`, `portals/crm/src/components/lead-duplicates/LeadDuplicateCheck.tsx`,
`portals/crm/src/components/LeadFormActions.tsx`, `portals/crm/src/components/FormAccordion.tsx`,
`portals/crm/src/components/SocialLinksRows.tsx`; server `server/src/modules/crm/prospectLead/`,
`server/src/modules/crm/crmUser/`, `server/src/modules/crm/leadDuplicate/`.

Screens (react-hook-form + zod, validate on change; accordion sections show an error count, the first one open)
- [x] 1 Profile:
  - creator: category (required), creator name (required, 2-120), handle (max 80), primary platform (select from
    config), city and area (location fieldset, optional);
  - community: category (required), community name (required, 2-120), community type, platform, community link
    (max 2048), city and area.
- [x] 2 Contacts (`ContactsField.tsx`): rows; row 1 is "Primary Contact"; "Add Another Contact"; at least one row;
  each row has name (max 80), role (max 80), mobile and WhatsApp (`PhoneField.tsx`: 14 country codes, default +91,
  pattern `[0-9+\-\s]{0,20}`), email (optional, valid). The same phone (last 10 digits, at least 7) or email may not
  repeat inside one lead.
- [x] 3 Reach / details:
  - creator: niches (tags), followers count (whole), engagement rate (0-100, decimals), profile links (tags),
    collaboration types (multi-select), rate card (max 500, multiline);
  - community: member count (whole), meetup frequency (select), interests (tags), partnership interests (tags).
- [x] 4 Website: http(s) or www, max 2048.
- [x] 5 Social: Instagram link (max 2048); other links as rows of name (max 60) and URL (http(s), required when a name
  is set); at most 20 rows.
- [ ] 6 Services offered: catalogue titles filtered by category and lead type; an "Other" row needs a custom name
  (max 80); each with a description (max 500).
- [ ] 7 Photo, tags and custom fields: profile photo (circle crop, PNG/JPG up to 8 MB); tags (free text, lowercased,
  de-duplicated); custom fields for the type (group 6).
- [x] 8 Tracking: lead source (select); assignee (`AssigneeField.tsx`: searchable CRM staff picker storing
  `assigned_user_id` and `assigned_to`, showing an old free-text owner in the hint); status (stages in order, earlier
  ones disabled, required); priority (required, default Medium); next follow-up (date picker); notes (multiline).
- [x] Defaults: status "New", priority "Medium", one empty contact row.
- [x] Live duplicate check (`LeadDuplicateCheck.tsx`): 500 ms after typing, over phones (at least 7 digits), emails
  and website; lists matching leads of any type with links.
- [x] Actions (`LeadFormActions.tsx`): Cancel, "Save & Continue" (stays; a new lead's URL becomes `/:id`), Save
  (back to where the user came from, or to the detail page); a toast "Lead created/updated"; after a failed submit an
  error summary Alert lists every field error.

Server behaviour
- [x] Create: normalise input (numbers blank to null, at least 0), apply assignee (must be an active user with a CRM
  role, else refused), status from the type's first stage when absent, refuse duplicates across all types, save, then
  refresh the quality score.
- [x] Update: forward-only status; duplicate check only on added values; unset the geo point when city, area or map
  link change; refresh the quality score.
- [ ] Delete: also removes the lead's media and quality data.
- [x] Staff search (`crmUser`): active users holding a CRM role; default 20, max 50 results; ids lookup max 100.

MCP
- Duncit: `crm_create_creator_lead`, `crm_update_creator_lead`, `crm_creator_lead`, `crm_create_community_lead`,
  `crm_update_community_lead`, `crm_community_lead`, `crm_crm_lead_duplicates`, `crm_crm_assignable_users`,
  `crm_crm_users_by_ids`.
- [x] dashapp: `crm_get_lead` (read, with contacts, social, services, custom values), `crm_create_lead` (write, same
  validation and duplicate refusal), `crm_update_lead` (write, version-checked), `crm_list_staff` (read),
  `crm_assign_lead` (write).

dashapp today
- leads module form in `ui/src/records/RecordDialog.tsx` + `ui/src/records/FieldInput.tsx`, `ui/src/kit/FormDialog.tsx`,
  `portals/crm/server/src/rules.rs` (duplicate rules, `check_custom`).
- Status: shallow.
- Gaps: flat dialog instead of a sectioned page; one email/phone/WhatsApp instead of contact rows; no per-type field
  sets (handle, platform, followers, engagement, collaboration types, rate card, profile links, community type,
  members, meetup frequency, interests, partnership interests); no social link rows, services offered, profile photo or
  category; owner is free text, not a staff picker; no country-code phone input; no live duplicate panel; no
  "Save & Continue"; no error summary.

Size: 45 Duncit components.

---

## 9. Lead detail page (`lead-detail`)

Routes: `/creator-leads/:id/view`, `/community-leads/:id/view` (and the venue/host/ecomm detail pages, generic part).
Sources: `portals/crm/src/pages/prospect-leads/*` (ProspectLeadDetailPage), `portals/crm/src/components/LeadTabs.tsx`,
`LeadDetailCard.tsx`, `LeadStatTile.tsx`, `StatusChips.tsx`, `LeadContactActions.tsx`, `DynamicValuesView.tsx`,
`ExternalLink.tsx`, `SocialLinksRows.tsx`, `leadSocialTab.tsx`, `leadServicesTab.tsx`, `leadCampaignsTab.tsx`,
`ServicesGrid.tsx`, `contacts-tab/ContactCard.tsx`, `contacts-tab/index.tsx`, `user-details/UserDetailsDialog.tsx`,
`MapEmbed.tsx` (all under `portals/crm/src/components/`), `portals/crm/src/api/leadCampaigns.gql.ts`.

Screens
- [x] Back button (returns to the list with its state).
- [x] Hero card: avatar photo; name as h1; chips for status, priority, city, lead type, category; `#tags`.
- [x] Contact actions (`LeadContactActions.tsx`): split Call button (call window, or AI call), WhatsApp (`wa.me` link),
  Email (opens compose); each disabled with a reason when the contact detail is missing.
- [ ] Ask AI button (group 17), Edit button, large quality ring (opens the quality tab).
- [x] Stat tiles: creator followers (hint platform) and collaboration types count; community members and meetup
  frequency; both: next follow-up with the assignee as hint.
- [x] Tabs in the URL (`?selectedtab=`), only the active tab rendered: overview, quality (group 10), contacts (with
  count), social, services, media (group 16), verification (excluded), external surveys (group 19), custom fields,
  reminders (group 15), manual logs (group 14), campaigns, communications (group 11), chats (group 18); venue/host/ecomm
  add website pages (group 22) and survey (group 19).
- [x] Overview tab: profile rows per type; location (city, area, map embed when a map link exists); online presence
  (website, Instagram, other links); tracking card (source, assignee, follow-up, created, updated, notes).
- [x] Contacts tab: a card per contact (name, role, phone, WhatsApp, email with badge) with call and email buttons.
- [x] Social tab: read-only links list with network icons.
- [x] Services tab: grid of services offered with descriptions.
- [ ] Campaigns tab: campaigns the lead was part of, with a summary and per-campaign events (sent, opened, clicked,
  replied) from `leadCampaigns`, `leadCampaignSummary`, `leadCampaignEvents`.
- [x] Custom fields tab: values view (group 6).
- [x] User details dialog: opened from author links in logs.

Server behaviour
- [x] One detail query returns the lead with contacts, resolved assignee name, stage list and quality summary.
- [x] Campaign history read from the marketing side by lead id.

MCP
- Duncit: `crm_creator_lead`, `crm_community_lead`, campaign queries `crm_lead_campaigns`, `crm_lead_campaign_summary`,
  `crm_lead_campaign_events`.
- [x] dashapp: `crm_get_lead` (read, full detail), `crm_lead_campaigns` (read).

dashapp today
- `portals/crm/web/src/LeadDetail.tsx` (423 lines): cards Pipeline stage, Overview, Lead quality, Custom fields,
  Reminders, Calls, Stage history, Call scripts, Email templates; route `leads/{id}` returns lead, stages, fields,
  quality, history, reminders, 50 calls, scripts, templates, duplicates, email status.
- Status: shallow.
- Gaps: no hero with contact actions; no URL tabs (one long page); no stat tiles; no contacts, social, services,
  campaigns tabs; no map embed; no Ask AI; no user details dialog.

Size: 22 Duncit components.

---

## 10. Lead quality tab (`lead-quality-tab`)

Route: detail `?selectedtab=quality`. Sources: `portals/crm/src/components/lead-quality-tab/*` (23),
`portals/crm/src/forms/lead-evidence/*` (5), `portals/crm/src/components/lead-quality/*` (2),
`portals/crm/src/api/leadQuality.gql.ts`; server `server/src/modules/crm/leadQuality/`. The score model and its settings
page are covered in the quality settings file of this folder; this group is the per-lead tab.

Screens
- [x] Summary: large ring; classification; qualification; verification; counts of items passed / failed / pending;
  potential score; score at which it qualifies; completeness %; intel checked at; scored at.
- [x] Actions: Recalculate; Reverify (Instagram, Maps, website); Deep verification; Preview changes (dialog with
  "use external checks" and "draft model" switches, before/after per item, nothing saved). dashapp: Reverify covers maps, website and social; the preview external switch is shown disabled because a preview never calls out.
- [x] Gates list (pass/fail per gate, which gate blocks qualification).
- [x] Breakdown table: criterion, max, earned, status; expandable items with points, status, check type, threshold,
  guidance and "Record evidence".
- [x] Item evidence panel: evidence text, source, more sources, notes, conflict, provenance, freshness, decided by.
- [x] Diagnostics split into "API trouble" (provider errors, never counted against the lead) and "evidence".
- [x] Instagram findings block. dashapp: generalised to maps-listing and social-profile findings.
- [x] History of up to 200 score events.
- [x] Notices: not scored yet, stale score, skipped checks, failure.
- [x] Evidence form (`forms/lead-evidence/*`): decision VERIFIED / FAILED / PENDING; evidence 3-1000 chars (required
  unless PENDING); source URL http(s) max 500; notes max 1000; server refusals listed under the form.

Server behaviour
- [x] Recalculate one lead; reverify with external providers; deep verification job; preview without saving;
  evidence saved with who decided and when; history appended on every change.

MCP
- Duncit: `calculate_lead_quality_score`, `get_lead_quality_details`, `verify_lead_evidence`,
  `get_lead_verification_diagnostics`, `preview_lead_quality_recalculation` (hand-written), plus generated
  `crm_*` quality queries.
- [x] dashapp: `crm_lead_quality` (read: summary, gates, breakdown, evidence, diagnostics, history),
  `crm_recalculate_lead_quality` (write), `crm_preview_lead_quality` (read), `crm_record_evidence` (write),
  `crm_reverify_lead` (write, starts a job).

dashapp today
- "Lead quality" card in `portals/crm/web/src/LeadDetail.tsx` with `EvidenceDialog`; routes `leads/{id}/evidence`,
  `leads/{id}/checks`, `quality/*`; `portals/crm/server/src/quality.rs` (1633 lines), `checks.rs`.
- Status: shallow.
- Gaps: no gates view, expandable breakdown, diagnostics split, Instagram findings, history list, preview dialog or
  deep verification; no MCP tools.

Size: 30 Duncit components.

---

## 11. Communications log (`communications-log`)

Route: detail `?selectedtab=communications`. Sources: `portals/crm/src/components/CommsLogsSection/*` (6),
`portals/crm/src/api/comms.gql.ts`; server `server/src/modules/crm/communicationLog/`.

Screens
- [x] Filter chips All / Email / Call with counts; search with a 300 ms debounce; refreshes live when a call event
  arrives on the call socket.
- [x] Row: status icon; subject (email) or "Call to <number>"; status chip; carrier/provider chip; contact and time;
  email badge; error text when failed.
- [x] Call details: from number, cost, billed seconds, hangup cause; transcript by speaker segments or plain text;
  "Get transcript" / "Retry"; recording player.
- [x] Call summary card: Generate / Retry; summary, sentiment, outcome, key points, follow-ups, "reminder created" chip.

Server behaviour
- [x] Every email and call from the CRM writes a communication log (SENT / INITIATED / FAILED) and an activity entry.
- [x] `communicationLogs(filter, limit, offset)`, `communicationLog(id)`.
- [ ] Transcript request from the carrier's recording.
- [x] Summary job: claimed with a 5-minute lease; the automatic run after a call never redoes a READY summary; at most
  one follow-up reminder per log, only for a valid future date.

MCP
- Duncit: `crm_communication_logs`, `crm_request_communication_transcript`, `crm_summarize_communication_log`.
- [x] dashapp: `crm_list_communications` (read, by lead and channel), `crm_get_communication` (read),
  `crm_request_transcript` (write), `crm_summarize_communication` (write).

dashapp today
- calls module (`portal.json` `calls`), "Calls" card on the detail page; no email log per lead other than the latest
  email status.
- Status: missing.
- Gaps: everything above.

Size: 7 Duncit components.

---

## 12. Email compose (`email-compose`)

Sources: `portals/crm/src/components/ContactComposeDialog.tsx`, `portals/crm/src/components/compose/*` (5),
`portals/crm/src/components/CommsProviderSelect.tsx`, `portals/crm/src/components/email/VariablesValuesEditor.tsx`,
`portals/crm/src/config/leadVariables.ts`; server `server/src/modules/crm/prospectLead/` (`emailCrmLeadContact`),
`server/src/modules/crm/commsProvider/`.

Screens
- [x] Floating compose window (Gmail style): bottom-right, draggable, minimise / maximise / close, not modal (the page
  stays usable).
- [x] Provider select: active email providers, the default pre-selected (`commsProviderOptions`).
- [x] To with the email status badge; subject defaults to "Regarding <lead name>".
- [x] Body mode Template / Simple text / Rich text:
  - Template: pick a template; every `{{placeholder}}` is pre-filled from the lead (`leadVariables.ts`); a variables
    editor; server render (MJML) 500 ms after a change; preview in a sandboxed iframe; the template's attachments are
    sent too;
  - Simple text: escaped and converted to HTML;
  - Rich text: rich text editor.
- [x] Send; errors shown in the window; on success a toast and the communications tab refreshes.

Server behaviour
- [x] Send through the chosen provider, then write the communication log and an activity entry.

MCP
- Duncit: `crm_email_crm_lead_contact`, `crm_comms_provider_options`.
- [x] dashapp: `crm_send_lead_email` (write: lead, contact, provider, template or body, variables),
  `crm_render_template` (read).

dashapp today
- route `templates/render`; "Email templates" card on the detail page renders a template for the lead.
- Status: missing (render only, no send to one lead).
- Gaps: compose window, provider pick, modes, send, logging.

Size: 9 Duncit components.

---

## 13. Lead calls (`lead-calls`)

Sources: `portals/crm/src/components/call/*` (7), `portals/crm/src/components/call-window/*` (18),
`portals/crm/src/hooks/useCallReconcile.ts`, `portals/crm/src/hooks/useCallSocket.ts`, `portals/crm/src/lib/callSocket.ts`,
`portals/crm/src/api/call.gql.ts`; server `server/src/modules/crm/call/`, `server/src/modules/crm/commsProvider/`.

Screens
- [x] One global call window (CallSessionProvider): floating, minimise / maximise / close; closing during a live call
  asks first; survives navigation; a live call is restored after a page reload.
- [x] Setup panel: carrier pick (Twilio / Vobiz in Duncit; dashapp uses its integrations providers); From number, To
  number, agent number; recording and transcription chips with a consent note; Start disabled until ready; a notice
  when the carrier is not set up.
- [ ] Live panel: status, clock, Mute, Hold (only where the carrier supports it), End; live transcript with search;
  "Call again".
- [ ] AI call dialog: active call prompt, carrier, voice, model; animated call stage.

Server behaviour
- [x] Start a portal call, control it (mute, hold, end), reconcile its state; carrier webhooks update status; status
  pushed to the browser over a socket, with a reconcile poll as fallback.
- [ ] AI call: the call prompt drives a voice agent (realtime speech-to-text and text-to-speech).
- [x] Every call writes a communication log (group 11).

MCP
- Duncit: `crm_start_crm_portal_call`, `crm_control_crm_call`, `crm_start_crm_ai_call`, `crm_reconcile_crm_call`,
  `crm_crm_call_setup`, `crm_crm_call_from_number`, `crm_call_crm_lead_contact`.
- [ ] dashapp: `crm_call_setup` (read), `crm_start_call` (write), `crm_control_call` (write), `crm_start_ai_call`
  (write), `crm_call_status` (read).

dashapp today
- calls module (contact, phone, lead, script, agentPhone, status, sentAt, error, notes), call scripts module,
  "Calls" and "Call scripts" cards on the detail page; `portals/integrations` providers.
- Status: shallow.
- Gaps: no call window, live status, mute/hold, transcript, recording, AI call or socket push.

Size: 29 Duncit components.

---

## 14. Manual logs (`manual-logs`)

Route: detail `?selectedtab=manual-logs`. Sources: `portals/crm/src/components/ManualLogsTab.tsx`,
`portals/crm/src/components/ManualLogsTab/*` (9); server `server/src/modules/crm/manualLog/`.

Screens
- [x] Range select: all, today, last 7 days, last 30 days.
- [x] Composer: optional title (max 200); rich-text body (required, max 100,000); @mention CRM staff.
- [x] Logs grouped by day with a count per day; each card shows the author (link to user details), time, an "edited"
  chip, edit and delete when allowed (author or SUPER_ADMIN).
- [x] Deleted logs stay as "This log was deleted".
- [x] History per log: Created / Updated / Deleted entries.

Server behaviour
- [x] Logs are NOTE entries in the lead's activity log, plus NOTE_CREATED / NOTE_UPDATED / NOTE_DELETED audit entries;
  soft delete; retries on a version conflict.
- [x] Only newly mentioned active staff are emailed: subject "<author> mentioned you on <lead>"; best effort.

MCP
- Duncit: `crm_add_crm_manual_log`, `crm_update_crm_manual_log`, `crm_delete_crm_manual_log`.
- [x] dashapp: `crm_list_lead_notes` (read), `crm_add_lead_note` (write), `crm_update_lead_note` (write),
  `crm_delete_lead_note` (write).

dashapp today
- a single `notes` long-text field on the lead; `ui/src/sections/ActivitySection.tsx` exists at portal level.
- Status: missing.
- Gaps: everything above.

Size: 10 Duncit components.

---

## 15. Reminders (`reminders`)

Routes: `/reminders`, detail `?selectedtab=reminders`. Sources: `portals/crm/src/pages/reminders/index.tsx`,
`portals/crm/src/components/calendar/*` (6: CalendarSection, EventPill, EventDrawer and views),
`portals/crm/src/components/reminders-tab/*` (3: list, ReminderFormDialog), `portals/crm/src/api/reminders.gql.ts`;
server `server/src/modules/crm/reminder/`.

Screens
- [ ] Calendar page: views day, week, month, year, upcoming (next 60 days); previous / today / next; title text for the
  range.
- [x] Filters: type (All or a lead type; Duncit only offers venue and host, dashapp offers every type) and status
  (All / Pending / Done); Add button.
- [x] Events: reminders (editable) plus every lead's next follow-up date (read-only).
- [x] Month cell shows 3 events and "+N more".
- [x] Event pill colours: overdue or now red, within 24 h yellow, later green, done grey.
- [x] Event drawer: title, date, lead type, status, "from" lead, notes; Open lead, mark done / pending, edit, delete.
- [x] Reminders tab on a lead: list with a done toggle (strike-through), due date and notes, edit, delete (confirm).
- [x] Reminder form dialog: title (required), due date-time (default now, must be valid), notes.

Server behaviour
- [x] List with filters from / to / status / lead type / lead id, sorted by due date.
- [x] Create needs title and due date; a reminder without a lead is GENERAL.
- [x] Fields: entity type (lead types + GENERAL), lead id, title, due at, notes, status PENDING / DONE, assigned to,
  created by.
- [x] Toggle done; update; delete.

MCP
- Duncit: `crm_crm_reminders`, `crm_create_crm_reminder`, `crm_update_crm_reminder`,
  `crm_toggle_crm_reminder_done`, `crm_delete_crm_reminder`.
- [x] dashapp: generic record tools already cover the reminders module; add `crm_calendar` (read: reminders plus
  follow-ups for a range) and `crm_toggle_reminder` (write).

dashapp today
- reminders module (title, dueAt, lead, status, assignedTo, notes); `portals/crm/web/src/Reminders.tsx` (list + status
  select + `ui/src/kit/MonthCalendar.tsx`); "Reminders" card with an add dialog on the detail page.
- Status: shallow.
- Gaps: month view only; no day, week, year or upcoming views; no type filter; lead follow-up dates are not on the
  calendar; no urgency colours; no event drawer; no edit or delete from the lead's list.

Size: 10 Duncit components.

---

## 16. Lead media (`lead-media`)

Route: detail `?selectedtab=media` ("Logos & Images"). Sources: `portals/crm/src/components/lead-media/*` (5),
`portals/crm/src/components/image-library/*` (6), `portals/crm/src/forms/media-name/*` (5),
`portals/crm/src/lib/useImageUploads.ts`, `portals/crm/src/api/leadMedia.gql.ts`; server
`server/src/modules/crm/leadMedia/`.

Screens
- [x] Two groups, LOGO and IMAGE, each a grid.
- [ ] Upload (png, jpeg, webp, gif, svg), with progress; preview; replace; rename (name form); move to the other
  group; delete (confirm).
- [x] Limit per lead and group; the upload is refused past it.

Server behaviour
- [x] Files stored in the image service; records hold group, name, url, size, type; deleted with the lead.

MCP
- Duncit: `crm_crm_lead_media`, `crm_add_crm_lead_media`, `crm_update_crm_lead_media`, `crm_delete_crm_lead_media`.
- [x] dashapp: `crm_list_lead_media` (read), `crm_add_lead_media` (write, from an uploaded file id or URL),
  `crm_update_lead_media` (write), `crm_delete_lead_media` (write).

dashapp today
- engine files (`engine/src/files.rs`) and `ui/src/records/FileInput.tsx`, `FileChips.tsx`; no lead media.
- Status: missing.

Size: 16 Duncit components.

---

## 17. Ask AI about a lead (`ask-ai`)

Sources: `portals/crm/src/components/ask-ai/*` (10), `portals/crm/src/api/askAi.gql.ts`; server
`server/src/modules/crm/leadAi/`.

Screens
- [x] Persistent right drawer, 420 px wide; the page shifts its margin so both stay usable.
- [x] Header: new conversation, close.
- [x] Context panel: sources used (notes, activity, emails, calls, reminders, website) with item counts, tokens and a
  "trimmed" flag.
- [x] Message list with starter suggestions and a "thinking" status.
- [x] Composer: max 4000 chars; Enter sends; voice input (mic).
- [x] Proposals (at most 3 per answer), each with Dismiss: EMAIL_DRAFT (opens compose with the draft),
  CREATE_REMINDER (create or edit first), UPDATE_REMINDER (apply); status PROPOSED / DONE / DISMISSED.

Server behaviour
- [x] Thread per lead and user; last 20 turns sent; context per source with a character budget; row limits notes 40,
  activity 40, emails 25, calls 15, reminders 50, website pages 15; each entry cut at 1200 chars; invalid proposals
  dropped.

MCP
- Duncit: `crm_crm_lead_ai_thread`, `crm_ask_crm_lead_ai`, `crm_set_crm_lead_ai_action_status`,
  `crm_clear_crm_lead_ai_thread`.
- [x] dashapp: `crm_lead_context` (read: the same assembled context, so an MCP client can reason itself),
  `crm_ask_lead_ai` (write), `crm_clear_lead_ai` (write).

dashapp today: nothing. Status: missing.

Size: 10 Duncit components.

---

## 18. Social chats on a lead (`social-chats`)

Route: detail `?selectedtab=chats`. Sources: `portals/crm/src/components/social-chats/*` (10). Data comes from the
marketing side's social inbox (`socialChatHistory`, `socialChatHistoryThread`).

Screens
- [x] Read-only list of social direct-message threads matched to the lead by handle, phone, email or a marketing lead
  link; networks Instagram, Facebook, Threads, YouTube, LinkedIn, X.
- [x] Each thread: network, participant, last message, AI score and label HOT_LEAD / INTERESTED / SUPPORT / COMPLAINT /
  GENERAL / SPAM; open shows the messages.

Server behaviour
- [x] Match rules HANDLE / PHONE / EMAIL / MARKETING_LEAD; read only.

MCP
- Duncit: generated tools for `socialChatHistory`, `socialChatHistoryThread`.
- [x] dashapp: `crm_lead_social_threads` (read), `crm_lead_social_thread` (read). Needs the marketing portal's social
  inbox to expose a read API by match keys (no cross-portal coupling: call it over HTTP).

dashapp today: nothing. Status: missing.

Size: 10 Duncit components.

---

## 19. Lead surveys and form responses (`lead-surveys`)

Routes: `/s/:token` (public, no sign-in), venue/host/ecomm detail survey tab, detail `?selectedtab=external-surveys`.
Sources: `portals/crm/src/pages/public-survey/index.tsx`, `portals/crm/src/pages/public-survey/queries.ts`,
`portals/crm/src/components/lead-survey/*` (7), `portals/crm/src/components/external-surveys/*` (6). GraphQL lives in
the `onboarding` category (`leadSurveyTypeDefs`).

Screens
- [x] Public survey page: branding logo and name; invalid-link error; "already submitted" state; stepper with one step
  per SECTION; question types TEXT, TEXTAREA, MCQ single and multi; required check "Please answer <label>"; Back / Next /
  Submit; thank-you state.
- [x] Survey tab on a lead: pick category and sub-category (selects which survey); "Fill manually" (same stepper in a
  dialog); "Generate link" (copied to the clipboard); entries table (source MANUAL / LINK / APP, status, generated at,
  submitted at); revoke link; delete entry (confirm).
- [x] External surveys tab: responses from the public website's survey forms matched to the lead by email; read only.
  Generic form: "form responses matched by email".

Server behaviour
- [x] Link token per lead and survey; one submission per token; revoked tokens refused; responses saved against the
  lead.

MCP
- Duncit: `onboarding_lead_survey_by_token`, `onboarding_submit_lead_survey_by_token`, `onboarding_lead_survey`,
  `onboarding_save_lead_survey_response`, `onboarding_generate_lead_survey_link`, `onboarding_revoke_lead_survey_link`,
  `onboarding_delete_lead_survey_entry`.
- [x] dashapp: `crm_list_lead_surveys` (read), `crm_save_survey_response` (write), `crm_create_survey_link` (write),
  `crm_revoke_survey_link` (write), `crm_delete_survey_entry` (write), `crm_lead_form_responses` (read).

dashapp today: nothing (no public, no-login page type for a portal). Status: missing.

Size: 15 Duncit components.

---

## 20. Audience, lists and broadcasts (`audience-broadcasts`)

Routes: `/user-leads`, `/user-leads/:id`, `/user-leads/broadcasts/:id`. Sources: `portals/crm/src/pages/user-leads/*`
(49), `portals/crm/src/components/wa-shared/*` (35), `portals/crm/src/forms/wa-add-leads/*`, `wa-ai-filter/*`,
`wa-broadcast/*`, `wa-bulk-edit/*`, `wa-lead-edit/*`, `wa-lead-list/*`, `wa-message/*`, `wa-safety/*`; server
`server/src/modules/crm/whatsapp/`.

Generic part kept; dropped: the OpenWA WhatsApp Web transport, pairing, group extraction and number status checks
(Duncit-only, and the `/tools/whatsapp*` pages belong to the tools file).

Screens
- [ ] Stats: total contacts, communities, groups, contacts with replies (dashapp: total, replied, converted,
  opted out).
- [ ] Contacts table: name / push name, phone, stage, city, area, country, user type, tags (+ AI tags), source groups,
  communities, matched account, "left out" (opted out or do-not-campaign), number status.
- [ ] Quick filter chips; advanced filter drawer: rules (max 20) in groups (max 5), values per rule max 100, AND / ANY,
  live matching count; AI filter from a sentence.
- [ ] Bulk bar: edit, tag, send, export, delete; select a range of rows or "all matching".
- [ ] Create, edit and delete a contact; import; "Clean data" (invalid phones, de-duplicate).
- [ ] Lists tab: manual lists, saved-filter lists, AI-suggested lists.
- [ ] Contact detail: tabs overview, insight (AI), edit.
- [ ] Broadcasts: list and detail; status DRAFT / RUNNING / PAUSED / DONE / CANCELLED; actions START / PAUSE / RESUME /
  CANCEL; START needs an explicit "I agree" checkbox; counters sent, pending, failed, skipped, replied, days left;
  recipients table; preview; AI "write message".
- [ ] Safety settings: daily caps, quiet hours, a random gap between sends, auto-pause when opt-outs pass 5%;
  "Pause all".

Server behaviour
- [ ] Limits: broadcast name 120 chars; at most 10,000 recipients.
- [ ] Sender tick every 10 s honouring caps, quiet hours and gaps; replies and opt-outs update counters and the
  contact.
- [ ] AI tagging job over contacts; AI insight per contact.

MCP
- Duncit: `crm_wa_user_leads`, `crm_wa_user_lead`, `crm_wa_lead_stats`, `crm_wa_lead_facets`, `crm_wa_lead_lists`,
  `crm_wa_count_leads`, `crm_wa_broadcasts`, `crm_wa_broadcast`, `crm_wa_broadcast_recipients`,
  `crm_wa_preview_broadcast`, `crm_wa_safety`, `crm_wa_create_user_lead`, `crm_wa_update_user_lead`,
  `crm_wa_delete_user_lead(s)`, `crm_wa_import_user_leads`, `crm_wa_clean_data`, `crm_wa_save_lead_list`,
  `crm_wa_delete_lead_list`, `crm_wa_bulk_update_leads`, `crm_wa_create_broadcast`, `crm_wa_set_broadcast_status`,
  `crm_wa_pause_all_broadcasts`, `crm_wa_save_safety`, `crm_wa_ai_filter`, `crm_wa_ai_suggest_lists`,
  `crm_wa_ai_write_message`, `crm_wa_ai_lead_insight`, `crm_wa_start_ai_tagging`; denied `waSaveConfig`,
  `waGenerateApiKey`, `waMessageMedia`.
- [ ] dashapp: `crm_count_audience` (read, filter rules), `crm_save_list` / `crm_delete_list` (write),
  `crm_bulk_update_leads` (write), `crm_preview_broadcast` (read), `crm_queue_broadcast` / `crm_set_broadcast_status`
  (write, needs confirmation), `crm_broadcast_recipients` (read), `crm_get_safety` / `crm_save_safety`.

dashapp today
- contacts module; broadcasts and broadcast-messages modules; `portals/crm/web/src/Broadcasts.tsx`; routes
  `broadcasts/{id}/preview|queue|cancel`; leads `doNotContact`.
- Status: shallow.
- Gaps: no filter builder, saved lists, bulk actions or "all matching" selection; no pause / resume; no "I agree" step;
  no safety caps, quiet hours, gaps or opt-out alarm; no recipients counters by status; no AI filter, tagging, insight or
  message writer; no MCP tools beyond generic records.

Size: 82 Duncit components.

---

## 21. Lead import and AI fill (`lead-import-ai-fill`)

Sources: `portals/crm/src/components/ExcelImportDialog.tsx`, `portals/crm/src/components/import/ColumnMappingStep.tsx`,
`portals/crm/src/components/import/ImportResultView.tsx`, `portals/crm/src/components/FillWithAiDialog.tsx`,
`portals/crm/src/components/ai-records/AiRecordsTable.tsx`, `portals/crm/src/components/ai-records/aiLeadInput.ts`,
`portals/crm/src/config/importFields.ts`, `portals/crm/src/forms/aiPrefill.ts`, `portals/crm/src/api/excel.gql.ts`.
Used from the venue, host and ecomm list toolbars in Duncit; dashapp should offer it for every lead type.

Screens
- [ ] Import dialog steps: file, map, done. Accepts .xlsx, .xls and .csv; the server reads the headers; columns are
  matched automatically and can be changed; required fields must be mapped before import; result shows inserted,
  failed and an error per row; "Download template".
- [ ] Export the current table to Excel.
- [ ] Fill with AI: paste free text (a list, a page, notes); the AI returns several records; an editable grid to fix
  them; create all, with a per-row error list.

Server behaviour
- [ ] Inspect (headers and sample rows), import (validates each row like a normal create, duplicates refused per row),
  export, template; AI parse returns records shaped like the create input.

MCP
- Duncit: `crm_crm_excel_inspect`, `crm_crm_excel_import`, `crm_crm_excel_export`, `crm_crm_excel_template`,
  `crm_ai_parse_crm_leads`.
- [ ] dashapp: `crm_import_leads` (write, rows + mapping), `crm_export_leads` (read), `crm_parse_leads_from_text`
  (read).

dashapp today
- `portals/crm/web/src/Import.tsx` and `portals/crm/web/src/csv.ts` (CSV only, header matching by normalised name),
  route `tools/import` (row cap, duplicate refusal per row, per-row errors).
- Status: shallow.
- Gaps: no Excel files; no mapping step the user can change; no template download; no export; no AI fill.

Size: 9 Duncit components.

---

## 22. Website pages on a lead (`website-pages`)

Route: venue/host/ecomm detail `?selectedtab=website`. Sources: `portals/crm/src/components/website-pages-tab/*`
(PageContentDialog, ScrapeDialog, WebsitePageRow, WebsitePagesTable, index), `portals/crm/src/components/MapEmbed.tsx`,
`portals/crm/src/api/websitePages.gql.ts`; server `server/src/modules/crm/websitePage/`.

Screens
- [x] Scrape dialog: page limit (capped by `CRM_WEBSITE_SCRAPE_LIMIT`); discovers the site's pages.
- [x] Pages table: URL, title, fetched state; fetch content per page or for all (one after another); view content
  dialog; delete.
- [x] Map embed of the lead's location (Google Maps embed, no API key).

Server behaviour
- [x] Crawl limited to the lead's domain; page content stored as text for Ask AI and quality checks.

MCP
- Duncit: `crm_crm_website_pages`, `crm_crm_website_pages_table`, `crm_crm_scrape_website_pages`,
  `crm_crm_fetch_website_page_content`, `crm_crm_delete_website_page`.
- [x] dashapp: `crm_list_website_pages` (read), `crm_scrape_website` (write, job), `crm_fetch_page_content` (write),
  `crm_delete_website_page` (write).

dashapp today: nothing. Status: missing.

Size: 6 Duncit components.

---

## Excluded routes

| Route | Reason |
|---|---|
| `/venue-leads`, `/venue-leads/new`, `/venue-leads/:id`, `/venue-leads/:id/view` | Duncit venue domain (amenities, event suitability, matched venue account); generic parts are in groups 7-22. |
| `/host-leads`, `/host-leads/new`, `/host-leads/:id`, `/host-leads/:id/view` | Duncit host domain (host type, linked hosts, matched host account); generic parts are in groups 7-22. |
| `/ecomm-leads`, `/ecomm-leads/new`, `/ecomm-leads/:id`, `/ecomm-leads/:id/view` | Duncit e-commerce seller domain; generic parts are in groups 7-22. |
| `/venue-leads/services`, `/host-leads/services`, `/ecomm-leads/services` | Redirects to Duncit's services-offered data page (data file). |
| `/download-app`, `/download-app/settings` | Duncit's own CRM mobile app builds (APK/AAB/IPA) and its security switch. |
| `/user-leads` OpenWA parts (pairing, group extraction, number checks) | Duncit's WhatsApp Web transport; the generic audience and broadcasts are group 20. |
| `/tools/whatsapp`, `/tools/whatsapp-groups` | OpenWA lead generator; belongs to the tools file. |
| `/tools/email-verifier`, `/tools/move-leads` | Covered in the tools file. |
| `/lead-research`, `/lead-quality/analytics`, `/settings/lead-quality` | Covered in the research and quality files. |
| `/email-templates*`, `/call-prompts` | Covered in the email templates and call prompts files. |
| `/data/services-offered`, `/data/venues/amenities`, `/data/venues/event-suitability` | Covered in the data file; venue lists are Duncit-only. |
| Detail tab `verification` (`components/lead-verification-tab`) | Shows the matched Duncit member account's KYC. |
| Matched-user columns and box (`components/MatchedUserBox.tsx`, Devices and Last activity columns) | Links a lead to a Duncit app account. |
| `LinkedHostsField` in lead forms | Duncit venue-to-host links. |

---

## Shared building blocks dashapp still lacks

Checked against `ui/src` (charts, kit, records, sections, shell) and `engine/src` (aggregate, auth, calendar, catalog,
config, def, error, events, extension, files, http, mcp, ratelimit, reactions, records, seal, tenancy, values).

Engine
- [ ] Extension MCP tools for the CRM: the engine supports `McpTool::read/write`, but the CRM extension registers none.
- [ ] Per-lead-type pipelines: stage lists keyed by lead type in `stages.rs` and the funnel, dashboard and pipeline
  routes.
- [ ] Forward-only stage moves with an `allowed` list.
- [ ] Geo search: a stored point per record, a 2dsphere index and a near query with distance.
- [ ] Background jobs with progress, cancel and retry, listed in a jobs drawer (recalculate scores, deep verify,
  scrape, AI tagging, import).
- [ ] Live push to the browser (socket or server-sent events) for call status and job progress.
- [ ] AI provider service with prompt keys, strict JSON answers and usage limits (funnel insights, stage suggest,
  Ask AI, AI fill, AI filter).
- [ ] Staff directory: users of the org who hold a CRM role, searchable, used for assignee refs.
- [ ] Mention notifications by email.
- [ ] Image groups per record (logo / image) on top of `files.rs`.
- [ ] Excel read and write (xlsx) for import, export and templates.
- [ ] Rate-limited sender with caps, quiet hours and random gaps for broadcasts.
- [ ] Per-user saved table views and dashboard layouts.
- [ ] Public, no-login token pages for a portal (surveys).
- [ ] Communication log store shared by email and calls, with transcripts and AI summaries.

UI
- [ ] Data table with saved views, column chooser, bulk select (range and "all matching"), bulk actions, Excel/CSV
  export, enum / date / number column filters (`RecordTable.tsx` has none of these).
- [ ] Detail page layout with a hero card and URL tabs (`?selectedtab=`), only the active tab rendered.
- [ ] Rich-text editor with @mentions.
- [ ] Floating, draggable, minimisable window (compose, call).
- [ ] Persistent side drawer that shifts the page (Ask AI).
- [ ] Customisable dashboard grid (drag, resize, save per user, reset, PNG export).
- [ ] Funnel chart (SVG trapezoids with phase brackets) and doughnut / polar charts.
- [ ] Full calendar with day, week, month, year and agenda views and an event drawer (`MonthCalendar.tsx` is month only).
- [ ] Survey stepper (sections as steps; text, textarea, single and multi choice).
- [ ] Filter builder (rules, groups, AND / ANY, live count).
- [ ] Staff picker (Autocomplete over the staff directory).
- [ ] Phone input with a country-code select.
- [ ] Repeating row editors (contacts, social links, services) with per-row validation.
- [ ] Sectioned form page (accordion with error counts, error summary, "Save & Continue").
- [ ] Image library grid (upload, preview, rename, move, delete).
- [ ] Email status badge with batched lookups.
- [ ] Quality score ring with a quick-view popover.
