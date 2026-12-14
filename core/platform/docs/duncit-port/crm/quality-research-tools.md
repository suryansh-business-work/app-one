# CRM: lead quality, lead research, tools, data, email templates, call prompts

The parity checklist for one part of the Duncit CRM console, as it is ported into the dashapp `crm` portal
(`core/platform/portals/crm`). Every `- [ ]` line is one thing dashapp must do before the port counts as done.

## Scope and conventions

- Duncit pages in scope, under `portals/crm/src/pages/`: `lead-quality-analytics`, `lead-quality-settings`,
  `lead-research`, `tools`, `data`, `email-templates`, `call-prompts`. Also the forms, config, lib, api and
  `packages/*` code they use, and the server modules behind them.
- Duncit paths are relative to `duncit-all/`. dashapp paths are relative to `core/platform/`.
- Duncit was read from source only. No Duncit MCP tool was called.
- **Lead types.** Duncit has five fixed types (VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, CREATOR_LEAD, COMMUNITY_LEAD), each
  in its own collection. dashapp has one `leads` module with a `leadType` select (business, individual, partner,
  reseller, creator, community, other). Wherever Duncit shows "one tab per lead type", dashapp shows one tab per
  `leadType` option, plus "All types" where Duncit has it.
- **Roles.** Every Duncit operation below needs `CRM_RW` (SUPER_ADMIN, CRM_MANAGER). In dashapp:
  - members with CRM access do the lead work: research, evidence, move, verify;
  - `canManage` (owner or admin) is needed for model publishing, email theme, brand assets and AI prompts.
- **MCP names.** Duncit exposes every GraphQL Query and Mutation field as a tool named `<category>_<snake_field>`.
  Every typeDefs file in this scope is category `crm` (`server/src/microservices/mcp/catalog/categories.ts`), so for
  example `crmLeadQualityAnalytics` becomes `crm_crm_lead_quality_analytics`. Curated tools live in
  `server/src/microservices/mcp/tools/crm/*.tools.ts` and add to these.
  - dashapp serves the engine's generic tools (`list_records`, `get_record`, `create_record`, `update_record`,
    `delete_record`, `summary`, `describe_portal`), plus the tools an extension adds through `Extension::mcp_tools`.
  - Today no portal defines `mcp_tools`, the CRM included. Every "dashapp must expose" tool below that is not a
    generic module tool is missing.
- **Background jobs.** Duncit runs these job kinds on a shared runner and lists them in a "My background jobs" drawer:
  `LEAD_QUALITY_RECALC`, `LEAD_DISCOVERY`, `EMAIL_VERIFY`. dashapp has no job runner (see Shared building blocks).

## Excluded routes

| Route | Reason |
| --- | --- |
| `/tools/whatsapp` | WhatsApp Lead Generator on the OpenWA gateway (`pages/tools/whatsapp/**`, 42 files, 2,858 lines: accounts and QR pairing, contacts/groups/communities browser, extraction widget). OpenWA is Duncit-only. |
| `/tools/whatsapp-groups` | OpenWA groups panel (`@duncit/whatsapp-groups`). Duncit-only. |
| `/data/venues/amenities` | Venue amenities list, used only by Duncit venue-lead forms. Venue domain. The generic picklist editor behind it is kept as group `managed-option-lists`. |
| `/data/venues/event-suitability` | Venue event-suitability list. Venue domain. Same generic editor, kept in `managed-option-lists`. |
| `/venue-leads/services` | Redirect to `/data/services-offered` from a Duncit venue-lead route. Venue domain. |
| `/host-leads/services` | Redirect to `/data/services-offered` from a Duncit host-lead route. Host domain. |
| `/ecomm-leads/services` | Redirect to `/data/services-offered` from a Duncit ecomm-lead route. Ecomm-lead domain. |

Duncit-only parts dropped inside screens that are kept (each group repeats what it drops):

- **Social and maps checks.** These Instagram auto checks are dropped: business profile, followers, recent post,
  event posts, ticketed events, local hashtags, city match, booking link, engagement rate, posting consistency,
  collaborations (`leadQuality.socialChecks.ts`). So are the Instagram findings signals (`leadQuality.findings.ts`)
  and the MCP tool `get_social_profile_intelligence`. The threshold-check mechanism and a provider interface are kept.
- **Seed models.** The Duncit per-type seed models (HOST, VENUE min 61, COMMUNITY, CREATOR, ECOMM in
  `leadQuality.defaults.ts`) are dropped. The seeding mechanism and the default bands are kept.
- **Services taxonomy.** The Super › Category › Sub pod taxonomy behind Services Offered is dropped. An org-defined
  grouping replaces it.
- **Email template targets.** VENUE, HOST and ECOMM become dashapp lead types. "Use Duncit logo" becomes "use the
  organization logo".
- **AI Call voice agent.** The Sarvam voice agent that reads call prompts (`components/call/AiCallDialog.tsx`) is
  outside this page scope. It is noted under `call-prompts`.

---

## Group: lead-quality-analytics (Lead quality analytics)

### Routes and sources

- [x] Route `/lead-quality/analytics` (`portals/crm/src/App.tsx`).
- [x] Page sources: `portals/crm/src/pages/lead-quality-analytics/`:
  - `index.tsx`, `AnalyticsContent.tsx`, `AnalyticsSection.tsx`, `AnalyticsCharts.tsx`, `QualityCharts.tsx`
  - `AnalyticsTable.tsx`, `analyticsColumns.tsx`, `analyticsData.ts`
  - `TypeOverview.tsx`, `AverageScoreRing.tsx`, `ResearchSummary.tsx`
- [x] API: `portals/crm/src/api/leadQuality.gql.ts` (`CrmLeadQualityAnalytics`).
- [x] Server: `server/src/modules/crm/leadQuality/leadQuality.analytics.ts` and `leadQuality.resolver.ts`.

### Screens

- [x] **Tabs.** "All types" plus one tab per lead type, kept in the URL as `?selectedtab=`. Each tab queries
  analytics for its type; "All types" queries without a type (`index.tsx`). dashapp: kept in the URL as `?type=` (`quality/QualityAnalyticsPage.tsx`).
- [x] **Loading and errors.** A spinner while loading. On error, an alert with a Retry button (`AnalyticsContent.tsx`).
- [x] **Empty state.** Shown when no lead is scored and the research queue is empty (`AnalyticsContent.tsx`).
- [x] **Timestamp.** A "Generated at <date time>" caption from the server's `generated_at` (`AnalyticsContent.tsx`).
- [x] **Type overview** (`TypeOverview.tsx`, `AverageScoreRing.tsx`). One card per type:
  - an average-score ring: a determinate circle from 0 to 100 in the primary colour, with the number in the middle,
    or an em dash when nothing is scored;
  - a "scored of total" line;
  - stat tiles: total leads, qualified, not qualified, pending verification, failed-gate leads, pending items.
- [x] **Chart sections** (`QualityCharts.tsx`, `AnalyticsCharts.tsx`, `AnalyticsSection.tsx`). Each section has a
  "Show table" / "Show chart" toggle.
  - [x] Score distribution: a vertical bar over the buckets 0-19, 20-39, 40-59, 60-79 and 80-100. On "All types"
    the buckets are summed across types (`analyticsData.ts`).
  - [x] Classifications: a horizontal bar of lead count per band label, titled "Classifications" with the hint
    "Scored leads in each classification.", a screen-reader summary "Scored leads by classification. {label}: {count}, ..."
    and "No scored leads yet." when every count is 0. dashapp: drawn by the CRM-local `web/src/shared/HorizontalBarChart.tsx`
    (localShared; bars in the theme accent, light and dark, with a Chart/Table toggle).
  - [x] Weekly trend: a line chart of average score per ISO week, labelled by the week's Monday. The y axis runs
    0-100. The tooltip shows that week's lead count. dashapp: the lead count is a second series, so it shows in the tooltip.
