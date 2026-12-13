# Integrations and Environments

Every app has two deployed environments, **staging** and **production**, with separate credentials, domains, data and third-party accounts or keys. Integrations are managed in the [Standards Portal](../core/portal/README.md); this standard defines the rules the portal and the apps follow.

## Environments

| Environment | Purpose | Branch and release | Data |
| --- | --- | --- | --- |
| Staging | Testing by the team, QA and store test tracks | `staging` branch; Google Play internal testing and TestFlight | Synthetic or anonymized only |
| Production | Real users | Production release from the portal, with approval | Real user data |

- Never share secrets, databases, buckets, sender numbers, WhatsApp templates or social pages between staging and production unless the provider has no test mode, and then use separate keys with the narrowest permissions.
- Expose the current environment as `APP_ENV` (server) and `PUBLIC_APP_ENV` (clients; the BuildKonfig field `APP_ENV` in the mobile app), and show a visible "Staging" badge in staging builds.
- Postal staging mail servers run in Development mode, and messaging providers use test numbers or sandbox templates in staging, so staging never reaches real customers.

## Global and app settings

- **Global** (portal level): shared accounts used by every app (store accounts, code hosting, team chat, domain registrars and DNS) and default staging and production settings for services.
- **App** (inside each app): which services the app uses, and for each one either **inherit** the global settings or **customize** them. In a customized integration, blank fields inherit the global value per field.
- Create apps through the portal's wizard, which records the app's services, domains and Slack channel and passes the required environment variables to the create-app skill.

## Catalog

Integrations are grouped into groups and slots (sub-categories). In each slot one integration per scope (global, or one app) is the **default**; the default that is also **active** is the one in use, and apps receive it as `<SLOT>_PROVIDER` (for example `EMAIL_PROVIDER=postal`) for storage, email, SMS, WhatsApp, calls, maps, analytics and AI.

| Group | Integrations |
| --- | --- |
| Storage | Bunny Storage, ImageKit, Cloudinary, S3-compatible storage |
| Mobile stores | App Store Connect, Google Play Console, Expo (legacy; builds run in GitHub Actions with Gradle, Xcode and fastlane; see [Mobile builds, CI and releases](Build.md)) |
| Code | GitHub, GitLab, Bitbucket |
| Communications | Team chat: Slack, Discord, Telegram. Email: Postal (HTTP API and SMTP, required by [Email](EMAIL.md)), SMTP, Gmail, SendGrid, Resend, Mailgun, Brevo, Postmark. SMS: MSG91 (SMS and OTP with DLT templates), Twilio SMS, Fast2SMS. WhatsApp: AiSensy, Wapi, WhatsApp Cloud API, WATI. Calls: Vobiz, Twilio Voice, Exotel |
| Maps | Google Maps Platform, Mapbox, MapTiler, HERE, TomTom |
| Social media | Facebook, Instagram, Threads, LinkedIn, YouTube, X |
| Domain control | Cloudflare, Hostinger, GoDaddy, DigitalOcean |
| Analytics | Google Analytics 4, Mixpanel, PostHog, Amplitude, Microsoft Clarity, Plausible |
| AI | OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral AI, Groq, xAI, OpenRouter |
| Infrastructure | DNS configuration, MongoDB (the app database, required by [Database](DATABASE.md)), Server (SSH deploy) |

Deployment-only values, such as the SSH key, host key and server folder, go only to the app's GitHub environments for the deployment pipeline. They are never written to the app's `.env` files and app code never reads them.

Add a new integration by adding a definition to the portal catalog (`core/portal/server/catalog/`) with its slot, fields, environment variable names and, where the provider allows, a read-only connection test.

## Variables and secrets

- Name variables in upper snake case with the provider prefix (`MSG91_AUTH_KEY`, `GA_MEASUREMENT_ID`). The catalog is the source of truth for names.
- Store secrets encrypted in the portal and in each app's GitHub **environment** secrets (`<slug>-staging`, `<slug>-production`) in the shared repository. Store non-secret values as environment variables. Never commit `.env` files; commit `.env.example` only.
- Mark a value public only if it is designed to be embedded in clients (restricted Maps client key, GA measurement ID, Meta app ID, LinkedIn client ID, domains). Public values are also exported with the `PUBLIC_` prefix (`PUBLIC_GA_MEASUREMENT_ID`): the Astro website and the React web app read them at build time, and the release workflow passes them to the mobile build, where BuildKonfig compiles each one the app declares into a generated `BuildKonfig` field. Everything else stays on the server. The portal still exports public values as `EXPO_PUBLIC_*`; the release workflow accepts both prefixes.
- Validate configuration at startup and fail fast on missing required values: a typed config struct in the Rust server, Zod in `ui/web/` and `website/`, and a typed config object built from `BuildKonfig` in the mobile app (fail the Gradle build when a required public value is missing in a release build).
- Rotate credentials at least yearly and immediately after suspected exposure, per [Security](SECURITY.md).

## Connection tests

Test every integration after each change and before each production release. Tests must be read-only where the provider allows it (token verification, balance or profile lookups, geocoding, DNS lookups). When a provider has no read-only check (for example AiSensy), the portal marks the integration as unverified until a live test message to a team number succeeds.

## Domains and DNS

- Each environment has its own web and API hosts. Prefer single-level names under the root domain (`petcare.example.com`, `petcare-api.example.com`, `petcare-staging.example.com`) so Cloudflare's Universal SSL certificate covers them; deeper names need an advanced certificate.
- Manage records through the portal's DNS plan and apply, which only creates and updates records and never deletes them. Add Postal's SPF, DKIM, return-path and DMARC records as additional records, per [Email](EMAIL.md) and [SSL/TLS Certificates](SSL.md).
- Production DNS changes require typing the app name to confirm.

## Messaging rules

- SMS through MSG91 uses DLT-registered sender IDs and templates for Indian numbers. WhatsApp through AiSensy uses approved templates and the user's opt-in.
- Send OTPs and transactional messages from the server only, with rate limits per user and per number, idempotency keys and delivery status tracking, per [API reliability](API_RELIABILITY.md) and [Authentication and Authorization](AUTH.md).
- Record marketing consent per channel (email, SMS, WhatsApp) and honour opt-outs immediately, per [Privacy Compliance](PRIVACY_COMPLIANCE.md).
