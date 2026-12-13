# Communications portal: full parity checklist (Duncit `portals/communications`)

This lists everything Duncit's Communications portal does, and what the dashapp Communications portal must do to match it:
email (dashboard, templates, fragments, logs, preferences, mail automation), WhatsApp through AiSensy (campaigns, templates,
automatic messages, delivery tracking, webhooks, costs), Slack, OTP logs and calls.
The backend is in Rust (a portal-engine extension) and the UI in React + MUI. Duncit is read only: copy the behaviour, never
the code or the brand. Provider keys and the actual sends stay in the dashapp Integrations portal. Communications talks to it,
and to Marketing, CRM and Support, only over RabbitMQ events, never through direct calls.

## Where things are

| Short form | Full path |
| --- | --- |
| `comm/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/communications/src/` (244 files, about 20,900 lines; routes in `comm/App.tsx`, nav in `comm/config/app-config.ts`) |
| `pg/` | `comm/pages/` |
| `wa/` | `comm/pages/whatsapp-page/` (122 files, 10,834 lines) |
| `srv/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/modules/` |
| `pkg/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/packages/` (`table` = DuncitTable, `ui/src/sidebar-list`, `dashboard`, `whatsapp-groups/src/aisensy-wallet`, `slack`) |
| `mcp/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/microservices/mcp/` |
| `dash/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/communications/` |
| `integ/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/integrations/` |
| `mkt/`, `crm/`, `sup/` | `.../core/platform/portals/marketing/`, `.../portals/crm/`, `.../portals/support/` |
| `ui/`, `engine/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/ui/src/`, `.../core/platform/engine/src/` |

Duncit routes (`comm/App.tsx`). The nav is in `comm/config/app-config.ts`, and the portal needs `COMMUNICATIONS_MANAGER`. The nav groups are Dashboard, Emails, WhatsApp, Slack, MSG91 OTP Logs and Calls.

| Route | Screen | Group |
| --- | --- | --- |
| `/` | `pg/dashboard/index.tsx` (Analytics `EntityAnalyticsPage`, entity COMMUNICATIONS) | 1 `dashboard` |
| `/emails/dashboard` | `pg/emails-dashboard/` | 2 `email-dashboard` |
| `/emails/logs` (`?status=&source=&template=`) | `pg/email-logs-page/` | 3 `email-logs` |
| `/emails/templates` (`?slug=&fragment=`) | `pg/email-templates-page/` | 4 `email-templates` |
| `/emails/fragments` (`?key=`) | `pg/email-fragments-page/` | 5 `email-fragments` |
| `/emails/mail-preferences` (`?selectedtab=email\|whatsapp`) | `pg/mail-preferences-page/` | 6 `mail-preferences` |
| `/mail-automation` (`?connected=&reconnected=&error=`) | `pg/mail-automation/` | 7 `mail-automation` |
| `/whatsapp/aisensy?selectedtab=campaigns\|templates` | `wa/wa-aisensy/` | 8 `whatsapp-catalogue` |
| `/whatsapp/aisensy` (page shell; send and test dialogs) | `wa/aisensy-page/`, `wa/wa-campaign-form/`, `wa/wa-test-form/` | 9 `whatsapp-send` |
| `/whatsapp/aisensy?selectedtab=logs&wacampaign=` | `wa/wa-logs/`, `wa/wa-campaign-detail/`, `wa/wa-message/` | 10 `whatsapp-logs` |
| `/whatsapp/aisensy?selectedtab=automation` | `wa/wa-automation/` | 11 `whatsapp-automation` |
| `/whatsapp/aisensy?selectedtab=delivery\|webhooks\|diagnostics` | `wa/wa-delivery/` | 12 `whatsapp-delivery` |
| `/whatsapp/aisensy?selectedtab=dashboard\|activity` | `wa/wa-dashboard/`, `wa/wa-hub/activity/` | 13 `whatsapp-dashboard-activity` |
| `/whatsapp/aisensy?selectedtab=settings` | `wa/wa-settings/`, `wa/campaign-name-form/` | 14 `whatsapp-settings` |
| `/slack` | `pg/slack/` | 15 `slack-workspace` |
| `/slack/logs` | `pg/slack-logs/` | 16 `slack-alert-logs` |
| `/msg91-otp/logs`, `/msg91-otp/analytics`, `/msg91-otp/settings` | `pg/msg91-otp/` | 17 `otp-logs-analytics` |
| `/calls`, `/calls/logs` (`?carrier=`), `/calls/vobiz`, `/calls/events`, `/calls/settings` | `pg/calls/` | 18 `calls` |
| `/login`, `/profile`, `/emails`, `/whatsapp`, `/whatsapp/openwa`, `/msg91-otp`, `*` | shell, redirects, OpenWA | Excluded |

Permissions (Duncit server). `ADMIN` = SUPER_ADMIN, CITY_ADMIN, COMMUNICATIONS_MANAGER. `LOG_READ` = ADMIN + LOGS_READER.
- Email templates and fragments: ADMIN.
- Email logs: read with LOG_READ; delete some rows with ADMIN; delete all with SUPER_ADMIN only.
- Mail-preference analytics: ADMIN + MARKETING_MANAGER.
- Mail automation: connect with SUPER_ADMIN or COMMUNICATIONS_MANAGER; the rule belongs to SUPER_ADMIN or SUPPORT_MANAGER.
- WhatsApp campaigns: ADMIN. Lists of the CRM kind also need `CRM_AUDIENCE_SEND_ROLES`.
- WhatsApp delivery:
  - Readers are the AiSensy log readers.
  - The test preflight is for ADMIN.
  - Refresh and reconcile are for SUPER_ADMIN, TECH_MANAGER and COMMUNICATIONS_MANAGER.
  - Resend is for SUPER_ADMIN and COMMUNICATIONS_MANAGER.
- Slack: read with SUPER_ADMIN, COMMUNICATIONS_MANAGER, TECH_MANAGER or TESTS_MANAGER; manage with SUPER_ADMIN or COMMUNICATIONS_MANAGER.
- Slack alerts: reads are per portal; the logs are for SUPER_ADMIN and COMMUNICATIONS_MANAGER.
- MSG91: logs need a log reader.
- Calls: SUPER_ADMIN, COMMUNICATIONS_MANAGER, CRM_MANAGER.

**What dashapp has today:**
- **Modules** (`dash/portal.json`):
  - announcements
  - messages: one record per email, SMS or WhatsApp
  - templates: one record per email, SMS or WhatsApp template, with a status for Meta approval
  - fragments
  - preference-changes (written by the extension)
  - mailboxes
  - slack-channels and slack-messages
  - otp-logs
  - calls (written by the extension)
  - call-events
- **Dashboard and sections:** 8 KPIs, 7 widgets and 17 sections.
- **Extension routes** (`dash/server/src/routes.rs`):
  - `email/dashboard`, `email/usage`, `email/render`, `email/templates/{id}/test`, `email/send`
  - `preferences`, `preferences/summary`, `preferences/person`
  - `otp/analytics`, `calls/stats`, `slack/summary`
- **Rules:** in `dash/server/src/rules.rs` (1,823 lines).
- **Custom screens** (`dash/web/src/`):
  - `EmailDashboard.tsx`, `EmailTemplates.tsx` (an HTML textarea, not MJML), `Fragments.tsx`, `EmailLogs.tsx`
  - `MailPreferences.tsx`, `SlackWorkspace.tsx`, `OtpAnalytics.tsx`, `CallsDashboard.tsx`
- **Generic engine pages:** every other section.
- **Sends:** reactions queue records that Integrations sends.
  - `integ/server/src/messaging.rs` can send one AiSensy campaign message (`campaign/t1/api/v2`).
  - Nothing reads the AiSensy catalogue, wallet, analytics or webhooks.
- **WhatsApp:** there are no campaign, recipient, scenario, pricing or webhook modules.
- **Scheduled jobs:** none.
- **MCP:**
  - `engine/src/extension.rs` now has an `mcp_tools` hook (`McpTool::read` / `McpTool::write` in `engine/src/mcp.rs`), but Communications does not implement it.
  - Only the engine's generic record tools exist: `list_records`, `get_record`, `create_record`, `update_record`, `delete_record`, `summary`, `describe_portal`.
  - These generic write tools refuse modules written by the extension (`calls`, `preference-changes`).

How to read this file:
- `- [ ]` marks something to build or verify in dashapp.
- Each group has a status: missing, shallow or equivalent.
- "Components" counts the Duncit files in the group: screens, forms, hooks, helpers and query files.
- The groups cover all 244 files in `comm/`:
  - 241 are in groups 1–18 or the shell list below.
  - 3 are excluded: `wa/openwa-page/index.tsx`, `wa/wa-hub/accounts/index.tsx` and `wa/WhatsappLegacyRedirect.tsx`.

Shell files that are not a group, mapped to the dashapp portal shell:
- [ ] `comm/App.tsx`: routes, plus the `*` redirect to `/`. In dashapp, unknown sections must fall back to the overview.
- [ ] `comm/config/app-config.ts`: the nav tree above. The dashapp `sections` must have the same groups and order, under Email, WhatsApp, Slack, OTP and Calls.
- [ ] `comm/main.tsx`, `comm/runtime.ts`: app bootstrap. The dashapp portal shell already does this.
- [ ] `comm/lib/dailyBarOptions.ts`: a stacked daily bar chart with at most 12 x-axis ticks, used by the WhatsApp activity and OTP charts. Needs a `DailyBarChart` in `ui/`.
- [ ] `comm/lib/format.ts`: `formatDateTime` shows "—" when the value is empty. Use the same empty marker in every dashapp table cell.

---

## 1. Communications dashboard (`dashboard`)

Status: **shallow**. Components: 1 (`pg/dashboard/index.tsx`), plus the shared Analytics entity page (`EntityAnalyticsPage`, `COMMUNICATIONS_PAGE`, dashboardId `analytics.communications`).
Server: `srv/platform/analytics/entity/communications.analytics.ts`, `srv/platform/analytics/entity/communications.data.ts`, `srv/platform/analytics/entity/whatsappCosts.analytics.ts`.
Readers: the Analytics roles plus COMMUNICATIONS_MANAGER.

### Controls (shared entity analytics page)
- [ ] PeriodControls: rolling 7, 30 or 90 days, or 12 months; This month; Last month; a picked month (year and month DatePicker); a custom from–to range (no future dates, from must not be after to).
- [ ] Compare with the previous period of the same length. Every KPI shows its delta, and "lower is better" KPIs colour the delta the other way.
- [ ] Platform filter (the source surface: server, web, mobile web, website, portal, CRM). The city filter is dropped (see Excluded).
- [ ] KPI targets: TargetDialog sets, edits or clears a goal per tile (Duncit mutation `SET_ANALYTICS_TARGET`). The tile shows progress text and a "met" state.
- [ ] Rearrangeable widget grid, with the layout saved per dashboardId. A top progress bar shows while reloading. An error alert has a Retry button. A "details" link goes to the matching page.

### KPIs (`communications.analytics.ts`)
- [ ] `com_emails_sent`, `com_emails_failed`, `com_emails_skipped` (failed and skipped are lower-is-better).
- [ ] `com_email_delivery_rate` = sent / (sent + failed).
- [ ] `com_whatsapp_sent`, `com_whatsapp_failed`, `com_whatsapp_delivery_rate`.
- [ ] `com_whatsapp_cost` = the sum of `msg_rate` over SENT automatic message logs, plus `msg_rate × sent_count` over campaigns.
- [ ] Dropped here: `com_notifications`, `com_push_delivered`, `com_push_failed`, `com_crm_outreach` (see Excluded). Marketing and CRM own those in dashapp.

### Trends, breakdowns, leaderboard
- [ ] Trend `com_emails`: SENT, FAILED and SKIPPED per day. Trend `com_whatsapp`: sent and failed per day.
- [ ] Breakdowns:
  - emails by category
  - emails by source (SENT only)
  - WhatsApp by category: MARKETING, UTILITY, AUTHENTICATION, SERVICE, plus "Not categorised"
  - WhatsApp by campaign
- [ ] Leaderboard `com_top_templates`: the top 10 email templates by attempts, with sent, failed, skipped, rate and the average `duration_ms` of SENT rows. Each row links to `/emails/logs?template=<slug>`.

### MCP
- Duncit: the analytics tools are in the Analytics catalogue, not in Communications.
- [ ] dashapp `communications_dashboard` (read): takes `{from, to, compare}` and returns the KPIs with deltas, the trends, the breakdowns and the top templates.
- [ ] dashapp `communications_set_kpi_target` (write): takes `{kpi, target|null}`.

### What dashapp has today
`dash/portal.json` has 8 KPIs: Draft announcements, Delivery rate, Failed messages, Templates awaiting approval, Opt-outs, OTP verify rate, Calls completed and Slack posts failed. It also has 7 widgets: messages per day, by channel and by status; preference changes by category; OTP requests per day; calls by status; Slack messages by status. These come from the engine's generic overview.
Gaps:
- [ ] No period presets (month, custom range), no previous-period compare or deltas, and no KPI targets.
- [ ] No WhatsApp cost KPI (it needs `msgRate` and `cost` on WhatsApp messages; see group 9), no email-by-source breakdown and no WhatsApp-by-campaign breakdown.
- [ ] No top-templates leaderboard with links into the email logs.
- [ ] No layout persistence.

---

## 2. Email dashboard (`email-dashboard`)

Status: **shallow**. Components: 5.
Duncit: `pg/emails-dashboard/` (page, `SilentDiscardAlert`, `HeadlineTiles`, `RepeatFailuresCard`, distribution cards).
Server: `srv/content/emailLog/emailLog.service.ts` (`emailLogDashboard`). Roles: SUPER_ADMIN, CITY_ADMIN, COMMUNICATIONS_MANAGER.

### Screen
- [ ] Range select: last 24 hours, 7 days or 30 days. The server clamps `range_days` to 1–90, default 7.
- [ ] Rearrangeable widgets (dashboardId `tech.emails`), with the layout saved.
- [ ] SilentDiscardAlert appears only when its count is above 0: "N sends completed in under five milliseconds — the signature of a discarded send". It counts SENT rows whose source is not TEST and whose `duration_ms` is under 5.
- [ ] Headline tiles:
  - Recipients addressed: the BCC list when it is not empty, else the `to` value split on ", ".
  - Attempts: the number of log rows.
  - SENT: its hint shows `partially_refused` (SENT rows with a non-empty reason), in the warning colour when above 0.
  - SKIPPED.
  - FAILED.
