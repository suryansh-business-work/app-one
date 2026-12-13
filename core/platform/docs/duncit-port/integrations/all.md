# Duncit port: Integrations portal, part "all" (parity checklist)

Duncit has no Integrations portal. Its provider connections are spread over several places:

- the Tech console's Environment Variables workspace (the credential store, live tests, test history and limits,
  portal mapping, import and export, and the OpenAI model catalogue)
- provider settings pages in Communications (carrier settings, MSG91 settings, Slack workspace, mailbox connection,
  and the AiSensy webhooks, diagnostics and pricing)
- the AiSensy numbers in Agents
- Marketing › Settings › Integrations
- the AI portal's OpenAI spend dashboard and rate card
- the Cloudflare and speech connection side in Tech
- three shared packages (`onboarding-integrations`, `slack`, `communication`)
- the server modules that store and call those providers

This checklist puts all of that behind one dashapp portal, `core/platform/portals/integrations`. It covers
connecting, configuring, testing, rotating and monitoring providers. The feature screens that use a provider
(templates, campaigns, logs, chat, call logs) stay with the other portal parts, and are listed under Excluded.

Ticking a line means dashapp does that thing at the same depth, in Rust (`portal-engine` and
`portals/integrations/server`) and React + MUI (`portals/integrations/web` on `@dashapp/platform-ui`).

How paths are written:

- `tech:` is `portals/tech/src/pages/`, `comms:` is `portals/communications/src/pages/`, `ai:` is
  `portals/ai/src/pages/`, `mkt:` is `portals/marketing/src/pages/`, `agents:` is `portals/agents/src/`, all in
  `duncit-all`.
- `srv:` is `server/src/` and `pkg:` is `packages/` in `duncit-all`. `i18n:` is `packages/i18n/src/bundles/`.
- `I/` is `core/platform/portals/integrations/` in dashapp. Other dashapp paths start with `core/platform/`.

Status legend: **missing** means nothing exists in dashapp. **shallow** means a connection, record list or partial
view exists, but the behaviour, provider wiring or depth is missing. **equivalent** means parity.

What dashapp has today (read during this inventory; another session is editing the portal, so re-check before
starting):

- `I/portal.json` has three modules, all `writes: "extension"`:
  - `deliveries`: summary, channel, recipient, status, provider, connection, requestedBy, reference, link, sentAt,
    answer, error
  - `tests`: summary, connection, connectionId, provider, slot, result, message, durationMs, testedBy
  - `requests`: provider requests with the statuses requested, planned, in-progress, added and declined
  - KPIs: sent, failed, success rate, failed tests and open requests. Widgets: per day, by channel, by status and
    tests by result. Sections: overview, connections (custom), deliveries, tests, requests and guide (custom).
- `I/providers.json`:
  - 9 groups: storage, stores, code, communications, maps, social, domains, analytics, ai
  - 21 slots
  - only 31 providers: meta-whatsapp, aisensy, wati, gupshup, interakt, twilio-sms, msg91, msg91-otp, fast2sms,
    vonage, plivo-sms, twilio-voice, vobiz, exotel, plivo-voice, gmail, microsoft365, smtp, mailflare, sendgrid,
    resend, facebook, instagram, threads, linkedin, x, youtube, google-maps, leaflet, mapbox, slack
  - field schema: key, label, secret, required, help, default, type, options, placeholder, pattern
- `I/server/src` has adapters for many more providers that are not in `providers.json` yet:
  - `ai.rs`: openai, anthropic, gemini, mistral, groq, deepseek, xai, perplexity, openrouter
  - `analytics.rs`: google-analytics, mixpanel, posthog, amplitude, clarity, plausible
  - `domains.rs`: cloudflare, godaddy, hostinger, digitalocean
  - `storage.rs`: bunny-storage, imagekit, cloudinary, s3
  - `stores.rs`: app-store-connect, google-play, expo
  - `code.rs`: github, gitlab, bitbucket
  - `chat.rs`: discord, telegram
  - `email.rs`: postal, mailgun, brevo, postmark
  - `maps.rs`: maptiler, here, tomtom
- Connections (`store.rs`):
  - one org's provider account, with status connected, needs-authorization or error
  - secrets sealed with AES-256-GCM, with AAD `org|id|provider` (`vault.rs`)
  - one default per slot, enforced by the unique partial index `one_default_per_slot`
  - an `active` flag, a `portals` list and a `version`
- Routes (`routes.rs`):
  - `GET /integrations/providers`
  - `GET|POST /o/{org}/connections`
  - `POST /o/{org}/connections/export|import` (`transfer.rs`: passphrase PBKDF2-HMAC-SHA256 with 600k iterations,
    format `dashapp.integrations`)
  - `PUT|DELETE /o/{org}/connections/{id}`
  - `PUT .../{id}/default` and `PUT .../{id}/active`
  - `POST .../{id}/test`, `/send`, `/upload` and `/authorize`
  - `GET /o/{org}/tests`, `POST /o/{org}/requests`, `GET /o/{org}/maps`
  - `GET /oauth/callback`, `GET /voice/answer`
- `dispatch.rs` sends for other portals' queued records through the slot's default connection, and writes a
  delivery.
- `requests.rs` answers `superadmin.integration-request.updated`.
- There are no extension MCP tools yet.
- Web (`I/web/src`):
  - `Connections.tsx`: category chips; connection rows with a status chip, default star, account and portals;
    Test / Authorize / Send test buttons; a menu with Edit, Send test, Authorize again and Remove; provider cards
    with Connect
  - `ConnectDialog.tsx`: "Before you start" steps, a copyable redirect URI, provider fields, connection name,
    a default checkbox and portals checkboxes
  - `SendTestDialog.tsx`, `Guide.tsx`, `MapPreview.tsx`, `ProviderIcon.tsx`
  - `api.ts` has no export/import, default or active calls

Ownership decision (one owner per provider). `tech/infra.md` line 470 says messaging providers stay in Integrations
and everything else lives in Tech. dashapp has moved past that: storage, stores, code, domains, analytics and AI
adapters now live in Integrations. This checklist therefore treats **every third-party provider credential** as
Integrations'. That includes the Duncit Environment categories inventoried in `tech/infra.md` groups 2 to 6.

