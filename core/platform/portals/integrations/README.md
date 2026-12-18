# Integrations portal

`integrations.dashapp.cloud`: the organization connects its WhatsApp, SMS, sign-in code, calling, email, Slack,
social and maps providers once, and every portal sends through them. Credentials are encrypted at rest
(`vault.rs`); the provider list and its connect forms come from `providers.json`.

## How sending works

A portal saves a request record with status `queued`. Integrations listens for these (`dispatch.rs`):

| Request | Channel | Connection picked |
| --- | --- | --- |
| `communications.messages` | email, sms, whatsapp | The default connection of that category usable by the portal. |
| `communications.slack-messages` | slack | The Slack connection; the message's channel, else the connection's default channel. |
| `communications.otp-logs` | otp | The MSG91 OTP connection only. |
| `crm.calls` | call | A calling connection: the agent's phone rings first, then the customer. |
| `marketing.posts` | post | The connection of the post's network. |
| `<portal>.ai-requests` | ai | The default AI connection usable by the portal (OpenAI, Claude, Gemini and the others in `ai.rs`). |
| `<portal>.lookup-requests` | lookup | The default web search (Serper, SerpApi) or email check (Reacher, ZeroBounce) connection usable by the portal (`lookups.rs`). |

An AI request is answered with the event `integrations.ai-answers.created` (the text, model and tokens, or why it
failed). The `deliveries` record keeps the feature, model, tokens and outcome, never the prompt or the answer. Answers
run outside the event loop, a few at a time, so a slow model does not hold up email or WhatsApp.

A lookup is answered the same way, with `integrations.lookup-answers.created`: every provider's answer in one shape
(`portal_engine::lookups`), or why it failed with the provider's HTTP status. Its delivery keeps who asked and how it
ended, never what was looked up. The kind `status` says which lookups the portal may use, and is not logged.

Every send writes a `deliveries` record whose `source` is the request; the requesting portal's reactions copy the
result back. `deliveries` is `"writes": "extension"`: only the dispatcher writes it, the generic records API and MCP
answer 403 to writes, so the delivery log cannot be forged. Providers that send one thing only (`msg91-otp`) are never picked for a plain message of their category.
An email body written as HTML (a rendered template) goes out as HTML through Gmail, Microsoft 365, SMTP, SendGrid and
Resend; Mailflare sends it as text.

## Providers added for Communications

| Provider | Category | Test | Send |
| --- | --- | --- | --- |
| Slack (`slack`) | chat | `auth.test` with the bot token | `chat.postMessage`, then `chat.getPermalink` for the link |
| MSG91 OTP (`msg91-otp`) | sms | Today's widget analytics report | Widget `sendOtp` (MSG91 makes and checks the code; the request id is the reference) |

Both answer refusals with HTTP 200 (`ok: false`, `type: "error"`, `status: "fail"`); those are failures with the
provider's reason. Adapters run against a local mock in `mock_tests.rs`.

## Web (`web/src`)

Connections, the connect form and Send a test (`SendTestDialog.tsx`: a channel for Slack, only the phone for an OTP
widget). Run the tests with `npx vitest run --root portals/integrations/web` from `core/platform`.