- [ ] Distribution "Why nothing went out": the reason buckets, in this order:
  - No recipient address
  - No message body
  - Template disabled (`/is not active$/`)
  - Template missing (`/does not exist$/`)
  - Mail server refused (`/^Refused by the mail server/`)
  - Provider rejected
  - otherwise "Render or transport error"
- [ ] Distribution "Templates that did not deliver": the top 8 templates. An empty slug is labelled "Raw HTML send — campaign, transcript or release note".
- [ ] RepeatFailuresCard: FAILED rows unwound by address, kept where an address failed at least twice, top 10. Each row shows the address, a failures chip, the last reason and when it happened.

### MCP
- Duncit: `communications_email_log_dashboard` (from `emailLogDashboard`).
- [ ] dashapp `communications_email_dashboard` (read): takes `{days}` and returns tiles, buckets, templates, repeat failures and the silent-discard count.

### What dashapp has today
`dash/web/src/EmailDashboard.tsx` shows 5 Stats, reasons, templates and repeat failures, from `GET /o/{org}/email/dashboard?days` (`dash/server/src/rules.rs` `email_dashboard`).
Gaps:
- [ ] No silent-discard alert. The `messages` module has no `durationMs`; add it and have Integrations report it on the delivery event.
- [ ] The "recipients addressed" tile and the partially-refused hint are missing. `messages` has no `cc` or `bcc`.
- [ ] The raw HTML label for an empty template is missing. Verify that the 24-hour option exists and that the server clamps to 1–90.
- [ ] No saved widget layout.

---

## 3. Email logs (`email-logs`)

Status: **shallow**. Components: 8.
Duncit: `pg/email-logs-page/`:
- page header with the stat chips
- `EmailLogQuickFilters`, `EmailLogsTable`, `EmailLogBulkBar`, `EmailLogDeleteAllButton`
- `EmailLogDrawer`, `EmailLogMeta`, `EmailLogVars`

Server: `srv/content/emailLog/{emailLog.model.ts, emailLog.service.ts, emailLog.resolver.ts, emailLog.schema.ts, emailClaim.model.ts}`.

### Data (`emailLog.model.ts`)
- [ ] Fields:
  - `to`, `cc[]`, `bcc[]`, `subject`
  - `template` (slug), `fragment_key`, `category` (EMAIL_CATEGORIES)
  - `status` SENT, SKIPPED or FAILED; `reason`
  - `provider`, `message_id`
  - `source` SERVER, NATIVE, MWEB, WEBSITE, PORTAL, CRM or TEST; `source_detail`
  - `duration_ms`
  - `html`, capped at 256,000 characters with a truncation comment
  - `vars` (JSON)
- [ ] Indexes: `created_at`, `status + created_at`, `template + created_at`.
- [ ] The source surface comes from the request context and the request Origin (`surfaceFromOrigin`).
- [ ] EmailClaim (`emailClaim.model.ts`): one unique key per domain-event email, with a 90-day TTL. It guards against sending the same event email twice.

### Header and quick filters
- [ ] "Last 7 days" chips: sent (green), skipped (amber), failed (red), from `emailLogStats(days=7)`. This also returns `total` and `all_time_total` (an estimated count).
- [ ] EmailLogQuickFilters keeps `status`, `source` and `template` in the URL (replace, not push):
  - chip All
  - a removable template chip
  - status chips and source chips
  - clicking an active chip turns it off

### Table (tableId `tech-email-logs`, `EmailLogsTable`)
- [ ] Search placeholder "Search recipient, subject, template or reason". The server searches to, bcc, subject, template, reason and message_id.
- [ ] Columns, in order:
  - When
  - Status chip
  - To, with the subject beneath
  - Reason (tooltip, wraps)
  - Template (monospace, with "+ fragment_key")
  - Category
  - Source chip (tooltip shows `source_detail`)
  - Provider
  - Took (ms)
  - Message ID (hidden by default)
- [ ] Sortable: to, subject, template, category, status, provider, source, duration_ms, created_at, reason, message_id. The default is `created_at` descending.
- [ ] Column filters:
  - enums: status, category, source
  - text: provider, template, to, reason, message_id
  - date: created_at
  - number: duration_ms
- [ ] Column chooser, density, CSV/JSON export of the page or all rows, the "GET API" dialog and the change-log drawer (all standard DuncitTable features).
- [ ] Row selection, plus EmailLogBulkBar:
  - "N selected on this page", with Clear and Delete.
  - Delete asks for confirmation, then calls `deleteEmailLogs(ids)` (ADMIN). The server drops invalid ids and returns how many it deleted. Toast "Deleted N log rows".
- [ ] EmailLogDeleteAllButton is shown only to SUPER_ADMIN, once the stats have loaded. Its confirm message names `all_time_total`. It calls `deleteAllEmailLogs`, which the server logs at warn level.

### Details drawer (`EmailLogDrawer`, `EmailLogMeta`, `EmailLogVars`)
- [ ] Opens on the right, 720 px wide. The title is the subject, with a close button. It loads `emailLog(id)`, including html and vars.
- [ ] Tabs Preview, HTML and Variables, held in the URL param `selectedtab_emaillog`.
  - Preview is a sandboxed iframe.
  - HTML is a pre block with a Copy button.
  - Empty body text: "Nothing was rendered for this attempt…". A missing row shows "This log entry no longer exists."
- [ ] Meta:
  - status, category and source chips; the time and `duration_ms`; the reason in red
  - To, CC, BCC, Provider and Message ID
  - Template links to `/emails/templates?slug=`, or reads "— raw HTML send"
  - Header/footer links to `/emails/fragments?key=`
  - "N recipients" when the recipient string is longer than 120 characters
- [ ] Variables: one row per variable, `{{key}}` → value ("empty" when blank), then "As stored" pretty JSON. With no vars: "No variables — this email was sent as ready-made HTML."

### MCP
Duncit:
- `communications_email_logs_table`
- `communications_email_log`
- `communications_email_log_stats`
- `communications_email_template_usage`
- `communications_delete_email_logs`
- `communications_delete_all_email_logs` (needs confirmation)

dashapp:
- [ ] `communications_list_email_logs` (read): search, filters and sort.
- [ ] `communications_get_email_log` (read): includes the HTML and vars.
- [ ] `communications_email_log_stats` (read).
- [ ] `communications_delete_email_logs` (write): takes `{ids}`.
- [ ] `communications_delete_all_email_logs` (write, needs confirmation, super admin only).
- [ ] `communications_requeue_email` (write): queues a failed or skipped log again.

### What dashapp has today
`dash/web/src/EmailLogs.tsx` is a LogView pinned to the email channel. It has status tabs, category and origin filters, a detail panel with the variables and an iframe, and "Queue again" for failed or skipped rows.
Gaps:
- [ ] The `messages` module lacks `cc`, `bcc`, `fragmentKey`, `source` + `sourceDetail` (the surface), `durationMs`, a separate `messageId`, and the HTML snapshot cap.
- [ ] No row selection, bulk delete or delete-all (the engine has no bulk delete), and no "last 7 days" header chips.
- [ ] No source chips, no URL-held quick filters, and no template filter coming in from the dashboard and templates links.
- [ ] No HTML tab with Copy, no meta links to the template and fragment, and no "N recipients" note.
- [ ] No column chooser, export or density.
- [ ] No dedupe claim (EmailClaim) on event-driven emails.

---

## 4. Email templates (`email-templates`)

Status: **shallow**. Components: 27 (`pg/email-templates-page/` 25 + `comm/components/EmailPreviewFrame.tsx` + `comm/components/MjmlAiButton.tsx`).
Duncit:
- `EmailTemplatesPage`
- `TemplateEditorPanel`, `TemplateUsageStrip`, `FragmentPicker`
- `MjmlEditorPane`, `PreviewVariablesPane`, `EditorActionsBar`
- `CreateTemplateDialog`, `ConnectFragmentsDialog`, `SendTestDialog`
- hooks: autosave, preview, usage
- `queries.ts`

Server: `srv/content/emailTemplate/` (resolver, service, model, schema, chrome, design, defaults, legacy, variables). Roles: SUPER_ADMIN, CITY_ADMIN, COMMUNICATIONS_MANAGER.

### Data
- [ ] Fields:
  - `template_id` (uuid), `slug` (unique), `name`, `description`, `subject`
  - `mjml`
  - `fragment_key` (default null), `footer_note`
  - `variables[]` as `{key, description, sample}`
  - `is_active`, timestamps
- [ ] `is_shipped` is computed: true when the template has a shipped default.

### Master–detail screen (`EmailTemplatesPage`, fills the viewport)
- [ ] Header actions: "Connect header & footer" (with a tooltip) and "New template".
- [ ] SidebarList:
  - Secondary text is the slug, and switched-off templates are marked.
  - Count = sent, with `updatedAt`, and the group is `fragment_key`.
  - Search; sort by list order, Name A–Z, Name Z–A, Most used or Recently updated.
  - Status filter: Any, Active only or Switched off only.
  - Page filter "Header/footer" (Any or one fragment), held in `?fragment=`.
  - "N of M" label.
- [ ] `?slug=` opens a template (deep link from the logs and fragments).

### Editor panel
- [ ] TemplateUsageStrip:
  - Chips: Sent (always), Failed and Skipped (only when above 0). Each links to `/emails/logs?template=&status=`.
  - Last-used label: "Never used", "Last sent X", or "Never sent, last attempt X".
  - Data: `emailTemplateUsage`.
- [ ] Fields:
  - Name.
  - Slug: disabled, hint "used by code".
  - Subject: hint "Variables {{ name }} are interpolated".
  - FragmentPicker: helper text for each state (error, loading, none exist, "None selected", the chosen one is switched off).
  - Active switch: "Active — this template sends" or "Disabled — nothing will send".
  - Footer note.
- [ ] MjmlEditorPane:
  - A Code/Design toggle.
  - Code is a Monaco editor.
  - "Format MJML".
  - "Verify MJML": renders the template, then toasts "N MJML issues" or "MJML looks good".
  - The MJML AI button (`MjmlAiButton.tsx`): a popover with an instruction textarea that calls `aiCreateOrUpdateMjml(input:{prompt,current_mjml})`.
    - Allowed roles: ADMIN + COMMUNICATIONS_MANAGER, CRM_MANAGER, MARKETING_MANAGER.
    - Server: `srv/ai/ai/ai.resolver.ts` `writeEmailMjml`, systemKey `generate.email_mjml`.
  - Design is GrapesJS with grapesjs-mjml, lazy-loaded, and does not emit a change on first load.
- [ ] PreviewVariablesPane, with tabs Preview and Variables:
  - Preview is EmailPreviewFrame, debounced 600 ms (`EmailPreviewFrame.tsx`):
    - a warning alert with up to 3 MJML errors joined by " · "
    - a LinearProgress and the caption "rendering preview" while loading
    - opacity 0.55 while stale
  - Variables:
    - "Detected in template" chips, plus "Sync to declared list".
    - A Sample values JSON textarea.
    - Declared variable rows (key, description, remove).
- [ ] EditorActionsBar:
  - Save, disabled when nothing changed.
  - Send test.
  - Reset design: shipped templates only, with a confirm.
  - Delete, with a confirm.
  - Auto-save switch: 1,200 ms debounce, once per distinct snapshot.
  - Status text "Unsaved changes" or "All changes saved".

### Dialogs
- [ ] CreateTemplateDialog, all three fields required:
  - `slug`: lowercased, with anything that is not a letter or digit turned into "-". Must match `^[a-z0-9]+(?:[-_][a-z0-9]+)*$`, at most 80.
  - `name`: 2–120.
  - `subject`: 2–300.
- [ ] ConnectFragmentsDialog:
  - Runs a dry run when it opens.
  - Shows a summary of pending vs already connected, and the unmapped count with a fallback fragment select ("Leave" keeps them unconnected).
  - Warns when a fragment is missing and lists the slugs.
  - Apply is disabled when nothing is pending.
- [ ] SendTestDialog:
  - "To" is an email (zod).
  - Variable fields: declared variables first, then the detected-only ones ("Used in the MJML but not declared"). Keys starting `t:` are left out. Values start from the samples and the JSON.
  - Caption "Sent through the same path… recorded in Emails › Logs".
  - The usage tallies refetch when the dialog closes.

### Server rules (`emailTemplate.service.ts`)
- [ ] `emailTemplates` is sorted by slug. `emailTemplateBySlug` seeds the template from its shipped default on first use.
- [ ] `renderEmailTemplate(mjml, vars, fragment_key, footer_note)`:
  - The variables are the preview vars (logo and `t:` keys), overlaid with the caller's vars.
  - It wraps the body in the fragment (header after `<mj-body…>`, footer before `</mj-body>`) and fills the footer note (the template's own note, else the category's note key).
  - It compiles the MJML with soft validation, using a sha256 compile cache of 64 entries.
  - `applyVars` runs up to 4 passes.
  - It returns `html`, `errors` and `detected_variables` (body only, regex `{{\s*(\w+)\s*}}`).
- [ ] `createEmailTemplate`:
  - The slug must be unique (CONFLICT "Slug already exists").
  - With no mjml it gets the starter MJML and the general fragment.
- [ ] `updateEmailTemplate` does a `$set`, and returns NOT_FOUND when the template is missing. `deleteEmailTemplate` returns a Boolean.
- [ ] `resetEmailTemplate` works on shipped templates only; otherwise BAD_USER_INPUT. It restores the body and adds any missing variables.
- [ ] `connectEmailTemplateFragments(fallback_key, dry_run)`:
  - Per-template actions: already, linked, stripped (old logo and copyright sections removed), skipped (unmapped, no fallback) or no-fragment (key missing).
  - Returns rows `[slug, category, note, action]` and `connected`.
  - Writes only when the body is still unchanged, and logs the run.
- [ ] `sendTestEmail(template_id, to, vars)`:
  - Accepts exactly one valid address ("Enter one valid email address to send the test to").
  - Renders like a real send and applies the vars to the subject.
  - Uses category internal, source TEST and `source_detail` = slug, and logs only the typed vars.
  - Returns `{ok, message}`. When skipped: "Test email was not sent — see Emails > Logs".