- [x] **Tables** (`AnalyticsTable.tsx`, `analyticsColumns.tsx`). Client-side, 10 rows a page, searchable, every
  column sortable. dashapp: the shared DataTable, client rows, 10 a page.
  - [x] Top leads: name (links to the lead's detail page), lead type, city, "score/100" with the classification
    label, qualification chip. Default sort: score, descending.
  - [x] Cities: city, leads, average score, qualified, qualified rate (%).
  - [x] Conversion: classification, leads, won, conversion rate (%).
  - [x] Missing evidence: criterion, lead type, leads pending.
- [x] **Origin comparison.** Two cards, RESEARCH (came through Lead research) and MANUAL. Each shows leads, average
  score, qualified and qualified rate.
- [x] **Research queue summary** (`ResearchSummary.tsx`):
  - a tile per candidate status (NEW, ADDED, REJECTED, DUPLICATE);
  - the average candidate score per status.
- [x] **Duplicate leads.** A tile counting leads whose CRM-uniqueness check failed.

### Server behaviour

All of this lives in `leadQuality.analytics.ts`, one aggregation per lead collection. dashapp runs it over `leads`,
grouped by `leadType`.

- [x] **Totals:** leads, scored leads, average score.
- [x] **Qualification counts:** qualified, not qualified, pending verification.
- [x] **Gate and item counts:** failed-gate leads are leads with `quality.failed_gates > 0`; pending items is the sum
  of `quality.pending_items`.
- [x] **Classification counts:** leads per band label.
- [x] **Distribution:** bucket boundaries `[0, 20, 40, 60, 80, 100.0001]`.
- [x] **Cities:** the top 10 by lead count, each with average score, qualified count and qualified rate.
- [x] **Trend:** ISO weeks over the last 12 weeks, with lead count and average score per week.
- [x] **Conversion:**
  - "won" means the lead's stage is one whose outcome is won (from the lead-stage settings);
  - rate = won / leads x 100, rounded to 2 places, per classification.
- [x] **Top leads:** the 10 with the highest score.
- [x] **Origins:** from the quality record's `origin` (MANUAL or RESEARCH), with leads, average, qualified and rate.
- [x] **Missing evidence:** criteria whose status is PENDING or PARTIAL, counted per criterion and lead type, top 10.
- [x] **Duplicate leads:** quality items whose `auto_check` is CRM_UNIQUENESS and whose status is FAILED.
- [x] **Research queue:** candidates grouped by status, with count and average score.
- [x] **Generated at:** answer with a `generated_at` timestamp.
- [x] **Permissions:** CRM read access is needed.

### MCP

- Duncit: `crm_crm_lead_quality_analytics` (auto-exposed).
- [x] dashapp must expose `get_lead_quality_analytics` (read; optional `lead_type`), with the same figures as the page.

### dashapp today

- Files: `portals/crm/web/src/QualityAnalytics.tsx` (107 lines), `portals/crm/server/src/analytics.rs` (284 lines),
  route `GET /api/o/:org/crm/quality/analytics`.
- What it has: one lead-type select, 7 stat tiles, distribution bars per type, missing-evidence bars, research-queue
  bars, plain tables (top leads, cities, conversion) and the weekly trend drawn as bars.
- Status: **shallow**.
- [x] Gap: tabs per type plus "All types", in the URL, instead of the select.
- [x] Gap: per-type cards with the average-score ring, failed-gate leads and pending items. The server computes
  neither failed-gate leads nor pending items.
- [x] Gap: classification chart (horizontal bar). Fixed round 1: `HorizontalBarChart` replaces the vertical `TrendChart`.
- [x] Gap: the trend as a line with a 0-100 axis and the lead count in the tooltip. Check that the server windows it
  to the last 12 weeks.
- [x] Gap: tables are not searchable or sortable, and have no paging. The cities table has no qualified rate, and
  missing evidence has no lead-type column.
- [x] Gap: origin comparison, RESEARCH vs MANUAL. Not in `analytics.rs`.
- [x] Gap: the research queue has no average score per status.
- [x] Gap: no `generated_at`, no empty state and no retry on error.
- [x] Gap: no MCP tool.

### Size

10 components (11 files, 855 lines).

---

## Group: lead-quality-model-settings (Lead quality score model: draft, publish, versions, change log)

### Routes and sources

- [x] Route `/settings/lead-quality`.
- [x] Page sources: `portals/crm/src/pages/lead-quality-settings/`:
  - `index.tsx`, `leadTypeTabs.ts`, `LeadTypeSettings.tsx`, `ConfigHeader.tsx`, `configStatus.ts`, `readFailure.ts`
  - `useLeadQualityActions.ts`, `SettingsConfirmDialog.tsx`
  - `VersionHistoryTable.tsx`, `versionColumns.tsx`, `ChangeLogTable.tsx`
- [x] Form sources: `portals/crm/src/forms/lead-quality-config/`:
  - `lead-quality-config.form.tsx`, `.schema.ts`, `.convert.ts`, `.issues.ts`, `.types.tsx`
  - `fields/`: `CriteriaFields`, `CriterionCard`, `SubCriteriaFields`, `SubCriterionRow`, `SubTotalFeedback`,
    `CheckFields`, `RowControls`, `SwitchField`, `WeightageTotalBar`, `QualificationFields`, `BandsFields`,
    `FormActions`, `LiveIssues`
- [x] Shared rules: `portals/crm/src/lib/generated/lead-quality-rules.ts`, a generated copy of
  `server/src/modules/crm/leadQuality/leadQuality.rules.ts`.
- [x] Server: `leadQualityConfig.service.ts`, `leadQuality.model.ts`, `leadQuality.defaults.ts`,
  `leadQuality.resolver.ts`, `leadQuality.schema.ts`.

### Screens

- [x] **Tabs.** One tab per lead type, kept in `?selectedtab=` (`leadTypeTabs.ts`, `index.tsx`). Each tab loads the
  published model, the draft, the versions and whether the person can manage (`LeadTypeSettings.tsx`). dashapp: one model for the single Leads section (product decision), `GET quality/model`; per-type paths still answer the same model.
- [x] **Header** (`ConfigHeader.tsx`, `configStatus.ts`):
  - a "Published version N" chip, plus a "Draft" chip when a draft exists;
  - "Published by X at <date>";
  - the draft line, "Draft by X, <date>", or "No draft".
- [x] **Edit.** Shown when there is no draft. It starts a draft from the published version. Toast: "Draft started".
- [x] **Discard draft.** Shown when a draft exists. A destructive confirm, then the draft is deleted.
  Toast: "Draft discarded".
- [x] **Failures** (`readFailure.ts`):
  - a failure alert;
  - on CONFLICT, a "Reload" button that refetches;
  - server issues are mapped onto the form fields they concern (`lead-quality-config.issues.ts`).
- [x] **Read-only form.** The whole form is read-only when there is no draft. It is remounted when the draft's
  `id:revision:status` changes.
- [x] **Live check** (`LiveIssues.tsx`). The shared rules run once per edit, and their issues show next to the fields.
- [x] **Weightage total bar** (`WeightageTotalBar.tsx`). A progress bar of the criteria total against 100, with an
  alert:
  - over 100: error;
  - under 100: warning;
  - exactly 100: success;
  - a number that cannot be read: info.
- [x] **Criterion card** (`CriterionCard.tsx`, `CriteriaFields.tsx`). Fields:
  - name: text, required, max 80;
  - weightage: decimal, 0-100, at most 2 decimals;
  - row controls (`RowControls.tsx`): move up, move down, delete;
  - "enabled" switch, with a hint (`SwitchField.tsx`);
  - "mandatory" switch, with a hint (`SwitchField.tsx`);
  - auto check (`CheckFields.tsx`): a select of the auto checks. It is shown only when the criterion has no
    sub-criteria, or when its own auto check is not NONE;
  - threshold: an integer from 1 to 10,000,000, shown only for a threshold check;
  - guidance: multiline, max 300;
  - sub-criteria list, with sub-total feedback (`SubTotalFeedback.tsx`): over the weightage is an error, short of it
    a warning, equal a success.
- [x] **Add criterion.** Disabled at 30 criteria.
- [x] **Sub-criterion row** (`SubCriterionRow.tsx`): name, points, row controls (up, down, delete), mandatory switch,
  auto check and threshold, guidance.
- [x] **Add sub-criterion.** Disabled at 12 per criterion.
- [x] **Qualification** (`QualificationFields.tsx`): a "Qualify on gates only" switch. When it is off, the minimum
  qualification score is required: 0-100, at most 2 decimals.
- [x] **Bands** (`BandsFields.tsx`). Each band has a label, a minimum score, a tone select (success, warning, error)
  and a delete button. There is no reordering. "Add band" is disabled at 8 bands. One band must start at 0.
- [x] **Form actions** (`FormActions.tsx`):
  - change note: multiline, max 300;
  - a publish hint: "N issues block publishing" or "Ready to publish";
  - an alert listing the server's refusal;
  - "Save draft" (submit) and "Publish".
- [x] **Publish flow** (`useLeadQualityActions.ts`):
  1. Run the PUBLISH rules.
  2. If the form is dirty, save the draft first, then publish with the revision that save returned.
  3. Confirm with "This rescores every lead of this type".
  4. Toast "Published, rescoring N leads" (it carries the job), or "Published; no leads to rescore".
- [x] **Version history** (`VersionHistoryTable.tsx`, `versionColumns.tsx`):
  - columns: version, status chip (DRAFT, PUBLISHED, ARCHIVED), weightage total %, published by, published at,
    change note, and a "Restore" button;
  - Restore is disabled for the DRAFT row. It confirms, then starts a draft from that version;
  - search; default sort version, descending. dashapp: the button is not shown on the draft row.
- [x] **Change log** (`ChangeLogTable.tsx`): the CONFIG_DRAFT, CONFIG_PUBLISH and CONFIG_DISCARD events, at most 100.
  Columns: when, change kind, version, by, note.
- [x] **Confirm dialogs** (`SettingsConfirmDialog.tsx`): publish, discard (destructive), restore.

### Rules

These live in `leadQuality.rules.ts` and must be the same on the server and in the browser.

- [x] **Limits and constants.** `QUALITY_MAX_SCORE` is 100. Points are kept in hundredths. The threshold maximum is
  10,000,000. Limits: criteria 30, sub-criteria 12, bands 8, name 80, guidance 300, key 40.
- [x] **Keys.** A key matches `^[a-z0-9][a-z0-9_]{0,39}$`. `slugKey` builds one from a name; `withKeys` fills missing
  keys from names (`slug`, then `slug_2`, and so on).
- [x] **Auto checks kept:** NONE, CRM_UNIQUENESS, EMAIL_DELIVERABLE, WEBSITE_REACHABLE, plus dashapp's own
  has-phone and has-social-profile.
- [x] **Generic threshold checks.** The threshold mechanism is kept for these:
  - minimum review count on a maps listing (Duncit GOOGLE_REVIEWS_MIN);
  - minimum followers on the social profile;
  - days since the last post (recent activity);
  - a maps listing exists (GOOGLE_MAPS_LISTING).
  The Instagram content checks are dropped.
- [x] **Issue codes**, with the mode that raises them:
  - NO_CRITERIA (publish: no criterion is enabled);
  - TOO_MANY;
  - NAME_REQUIRED, NAME_TOO_LONG;
  - KEY_INVALID, KEY_DUPLICATE (also raised for a duplicate band minimum);
  - NOT_A_NUMBER, TOO_MANY_DECIMALS (more than 2), OUT_OF_RANGE (0-100);
  - SUB_SUM_OVER (always), SUB_SUM_MISMATCH (publish);
  - TOTAL_OVER (always), TOTAL_UNDER (publish);
  - AUTO_CHECK_INVALID, PARENT_AUTO_CHECK;
  - THRESHOLD_REQUIRED (an integer from 1 to 10M), THRESHOLD_UNUSED;
  - BAND_ZERO_MISSING, BAND_TONE_INVALID.

### Server behaviour

- [x] **Config store** (`leadQuality.model.ts`). One model per lead type, with these fields: version, status (DRAFT,
  PUBLISHED, ARCHIVED), revision, created_by, updated_by, published_by, published_at, archived_at. At most one draft
  per type, enforced by a unique partial index. dashapp: one model (`leadType` "leads"), partial unique index `one_draft`.
- [x] **Save draft** (`leadQualityConfig.service.ts`):
  - runs the DRAFT rules;
  - the change note is at most 300 characters;
  - a stale revision answers CONFLICT, "Someone else saved this draft. Reload to see their changes."
- [x] **Draft from a version.** Copies any version into the draft, with the note "Started from version N".
- [x] **Publish:**
  - runs the PUBLISH rules;
  - archives the older published version;
  - records a CONFIG_PUBLISH event;
  - starts a LEAD_QUALITY_RECALC background job and answers `recalculation_job_id`.
- [x] **Discard draft.** Deletes the draft and records a CONFIG_DISCARD event. Save draft records CONFIG_DRAFT.
- [x] **Seed.** Seed a published v1 per lead type with the default bands: Excellent 80 (success), Good 60 (warning),
  Moderate 40 (warning), Low 20 (error), Very Low 0 (error). dashapp: v1 carries over the newest per-type model when one exists, else these default bands.
- [x] **Refusals.** Answer field-level issues (`extensions.issues`, `errors`) so the form can map them.
- [x] **Settings history.** The limit is 1 to 200, default 50.
- [x] **Who made the change.** Every config event records `via`: MCP when the call came from MCP, otherwise MANUAL.

### MCP

- Duncit, curated: `get_lead_quality_settings`.
- Duncit, auto-exposed:
  - `crm_crm_lead_quality_settings`, `crm_crm_lead_quality_versions`, `crm_crm_lead_quality_settings_history`,
    `crm_validate_crm_lead_quality_config`;
  - `crm_save_crm_lead_quality_draft`, `crm_start_crm_lead_quality_draft_from_version`,
    `crm_publish_crm_lead_quality_config`, `crm_delete_crm_lead_quality_draft`.
- [x] dashapp must expose these reads: `get_lead_quality_settings`, `list_lead_quality_versions`,
  `get_lead_quality_change_log`, `validate_lead_quality_model`.
- [x] dashapp must expose these writes: `save_lead_quality_draft`, `start_lead_quality_draft_from_version`.
- [x] Two writes also need the person's confirmation: `publish_lead_quality_model` and `discard_lead_quality_draft`.

### dashapp today

- Files:
  - `portals/crm/web/src/QualitySettings.tsx` (221 lines);
  - `portals/crm/server/src/quality.rs` (1,633 lines: rules, validation, scoring, bands);
  - routes `GET quality/:kind`, `PUT|DELETE quality/:kind/draft`, `POST quality/:kind/publish`,
    `POST quality/validate`.
- What it has: one page with a type select; criteria cards (name, weightage, auto check, guidance, on, required);
  sub-criteria; bands and minimum score; save draft, publish dialog and discard; a debounced server validate;
  versions as a plain list.
- Status: **shallow**.
- [x] Gap: no move up/down for criteria or sub-criteria.
- [x] Gap: no threshold field, and `THRESHOLD_CHECKS` in `quality.rs` is empty.
- [x] Gap: no "qualify on gates only" switch.
- [x] Gap: no live weightage total bar and no per-criterion sub-total feedback.
- [x] Gap: no read-only published view with an "Edit" button that starts a draft. There is no draft-from-version
  route and no "Restore as draft" from any version.
- [x] Gap: versions are not a table (no columns, search or sort) and there is no change-log table. No CONFIG_* events
  are stored.
- [x] Gap: no conflict reload, and server issues are not mapped onto fields.
- [x] Gap: discard and restore have no confirm dialogs. Tabs per type are not in the URL.
- [x] Gap: publish rescores every lead inside the HTTP request (a `for` loop in `routes.rs`) instead of starting a
  background job and answering its id.
- [x] Gap: no MCP tools.

### Size

23 components: 7 page components and 16 form components (30 files, 658 page lines plus the form).

---

## Group: lead-quality-scoring-engine (Scoring, evidence, auto checks, recalculation, preview, search; server and MCP)

### Routes and sources

- No page route of its own. It feeds the lead detail Quality tab (another group), Lead research and the MCP.
- [x] Server: `server/src/modules/crm/leadQuality/`:
  - `leadQuality.service.ts`, `leadQuality.checks.ts`, `leadQuality.socialChecks.ts`, `leadQuality.evidence.ts`
  - `leadQuality.recalc.ts`, `leadQuality.recalcStep.ts`, `leadQuality.preview.ts`, `leadQuality.search.ts`
  - `leadQuality.findings.ts`, `leadQuality.lead.ts`, `leadQuality.model.ts`, `leadQuality.rules.ts`
- [x] MCP: `server/src/microservices/mcp/tools/crm/lead-scoring.tools.ts`, `lead-search.tools.ts`,
  `lead-intel.tools.ts`, `lead-tools.shared.ts`.

### Server behaviour

- [x] **Quality record per lead** (`leadQuality.model.ts`, Duncit collection `crm_lead_qualities`):
  - one evidence item per criterion or sub-criterion. Each item carries status, evidence text, `source_url`, notes,
    recorded_by and recorded_at;
  - provenance on each item: provider, method, confidence, observed value, sources[], source_published_at,
    expires_at, engine_version, config_version, conflict;
  - on the record: result, score, origin (MANUAL or RESEARCH), candidate_id, revision, diagnostics[], findings[],
    intel_checked_at.
- [x] **Event log** (`crm_lead_quality_events`). Append-only: an update is refused.
  - kinds: SCORE, EVIDENCE, CONFIG_DRAFT, CONFIG_PUBLISH, CONFIG_DISCARD;
  - triggers: CREATE, UPDATE, EVIDENCE, RECALCULATE, CONFIG_PUBLISH, RESEARCH, BACKFILL;
  - via: MANUAL, MCP, SYSTEM, AI.
- [x] **Lead summary.** Written onto the lead's `quality` field: score, classification, label, tone, qualification,
  verification, failed_gates, pending_gates, pending_items, config_version, scored_at. dashapp: score, classification and qualification are written onto the lead; the full summary (gates, items, config version, scored at) lives on the quality record, so no new lead field.
- [x] **Scoring** (`leadQuality.rules.ts`):
  - the items are a criterion's sub-criteria, or the criterion itself when it has none. A criterion's own item is
    never mandatory;
  - only VERIFIED earns points, and a missing status counts as PENDING;
  - criterion status is VERIFIED, PARTIAL, PENDING or FAILED;
  - a criterion's gate passes when any of its items is verified, and fails only when every item failed. Mandatory
    sub-criteria are item gates of their own;
  - the classification is the band with the highest minimum at or below the score;
  - qualification:
    - QUALIFIED when every gate passed and the score reaches the minimum (when one is set);
    - NOT_QUALIFIED when any gate failed, or when the potential score is below the minimum;
    - PENDING_VERIFICATION otherwise.
  - verification is COMPLETE, IN_PROGRESS or PENDING;
  - `potential_score` = points earned + points still pending;
  - a model whose total is over 100 is an error.
- [x] **score()** (`leadQuality.service.ts`):
  - automatic outcomes are merged with the recorded evidence. A person's decision is never overwritten; an automatic
    check that disagrees with it sets `conflict`;
  - the write retries 3 times on a revision clash;
  - it records a SCORE event. That event is skipped for BACKFILL, CONFIG_PUBLISH and UPDATE when the score did not
    change.
- [x] **Rescore on save.** `refreshAfterSave` rescores a lead after every create and edit.
- [x] **Evidence rules** (`checkDecisions` in `leadQuality.evidence.ts`):
  - at most 50 decisions per call;
  - every item key must be known, and no key may repeat;
  - VERIFIED needs evidence text of at least 3 characters;
  - a VERIFIED made by AI or MCP needs a `source_url`;
  - FAILED needs a reason of at least 3 characters;
  - every source must be http(s).
- [x] **Database checks** (`leadQuality.checks.ts`). These always run:
  - CRM uniqueness: phone, email, website or social handle matches another lead of any type;
  - email deliverable: read from the Email Verifier records. When external checks are on, up to 2 live checks run.
- [x] **External checks.** These run only when asked (`run_external_checks`):
  - social profile, through a provider adapter. Duncit's Instagram Business Discovery is dropped;
  - maps listing through a web-search provider (Serper in Duncit). It matches when at least 60% of the name's words
    match;
  - website reachable, by fetching the page's Open Graph tags;
  - threshold checks against the value the provider observed. dashapp: `CRM_SOCIAL_PROVIDER_URL` / `CRM_SERPER_URL` adapters (`quality/providers.rs`).
- [x] **API trouble is a diagnostic, never an outcome.** The codes: API_RESTRICTED, PERMISSION_MISSING,
  TOKEN_EXPIRED, RATE_LIMITED, TEMPORARY_ERROR, INSUFFICIENT_EVIDENCE, CONFLICTING_EVIDENCE, UNVERIFIABLE_PROFILE,
  REAUTHORIZATION_REQUIRED.
- [x] **Recalculation job** (`leadQuality.recalc.ts`, `leadQuality.recalcStep.ts`), kind LEAD_QUALITY_RECALC:
  - batches of 25, or 5 when external checks run;
  - keeps at most 20 failures;
  - works from a cursor and a `max_id` fixed at the start;
  - cancellable;
  - started by publish, and by "recalculate scores" (at most 500 `lead_ids`, flags `external` and `deep`).
- [x] **Preview** (`leadQuality.preview.ts`). It never calls out, and can use the draft (`use_draft`).
  - One lead: before, after, score delta, item changes.
  - Many leads: limit 100 by default, at most 300. It counts higher, lower, unchanged, newly qualified and no longer
    qualified, gives the average before and after, and lists the top 20 changes.
- [x] **Search** (`leadQuality.search.ts`, `searchCrmLeads`):
  - filters: lead types, text search, city, minimum and maximum score, classification, qualification, verification,
    has failed gates, unscored;
  - sorts: SCORE_DESC, SCORE_ASC, NEWEST;
  - page size at most 100, page at most 50.
- [x] **Details.** The breakdown plus `stale` (scored under an older model), `completeness_pct`, diagnostics and
  findings.
- [x] **History.** The quality events of one lead, newest first.

### MCP

- Duncit, curated:
  - `search_crm_leads`, `get_lead_quality_details`, `calculate_lead_quality_score` (run_external_checks, deep);
  - `recalculate_lead_scores` (lead_ids up to 500, external, deep);
  - `verify_lead_evidence` (1-50 decisions, run_external_checks);
  - `preview_lead_quality_recalculation` (lead_id, or limit; use_draft);
  - `get_lead_verification_diagnostics`;
  - `get_social_profile_intelligence` (dropped: Instagram-specific).
- Duncit, auto-exposed: `crm_crm_lead_quality`, `crm_crm_lead_quality_history`, `crm_search_crm_leads`,
  `crm_preview_crm_lead_quality`, `crm_preview_crm_lead_quality_bulk`, `crm_record_crm_lead_evidence`,
  `crm_recalculate_crm_lead_quality`, `crm_recalculate_crm_lead_quality_scores`.
- [x] dashapp must expose these reads: `search_crm_leads`, `get_lead_quality_details`, `get_lead_quality_history`,
  `preview_lead_quality_recalculation`, `get_lead_verification_diagnostics`, `get_job_status`.
- [x] dashapp must expose these writes: `verify_lead_evidence`, `calculate_lead_quality_score`,
  `recalculate_lead_scores` (starts a job).
- [x] `cancel_job` is a write that needs the person's confirmation.

### dashapp today

- Files:
  - `portals/crm/server/src/quality.rs` (`score_lead`, `classify`);
  - `portals/crm/server/src/checks.rs` (205 lines; auto checks none, crm-uniqueness, email-deliverable,
    website-reachable, has-phone, has-social-profile);
  - routes `PUT leads/:id/evidence` and `POST leads/:id/checks`.
- Status: **shallow**.
- [x] Gap: evidence is one item per call (status, note up to 500, http source). There is no batch of 50, no
  "VERIFIED needs evidence of 3 or more characters", no "FAILED needs a reason" and no source requirement for
  MCP/AI decisions.
- [x] Gap: no provenance fields (provider, method, confidence, observed, expires, conflict) and no conflict flag
  when a check disagrees with a person.
- [x] Gap: no append-only quality event log with trigger and via, and no per-lead quality history.
- [x] Gap: no threshold checks, no external provider adapters (maps listing, social profile) and no diagnostics
  codes.
- [x] Gap: no recalculation job (publish rescores synchronously), no preview (single or bulk) and no
  search-by-score.
- [x] Gap: no staleness or completeness in the details.
- [x] Gap: no extension MCP tools.

### Size

0 page components. The UI lives in other groups. Server: 17 files.

---

## Group: lead-research-review-queue (Lead research: review queue, candidate drawer, approve/reject)

### Routes and sources

- [x] Route `/lead-research` (tab "Review queue"). The `?job=` parameter filters the queue to one discovery job.
- [x] Page sources: `portals/crm/src/pages/lead-research/`:
  - `index.tsx`, `ReviewQueue.tsx`, `candidateColumns.tsx`, `candidateCells.tsx`, `useJobFilter.ts`
  - `CandidateDrawer.tsx`, `CandidateSection.tsx`, `CandidateFacts.tsx`, `CandidateLinks.tsx`
  - `CandidateBreakdown.tsx`, `CandidateEvidence.tsx`
  - `DecisionDialogs.tsx`, `ApprovalOutcomes.tsx`, `useCandidateActions.ts`
- [x] API: `portals/crm/src/api/leadResearch.gql.ts`.
- [x] Server: `server/src/modules/crm/leadResearch/`: `leadResearch.model.ts`, `leadResearch.service.ts`,
  `leadResearch.candidate.ts`, `leadResearch.promote.ts`, `leadResearch.resolver.ts`, `leadResearch.schema.ts`.

### Screens

- [x] **Page tabs.** "Review queue" and "Discoveries", kept in `?selectedtab=` (`index.tsx`).
- [x] **Job filter** (`useJobFilter.ts`). With `?job=<id>`, an info alert reads "Showing candidates from <job label>"
  and has a "Show all" button that clears the parameter.
- [x] **Review queue table** (`ReviewQueue.tsx`, `candidateColumns.tsx`, `candidateCells.tsx`). Server-side. Columns:
  - [x] name, with a link to the social profile;
  - [x] lead type (enum);
  - [x] score ring, with the classification label (number; sortable);
  - [x] qualification chip (enum);
  - [x] city and area;
  - [x] contacts: the first phone and first email, then "+N more". Not sortable;
  - [x] duplicates chip (count of CRM matches);
  - [x] missing-evidence count;
  - [x] origin: DISCOVERY or MCP. dashapp adds MANUAL for its "Add candidate" dialog;
  - [x] status chip: NEW (info), ADDED (success), REJECTED (default), DUPLICATE (warning);
  - [x] created date;
  - [x] a "Review" icon button that opens the drawer.
- [x] **Search** over name, city, area, social handle, website and category.
- [x] **Sort** by score, created_at, name, city, status, qualification or lead type. Default: created_at, descending.
- [x] **Filters:** lead type, status, qualification, origin, job id, city, score range, created date range.
- [x] **Row selection and bulk toolbar:**
  - "Reject N" opens the reject dialog for all of them;
  - "Add N to CRM" opens the approve dialog for all of them.
- [x] **Approval outcomes** (`ApprovalOutcomes.tsx`):
  - an alert titled "added / total" that is a success only when every candidate was added;
  - one line per candidate: an outcome chip (ADDED, DUPLICATE, NOT_QUALIFIED, SKIPPED, FAILED), the name, the
    message, and an "Open lead" link when a lead exists.
- [x] **Candidate drawer** (`CandidateDrawer.tsx`, `CandidateSection.tsx`). It opens on the right, at most `sm` wide,
  inside an error boundary. In order:
  - [x] header: a large score ring, the classification chip, the qualification chip and the status chip;
  - [x] outcome line: why it is or is not qualified;
  - [x] duplicates alert: one link per matching lead, "<kind> · <match>" (phone, email, website or social);
  - [x] facts (`CandidateFacts.tsx`): location (city, area, address), category, phones, emails, website, social
    profile, description;
  - [x] sources (`CandidateLinks.tsx`): a kind chip, the link, and the page text clamped to 3 lines;
  - [x] breakdown (`CandidateBreakdown.tsx`): gate chips (passed or failed); criteria with earned/max points and a
    status chip; the items under each criterion;
  - [x] evidence (`CandidateEvidence.tsx`): per item the name, status, a "via" chip (MANUAL, MCP, AI or SYSTEM), the
    evidence text, the source link, notes, and "Recorded by X on <date>";
  - [x] missing evidence: chips of the item names still pending;
  - [x] skipped checks: the checks that did not run, and why;
  - [x] decision: decided by, decision note, an "Open lead" link;
  - [x] footer: "Reject" and "Add to CRM", enabled only while the status is NEW.
- [x] **Approve dialog** (`DecisionDialogs.tsx`):
  - an "Add even if not qualified" checkbox, with a hint;
  - an optional note, max 300;
  - the server's error shown inside the dialog.
- [x] **Reject dialog** (`DecisionDialogs.tsx`): destructive; an optional note, max 300.

### Server behaviour

- [x] **Candidate store** (`leadResearch.model.ts`). Fields:
  - lead_type, job_id, origin, name, city, area, address, category, description;
  - phones[], emails[], website, social handle;
  - sources[] (each with kind, url, title, text);
  - items[] (evidence), result, score, qualification, classification label, tone, config_version;
  - duplicates[], keys[] (`ig:`, `phone:`, `email:`, `web:` in Duncit; use `social:` in dashapp);
  - status, crm_lead_id, decided_by, decided_at, decision_note, skipped_checks[], created_by, revision.
- [x] **Clean a candidate** (`leadResearch.candidate.ts`, `cleanCandidate`):
  - name 2-120;
  - up to 5 phones and 5 emails, each format-checked;
  - the website must be http(s);
  - the social profile may be a handle or a link;
  - up to 10 sources, each text at most 2,000;
  - an MCP candidate must carry at least one source;
  - at least one of social, website, phone or email.
- [x] **Save candidates** (`leadResearch.service.ts`, `saveCandidates`), at most 50 per call:
  1. A candidate already queued (matched by keys) is reported and not saved.
  2. Its evidence is checked with the evidence rules (see scoring engine).
  3. Its CRM duplicates are looked up.
  4. It is scored, with checks.
  5. Its status is DUPLICATE or NEW.
  The report lists saved, duplicates, already queued and refused.
- [x] **Verify candidate evidence.** Same rules as lead evidence. The candidate is rescored.
- [x] **Approve one** (`leadResearch.promote.ts`, `approveOne`):
  - not NEW: SKIPPED;
  - a duplicate found again: the status becomes DUPLICATE;
  - not QUALIFIED and not allowed: NOT_QUALIFIED, with the reason;
  - otherwise:
    1. Claim the candidate as ADDED.
    2. Create the lead.
    3. Carry the evidence over: the non-SYSTEM items, with origin RESEARCH and an EVIDENCE event noted "Carried over
       from lead research".
    4. Score the lead with the RESEARCH trigger.
  - on error: DUPLICATE_LEAD sets the status to DUPLICATE; any other error puts it back to NEW.
- [x] **Reject.** Only NEW candidates; note at most 300; at most 50 ids.
- [x] **Duplicate check** (`checkCrmLeadDuplicates`). Phone, email, website or social against every lead type.
- [x] **Permissions.** Any CRM member may read any candidate.

### MCP

- Duncit, curated:
  - `save_lead_candidates` (1-50 candidates, `external_checks`);
  - `add_qualified_leads` (needs confirm; candidate_ids up to 50, allow_unqualified, note up to 300);
  - `check_lead_duplicates`;
  - `verify_lead_evidence` (also works on a candidate).
- Duncit, auto-exposed: `crm_crm_lead_candidates_table`, `crm_crm_lead_candidate`, `crm_check_crm_lead_duplicates`,
  `crm_save_crm_lead_candidates`, `crm_verify_crm_lead_candidate_evidence`, `crm_approve_crm_lead_candidates`,
  `crm_reject_crm_lead_candidates`.
- [x] dashapp must expose these reads: `list_lead_candidates`, `get_lead_candidate`, `check_lead_duplicates`.
- [x] dashapp must expose these writes: `save_lead_candidates`, `verify_lead_candidate_evidence`.
- [x] Two writes also need the person's confirmation: `add_qualified_leads` and `reject_lead_candidates`.
- [x] Generic `list_records` on `lead-research` already exists. It is not enough: it has no score, duplicates or
  evidence.

### dashapp today

- Files:
  - `portals/crm/web/src/Research.tsx` (200 lines);
  - module `lead-research` (name, company, leadType, email, phone, website, socialProfile, city, sourceUrl, findings,
    status, lead, decisionNote);
  - routes `POST research/:id/promote`, `POST research/:id/reject` and `POST duplicates`.
- What it has:
  - a status select and a plain table (Candidate, Type, Contact, Status, Actions);
  - promote with "Add anyway" when the server says "Scored…";
  - a reject dialog with a note;
  - an "Add candidate" dialog that checks duplicates first.
- Status: **shallow**.
- [x] Gap: no Discoveries tab and no job filter.
- [x] Gap: no score, qualification, origin, duplicates or missing-evidence columns. The candidate is not stored with
  a score, items or keys.
- [x] Gap: no server-side sort or filters beyond status, no multiple phones or emails, and no sources list.
- [x] Gap: no bulk approve or reject, and no approval outcomes list.
- [x] Gap: no candidate drawer (facts, sources, breakdown, evidence, skipped checks, decision).
- [x] Gap: evidence is not carried onto the new lead, and there is no RESEARCH origin.
- [x] Gap: no MCP tools.

### Size

13 components (from the 20 files and 1,629 lines of `pages/lead-research`, shared with the discovery group).

---

## Group: lead-research-discovery (Lead research: discovery jobs)

### Routes and sources

- [x] Route `/lead-research?selectedtab=discoveries`.
- [x] Page sources: `portals/crm/src/pages/lead-research/`: `DiscoveriesPanel.tsx`, `DiscoveryDialog.tsx`,
  `DiscoveryJobCard.tsx`, `DiscoveryJobDetails.tsx`, `useDiscoveryJobs.ts`, `discoveryErrors.ts`.
- [x] Form sources: `portals/crm/src/forms/lead-discovery/`: `lead-discovery.form.tsx`, `lead-discovery.fields.tsx`,
  `lead-discovery.schema.ts`, `lead-discovery.types.tsx`.
- [x] Server: `server/src/modules/crm/leadResearch/leadResearch.discovery.ts`, `leadResearch.discoveryStep.ts`,
  `leadResearch.ai.ts`.
- [x] MCP: `server/src/microservices/mcp/tools/crm/lead-discovery.tools.ts`.

### Screens

- [x] **Discoveries panel** (`DiscoveriesPanel.tsx`, `useDiscoveryJobs.ts`):
  - a "Discover leads" button;
  - a list of up to 20 jobs, refreshed every 10 seconds while any of them is RUNNING;
  - an empty state when there are none.
- [x] **Job card** (`DiscoveryJobCard.tsx`, `DiscoveryJobDetails.tsx`):
  - [x] the label ("Discover N <type> in <place>"), the kind, and the started/finished times;
  - [x] a status chip: RUNNING (info), COMPLETED (success), FAILED (error), CANCELLED (default);
  - [x] progress: "succeeded of total" with a progress bar;
  - [x] stats: found, saved, qualifying, duplicates, already queued, refused, "searches run/total";
  - [x] request chips: place, category, keywords, minimum score, sources;
  - [x] the plan note, and an accordion of the planned searches;
  - [x] `error_message`, and an alert listing the failures;
  - [x] an action error, mapped by `discoveryErrors.ts`;
  - [x] buttons: "Show candidates" (opens the queue with `?job=`), "Cancel" while running, "Retry" otherwise.
- [x] **Discovery dialog** (`DiscoveryDialog.tsx`), with the lead-discovery form. Fields:
  - [x] lead_type: select. Duncit's default VENUE_LEAD becomes dashapp's first lead type;
  - [x] city: required, 2-80. Duncit picks from the admin locations list; dashapp uses free text with suggestions
    from the cities already in leads;
  - [x] area or locality: max 80;
  - [x] category: max 80;
  - [x] keywords: max 200;
  - [x] target_count: required integer, 1-100, default 20;
  - [x] min_score: optional, 0-100, at most 2 decimals;
  - [x] sources: checkboxes for the web or maps search and the social profile search. None ticked means the type's
    default;
  - [x] ai_evidence: switch, default on.
- [x] **Not configured.** A warning shows when the search provider key is missing (NOT_CONFIGURED).

### Server behaviour

- [x] **Start a discovery** (`leadResearch.discovery.ts`):
  - target 1-100, default 20;
  - at most 2 running discoveries per person; a third answers CONFLICT;
  - NOT_CONFIGURED when there is no search-provider key.
- [x] **Default sources.** Venue and ecomm types use maps and social; the other types use social. In dashapp this is
  configurable per lead type.
- [x] **Plan the searches** (`planQueries` in `leadResearch.ai.ts`). The AI prompt `crm.lead_research.plan` writes up
  to 6 queries. If it fails, the typed words are used.
- [x] **The job.** Kind LEAD_DISCOVERY, url `/lead-research`, label "Discover N <type> in <place>".
- [x] **Each step** (`leadResearch.discoveryStep.ts`) runs one query against one source and reads up to 8 results.
  - [x] Optional AI evidence (`readEvidence`): quotes of 8-160 characters, kept only when they appear word for word
    in the source.
  - [x] Saves the candidates with origin DISCOVERY, via AI and external checks on.
  - [x] Counts candidates qualifying against `min_score`.
  - [x] Stops when the target is reached or the searches run out.
  - [x] A failed search fails that search, not the job.
- [x] **Cancel and retry.** Only the person who started a job may cancel it (FORBIDDEN otherwise). A job cannot be
  retried while RUNNING. Any CRM manager may read any job.

### MCP

- Duncit, curated:
  - `discover_external_leads` (write, reaches outside; lead_type, city, locality, category, keywords, target_count,
    min_score, sources, ai_evidence);
  - `get_lead_search_job_status` (job_id; candidate_limit up to 100, default 25; only_new, default true);
  - `cancel_lead_search_job` (destructive; needs confirm);
  - `retry_lead_search_job`.
- Duncit, auto-exposed: `crm_crm_lead_discovery_job`, `crm_crm_lead_discovery_jobs`, `crm_start_crm_lead_discovery`,
  `crm_retry_crm_lead_discovery`, `crm_cancel_crm_lead_discovery`.
- [x] dashapp must expose: `discover_external_leads` (write), `list_lead_search_jobs` (read),
  `get_lead_search_job_status` (read), `cancel_lead_search_job` (write, needs confirm), `retry_lead_search_job`
  (write).

### dashapp today

- Nothing exists. Status: **missing**.
- [ ] Gap: the whole feature:
  - the job store and runner;
  - the search-provider adapter (web or maps search), page fetch and social lookup;
  - AI query planning and evidence quotes;
  - the Discoveries UI and the MCP tools.

### Size

9 components: 6 page files and 3 form components.

---

## Group: email-verifier (Email verifier)

### Routes and sources

- [x] Route `/tools/email-verifier`.
- [x] Page sources: `portals/crm/src/pages/tools/email-verifier/`: `index.tsx`, `SingleCheckCard.tsx`,
  `VerificationResult.tsx`, `BulkCheckCard.tsx`, `HistoryTable.tsx`.
- [x] Form sources: `portals/crm/src/forms/email-verify/` (one email field, required, a valid email).
- [x] API: `portals/crm/src/api/emailVerification.gql.ts`. The CRM-wide badge store is `EmailStatusProvider`.
- [x] Server: `server/src/modules/crm/emailVerification/`: `.client.ts`, `.csv.ts`, `.step.ts`, `.service.ts`,
  `.resolver.ts`, `.model.ts`, `.check.ts`.

### Screens

- [x] **Single check** (`SingleCheckCard.tsx`). An email field that is required and must be a valid email. Checking
  goes through the badge store, so every badge in the CRM updates.
- [x] **Result** (`VerificationResult.tsx`):
  - a status chip: VERIFIED, RISKY, INVALID, UNKNOWN;
  - a yes/no flags list: valid syntax, accepts mail, deliverable, catch-all, disposable, role account;
  - a "Did you mean <suggestion>" line.
- [x] **Bulk check** (`BulkCheckCard.tsx`):
  - upload a CSV or XLSX file;
  - it is sent base64 with its filename and the page url;
  - an EMAIL_VERIFY background job starts;
  - a toast with the address count;
  - an "N running" info line.
- [x] **History table** (`HistoryTable.tsx`). Server-side. Columns:
  - email, with the suggestion under it;
  - status chip;
  - source: SINGLE or BULK;
  - checked by;
  - checked on.
  It has search (email and checked-by) and filters (email, status, source, job id, date). The default sort is
  newest first.
- [x] **Polling.** While a job runs, the history refreshes every 5 seconds. When the job finishes, it reloads and
  resets the badge store.
- [x] **Badges across the CRM.** `crmEmailStatuses(emails)` gives the newest status of up to 200 addresses. The badge
  shows next to every email on lead lists and lead pages.

### Server behaviour

- [x] **Verifier.** An SMTP verifier service. Duncit runs a self-hosted Reacher (`emailVerification.client.ts`):
  - `REACHER_INTERNAL_URL` and an optional `REACHER_HEADER_SECRET` header;
  - a 60-second timeout;
  - BAD_GATEWAY when it is not configured or is down;
  - Reacher's reachability maps safe to VERIFIED, risky to RISKY, invalid to INVALID and unknown to UNKNOWN.
- [x] **Stored flags:** is_valid_syntax, accepts_mail, can_connect_smtp, is_deliverable, is_catch_all,
  has_full_inbox, is_disabled, is_disposable, is_role_account, suggestion.
- [x] **Malformed addresses.** `checkAndRecord` records a malformed address as INVALID without an SMTP call.
- [ ] **Store.** Each check is a record: email, status, flags, source, job_id, revalidated_from, checked_by. They are
  indexed on email + created_at. The newest record per email is the current status.
- [x] **File reading** (`emailVerification.csv.ts`, `extractEmails`):
  - reads the first sheet of a CSV or XLSX file;
  - the email column is the first header matching `/e-?mail/i`. Otherwise it is the column with the most
    email-shaped cells, and the file is taken to have no header;
  - values are de-duplicated and lowercased. Malformed values are kept, so they are recorded as INVALID;
  - errors: "Could not read the uploaded file", "no sheet", "No email column found — add a header named email",
    "The email column is empty";
  - at most 5,000 addresses: "This file has N emails — split it into files of up to 5000".
- [x] **Job step** (`emailVerification.step.ts`):
  - waves of 5 addresses;
  - adds to the succeeded and failed counts and advances the cursor;
  - keeps at most 20 failures;
  - if every address in a wave failed, the verifier is down and the job stops.
- [x] **Status lookup.** At most 200 addresses per call (`emailVerification.service.ts`).

### MCP

- Duncit, auto-exposed: `crm_crm_email_statuses`, `crm_crm_email_verifications_table`, `crm_crm_verify_email`,
  `crm_crm_verify_emails_bulk`.
- [x] dashapp must expose these reads: `get_email_statuses` and `list_email_checks`. Generic `list_records` on
  `email-checks` exists, but it is read-only because the module is `writes: extension`.
- [x] dashapp must expose these writes: `verify_email` and `verify_emails_bulk` (takes a file, starts a job).

### dashapp today

- Files:
  - `portals/crm/web/src/EmailVerifier.tsx` (158 lines);
  - route `POST tools/verify` (at most 200 per call; DNS-over-HTTPS through `CRM_DNS_URL`; no SMTP);
  - module `email-checks` (email, status valid|risky|invalid|unknown, validFormat, hasMailServer, disposable,
    roleAccount, suggestion, origin, lead).
- What it has: a single check; a bulk CSV parsed in the browser and sent in chunks of 200, up to 5,000; a history
  table with email, result and checked date.
- Status: **shallow**.
- [x] Gap: no SMTP mailbox check, so there is no deliverable, catch-all, full-inbox or disabled flag. Only DNS/MX,
  disposable and role checks exist.
- [x] Gap: no XLSX, no server-side email-column detection and no background job. The browser loops in chunks and the
  work stops if the tab closes.
- [x] Gap: the history has no source or checked-by column, no filters, no job filter and no polling.
- [x] Gap: no email status badges on lead lists and lead pages, and no status lookup endpoint.
- [x] Gap: no MCP tools.

### Size

8 components: 5 page files and 3 form components.

---

## Group: move-leads (Move leads to another lead type)

### Routes and sources

- [x] Route `/tools/move-leads`.
- [x] Page sources: `portals/crm/src/pages/tools/move-leads/`: `index.tsx`, `MoveLeadsGuide.tsx`,
  `MoveLeadsTable.tsx`, `MoveResult.tsx`.
- [x] Form sources: `portals/crm/src/forms/move-leads/`: `move-leads.form.tsx`, `move-leads.types.tsx`.
- [x] Shared schema: `packages/forms/src/schemas/move-leads.ts`.
- [x] API: `portals/crm/src/api/leadMove.gql.ts`.
- [x] Server: `server/src/modules/crm/leadMove/`: `leadMove.rules.ts`, `leadMove.service.ts`, `leadMove.linked.ts`,
  `leadMove.list.ts`, `leadMove.resolver.ts`, `leadMove.schema.ts`.
- [x] MCP: `server/src/microservices/mcp/tools/crm/lead-move.tools.ts`.

### Screens

- [x] **Intro and tour** (`MoveLeadsGuide.tsx`). An intro with a summary and 3 steps that can be dismissed, a "Start
  tour" button, and a first-run tour of 2 steps: the form, then the table.
- [x] **Form** (`move-leads.form.tsx`, `move-leads.ts`):
  - [x] From: a select of lead types. Default: the first type;
  - [x] To: a select of lead types. The option equal to From is disabled, and To is cleared when From changes to the
    same value. Required: "Pick a lead type to move to". Must differ from From: "Pick a different type";
  - [x] Reason: optional, max 300 ("Keep the reason under 300 characters");
  - [x] the submit button reads "Move N leads". It is disabled with nothing picked or more than 100 picked;
  - [x] a status line: "Tick the leads to move", "N selected", or in red "At most 100 at a time".
- [x] **Picker table** (`MoveLeadsTable.tsx`). Server-side, with a tick box on every row. Columns:
  - name;
  - "area, city";
  - status (the stage);
  - owner ("Unassigned" when there is none);
  - quality score (rounded, or an em dash);
  - created date.
  It has search (name, city, phone, email), sort by these columns (default newest first) and paging. Its state is
  kept per From type (`crm-move-leads-<from>`).
- [x] **Confirm.** "Move N leads from <From> to <To>?", with a busy label "Moving…".
- [x] **After the move:**
  - a toast "moved, skipped, failed", as a warning when any failed;
  - the selection is cleared and the table refetched.
- [x] **Result** (`MoveResult.tsx`). An alert titled "How the move went", closable, a warning when any failed. It has
  the counts, then a list with one row per lead:
  - an outcome chip: MOVED, SKIPPED, FAILED;
  - the name, or the id;
  - "Open lead", linking to the lead under its new type, unless it failed;
  - a detail line: the reason, and the fields kept in its notes.

### Server behaviour

- [x] **Input check** (`checkMoveInput`):
  - from and to must be real lead types, and must differ;
  - ids are de-duplicated: 1 to 100, each at most 64 characters;
  - the reason is at most 300.
- [x] **One transaction per lead.** One failure leaves the others moved. dashapp keeps one `leads` collection, so a
  move is a single patch of `leadType` and the per-lead outcome rules still apply.
- [x] **Outcomes.** Already of the target type: SKIPPED ("Already one of the <type>s"). Not found: FAILED ("Not found
  among the <type>s"). A concurrent move: SKIPPED, or FAILED with "Someone else is moving this lead right now".
- [x] **Target requirements** (`moveProblem`). Duncit: "A venue lead needs a city". dashapp: check the target type's
  required fields and refuse, naming each missing field.
- [x] **Fields** (`buildMovedLead`):
  - every field the target type also has is copied;
  - named equivalents are followed, configurable in dashapp. Duncit's examples: logo to profile photo, organization
    name to brand name, community size to member count;
  - every other non-blank value is written into the notes as "<Label>: <value>". Id lists are shown as the names they
    point at.
- [x] **Stage** (`statusFor`). The lead keeps its stage if the target type's pipeline has it. Otherwise it gets the
  nearest earlier stage the target has, otherwise the target's first stage. The note then says "Status was X".
- [x] **Move note** (`moveNote`). Appended to the notes:
  - "Moved from <A> to <B> on <date> by <person>.";
  - "Reason: …";
  - "Status was …";
  - linked records that were removed;
  - "<A> fields kept here:" and its lines;
  - "Not shown on a <b>: <records>. They come back if it is moved back."
- [x] **Linked records** (`leadMove.linked.ts`). Every record that hangs off the lead follows it: call and email logs,
  reminders, audience lists, campaign recipients, media, AI threads, social chats, website pages, survey answers.
  Records the target type cannot show stay behind, are listed in the note, and return on a move back.
- [x] **Rescore.** The old quality record is removed and the lead is rescored under the target type's model
  (trigger CREATE).
- [x] **Audit.** The change log records the change with the person behind it.
- [x] **Picker query** (`leadMove.list.ts`). It returns no contact details: id, type, name, city, area, stage, owner,
  quality score, created_at.

### MCP

- Duncit, curated:
  - `list_crm_leads_to_move` (from, search, sort NEWEST/OLDEST/NAME/SCORE_DESC/SCORE_ASC, page, page_size up to 100);
  - `move_crm_leads` (needs confirm; from, to, lead_ids, reason). It answers per lead the outcome, the reason,
    `carried_fields` and `open_url`.
- Duncit, auto-exposed: `crm_crm_leads_to_move`, `crm_move_crm_leads`.
- [x] dashapp must expose `list_crm_leads_to_move` (read) and `move_crm_leads` (write, needs confirm). Its answer must
  include `open_url` per lead.

### dashapp today

- Files: `portals/crm/web/src/MoveLeads.tsx` (129 lines), route `POST tools/move` (`routes.rs` `move_leads`),
  `rules.rs` `move_note` and `carry_custom`.
- What it has: From and To selects, search, picking up to 100, reason, confirm, and a results list with outcome and
  carried fields. Custom fields the target type lacks go into the notes, and the lead is rescored.
- Status: **shallow**.
- [x] Gap: the picker shows only the first 100 matches. It has no columns (area/city, stage, owner, score, created),
  no sort and no paging.
- [x] Gap: the To option equal to From is not disabled. There are no "Open lead" links in the result and no toast.
- [x] Gap: no required-field check on the target type, no stage remapping, and no "Status was" line in the note.
- [x] Gap: no intro or first-run tour.
- [x] Gap: no MCP tools.

### Size

7 components: 4 page files and 3 form files.

---

## Group: email-templates (Email templates: list, MJML editor, variables, images, attachments, test send, AI writer)

### Routes and sources

- [x] Routes `/email-templates` (list) and `/email-templates/:id` (editor).
- [x] Page sources: `portals/crm/src/pages/email-templates/`:
  - `index.tsx`, `TemplatesTable.tsx`, `CreateTemplateDialog.tsx`
  - `EditorPage.tsx`, `useEmailTemplateEditor.ts`, `TemplateEditorPanel.tsx`, `EditorActionsBar.tsx`
  - `MjmlEditorPane.tsx`, `MjmlAiButton.tsx`, `ImageLibraryDialog.tsx`, `insertMjmlImage.ts`
  - `AttachmentsSection.tsx`, `SendTestDialog.tsx`, `VariableChips.tsx`
  - `PreviewVariablesPane/` (`PreviewVariablesPane.tsx`, `DeclaredVariablesList.tsx`, `paneTabs.tsx`)
- [x] Shared code:
  - `packages/forms/src/schemas/email-template.ts`
  - `portals/crm/src/config/leadVariables.ts` (`CRM_EMAIL_VENUE_VARIABLES` and `CRM_EMAIL_HOST_VARIABLES` from
    `@duncit/utils`)
  - `crmInsertMjmlImage` and `crmEmailTemplateSlug` from `@duncit/utils`
- [x] API: `portals/crm/src/api/emailTemplates.gql.ts`, `portals/crm/src/api/emailSettings.gql.ts`
  (`CRM_EMAIL_STARTER`, `GENERATE_CRM_EMAIL_MJML`).
- [x] Server: `server/src/modules/crm/emailTemplate/`: `crmEmailTemplate.model.ts`, `.service.ts`, `.resolver.ts`,
  `.schema.ts`, `crmEmailAi.ts`. It also uses the core MJML helpers in
  `server/src/modules/content/emailTemplate/emailTemplate.service.ts`.

### Screens

- [x] **List page header** (`index.tsx`): title, intro text, a "Settings" button (to `/email-templates/settings`) and
  "New template" in the table toolbar.
- [x] **Templates table** (`TemplatesTable.tsx`). Server-side. Columns:
  - name (bold);
  - slug (monospace);
  - "For": an enum chip of the audience. Duncit: VENUE, HOST, ECOMM, STATIC. dashapp: its lead types, plus "Any" and
    "Static";
  - subject;
  - active chip;
  - updated;
  - created;
  - actions: edit and delete, each with a label naming the template.
  Clicking a row opens the editor. It has search (name, slug, subject), filters (name, slug, subject, target,
  active, created, updated), default sort name ascending, and an empty text.
- [x] **Delete.** A destructive confirm, "Delete <name>?", then a snackbar.
- [x] **Create dialog** (`CreateTemplateDialog.tsx`):
  - [x] Step 1: pick the audience from cards (icon, label, hint), one per audience plus "Static, no variables".
  - [x] Step 2: the fields, with a "Change" link back to step 1:
    - name: required;
    - slug: optional; the placeholder shows the slug derived from the name, with a helper text;
    - subject: required;
    - "Seed MJML with AI": a button that rewrites the starter for this audience.
  - [x] The body starts from the shared starter MJML (`crmEmailStarterMjml`).
  - [x] The rules (`makeEmailTemplateCreateSchema`): audience, name and subject are required, and the slug or the
    slug derived from the name must not be empty.
  - [x] After creating, the editor opens.
- [x] **Editor page** (`EditorPage.tsx`):
  - "Back to templates";
  - the slug shown read-only;
  - a spinner while loading;
  - "Template not found" when the id is unknown.
- [x] **Editor fields** (`TemplateEditorPanel.tsx`):
  - name;
  - slug: disabled, "Used by code, cannot be edited";
  - subject: with a hint that variables work in the subject.
- [x] **MJML source pane** (`MjmlEditorPane.tsx`):
  - a code editor: html language, no minimap, font 13, tab size 2, word wrap;
  - a toolbar: "Format and tidy", "Verify MJML" (renders and shows the issue count in a snackbar), "Image library",
    and an AI button.
- [x] **AI writer** (`MjmlAiButton.tsx`). A popover with a required multiline prompt and Apply. It sends the
  instruction, the current MJML and the audience, and replaces the source with the answer. An error shows inside the
  popover.
- [x] **Image library** (`ImageLibraryDialog.tsx`):
  - upload an image, refused when it is over the size cap. The upload is saved to the template at once;
  - a grid of thumbnails, each with "Insert image" (adds an `<mj-image>`; it never inserts on its own), "Copy URL"
    and "Remove from library";
  - an empty state.
- [x] **Preview and variables pane** (`PreviewVariablesPane.tsx`, `paneTabs.tsx`). Two tabs, Preview and Variables,
  kept in the URL. The default is Preview.
  - [x] Preview: the server render in a sandboxed iframe, re-rendered 600 ms after the MJML or sample values change.
    The first 3 render errors show as a warning. A fullscreen dialog shows the preview larger.
  - [x] Variables, part 1: "Detected in template" chips (`VariableChips.tsx`) with a "Sync all" button. A detected
    variable that is not available for the audience is red and listed in a warning.
  - [x] Variables, part 2: the "Available for <audience>" chips. Clicking one declares or undeclares it; its copy
    icon copies `{{ key }}`. A Static template shows a note instead.
  - [x] Variables, part 3: "Default values" (sample values). They are used for the preview and the test send, and as
    the fallback when composing.
  - [x] Variables, part 4: "Declared variables" (`DeclaredVariablesList.tsx`). Each row edits the key and the
    description, can copy `{{ key }}`, and can be removed.
- [x] **Attachments** (`AttachmentsSection.tsx`). Image or video files only, at most 25 MB each. They are uploaded,
  shown as chips that link to the file and can be removed, and are sent with every email from this template.
  dashapp: `web/src/templates/AttachmentsSection.tsx` ("Only image or video files are allowed.", "Max 25MB per
  attachment.", 10 in all). Images go into the engine file store and travel as attached files. The engine store takes
  no video, so videos live in the CRM's own GridFS bucket `crm_email_videos` (`server/src/templates/videos.rs`),
  upload in base64 chunks under the 256 KB body limit (`POST …/videos`, `PUT …/videos/uploads/{upload}/{n}`,
  `POST …/finish`, `DELETE …/videos/{id}`), are checked by their bytes (MP4, MOV, WebM, Matroska, Ogg, AVI), are
  served without a session at `/api/crm-email/{org}/videos/{id}`, and go as a "Videos" link block in the email (the
  outbox takes image files only). MCP: `get_email_template` lists `videos`, `list_email_template_videos`,
  `remove_email_template_video` (confirmed).
- [x] **Actions bar** (`EditorActionsBar.tsx`):
  - Save: disabled unless there are changes. Image uploads do not count as changes, since they are already saved;
  - "Send test";
  - Delete: destructive confirm, then back to the list;
  - an "Active" switch;
  - an "Unsaved changes" hint.
- [x] **Test send** (`SendTestDialog.tsx`):
  - a "To" field that must be a valid email;
  - it sends the sample values;
  - the result shows as a snackbar, and an error also shows inside the dialog;
  - "Save the template first" when it has no id.

### Server behaviour

- [x] **Store** (`crmEmailTemplate.model.ts`). Kept apart from system email templates. Fields:
  - template_id (a UUID), slug (unique), name, description, subject;
  - target or audience;
  - mjml;
  - variables[] (key, description, sample);
  - images[] (url, name), attachments[] (url, name);
  - is_active, created_by.
- [x] **Create.** The slug comes from the slug or the name; empty is refused ("Slug is required"); a duplicate is a
  CONFLICT ("A CRM template with that slug already exists").
- [x] **Update, delete, image library.** Update sets only the fields it is given; a missing template is NOT_FOUND.
  Images are added and removed one at a time, by url, and saved at once.
- [x] **Render** (`renderForCrm`). The same render is used for the preview, compose and the test send:
  1. The MJML goes inside the shared "service" fragment (header and footer).
  2. The brand values are filled in: logo (the CRM's chosen logo, if any), brand name, footer copy.
  3. The CRM email theme is applied (see `email-template-settings`).
  4. MJML is compiled to HTML.
  The answer is the html, the errors and the `detected_variables`.
- [x] **Placeholders.** `{{ name }}` and `{{ custom.<key> }}` are filled in up to 4 passes (`applyVars`). Detection
  lists every placeholder used.
- [x] **Test send.** Render with the given values, fill in the subject, and send through the email provider with the
  attachments. Answer `{ ok, message }`. dashapp queues it in the outbox with the image attachments and the video
  links (`service::send_test`); lead emails get the links through `templates::videos::add_links`.
- [x] **AI writer** (`crmEmailAi.ts`). It writes MJML from:
  - the system prompt `crm.email_mjml` and the user prompt `crm.email_mjml.user`;
  - the audience description;
  - the list of brand images (banners and images, with their sizes and urls).
  The colours stay on the theme tokens, so a later theme change applies too.
- [x] **Starter.** `crmEmailStarterMjml` answers the shared starter body.

### MCP

- Duncit, auto-exposed:
  - reads: `crm_crm_email_templates`, `crm_crm_email_templates_table`, `crm_crm_email_template`,
    `crm_render_crm_email_template`, `crm_crm_email_starter_mjml`;
  - writes: `crm_create_crm_email_template`, `crm_update_crm_email_template`, `crm_delete_crm_email_template`,
    `crm_send_crm_test_email`, `crm_add_crm_email_template_image`, `crm_remove_crm_email_template_image`,
    `crm_generate_crm_email_mjml`.
- [x] dashapp: generic `list_records`, `get_record`, `create_record`, `update_record` and `delete_record` on
  `email-templates` already exist. They must carry the new fields: mjml, variables, images, attachments.
- [x] dashapp must expose `render_email_template` (read).
- [x] dashapp must expose these writes: `send_test_email`, `generate_email_mjml`, `add_email_template_image`,
  `remove_email_template_image`.

### dashapp today

- Files:
  - module `email-templates` in `portals/crm/portal.json`: name, slug (pattern), audience, subject, body (a plain-text
    or simple-HTML longtext), description, active;
  - route `POST templates/render`;
  - the template preview inside `portals/crm/web/src/EmailSettings.tsx`.
- What it has: list, create, edit and delete through the generic module screens, and a filled-in preview of the
  subject and body with sample values.
- Status: **shallow**.
- [x] Gap: no MJML, so no responsive email, no compile errors and no "Verify". No starter body.
- [x] Gap: no editor page with a code editor, no live sandboxed preview and no fullscreen preview.
- [x] Gap: no declared variables with descriptions and default values, and no detected, available or foreign
  variable chips. Unknown placeholders are only reported by the render route.
- [x] Gap: no per-template image library, no attachments, no test send and no AI writer.
- [x] Gap: no audience-card create flow, and the slug is not derived from the name.
- [x] Gap: no MCP render, test-send or AI tools.

### Size

17 components (19 files outside `settings/`).

---

## Group: email-template-settings (Email templates settings: brand library, theme, AI prompts)

### Routes and sources

- [x] Route `/email-templates/settings`, with tabs `assets`, `theme` and `prompts` in `?selectedtab=`.
- [x] Page sources: `portals/crm/src/pages/email-templates/settings/`:
  - `index.tsx`, `settingsTabs.tsx`
  - `BrandAssetsPanel.tsx`, `BrandAssetGroup.tsx`, `brandGroups.ts`, `useBrandAssets.ts`
  - `ThemePanel.tsx`, `ThemePreview.tsx`, `PromptsPanel.tsx`
- [x] Form sources:
  - `portals/crm/src/forms/email-theme/`: `email-theme.form.tsx`, `email-theme.schema.ts`, `themeFieldCopy.ts`,
    and `sections/` (`ThemeColorsSection`, `ThemeTypographySection`, `ThemeShapeSection`, `ThemeDarkSection`,
    `ColorField`, `SliderField`);
  - `portals/crm/src/forms/email-prompt/`: `email-prompt.form.tsx`, `email-prompt.schema.ts`.
- [x] Shared schemas: `packages/forms/src/schemas/email-theme.ts`, `packages/forms/src/schemas/email-prompt.ts`.
- [x] API: `portals/crm/src/api/emailSettings.gql.ts`.
- [x] Server: `server/src/modules/crm/emailTemplate/`: `crmEmailSettings.model.ts`, `crmEmailSettings.service.ts`,
  `crmEmailTheme.ts`, `crmEmailAi.ts`.

### Screens

- [x] **Page** (`index.tsx`):
  - "Back to templates", a title and a subtitle;
  - scrollable tabs: "Logos & Images", "Theme Configuration", "Prompt Injection";
  - a spinner while loading, and an error alert with Retry.
- [x] **Brand library** (`BrandAssetsPanel.tsx`, `BrandAssetGroup.tsx`):
  - [x] an info intro;
  - [x] three shelves: Logos, Banners, Images. Each has a title, a hint, an upload button that takes several PNG,
    JPG or GIF files, and an image grid with an empty text;
  - [x] each tile shows the image, its name, a meta line (size and dimensions) and a badge "Email logo" on the chosen
    logo;
  - [x] tile actions:
    - preview;
    - "Use as email logo" or "Use the organization logo" (logos only);
    - replace the file;
    - rename;
    - move to another shelf;
    - delete: destructive, "Delete <name>? Templates that use it lose it".
  - [x] upload errors are listed in a warning, and action errors in an error alert. dashapp:
    `web/src/templates/settings/BrandAssetGroup.tsx` (shelves, tiles, meta line "PNG · 300×80 · 1.2 KB", "Email logo"
    badge, actions menu with "Use as email logo" / "Use the organization logo instead", Replace file, Rename,
    Move to <shelf>, Delete) and `BrandAssets.tsx` (warning list of upload problems, error alert for actions, hidden
    while renaming; each change reloads the settings).
- [x] **Theme** (`ThemePanel.tsx`, `email-theme.form.tsx`). The form is on the left and a live preview on the right.
  - [x] Colours (`ThemeColorsSection.tsx`, `ColorField.tsx`). Grouped as brand (primary, accent), text (heading,
    text, muted) and surfaces (background, card, panel, border). Each colour is a native swatch beside a hex field:
    `#abc` or `#aabbcc`, "Must be a hex colour". Each has a hint.
  - [x] Typography (`ThemeTypographySection.tsx`). Heading font and body font are selects, each option shown in its
    own face: Inter, Poppins, Montserrat, Lato, Playfair Display, Helvetica/Arial, Georgia. The base font size is a
    slider from 13 to 18 px.
  - [x] Shape (`ThemeShapeSection.tsx`, `SliderField.tsx`). Sliders: content padding 16-48 px, button radius 0-28 px,
    panel radius 0-28 px.
  - [x] Dark mode (`ThemeDarkSection.tsx`). A radio, AUTO (follow the mail app) or LIGHT only. With AUTO, five dark
    colours: background, card, heading, text, primary. With LIGHT, a note.
  - [x] Buttons:
    - "Use defaults" fills the form with the default tokens; nothing is saved yet;
    - "Save theme" is disabled unless the form changed;
    - a toast "Theme saved".
- [x] **Live preview** (`ThemePreview.tsx`):
  - every valid change renders the starter email on the server under the unsaved theme, 450 ms after typing stops;
  - a desktop (640 px) / phone (375 px) toggle;
  - a progress bar while rendering;
  - the error shown;
  - a sandboxed iframe 720 px tall, sticky on wide screens.
- [x] **Prompts** (`PromptsPanel.tsx`, `email-prompt.form.tsx`). One card per prompt: system, then user.
  - [x] Each card has a title and a hint, then chips of its placeholders. A required placeholder is filled; hovering
    a chip shows its description.
  - [x] The prompt text: multiline monospace, 12 rows for the system prompt and 6 for the user prompt, up to 28. A
    counter shows "N / 8000".
  - [x] Rules: required, at most 8,000 characters. Every required `{{placeholder}}` must stay in the text: "Missing
    {{x}}".
  - [x] "Save prompt" is disabled unless the text changed. "Reset to default" asks a destructive confirm first.
  - [x] An info intro says these prompts are the CRM's own. A warning shows when the prompts are not seeded yet.

### Server behaviour

- [x] **One settings document per organization** (`crmEmailSettings.model.ts`):
  - assets[]: kind (LOGO, BANNER, IMAGE), url, name, mime_type, size_bytes, width, height, created_by, created_at;
  - primary_logo_id;
  - theme;
  - updated_by.
- [x] **Assets** (`crmEmailSettings.service.ts`):
  - only https urls;
  - PNG, JPEG or GIF only. SVG and WebP are refused, "they do not show in every mail app";
  - at most 100 assets: "The library holds up to 100 images — remove some first";
  - names are trimmed to 120 characters.
- [x] **Update an asset.** Rename it, move it to another shelf, or replace its file; the id stays. A logo moved to
  another shelf stops being the email logo.
- [x] **Remove an asset.** The image is removed, and stops being the email logo, in the same write.
- [x] **Choose the email logo.** Only an uploaded LOGO can be chosen: "Only an uploaded logo can be the email logo".
  Choosing none puts the organization's brand logo back.
- [x] **Theme** (`crmEmailTheme.ts`):
  - `validateThemeInput` refuses a wrong value field by field: a hex colour, a known font key, whole-number pixel
    ranges, a colour mode of AUTO or LIGHT;
  - `completeTheme` fills any missing field from the default tokens;
  - Reset clears the theme;
  - `applyCrmEmailTheme` remaps the token colours (light, plus dark style spans when AUTO, nothing dark when LIGHT),
    applies the shapes, and adds the font links and dark-mode meta in the head.
- [x] **Render context.** It gives the theme, the chosen logo's url, and the brand images (every non-logo asset) as
  text for the AI writer.
- [x] **Prompts** (`crmEmailAi.ts`):
  - only the two CRM prompt keys can be edited (FORBIDDEN otherwise);
  - NOT_FOUND when they are not seeded yet;
  - "Reset" restores the shipped default;
  - the server also refuses a body that drops a required placeholder.

### MCP

- Duncit, auto-exposed:
  - reads: `crm_crm_email_settings`, `crm_crm_email_ai_prompts`, `crm_render_crm_email_theme_preview`;
  - writes: `crm_update_crm_email_theme`, `crm_reset_crm_email_theme`, `crm_add_crm_email_brand_assets`,
    `crm_update_crm_email_brand_asset`, `crm_remove_crm_email_brand_asset`, `crm_set_crm_email_primary_logo`,
    `crm_update_crm_email_ai_prompt`, `crm_reset_crm_email_ai_prompt`.
- [x] dashapp must expose these reads: `get_email_settings`, `preview_email_theme`, `list_email_ai_prompts`.
- [x] dashapp must expose these writes: `update_email_theme`, `add_email_brand_assets`, `update_email_brand_asset`,
  `set_email_logo`, `update_email_ai_prompt`.
- [x] Three writes also need the person's confirmation: `reset_email_theme`, `remove_email_brand_asset` and
  `reset_email_ai_prompt`.

### dashapp today

- `portals/crm/web/src/EmailSettings.tsx` (112 lines) is a different page: sender name, reply-to, signature, footer,
  the list of placeholders, and a template preview (routes `GET|PUT settings/email`). Keep it as a fourth tab, "Sender".
- Status: **missing**. There is no brand library, no email theme, no AI prompts and no live themed preview.
- [x] Gap: the whole brand library: assets, shelves, the email logo, replace, rename and move.
- [x] Gap: the theme model, its validation, the default tokens, the themed render and the desktop/phone preview.
- [x] Gap: the editable AI prompts with required placeholders and reset. dashapp has no AI client in the engine.
- [x] Gap: no MCP tools.

### Size

19 components: 7 settings components, 9 theme-form files and 3 prompt-form files.

---

## Group: call-prompts (AI call prompts: static content)

### Routes and sources

- [x] Route `/call-prompts`. dashapp: section `call-scripts` ("Call prompts", Sales), `web/src/data/CallPrompts.tsx`, `server/src/data/call_prompts.rs`.
- [x] Page sources: `portals/crm/src/pages/call-prompts/`: `index.tsx`, `CallPromptsTable.tsx`,
  `CallPromptDialog.tsx`.
- [x] Form sources: `portals/crm/src/forms/call-prompt/`: `call-prompt.form.tsx`, `call-prompt.types.tsx`.
- [x] Shared schema: `packages/forms/src/schemas/call-prompt.ts`.
- [x] API: `portals/crm/src/api/call.gql.ts` (the prompt part).
- [x] Server: `server/src/modules/crm/callPrompt/`: `.model.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`.

### Screens

- [x] **Header:** an icon, the title "Static Content", an intro text, and "Add Static Content" in the table toolbar.
- [x] **Table** (`CallPromptsTable.tsx`). Server-side. Columns:
  - name, with the description under it;
  - language;
  - active chip;
  - created;
  - actions: edit and delete.
  It has search (name, description, context), filters (name, active, language, created), default sort active
  first then name, and the empty text "No Static Content yet. Click "Add Static Content" to create your first AI
  Call prompt."
- [x] **Create or edit dialog** (`CallPromptDialog.tsx`, `call-prompt.form.tsx`). Fields:
  - [x] name: required, 2-80, with a hint;
  - [x] description: optional, max 200, with a hint;
  - [x] language: a select, required, default `auto`. Options: auto, hi-IN, en-IN, bn-IN, ta-IN, te-IN, mr-IN;
  - [x] static content (context): required, multiline, 10-5,000, with a hint;
  - [x] active: switch, default on;
  - [x] Save is disabled until the form is valid. A server error shows in the dialog. The button reads "Add" or
    "Save changes".
- [x] **Delete.** A destructive confirm, "Delete <name>?".

### Server behaviour

- [x] **Store.** Fields: name, description, context, language (default `auto`), is_active, created_by. Indexed on
  `is_active` and `name`.
- [x] **Create.** Name and context are required. Update sets only the fields it is given. A missing prompt is
  NOT_FOUND.
- [x] **resolveContext(id).** Answers the context and language of an active prompt only. The AI Call (voice agent)
  uses it as the system prompt. dashapp: call scripts shown on the lead page for their type stay the consumer; an AI
  call consumer is out of this scope.
- [x] **Validation.** The server must enforce the same lengths as the form. Duncit checks only "required" on the
  server.

### MCP

- Duncit, auto-exposed: `crm_crm_call_prompts`, `crm_crm_call_prompts_table`, `crm_crm_call_prompt`,
  `crm_create_crm_call_prompt`, `crm_update_crm_call_prompt`, `crm_delete_crm_call_prompt`.
- [x] dashapp: generic `list_records`, `get_record`, `create_record`, `update_record` and `delete_record` on
  `call-scripts` cover it. They must apply the length rules.

### dashapp today

- Module `call-scripts` in `portals/crm/portal.json`: name, description, language (the same 7 options), audience,
  script (longtext, help text "10 to 5000 characters"), active. It uses the generic list and dialog.
- Status: **shallow**.
- [x] Gap: lengths are not enforced. The name needs `minLength` 2 and `maxLength` 80, the description `maxLength`
  200, and the script `minLength` 10 and `maxLength` 5000 in `portal.json`.
- [x] Gap: the list shows no description under the name, does not search the script text, and does not sort active
  ones first.
- [x] Gap: no empty-state text that points to "Add".

### Size

6 components: 3 page files and 3 form files.

---

## Group: services-offered (Services offered catalogue)

### Routes and sources

- [x] Route `/data/services-offered`. dashapp: section `services-offered` (Data), `web/src/data/ServicesOffered.tsx`, `server/src/data/services.rs`.
- [x] Page sources: `portals/crm/src/pages/data/services-offered/`: `index.tsx`, `ServicesOfferedTable.tsx`,
  `ServiceOfferedForm.tsx`, `EditServiceOfferedDialog.tsx`, `ServiceTargetSwitches.tsx`.
- [x] Shared code: `portals/crm/src/config/serviceTargets.ts`, which re-exports `crm-service-targets` from
  `@duncit/utils`.
- [x] API: `portals/crm/src/api/data.gql.ts`.
- [x] Server: `server/src/modules/crm/serviceOffered/`: `.model.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`.

### Dropped

The Super › Category › Sub taxonomy is Duncit's pod `Category` tree. In dashapp it becomes an optional org-defined
grouping: a group text or select, plus an optional sub-group.

### Screens

- [x] **Header:** an icon, the title and an intro. "Add service offered" is in the table toolbar.
- [x] **Table** (`ServicesOfferedTable.tsx`). Server-side. Columns:
  - title (bold);
  - group and sub-group (replace super, category and sub; not sortable, filterable by name);
  - "Applies to": chips of lead types, collapsed to "All lead types" when every type is on;
  - hidden columns: one boolean per lead type (sortable and filterable), and sort order;
  - active chip;
  - created;
  - actions: edit and delete.
  It has search (title, slug), default sort `sort_order` then title, and an empty text.
- [x] **Add dialog** (`ServiceOfferedForm.tsx`):
  - [x] the group: required. In Duncit it is a cascading select of super › category › sub, each choice clearing the
    lower ones, with helpers "No categories under this…";
  - [x] titles: a multi-entry chip input. Typing a title and pressing Enter adds it. Titles are normalised: trimmed,
    and de-duplicated by slug;
  - [x] lead-type switches (`ServiceTargetSwitches.tsx`): one switch per lead type, plus "All" (on turns every type
    on, off turns them all off). At least one must stay on: "Turn on at least one lead type";
  - [x] Add is disabled until the group, at least one title and at least one type are set. A server error shows in
    the dialog.
- [x] **Edit dialog** (`EditServiceOfferedDialog.tsx`):
  - title: required, "Duplicate titles in the same category are refused";
  - active switch;
  - lead-type switches.
  The group cannot be changed.
- [x] **Delete.** A destructive confirm, "Delete service <title>?".

### Server behaviour

- [x] **Store** (`serviceOffered.model.ts`). Fields: title, slug, group refs, one `applies_to_<type>` flag per lead
  type, is_active, sort_order, created_by. Unique on (group, sub-group, slug).
- [x] **Slug** (`slugifyTitle`). "Sound & Lighting!" becomes "sound-lighting". Duplicates are checked by slug within
  the group.
- [x] **Create many** (`createMany`):
  - the group is required, and at least one title ("Add at least one service title");
  - at least one target type: "Pick at least one lead type";
  - titles already in the group are skipped quietly, so adding again does nothing;
  - the batch itself is de-duplicated by slug.
- [x] **Update** (`update`):
  - a re-title checks for a duplicate slug: CONFLICT, "A service with that title already exists in this category";
  - the type flags must keep at least one on;
  - a missing service is NOT_FOUND.
- [x] **List for lead forms.** Filter by group, active and one lead type (`list`), with a text search. Sort by
  `sort_order`, then title. A lead form's "services" field offers the active titles for its type and group.

### MCP

- Duncit, auto-exposed: `crm_crm_services_offered`, `crm_crm_services_offered_table`,
  `crm_create_crm_services_offered`, `crm_update_crm_service_offered`, `crm_delete_crm_service_offered`.
- [x] dashapp must expose `list_services_offered` (read).
- [x] dashapp must expose these writes: `create_services_offered` (many titles at once), `update_service_offered`,
  `delete_service_offered`.
- [x] Alternatively, model it as a `services-offered` module and get the generic tools, plus a bulk-titles create
  route.

### dashapp today

- Nothing exists. Status: **missing**.
- [ ] Gap: the catalogue module, the bulk-title create, the per-lead-type flags, the slug duplicate check, and a lead
  field that picks from the catalogue.

### Size

5 components.

---

## Group: managed-option-lists (Managed option lists: the generic part of Data › Venues)

### Routes and sources

- No route of its own in dashapp. It is the generic part of the excluded `/data/venues/amenities` and dashapp: section `option-lists` (Data) with one tab per list, `web/src/data/OptionLists.tsx` and `ManagedOptionList.tsx`, `server/src/data/options.rs`; section `option-list-values` lists every entry read-only.
  `/data/venues/event-suitability`.
- [x] Page sources: `portals/crm/src/pages/data/venues/`: `ManagedOptionList/ManagedOptionList.tsx`,
  `ManagedOptionList/useManagedOptions.ts`, `ManagedOptionRow.tsx`, `ManagedOptionEditRow.tsx`.
- [x] API: `portals/crm/src/api/data.gql.ts`.
- [x] Server: `server/src/modules/crm/managedOption/`: `.model.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`.
- [x] Shared helpers in `@duncit/utils`: `crmSortManagedOptions`, `crmFilterManagedOptions`, `crmNextManagedOrder`.

### Dropped

The AMENITY and EVENT_SUITABILITY groups and their venue seed lists (`AmenitiesPage.tsx`, `EventSuitabilityPage.tsx`).
In dashapp a group is any org-defined picklist that a lead select field reads its options from.

### Screens

- [x] **The list** (`ManagedOptionList.tsx`). A card with a search field and an "Add <option>" button. The add
  button is disabled while a row is being edited.
- [x] **Table** columns: order, name (with an "Inactive" chip when it is off), active switch, actions.
- [x] **Inline add and edit** (`ManagedOptionEditRow.tsx`):
  - order: a numeric field, 70 px wide. A new row gets the next order;
  - name: the field takes focus; it has a placeholder;
  - active switch;
  - Save and Cancel icon buttons.
  An empty name is refused: "Name is required".
- [x] **Read-only row** (`ManagedOptionRow.tsx`). The active switch toggles at once. Edit and Delete are disabled
  while a row is being edited.
- [x] **Empty states:** "No <options> yet" and "No matches for your search".
- [x] **Delete.** A destructive confirm: "Existing leads keep their entries; only new picks lose this option".
- [x] **Sort.** By `sort_order`, then name.

### Server behaviour

- [x] **Store.** Fields: name, group, sort_order, is_active. Unique on (group, name).
- [x] **Create and rename.** A duplicate name in the group is a CONFLICT, "An option with that name already exists
  in this list". A blank name is refused. A missing option is NOT_FOUND.
- [x] **Active names.** `activeNames(group)` gives the names in order, with "Other" always last. Lead forms read
  their options from it.
- [x] **Seed.** Seed a group from a starter list only when the group is empty.
- [x] **Table query.** It is scoped by group, so a client filter can never reach another group.

### MCP

- Duncit, auto-exposed: `crm_crm_managed_options`, `crm_crm_managed_options_table`, `crm_create_crm_managed_option`,
  `crm_update_crm_managed_option`, `crm_delete_crm_managed_option`.
- [x] dashapp must expose `list_option_list_values` (read) and `save_option_list_value` (write).
- [x] `delete_option_list_value` is a write that needs the person's confirmation.
- [x] Alternatively, model it as a module and get the generic tools.

### dashapp today

- Status: **missing**.
- The nearest thing is the select options of the custom-fields settings (`portals/crm/web/src/CustomFields.tsx`,
  owned by the dynamic-fields group). Those options are edited inside the field definition. There is no reusable
  picklist with order, active, inline edit and an "Other" fallback.
- [x] Gap: decide with the dynamic-fields group whether select options become managed lists, then build either the
  list editor or a richer options editor. Decision (as Duncit): a dynamic field keeps its own inline options
  (Duncit's `DynamicFieldForm` does too); managed lists are the picklists lead forms read by key, like Duncit's
  `activeNames(AMENITY)`. The list editor is built (`OptionLists.tsx`, `ManagedOptionList.tsx`, `options.rs`), and
  `web/src/data/OptionListSelect.tsx` (`OptionListSelect`, `useOptionListNames`) is the select any form drops in to
  read a list (active names in order, "Other" last, an old value kept as "(no longer offered)").
- [ ] Follow-up for the lead-core stream: let a select dynamic field pick "Options from a list" (an `optionList` key)
  in `CustomFields.tsx`, and read lead category and Nearby locations from lists through `OptionListSelect`.

### Size

4 components.

---

## Shared building blocks the deep port needs

Checked against `core/platform/ui/src` and `core/platform/engine/src`. Only what is missing is listed.

What exists already:
- UI: `RecordTable` (module-bound), `ModuleToolbar`, `FormDialog` (with `danger`), `Wizard`, `TreeEditor`,
  `MonthCalendar`, `LogView` (with a private drawer), `FlowEditor`, `TrendChart` (line, bar, doughnut, with a table
  alternative), `SpecChart`, `KpiTiles`, `Card`, `Stat`, `StatusChip`, `KeyValues`, `Empty`, `Problem`, `Loading`,
  `FileInput`, `FileChips`.
- Engine: module CRUD, files, events, `Extension::routes`, `Extension::mcp_tools`, `McpTool::read` and
  `McpTool::write` (with a reason).

### Engine

- [ ] **Background job runner.** Durable jobs that work in steps:
  - kind, label, url, params, actor, total, cursor, succeeded and failed counts, at most 20 failures kept;
  - a lease of at most 2 minutes per step;
  - cancel and retry;
  - list "my jobs" and read one job, over HTTP and as MCP `get_job_status` and `cancel_job`.
  Needed for LEAD_QUALITY_RECALC, LEAD_DISCOVERY and EMAIL_VERIFY.
- [ ] **MCP confirmation flag.** Tools that need the person's OK (move, approve, publish, cancel, delete) must refuse
  until `confirm: true`. Today `McpTool` only has `writes` and `reason`.
- [ ] **AI client and prompt registry.** A completion client, plus editable prompts per portal: a SYSTEM and a USER
  prompt, required placeholders, and "reset to shipped default". The CRM email writer, search planning and evidence
  quotes need it without calling the `ai` portal.
- [ ] **Email rendering and sending.** An MJML-to-HTML renderer (for example the `mrml` crate), theme token
  application, a shared header and footer fragment, and an email send provider for test sends. Today only the admin
  portal sends mail, and portals must not depend on each other.
- [ ] **Outbound HTTP with safety and diagnostics.** Timeouts, an SSRF guard, provider error codes mapped to the
  diagnostic codes, and adapters: a web or maps search provider, a page fetch with Open Graph tags, and a social
  profile lookup. Needed by automatic checks and discovery.
- [ ] **Spreadsheet reader.** Read CSV and XLSX on the server (for example the `calamine` crate), and detect the email
  column. Needed by the bulk email check, and later by Import.
- [ ] **List queries for extension collections.** Search and sort allowlists, typed filters (string, enum, number,
  date, boolean) and paging, for collections an extension owns: candidates, jobs, quality events, model versions.

### UI

- [ ] **Data table for any rows.** A server-paged or client-side table:
  - column types and custom cell renderers;
  - hidden columns and a column chooser;
  - row selection with a bulk action toolbar and a clear handle;
  - a refetch handle;
  - search and typed filters;
  - state saved per table id;
  - row click and empty text.
  `RecordTable` is tied to a module and has no selection, bulk actions, hidden columns or client mode.
- [ ] **Tabs in the URL.** Tabs kept in `?selectedtab=`, as `DuncitTabs` and `useTabParam` do.
- [ ] **Global notifications.** `notify` and `notifySuccess` as toasts. Today each section has its own local Snackbar.
- [ ] **Detail drawer.** A right-side drawer with a header, sections, footer actions and an error boundary, for the
  candidate drawer and the job details.
- [x] **Chart and score pieces.** A horizontal bar option for `TrendChart`, and a score ring (a determinate circle
  with the score in the middle). dashapp: `ScoreRing` comes from platform-ui; the horizontal bar is built in the CRM as
  localShared `web/src/shared/HorizontalBarChart.tsx` (ui is not edited by this port).
- [ ] **Code editor.** For MJML and HTML: syntax highlighting, format, word wrap.
- [ ] **HTML preview.** A sandboxed iframe with a desktop/phone width toggle and a fullscreen dialog.
- [ ] **Image library kit.** An image grid, image tiles with preview, badge and an actions menu, an upload button
  with type and size limits, and rename, replace and delete dialogs.
- [ ] **Theme inputs.** A colour field (a swatch beside a hex field) and a slider field (pixels, with min and max).
- [ ] **Background jobs drawer.** "My background jobs", plus a job progress card: a progress bar, stats, failures,
  cancel and retry.
- [ ] **Placeholder chips.** Declared, available and foreign placeholder chips: click toggles, an icon copies
  `{{ key }}`. Shared with other portals' templates.
- [ ] **Page intro and first-run tour.** An intro with steps that can be dismissed, and a tour on first visit
  (Move leads).
