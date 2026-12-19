# Client portal

`client.dashapp.cloud`, and the **DashApp Client** app for Android and iOS (`app/`). A client organization of
DashApp sees:

1. **Dashboard**: active projects, what is outstanding and overdue, open tickets and tickets waiting for its reply, and
   the win rate, with banners for what needs attention.
2. **Projects**: status, progress (follows the done milestones), milestones, updates from the team, the project's
   invoices and tickets.
3. **Organizations**: the header's organization switcher (web) and the app bar's (app).
4. **Payments**: invoices (an issued invoice past its due day shows as overdue), "Pay online" when the invoice has a
   payment link, and "Report a payment" (UTR or transaction reference) that the team confirms or rejects.
5. **Support**: tickets (`T-0001`, …) with a live chat; a reply from the team marks the ticket "Waiting for you".
6. **Sales & marketing**: the organization's own CRM deals and leads and Marketing campaigns, measured against common
   B2B benchmarks over the last 90 days: win rate, sales cycle, velocity, pipeline coverage, lead conversion, budget
   used, cost per lead, CAC, ROAS, email open rate, click-through and unsubscribe rate, each rated good, fair or low.

The DashApp team (platform admins) uses the same screens with more on them: create projects and invoices, add
milestones and updates, confirm payments, plus the raw records under "Team records".

## How it is built

- `server/src/screens.rs` builds every page as an SDUI screen (format: `../../sdui/README.md`), checked with
  `dashapp_sdui::check` before it is sent. The web portal (`web/src/custom.tsx`, React + MUI) and the app render the
  same JSON, so a new screen ships to both without an app release.
- `server/src/lists.rs` answers the paged lists; `work.rs` holds every action (who may do it, the record change, the
  signal it publishes).
- `server/src/signals.rs`: each change publishes a signal (`ticket.message`, `invoice.updated`, `project.updated`,
  `insights.changed`, …) to `_client_signals` (kept a day); open screens long-poll `signals` and refresh what they show.
- `server/src/mirror.rs` keeps copies of the organization's CRM deals and leads and Marketing campaigns from their
  events (`crm.deals.*`, `crm.leads.*`, `marketing.campaigns.*`): portals never call each other. `analytics.rs`
  computes the figures from these copies.
- Every module is `"writes": "extension"`: the generic records API and MCP can read but not write them.

## Who may do what

| | Member | Owner or admin | DashApp team |
| --- | --- | --- | --- |
| See every screen, open tickets, chat | yes | yes | yes |
| Report a payment | | yes | yes |
| Create and change projects, milestones, updates, invoices; confirm payments | | | yes |

## API (`/api/o/{org}/client/…`)

| Route | |
| --- | --- |
| `GET nav` | Navigation with badges (unpaid invoices, tickets waiting for the client) |
| `GET screens/{route}` | dashboard, projects, project/new, project/{id}, payments, invoice/new, invoice/{id}, payment/{id}, support, ticket/new, ticket/new/{project}, ticket/{id}, insights |
| `GET lists/{name}` | projects, invoices, payments, tickets, updates, campaigns (`page`, `pageSize` ≤ 25, `q`, `status`, `project`, `invoice`) |
| `GET signals?after=&wait=` | The long poll |
| `GET insights` | The figures as JSON |
| `POST tickets`, `GET/POST tickets/{id}/messages`, `POST tickets/{id}/status` | Support |
| `POST projects`, `POST projects/{id}`, `POST projects/{id}/milestones`, `POST projects/{id}/updates`, `POST milestones/{id}/status` | Projects |
| `POST invoices`, `POST invoices/{id}/cancel`, `POST invoices/{id}/payments`, `POST payments/{id}/decision` | Billing |
| `POST invoices/{id}/razorpay` | A Razorpay payment link for what is still due (owners and admins); answers `url` |

**Paying online with Razorpay.** The account is set in the Tech portal (Payments, platform admins only). Its
`tech.payment-gateways.*` events carry the key id and the secrets sealed with `PAYMENTS_KEY`, which only Tech and Client
hold; this portal keeps the newest in `_client_gateway`. When it is on, an invoice shows "Pay ₹… with Razorpay": the
button makes (or reuses) a Payment Link and opens Razorpay's page. Razorpay confirms the payment twice, both signed
with HMAC-SHA256: the return to `GET /api/client/razorpay/return` (key secret) and the webhook
`POST /api/client/razorpay/webhook` (`payment_link.paid`, webhook secret). Whichever comes first books one confirmed
`razorpay` payment and settles the invoice. Each organization's own integrations stay in the Integrations portal.

Creating a project, invoice or ticket answers its `route`, which the screens navigate to.

**App sign-in.** The app opens `GET /api/client/app/handoff?state=<random>` in the system browser. Signed out, it goes
through DashApp sign-in and comes back; signed in, it redirects to `dashappclient://signed-in?token=…&state=…`. The app
checks `state` and sends the token as `Authorization: Bearer` (the engine accepts it like the SSO cookie).

## Tests

`cargo test -p portal-client` (the integration tests in `server/src/tests.rs` need MongoDB: `TEST_MONGODB_URI`);
`npm test -w @dashapp/web-client -w @dashapp/sdui` from `core/platform` (both fail below 100% coverage); the app: `app/README.md`.
