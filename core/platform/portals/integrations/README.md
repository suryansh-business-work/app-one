# Integrations portal

`integrations.dashapp.cloud`: the organization connects its WhatsApp, SMS, sign-in code, calling, email, Slack,
social and maps providers once, and every portal sends through them. Credentials are encrypted at rest
(`vault.rs`); the provider list and its connect forms come from `providers.json`.

## How sending works

A portal saves a request record with status `queued`. Integrations listens for these (`dispatch.rs`):

| Request | Channel | Connection picked |
| --- | --- | --- |
| `<portal>.messages` (communications, workflows, agents) | email, sms, whatsapp | The connection kept for the asking portal, else the slot's default. |
| `communications.slack-messages` | slack | The Slack connection; the message's channel, else the connection's default channel. |
| `communications.otp-logs` | otp | The MSG91 OTP connection only. |
| `crm.calls` | call | A calling connection: the agent's phone rings first, then the customer. |
| `marketing.posts` | post | The connection of the post's network. |
| `marketing.customer-notifications` | push | App push (`fcm`) for device tokens, Browser push (`web-push`) for browser subscriptions. |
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

### What a message may carry

Every field is optional and read from the request record's values:

| Field | Channel | What it is |
| --- | --- | --- |
| `cc`, `bcc` | email | Addresses: a list, or text separated by commas or semicolons. |
| `replyTo` | email | One address. |
| `attachments` | email | `[{"url": "…"}]`, the same as JSON text, or one address per line. Only https addresses of this platform's portals (`https://<portal>…/api/…`) are read, at most 10 files and 7 MB together; nothing else is fetched, redirects and private addresses are refused. |
| `unsubscribeUrl` | email | An https address; sent as `List-Unsubscribe` with one-click `List-Unsubscribe-Post`. It must answer a POST. |
| `template` | whatsapp, sms | The template's name or the provider's id. |
| `templateLanguage` | whatsapp | Its language; blank is the connection's own, then the one the template has. |
| `mediaUrl` | whatsapp | The picture, video or document on top of the template (or of a plain message). |
| `variables` | whatsapp | Values by name or number, as an object or JSON text. Without it, each line of `body` fills the next one. |

Microsoft 365 lets no app set `List-Unsubscribe`: the email goes out without it, so keep a link in the text. Mailflare
takes no CC, BCC or files (such an email fails with that reason) and no reply-to or unsubscribe header. An HTML body goes out as HTML, except through Mailflare.

### Sent once, tried again

Each request is claimed (`_sends`, kept 4 days) before its provider is called, so a repeated event or a restart never
sends twice. When the provider surely took nothing (not reached, busy, "too many requests"), it is tried again after 1, 5,
15, 60 and 180 minutes (a sign-in code after 20 and 60 seconds, a call never). The delivery is `retrying` meanwhile, and
`cancelled` when the request was withdrawn. With no clear answer the provider may have taken it: the delivery fails,
says so, and is not repeated.

## Delivery reports and incoming messages

`POST /api/inbound/{connection}/{token}` takes both. The address is under More → **Receive messages and reports** (or
**Receive reports**) of a connection; Twilio, Plivo, Vonage and Exotel are told it with every message, so nothing is set up there.

| Providers | Reports | Signature |
| --- | --- | --- |
| Meta, WAPI | sent, delivered, read, failed | `X-Hub-Signature-256` with the app secret |
| WATI, Gupshup | sent, delivered, read, failed | None: the secret in the address |
| Interakt, AiSensy | sent, delivered, read, failed | HMAC with the webhook secret |
| Twilio, Plivo (SMS), Vonage | delivered, failed | The provider's own, with the auth token or signature secret |
| MSG91, Exotel, Plivo (calls) | delivered, failed; how a call ended | None: the secret in the address |
| SendGrid, Resend, Mailgun, Postal | delivered, opened (read), bounced, dropped | The provider's own key |
| Postmark, Brevo | delivered, opened (read), bounced | None: the secret in the address |

Signatures are compared in constant time; a wrong one is refused with 403. Posts are limited to 256 KB and to a number
per minute and address. A report finds its delivery by the provider's message id and changes it like a "sent" does, so
the asking portal hears `integrations.deliveries.updated` with `status`, `error`, `deliveredAt`, `readAt`,
`provider` and `reference`, and `source` naming its record. Statuses only move forward (sent, delivered, read; failed
is final); a report that comes before its delivery waits for it up to 2 days.