- [ ] Jobs at boot:
  - `seedDefaults`
  - `upgradeShippedDefaults`: fingerprints, so it only touches bodies nobody has edited
  - `applyEmailDesign`
  - `connectTemplateFragments`

### MCP
Duncit:
- `communications_email_templates`, `communications_email_template`, `communications_email_template_by_slug`
- `communications_render_email_template`, `communications_email_starter_mjml`
- `communications_create_email_template`, `communications_update_email_template`, `communications_delete_email_template`
- `communications_reset_email_template`, `communications_connect_email_template_fragments`
- `communications_send_test_email` (a real email, so it needs confirmation)

dashapp:
- [ ] `communications_list_email_templates` (read): includes usage.
- [ ] `communications_get_email_template` (read): by id or slug.
- [ ] `communications_render_email_template` (read): takes `{mjml|html, vars, fragmentKey, footerNote}` and returns `{html, errors, detectedVariables}`.
- [ ] `communications_create_email_template` (write).
- [ ] `communications_update_email_template` (write).
- [ ] `communications_delete_email_template` (write, needs confirmation).
- [ ] `communications_reset_email_template` (write).
- [ ] `communications_connect_template_fragments` (write, with dry-run).
- [ ] `communications_send_test_email` (write, needs confirmation).
- [ ] `communications_ai_write_email` (write): AI drafts or updates a body. It goes to the AI portal by event.

### What dashapp has today
`dash/web/src/EmailTemplates.tsx` is a list plus an editor. The editor has an HTML textarea, a fragment select, the footer note, an active switch, variable samples and an iframe preview (via `POST email/render`). There is a TestDialog and a CreateDialog (name, description, category, subject). The `templates` module stores name `^[a-z0-9_]+$`, channel, category, language, body, fragment and variables JSON.
Gaps:
- [ ] Bodies are HTML, not MJML. There is no MJML compile in Rust (for example the `mrml` crate), no compile cache, no soft validation errors and no "Verify MJML".
- [ ] No Monaco code editor, no GrapesJS/MJML visual designer and no "Format".
- [ ] No AI writer.
- [ ] No delete, no reset to shipped, no `isShipped`, no shipped defaults seeding or upgrade, and no "Connect header & footer" bulk action.
- [ ] No autosave or dirty status, and no detected-variables "sync to declared".
- [ ] No usage strip linking to the logs, and no sidebar search, sort or status filter or `?slug=` / `?fragment=` deep links.
- [ ] The create form lacks the slug rule (`[-_]` separators, at most 80) and the length limits. The test dialog lacks the detected-only variables and the one-address rule.

---

## 5. Email fragments (`email-fragments`)

Status: **shallow**. Components: 8.
Duncit: `pg/email-fragments-page/`:
- page
- `FragmentEditorPanel`, `FragmentUsageStrip`, `FragmentCodePane`
- new fragment dialog
- hooks and `queries.ts`

Server: `srv/content/emailFragment/`. Roles: ADMIN.

### Data and rules
- [ ] Fields:
  - `fragment_id`
  - `key`: unique, never changes
  - `category`: one of EMAIL_CATEGORIES or null, with a partial unique index
  - `is_system`, `name`, `description`
  - `header_mjml`, `footer_mjml`
  - `is_active`
- [ ] List order: system fragments in category order, then the rest by name.
- [ ] `create(name)`:
  - The key is the name slugified to 48 characters.
  - It is made unique with -2 … -199, then a uuid suffix.
- [ ] `remove`:
  - Refused for system fragments: "ships with Duncit and cannot be deleted. Switch it off instead." (In dashapp, read "ships with the platform".)
  - Sets `fragment_key = null` on the templates that use it.
- [ ] `reset` works on shipped fragments only.
- [ ] `composeFragment`: the header goes after `<mj-body…>` and the footer before `</mj-body>`.
- [ ] Boot jobs: `seedDefaults` upserts the 9 shipped fragments; `backfillKeys`; `upgradeShippedFragments`.

### Screen
- [ ] SidebarList (same features as group 4). Count = the templates using the fragment. `?key=` is a deep link.
- [ ] FragmentUsageStrip:
  - Chip "Used by N templates", linking to `/emails/templates?fragment=&slug=`.
  - Up to 8 template chips, each linking `?slug=`.
- [ ] Editor:
  - Name.
  - A key chip, plus a "Ships with Duncit" chip for system fragments.
  - Switch "Applied to templates".
  - Description caption.
- [ ] Two FragmentCodePanes (Monaco, with Format): Header ("Rendered above every template body") and Footer.
- [ ] Preview renders the starter body (`emailStarterMjml`) with the draft header and footer, debounced 600 ms.
- [ ] Save. Then "Reset to shipped" for system fragments, or Delete for custom ones, each with a confirm.
- [ ] The new fragment dialog asks for the name only.

### MCP
Duncit:
- `communications_email_fragments`, `communications_email_fragment`
- `communications_create_email_fragment`, `communications_update_email_fragment`, `communications_delete_email_fragment`, `communications_reset_email_fragment`

dashapp:
- [ ] `communications_list_email_fragments` (read).
- [ ] `communications_get_email_fragment` (read).
- [ ] `communications_create_email_fragment` (write).
- [ ] `communications_update_email_fragment` (write).
- [ ] `communications_delete_email_fragment` (write; refused for system fragments).
- [ ] `communications_reset_email_fragment` (write).

### What dashapp has today
`dash/web/src/Fragments.tsx` is a list plus an editor (name, key, description, header, footer, active) with a local preview, a "used by" line and a create dialog. The `fragments` module has name, key, category, description, header, footer and active.
Gaps:
- [ ] No `isSystem`, no shipped seed, reset or upgrade, no delete (or a delete that ignores the system rule), and nothing that unlinks templates on delete.
- [ ] No unique key generation (48 characters, -2…-199) and no partial unique category index.
- [ ] No usage chips that link to the templates, and no MJML panes, Format or server-rendered preview.

---

## 6. Mail preferences (`mail-preferences`)

Status: **shallow**. Components: 11.
Duncit: `pg/mail-preferences-page/`:
- page with Email and WhatsApp tabs
- KPI StatCards, `CategoryBreakdown`, source distribution
- change-log tables, `PreferenceDetailsDrawer`
- `queries.ts`

Server:
- `srv/content/mailPreference/` (model, service, resolver, schema, token, log)
- `srv/platform/whatsapp/whatsapp.preference.service.ts`, `whatsapp.preference.log.ts`
- `whatsapp.resolver.ts` lines 52–60 (`whatsappPreferenceLogsTable`, `whatsappPreferenceLogDetail`)

### Email tab (dashboard id `communications.mailPreferences`)
- [ ] Range select: 7, 30, 90 or 365 days. The server clamps to 1–365, default 30 (`mailPreferenceAnalytics`).
- [ ] Four KPI StatCards:
  - people opted out: people with a non-empty `opted_out`
  - opted out of all: opted out of every optional category
  - opt-outs and opt-ins: events inside the window
- [ ] CategoryBreakdown: one bar per category, scaled against the worst category, with the caption "−outs · +ins". Data: `by_category{opted_out_now, opt_outs, opt_ins}`.
- [ ] A "By source" distribution.
- [ ] Change-log table (`mailPreferenceLogsTable`):
  - Columns:
    - Person (name over email)
    - Category
    - Action chip: "Opted out" filled red, or "Opted in" outlined green
    - Source, with its detail (Android/iOS)
    - How (trigger)
    - Reason ("not given" or "not recorded")
    - When
  - Search: email, category, source_detail.
  - Sort: email, category, enabled, source, trigger, reason, created_at.
  - Filters:
    - enum: category, trigger, reason
    - boolean: enabled
    - text: source, email
    - date: created_at
  - Rows add `user_name` (from the people directory) and `ref_name` (the campaign name).

### WhatsApp tab
- [ ] The same change log for WhatsApp opt-outs. Columns: Number (name over destination), Category, then Action, Source, How, Reason and When. Data: `whatsappPreferenceLogsTable` / `whatsappPreferenceLogDetail`.

### Details drawer (`PreferenceDetailsDrawer`)
- [ ] Sections:
  - What: category and action chip
  - Who, When, Where (source), How (trigger), Why (reason)
  - Message: the campaign or template behind it
- [ ] "Receives now": chips for the categories the person currently gets.
- [ ] History: the 100 newest changes for that address, with a "this change" marker (`mailPreferenceLogDetail`).
- [ ] Loading, failed and not-found states.

### Server rules (`mailPreference.service.ts`)
- [ ] Required categories (authentication, billing, legal, transactional) cannot be switched off, and `internal` is hidden. `allows` and `allowedRecipients` filter every send.
- [ ] Opting out sends a confirmation email unless `confirm` is false.
- [ ] A marketing opt-out that carries a campaign ref is noted on that campaign. In dashapp this is an event to Marketing.
- [ ] Unsubscribe token: HMAC-SHA256 of the email, base64url. The link is `/unsubscribe?e=&t=&r=`.
- [ ] Triggers: SIGNUP, SETTINGS, SETTINGS_ALL, UNSUBSCRIBE_LINK, UNSUBSCRIBE_LINK_ALL, REPLY_KEYWORD. Reasons: TOO_MANY, NOT_RELEVANT, NEVER_ASKED, PRIVACY, OTHER. Ref shape: `^(campaign|template):([\w.-]{1,80})$`.
- [ ] Self-service operations, which the portal does not show but the server must offer:
  - `myMailPreferences`, `setMyMailPreference`, `setAllMyMailPreferences`
  - `mailPreferencesByToken`, `setMailPreferenceByToken`, `unsubscribeAllByToken`
  - `noteMyMailOptOutReason`, `noteMailOptOutReasonByToken` (a reason can be added up to 30 minutes after the change)
  - the WhatsApp equivalents: `myWhatsappPreference`, `setMyWhatsappPreference`, `setAllMyWhatsappPreferences`, `noteMyWhatsappOptOutReason`

### MCP
Duncit:
- `communications_mail_preference_analytics`, `communications_mail_preference_logs_table`, `communications_mail_preference_log_detail`
- `communications_whatsapp_preference_logs_table`, `communications_whatsapp_preference_log_detail`
- the self-service `set_*` tools in the self-service catalogue

dashapp:
- [ ] `communications_preference_analytics` (read): takes `{days}`.
- [ ] `communications_list_preference_changes` (read): takes `{channel: email|whatsapp}` plus filters.
- [ ] `communications_get_preference_change` (read): includes the current sheet and the history.
- [ ] `communications_get_person_preferences` (read).
- [ ] `communications_set_person_preference` (write): takes `{email|phone, category, channel, subscribed, reason}`. Required categories are refused.

### What dashapp has today
`dash/web/src/MailPreferences.tsx` has a summary, a person lookup, a record-change dialog and a LogView. The server has `POST preferences`, `GET preferences/summary` and `GET preferences/person`, plus the `preference-changes` module (email, name, category, channel email/whatsapp, subscribed, origin, trigger, reason, ref, note).
Gaps:
- [ ] No Email/WhatsApp tabs and no range select 7/30/90/365, and the four KPIs need checking against the definitions above (people opted out now, opted out of all).
- [ ] No category bars "−outs · +ins" and no by-source distribution.
- [ ] No details drawer with "Receives now" and a 100-row history.
- [ ] No public unsubscribe route with an HMAC token (engine `public_routes`), no "all" unsubscribe, no reason-within-30-minutes, and no opt-out confirmation email.
- [ ] No event to Marketing for a campaign-ref opt-out.

---

## 7. Mail automation (`mail-automation`)

Status: **shallow**. Components: 4.
Duncit: `pg/mail-automation/{index.tsx, MailboxesTable.tsx, queries.ts, useConnectOutcome.ts}`.
Server: `srv/platform/mailAutomation/`:
- `gmail.oauth.ts`, `gmail.api.ts`
- `mailAutomation.poller.ts`, `mailAutomation.tickets.ts`, `mailAutomation.reply.ts`, `mailAutomation.outbound.ts`
- `mailAutomation.router.ts`, `mailAutomation.service.ts`, `mailAutomation.model.ts`

### Screen
- [ ] When `mailAutomationConfigured` is false: the page header plus a warning "not configured", and nothing else.
- [ ] An info alert with the scope hint and the OAuth redirect URI (`<api>/gmail/oauth/callback`).
- [ ] "Connect" button: `mailAutomationConnectUrl(login_hint)` returns a Google consent URL, and the browser goes there.
- [ ] Outcome read from the URL query (`useConnectOutcome.ts`), after which the query is cleared:
  - `connected=<email>`: a success toast, and the list refetches.
  - `connected` + `reconnected=1`: a warning "already connected — the Support rule was left alone" that can be dismissed.
  - `error=access_denied`: an info toast "cancelled".
  - any other `error`: an error alert with Google's own words, verbatim.
- [ ] MailboxesTable (tableId `tech-mail-automation`), columns:
  - Mailbox
  - State: "Grant lost" (red) when not connected, "Paused" (amber) when inactive, else "Running" (green)
  - Opens: ticket type SUPPORT, GRIEVANCE or REPORT_PROBLEM
  - Replies in (SLA label)
  - Writer: AI on or off
  - Last checked: shows the error in red if there is one, else "never polled" or the time
  - Connected
  - Action Disconnect: confirm "Disconnect <email>?", then `disconnectMailAutomationAccount`
- [ ] Search the mailbox address. Default sort: connected descending.
- [ ] Caption: everything except the mailbox itself is edited in Support (`updateMailAutomationRule`, roles SUPER_ADMIN and SUPPORT_MANAGER).

### Server rules
- [ ] Gmail OAuth connect and callback (`gmail.oauth.ts`, `mailAutomation.router.ts`). Reconnecting keeps the existing rule.
- [ ] The poller runs every 120 s (`mailAutomation.poller.ts`). Each message is claimed before its ticket is opened, so one email never becomes two tickets. Some arrivals are filtered out and get no ticket.
- [ ] For each message: open a ticket of the mailbox's type (`mailAutomation.tickets.ts`), write the reply (AI when enabled, `mailAutomation.reply.ts`) and send it once, recording how far it got.
- [ ] Also on the server: `mailAutomationThreads`, `mailAutomationPreview` (for Support).

### MCP
Duncit:
- `communications_mail_automation_configured`, `communications_mail_automation_accounts`
- `communications_mail_automation_threads`, `communications_mail_automation_preview`
- `communications_mail_automation_connect_url`, `communications_disconnect_mail_automation_account`, `communications_update_mail_automation_rule`