- Tech `env-keys` keeps only platform/deploy secrets (Duncit's `githubSecrets`: database URI, JWT secret, seal keys).
- Tech keeps the feature screens that use a provider: DNS records, the Cloudflare migration, speech.
- Tech reads those providers through Integrations.

Settle this with the Tech port before building, so a provider is never stored in two places.

---

## 0. Summary

| # | Group | Duncit routes | Components | dashapp today | Status |
|---|---|---|---|---|---|
| 1 | provider-catalogue | (registry behind every Environment section) | 0 (server registry, 48 categories) | `providers.json` 31 providers; adapters for ~40 more not listed | shallow |
| 2 | credential-workspace | tech `/` (`?section=`), access gate, overview | 15 | Connections page with category chips | shallow |
| 3 | connection-entries | tech `/` › category section (`EnvVariablesTab`) | 11 | connection rows + `ConnectDialog` | shallow |
| 4 | embedded-settings | mkt `/settings/integrations`, comms `/calls/settings`, `/msg91-otp/settings` | 9 | none (no cross-portal entry point) | missing |
| 5 | connection-tests | tech `/` › test drawer, History, Configuration › Settings | 21 | Test, Send test, `tests` module | shallow |
| 6 | import-export | tech `/` › Export / Import | 2 | `transfer.rs` routes, no UI | shallow |
| 7 | portal-assignment | tech `/` › Configuration › Portal Mapping | 5 | per-connection portals checkboxes | shallow |
| 8 | ai-model-catalogue | tech `/` › OpenAI › Models | 13 | none | missing |
| 9 | ai-usage-cost | ai `/openai`, `/openai/logs` | 11 | AI portal `usage` + `rate-cards` modules | shallow |
| 10 | slack-workspace | comms `/slack` (connection side) | 5 | `slack` provider (bot_token, default_channel), Send test | shallow |
| 11 | alert-routing | Slack alert cards in Support / Finance / Onboarding settings | 6 | `default_channel` only | missing |
| 12 | mailbox-connections | comms `/mail-automation` | 4 | gmail / microsoft365 OAuth providers; Communications `mailboxes` | shallow |
| 13 | whatsapp-numbers | agents WhatsApp bots › Numbers › AiSensy; comms AiSensy Settings, test send | 19 | one connection per provider, Send test | shallow |
| 14 | inbound-webhooks | comms `/whatsapp/aisensy?selectedtab=webhooks|diagnostics` | 5 | `/voice/answer` only | missing |
| 15 | voice-carrier | comms `/calls/vobiz`, `/calls` dashboard provider cards | 9 | vobiz / twilio / plivo / exotel connections | shallow |
| 16 | domain-providers | tech `/security/cloudflare` (connection side) | 1 | `domains.rs` tests for cloudflare / godaddy / hostinger / digitalocean | shallow |
| 17 | adapter-layer | (server and `pkg:communication`) | 0 (library) | `adapters.rs`, `messaging.rs`, `email.rs`, `http.rs`, `dispatch.rs` | shallow |
| 18 | partner-api-callbacks | onboarding Settings › APIs & Integrations; developers Onboarding API | 33 | Developers portal modules | shallow |
| | **Total** | | **169** | | |

### MCP

- **Duncit** derives one MCP tool per GraphQL Query or Mutation field
  (`srv:microservices/mcp/catalog/build.ts`, `naming.ts`).
  - A tool is named `<category>_<snake field>`; for example, `aisensyApiLogs` becomes
    `communications_aisensy_api_logs`.
  - Categories (`catalog/categories.ts`):
    - `envEntryTypeDefs: null`: there is **no MCP tool for environment credentials**, and secrets never reach MCP.
    - communications: mailAutomation, aisensy, aisensyLog, whatsappDelivery, whatsapp, msg91, slack, slackAlert,
      and crmCallConsole (Vobiz account and records)
    - ai: openAiUsage, openAiModel, and whatsappBot (Agents numbers)
    - tech: cloudflare
    - onboarding: onboardingIntegration
  - `catalog/risk.ts` puts these behind `mcp_confirm`:
    - `setOpenAiDefaultModel`, `setOpenAiModelEnabled`, `setOpenAiModelEffort`
    - `createSlackChannel`, `renameSlackChannel`, `inviteToSlackChannel`, `updateSlackMessage`
    - `updateSlackAlertRoutes`
    - every Slack channel change
  - Hand-written AiSensy tools (`srv:microservices/mcp/tools/aisensy/aisensy.ops.tools.ts`):
    - read: `aisensy_get_webhook_logs`, `aisensy_get_webhook_event`, `aisensy_get_webhook_health`,
      `aisensy_get_billing_logs`, `aisensy_get_wallet_balance`, `aisensy_run_diagnostics`
    - write (risk WRITE): `aisensy_replay_failed_webhook`, `aisensy_sync_message_status`,
      `aisensy_reconcile_delivery`
    - write with confirm: `aisensy_retry_failed_message`
    - `aisensy_capabilities` (catalog tools)
- **dashapp**:
  - The engine (`core/platform/engine/src/mcp.rs`) serves `list_organizations`, `describe_portal`, `list_records`,
    `get_record`, `create_record`, `update_record`, `delete_record` and `summary`.
  - It also serves extension tools from `Extension::mcp_tools` (`McpTool::read`, `write` and `raw`). The engine adds
    `org` and `reason` and writes `_mcp_audit`.
  - There is no confirm flag.
  - Every Integrations module is `writes: "extension"`, so generic writes refuse it.
  - Integrations declares **no** `mcp_tools` today.
- **Rule for dashapp tools here:**
  - Never return or accept a secret value through MCP, except `create_connection` / `update_connection`, which
    take secrets in and answer only `has_<field>`.
  - Billable or destructive tools (real sends and calls, delete, rotate, import) need a confirm flag that the
    engine does not have yet (see Shared building blocks).
  - Each group below lists the read and write tools it needs.

---

## 1. provider-catalogue: every provider Duncit connects, mapped to `providers.json` (shallow)

**Duncit sources**
- `srv:modules/platform/envEntry/env-registry.json` (4548 lines), the source of truth. It holds `$comment`, 12
  groups, 48 categories and `githubSecrets`.
- `srv:modules/platform/envEntry/envEntry.fields.ts` (294), `envEntry.model.ts` (category enum) and
  `envEntry.validation.ts` (159).
- UI readers: `tech:environment/workspace/useEnvSections.ts`, `EnvSectionHeader.tsx`, `env-entry/FieldInfo.tsx`.

**Registry shape**
- [ ] A category has:
  - a key, label and description
  - its group
  - `docUrl` ("Open {name} dashboard") and `apiDocsUrl` ("API documentation")
  - `envFallback` (PRODUCT_DOMAINS)
  - its fields
- [ ] A field has:
  - name, label, type and hint
  - `required` and `secret`
  - `envKey` (shown in the FieldInfo tooltip)
  - `validation` with `{type, min, max, required}`
  - `tab` (per-app tab)
  - the files that read it ("Read by")
- [ ] Field types: text, url, hostname, email, phone, number (min/max), bool, json, pem, list, fingerprints.
  dashapp `providers.json` has type, options, pattern and default only.
  - Add these validation kinds: hostname, E.164 phone, JSON object, PEM, comma list, SHA-256 fingerprints, and number
    min/max.
  - Add a per-field tab group.
  - Add an `apiDocs` link next to `docs`.
- [ ] Groups shown in the sidebar, in Duncit order:
  - MESSAGING: EMAIL, AISENSY, MSG91, TWILIO, VOBIZ, SLACK, TURN
  - IDENTITY: GOOGLE_OAUTH, APPLE_SIGNIN, TRUECALLER
  - AI: OPENAI, GEMINI, ANTHROPIC, SERVAM, WHISPER
  - MEDIA: IMAGEKIT, PEXELS, PIXABAY, JAMENDO, GOOGLE_MAPS, GOOGLE_DRIVE, REMOTION
  - MARKETING: SOCIAL_INSTAGRAM, SOCIAL_FACEBOOK, SOCIAL_THREADS, SOCIAL_YOUTUBE, SOCIAL_LINKEDIN, SOCIAL_X, SERPER,
    GOOGLE_ANALYTICS
  - COMMERCE: RAZORPAY, SHIPROCKET
  - RELEASES: GITHUB, GOOGLE_PLAY, APP_STORE_CONNECT, SONARQUBE
  - OBSERVABILITY: SIGNOZ
  - DOMAINS: PRODUCT_DOMAINS, GODADDY, CLOUDFLARE
  - INTEL: MONGODB, MCP_SERVER, GMAIL
  - WALLETS: APPLE_WALLET, GOOGLE_WALLET
  - KYC: SANDBOX_KYC, CASHFREE_KYC, SUREPASS_KYC
  - dashapp groups today: storage, stores, code, communications, maps, social, domains, analytics, ai.
  - Add these groups: identity (sign-in), media (stock and file), commerce (payments, shipping), observability and
    code quality, data connectors, and KYC.
- [ ] `githubSecrets` (MONGO_URI, STAGING_MONGO_URI, JWT_SECRET, … each with `whyNotTechPortal`) are deploy-time
  secrets the console cannot hold. dashapp equivalent: a read-only "Platform secrets" note in the Guide naming what
  lives in the deploy environment, not in Integrations.

**Category to dashapp provider map.** Each `- [ ]` is one category; "fields missing" lists Duncit fields with no
dashapp counterpart.

- [ ] EMAIL (SMTP) maps to `smtp`.
  - Duncit fields: host (hostname, hint "e.g. smtp.gmail.com"), port (number 1–65535, "465 (SSL) or 587 (TLS)"), user,
    password (required, secret), secure (bool "Use TLS"), from_address (email, allows `Name <addr>`), from_name,
    reply_to (email).
  - Fields missing: `reply_to`.
- [ ] AISENSY maps to `aisensy`. dashapp has api_key and campaign_name.
  - Fields missing:
    - `otp_campaign_name` (default `whatsapp_authentication`)
    - `base_url` (`https://backend.aisensy.com`)
    - `project_id` (24 hex characters, the id from the dashboard URL)
    - `project_api_key` (secret; Custom App password; reads campaigns and templates, never sends)
    - `project_api_base_url` (`https://apis.aisensy.com`)
    - `webhook_secret` (secret; blank keeps the webhook closed)
    - `wa_phone_number_id`, `wa_access_token` (secret; reads the Meta messaging limit) and `wa_graph_version` (v25.0)
  - More numbers per account: see group 13.
- [ ] MSG91 maps to `msg91-otp` (widget_id, authkey). Duncit hint: "Set the widget OTP length to 6". dashapp: no
  hint, and no report read (group 4).
- [ ] TWILIO maps to `twilio-voice` and `twilio-sms`. dashapp has account_sid, auth_token and from.
  - Fields missing:
    - `agent_phone_number` (E.164; "agent leg dialled for Call Through Portal; falls back to the logged-in user's
      profile phone")
    - `record_calls` (bool; unset counts as on; "Switch off where call recording is not legally permitted")
    - `live_transcription` (bool; unset counts as on)
    - `transcription_language` (BCP-47, default en-IN)
    - `recording_notice` (spoken before a recorded call)
- [ ] VOBIZ maps to `vobiz`. dashapp has auth_id, auth_token and from.
  - Fields missing:
    - `agent_phone_number`
    - `preferred` ("Use Vobiz for CRM calls"; unset counts as on)
    - `record_calls`, `live_transcription`, `transcription_language` (auto by default) and `recording_notice`
    - `currency` (INR or USD)
    - `ai_end_of_turn_ms` (200–3000, default 500) and `ai_max_call_minutes` (1–60, default 10)
    - `api_base_url` (`https://api.vobiz.ai`)
  - Account checks: see group 15.
- [ ] SLACK maps to `slack`. dashapp has bot_token and default_channel.
  - Fields missing: `signing_secret` (verifies inbound events) and `feedback_channel`, `finance_channel`,
    `legal_channel`. In dashapp, replace these with group 11 routing.
  - Dropped: the per-build channels (see Excluded).
- [ ] TURN (staff-call relay) is missing.
  - Fields: `urls` (list, `turn:` / `turns:`), `username`, `credential` (secret).
  - Needs a realtime/voice relay slot.
- [ ] GOOGLE_OAUTH (sign-in) is missing.
  - Fields: `client_id` (web), `client_secret` (secret, `GOCSPX-`), `android_client_id`, `ios_client_id`, and
    `android_package` / `ios_bundle_id` (used only by the test).
  - Needs an identity slot.
- [ ] APPLE_SIGNIN is missing.
  - Fields: `team_id`, `bundle_id`, `services_id`, `web_redirect_uri` (url), `key_id`, `private_key` (pem, secret,
    "Apple lets you download it only once").
- [ ] TRUECALLER is missing.
  - Fields: `android_client_id`, `app_key`, `ios_app_link` (url), `partner_name`, `region` (noneu | eu, blank is
    noneu).
- [ ] OPENAI maps to `openai` (adapter in `ai.rs`, not yet in `providers.json`).
  - Fields: `base_url` (optional, `https://api.openai.com/v1`), `model` ("Used until a default text model is chosen
    under Models"), `api_key` (secret).
- [ ] GEMINI maps to `gemini` (in `ai.rs`). Fields: `model` (default gemini-1.5-flash), `api_key`.
- [ ] ANTHROPIC maps to `anthropic` (in `ai.rs`). Fields: `api_key` (`sk-ant-`), `model` (default model; a Library
  prompt may name its own).
- [ ] SERVAM (Sarvam AI) is missing.
  - Fields: `api_key`, `base_url` (`https://api.sarvam.ai`), `tts_model` (bulbul:v2), `default_voice`,
    `realtime_stt_model` (saaras:v4), `realtime_tts_model` (bulbul:v3), `realtime_voice` (priya).
- [ ] WHISPER (self-hosted speech to text) is missing.
  - Fields:
    - `enabled`, `base_url` (`http://whisper:8000`), `internal_api_key` (secret; "Made automatically; replace it with
      Rotate key")
    - `model` (tiny … large-v3, turbo), `device` (cpu, cuda, auto), `compute_type`
    - `cpu_threads` (1–64), `max_concurrent_jobs` (1–8), `default_language`
    - `vad_enabled`, `word_timestamps`, `diarization_enabled`
    - `max_file_size_mb` (1–1024), `max_duration_minutes` (1–600), `request_timeout_seconds` (10–7200),
      `max_retries` (0–10), `max_queue_size` (1–1000), `temp_retention_hours` (1–168)
    - `external_fallback_enabled`, `fallback_provider` (SARVAM | OPENAI), `hf_token` (secret)
  - The feature screens are in `tech/security-flags-apps.md` groups 10–11. This catalogue entry is the connection.
- [ ] IMAGEKIT maps to `imagekit` (in `storage.rs`, not listed). Fields: `public_key`, `private_key` (secret),
  `url_endpoint` (url).
- [ ] PEXELS is missing (a media stock slot). Field: `api_key` (secret, 56 characters).
- [ ] PIXABAY is missing. Field: `api_key`.
- [ ] JAMENDO (music) is missing. Field: `client_id` (secret).
- [ ] GOOGLE_MAPS maps to `google-maps`. Duncit has one `maps_api_key`; dashapp splits it into browser_api_key,
  server_api_key and map_id. dashapp is equivalent or better.
- [ ] GOOGLE_DRIVE is missing. Field: `service_account_json` (json, secret; share folders with the `client_email`).
- [ ] REMOTION (render licence) is missing. Field: `license_key` (secret; "No entry at all is fine"). Only needed if
  Marketing ports a video studio.
- [ ] SOCIAL_INSTAGRAM maps to `instagram`. dashapp has client_id and client_secret.
  - Fields missing: `login_config_id` (Facebook Login for Business configuration), `graph_version` (default v23.0),
    `webhook_verify_token` (secret).
- [ ] SOCIAL_FACEBOOK maps to `facebook`. dashapp has client_id, client_secret and page_id.
  - Fields missing: `login_config_id`, `graph_version` and `webhook_verify_token`.
- [ ] SOCIAL_THREADS maps to `threads`. Field missing: `graph_version` (default v1.0).
- [ ] SOCIAL_YOUTUBE maps to `youtube`. Hint missing: enable the YouTube Data API v3 and the YouTube Analytics API,
  and add the `yt-analytics.readonly` scope.
- [ ] SOCIAL_LINKEDIN maps to `linkedin`, with `linkedin_version`. Duncit default is 202611, and the hint says a
  version retires after a year.
- [ ] SOCIAL_X maps to `x`. Hint missing: Web App (confidential client); posting uses API credits.
- [ ] SERPER (Google search) is missing. Field: `api_key` (40 hex). The test reads `/account` credits.
- [ ] GOOGLE_ANALYTICS maps to `google-analytics` (in `analytics.rs`). Field: `service_account_json` (json, secret;
  add `client_email` as Viewer on each GA4 property).
- [ ] RAZORPAY: today it is the Tech `payment-gateways` module (extension), not Integrations.
  - Fields: `key_id`, `key_secret` (secret), `webhook_secret` (secret), `x_account_number` (RazorpayX payouts).
  - Owner decision needed. Finance asks for a payout/refund adapter in Integrations
    (`finance/expenses-payroll-dashboards.md` line 706).
- [ ] SHIPROCKET is missing (shipping slot).
  - Fields: `email`, `password` (secret), `pickup_location`, `channel_id` (number ≥ 0), `webhook_secret` (secret),
    `token_ttl_hours` (1–240, default 240), `sandbox` (bool), `sandbox_email`, `sandbox_password` (secret),
    `sandbox_api_url` (https, ends in shiprocket.in).
  - Default test attempt cap is 5 (group 5).
- [ ] GITHUB maps to `github` (in `code.rs`, token only).
  - Fields missing: `owner`, `repo`, `webhook_secret` (secret).
  - Test missing: write permission and rate limit remaining.
- [ ] GOOGLE_PLAY maps to `google-play` (in `stores.rs`, service_account_json).
  - Fields missing: `package_name`, `reports_bucket` (`gs://pubsite_prod_rev_…`), `app_links_sha256`
    (fingerprints).
  - Generic: several apps under one account, each with its own package and optional key. Duncit's per-app tabs are
    excluded.
- [ ] APP_STORE_CONNECT maps to `app-store-connect` (in `stores.rs`).
  - Fields: `issuer_id` (UUID), `key_id` (10 characters), `private_key` (pem, secret), `bundle_id`.
  - Several apps under one account.
- [ ] SONARQUBE is missing (code quality slot). Fields: `host_url`, `token` (secret, `squ_`), `project_key`.
- [ ] SIGNOZ is missing (observability slot). Fields: `url`, `api_key` (secret, Viewer role).
- [ ] GODADDY maps to `godaddy` (in `domains.rs`: api_key, api_secret). Field missing: `domain` (hostname: the zone it
  manages).
- [ ] CLOUDFLARE maps to `cloudflare` (in `domains.rs`: api_token). Fields missing: `account_id`, `domain`. The test
  must check the token has Zone:Read, Zone:Edit and DNS:Edit.
- [ ] MONGODB (data connector) is missing. Fields: `uri` (secret), `database`.
- [ ] MCP_SERVER (data connector) is missing. Fields: `url`, `auth_token` (secret), `header_name` (default
  Authorization).
- [ ] GMAIL (read-only index connector) is partly there: dashapp `gmail` is a sending mailbox.
  - Fields missing: `refresh_token` (secret, gmail.readonly), `mailbox`.
- [ ] SANDBOX_KYC is missing (KYC slot). Fields: `api_key`, `api_secret` (secret), `test_mode` (bool;
  `test-api.sandbox.co.in` vs `api.sandbox.co.in`).
- [ ] CASHFREE_KYC is missing. Fields: `client_id`, `client_secret` (secret), `test_mode` (`sandbox.cashfree.com`
  vs `api.cashfree.com`).
- [ ] SUREPASS_KYC is missing. Fields: `api_token` (secret), `test_mode`, `api_url` (https).
- [ ] Every dashapp adapter that exists in code but not in `providers.json` gets its entry, with fields, setup steps
  and docs: ai, analytics, domains, storage, stores, code, chat (discord, telegram), email (postal, mailgun, brevo,
  postmark) and maps (maptiler, here, tomtom).

**Server behaviour**
- [ ] The registry is served to the web app (`GET /integrations/providers`; exists) and to MCP (`list_providers`).
- [ ] Unknown config keys are dropped on save; number and bool strings are coerced (Duncit `pairsToConfig`).

**MCP**
- Duncit: none (`envEntryTypeDefs: null`; `envCategories` is GraphQL only).
- dashapp needs: `list_providers` (read: id, name, group, slot, auth, fields without secrets, docs) and
  `describe_provider` (read: fields, validation and setup steps).

**dashapp today**: `I/providers.json`, `I/server/src/providers.rs` (registry parse and tests), adapters in
`I/server/src/*.rs`. Status **shallow**. Gaps:
- 17 categories have no provider: TURN, GOOGLE_OAUTH, APPLE_SIGNIN, TRUECALLER, SERVAM, WHISPER, PEXELS, PIXABAY,
  JAMENDO, GOOGLE_DRIVE, REMOTION, SERPER, SHIPROCKET, SONARQUBE, SIGNOZ, the KYC trio and the data connectors.
- About 40 coded adapters are not listed in `providers.json`.
- Field validation kinds and tabs are missing.
- Many providers are missing fields (listed above).

**Size**: 0 UI components. Server: registry JSON (4548 lines) plus `envEntry.fields.ts` and
`envEntry.validation.ts`.

---

## 2. credential-workspace: workspace shell, access gate, overview (shallow)

**Duncit routes**: tech `/` (EnvironmentPage), with `?section=<overview|CATEGORY|portal-mapping|settings>`.
Marketing and Communications mount the same gate (group 4).

**Duncit sources**
- `tech:environment/index.tsx`, `EnvironmentSwitch.tsx`
- `tech:environment/access-gate/index.tsx`, `env-access.form.tsx`, `env-access.types.tsx`, `useEnvAccess.ts`,
  `access-queries.ts`, `SecretWarning.tsx`
- `tech:environment/workspace/index.tsx`, `EnvSidebar.tsx`, `EnvSidebarGroup.tsx`, `EnvOverview.tsx`,
  `EnvSectionHeader.tsx`, `useEnvSections.ts`, `workspace-queries.ts`
- `srv:modules/platform/envEntry/envAccess.service.ts`, `envAccess.model.ts` (147)
- `srv:modules/platform/envEntry/envEntry.schema.ts` (envOverview, envCategories, envAccessStatus)
- `srv:modules/analytics/entity/envKeys.data`
- Strings: `i18n:tech.ts` `environment` block

**Screens**
- [ ] Page header "Environment Variables" with subtitle.
- [ ] EnvironmentSwitch: a chip for the current environment (STAGING / PRODUCTION) and a link to the other
  environment's console.
  - dashapp: show the organization and deployment, with a link to the staging or production console when both
    exist.
- [ ] Access gate card (shown before anything with secrets):
  - title "Verify to open Environment Variables"
  - subtitle saying the code is emailed to the root admin at a masked address (`ad***@domain`), and SecretWarning
  - "Send code", then a 6-digit code field (paste is cleaned to digits)
  - a "Resend in {s}s" countdown, then "Resend code"
  - "Verify and open"
  - Validation: the code is exactly 6 digits.
- [ ] Unlocked banner: success alert "Unlocked until {time} for your portals on this network. Lock now locks them
  all." with a **Lock now** button.
  - An auto re-lock timer fires at the expiry.
  - On lock, secret query fields are evicted from the client cache.
- [ ] SecretWarning banner on top of the content pane.
- [ ] Workspace layout:
  - a 250px sticky sidebar plus a content pane
  - each section inside an ErrorBoundary, so one failing section does not blank the page
- [ ] Sidebar:
  - search "Search keys" with a clear button
  - **Expand all** / **Collapse all**
  - an Overview link
  - one foldable group per registry group, with subtitle "{services} services · {total} keys"
  - each category link has:
    - a status icon: red when any key is failing, green when all pass, none when untested
    - subtitle "{total} keys · {tested} tested"
  - empty search: "Nothing matches “{query}”"
  - a Configuration group with **Portal Mapping** and **Settings**
- [ ] `?section=` drives the content. An unknown value falls back to overview.
- [ ] Overview: 7 stat cards:
  - Total keys, Active, Tested, Passing, Failing
  - Never tested, with hint "{percent}% of all keys"
  - Services ready, with hint "{ready} of {total} services have an active default"
- [ ] Overview panel "Needs attention":
  - clickable chips for each category with failing or untested keys (they open that section)
  - empty: "Every key has passed its latest test."
- [ ] Overview panel "Recent tests": the last 10 tests across all categories (`EnvTestHistoryList`).
- [ ] Section header:
  - title, group chip, and a counts chip (red when failing)
  - description
  - "Open {name} dashboard" (docUrl) and "API documentation" (apiDocsUrl) links
- [ ] OPENAI section has tabs Keys / Models (`?selectedtab_openai`); Models is group 8.

**Server behaviour**
- [ ] `requestEnvAccessCode`:
  - always mails the code to the root admin (purpose ENV_ACCESS, through the OTP service)
  - answers the masked email
  - if the mail is not delivered: SERVICE_UNAVAILABLE "Check the Email (SMTP) entry"
- [ ] `verifyEnvAccessCode` creates a grant:
  - keyed by the sha256 of the bearer token
  - shared across the same user's sessions from the same IP hash
  - TTL `ENV_ACCESS_TTL_MINUTES`, default 30, max 240
  - a Mongo TTL index on `expires_at`
- [ ] `lockEnvAccess` deletes every grant of the user. `envAccessStatus` answers locked or unlocked and the expiry.
- [ ] Every read and write of entries needs the grant (error code `ENV_LOCKED`), except `envCategories` (no secrets)
  and `envAccessStatus`.
- [ ] `envOverview` (Tech-only):
  - health of a key: UNTESTED / FAILING / PASSING
  - `isServing` = active and default
  - status of a key: DEFAULT / ACTIVE / INACTIVE
  - `services` = 48, and `services_ready` = categories with a serving entry
- [ ] dashapp: secrets are sealed and never returned, so the step-up gate protects these instead of reveals:
  editing secrets, live tests, exports with secrets, imports and deletes.
  - The gate's code goes to the organization owner's email through the org's default `email` connection, with a
    platform fallback.

**MCP**
- Duncit: none.
- dashapp needs:
  - `integrations_overview` (read): counts, needs attention and recent tests
  - `list_connections` (read)
  - `get_connection` (read; `has_<secret>` flags only)
- No MCP tool unlocks the gate. MCP writes are covered by the reason and audit instead.

**dashapp today**: `I/web/src/Connections.tsx` (category chips, rows, provider cards), `I/web/src/Guide.tsx`, and the
`overview` section with deliveries/tests KPIs (`I/portal.json`). Status **shallow**. Gaps:
- no step-up gate (engine and UI)
- no workspace sidebar with search, status icons and counts
- no key-health overview (total, active, tested, passing, failing, never tested, services ready)
- no Needs attention or Recent tests panels
- no section header with docs and API docs links
- no URL-synced section
- no per-section error boundary

**Size**: 15 components.

---

## 3. connection-entries: list, form, default, active, delete (shallow)

**Duncit routes**: tech `/?section=<CATEGORY>`. The same tab is mounted pinned in Marketing and Communications
(group 4).

**Duncit sources**
- `tech:environment/EnvVariablesTab.tsx`, `EnvEntriesTable.tsx`, `queries.ts`
- `tech:environment/env-entry/index.tsx`, `env-entry.form.tsx`, `env-entry.types.tsx`, `EnvConfigFields.tsx`,
  `ConfigField.tsx`, `FieldInfo.tsx`, `env-validation.ts`, `useEnvEntryMessages.ts`
- `srv:modules/platform/envEntry/envEntry.model.ts`, `envEntry.schema.ts` (470), `envEntry.resolver.ts` (330),
  `envEntry.service.ts` (501), `envEntry.validation.ts`

**Screens**
- [ ] Tab header: warning alert "Sensitive — an exported file holds the real keys…" with the Export / Import actions
  (group 6).
- [ ] Category tabs (`?selectedtab_category`) when the tab is not pinned to one category.
- [ ] Toolbar button "Add {label}".
- [ ] Table (`tableId` `tech-env-entries`):
  - columns:
    - Name, with the description under it
    - Status: a Default chip plus an Active or Off chip
    - Default (hidden by default)
    - Last tested: an icon with tooltip "Passed · {when}" or "Failed · {when}", or "Not tested yet"
    - Test result (hidden)
    - Assigned portals
    - Created (hidden)
    - Actions
  - default sort name ascending
  - search "Search name or description"
  - column chooser
  - empty: "No entries yet. Add one — you can add multiple and pick a default."
- [ ] Row actions:
  - **Test** (opens the test drawer, group 5)
  - **History** (dialog, last 50 tests)
  - **Edit**
  - **Set default** (star icon button with `aria-pressed`)
  - **Delete** (confirm "Delete entry")
- [ ] Form dialog:
  - title "New {label} entry" or "Edit {name}"
  - links "Where to find these? Open {label} dashboard" and API docs
  - fields:
    - Name: text, required, helper "A label to tell entries apart"
    - Description: multiline, optional
    - Default: switch
    - Active: switch, default on
  - a "{label} config" section with the registry fields. Shared fields come first, then one tab per `field.tab`
    (`?selectedtab_envapp`).
    - A tab with an error shows an error icon, and submit switches to the first failing tab.
  - field rendering (ConfigField):
    - bool: switch
    - secret: password field with an eye toggle
    - number: number input
    - otherwise: text
  - FieldInfo tooltip: the description, env key and "Read by" files
  - secret helper: "Leave blank to keep existing" when a value is stored, else "Required"
  - OPENAI `model` uses ModelSelect (kind CHAT, custom value allowed)
  - footer: **Test connection** (edit only), Cancel, Save
- [ ] Client validation mirrors the server (`env-validation.ts`):
  - url: http or https
  - hostname
  - email: allows `Name <addr>`
  - phone: E.164 `^\+[1-9]\d{6,14}$`
  - number: min and max
  - json: an object
  - pem: BEGIN and END lines
  - list: comma separated, no empty items
  - fingerprints: 32 colon-separated hex bytes, comma list
  - required on create per `validation.required`
  - Messages come from the `environment` bundle (envFieldUrl, …).
- [ ] Blank secrets are dropped before save (`toConfigPairs`).

**Server behaviour**
- [ ] Entry fields:
  - name, category, description
  - is_default, is_active
  - config, assigned_portals
  - last_used_at, last_tested_at, last_test_ok
  - test_attempts, test_window_started_at
  - created_at, updated_at
  - index {category, is_default}
- [ ] Operations: `envEntries(filter)`, `envEntriesTable(query)`, `envEntry(id)`, `createEnvEntry`, `updateEnvEntry`,
  `deleteEnvEntry`, `setDefaultEnvEntry`.
- [ ] Table allowlist: search on name and description; sort and filter on listed fields only; default sort category,
  then is_default descending, then name.
- [ ] `mergeConfig` never blanks a stored secret.
- [ ] The public projection returns non-secret values plus `secrets[{key: has_<name>, present}]`.
  - Duncit stores secrets in plain text. dashapp keeps sealing; do not copy that.
- [ ] Default rules:
  - The first entry of a category becomes its default.
  - Setting a default clears the others.
  - Deleting the default promotes the first active entry by name.
  - dashapp has the unique index, and its migration keeps the oldest; **promote on delete** is missing.
- [ ] Runtime resolution:
  - `resolveRuntime`: a named active entry, else the active default
  - `resolveForPortal`: group 7
  - A success stamps `last_used_at`.
- [ ] Permissions:
  - TECH_MANAGE = SUPER_ADMIN, TECH_MANAGER
  - category-confined manage: COMMUNICATIONS_MANAGER → MSG91; TESTS_MANAGER → SONARQUBE; MARKETING_MANAGER →
    SOCIAL_* + SERPER + ANTHROPIC
  - confined read: LOGS_READER → MSG91
  - dashapp has only `canManage`. Add a per-slot (or per-group) manage permission so a Marketing manager can manage
    social connections only.
- [ ] dashapp concurrency: `version` on update (exists). Keep it and show "changed by someone else, reload".

**MCP**
- Duncit: none.
- dashapp needs:
  - read: `list_connections` (filter by slot, provider, status, active, default), `get_connection`
  - write:
    - `create_connection` (provider, name, description, values, portals, isDefault, active; secrets in, never out)
    - `update_connection` (version required)
    - `delete_connection` (confirm)
    - `set_default_connection`
    - `set_connection_active`
    - `authorize_connection_url` (returns the consent URL for OAuth providers)

**dashapp today**:
- `I/web/src/Connections.tsx` (rows grouped under category chips), `I/web/src/ConnectDialog.tsx`, `I/web/src/api.ts`
- `I/server/src/routes.rs`: create, update, remove, set_default, set_active
- `I/server/src/store.rs`, `I/server/src/vault.rs`

Status **shallow**. Gaps:
- no description field
- no Active switch in the UI (route exists, `api.ts` lacks it)
- no table: columns, search, sort, hidden columns, Last tested column
- no History dialog
- no field tabs or FieldInfo tooltip
- no client validation kinds (group 1)
- no promote-default-on-delete
- no category-confined permissions
- Edit cannot run Test from inside the form

**Size**: 11 components.

---

## 4. embedded-settings: provider settings shown inside other consoles (missing)

**Duncit routes**
- mkt `/settings/integrations?selectedtab=<category>`
- comms `/calls/settings?selectedtab=<vobiz|twilio>`
- comms `/msg91-otp/settings`, and the not-configured frame on `/msg91-otp/*`

**Duncit sources**
- `mkt:settings-page/IntegrationsPage.tsx` (54), `integrations-tabs.ts` (81), `CopyUrlCard.tsx` (74),
  `RedirectUrlCard.tsx`, `WebhookUrlCard.tsx`, `queries.ts`
- `comms:calls/settings/index.tsx`
- `comms:msg91-otp/settings/index.tsx`, `comms:msg91-otp/Msg91PageFrame.tsx`
- Strings: `i18n:marketing.ts` `integrations` block (lines 787–815)
- `srv:modules/platform/msg91/msg91.schema.ts` (`msg91Configured`)
- `srv:modules/crm/marketing/social/*` (`socialRedirectUri`, `socialWebhookUrl`)

**Screens**
- [ ] Marketing › Settings › Integrations:
  - header and subtitle
  - scrollable tabs, one per category, in this order:
    - Instagram (SOCIAL_INSTAGRAM)
    - Meta (SOCIAL_FACEBOOK; one Meta grant brings a Page and its Instagram account)
    - Threads, YouTube, LinkedIn, X
    - Serper, Anthropic
  - the selected tab lives in `?selectedtab`, with a default tab
- [ ] Per-tab hint text, for example:
  - LinkedIn: "A LinkedIn app with the Community Management API product: reads and posts as company Pages."
  - X: "An X developer app with OAuth 2.0 and read and write access. Publishing needs a paid API tier."
  - Serper: "Google results for research and lead discovery through serper.dev. The free credit is a one-off
    allowance, not monthly."
  - Social tabs add the "multiple apps" note: each network is its own app, set up, tested and rotated on its own.
- [ ] The access gate wraps the editor (group 2).
- [ ] RedirectUrlCard (every social tab):
  - the one OAuth redirect URL all networks register (the signed state says which network answers)
  - a read-only field with a **Copy** button that shows "Copied"
  - an error alert when the address cannot be read
  - the field stays selectable when the clipboard is refused
- [ ] WebhookUrlCard (Instagram and Meta tabs): the callback URL Meta delivers DMs and comments to. It is pasted in
  Meta for Developers › Webhooks with the entry's verify token.
- [ ] The pinned entries tab for the category (group 3).
- [ ] Communications › Calls › Carrier Settings:
  - title "Carrier Settings"
  - tabs Vobiz and Twilio (`?selectedtab`)
  - each tab mounts the gate plus the pinned entries tab for VOBIZ or TWILIO, keyed per tab so state does not leak
    between them
- [ ] Communications › MSG91 › Settings: the gate plus the pinned MSG91 tab.
- [ ] `Msg91PageFrame`: when `msg91Configured` is false, the analytics and logs pages show a not-configured alert with
  a link to Settings.

**Server behaviour**
- [ ] Category-confined permissions let the owning console's manager reach only these categories (group 3).
- [ ] `socialRedirectUri` and `socialWebhookUrl` are derived from the server's public base URL.
- [ ] `msg91Configured` is true when the active default MSG91 entry has the widget id and auth key.

**MCP**
- Duncit: `communications_msg91_configured` (derived).
- dashapp needs:
  - `connection_status` (read: per slot, configured / working / needs authorization / default name), for any portal
    and agent
  - `get_callback_urls` (read: OAuth redirect URI and webhook URLs per provider)

**dashapp approach**: micro-frontends stay separate, so other portals do not embed Integrations components.

- [ ] Each portal's settings page shows a **connection status card** fed by a public per-org status read from
  Integrations:
  - slot, provider, default name, status, last test
  - a deep link `integrations/?slot=<slot>&provider=<id>` that opens the right connect dialog
- [ ] Integrations accepts that deep link and opens the provider's dialog.
- [ ] The webhook URL and verify token are shown in the connect dialog of providers that receive webhooks (group 14).
- [ ] Per-slot delegated manage permission (group 3) so a Marketing manager can finish the setup in Integrations.

**dashapp today**: none. `ConnectDialog.tsx` shows the redirect URI (from `redirectPath`) inside Integrations only.
Status **missing**. Gaps:
- no status read for other portals
- no deep link that opens the dialog
- no webhook URL or verify token display
- no per-portal "not configured" banner

**Size**: 9 components.

---

## 5. connection-tests: live tests, history, attempt limits (shallow)

**Duncit routes**: tech `/` › row **Test** (right drawer) and **History** (dialog); `?section=settings` (attempt
limits).

**Duncit sources**
- `tech:environment/test-panels/index.tsx`, `ConnectionTestPanel.tsx`, `CallTestPanel.tsx`, `EmailTestPanel.tsx`,
  `AiTestPanel.tsx`, `ImagekitTestPanel.tsx`, `PexelsTestPanel.tsx`, `GoogleMapsTest.tsx`, `GoogleOAuthTab.tsx`,
  `GoogleOAuthTest.tsx`, `ResultAlert.tsx`, `TestAttempts.tsx`, `useEnvTestMutation.ts`
- `tech:environment/test-panels/msg91/index.tsx`, `Msg91StepForm.tsx`, `msg91-test.types.tsx`
- `tech:environment/workspace/EnvTestHistoryDialog.tsx`, `EnvTestHistoryList.tsx`
- `tech:environment/attempt-settings/index.tsx`, `attempt-settings.form.tsx`, `attempt-settings.types.tsx`
- `srv:modules/platform/envEntry/envEntry.tests.ts` (499), `envEntry.connection.ts` (1014), `googleOAuth.probe.ts`
  (123)
- `srv:modules/platform/envEntry/envAttempt.service.ts`, `envAttempt.model.ts` (179)
- `srv:modules/platform/envEntry/envTestLog.service.ts`, `envTestLog.model.ts` (140)
- `srv:modules/crm/call/vobiz/vobiz.probe.ts`

**Screens**
- [ ] Test drawer (right, 440px):
  - header "Test {name}" and the category
  - info "This test is running using config: {name} (default). Keys are read from the saved config"
  - the TestAttempts alert
  - then the panel for the category
- [ ] Panel per category:
  - EMAIL: email panel
  - IMAGEKIT: upload panel
  - PEXELS: search panel
  - GOOGLE_MAPS: live map
  - GOOGLE_OAUTH: sign-in probe
  - TWILIO: call panel
  - VOBIZ: Connection (balance) plus the call panel
  - OPENAI and GEMINI: AI panel
  - MSG91: 4-step panel
  - ConnectionTestPanel: SLACK, SHIPROCKET, RAZORPAY, AISENSY, GITHUB, GOOGLE_PLAY, SONARQUBE, SIGNOZ, SOCIAL_*,
    SERPER, ANTHROPIC, WHISPER
  - ConnectionTestPanel with a hint text: APPLE_SIGNIN, TRUECALLER, APP_STORE_CONNECT, GODADDY, CLOUDFLARE,
    GOOGLE_DRIVE, GOOGLE_ANALYTICS
- [ ] ConnectionTestPanel:
  - a "what this test does" text per category
  - AiSensy only: warning "sends a real WhatsApp message and is billed", and an optional number field (blank uses the
    tester's profile phone)
  - a **Test connection** button
  - ResultAlert: success or error, the message, and a details list
- [ ] CallTestPanel:
  - number: E.164, required
  - extension: optional, 1–6 digits
  - confirm dialog "Place a real call?" with body "This will place an actual billable phone call to {target} via
    {name}"
  - **Place test call**
- [ ] EmailTestPanel: recipient (email, required), **Send test email**.
- [ ] AiTestPanel: a prompt (default "Say hello in one short sentence."), **Create {OpenAI|Gemini} chat**, and the reply
  shown.
- [ ] ImagekitTestPanel: choose an image, **Upload & get path**, then the URL and a preview.
- [ ] PexelsTestPanel: query (default "nature"), **Load**, a 3-column grid of 6 photos.
- [ ] GoogleMapsTest: loads the Maps JS with the saved key, centred on India at zoom 4. dashapp `MapPreview.tsx`
  covers this.
- [ ] Google OAuth probe:
  - runs the authorize step (PKCE) for each client: web, Android (package) and iOS (bundle)
  - reads where Google redirects: its sign-in page means OK; an `authError` of `invalid_client` or `invalid_request`
    names the problem
  - nobody signs in and no code is issued
  - info when a client id is not set
- [ ] MSG91 four steps:
  - SEND_OTP: country code plus number
  - RETRY_OTP: req_id, and channel: widget default / 11 SMS / 4 voice / 3 email / 12 WhatsApp
  - VERIFY_OTP: req_id and code (`^\d{4,9}$`)
  - VERIFY_ACCESS_TOKEN
  - a warning about code length
- [ ] TestAttempts alert:
  - "Max attempts: {max} per {hours} hours · Test requests used: {used} · Left: {left}.", or the unlimited text
  - "No attempts are left…" when none are left
  - "The count starts again at {when}."
- [ ] History dialog:
  - the last 50 tests of the entry
  - each row: time, kind, result, message, and who tested
- [ ] Attempt settings (Configuration › Settings):
  - `window_hours`: number 1–720
  - per-category `max_attempts`: number 0–1000, where 0 means unlimited
  - "Last updated {at}"
  - title, subtitle and info strings `attemptsTitle`, `attemptsSubtitle`, `attemptsInfo`

**Server behaviour**
- [ ] Quick test `testEnvEntry` (kind QUICK): the `ENV_PROBES` per category. EMAIL only checks that host is set.
- [ ] `testEnvConnection(id, input{to})` (kind CONNECTION):
  - `CONNECTION_CHECKS` for 27 categories, each with a 12s timeout
  - never puts a credential in the message or details
  - answers `{ok, message, details[]}`
  - `transportFailure` tells a timeout apart from a fetch failure
- [ ] Checks to port, by provider:
  - Slack: `auth.test` plus missing-scope detection from `x-oauth-scopes`
  - Razorpay: GET `payments?count=1`; reports live or test mode
  - AiSensy: offline JWT-expiry check, then a real send to the destination, recorded in the WhatsApp log
  - GitHub: `repos/{slug}`, rate limit remaining, write permission
  - Google Drive / Analytics / Play: Play opens and discards an edit and reports the bucket
  - MSG91: widget analytics read
  - Apple Sign In: a bogus code
  - Truecaller
  - App Store Connect
  - SonarQube: quality gate
  - GoDaddy: domain and records
  - Cloudflare: verify token, then the zone
  - Whisper: `/health` ready
  - Anthropic: `/v1/models`, and the default model is listed
  - Serper: `/account` credits
  - Vobiz: balance (`vobiz.probe`)
  - SigNoz
  - social apps: `probeSocialApp`
- [ ] Rich tests, each a kind:
  - `testEnvEmail` (EMAIL): its own SMTP transport (port 465 means TLS); subject "Duncit Tech — SMTP test email";
    logged to the email log with source TEST
  - `testEnvImagekitUpload` (IMAGEKIT_UPLOAD): uploads to `/tech-tests`
  - `testEnvPexels` (PEXELS): 6 photos
  - `testEnvTwilioCall` (TWILIO_CALL): TwiML `<Say>`
  - `testEnvVobizCall` (VOBIZ_CALL)
  - `testEnvOpenai` (OPENAI): the CHAT default model, `max_tokens` 64
  - `testEnvGemini` (GEMINI): default gemini-1.5-flash
  - `testEnvMsg91` (MSG91_SEND): the four steps
- [ ] Every test spends one attempt (an atomic spend that resets an expired window). Over the cap the answer is
  "Test limit reached: … Nothing was sent…".
- [ ] `testDestination` falls back to the tester's profile phone.
- [ ] `recordTest`:
  - stamps `last_tested_at` and `last_test_ok` on the entry
  - appends a log line (message capped at 500 characters, 180-day TTL)
  - `envTestHistory(entryId, category, limit)`: default 20, max 100, tester names joined
- [ ] A successful test stamps `last_used_at`.
- [ ] Attempt settings: one doc keyed `env_attempts`; window default 24h; defaults SHIPROCKET 5, else unlimited.
  `envTestAttempts(id)` and `envAttemptSettings` are reads.
- [ ] Permissions: the rich tests are Tech-only, except MSG91 and connection tests, which follow the category's
  confined manage.

**MCP**
- Duncit: none (envEntry is kept out).
- dashapp needs:
  - `test_connection` (write; reason; spends an attempt)
  - `send_test` (write; **confirm** when billable: call, WhatsApp, SMS, email)
  - `list_connection_tests` (read: connection, kind, result, from/to)
  - `get_test_limits` (read)
  - `update_test_limits` (write)

**dashapp today**:
- `I/server/src/routes.rs` `test`, `send_test` and `upload`
- adapters' `test` functions
- `I/server/src/mock_tests.rs`
- the `tests` module and `GET /o/{org}/tests`
- `I/web/src/SendTestDialog.tsx`: voice (agent and customer phones), chat (channel, message), OTP (to), social (text,
  image URL, link; YouTube title and video URL), email (to, subject, body), template and variables
- `MapPreview.tsx`

Status **shallow**. Gaps:
- no attempt window or caps
- no billable-send confirmation dialog
- no call extension field
- no details list in the result
- no per-connection History dialog
- no test drawer with a "what this test does" text
- no AI prompt test UI
- no OAuth client probe without sign-in
- no MSG91 retry, verify and verify-token steps
- `tests` has no `kind` or `details` and no 180-day TTL
- no quick (offline) check separate from the live check
- the 27 connection checks are only partly matched by the dashapp adapters; port each check listed above

**Size**: 21 components.

---

## 6. import-export: move connections between orgs or environments (shallow)

**Duncit routes**: tech `/` › the Export and Import actions on the entries tab.

**Duncit sources**: `tech:environment/EnvImportExport.tsx`, `tech:environment/env-io.ts`,
`srv:modules/platform/envEntry/envEntry.service.ts` (import), `envEntry.schema.ts` (`importEnvEntries`).

**Screens**
- [ ] Export menu "{label} only" or "All categories".
  - Confirm dialog: the file holds the real keys.
  - Download `duncit-env-{scope}-{YYYY-MM-DD}.json`.
  - When there is nothing to export: "There is nothing to export yet."
- [ ] Import from a file:
  - Parse errors:
    - invalid JSON
    - no entries list
    - an entry without name or category
    - empty
  - Confirm dialog lists every "category · name" with the wording that existing ones are OVERWRITTEN.
  - Result toast "{created} added, {updated} updated, {skipped} skipped".
  - The client cache is reset afterwards.

**Server behaviour**
- [ ] File shape: `{ duncit_env_export: 1, exported_at, entries[{name, category, description, is_default, is_active,
  assigned_portals, config}] }`.
- [ ] Import (Tech-only):
  - matches on category and name
  - runs sequentially
  - skips with a reason
- [ ] dashapp keeps its stronger format (`transfer.rs`):
  - one, several or all connections
  - with a passphrase (at least 10 characters), secrets are sealed (PBKDF2-HMAC-SHA256, 600k iterations, AES-256-GCM)
  - without one, the file holds settings only and imported connections ask for their secrets again

**MCP**: none, in Duncit or dashapp. Exports carry secrets, and an import replaces credentials. Keep both UI-only
behind the step-up gate.

**dashapp today**: `I/server/src/transfer.rs` (392) and the routes `POST /o/{org}/connections/export|import`. Status
**shallow**. Gaps (all web):
- an Export menu: this slot / all / selected rows
- a passphrase dialog with strength and confirm, and the "without passphrase, secrets stay behind" choice
- an import file picker, a preview list with the overwrite wording and match rule (provider + name), and a result
  summary with skip reasons
- the empty-export message
- the step-up gate

**Size**: 2 components.

---

## 7. portal-assignment: which portal uses which connection (shallow)

**Duncit routes**: tech `/?section=portal-mapping`.

**Duncit sources**: `tech:environment/PortalMappingTab.tsx`, `PortalEnvDrawer.tsx`,
`portal-mapping/PortalMappingTable.tsx`, `portal-mapping/PortalInfoDialog.tsx`, `portal-env-queries.ts`;
`srv:modules/platform/envEntry/envEntry.service.ts` (`setPortalAssignments`, `resolveForPortal`).

**Screens**
- [ ] Table (`tableId` `tech-portal-mapping`):
  - columns:
    - Portal: name and key
    - Type: enum PORTAL / WEBSITE / APP
    - Assigned configs: a count chip, not sortable
    - Actions
  - search "Search portals by name or key…"
  - data from the portal list joined client-side with entries
- [ ] Row action **Info** (disabled when 0 assigned): a dialog listing the portal's entries grouped by category, with
  Default and Active chips.
- [ ] Row action **Assign**: a right drawer (420px):
  - search
  - a checkbox list grouped by category
  - **Save**
  - toast "Saved N entries for {portal}"

**Server behaviour**
- [ ] `setPortalEnvEntries(portalKey, ids)` ($addToSet / $pull) and `envEntriesForPortal(portalKey)`.
- [ ] `resolveForPortal`: an active entry assigned to the portal wins, else the category default.

**MCP**
- Duncit: none.
- dashapp needs:
  - `list_portal_connections` (read: portal → connections per slot)
  - `set_portal_connections` (write: portal, connection ids)

**dashapp today**:
- `ConnectDialog.tsx` has a "Portals that may use it" checkbox list (empty means every portal)
- `I/server/src/dispatch.rs` `pick()` uses **only** the slot default, and refuses it when it is not shared with the
  requesting portal

Status **shallow**. Gaps:
- no portal-centric view (table, info dialog, assign drawer)
- no per-portal override: a portal-assigned active connection should beat the slot default, like Duncit's
  `resolveForPortal`
- a request cannot name a specific connection
- no assigned-portals column in the connections list

**Size**: 5 components.

---

## 8. ai-model-catalogue: model sync, defaults per kind, efforts, cost limits (missing)

**Duncit routes**: tech `/?section=OPENAI&selectedtab_openai=models` (`?modelkind=` tabs). Ask Duncit and other AI
features pick from it (excluded).

**Duncit sources**
- `tech:environment/OpenAiSection.tsx`
- `tech:environment/openai-models/index.tsx`, `SyncBar.tsx`, `DefaultsCard.tsx`, `ModelsTable.tsx`, `cells.tsx`,
  `kinds.ts`, `queries.ts`, `useModelActions.ts`
- `tech:environment/openai-models/cost-limits/index.tsx`, `cost-limits.form.tsx`, `cost-limits.types.tsx`
- `srv:modules/ai/openaiModels/`: classify, model, pins, pricing, resolve, resolver, schema, service, sources, sync,
  types

**Screens**
- [ ] SyncBar:
  - "{enabled} of {total}"
  - when the models and the prices were last read
  - a **Fetch now** button
  - warnings: OpenAI not configured, sync failed (`sync_error`), and per-source failures (`source_errors`)
- [ ] DefaultsCard:
  - one ModelSelect per kind: CHAT, VISION, REASONING, EMBEDDING, TRANSCRIPTION, SPEECH
  - a "runs on" warning when the default resolves to another model
  - IMAGE and OTHER have no default
- [ ] ModelsTable (`tableId` `tech-openai-models`):
  - kind tabs (`?modelkind`): ALL plus CHAT, VISION, REASONING, EMBEDDING, TRANSCRIPTION, SPEECH, IMAGE, OTHER
  - columns:
    - model, with "default for" chips
    - enabled: a switch, locked for a default
    - effort: a select with none, minimal, low, medium, high, xhigh, max
    - input price and output price: warning colour when high cost
    - warnings
    - use (hidden), context (hidden), shutdown (hidden)
    - released
    - price source (hidden)
    - changed by (hidden)
  - default sort enabled descending
- [ ] CostLimitsCard (form):
  - `high_input_per_1m`: price 0.01–10000
  - `high_output_per_1m`: price 0.01–10000
  - `shutdown_warn_days`: 1–365
- [ ] Warning chips by code: HIGH_COST, HIGH_EFFORT, SHUTDOWN_SOON, SHUT_DOWN, NOT_AVAILABLE, UNPRICED, PREVIEW.

**Server behaviour**
- [ ] Model fields:
  - id, kinds, enabled, available
  - reasoning, efforts, effort, default_effort
  - default_for, pinned_in, times_default
  - input / output / cached_input per 1M, per_minute, per_1m_chars
  - price_source (OPENAI / FEED), high_cost
  - context_tokens, max_output_tokens
  - shutdown_date, successor, released_at
  - warnings, updated_by_name
- [ ] Catalogue fields:
  - configured, total, enabled
  - defaults [{kind, model, runs_on, details}]
  - the three limits
  - synced_at, price_synced_at
  - sync_error, source_errors
- [ ] Queries: `openAiModelCatalog` (re-syncs when older than 1 hour), `openAiModelsTable`, `openAiModelOptions(kind)`.
- [ ] Mutations and their rules:
  - `syncOpenAiModels`
  - `setOpenAiModelEnabled`: a default cannot be switched off; a closed or unlisted model cannot be switched on
  - `setOpenAiModelEffort`
  - `setOpenAiDefaultModel`: also switches the model on
  - `updateOpenAiModelLimits`
- [ ] Sync runs from the button, on page open when stale (1 hour), and as a 12-hour job. Sources:
  - OpenAI `/models` with the key
  - the OpenAI pricing page markdown (`https://developers.openai.com/api/docs/pricing.md`; needs at least 5 priced
    models to count)
  - the LiteLLM price feed (`model_prices_and_context_window.json`)
  - OpenRouter `/api/v1/models` for effort levels
- [ ] The first sync picks a default per kind (the seed or its successor) and switches on the models in use.
  `refreshRateCard` puts live prices on the rate card (group 9).
- [ ] Permissions: manage is SUPER_ADMIN and TECH_MANAGER. Picking a default also allows AI_MANAGER, INTEL_MANAGER
  and CRM_MANAGER.
- [ ] dashapp generalisation: one catalogue per AI connection (openai, anthropic, gemini, mistral, groq, deepseek,
  xai, perplexity, openrouter), using each provider's list-models API where it has one. Defaults per kind are per
  organization.

**MCP**
- Duncit (category ai, derived): `openAiModelCatalog`, `openAiModelsTable`, `openAiModelOptions`, `syncOpenAiModels`,
  `setOpenAiModelEnabled` (confirm), `setOpenAiModelEffort` (confirm), `setOpenAiDefaultModel` (confirm),
  `updateOpenAiModelLimits`.
- dashapp needs:
  - read: `list_models` (connection, kind, enabled), `get_model_defaults`
  - write: `sync_models`, `set_model_enabled`, `set_model_effort`, `set_default_model` (confirm),
    `update_model_limits`

**dashapp today**: `I/server/src/ai.rs` proves the key and, where the provider lists models, that the model exists.
There is no catalogue, no defaults per kind and no sync job. Status **missing**. Gaps: everything above. It also needs
the engine job runner and a URL-synced tab bar.

**Size**: 13 components.

---

## 9. ai-usage-cost: provider spend dashboard, call log, rate card (shallow)

**Duncit routes**: ai `/openai` (dashboard), ai `/openai/logs`.

**Duncit sources**
- `ai:openai-dashboard/index.tsx` (98), `queries.ts` (132), `widgets.tsx` (157), `SpendBars.tsx` (72),
  `TaskSpendTable.tsx` (147), `RateCardList.tsx` (84), `RateCardDialog.tsx` (122)
- `ai:openai-logs/index.tsx` (73), `OpenAiLogsTable.tsx` (192), `OpenAiLogDrawer.tsx` (133), `queries.ts` (127)
- `srv:modules/ai/openaiUsage/` (model 193, service 436, tasks 632)
- Strings: `i18n:ai.ts` (dashboard, taskSpend, rateCard, openAiLogs)

**Ownership**: the AI portal keeps these screens (dashapp `portals/ai` has `usage` and `rate-cards`). Integrations
owes it two things: a usage event for every provider call made through an AI connection, and live prices from the
catalogue (group 8). The checklist is kept here because the scope names it. Tick a line only when both sides exist.

**Screens**
- [ ] Dashboard:
  - range select: Last 24h / 7 / 30 / 90 days, default 7
  - a warning alert listing unpriced models
- [ ] KPI cards:
  - SPEND: `total_cost_usd`, hint "{all_time} all time"
  - CALLS: hint "{ms} ms average"
  - TOKENS: hint "in · out"
  - NO ANSWER: failed + skipped, hint "{failed} failed · {skipped} not configured"
- [ ] Widgets:
  - "Cost per task" (TaskSpendTable)
  - "By area" (SpendBars by module)
  - "By model"
  - "Model rates" (RateCardList)
  - "Daily spend"
- [ ] TaskSpendTable:
  - columns: Task (label and mono key), Area, Calls, Failed (chip), Tokens, Avg time, Cost
  - default sort cost descending
  - search "Search task or area"
- [ ] SpendBars: bars scaled by cost, with the caption "N calls · tokens".
- [ ] RateCardList:
  - "Add a model"
  - a source chip: "Live price" (LIVE) or "Typed here" (MANUAL); nothing for SEED
  - an edit icon per row
- [ ] RateCardDialog:
  - model: required, at most 80 characters, disabled when editing, hint "Exactly as OpenAI names it, e.g.
    gpt-4o-mini"
  - `input_per_1m`: number ≥ 0
  - `output_per_1m`: number ≥ 0
  - saving affects future calls only
- [ ] Logs table (`tableId` `ai-openai-logs`):
  - columns:
    - When
    - Status (SUCCESS / FAILED / SKIPPED)
    - Task, Area, Model
    - Person (not sortable or filterable)
    - App, Device
    - Tokens, Cost, Took
    - Reason
  - default sort When descending
  - search
- [ ] Log drawer (560px):
  - a status chip
  - a field list: Task "{label} ({key})", …
  - "Prompt sent" and "Answer returned" text blocks

**Server behaviour**
- [ ] Usage row:
  - status SUCCESS / FAILED / SKIPPED (SKIPPED means not configured)
  - cost frozen at write time
  - `priced: false` when the model has no rate
  - 180-day retention TTL
- [ ] Rate source SEED / LIVE / MANUAL. `applyLiveRates` never overwrites MANUAL.
- [ ] Queries: `openAiUsageDashboard(range_days)`, `openAiUsageLogsTable`, `openAiUsageLog`. Mutation:
  `upsertOpenAiModelPrice`.
- [ ] Roles: read is SUPER_ADMIN and AI_MANAGER (logs also LOGS_READER); write is SUPER_ADMIN and AI_MANAGER.
- [ ] Integrations side:
  - every AI adapter call emits `integrations.ai.called` with org, portal, connection, provider, model, task, tokens
    in and out, duration, status and error
  - the AI portal prices it from its rate card

**MCP**
- Duncit (ai, derived): `openAiUsageDashboard`, `openAiUsageLogsTable`, `openAiUsageLog`, `upsertOpenAiModelPrice`.
- dashapp needs (AI portal): `usage_dashboard` (read), `list_usage` (read), `get_usage` (read), and
  `upsert_rate_card` (write). Integrations needs `get_model_prices` (read, from the catalogue).

**dashapp today**: `core/platform/portals/ai` has `usage` (extension), `rate-cards`, `limits` and
`monitoring-settings` modules and `stats.rs`. Integrations `ai.rs` emits no usage event. Status **shallow**. Gaps:
- the Integrations usage event
- live price feed into rate cards
- unpriced-model warning
- cost frozen at write
- range KPIs with hints
- per-task, area and model breakdowns
- logs drawer with prompt and answer previews

**Size**: 11 components.

---

## 10. slack-workspace: Slack connection, bot permissions, channel reach (shallow)

**Duncit routes**: comms `/slack` (Workspace). The connection side only; the chat client is excluded.

**Duncit sources**
- `comms:slack/SlackSettingsPage.tsx` (128), `SlackPermissionsButton.tsx` (168), `ChannelList.tsx` (138),
  `JoinChannelNotice.tsx`, `queries.ts`
- `pkg:slack/src/message.ts` (SDL: `SLACK_CONFIGURED_SDL`, `SLACK_CHANNELS_SDL`, `SLACK_PERMISSIONS_SDL`,
  `JOIN_SLACK_CHANNEL_SDL`), `pkg:slack/src/types.ts`, `blocks.ts`
- `srv:modules/platform/slack/slack.gateway.ts` (605), `slack.service.ts` (274), `slack.schema.ts` (218),
  `slack.resolver.ts`, `slack.admin.gateway.ts`, `slack.admin.service.ts`
- Strings: `i18n:shell.ts` `slack` block

**Screens**
- [ ] Not configured: a warning "Add a Slack bot token in Environment Variables → Slack to connect a workspace."
  dashapp: link to the Slack connect dialog.
- [ ] Header "Slack", subtitle "Read a channel and reply to it, without leaving the portal.", and a **Bot
  permissions** info button.
- [ ] Bot permissions popover (380px), fetched only when opened:
  - "Connected to the {team} workspace."
  - an error alert with Slack's own error
  - when Slack did not report scopes: "Slack did not report this token’s scopes, so none of them can be confirmed
    here. The token may still be working normally."
  - one row per scope:
    - icon: granted (check), missing (cross) or unknown (help), each with an accessible title
    - the scope in monospace
    - an "Optional" chip
    - its purpose
  - how-to text "Scopes are fixed when the app is installed. Add one under OAuth & Permissions → Bot Token Scopes,
    then reinstall the app and paste the new xoxb- token…"
  - links "Open Slack apps" and "What these scopes mean"
- [ ] Channel list:
  - search "Search channels" ("No channel matches that search.")
  - a "Not joined" marker
  - a private chip
  - "{id} · {members} members"
  - a copy channel ID action ("Channel ID copied.")
  - empty: "No channels the bot can see yet — invite it to a channel."
- [ ] Join notice ("The bot is not in this channel"):
  - public channel: "Add the bot" (`joinSlackChannel`)
  - private channel: explains that someone inside must run `/invite @your-bot`
- [ ] Errors render the server's message verbatim, which names the Slack error and the missing scope.
  `extensions.slack_error` carries the Slack code, for example `not_in_channel`.

**Server behaviour**
- [ ] Method → scope map (`slack.gateway.ts`):
  - conversations.list / conversations.info / conversations.members → channels:read, groups:read
  - team.info → team:read
  - chat.postMessage → chat:write
  - conversations.history → channels:history, groups:history
  - users.list → users:read
  - conversations.join → channels:join
  - files.getUploadURLExternal / files.completeUploadExternal / files.delete → files:write
  - conversations.create / rename / setTopic / setPurpose / archive / invite / kick → channels:manage, groups:write
  - users.lookupByEmail → users:read.email
- [ ] `slackPermissions` answers configured, team, `scopes[{scope, granted, required, purpose}]`, scopes_known, error,
  app_url and docs_url.
- [ ] `slackConfigured` and `slackChannels`. `joinSlackChannel` refuses private channels before calling Slack.
- [ ] dashapp test: `auth.test` plus the missing-scope check (group 5); the signing secret for inbound events
  (group 14).

**MCP**
- Duncit (communications, derived): `slackConfigured`, `slackChannels`, `slackPermissions`, `joinSlackChannel`,
  `slackChannelInfo`, `slackUsers`. Channel admin tools are in the Communications part.
- dashapp needs:
  - read: `slack_permissions`, `list_chat_channels` (connection; works for Slack, Discord, Telegram where possible)
  - write: `join_chat_channel`

**dashapp today**: the `slack` provider (`bot_token`, `default_channel`); `SendTestDialog` posts to a channel; the
Communications `slack-channels` and `slack-messages` modules. Status **shallow**. Gaps:
- scope check and permissions popover
- team name on the connection
- channel list read from the connection
- join-channel fix
- error code passthrough
- signing secret

**Size**: 5 components.

---

## 11. alert-routing: which channel each event posts to (missing)

**Duncit routes**: a Slack alerts card in Support, Finance and Onboarding settings. The Slack alert logs are excluded
(Communications).

**Duncit sources**
- `pkg:slack/src/alerts.ts` (144)
- `pkg:slack/src/mui/SlackAlertRouteCard.tsx` (97), `SlackAlertEventRow.tsx` (96), `useSlackAlertRoutes.ts` (104),
  `queries.ts`, `useTranslation.ts`, `index.ts`
- `srv:modules/platform/slack/alerts/slackAlert.events.ts`, `slackAlert.schema.ts`, `slackAlert.resolver.ts`,
  `slackAlert.service.ts` (227), `slackAlert.message.ts`, `slackAlert.notify.ts`, `slackAlert.model.ts`

**Screens**
- [ ] Card:
  - title, and subtitle saying Slack is only a notification and every record is still saved
  - a linear progress bar while loading
  - an error alert
  - "Slack is not configured" warning
  - "unreachable: {error}" warning
  - read-only info when the viewer cannot edit
- [ ] One row per event:
  - label and hint
  - a channel select, where **Off** is a real choice and private channels carry a chip
  - a **Test** button: disabled until the route is saved ("save first"); shows "Testing…"
  - a warning when the saved channel is no longer visible ("missing")
  - a warning when the bot is not a member
- [ ] A saved channel the bot can no longer see stays at the top of the list (`slackAlertChannelOptions`), so the
  picker never silently resets to Off.
- [ ] Save sends only changed events (`slackAlertChanges`), shows "Saving…", then a success notice. Save and test
  errors show inline.

**Server behaviour**
- [ ] Events per portal (`slackAlert.events.ts`):
  - Support: SUPPORT_SOS, SUPPORT_CALLBACK, SUPPORT_TICKET, SUPPORT_CHAT, SUPPORT_FAQ_SUBMISSION,
    SUPPORT_REPORTED_PROBLEM
  - Finance: 13 events (see `finance/expenses-payroll-dashboards.md`)
  - Onboarding: ONBOARDING_EXTERNAL_SURVEY_RESPONSE, ONBOARDING_INTERNAL_SURVEY_RESPONSE
- [ ] Settings answer `{portal, slack_configured, error, channels[], routes[{event, channel_id, channel_name,
  updated_at}]}`.
- [ ] `updateSlackAlertRoutes(portal, routes)` (confirm in MCP). `sendSlackAlertTest(portal, event)` posts a sample.
- [ ] Each post is logged with:
  - id, event, portal, status SENT / FAILED
  - channel_name, permalink
  - error, reference, title, summary, link_url
  - created_at
- [ ] The message carries labelled fields, a summary and a button to the record (`slackAlert.message.ts`, Block Kit
  builders in `pkg:slack/src/blocks.ts`).
- [ ] dashapp generalisation:
  - each portal declares its alert events (in `portal.json` or as events it emits)
  - Integrations stores `{org, portal, event, connection, channel}` routes for any chat connection (Slack, Discord,
    Telegram)
  - Integrations consumes the events and posts, writing a `deliveries` row (channel `slack`)

**MCP**
- Duncit (communications, derived): `slackAlertSettings`, `updateSlackAlertRoutes` (confirm),
  `sendSlackAlertTest`, `slackAlertLogs`, `slackAlertLogSummary`.
- dashapp needs:
  - read: `list_alert_routes` (portal)
  - write: `set_alert_routes` (confirm), `send_alert_test`

**dashapp today**: only the `default_channel` of the `slack` connection; no per-event routing. Status **missing**.

**Size**: 6 components.

---

## 12. mailbox-connections: mailboxes connected by OAuth and polled (shallow)

**Duncit routes**: comms `/mail-automation` (step 1 only, "Connecting a mailbox"; Support owns the reply rule).

**Duncit sources**
- `comms:mail-automation/index.tsx` (163), `MailboxesTable.tsx` (155), `queries.ts`, `useConnectOutcome.ts`
- `srv:modules/platform/mailAutomation/`
- Strings: `i18n:shell.ts` `tech.mailAutomation` (line 3968)

**Screens**
- [ ] Not configured: "Google OAuth is not configured. Add a Client ID and Client Secret in Environment Variables →
  Google OAuth, then come back."
- [ ] Header "Mail Automation", subtitle "Connect a Gmail mailbox so it answers itself. Tech owns the connection;
  Support writes what it says and which queue it opens."
- [ ] Info "On the Google Cloud project: enable the Gmail API, give this OAuth client the Gmail read and send scopes,
  and register {redirect} as an authorised redirect URI." The redirect is `<server>/gmail/oauth/callback`.
- [ ] **Connect Gmail** ("Opening Google…") calls `mailAutomationConnectUrl(login_hint?)`, then navigates to Google.
- [ ] Return handling (`useConnectOutcome`) reads `?connected=`, `?reconnected=1` and `?error=` once, then clears
  them:
  - connected: toast "{email} is connected."
  - reconnected: a held warning "{email} was already connected. Its Google access has been refreshed and the reply
    rule Support wrote for it was left exactly as it was — nothing was reset."
  - `access_denied`: info "Connection cancelled — nothing was changed."
  - other errors: a held error alert "Could not connect the mailbox: {reason}" with Google's words verbatim
  - dashapp `useReturnNotice` covers only plain connected and error.
- [ ] Table (`tableId` `tech-mail-automation`, client-side search, filter, sort and paging):
  - columns:
    - Mailbox: bold
    - State: "The Google grant is gone. Reconnect this mailbox." (error), "Paused by Support" (warning) or "Running"
      (success)
    - Opens: queue enum SUPPORT / GRIEVANCE / REPORT_PROBLEM
    - Replies in: SLA label
    - Writer: "AI writes the reply" or "Sends the message as written"
    - Last checked: the time, or the poll's own error in red, or "Not checked yet"
    - Connected
    - Actions
  - default sort Connected descending
  - search on the mailbox
  - empty "No mailbox is connected yet. Connect one to start automating replies."
- [ ] Row action **Disconnect**:
  - confirm "Disconnect {email}?" with "The mailbox stops being read and stops replying. Tickets it already opened stay
    exactly as they are, and its rule is forgotten — reconnecting starts from the default message."
  - toast "{email} disconnected"
- [ ] Caption "The reply message and the queue are set in the Support portal."

**Server behaviour**
- [ ] Account fields: id, email, display_name, is_active, ticket_type, sla_label, ai_enabled, is_connected,
  last_polled_at, last_error, connected_at.
- [ ] Reconnecting an existing mailbox refreshes the grant and keeps its rule. A lost grant sets `is_connected`
  false.
- [ ] A poller reads each mailbox and stamps `last_polled_at` or `last_error`.
- [ ] dashapp: the mailbox is a `gmail` / `microsoft365` connection (OAuth with the org's own app).
  - The Support or Communications portal owns the rule and the poller's use.
  - Integrations owns the grant, token refresh, the "grant lost" status and the last-error read.

**MCP**
- Duncit (communications, derived): `mailAutomationConfigured`, `mailAutomationAccounts`, `mailAutomationConnectUrl`,
  `disconnectMailAutomationAccount`.
- dashapp needs:
  - read: `list_mailboxes` (connections in slot email with auth oauth, with token state)
  - write: `authorize_connection_url`, `delete_connection` (confirm)

**dashapp today**:
- the `gmail` and `microsoft365` providers (oauth)
- `I/server/src/oauth.rs` (code flow, refresh)
- `Connection.tokenExpiresAt`
- the Communications `mailboxes` module

Status **shallow**. Gaps:
- reconnect detection and held warning
- `login_hint`
- `access_denied` treated as a cancel
- grant-lost state after a refresh failure
- mailbox table with last checked and last error
- scope hint text with the redirect URI
- read scope (Gmail read) besides send

**Size**: 4 components.

---

## 13. whatsapp-numbers: several WhatsApp numbers per provider, checks, test preflight, rate card (shallow)

**Duncit routes**
- agents WhatsApp bots › Numbers › AiSensy
- comms `/whatsapp/aisensy?selectedtab=settings` (Message pricing)
- the test send dialog on a campaign

**Duncit sources**
- `agents:pages/whatsapp-bots/numbers/aisensy/AisensyNumbersTab.tsx` (109), `CheckNumberDialog.tsx`,
  `aisensyColumns.tsx`, `useAisensyActions.ts`
- `agents:pages/whatsapp-bots/numbers/NumbersBanner.tsx`, `NumbersTable.tsx`, `numberColumns.tsx`,
  `useNumbersOverview.ts`
- `agents:forms/aisensy-number/aisensy-number.form.tsx`, `aisensy-number.types.tsx`, `index.tsx`;
  `pkg:forms/src/schemas/aisensy-number.ts`
- `comms:whatsapp-page/wa-test-form/TestPreflight.tsx`, `wa-test.form.tsx`, `wa-test.types.tsx`, `index.tsx`
- `comms:whatsapp-page/wa-settings/index.tsx`, `wa-pricing-form/wa-pricing.form.tsx`, `wa-pricing.types.tsx`,
  `index.tsx`
- `srv:modules/platform/aisensy/aisensy.accounts.ts` (167), `aisensy.accounts.model.ts`, `aisensy.project.ts` (643),
  `aisensy.insights.ts`, `aisensy.gateway.ts` (280), `aisensy.schema.ts`, `aisensy.createGuard.ts` (194)

**Screens**
- [ ] Numbers banner:
  - a warning when the webhook secret is not set ("every incoming message is refused")
  - info that the secret goes on each webhook by hand
- [ ] Numbers table (shared columns):
  - Label
  - Phone ("no phone" text when empty)
  - Status
  - Bots (Agents feature; excluded)
- [ ] AiSensy columns:
  - Keys: chips "API key set" / "API key missing" and "Project key set" / "Project key missing"
  - for the default number, the caption "main number: edit in Integrations"
  - Webhook URL: monospace, with a copy button ("copied" or "copy failed")
- [ ] Row actions:
  - **Check**: a dialog showing phone, name, quality, tier, status and wallet balance "{amount} {currency}"; unknown
    values show "unknown"
  - **Edit** and **Remove**: hidden for the default number
  - Remove confirm "Remove {number}?"
- [ ] Toolbar **Add number**.
- [ ] Number form:
  - Name: required, 1–60
  - Phone: optional; separators stripped; must be E.164 with `+` and country code
  - Project ID: optional; 24 hex characters ("the id from your AiSensy dashboard URL, not the project name")
  - Project API key: write-only; blank keeps
  - API key: write-only; blank keeps
  - Keys are never returned, so their boxes start empty on edit.
- [ ] Test send dialog:
  - campaign: required, "Pick a WhatsApp campaign"
  - user name: required
  - destination, params and media
  - **Check before sending** (preflight)
- [ ] Preflight result:
  - an alert "ready" (success) or "blocked" (error)
  - a check list, each with a level OK / WARN / FAIL and a detail: CAMPAIGN, TEMPLATE_APPROVED, NUMBER, CONSENT,
    PARAMS
  - "estimated cost {cost}"
  - changing the form clears the answer, so a green result always belongs to what is on screen
- [ ] Message pricing card:
  - text: a rate saved applies to sends from now on, and each send freezes its rate
  - fields:
    - marketing / utility / authentication / service per message: text, required, number ≥ 0 ("{Label} rate is
      required", "… must be zero or more")
    - currency symbol: 1–4 characters
    - marketing weekly cap: integer 0–50
  - toast "Rates saved — they apply to sends from now on"
  - errors "Could not read the rates" and "Could not save the rates"

**Server behaviour**
- [ ] `default` is the provider entry in the credential store (always listed, cannot be edited or removed here).
  Up to 10 extra numbers (`AISENSY_ACCOUNT_LIMIT`).
- [ ] Number key `^[a-z\d][a-z\d-]{1,38}[a-z\d]$`, project id `^[\da-f]{24}$`. Keys are sealed (`sealToken`).
- [ ] Error messages:
  - "Give the number a name"
  - "Enter the WhatsApp number as digits with its country code"
  - "The Project ID is the 24-character id from your AiSensy dashboard URL, not the project name"
  - "Up to 10 extra AiSensy numbers can be added"
  - "Change the main number in Tech › Environment › AiSensy"
  - "The main number … cannot be removed here"
  - not found
- [ ] `aisensyCredentials(account)` picks a number's keys. `notePhone` stores the phone AiSensy reports.
- [ ] `checkAisensyNumber`: Project API `project.get` returns phone, name, quality, tier, status and wallet balance.
- [ ] Each number has its own inbound webhook `/automation/whatsapp/inbound/:account` (group 14).
- [ ] `aisensyStatus`: configured and `default_campaign`.
- [ ] Create guard: a template or campaign name is claimed (`aisensy_create_claims`, 5-minute lease, 10-minute
  replay, normalized name), checked against AiSensy's list, then created.
  - Errors: `DUPLICATE_AISENSY_TEMPLATE`, `DUPLICATE_AISENSY_CAMPAIGN`, `AISENSY_CREATE_IN_PROGRESS`.
  - This is provider behaviour any template feature calls through Integrations.
- [ ] `whatsappTestPreflight(input)`: checks, template name, status and category, campaign status, estimated cost,
  preview. Nothing is sent or billed.
- [ ] `waPricing` and `updateWaPricing`: the rate is frozen per campaign.
- [ ] dashapp generalisation: several connections of one provider in the same slot already work, one being the
  default. Add:
  - the per-connection webhook URL
  - a provider "account check" (`GET /{id}/account`: phone, display name, quality, tier, status, balance) for AiSensy,
    Meta WhatsApp (messaging limit via `wa_phone_number_id` and `wa_access_token`), WATI, Gupshup and Interakt where
    their APIs allow
  - a per-connection rate card for cost estimates

**MCP**
- Duncit:
  - ai (whatsappBot, derived): `aisensyNumbers`, `saveAisensyNumber`, `removeAisensyNumber`, `checkAisensyNumber`
  - communications: `aisensyStatus`, `whatsappTestPreflight`, `waPricing`, `updateWaPricing`
  - hand-written: `aisensy_get_wallet_balance`, `aisensy_get_billing_logs`, `aisensy_capabilities`
- dashapp needs:
  - read: `check_connection_account`, `get_wallet_balance`, `list_billing_logs` (where the provider has one),
    `preflight_whatsapp_send`, `get_message_rates`
  - write: `set_message_rates`

**dashapp today**: `I/server/src/messaging.rs` (WhatsApp adapters); `SendTestDialog` (to, template, variables); several
connections per slot with one default. Status **shallow**. Gaps:
- account check dialog and wallet balance
- key-state chips
- per-connection webhook URL
- preflight checks and estimated cost
- rate card with weekly marketing cap
- create-once guard for templates and campaigns
- Meta messaging-limit read

**Size**: 19 components.

---

## 14. inbound-webhooks: receive, verify, log, replay, diagnose (missing)

**Duncit routes**: comms `/whatsapp/aisensy?selectedtab=webhooks`, `?selectedtab=diagnostics`. The Marketing Meta
webhook URL card is in group 4.

**Duncit sources**
- `comms:whatsapp-page/wa-delivery/WebhookLogs.tsx` (53), `webhookColumns.tsx` (109), `WebhookDetail.tsx` (97),
  `DeliveryDiagnostics.tsx` (106), `deliveryHelpers.ts` (111), `queries.ts` (227)
- `srv:modules/platform/aisensy/README.md`, `aisensy.logs.model.ts`, `aisensy.logs.service.ts`, `aisensy.logs.ops.ts`,
  `aisensy.logs.schema.ts`, `aisensy.logs.resolver.ts`, `aisensy.redact.ts` (113), `aisensy.transport.ts`
- `srv:modules/platform/whatsapp/delivery/` (delivery.webhook.ts, delivery.lifecycle.ts, delivery.expressions.ts,
  delivery.retry.ts)
- `srv:modules/crm/call/vobiz/vobiz.webhook.ts`, `vobiz.signature.ts`
- social `webhooks/meta` (verify token)

**Screens**
- [ ] Webhook log table (`tableId` `communications-whatsapp-webhooks`):
  - server paging, newest first, **no sort**
  - columns:
    - When: date filter with range or one open end
    - Event
    - Result: ACCEPTED / REJECTED chip; enum filter
    - Processing: RECEIVED / PROCESSED / DUPLICATE / UNMATCHED / FAILED chip; enum filter
    - State: delivery state chip
    - Matched: "{kind} {id}"
    - Error: reason · error · failure reason
    - Replays: number
  - search on an exact id
  - empty and search texts
  - clicking a row opens the detail
- [ ] Webhook detail drawer (640px):
  - title: the event, in monospace
  - **Replay** only when the result is ACCEPTED and processing is FAILED or UNMATCHED
    - confirm "Replay" title and message
    - toast "replayed"
    - the drawer refreshes with the post as it now stands
  - field list:
    - When, Result, Reason, Processing
    - Matched (or "unmatched"), State
    - Message id, wamid
    - Failure: code · reason
    - Error, Replays
  - the redacted payload in a pre block
- [ ] Diagnostics:
  - Health card:
    - status chip OK / WARN / FAIL
    - **Reconcile now** (toast "{count} reconciled")
    - checks: SECRET_CONFIGURED, PROJECT_API_CONFIGURED, RECEIPTS_ARRIVING, PROCESSING_FAILURES, REJECTED_POSTS,
      RECONCILER, each with a level and a value
  - Counts card (last 24 hours):
    - received, processed, duplicate, unmatched, failed, rejected
    - pending reconcile
    - last event, last receipt, last reconcile ("never" when unset)
  - Capabilities card: one row per provider operation, Supported or Unsupported, with the reason
  - a skeleton while loading; "load failed" alert

**Server behaviour**
- [ ] Inbound endpoints are per connection (Duncit: `/automation/whatsapp/inbound` and `/inbound/:account`).
  - Secret check results: `SECRET_MISSING`, `SECRET_WRONG`, `SECRET_NOT_CONFIGURED`, `UNKNOWN_ACCOUNT`,
    `NO_TEXT_OR_RECEIPT`.
  - A refused secret is logged with its reason only: no payload, never the secret.
- [ ] Webhook log row:
  - at, event (message, receipt.delivered / read / failed, ignored, unknown)
  - result, reason
  - account
  - payload (redacted)
  - message_id, campaign_id
  - processing status, matched kind and id, delivery state
  - error, replay count
- [ ] API call log row (`aisensy_api_logs`):
  - at, operation, method, path (no host or query)
  - status_code (null when no answer), duration_ms, ok, error
  - redacted request and response bodies
  - actor_id, account
  - campaign, template and message ids
  - A send is one row however many times the transport retried.
- [ ] Redaction:
  - credential-named keys at any depth (apiKey, token, secret, password, Authorization, Cookie,
    `X-AiSensy-Project-API-Pwd`, `X-Webhook-Secret`)
  - phone numbers masked to the last 4 digits, under phone-like keys and for any run of 10–19 digits
  - bodies cut to 8 KB ("… [cut N chars]")
- [ ] Writing a log never hurts the call: it runs after the call (`setImmediate`), catches every error and skips the
  write while the database is down. 180-day TTL (`AISENSY_LOG_RETENTION_DAYS`).
- [ ] Each receipt applies once; a repeat or a step backwards changes nothing.
- [ ] Reconcile every 5 minutes (`reconcileDue`):
  - asks the provider about waiting messages, often on day one and hourly after that
  - a message silent for 72 hours reads UNKNOWN and is never resent automatically
- [ ] Other inbound verifications to port as generic webhook kinds:
  - Meta: `hub.challenge` with the verify token
  - Slack: signing secret
  - Razorpay and ShipRocket: webhook secrets
  - GitHub: webhook secret
  - Vobiz: signature (`vobiz.signature.ts`)
- [ ] dashapp generalisation:
  - Integrations owns `POST /api/hooks/{org}/{connection}` (public route)
  - verifies with the provider's method, stores a redacted `webhook_events` row, and emits
    `integrations.<slot>.received` (for example the Marketing inbox: `integrations.social.*.received`)
  - replay re-emits the event
  - The owning portal applies it.

**MCP**
- Duncit:
  - communications (derived): `aisensyApiLogs`, `aisensyWebhookLogs`, `whatsappWebhookHealth`,
    `replayAisensyWebhook`, `reconcileWhatsappDelivery`
  - hand-written: `aisensy_get_webhook_logs`, `aisensy_get_webhook_event`, `aisensy_get_webhook_health`,
    `aisensy_replay_failed_webhook`, `aisensy_run_diagnostics`, `aisensy_reconcile_delivery`,
    `aisensy_sync_message_status`
- dashapp needs:
  - read: `list_webhook_events`, `get_webhook_event`, `webhook_health`, `list_provider_calls`, `get_provider_call`,
    `provider_capabilities`
  - write: `replay_webhook_event`, `reconcile_deliveries`

**dashapp today**: `GET /voice/answer` (signed, short-lived answer URL for Plivo and Vobiz in `voice.rs`); `deliveries`
rows for sends. There is no inbound webhook route, webhook log, API call log, redaction, replay, reconcile or
diagnostics. Status **missing**.

**Size**: 5 components.

---

## 15. voice-carrier: carrier account, balance, call records, per-carrier stats (shallow)

**Duncit routes**: comms `/calls/vobiz`; the provider cards on comms `/calls` (dashboard). The carrier settings tabs
are in group 4.

**Duncit sources**
- `comms:calls/VobizCreditCard.tsx`, `comms:calls/MetricList.tsx`
- `comms:calls/vobiz/index.tsx`, `RecordsSummary.tsx`, `RecordsTable.tsx`, `useVobizRecords.ts`, `useCallLookup.ts`
- `comms:calls/dashboard/ProviderStatsCard.tsx`, `AiLatencyCard.tsx`
- `comms:calls/queries.ts` (VOBIZ_ACCOUNT, VOBIZ_CALL_RECORDS, CRM_CALL_STATS, REFRESH_CRM_CALL_COST)
- `srv:modules/crm/call/vobiz/` (vobiz.api, calls, client, config, lifecycle, probe, recording, signature, webhook,
  xml)
- `srv:modules/crm/call/console/callConsole.schema.ts`

**Screens**
- [ ] Credit card:
  - not configured: info alert listing the missing fields (`auth_id`, `auth_token`, `phone_number`) and an "Open
    Carrier Settings" button
  - read error: warning alert
  - metrics:
    - Available balance, with a low-balance hint against a threshold
    - Balance
    - Reserved
    - Promotional balance
    - Credit limit, with a "Postpaid" hint
    - Rate per minute
    - Billing "Every {seconds}s, at least {minimum}s"
  - a "Low balance" warning chip
- [ ] Records page:
  - the credit card
  - a date window form (default 7 days, max 90)
  - summary: total calls, answered with rate, cost, billable seconds
  - table:
    - columns: Started, From, To, Direction, Duration, Billsec, Cost (with currency), Hangup cause, and "Open call"
      when a `log_id` exists
    - columns are fixed (no sort or filter); search is client-side within the page
    - paging is `page` and `per_page`
- [ ] "Open call" looks the CDR's uuid up in the call log and opens the call drawer (Communications part).
- [ ] Provider stats card (per carrier, range 7 / 30 / 90):
  - calls
  - answered with percent
  - failed
  - talk time
  - total cost, or "—" when nothing is costed, with a costed-calls hint
  - average cost
  - AI calls
- [ ] AI latency card: real-time AI call latency per carrier.

**Server behaviour**
- [ ] `vobizAuth()` needs auth id and token (CDRs, balance, recordings). `vobizCreds()` also needs the phone number and
  the webhook base URL.
- [ ] `missingVobizFields()` answers the empty required fields by name.
- [ ] Call settings from the entry: preferred, record, live transcription, language (only an explicit "false" turns a
  switch off).
- [ ] `vobizAccount`:
  - balance, reserved, promotional, credit limit, postpaid
  - rate per minute, billing increment and minimum
  - currency
- [ ] `vobizCallRecords(page, per_page, start_date, end_date)`. `refreshCrmCallCost` re-reads a call's cost.
- [ ] Inbound call webhooks are signature-checked (group 14). Recordings are kept in the private store.
- [ ] dashapp generalisation: an "account" read (`GET /o/{org}/connections/{id}/account`) and a "records" read for
  voice connections (Vobiz, Twilio, Plivo, Exotel). A low-balance threshold per connection with an alert event
  `integrations.balance.low`.

**MCP**
- Duncit (communications, derived): `vobizAccount`, `vobizCallRecords`, `refreshCrmCallCost`, `crmCallStats`.
- dashapp needs:
  - read: `check_connection_account` (balance, rate), `list_carrier_records` (connection, from, to, page),
    `carrier_stats` (range)
  - write: `set_balance_alert`

**dashapp today**:
- voice adapters in `I/server/src/messaging.rs` and `voice.rs` (call through an answer URL)
- `SendTestDialog` voice test (agent and customer phones)
- the Communications `calls` (extension) and `call-events` modules

Status **shallow**. Gaps:
- balance and credit read
- low-balance alert
- carrier CDR records with date window and summary
- per-carrier stats card
- AI latency
- missing-field report
- the call settings fields (group 1)

**Size**: 9 components.

---

## 16. domain-providers: DNS provider connections the Tech console uses (shallow)

**Duncit routes**: tech `/security/cloudflare`, the not-connected states only. The migration UI (DNS compare, copy,
nameserver switch) is `tech/infra.md` group 13.

**Duncit sources**: `tech:cloudflare/index.tsx` (not-connected alerts), `tech:cloudflare/queries.ts`
(`cloudflareMigration` flags); `srv:modules/platform/cloudflare/cloudflare.gateway.ts`, `cloudflare.service.ts`;
`srv:modules/platform/dns/godaddy.gateway.ts`, `dns.service.ts`.

**Screens**
- [ ] Not-connected alert variants, each with a link to the credentials:
  - `notConfigured`: no Cloudflare entry
  - `godaddyMissing`: no GoDaddy entry
  - `domainMismatch`: the two entries name different domains
- [ ] Flags read before the page renders: `godaddy_configured`, `cloudflare_configured`, `connected`, `domain`,
  `cloudflare_domain`.

**Server behaviour**
- [ ] The Cloudflare gateway:
  - verifies the token
  - reads and creates the zone (id, status, paused, name_servers, activated_on)
  - lists, creates and deletes DNS records
  - checks activation
- [ ] The GoDaddy gateway:
  - reads the domain, its records and nameservers
  - sets nameservers (GODADDY / CLOUDFLARE / CUSTOM, 2–13 hostnames, none inside the domain)
- [ ] dashapp: these gateways belong in `I/server/src/domains.rs` (Cloudflare, GoDaddy, Hostinger, DigitalOcean).
  - They are exposed to Tech as a provider API: zone read and create, records list/create/delete, nameservers read
    and set, activation check.
  - Tech's DNS records, Cloudflare migration and staging sync call that API.
  - Add the `domain` field and the zone check to each connection (group 1).

**MCP**
- Duncit (tech, derived): `cloudflareMigration`, `createCloudflareZone`, `copyDnsToCloudflare`,
  `deleteCloudflareDnsRecord`, `checkCloudflareActivation`, `setDomainNameServers`. These are listed in Tech;
  Integrations serves the provider calls.
- dashapp needs (Integrations):
  - read: `list_dns_zones` (connection), `list_dns_records`
  - write: `upsert_dns_record` (confirm), `delete_dns_record` (confirm), `set_nameservers` (confirm)
- Tech wraps these with its own tools.

**dashapp today**: `I/server/src/domains.rs` (224) proves the token and lists the domains it reaches; Tech has
`domains` and `dns-records` modules with local records and its own `dns.rs`. Status **shallow**. Gaps:
- a provider API that Tech calls (zone, records, nameservers)
- `domain` field and domain-mismatch check
- Cloudflare token scope check
- not-connected states surfaced to Tech

**Size**: 1 component in scope (the other 12 are counted in `tech/infra.md` group 13).

---

## 17. adapter-layer: how every provider call is made (shallow)

**Duncit sources**
- `pkg:communication/src/`:
  - `whatsapp.ts`, `wa-events.ts`, `wa-template.ts`, `providers/aisensy.ts`
  - `transport.ts`, `errors.ts`, `types.ts`
  - `email/email.ts`, `email/providers/resend.ts`, `email/providers/mock.ts`, `email/middleware/pipeline.ts`,
    `email/templates/renderer.ts`, `email/utils/` (address, base64, idempotency, text, validate),
    `email/errors/index.ts`
  - 3469 lines in all
- `pkg:communication/docs/index.mdx`
- `srv:services/email/email.provider.ts`, `email.service.ts`
- `srv:services/comms/comms.service.ts`
- `srv:services/notify/notify.service.ts`
- `srv:services/openai/` (client, errors, responses, stream, sse, embeddings, loop, wire)
- `srv:services/anthropic/anthropic.client.ts`
- `srv:services/servam/servam.service.ts`
- `srv:modules/platform/aisensy/aisensy.transport.ts`, `aisensy.redact.ts`, `aisensy.gateway.ts`
- `srv:modules/platform/slack/slack.gateway.ts`
- `srv:modules/platform/msg91/msg91.gateway.ts` (191)

**Server behaviour**
- [ ] Three layers:
  - channel: what a valid message is
  - provider: one vendor's field names and its idea of success
  - transport: HTTP, retries, timeouts, redaction
  - A new vendor is a new provider file only.
- [ ] WhatsApp categories marketing / utility / authentication / service, each a `send` with the category filled.
  Categories drive rate cards and caps.
- [ ] Send options:
  - campaign (required)
  - to (E.164, required; `'9876543210'` without `+91` is refused)
  - name (defaults to `to`)
  - variables (no empty or null entry)
  - media `{url, filename}` (url required)
  - source, tags, attributes, category
- [ ] Validation runs before the provider is reached, so a bad message costs nothing and the error names the field.
- [ ] Transport:
  - `DEFAULT_RETRY` with `isRetryableStatus`
  - timeouts
  - `describeFetchError`
  - `redact`
  - typed errors: CommunicationValidationError, ConfigError, ProviderError
- [ ] Email:
  - providers Resend and Mock
  - a middleware pipeline
  - idempotency keys
  - an HTML-to-text fallback
  - address validation
  - a template renderer
  - typed errors: validation, provider, configuration, template, rate limit
- [ ] Template helpers: `templateParamCount`, `templateSegments`, `templateParamError`, `renderTemplateBody`, and the
  WA event registry (`WA_EVENTS`, required and optional categories).
- [ ] AI clients: Responses API, streaming and SSE, embeddings, the tool loop, typed errors.
- [ ] dashapp: `I/server/src/http.rs` (132), `adapters.rs`, `messaging.rs` (615; numbers without a country code are
  taken as +91), `email.rs`, `ai.rs`, `dispatch.rs` (457: queued records → pick → send → delivery). Port:
  - a shared retry and backoff policy with retryable statuses
  - timeout vs network-failure messages
  - pre-send validation per channel (E.164, no empty variables, media URL)
  - idempotency key per send
  - the API call log and redaction (group 14)
  - the WhatsApp category on a send
  - template parameter counting before send
  - streaming for AI test prompts

**MCP**: none in Duncit (library). dashapp: covered by `send_test` (group 5) and the dispatch flow. No extra tool.

**dashapp today**: listed above. Status **shallow**. Gaps:
- unified retry policy
- idempotency
- pre-send validation
- call log and redaction
- WhatsApp category
- template parameter checks

**Size**: 0 UI components (library, 24 source files).

---

## 18. partner-api-callbacks: partner API keys, signed callback hooks, deliveries, health, logs (shallow)

**Duncit routes**
- Onboarding › Settings › APIs & Integrations (every tab) and Integration Logs
- Developers › Onboarding API (every tab except Event channels)
- Selected tab in `?selectedtab=`

**Duncit sources**
- `pkg:onboarding-integrations/src/Workspace.tsx`, `CheckList.tsx`, `CodeBlock.tsx`, `KeyRevealDialog.tsx`,
  `labels.ts`, `types.ts`, `queries.ts` (256), `i18n.ts`, `index.ts`
- `api/ApiCataloguePanel.tsx`, `api/EndpointCard.tsx`, `api/api-test/ApiTestPanel.tsx`, `api-test.form.tsx`,
  `api-test.types.tsx`, `index.tsx`
- `integrations/IntegrationsPanel.tsx`, `IntegrationRow.tsx`, `api-client-form/api-client-form.tsx`,
  `api-client-form.types.tsx`, `index.tsx`
- `hooks/CallbackHooksPanel.tsx`, `HookCard.tsx`, `DeliveriesTable.tsx`, `deliveryColumns.tsx`,
  `callback-hook-form/callback-hook-form.tsx`, `callback-hook-form.types.tsx`, `index.tsx`
- `health/HealthPanel.tsx`, `health/CheckResults.tsx`
- `logs/IntegrationLogsPage.tsx`, `IntegrationLogsTable.tsx`, `LogDrawer.tsx`, `logColumns.tsx`
- `pkg:onboarding-integrations/docs/index.mdx`

**Ownership**: dashapp already has a Developers portal with `api-clients`, `api-keys`, `webhooks`, `integrations` and
`integration-logs` modules (`core/platform/portals/developers`). Partner API keys and outbound callback hooks belong
there. Integrations owns provider connections only, and shares the health/check-list pattern. The items stay here
because the scope names the package; build them in Developers.

**Screens**
- [ ] Workspace:
  - title and subtitle
  - tabs `api`, `integrations`, `hooks`, `channels`, `health` (Developers hides channels)
  - each panel in its own error boundary
- [ ] API & Test:
  - a catalogue (base URL, auth header, scopes, events)
  - endpoint cards:
    - method, path, summary, scope
    - applicant proof
    - a params table (name, in, type, required, description)
    - request and response examples
    - a testable flag
  - Test API form:
    - params: one JSON object
    - only read endpoints are testable
    - the answer comes back masked, with ok, duration and correlation id
- [ ] Integrations (partner API clients):
  - row:
    - name, kind chip, scope chips
    - "{n} a minute" rate limit
    - "Key {prefix}…" or "No key"
    - "Last success {when}" · "Last failure {when}" ("never")
    - an enable switch (`aria-label` names the client)
    - **Rotate** and **Revoke**, each asking first
  - create form:
    - name: 1–80
    - scopes: at least one known scope
    - rate per minute: whole number 1–600, default 60
- [ ] KeyRevealDialog: the key or signing secret is shown **once**, with a warning, a copy button ("copied") and
  **Done**.
- [ ] Callback hooks:
  - card:
    - name
    - an enabled or off chip
    - event chips
    - "secret {hint}"
    - **Test**, **Edit** and **Delete**
  - form:
    - name: 1–80
    - URL: `https://` only; the server also refuses private addresses
    - events: at least one known event
    - enabled
- [ ] Deliveries table:
  - columns:
    - When
    - Channel: WEBHOOK / OPENWA (dashapp: WEBHOOK)
    - Event
    - Status: PENDING / SUCCESS / FAILED / DEAD chip
    - Attempts
    - Error
    - **Retry**
  - filters on channel, event and status
- [ ] Health & validation:
  - per-integration rows: healthy, failing or off, with last success and failure
  - backlog "{pending} pending, {failed} failed, {dead} dead"
  - **Validate**: a check list with key, status PASS / FAIL / WARN, message and detail; empty text
  - **Run safe tests**: calls only read endpoints; nothing is booked, changed or emailed
- [ ] Integration logs table:
  - columns:
    - When
    - Kind: API_REQUEST, CALLBACK, WHATSAPP_IN, WHATSAPP_OUT, EMAIL, MEETING, BOT_SESSION, MCP_TOOL,
      DELIVERY_RECEIPT
    - Status: SUCCESS / FAILED / RETRYING / SKIPPED
    - Source: APP / WEBSITE / WHATSAPP / API / CRM / MCP
    - Integration, Event, Request no, Duration, Error
    - a view action
  - the log drawer shows the request and response as pretty JSON, masked
- [ ] Labels fall back to the raw value when the build has no copy for a new event, scope or status.

**Server behaviour**
- [ ] Partner keys are stored as a hash; the plain key is shown once (on create and rotate).
- [ ] Callback POSTs are HMAC-signed with an idempotency key. Failed deliveries retry with backoff, then go DEAD, and
  can be retried by hand.
- [ ] Credentials, codes, tokens and contact details are masked before a log row is stored.
- [ ] Permissions: `INTEGRATION_RW` (API side), `ONBOARDING_RW` (channels).

**MCP**
- Duncit (onboarding, derived): `onboardingApiCatalogue`, `testOnboardingApi`, `onboardingIntegrations`,
  `createOnboardingApiClient`, `updateOnboardingIntegration`, `rotateOnboardingApiKey`, `revokeOnboardingApiClient`,
  `onboardingCallbackHooks`, `saveOnboardingCallbackHook`, `testOnboardingCallbackHook`,
  `deleteOnboardingCallbackHook`, `onboardingDeliveriesTable`, `retryOnboardingDelivery`,
  `onboardingIntegrationHealth`, `validateOnboardingIntegration`, `runOnboardingSafeTests`,
  `onboardingIntegrationLogsTable`.
- dashapp needs (Developers):
  - read: `list_api_clients`, `list_webhooks`, `list_webhook_deliveries`, `integration_health`,
    `list_integration_logs`
  - write: `create_api_client` (returns the key once), `rotate_api_key` (confirm), `revoke_api_client` (confirm),
    `save_webhook`, `test_webhook`, `delete_webhook` (confirm), `retry_webhook_delivery`, `run_safe_tests`

**dashapp today**: `core/platform/portals/developers` (`keys.rs`, `routes.rs`, `stats.rs`) with the modules above.
Status **shallow** (depth not verified here; the Developers part owns the detail). Gaps to confirm there:
- show-once key and secret dialog
- rotate and revoke confirms
- scopes and rate-limit form
- HMAC-signed callbacks with retries, dead state and manual retry
- validate and safe-test check lists
- masked log drawer

**Size**: 33 components (38 source files less the 5 Event-channels files).

---

## Cross-cutting: monitoring that ties the groups together

- [ ] One "Needs attention" list per organization (group 2 overview) that also includes:
  - connections whose OAuth token expires soon or failed to refresh (group 12)
  - low carrier or WhatsApp balance (groups 13 and 15)
  - Slack missing required scopes (group 10)
  - AI model sync errors and models shutting down soon (group 8)
  - webhook health FAIL or WARN (group 14)
  - connections never tested or failing (group 5)
- [ ] A scheduled re-test of every active default connection (daily). A change from passing to failing emits
  `integrations.connection.failed`, which group 11 can route to a chat channel.
- [ ] KPIs in `I/portal.json` for these states: failing connections, expiring tokens and low balances.

---

## Shared building blocks the port needs

I checked `core/platform/ui/src` (exports in `index.ts`) and `core/platform/engine/src` first. These already exist:

- Card, Stat, KeyValues, StatusChip, Empty, Problem, Loading
- FormDialog, Wizard
- TrendChart, SpecChart / ChartGrid
- LogView, LogDetail, CodeBlock, prettyJson
- ModuleSection / RecordTable / RecordDialog, FieldInput
- engine:
  - `seal.rs` (`Sealer` seal/open, `token`, `mask`)
  - `extension.rs`: `routes`, `public_routes`, `init`, `on_event`, `bindings`, `csp`, `mcp_tools`
  - `mcp.rs`: `McpTool::read` / `write` / `raw`, reason and audit
  - `events.rs` (outbox, dead-letter)
  - `ratelimit.rs` and `AppState::limiter`
  - `files.rs`
  - an hourly file sweep in `lib.rs`

These are missing. Some are also listed in `tech/infra.md`; one build serves both.

| Kind | Name | Why |
|---|---|---|
| engine | MCP confirm flag on `McpTool` (refuse until `confirm: true`) | Billable sends and calls, delete, rotate, import, model defaults, alert routes. Duncit uses `mcp_confirm`. |
| engine | Job runner: periodic ticks per portal with a single-flight lock | OpenAI model sync (12h), webhook reconcile (5 min), OAuth token refresh ahead of expiry, daily re-tests, mailbox polling. |
| engine | Step-up verification grant (code emailed to the org owner, TTL grant bound to session and IP, lock all) | Gate for secret edits, live tests, exports and imports (group 2). |
| engine | Windowed attempt counter (atomic spend, reset on window expiry, per key and per org) | Test attempt limits (group 5); reusable quotas. |
| engine | Inbound webhook receiver kit: public route per connection, verifiers (HMAC header, shared secret header, Meta `hub.challenge`, Slack signing secret, Twilio and Vobiz signatures), raw payload store, idempotent apply, replay | Group 14. |
| engine | Outbound provider call log with redaction (credential keys at any depth, phone masking, 8 KB body cap) and TTL index helper | Groups 14 and 17; the same redaction serves deliveries and test logs. |
| engine | Synchronous internal provider API between portals (signed service call, org-scoped), next to events | Tech needs zone and records reads (group 16); Communications needs channel lists and balances; events only carry sends today. |
| engine | TTL retention helper for log collections (180 days) | Test logs, webhook logs, call logs, usage. |
| ui | DataTable for non-module rows: server or client paging, column chooser with hidden-by-default columns, enum and date-range filters, search, sort, row click, row actions, persisted per `tableId` | Entries table, portal mapping, models table, webhook log, carrier records, mailboxes, deliveries. |
| ui | SideDrawer (right, fixed width: 420, 440, 560, 640) | Test drawer, assign drawer, webhook detail, log drawer. |
| ui | `useConfirm` with destructive tone, an item list and a body | Delete, import overwrite list, real call and billable send confirms, replay, rotate and revoke. |
| ui | Global notify (toast) host | Saved, copied, replayed, "N added, M updated, K skipped". |
| ui | URL-synced tabs and params (`useTabParam`, `useSearchParam`) | `?section=`, `?selectedtab_category`, `?selectedtab_envapp`, `?modelkind`, `?selectedtab`. |
| ui | SecretField (password with a reveal of the typed value, "Leave blank to keep existing") and key-state chips ("set" / "missing") | Connect dialog, AiSensy numbers. |
| ui | CopyField (read-only value with copy and "Copied" state; selectable when the clipboard is refused) | Redirect URI, webhook URLs, channel ids (`ConnectDialog` has a private one). |
| ui | KeyRevealDialog (show-once secret with warning and copy) | Partner API keys, webhook signing secrets, rotated internal keys. |
| ui | CheckList (rows of key, level OK / WARN / FAIL, title, detail) | Diagnostics, preflight, connection result details, health validation. |
| ui | Workspace sidebar (search, foldable groups, status icons, counts, expand and collapse all) | Group 2 (also `tech/infra.md`). |
| ui | Step-up gate UI (send code, 6-digit field with paste cleanup, resend countdown, unlocked banner with Lock now, auto re-lock) | Group 2. |
| ui | Info popover panel (lazy-fetched content anchored to an icon button) | Slack bot permissions. |
| ui | DateWindowField (from and to with default and max days) | Carrier records, provider reports. |
| ui | ModelSelect (searchable select of catalogue models with warnings and a custom value) | Group 8 defaults, connection `model` fields. |
| ui | ConnectionStatusCard (slot status with deep link into Integrations) for other portals | Group 4, without cross-portal component coupling: it reads a public status endpoint. |

---

## Excluded

| Route / part | Reason |
|---|---|
| comms `/` (Communications dashboard) | Communications feature overview; Communications part. |
| comms `/profile` | Portal shell; each portal's shell checklist. |
| comms `/emails`, `/emails/dashboard`, `/emails/templates`, `/emails/fragments`, `/emails/logs`, `/emails/mail-preferences` | Email feature screens (templates, logs, preferences); Communications part. |
| comms `/whatsapp` | Legacy redirect to `/whatsapp/aisensy` or `/whatsapp/openwa`. |
| comms `/whatsapp/aisensy` tabs dashboard, activity, campaigns, templates, automation, logs, delivery | WhatsApp feature screens; Communications and Marketing parts. Webhooks, diagnostics and pricing are kept (groups 13 and 14). |
| comms `wa-settings/DefaultMediaCard`, `CampaignNamesCard` | Campaign feature settings; Communications part. The pricing card is kept (group 13). |
| comms `/whatsapp/openwa`, and the OpenWA tab of agents Numbers (`numbers/openwa/*`: LinkAccountDialog, LinkQr, PairingCodePanel, …) | OpenWA is Duncit-only. |
| agents `numbers/BotsOnNumberDialog.tsx` and the Bots column | WhatsApp bots are an Agents feature; Agents part. |
| comms `/slack` chat panes (`ConversationPane`, `ConversationHeader`, `MessageList`, `SlackComposer`) and channel admin (create, rename, topic, purpose, archive, invite, remove, message edit and delete) | Slack used as a chat client is a Communications feature. The connection, permissions, channel reach and join are kept (group 10). |
| comms `/slack/logs` | Slack alert logs are a feature log; Communications part. Routing is kept (group 11). |
| comms `/msg91-otp/logs`, `/msg91-otp/analytics` (AnalyticsTiles, DailyChart, DaysTable, LogsTable, date window) | OTP feature reports; Communications part. Settings and the not-configured frame are kept (group 4). |
| comms `/calls`, `/calls/logs`, `/calls/events`, the call drawer (details, timeline, media, transcript, refresh cost) | Call feature screens; Communications and CRM parts. Carrier account, records and per-carrier cards are kept (group 15). |
| ai `/`, `/library`, `/library/dashboard`, `/ai-features`, `/ai-features/dashboard`, `/ai-features/:key` | AI features and prompt library; AI part. |
| ai `/monitoring`, `/monitoring/settings` | AI monitoring; AI part. |
| ai `/limits`, `/limits/people`, `/limits/apps`, `/limits/history`, `/limits/subscriptions`, `/limits/requests`, `/limits/settings` | AI usage limits; AI part. |
| ai `/ask-duncit/*`, including `/ask-duncit/models` (Model & LLM Settings) | Ask Duncit feature settings; AI part. They consume the model catalogue (group 8). |
| ai automation routes, `/reels` (moved notice), `/p/:token` (public prompt) | AI feature and public pages; AI part. |
| tech `/openwa/*` | OpenWA is Duncit-only. |
| tech `/mobile-apps*`, `/app-builds*`, app-web-simulator | Duncit's own mobile app builds and simulator. |
| tech `/msg91-otp/*`, `/google-analytics` | "Moved" notices only. |
| tech `/speech`, `/speech/studio`, `/speech/live`, `/speech/models`, `/speech/jobs`, `/speech/integrations`, `/speech/monitoring`, `/speech/settings` | Speech feature screens; `tech/security-flags-apps.md` groups 10–11. The WHISPER and SERVAM connections are kept (group 1). |
| tech `/security/cloudflare` DNS compare, copy, delete and nameserver switch | Tech feature; `tech/infra.md` group 13. The provider API and not-connected states are kept (group 16). |
| tech `/domain/*`, `/security/ssl`, `/portal-modes` | Tech infra; `tech/infra.md`. |
| registry APPLE_WALLET, GOOGLE_WALLET | Sign Duncit pod tickets; dashapp has no ticket product. |
| registry PRODUCT_DOMAINS | Duncit's list of its own sites and consoles (main site, mWeb, partners, ads, pet store, consoles); dashapp derives hosts from its deployment. |
| registry GOOGLE_PLAY and APP_STORE_CONNECT per-app tabs (Duncit CRM, Venue Studio, Host Studio, Club Admin Studio, Brand Studio, Gig Jobs) and `crm_demo_server_url` | Duncit's own apps. Kept: the generic "several apps under one store account" (group 1). |
| registry SLACK build channels (android, ios, staging, crm, venue, host, club, brand, gig) and `e2e_channel` | Duncit mobile builds and E2E; replaced by per-event routing (group 11). |
| registry `githubSecrets` (MONGO_URI, STAGING_MONGO_URI, JWT_SECRET, …) | Deploy-time platform secrets, not provider connections; a read-only Guide note only (group 1). |
| Slack alert events FINANCE_BOOKING_FAILED, FINANCE_BACKOUT_REFUND_DUE | Pod booking events; dropped in the Finance part. The routing engine is kept. |
| `pkg:onboarding-integrations` Event channels tab (`channels/ChannelsPanel.tsx`, `channel-map-form/*`: OpenWA per-event messages, `replaces_aisensy`) | OpenWA messaging of Duncit applicants is Duncit-only. |
| Duncit consumers of SHIPROCKET (pet store shipping) | Pet store is Duncit-only. The ShipRocket connection itself is kept as a generic shipping provider (group 1). |
| The `envEntry` plain-text secret storage and reveal-by-eye of stored values | Not ported on purpose: dashapp seals secrets and never returns them. |