Every post is logged (`_webhooks`, 14 days) with shortened numbers and no text. Its body is kept sealed for 72 hours, only
to read it again (**Read again**, `replay_webhook_post`). Requests to providers are logged too (14 days), without keys,
numbers, queries or bodies.

## Events for other portals

| Event | When | Values |
| --- | --- | --- |
| `integrations.templates.created`, `.updated`, `.deleted` | The provider's WhatsApp templates changed; all again (as `.updated`) on `platform.snapshot.requested` from communications, marketing, workflows or agents | `name`, `templateId`, `language`, `category` (marketing, utility, authentication, other), `status` (approved, pending, rejected, paused, disabled, other), `reason`, `header` (none, text, image, video, document, location), `headerText`, `body`, `footer`, `buttons`, `variables` (how many), `variableNames`, `provider`, `connection`, `connectionName` |
| `integrations.alerts.created` | A working connection stopped working or works again, its sign-in ends within days, or its credit is low | `kind`, `title`, `message`, `connection`, `connectionName`, `provider`, `slot`, `isDefault`, `link` |
| `integrations.push-tokens.expired` | A push service no longer knows a device | `device`, `reason`; `source` is `marketing.push-devices:<id>` |

Templates are read every 6 hours, when Meta says one changed, and on **Read templates now**. A message naming a template
that is refused, paused, still in review, missing its file or given too few values fails with that reason before WhatsApp is
asked; a template not in the list is sent as it is.

Push devices come from `marketing.push-devices.*`; their tokens are kept sealed here. A browser gets a push without
content, and the site's service worker then fetches the newest notification.

## Is every connection well

Working connections are tested once a day (not those whose test costs something). `GET /attention` lists what needs a
person, worst first. `GET /connections/{id}/diagnostics` checks everything about one connection without calling its
provider. The credit limit for the low-credit alert is a field of the connection.

## API (`/api/o/{org}`)

Reading connections and `attention` is open to members; everything else asks for an owner or admin.

| Route | What it does |
| --- | --- |
| `GET, POST /connections`, `PUT, DELETE /connections/{id}` | The connections; secrets are never in an answer. `notes` and `portals` (kept for these portals alone) are part of the body |
| `PUT /connections/{id}/default`, `/active` | Default of its slot; on or off |
| `POST /connections/{id}/test`, `/send`, `/upload`, `/authorize` | Test, one real send, one upload, sign-in. 30 tests and 10 sends per person and minute |
| `POST /connections/{id}/inbound` | The address for reports and messages; `{"renew": true}` makes a new one |
| `GET /connections/{id}/diagnostics`, `GET /attention` | What is wrong, and where |
| `GET /webhooks?connection=&result=&limit=`, `POST /webhooks/{id}/replay` | What providers posted |
| `GET /calls?connection=&failed=&limit=` | Requests to providers |
| `POST /connections/{id}/templates/sync` | Read the WhatsApp templates now |
| `GET /connections/{id}/balance`, `/call-records?page=&number=` | The carrier's credit and calls |
| `POST /connections/{id}/code` | `resend` or `check` a sign-in code (MSG91 OTP) |

## MCP tools

`list_providers`, `list_connections`, `list_connections_needing_attention`, `diagnose_connection`, `test_connection`,
`set_default_connection`, `switch_connection`, `list_webhook_posts`, `replay_webhook_post`, `list_provider_calls`,
`sync_whatsapp_templates`, `get_carrier_balance` and `list_carrier_calls`, for owners and admins. No tool takes or shows a
key; making another connection the default and switching one on or off ask for a confirmation.

## Providers added for Communications

| Provider | Category | Test | Send |
| --- | --- | --- | --- |
| Slack (`slack`) | chat | `auth.test` with the bot token | `chat.postMessage`, then `chat.getPermalink` for the link |
| MSG91 OTP (`msg91-otp`) | sms | Today's widget analytics report | Widget `sendOtp` (MSG91 makes and checks the code; the request id is the reference) |

Both answer refusals with HTTP 200 (`ok: false`, `type: "error"`, `status: "fail"`); those are failures with the
provider's reason. Adapters run against a local mock in `mock_tests.rs`.

## Web (`web/src`)

Connections with what needs attention, the connect form, Send a test (`SendTestDialog.tsx`: a channel for Slack, a phone
and then the code for an OTP widget, a token for push), where to enter the address for reports (`ReceiveDialog.tsx`) and the
logs of one connection (`LogDialogs.tsx`: diagnostics, webhook log, provider calls, call records). Run the tests with `npx vitest run --root portals/integrations/web` from `core/platform`.