dashapp:
- [ ] `communications_list_mailboxes` (read).
- [ ] `communications_mailbox_connect_url` (write).
- [ ] `communications_disconnect_mailbox` (write, needs confirmation).
- [ ] `communications_update_mailbox_rule` (write): ticket type, SLA label, AI on/off, active.

### What dashapp has today
The `mailboxes` module has email, displayName, ticketType, slaLabel, aiEnabled, active, connection, connectedAt, lastPolledAt and lastError. It uses the generic list.
Gaps:
- [ ] No OAuth connect flow. It needs a Gmail/Microsoft connection in `integ/` and a callback, and the URL outcome alerts.
- [ ] No poller (the engine has no scheduled-job hook), and no "Grant lost / Paused / Running" state.
- [ ] Tickets should be opened by an event to Support (`sup/`), and the AI reply drafted by an event to the AI portal.
- [ ] No disconnect action with a confirm.

---

## 8. WhatsApp campaigns and templates catalogue (`whatsapp-catalogue`)

Status: **missing**. Components: 25.
Duncit:
- `wa/wa-aisensy/` (24): `AisensySection`, `AisensyCampaigns`, `campaignColumns`, `CampaignRowActions`, `SendCountCell`
- `AisensyTemplates`, `templateColumns`, `TemplateRowActions`, `TemplatesWithoutCampaign`
- `AisensyDetailDialog`, `TemplateSample`, `BubbleMedia`, `helpers.ts`
- `useAisensyCatalogue`, `useAisensyDrafts`, `useWaSendCounts`
- `create-campaign-form/` (index, form, types)
- `create-template-form/` (index, form, types, `TemplateFields`, `DraftPreview`)
- plus `wa/aisensy.queries.ts`

Server:
- `srv/crm/marketing/waCampaign.schema.ts` (`aisensyProjectConfigured`, `aisensyCampaigns`, `aisensyTemplates`, `waSendCounts`)
- `srv/platform/whatsapp/whatsapp.resolver.ts` (`createAisensyTemplate`, `createAisensyCampaign`, `deleteAisensyTemplate`; TEMPLATE_WRITERS)
- `srv/platform/whatsapp/whatsapp.drafts.ts`
- `srv/platform/aisensy/` (`aisensy.project.ts`, `aisensy.createGuard.ts`, `aisensy.createClaim.model.ts`)

### Shared states (`AisensySection.tsx`)
- [ ] Four states: not configured (an alert telling the user to add the AiSensy key), loading, error (shown verbatim), and empty (with its own text).

### Campaigns tab (`AisensyCampaigns.tsx`, `campaignColumns.tsx`)
- [ ] An intro line and a "Create campaign" button.
- [ ] TemplatesWithoutCampaign (a warning AlertTitle):
  - Lists, by name, the APPROVED templates that no campaign uses (`approvedTemplateGroups`).
  - Has a "Create campaign" action.
- [ ] When the live list cannot be read, it falls back to the saved campaign names, with a warning.
- [ ] Table `marketing-aisensy-campaigns`, paged on the client. Search covers name, status, type and template.
- [ ] Columns:
  - Campaign
  - Type
  - Status chip (LIVE is green)
  - Template
  - Sent (SendCountCell): "sent of attempts"; a click opens the Logs tab filtered with `wacampaign=<names>`
  - Actions (CampaignRowActions): Send and Test icons, both disabled unless the campaign is Live ("Only a Live campaign can be sent")
- [ ] A row click opens AisensyDetailDialog with Type, Template and Parameters, plus the message preview.
- [ ] Create campaign form (`create-campaign-form/`):
  - `template_name`: a required select. The templates no campaign uses come first, under a subheader. Each option reads "name · N parameters".
  - `campaign_name`: required, at most 120, `^[a-z0-9_]+$`.
  - A warning alert appears when some templates have no campaign.
  - Submit reads "Submitting…" while busy, then toasts "campaign created".

### Templates tab (`AisensyTemplates.tsx`, `templateColumns.tsx`)
- [ ] Header with the title, the subtitle and "Create template".
- [ ] Table `marketing-aisensy-templates`, paged on the client. Search covers template, status, category, language and message text.
- [ ] Columns:
  - Template
  - Category
  - Language
  - Status chip: APPROVED green, PENDING amber, REJECTED red
  - Params (number)
  - Message: the first line of the body, without wrapping
  - Sent: the sum over the campaigns that use the template, linking to their logs
  - Actions
- [ ] Row action Delete (TemplateRowActions):
  - Disabled while busy, or when the row has no AiSensy id.
  - The confirm says that delete has no edit and no undo, and that any campaign using the template stops sending.
  - Calls `deleteAisensyTemplate(template_id)`.
- [ ] Detail dialog with these facts:
  - Category
  - Language
  - Parameters ("N parameters", hint "A send must fill exactly that many")
  - Buttons (or "None")
  - "How it arrives", drawn by TemplateSample
- [ ] Create template form (`create-template-form/create-template.types.tsx`):
  - Fields:
    - `name`: required, at most 120, `^[a-z0-9_]+$`
    - `category`: UTILITY, MARKETING or AUTHENTICATION (default UTILITY, or the caller's choice)
    - `type`: TEXT, IMAGE, VIDEO or FILE
    - `language`: required, at most 40
    - `header_text`: at most 60
    - `body`: required, at most 1,024
    - `sample`: required, at most 1,024, and must contain no `{{n}}` placeholders
    - `footer_text`: at most 60
  - Two alerts: "pending Meta approval" (info) and "no edit after submit" (warning).
  - DraftPreview renders the draft live.
  - The submit toast appends the server's reason note.

### Message preview (`TemplateSample.tsx`, `BubbleMedia.tsx`, `helpers.ts`)
- [ ] A WhatsApp bubble on the chat wallpaper, with light and dark colours:
  - Media header: IMAGE, VIDEO, FILE/DOCUMENT or LOCATION. An image URL shows the image; any other URL shows a chip with the file name; with no URL it shows a placeholder with an icon.
  - Bold header text.
  - The body with each `{{n}}` highlighted, and filled when a value is given (`bodySegments`).
  - The footer as a caption.
  - Buttons below a divider. A CTA link with `url_param` shows the filled URL (`filledButtonUrl`).
- [ ] `paramContext(body, n)`: 36 characters either side of the placeholder, used as the helper text on each parameter field.

### Server rules
- [ ] The catalogue (`aisensyCampaigns`, `aisensyTemplates`) is read live from the AiSensy Project API.
  - A campaign has name, status, template_name, type, media_url and media_filename.
  - A template has id, name, status, category, language, body, param_count, header, header_format, needs_media, footer, buttons, and `cta_buttons{type,text,url,url_param}`.
- [ ] `createAisensyTemplate` / `createAisensyCampaign` are guarded so that one submit creates one item (`aisensy.createGuard.ts`, `aisensy.createClaim.model.ts`). `deleteAisensyTemplate` needs an id.
- [ ] `waSendCounts`: per campaign name, `{sent, attempts}` over campaign sends and automatic sends.

### MCP
Duncit:
- `communications_aisensy_campaigns`, `communications_aisensy_templates`, `communications_aisensy_project_configured`, `communications_wa_send_counts`
- `communications_create_aisensy_template`, `communications_create_aisensy_campaign`, `communications_delete_aisensy_template`
- hand-written: `aisensy_list_all_templates`, `aisensy_get_template_by_id`, `aisensy_get_template_by_name`, `aisensy_delete_template`, `aisensy_delete_campaign`, `aisensy_get_campaign_details` (`mcp/tools/aisensy/aisensy.catalog.tools.ts`)

dashapp:
- [ ] `communications_list_whatsapp_templates` (read, live from the provider).
- [ ] `communications_get_whatsapp_template` (read): by id or name.
- [ ] `communications_create_whatsapp_template` (write, needs confirmation).
- [ ] `communications_delete_whatsapp_template` (write, needs confirmation).
- [ ] `communications_list_whatsapp_campaigns` (read).
- [ ] `communications_create_whatsapp_campaign` (write).
- [ ] `communications_delete_whatsapp_campaign` (write, needs confirmation).
- [ ] `communications_whatsapp_send_counts` (read).

### What dashapp has today
`dash/portal.json` has a `templates` module that can hold WhatsApp rows with a status (draft, pending-approval, approved, rejected), but they are typed by hand. `integ/server/src/messaging.rs` only sends.
Gaps:
- [ ] No live provider catalogue. Integrations needs request/reply operations: list templates and campaigns, create a template, create a campaign, delete a template.
- [ ] No two tabs, no "templates without campaign" alert and no send counts per campaign or template.
- [ ] No WhatsApp bubble preview component.
- [ ] No create-template form with Meta's limits, and no create-campaign form.

---

## 9. WhatsApp send (page shell, campaign send and test send) (`whatsapp-send`)

Status: **missing**. Components: 27.
Duncit:
- `wa/aisensy-page/index.tsx`, `wa/tabs.ts`, `wa/WaPageHeader.tsx`, `wa/index.tsx`, `wa/helpers.ts`, `wa/queries.ts`, `wa/useWaCurrency.ts`, `wa/useWaCampaignActions.ts`
- `wa/wa-campaign-form/` (15):
  - `wa-campaign.form.tsx`, `wa-campaign.types.tsx`, `index.tsx`
  - `RecipientFields`, `UserPickerField`, `ManualContactsField`
  - `ScheduleField`, `RepeatField`
  - `TemplateInputs`, `MediaField`, `ParamsField`, `CtaButtonsField`
  - `template-fields.ts`, `useTemplateFields.ts`, `useWaReach.ts`
- `wa/wa-test-form/` (4): `wa-test.form.tsx`, `wa-test.types.tsx`, `index.tsx`, `TestPreflight.tsx`

Server:
- `srv/crm/marketing/waCampaign.{resolver,service,schema,model,recipients,template}.ts`, `waMarketingCap.ts`, `waCampaign.series` (imported by the engine)
- `srv/crm/marketing/campaigns/whatsapp/{whatsapp.engine.ts, whatsapp.service.ts, whatsapp.limit.ts, whatsapp.outcomes.ts}`
- `srv/platform/whatsapp/delivery/delivery.preflight.ts`

### Page shell (`aisensy-page/index.tsx`, `tabs.ts`)
- [ ] Header: "WhatsApp" overline, the title and an intro (`WaPageHeader.tsx`).
- [ ] Tabs in `?selectedtab=`: dashboard (default), activity, campaigns, templates, automation, logs, delivery, webhooks, diagnostics, settings.
- [ ] When `waCampaignConfigured` is false, a warning shows on every tab except settings.
- [ ] Setup query `WA_CAMPAIGN_SETUP`: `waCampaignConfigured`, `waCampaignNames`, `waCampaignVariables`, `audienceLists(kinds IN_APP, CRM)`.
- [ ] Opening the dialogs:
  - Send: from a campaign row, with the campaign name prefilled.
  - Test: from a campaign row.
  - Duplicate: from a log or detail; prefilled by `valuesFromCampaign`, named "<name> (copy)".
- [ ] Money: `waMoney` uses 2 decimals and `waRate` 3. The currency symbol comes from the rate card (`useWaCurrency.ts`, default ₹).
- [ ] Toasts from `useWaCampaignActions.ts`:
  - "Campaign started — the table updates as it sends"
  - "“name” cancelled — it will not go out"
  - "Retrying the people it did not reach"
  - "Test sent — message id X"
  - "“name” deleted"
  - campaign name add and remove

### Send campaign dialog (`wa-campaign.types.tsx`, `wa-campaign.form.tsx`)
- [ ] Fields:
  - `name`: internal name, 3–120, hint "How you recognise this send in the logs".
  - `wa_campaign_name`: a required select of the live campaigns ("name · status"), or the saved names when the live list cannot be read. With no options: "No campaign names yet — add one under Settings".
  - TemplateInputs, which appear only when the template needs something:
    - The media URL (MediaField): required when the template `needs_media`, and must be public http(s). The file name is shown only for document headers, and a note says when the URL came from the campaign's own setup.
    - ParamsField: exactly `param_count` rows, with no add or remove. Each is required, with `paramContext` as its helper. Hint: "Literal text, or a variable filled per recipient: {{first_name}}, …; somebody whose variable is empty is skipped rather than sent a blank."
    - CtaButtonsField: one value per CTA button whose URL has `{{n}}`. Each is required, labelled with the button text and with the URL as its hint.
  - A live TemplateSample with the typed values.
  - Recipients (RecipientFields): `audience` is ALL_USERS, AUDIENCE_LIST, SPECIFIC_USERS or MANUAL_NUMBERS, each with its hint. Changing it clears the other three inputs.
    - AUDIENCE_LIST: a list select. CRM lists read "name · N" with the CRM label. Hint "Membership is recomputed when you send". With no lists: "create under Audiences".
    - SPECIFIC_USERS: a multi-select search (UserPickerField). The server searches name, email and number from 2 characters, and only offers people who have a WhatsApp number. Empty texts: "Type a name, email or number" / "Nobody matches that".
    - MANUAL_NUMBERS: rows of name (1–120), country code (`^\d{1,4}$`) and number (`^\d{6,12}$`), with add and remove. Note: only `{{first_name}}`, `{{last_name}}` and `{{full_name}}` resolve for typed-in contacts.
  - Reach alert (`useWaReach.ts`, `waCampaignReach`): "This sends N WhatsApp messages", or the warning "Nobody in this list has a usable WhatsApp number" when it is 0, in which case Submit is disabled.
  - ScheduleField: the "Schedule for later" switch. Turning it on defaults to an hour from now; turning it off clears the time. A DateTimePicker with a minimum of now; the time must be in the future.
  - RepeatField, shown only for an audience list: "repeat every N days", 0–90.
- [ ] The submit label is "Send now" or "Schedule", and "Sending…" or "Scheduling…" while busy. Submit is disabled while the form is invalid or the reach is 0.

### Test send dialog (`wa-test.types.tsx`, `wa-test.form.tsx`, `TestPreflight.tsx`)
- [ ] Caption: "One real WhatsApp message to one number — billed like any other."
- [ ] Fields:
  - `wa_campaign_name`: required, preselects the first option.
  - `destination`: the country code plus the number, digits only, for example 919582998897.
  - `user_name`: required.
  - TemplateInputs: literal text only ("a test has no recipient to resolve {{first_name}} against").
  - A live TemplateSample.
- [ ] TestPreflight, shown once the form is valid. The "Run checks" button calls `whatsappTestPreflight(input)`:
  - It returns OK or blocked, and one row per check with a level of OK, WARN or FAIL: CAMPAIGN, TEMPLATE_APPROVED, NUMBER, CONSENT, PARAMS.
  - It also returns the estimated cost.
  - The result goes stale (and must be re-run) when the input changes.

### Server rules (`waCampaign.service.ts`, `whatsapp.engine.ts`)
- [ ] Validation:
  - name ≥ 3
  - the campaign exists in AiSensy, or as a saved name
  - every parameter is filled
  - the audience inputs match the audience
  - `repeat_every_days` is 0–90 and only for a list ("Only a campaign sent to an audience list can repeat")
  - the schedule date must be real
  - "Add the AiSensy API key… before sending" when the key is missing
- [ ] Status: SCHEDULED → SENDING → SENT or FAILED, or CANCELLED. PAUSED is shown as SENDING.
  - Cancel works only on SCHEDULED ("Only a scheduled campaign can be cancelled").
  - Delete is refused while SENDING.
  - Retry is refused while SENDING, and before the campaign has run.
- [ ] A scheduled send starts at `scheduled_at` (a scheduler job). A repeat series (`series_id`) schedules its next run N days after a run. A person seen in an earlier run is skipped with EARLIER_RUN.
- [ ] Per-recipient plan, with skip reasons and their texts:
  - NO_NUMBER, INVALID_NUMBER, NOT_ON_WHATSAPP, NO_NAME, DUPLICATE
  - OPTED_OUT (marketing), DO_NOT_CAMPAIGN
  - WEEKLY_CAP: "Weekly marketing message limit reached". A number's marketing messages in 7 days are counted across campaigns and automatic sends; the cap is 0–50, and 0 means no cap.
  - EARLIER_RUN, ACCOUNT_INACTIVE, EXCLUDED, REMOVED, CANCELLED
  - MISSING_VARIABLE, whose reason names the variable
- [ ] Recipient rows are PENDING, then SENT, SKIPPED or FAILED, with `attempts` and the AiSensy `submitted_message_id`. A provider refusal becomes FAILED with AiSensy's text.
- [ ] Cost: `msg_rate` comes from the category's rate in the rate card; cost = rate × sent.
- [ ] Retry re-sends only to the unreached people (FAILED or SKIPPED, not CANCELLED or interrupted), and never resolves the audience again.
- [ ] Variables (`waCampaign.recipients.ts`): first_name, last_name, full_name, city, state, area. Each has a description shown in the hint.
- [ ] `sendWaTestMessage` logs a test row and returns `submitted_message_id`; a failure is filed, then thrown again.

### MCP
Duncit:
- `communications_wa_campaign_configured`, `communications_wa_campaign_names`, `communications_wa_campaign_variables`, `communications_wa_campaign_reach`, `communications_wa_campaign_user_search`
- `communications_send_wa_campaign` (needs confirmation), `communications_cancel_wa_campaign`, `communications_retry_wa_campaign`, `communications_send_wa_test_message`
- `communications_whatsapp_test_preflight`

dashapp:
- [ ] `communications_whatsapp_reach` (read).
- [ ] `communications_whatsapp_variables` (read).
- [ ] `communications_whatsapp_preflight` (read).
- [ ] `communications_send_whatsapp_campaign` (write, needs confirmation).
- [ ] `communications_cancel_whatsapp_campaign` (write).
- [ ] `communications_retry_whatsapp_campaign` (write, needs confirmation).
- [ ] `communications_send_whatsapp_test` (write, needs confirmation).

### What dashapp has today
Nothing. `mkt/portal.json` `campaigns` has a `channel` field that can be whatsapp, but it does no per-recipient send. `integ/` sends single AiSensy messages queued as `messages` records.
Gaps:
- [ ] New modules:
  - `wa-campaigns` (fields above)
  - `wa-campaign-recipients`
  - `wa-campaign-names`
- [ ] The audience comes from Marketing audiences over the bus, as a snapshot request/reply: no direct call.
- [ ] The scheduler job and the repeat series, with the per-recipient plan, the skip reasons and the weekly cap.
- [ ] Reach and preflight routes.
- [ ] The UI: the tabbed page shell, the send and test dialogs, a user picker searching CRM contacts by event, and a DateTimePicker.

---

## 10. WhatsApp logs and campaign detail (`whatsapp-logs`)

Status: **missing**. Components: 13.
Duncit:
- `wa/wa-logs/{index.tsx, logColumns.tsx, logCells.tsx, AutoLogDetail.tsx}`
- `wa/wa-campaign-detail/{index.tsx, SummaryTiles.tsx, CampaignMeta.tsx, DetailActions.tsx, RecipientTable.tsx, RecipientMessageDialog.tsx}`
- `wa/wa-message/{index.tsx, SentVariables.tsx}`
- `wa/useLogCampaignParam.ts`

Server: `srv/crm/marketing/waCampaign.service.ts` (`waLogs`, `waCampaign`, `waCampaignRecipients`, `waCampaignRecipientsCsv`), `srv/platform/whatsapp/waMessageLog.model.ts`.

### Logs tab (`wa-logs/index.tsx`, tableId `wa-logs`)
- [ ] One table merges CAMPAIGN rows (sends) and AUTOMATIC rows (one automatic message each).
- [ ] `?wacampaign=a,b` narrows to those campaigns, with an info alert "Narrowed to …" and a "Show everything" button. Set by `useLogCampaignParam.ts`, which writes `selectedtab=logs` with replace.
- [ ] Columns:
  - When (date)
  - Kind chip: Campaign or Automatic
  - Send: name over reference, monospace for automatic rows
  - To
  - Status: SCHEDULED (info), SENDING (amber), SENT (green), SKIPPED, FAILED (red), CANCELLED
  - Reach: "sent / recipients", with a "failed N · skipped N" caption when some were missed
  - Reason (tooltip)
  - Cost: money, with a "rate/msg" or "no rate" caption
  - Category (hidden; an enum of the WhatsApp categories)
- [ ] Default sort `created_at` descending. Search, filters and a refetch ref.
- [ ] A row click opens the campaign detail (CAMPAIGN) or AutoLogDetail (AUTOMATIC).
- [ ] Delete from the detail: ConfirmDialog "Delete this send?" with the name and a busy label.

### Campaign detail dialog (`wa-campaign-detail/index.tsx`)
- [ ] Title: the name plus a status chip. An error alert shows if the campaign has one.
- [ ] SummaryTiles:
  - In the audience ("Matched when the send ran")
  - Sent ("AiSensy accepted the message")
  - Skipped ("Nothing attempted — see why below")
  - Failed ("AiSensy refused the message")
- [ ] CampaignMeta:
  - WhatsApp campaign
  - Target audience: the label, plus the list name
  - Template: name, or "Not known", plus a category chip
  - Cost: money, with the hint "rate/msg × N sent", or "No rate — AiSensy did not say which category this template is"
  - Scheduled for
  - Created
  - Finished: the time, or "Still sending"
- [ ] SentMessage (`wa-message/index.tsx`): the template bubble with the campaign's parameters, and the note "message per recipient". SentVariables: one row per `{{n}}` with its value, "blank" in italics, and its meaning (a label or `paramContext`).
- [ ] Recipients (RecipientTable, tableId `wa-campaign-recipients`, paged on the server):
  - Columns:
    - Recipient (name over destination)
    - Status (SENT, SKIPPED, FAILED)
    - Why not
    - Params sent (joined with " · ")
    - AiSensy message id (hidden)
    - Tries (hidden)
    - At
  - Default sort `created_at` ascending, page size 10. Search covers name, number and reason.
  - Caption: "Sent means AiSensy accepted… delivered/read status is not part of that answer."
- [ ] RecipientMessageDialog: the name plus a status chip and the destination; the reason as info. A SENT recipient shows the message bubble; otherwise a warning "not delivered" plus the variables.
- [ ] DetailActions:
  - "Retry N unreached" (disabled when there are none or a retry is running).
  - "Download CSV" (`waCampaignRecipientsCsv`, RFC 4180, every field quoted, file `<name>-recipients.csv`).
  - Duplicate.
  - "Cancel send": enabled only when SCHEDULED; tooltip "cancel only scheduled".
  - Delete: disabled while SENDING, with a tooltip.

### Automatic message detail (`wa-logs/AutoLogDetail.tsx`)
- [ ] Loads `whatsappMessageLog(id)`. Status chip: SENDING, SENT, SKIPPED, FAILED. Not found: "detail gone".
- [ ] The reason as an info alert, a hint, then SentMessage with the event's parameter labels and media.
- [ ] Meta:
  - Scenario (`event_key`, monospace)
  - Campaign
  - Category (ours) and the template category (Meta's), as two separate rows
  - Audience
  - Destination
  - Message id
  - Rate
  - Duration ms
  - When

### MCP
Duncit:
- `communications_wa_logs`, `communications_wa_campaigns_table`, `communications_wa_campaign`, `communications_wa_campaign_recipients`, `communications_wa_campaign_recipients_csv`
- `communications_whatsapp_message_log`, `communications_user_whatsapp_message_logs`
- `communications_delete_wa_campaign`

dashapp:
- [ ] `communications_list_whatsapp_logs` (read).
- [ ] `communications_get_whatsapp_campaign` (read).
- [ ] `communications_list_campaign_recipients` (read).
- [ ] `communications_export_campaign_recipients` (read, CSV).
- [ ] `communications_get_whatsapp_message` (read).
- [ ] `communications_delete_whatsapp_send` (write, needs confirmation; refused while sending).

### What dashapp has today
Nothing specific. WhatsApp rows in `messages` show in the generic messages list.
Gaps:
- [ ] The merged logs table, the detail dialog with tiles, meta, recipients and CSV, and the automatic-message detail.
- [ ] The CSV export route.
- [ ] The URL narrowing by campaign.

---

## 11. WhatsApp automatic messages (scenario board) (`whatsapp-automation`)

Status: **missing**. Components: 13.
Duncit: `wa/wa-automation/`:
- `index.tsx`, `GlobalSwitchCard.tsx`, `MediaCell.tsx`, `MediaDialog.tsx`, `helpers.ts`, `queries.ts`, `useWhatsappBoard.ts`
- `scenarioCells/{index, infoCells, actionCells}.tsx`, `scenarioColumns/{index.tsx, labels.ts, scenarioColumns.tsx}`

Server: `srv/platform/whatsapp/`:
- `whatsapp.admin.ts`, `whatsapp.events.ts`, `whatsapp.events.generated.ts`
- `waEventSetting.model.ts`, `whatsapp.media.ts`, `whatsapp.assets.ts`, `whatsapp.drafts.ts`, `whatsapp.service.ts`

### Screen
- [ ] Subtitle, then GlobalSwitchCard:
  - A big switch "WhatsApp messages" (green border when on, amber when off).
  - The button "Reconcile with AiSensy", with a hint.
  - The switch's key is `__global__`.
- [ ] Alerts:
  - load failed
  - "global switch off" (only once the board has answered)
  - "catalogue unreachable" plus the error
  - one banner when any row is missing default media
  - "healthy" (success) when every row has no blocker and the catalogue is OK
- [ ] Table `wa-automation-scenarios`, paged on the client. Columns:
  - Scenario: `event_key` (monospace) over "fires when…" (tooltip)
  - Audience
  - Category (enum, tooltip with the description)
  - Campaign plus a campaign status chip
  - Template plus a template status chip
  - Status (hidden)
  - Values: "declared / template params", in red on a mismatch, with a tooltip listing the parameters
  - Media state chip:
    - CUSTOM (info)
    - CAMPAIGN / DEFAULT (green)
    - MISSING (red)
    - NOT_NEEDED (text only)
    - plus a "Set media" button
  - Blocker: a red chip, plus a provision button (TEMPLATE "submit template", CAMPAIGN "bind campaign") with hints; "Ready" when clear
  - Enabled switch: locked when `can_disable` is false (required category), with the tooltip "cannot disable" plus a reason
- [ ] MediaDialog: a URL (public http(s)) and a file name. Prefilled with the override or the campaign media. "Clear" (red), Cancel, Save. Toasts "media saved" / "save failed".
- [ ] Toasts for toggle, provision ("template submitted" / "campaign bound") and reconcile ("reconciled").

### Server rules (`whatsapp.admin.ts`)
- [ ] The board joins the event registry, the saved settings and the live AiSensy catalogue. When the catalogue cannot be read, it returns `catalogue_ok=false` plus the error and never throws.
- [ ] `blockerFor`, in order:
  - no campaign with that name
  - campaign not LIVE
  - template missing
  - template not APPROVED
  - parameter count mismatch ("Template takes N value(s), the code sends M")
  - a media template with no asset anywhere: "set the default under Settings, or set media on this row", or for video "set media on this row"
- [ ] `provision_step`: TEMPLATE (submit the draft) or CAMPAIGN (bind once Meta has approved). Provisioning a scenario without a draft is refused.
- [ ] `can_disable = !isRequiredWaCategory(category)`.
- [ ] Media URLs must be public http(s) ("Media URL must be a full public link…").
- [ ] A campaign's media is bound off AiSensy on first send (`bindCampaignMedia`).

### MCP
Duncit:
- `communications_whatsapp_scenarios`, `communications_whatsapp_default_media`
- `communications_set_whatsapp_scenario_enabled`, `communications_reconcile_whatsapp_scenarios`, `communications_provision_whatsapp_scenario`
- `communications_set_whatsapp_scenario_media`, `communications_set_whatsapp_default_media`

dashapp:
- [ ] `communications_list_whatsapp_scenarios` (read).
- [ ] `communications_set_whatsapp_scenario_enabled` (write; the global switch needs confirmation).
- [ ] `communications_set_whatsapp_scenario_media` (write).
- [ ] `communications_provision_whatsapp_scenario` (write).
- [ ] `communications_reconcile_whatsapp_scenarios` (write).

### What dashapp has today
Nothing. dashapp reactions turn other portals' outbox events into `messages`, but there is no per-event switch, binding or blocker.
Gaps:
- [ ] A `wa-scenarios` module: event key, audience, category, campaign, params, enabled, media override.
- [ ] A registry of the events other portals publish, built from the reactions in `dash/portal.json`.
- [ ] The global kill switch, checked before each send.
- [ ] The board UI and the blocker computation, which needs the provider catalogue (group 8).

---

## 12. WhatsApp delivery, webhooks and diagnostics (`whatsapp-delivery`)

Status: **missing**. Components: 19.
Duncit: `wa/wa-delivery/`:
- `index.tsx`, `DeliveryStats.tsx`, `DeliveryBreakdown.tsx`, `DeliveryDailyChart.tsx`, `DeliveryLog.tsx`, `deliveryColumns.tsx`
- `DeliveryDrawer.tsx`, `DrawerSummary.tsx`, `DrawerPreview.tsx`, `DrawerTimeline.tsx`, `DrawerTrail.tsx`, `DrawerActions.tsx`
- `useDeliveryActions.ts`, `deliveryHelpers.ts`, `queries.ts`
- `DeliveryDiagnostics.tsx`, `WebhookLogs.tsx`, `webhookColumns.tsx`, `WebhookDetail.tsx`

Server: `srv/platform/whatsapp/delivery/` (22 files: lifecycle, receipt, webhook, reconcile, retry, preflight, preview, stats, health, table, detail, timeline, trail, failures, campaigns), `srv/platform/aisensy/aisensy.logs.*`.

### Delivery tab
- [ ] Stats (DeliveryStats):
  - Window 7, 30 or 90 days, and a provider select (All, AiSensy).
  - Tiles: attempts, accepted, delivered, read, replied, failed (failed + not sent), pending, unknown.
  - Rates: delivery, read and failure.
  - Estimated cost, and actual cost ("not reported" when null).
- [ ] DeliveryDailyChart: per day, accepted, delivered, read and failed (bars).
- [ ] DeliveryBreakdown:
  - Top failures: reason, code and "N times"; "no failures" when there are none.
  - Campaigns: accepted, delivery rate, read rate and failed per campaign and template.
- [ ] DeliveryLog (tableId `communications-whatsapp-delivery`):
  - An auto-refresh switch, every 30 s, with a hint.
  - Default sort `created_at` descending. Search.
  - Columns:
    - When
    - Delivery status chip: CREATED, QUEUED, SUBMITTED, SENT, DELIVERED, READ, REPLIED, FAILED, REJECTED, SKIPPED, EXPIRED, UNKNOWN
    - Recipient (name over phone)
    - Campaign
    - Template
    - Failure
    - Message status
    - Category
    - Source
    - Provider
    - Cost
    - Message id
- [ ] DeliveryDrawer: right side, 760 px. Title is the name or phone, plus a status chip. Tabs in `selectedtab_delivery`:
  - summary (DrawerSummary):
    - recipient, campaign, template and language, template status
    - category, source and provider, scenario
    - message status, verification (PROVIDER_CONFIRMED, SUBMITTED_ONLY or NOT_SENT)
    - message id, wamid
    - failure, failure code, WhatsApp code
    - rate, cost, actual cost
    - retry of, retries (time · state)
    - initiated by (or "system"), last checked, check error
  - preview (DrawerPreview): the rendered message. Buttons show the original and final URL, or "value unknown". Missing params are listed as `{{n}}`. A missing preview gives its reason.
  - timeline (DrawerTimeline): state chips with time, source and detail.
  - provider (DrawerTrail): the provider response (pre), and the API calls (operation · status code · duration ms).
  - webhooks: events with result ACCEPTED or REJECTED, the processing status, and the delivery state.
- [ ] Drawer actions (DrawerActions, `useDeliveryActions.ts`):
  - "Refresh status": enabled only when `can_refresh`. Toasts "refreshed" or "nothing new".
  - "Copy id".
  - "Retry" (warning colour): disabled with the `retry_block` reason (NOT_FAILED, ONE_TIME_CODE, CAMPAIGN_RECIPIENT, OTHER_PROVIDER). A confirm names the phone. Toast "retried" when SUBMITTED, else "refused: reason".

### Webhooks tab (`WebhookLogs.tsx`, `webhookColumns.tsx`, `WebhookDetail.tsx`)
- [ ] Table, paged on the server via `aisensyWebhookLogs(filter, page, page_size)`. The filter takes search, an `at` date range, processing_status, event and result.
- [ ] Columns:
  - When
  - Event
  - Result: ACCEPTED or REJECTED
  - Processing: RECEIVED, PROCESSED, DUPLICATE, UNMATCHED, FAILED
  - State
  - Matched
  - Error (reason · error · failure_reason)
  - Replays
- [ ] Detail drawer, 640 px:
  - The facts: when, result, reason, processing, matched kind and id (or "unmatched"), state, message id, wamid, failure, error, replays.
  - The payload as JSON.
  - "Replay": confirm, then `replayAisensyWebhook`, then a toast.

### Diagnostics tab (`DeliveryDiagnostics.tsx`)
- [ ] Webhook health:
  - A status chip: OK, WARN or FAIL.
  - "Reconcile now", which returns a count ("N messages asked").
  - Checks, each with a level and a value:
    - SECRET_CONFIGURED
    - PROJECT_API_CONFIGURED
    - RECEIPTS_ARRIVING
    - PROCESSING_FAILURES
    - REJECTED_POSTS
    - RECONCILER
- [ ] Counts for the last 24 h: received, processed, duplicate, unmatched, failed, rejected.
- [ ] Facts: pending reconcile, last event, last receipt, last reconcile ("never" when missing).
- [ ] Capabilities: each AiSensy operation, supported or not, with the reason.

### Server rules
- [ ] Webhook intake (`delivery.webhook.ts`): verify the secret and record every POST; REJECTED when the post is bad. Match the event to a message (`delivery.receipt.ts`, `delivery.apply.ts`), deduplicate, and move the message state forward only.
- [ ] Reconciler (`delivery.reconcile.ts`):
  - Runs every 5 minutes.
  - Picks up messages from the last 72 h that have no final receipt.
  - Recheck spacing: young messages every 15 min, older ones every 60 min. "Young" means under 6 h old. The settle time is 10 min.
  - Writes what AiSensy reports, with source RECONCILE.
- [ ] Retry (`delivery.retry.ts`):
  - Sends a FAILED or REJECTED one-off message again, as a new log row linked to the old one.
  - Refused for a one-time code, a campaign recipient, an opted-out number, a switched-off scenario, or while sending is paused.
- [ ] Health checks and levels (`delivery.health.ts`), computed over the last 24 h.

### MCP
Duncit:
- `communications_whatsapp_delivery_log`, `communications_whatsapp_delivery_message`, `communications_whatsapp_delivery_by_message_id`, `communications_whatsapp_delivery_stats`
- `communications_whatsapp_webhook_health`, `communications_aisensy_webhook_logs`, `communications_aisensy_webhook_log`, `communications_aisensy_api_logs`
- `communications_aisensy_capabilities`, `communications_aisensy_campaign_detail`, `communications_aisensy_campaign_analytics`
- `communications_refresh_whatsapp_delivery_status`, `communications_reconcile_whatsapp_delivery`, `communications_replay_aisensy_webhook` (needs confirmation), `communications_retry_whatsapp_message` (needs confirmation)
- hand-written `aisensy_*` (`mcp/tools/aisensy/aisensy.messages.tools.ts`, `aisensy.ops.tools.ts`):
  - `aisensy_get_message_status`, `aisensy_get_message_details`, `aisensy_search_messages`
  - `aisensy_get_failed_messages`, `aisensy_get_failure_details`, `aisensy_get_delivery_receipts`
  - `aisensy_get_webhook_logs`, `aisensy_get_webhook_event`, `aisensy_get_webhook_health`
  - `aisensy_get_campaign_analytics`, `aisensy_get_billing_logs`, `aisensy_get_wallet_balance`, `aisensy_capabilities`
  - `aisensy_run_diagnostics`, `aisensy_sync_message_status`, `aisensy_reconcile_delivery`, `aisensy_replay_failed_webhook`, `aisensy_retry_failed_message`

dashapp:
- [ ] `communications_whatsapp_delivery_stats` (read).
- [ ] `communications_list_whatsapp_deliveries` (read).
- [ ] `communications_get_whatsapp_delivery` (read): includes the timeline, trail and webhooks.
- [ ] `communications_list_whatsapp_webhooks` (read).
- [ ] `communications_get_whatsapp_webhook` (read).
- [ ] `communications_whatsapp_webhook_health` (read).
- [ ] `communications_refresh_whatsapp_delivery` (write).
- [ ] `communications_reconcile_whatsapp_delivery` (write).
- [ ] `communications_replay_whatsapp_webhook` (write, needs confirmation).
- [ ] `communications_retry_whatsapp_message` (write, needs confirmation).

### What dashapp has today
`integ/` `deliveries` records whether each send was accepted (status sent, delivered, read and so on), and Communications reactions copy that status onto `messages`. There is no inbound webhook route: `integ/server/src/routes.rs` has only `/oauth/callback` and `/voice/answer` as public routes.
Gaps:
- [ ] A public webhook route in Integrations for WhatsApp receipts (AiSensy and Meta), with a secret check, a webhook log, dedupe, matching and replay. It sends an event to Communications to move the state forward.
- [ ] The message lifecycle states, the timeline, the API call trail, and the verification level.
- [ ] The reconciler job (every 5 min), health checks, capabilities and actual cost.
- [ ] The UI: stats, daily chart, breakdown, auto-refreshing log, a 5-tab drawer, webhooks and diagnostics.

---

## 13. WhatsApp dashboard and activity (`whatsapp-dashboard-activity`)

Status: **missing**. Components: 9, plus the shared wallet package (`pkg/whatsapp-groups/src/aisensy-wallet/`, 11 files).
Duncit:
- `wa/wa-dashboard/{index.tsx, SpendByCategory.tsx, TopCampaignsCard.tsx}`
- `wa/wa-hub/activity/{index.tsx, ActivityDailyChart.tsx, SummaryTables.tsx, LogTables.tsx}`
- `wa/wa-hub/{labels.ts, queries.ts}`
- `pkg/whatsapp-groups/src/aisensy-wallet/`:
  - `AisensyWalletPanel`, `AisensyWalletCard`, `WalletAlerts`, `WalletFacts`
  - `AisensyObservedRatesCard`, `ObservedRatesTable`
  - `useWalletNumbers`, `queries`

Server: `srv/crm/marketing/waCampaign.dashboard.ts`, `srv/platform/whatsapp/waActivity.{resolver,service,schema}.ts`, `srv/crm/marketing/campaigns/whatsapp/{whatsapp.wallet.ts, whatsapp.rates.ts}`.

### Dashboard tab (`wa-dashboard/index.tsx`)
- [ ] Wallet panel:
  - Wallet card: balance (large, amber when low); the time it was checked; Refresh.
  - Alerts:
    - not configured
    - unreadable (with the reason)
    - "low balance below X"
    - quality RED
  - Facts:
    - number and name
    - status
    - quality chip
    - tier
    - plan and renewal date
    - active users / quota
    - spend per day (with a help tip)
  - "Bills" card (observed rates): pick a window, read AiSensy bills, then a table per category: messages, spent, billed per message, saved rate, and drift.
- [ ] Window select: 7, 30 or 90 days, or All time (from = now − N days).
- [ ] Tiles:
  - Spent ("Messages that actually went out")
  - Messages sent ("Across N sends")
  - Failed ("AiSensy refused the message")
  - Skipped ("Nothing attempted, nothing billed")
- [ ] Spend by category: per category, "messages · cost", with a bar relative to the highest. Empty: "Nothing sent in this window."
- [ ] Costliest sends: the top campaigns, with cost and when ("not sent yet").

### Activity tab (`wa-hub/activity/`)
- [ ] Range 7, 30, 90 or 365 days.
- [ ] KPI tiles: total, sent, failed, skipped, delivered, read, cost. ("Groups created" is dropped; see Excluded.)
- [ ] Per-provider tiles "sent / total" (AiSensy only; OpenWA is dropped).
- [ ] Daily chart: messages per day, per provider.
- [ ] Summary tables (client side):
  - by channel: provider, channel and tallies
  - by recipient kind: INDIVIDUAL; GROUP is dropped
  - top failures: provider, reason and count
  - dropped: group actions, top groups
- [ ] Log tables:
  - Messages (`whatsappCommunicationsTable`): provider, recipient kind, destination name and number, text, source, trigger, initiated by, status (SENT, DELIVERED, READ, FAILED, SUPPRESSED, SKIPPED, SENDING), error, created.
  - Group actions table: dropped.

### MCP
Duncit:
- `communications_wa_campaign_dashboard`
- `communications_whatsapp_activity`, `communications_whatsapp_communications_table`, `communications_whatsapp_group_actions_table`
- `aisensy_get_wallet_balance`, `aisensy_get_billing_logs`

dashapp:
- [ ] `communications_whatsapp_dashboard` (read): takes `{from, to}`.
- [ ] `communications_whatsapp_activity` (read).
- [ ] `communications_whatsapp_wallet` (read, via Integrations).
- [ ] `communications_whatsapp_observed_rates` (read): takes `{days}`.

### What dashapp has today
Nothing. The generic overview counts `messages` by channel.
Gaps:
- [ ] The wallet, tier, quality and bill reads in Integrations (request/reply).
- [ ] The cost fields on WhatsApp messages and campaigns.
- [ ] The dashboard tiles, spend by category, costliest sends, the activity summary tables and the messages log.

---

## 14. WhatsApp settings (`whatsapp-settings`)

Status: **missing**. Components: 13.
Duncit:
- `wa/wa-settings/{index.tsx, CampaignNamesCard.tsx, DefaultMediaCard.tsx, DefaultMediaSection.tsx}`
- `wa/wa-settings/default-media-form/{index, default-media.form, default-media.types}.tsx`
- `wa/wa-settings/wa-pricing-form/{index, wa-pricing.form, wa-pricing.types}.tsx`
- `wa/campaign-name-form/{index, campaign-name.form, campaign-name.types}.tsx`

Server:
- `srv/crm/marketing/waPricing.model.ts` (`waPricing` / `updateWaPricing`)
- `srv/crm/marketing/waCampaign.service.ts` (`createWaCampaignName`, `deleteWaCampaignName`)
- `srv/platform/whatsapp/whatsapp.media.ts` (`whatsappDefaultMedia`, `setWhatsappDefaultMedia`)

### Rate card (`wa-pricing.types.tsx`)
- [ ] Rates per message: marketing, utility, authentication and service. Each is required and must be zero or more. Hints:
  - Marketing: "Promotions, offers, anything that sells."
  - Utility: "Order updates, reminders, account notices."
  - Authentication: "One-time passcodes and verification."
  - Service: "Replies inside a customer-opened conversation. Usually free — leave it at 0."
- [ ] A summary line per category with the cost of 1,000 messages.
- [ ] `currency_symbol`: required, 1–4 characters; printed in front of every cost.
- [ ] `marketing_weekly_cap`: a whole number, 0–50 (0 = off). The server checks the same rule ("The weekly limit must be a whole number from 0 to 50").
- [ ] Save shows "Saving…", then toasts "Rates saved — they apply to sends from now on". On load error: "Could not read the rates".

### Default media (`DefaultMediaCard.tsx`, `default-media.types.tsx`)
- [ ] Two cards:
  - Default IMAGE: URL only.
  - Default DOCUMENT: URL plus file name.
- [ ] Each has a "none set" warning, a public http(s) URL rule, Save and Clear, and toasts.

### Campaign names (`CampaignNamesCard.tsx`, `campaign-name.types.tsx`)
- [ ] The list of saved names (name over description), each with a remove icon ("Remove from the list").
- [ ] Add form:
  - `name`: required, 1–120, the exact AiSensy name.
  - `description`: at most 300.
  - Server: blank → "Campaign name is required"; a duplicate → `"name" is already in the list`; a missing id → NOT_FOUND.

### MCP
Duncit:
- `communications_wa_pricing`, `communications_update_wa_pricing`
- `communications_create_wa_campaign_name`, `communications_delete_wa_campaign_name`
- `communications_whatsapp_default_media`, `communications_set_whatsapp_default_media`

dashapp:
- [ ] `communications_get_whatsapp_settings` (read).
- [ ] `communications_update_whatsapp_rates` (write).
- [ ] `communications_set_whatsapp_default_media` (write).
- [ ] `communications_add_whatsapp_campaign_name` (write).
- [ ] `communications_remove_whatsapp_campaign_name` (write).

### What dashapp has today
Nothing. The provider keys are in Integrations › Connections (AiSensy), which is equivalent to Duncit's Tech env.
Gaps:
- [ ] A settings record (rates, currency, weekly cap, default image and document) and a `wa-campaign-names` module.
- [ ] A settings screen with the three cards.

---

## 15. Slack workspace (`slack-workspace`)

Status: **shallow**. Components: 9.
Duncit: `pg/slack/`:
- `SlackSettingsPage.tsx`, `ChannelList.tsx`
- `ConversationPane.tsx`, `ConversationHeader.tsx`, `JoinChannelNotice.tsx`, `MessageList.tsx`, `SlackComposer.tsx`
- `SlackPermissionsButton.tsx`, `queries.ts`

Server: `srv/platform/slack/{slack.resolver.ts, slack.service.ts, slack.gateway.ts, slack.admin.service.ts, slack.admin.gateway.ts}`.

### Screen
- [ ] When `slackConfigured` is false: the title plus the warning "not configured".
- [ ] Header: the title, the subtitle and the permissions button (an info icon) on the right.
- [ ] Permissions popover (`SlackPermissionsButton.tsx`, `slackPermissions`):
  - The team name, and an error if there is one.
  - "Scopes unknown" info when the token does not report its scopes.
  - Each scope: an icon (granted, missing or unknown), the scope name in monospace, an "optional" chip, and its purpose.
  - The how-to text, plus the links "Open Slack apps" and "Scope docs".
- [ ] Error alert verbatim (the server names the Slack error and the missing scope). Empty: "no channels".
- [ ] Two panes, height `calc(100vh - 210px)`. The first channel the bot belongs to is selected automatically.
- [ ] ChannelList:
  - Searches name and topic.
  - Each row: "#" or a lock icon for private channels; the name; a "not a member" chip; the topic on a second line.
  - Empty: "no channel matches".
- [ ] ConversationHeader:
  - "#" or a lock icon, the name, and a "not member" chip.
  - Caption "id · N members · topic".
  - Copy id (toast), and "Open in Slack" (disabled when there is no link).
- [ ] JoinChannelNotice:
  - Shown when the bot is not in the channel, or the error is `not_in_channel`.
  - A private channel shows a warning "invite the bot".
  - A public channel shows a "Join channel" action (`joinSlackChannel`); when it succeeds, the channels and the history refetch.
- [ ] MessageList:
  - The history: the last 50 messages, polled every 10 s.
  - Day dividers.
  - Each message: avatar (or initial), user name, a "bot" chip, the time, the raw text (mrkdwn is not rendered), and "N replies".
  - Scrolls to the bottom when the channel changes or a message arrives.
- [ ] SlackComposer:
  - A multiline text field: Enter sends, Shift+Enter adds a new line.
  - A Block Kit toggle opens a JSON textarea (`blocks_json`, placeholder example).
  - Voice input (mic, speech-to-text strip).
  - Send is enabled only when there is text or blocks. After sending it clears and refetches. On error the spoken text is put back.

### Server operations (`slack.resolver.ts`)
- [ ] Read: `slackConfigured`, `slackChannels`, `slackChannelHistory(channel, limit)`, `slackPermissions`, `slackChannelInfo`, `slackChannelMembers`, `slackUsers`, `slackMessagePermalink`.
- [ ] Write (SUPER_ADMIN, COMMUNICATIONS_MANAGER):
  - `sendSlackMessage(text, blocks_json)`, `joinSlackChannel`
  - `createSlackChannel`, `renameSlackChannel`, `setSlackChannelTopic`, `setSlackChannelPurpose`, `archiveSlackChannel` (needs confirmation)
  - `inviteToSlackChannel`, `removeFromSlackChannel`
  - `updateSlackMessage`, `deleteSlackMessage`
  - Each admin write records who made it.

### MCP
Duncit: one tool per field above, `communications_slack_*` (for example `communications_send_slack_message`, `communications_archive_slack_channel`).

dashapp:
- [ ] Read tools:
  - `communications_list_slack_channels`
  - `communications_slack_history`
  - `communications_slack_permissions`
  - `communications_slack_channel_members`
- [ ] Write tools:
  - `communications_send_slack_message`
  - `communications_join_slack_channel`
  - `communications_create_slack_channel`
  - `communications_update_slack_channel` (rename, topic or purpose)
  - `communications_archive_slack_channel` (needs confirmation)
  - `communications_invite_to_slack_channel`
  - `communications_remove_from_slack_channel`
  - `communications_edit_slack_message`
  - `communications_delete_slack_message` (needs confirmation)

### What dashapp has today
`dash/web/src/SlackWorkspace.tsx` has a channels list, a conversation, a composer and "add channel". It works on the `slack-channels` / `slack-messages` modules, with `GET slack/summary`; Integrations sends the posts.
Gaps:
- [ ] Live history from Slack (via Integrations request/reply), 10 s polling and day dividers.
- [ ] The not-member chip and Join, the private lock, the topic, member count, copy id and open in Slack.
- [ ] The permissions and scopes popover.
- [ ] Block Kit JSON and voice input.
- [ ] Admin operations (rename, topic, purpose, archive, invite, remove, edit and delete a message).
- [ ] Verify that channel search exists.

---

## 16. Slack alert logs (`slack-alert-logs`)

Status: **shallow**. Components: 3.
Duncit: `pg/slack-logs/{index.tsx, SlackLogsTable.tsx, queries.ts}`.
Server: `srv/platform/slack/alerts/` (`slackAlert.events.ts`, `slackAlert.message.ts`, `slackAlert.model.ts`, `slackAlert.notify.ts`, `slackAlert.resolver.ts`, `slackAlert.service.ts`).

### Screen
- [ ] Header, then outlined summary chips "label: N": total, sent (green), failed (red), and one per source portal (`slackAlertLogSummary`).
- [ ] Table `communications-slack-logs`, columns:
  - When
  - Portal (enum; Support or Finance in dashapp)
  - Event (enum, built from the event catalogues)
  - Status: SENT (green) or FAILED (red)
  - Channel "#name"
  - Reference
  - Details: title over summary
  - Error
  - Links: "open record" (`link_url`) and "open in Slack" (`permalink`), each in a new tab
- [ ] Default sort `created_at` descending. Search.

### Server rules
- [ ] Each portal has alert routes, from event to Slack channel (`slackAlertSettings`, `updateSlackAlertRoutes`; per-portal READ and WRITE roles), and a "send test" per event (`sendSlackAlertTest`).
- [ ] Each alert logs portal, event, status, channel, reference, title, summary, link_url, permalink and error.

### MCP
Duncit:
- `communications_slack_alert_logs`, `communications_slack_alert_log_summary`, `communications_slack_alert_settings`
- `communications_update_slack_alert_routes`, `communications_send_slack_alert_test`

dashapp:
- [ ] `communications_list_slack_alerts` (read).
- [ ] `communications_slack_alert_summary` (read).
- [ ] `communications_get_slack_alert_routes` (read).
- [ ] `communications_update_slack_alert_routes` (write).
- [ ] `communications_send_slack_alert_test` (write).

### What dashapp has today
The `slack-logs` section is the generic list of `slack-messages`, which other portals' outbox reactions create (`dash/portal.json`).
Gaps:
- [ ] Fields on `slack-messages`: source portal, event, title, summary, record link and permalink.
- [ ] The summary chips per portal.
- [ ] A routes editor (event → channel) per source portal, and "send test".

---

## 17. OTP logs and analytics (`otp-logs-analytics`)

Status: **shallow**. Components: 15.
Duncit: `pg/msg91-otp/`:
- `Msg91PageFrame.tsx`, `YesNoChip.tsx`, `channels.ts`, `queries.ts`, `useMsg91Report.ts`
- `date-window/{index, date-window.form, date-window.types}.tsx`
- `logs/{index, LogsTable}.tsx`
- `analytics/{index, AnalyticsTiles, DailyChart, DaysTable}.tsx`
- `settings/index.tsx`

Server: `srv/platform/msg91/{msg91.resolver.ts, msg91.service.ts, msg91.gateway.ts, msg91.schema.ts}`.

### Frame (`Msg91PageFrame.tsx`)
- [ ] An SMS icon, the title and the subtitle.
- [ ] When `msg91Configured` is false: an info alert with an "Open settings" link. Otherwise the date window form, an error alert, then the body.
- [ ] Date window form (`date-window.types.tsx`):
  - `start` and `end` are DatePickers, `yyyy-MM-dd`, no future dates.
  - Both are required. The order must be right. The span can be at most `maxDays` ("too wide"), and the end cannot be in the future.
  - A "Load" button. The default window ends today.

### Logs page (`/msg91-otp/logs`, at most 3 days)
- [ ] The rows come in one read, and the table pages on the client. "Showing N of M" appears when the provider has more rows than it returned.
- [ ] Columns:
  - Requested at
  - Number
  - Verified (Yes/No chip)
  - Token verified (chip)
  - Verify attempts
  - Retries
  - Channels ("SMS ×2 · WhatsApp ×1", or "—")
  - Request id (monospace)
  - IP address
- [ ] Default sort `requested_at` descending. Search covers identifier, request id and IP.

### Analytics page (`/msg91-otp/analytics`, at most 5 days)
- [ ] Tiles:
  - Requests
  - Verified, with the verify rate (verified / total, as %)
  - Retries
  - Tokens verified
- [ ] Daily chart: requests and verified per day.
- [ ] Days table, columns: date, requests, verified, token verified, retries, SMS, WhatsApp, email, voice. Default sort date descending. Search by date. Empty: "no traffic".

### Settings page (`/msg91-otp/settings`)
- [ ] The MSG91 widget id and auth key, behind the emailed root-admin code gate (`EnvAccessGate` + `EnvVariablesTab category=MSG91`).

### Server rules (`msg91.service.ts`)
- [ ] Reads MSG91's own widget reports live; nothing is stored in Duncit.
- [ ] Dates must be `yyyy-MM-dd`, real dates, with start ≤ end and span ≤ max ("MSG91 allows at most N days in one window").
- [ ] MSG91 log times are converted from IST.
- [ ] Not configured: "Add the widget ID and auth key in Tech → Environment → MSG91."

### MCP
Duncit:
- `communications_msg91_configured`
- `communications_msg91_widget_logs`
- `communications_msg91_widget_analytics`

dashapp:
- [ ] `communications_list_otp_logs` (read): takes `{from, to}`.
- [ ] `communications_otp_analytics` (read).
- [ ] dashapp's OTP records come from its own sends, so a write tool is only needed to delete old logs: `communications_purge_otp_logs` (write, needs confirmation).

### What dashapp has today
- The `otp-logs` module: identifier, purpose, channel, status, verified, tokenVerified, verifyAttempts, retries, sms/whatsapp/email/voice counts, userIp, requestedAt, sentAt, reference and error.
- `dash/web/src/OtpAnalytics.tsx`: a date window form, stats and a per-day table, from `GET otp/analytics`.
- The keys are in Integrations › Connections (MSG91).

Gaps:
- [ ] No daily chart, and no verify-rate hint on the tile.
- [ ] No "not configured, open settings" frame linking to the Integrations connection.
- [ ] Optional: a live provider read (MSG91 widget report), to cross-check against what dashapp stored. If added, keep the 3-day and 5-day limits.
- [ ] Verify that the logs list has the channels summary column and Yes/No chips.

---

## 18. Calls (`calls`)

Status: **shallow**. Components: 25.
Duncit: `pg/calls/`:
- `CallStatusChip.tsx`, `MetricList.tsx`, `VobizCreditCard.tsx`, `labels.ts`, `queries.ts`
- `dashboard/{index, ProviderStatsCard, AiLatencyCard}.tsx`
- `logs/{index, columns}.tsx`
- `drawer/{index, CallDetails, CallMedia, CallTranscript, CallEventTimeline, DrawerSection, RefreshCostButton}.tsx`
- `events/{index, columns}.tsx`
- `vobiz/{index, RecordsSummary, RecordsTable}.tsx`, `vobiz/useCallLookup.ts`, `vobiz/useVobizRecords.ts`
- `settings/index.tsx`

Server: `srv/crm/call/console/{callConsole.resolver.ts, callConsole.service.ts, callConsole.schema.ts}`. Roles: SUPER_ADMIN, COMMUNICATIONS_MANAGER, CRM_MANAGER.

### Dashboard (`/calls`)
- [ ] Range 7, 30 or 90 days. The server clamps to 1..MAX, default 30.
- [ ] One card per carrier (ProviderStatsCard), using `crmCallStats`:
  - Calls.
  - Answered: "N (rate%)"; answered means status COMPLETED.
  - Failed.
  - Talk time.
  - Cost: shown only when `costed_calls` > 0; hint "costed N of M".
  - Average cost per call: the answered calls' cost divided by the answered calls that have a cost.
  - AI calls.
- [ ] AiLatencyCard:
  - "N turns".
  - Average speech-to-text, average model first token, average voice first audio, and average total.
  - p95 total.
  - Empty: "no latency".
- [ ] VobizCreditCard:
  - When not configured: the missing fields, plus an "Open settings" link.
  - A read error is shown as a warning.
  - Metrics:
    - available (with a low-balance hint at the threshold)
    - balance
    - reserved
    - promotional
    - credit limit (with a "postpaid" hint)
    - rate per minute
    - billing increment and minimum duration
  - A "Low balance" chip.

### All calls (`/calls/logs`)
- [ ] Carrier tabs in `?carrier=`: All, then one per carrier (Vobiz, Twilio, …).
- [ ] Table `communications-call-logs`, paged on the server. The server searches contact_value, contact_name, subject and external_id.
- [ ] Columns:
  - When
  - Contact (name over number)
  - Carrier chip
  - Mode: PORTAL, AI or DEVICE, with "· realtime" for the realtime AI engine
  - Status chip
  - Duration (mm:ss)
  - Cost (amount + currency, or "—")
  - Agent
  - Lead type (hidden; in dashapp, "linked record type")
- [ ] A row click opens the call drawer (right side, 640 px). Title: "Call with <name or number>".
  - CallDetails:
    - The error alert.
    - Carrier, mode, status, when, duration, cost, billed seconds, hangup cause, AI model (AI calls only; "default" when empty), from number, agent.
    - "Refresh cost", for Vobiz only: `refreshCrmCallCost`. Non-Vobiz calls get "Only Vobiz calls have a cost to read". Toasts "cost updated X" or "still pending".
    - The table row updates in place (`updateRowRef`).
  - CallMedia:
    - An audio player (`preload=none`, with a captions track), and the note "recording link expires". Without one: "no recording".
    - The summary: a sentiment chip, the text, and the outcome.
  - CallTranscript:
    - Speaker segments (agent or lead), with a search box that filters them, and "no match" when nothing fits.
    - Plain text when there are no segments.
  - CallEventTimeline (`crmCallEvents(log_id)`): kind chip, level chip, time, message, latency summary, and the data as a pre block.

### Event log (`/calls/events`)
- [ ] Table `communications-call-events`, paged on the server. The row background is tinted for WARN and ERROR.
- [ ] Columns:
  - When
  - Level: INFO, WARN or ERROR
  - Kind: PLACED, STATUS, WEBHOOK, STREAM, AI_TURN, RECORDING, COST, CONTROL or ERROR
  - Carrier
  - Mode
  - Message
  - Latency ("STT x ms · model x ms · voice x ms · total x ms")
  - Call id
- [ ] Default sort `created_at` descending. Search.

### Vobiz account (`/calls/vobiz`)
- [ ] Date window (from 7 days back, at most 90 days). RecordsSummary: total calls, answered (rate), total cost, billable time. A read error is shown as a warning.
- [ ] RecordsTable, read live from Vobiz (`vobizCallRecords(page, per_page, start_date, end_date)`). Columns:
  - Started
  - From
  - To
  - Direction
  - Duration
  - Billed seconds
  - Cost
  - Hangup cause
  - "Open call": finds the matching call log by uuid and opens its drawer; "call not found" otherwise
- [ ] The columns cannot be sorted or filtered.

### Carrier settings (`/calls/settings`)
- [ ] Tabs: Vobiz and Twilio. Each edits that carrier's keys behind the root-admin code gate.

### MCP
Duncit:
- `communications_crm_call_logs_table`, `communications_crm_call_stats`, `communications_crm_call_events`, `communications_crm_call_events_table`
- `communications_vobiz_account`, `communications_vobiz_call_records`
- `communications_refresh_crm_call_cost`

dashapp:
- [ ] Read tools:
  - `communications_list_calls`
  - `communications_get_call` (includes the transcript and events)
  - `communications_call_stats`
  - `communications_list_call_events`
  - `communications_vobiz_account`
  - `communications_vobiz_records`
- [ ] Write tools:
  - `communications_refresh_call_cost`
  - `communications_update_call` (summary, outcome, sentiment)

### What dashapp has today
- The `calls` module (written by the extension): contact, phone, direction, mode, provider, status, startedAt, durationSeconds, billedSeconds, cost, costCurrency, fromNumber, agent, requestedBy, recordingUrl, transcript, summary, sentiment, outcome, hangupCause, aiEngine, aiModel, reference and error.
- The `call-events` module: message, call, kind, level, provider and the latency ms fields, plus data.
- `dash/web/src/CallsDashboard.tsx`: per-carrier cards and AI latency, from `GET calls/stats`.
- The calls and events lists are generic.

Gaps:
- [ ] No Vobiz credit card and no Vobiz records page. Both need Integrations reads.
- [ ] No carrier tabs on the call list.
- [ ] No call drawer with an audio player, a searchable speaker transcript (`calls` has no transcript segments) and the event timeline.
- [ ] No "Refresh cost" action.
- [ ] No row tint by level on the events list.
- [ ] No deep link from Communications to the carrier's Integrations connection.
- [ ] Check that `call_stats` returns p95 total latency and `costed_calls`.

---

## MCP summary

Duncit exposes one generated tool per GraphQL field in these schemas:
- `emailTemplate`, `emailFragment`, `emailLog`, `mailPreference`, `mailAutomation`
- `aisensy`, `aisensyLog`, `waAutomation`, `whatsappDelivery`, `waActivity`, `whatsapp`, `waCampaign`
- `msg91`, `slack`, `slackAlert`, `crmCallConsole`

They map to the `communications` category in `mcp/catalog/categories.ts`, and the names follow `communications_<snake_case field>` (`mcp/catalog/naming.ts`). On top of these are the 24 hand-written `aisensy_*` tools in `mcp/tools/aisensy/`. Risky writes ask for confirmation (`mcp/catalog/risk.ts`: `sendWaCampaign`, `retryWhatsappMessage`, `replayAisensyWebhook`, `archiveSlackChannel`, test sends).

dashapp:
- [ ] Implement `Extension::mcp_tools` in `dash/server/src/main.rs` with every tool listed in groups 1–18.
  - Use `McpTool::read` for reads and `McpTool::write` for writes.
  - Writes that reach real people or delete data must require confirmation.
- [ ] Every module needs read tools, and write tools that go through the same rules as the UI (the generic tools refuse modules written by the extension):
  - Email: `messages`, `templates`, `fragments`, `preference-changes`, `mailboxes`
  - WhatsApp, the new modules: `wa-campaigns`, `wa-campaign-recipients`, `wa-campaign-names`, `wa-scenarios`, `wa-settings`, `wa-webhooks`
  - Slack: `slack-channels`, `slack-messages`
  - `otp-logs`, `calls`, `call-events`
- [ ] Provider reads (AiSensy catalogue, wallet, analytics; Slack history; Vobiz account) are tools on the Communications side. They run a bus request to Integrations; they never call the provider directly.

---

## Excluded (Duncit only)

| Route or part | Reason |
| --- | --- |
| `/login` | Duncit's own login screen; dashapp portals use the platform SSO shell. |
| `/profile` | Duncit's account page; the dashapp shell owns the profile. |
| `/emails` | Redirect only, to `/emails/dashboard`; the dashapp nav goes straight to the section. |
| `/msg91-otp` | Redirect only, to `/msg91-otp/logs`. |
| `*` | Catch-all redirect to `/`; the dashapp shell already falls back to the overview. |
| `/whatsapp` (`wa/WhatsappLegacyRedirect.tsx`) | Redirects old tab URLs (groups/accounts to OpenWA, the rest to AiSensy); there are no old dashapp URLs to keep. |
| `/whatsapp/openwa` (`wa/openwa-page/index.tsx`, groups and accounts tabs) | OpenWA is Duncit's self-hosted WhatsApp Web bridge (excluded by the port rules). |
| `/whatsapp/aisensy?selectedtab=activity`: `wa/wa-hub/accounts/index.tsx`, OpenWA provider rows, CLUB_AUTOMATION / CRM_GROUP channels, group recipient kind, "groups created" KPI, group actions and top groups tables | OpenWA groups and club automation are Duncit-only; the AiSensy part of the activity tab is kept in group 13. |
| `/` dashboard tiles `com_notifications`, `com_push_delivered`, `com_push_failed`, breakdown "notifications by scope" (GLOBAL, LOCATION, ZONE, USER, AUDIENCE_LIST) | Push notifications to Duncit's mobile app belong to Duncit's apps; dashapp Marketing owns `notifications`. |
| `/` dashboard tile `com_crm_outreach` | CRM outreach belongs to the dashapp CRM portal, not Communications. |
| `/` dashboard city filter | Duncit's city model; dashapp organizations have no cities. The platform/source filter is kept. |
| `/whatsapp/aisensy?selectedtab=automation` Duncit scenario catalogue (`whatsapp.events.generated.ts`, `whatsapp.scheduler.ts`: pod reminders, same-day reminders, completion nudges, host/venue/club events) | Pods, clubs, hosts and venues are Duncit-only domain; the generic board, switches, blockers and media are kept in group 11, fed by dashapp portal events. |
| `/calls/logs` "Lead type" values VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, CREATOR_LEAD, COMMUNITY_LEAD | Duncit's lead types (host/venue/ecomm leads); kept as a generic "linked record type" column. |
| `/slack/logs` portal ONBOARDING and its events | Duncit's host/venue onboarding alerts; Support and Finance alert sources are kept. |
| `/whatsapp/aisensy?selectedtab=campaigns` audience kind IN_APP lists of Duncit app users ("All users" = Duncit members with a WhatsApp number) | Rebased on dashapp Marketing audiences and CRM contacts; the audience options themselves are kept in group 9. |
| `/emails/fragments` "Ships with Duncit" wording and the 9 Duncit-branded shipped fragments and templates | Brand content only; keep the system/shipped mechanism with neutral defaults. |

---

## Shared building blocks that are missing

These were checked against:
- `ui/`, whose exports are:
  - `Card`, `Empty`, `KeyValues`, `Loading`, `Problem`, `Stat`, `StatusChip`, `formatMoney`
  - `ChartGrid`, `SpecChart`, `TrendChart`
  - `FormDialog`, `MonthCalendar`, `TreeEditor`, `Wizard`, `FieldInput`, `ModuleSection`, `SectionHeader`
  - `LogView` (tabs, filters, columns, a drawer with `detailExtra`), `LogDetail`, `CodeBlock`, `prettyJson`
  - `FlowEditor`, `check`/zod, `useApi`, `useDebounced`
- `engine/`, which has:
  - `extension.rs`: init, bindings, on_event, csp, routes, public_routes, mcp_tools
  - `mcp.rs`: the generic record tools
  - an hourly file sweep, and no other jobs

UI:
- [ ] `DataTable`, replacing ad-hoc tables. It needs:
  - server and client paging
  - typed column filters (text, enum, number, date, boolean) with chips
  - column chooser and density
  - CSV/JSON export of the page or all rows
  - row selection with a bulk action bar
  - URL-held quick filter chips
  - `externalFilters`, a refetch ref, update-row-in-place, row tint, row click
  - Used by groups 3, 6, 8, 10, 11, 12, 16, 17 and 18.
- [ ] `SidebarList`: a master–detail list with search; sorts (list order, A–Z, Z–A, most used, recently updated); an Any / Active / Switched-off filter; a page-owned filter; count badges; "N of M"; and `?key=` selection. Used by groups 4 and 5.
- [ ] `DetailsDrawer`: right side, a set width, tabs held in a URL param, loading / not-found states, and a header with chips and actions. Used by groups 3, 6, 12 and 18.
- [ ] `ConfirmDialog` (destructive variant) and a `notify` toast for the whole app.
- [ ] `CodeEditor` (Monaco) with Format, plus an `MjmlDesigner` (GrapesJS + grapesjs-mjml) with lazy load and no emit on first load.
- [ ] `EmailPreviewFrame`: a sandboxed iframe with an error alert (up to 3 errors), a rendering progress bar and stale opacity.
- [ ] `WhatsAppBubble`: header media, highlighted variables, footer, CTA buttons with filled URLs; light and dark wallpaper.
- [ ] `DashboardGrid`: rearrangeable widgets with a saved layout; `PeriodControls` (rolling, month, custom, compare); KPI targets with a dialog.
- [ ] `DistributionBars` (a label, a value and a relative LinearProgress) and a `DailyBarChart` (stacked, at most 12 ticks).
- [ ] `Timeline`: state chips with time and detail. `AudioPlayer`: a recording with captions, and an expiry note. `DateWindowForm`: from–to, a maximum span, no future dates. `DateTimePicker` with a minimum of now.
- [ ] `ChatPane`: a channel list, a message list with day dividers and autoscroll, and a composer with Enter to send, an optional JSON blocks field and voice input. Used by group 15.

Engine:
- [ ] A scheduled-job hook on `Extension`, so jobs do not have to be spawned by hand in `main.rs`. Needed for:
  - the WhatsApp campaign scheduler and repeat series
  - the delivery reconciler (every 5 min)
  - the mailbox poller (every 120 s)
  - the email claim TTL clean-up
  - template and fragment seeding and upgrades at boot
- [ ] Bulk delete and delete-all record routes, with an audit warn, plus a matching MCP write.
- [ ] Server-side CSV export of records (RFC 4180).
- [ ] MJML rendering in Rust (for example `mrml`), with a compile cache and soft validation errors.
- [ ] Signed HMAC tokens for public unsubscribe links, plus public routes that take them.
- [ ] Request/reply over RabbitMQ between portals:
  - Communications → Integrations for provider reads (AiSensy catalogue, wallet, bills, analytics; Slack history and scopes; Vobiz account and records; MSG91 reports)
  - Communications → Marketing/CRM for audience snapshots and contact search
- [ ] A public inbound webhook framework in Integrations: secret check, raw log, dedupe, replay. Events are forwarded to the owning portal.
- [ ] A global send kill switch and a weekly cap check, available to any portal that sends.
