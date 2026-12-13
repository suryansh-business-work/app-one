# CRM portal

Leads, deals and contacts through the sales pipeline (crm.dashapp.cloud).

- `portal.json`: the records. Leads (one model for every kind of lead, told apart by **Lead type**), deals, contacts,
  calls, reminders, email templates, call scripts, broadcasts and their messages, lead research and email checks.
- `server/`: the `portal-crm` crate. The engine plus an extension for what the generic pages cannot do.
- `web/`: the portal's pages. The generic ones come from `@dashapp/platform-ui`; the custom sections are in `web/src/`.

## Leads

- **Lead type** (`leadType`): business, individual, partner, reseller, creator, community or other.
- **Pipeline stage** (`pipelineStage`): a stage key from the organization's own pipeline (Settings → Lead stages).
  Moving a lead through the extension also sets **Status** (`stage`: new, contacted, qualified, converted, lost), the
  field other portals and the KPIs read, and records the move in the stage history the funnel uses. A lead edited in
  the generic form changes neither.
- **Custom fields** (Settings → Custom fields) are per organization and may be limited to some lead types. Their
  values are stored as JSON in `customFields`.
- **Lead quality score**: one model per lead type (draft, published, archived versions). Criteria carry a weightage
  that adds up to 100, optional sub-criteria with points, required items (gates), automatic checks, bands and a
  minimum score to qualify. Evidence is recorded per item, by hand or by the checks: not a duplicate, has a phone,
  has a social profile, email passes the verifier, website opens. The score, band and qualification are written back
  to the lead. Publishing a model scores every lead of its type again.

## Extension API (`/api/o/:org/crm/...`)

| Route | What it does |
| --- | --- |
| `GET/PUT settings/stages` | The pipeline. PUT takes `reassign` (removed stage → stage) for removed stages that still hold leads. Owners and admins. |
| `GET/PUT settings/fields` | Custom lead fields. Owners and admins. |
| `GET/PUT settings/email` | Sender name, reply-to, signature, footer. Owners and admins. |
| `GET quality/:type`, `PUT/DELETE quality/:type/draft`, `POST quality/:type/publish`, `POST quality/validate` | Scoring models. |
| `GET quality/analytics` | Scores by type and band, top leads, cities, the weekly trend, missing evidence. |
| `GET leads/:id` | A lead with stages, fields, score, evidence, history, reminders, calls, scripts, templates, duplicates. |
| `POST leads/:id/stage`, `PUT leads/:id/custom`, `PUT leads/:id/evidence`, `POST leads/:id/checks` | Work on one lead. |
| `GET pipeline`, `GET dashboard`, `GET funnel` | The board, the leads dashboard and the funnel (`?type=&q=&owner=`). |
| `POST duplicates` | Leads that share a phone, email or website with the given values. |
| `POST research/:id/promote`, `POST research/:id/reject` | Add a candidate to the CRM (if it qualifies, or with `force`) or reject it. |
| `POST tools/move`, `POST tools/import`, `POST tools/verify` | Move leads between types (≤100), import rows (≤2000), verify emails (≤200 per call). |
| `POST templates/render` | Fill `{{ placeholders }}` for a lead or for given values. |
| `POST broadcasts/:id/preview`, `queue`, `cancel` | Who gets a broadcast; queue one Broadcast message per reachable lead; cancel. |

The email verifier asks a DNS-over-HTTPS endpoint (`CRM_DNS_URL`, default Cloudflare) whether the domain takes
mail. It does not open an SMTP connection.

## Who writes what

Broadcast messages (queued by `broadcasts/:id/queue`, their status set by Communications' result) and email checks
(the verifier's results) are `"writes": "extension"`: the generic records API and MCP refuse to write them (403).
Stages, custom fields, email settings and quality models live in the extension's own collections and change only
through its routes. Everything else is a plain record.

## Broadcasts

Queueing creates **Broadcast messages** with status `queued`. Sending them is the Communications portal's job: a
reaction there on `crm.broadcast-messages.created` turns each into a message. The CRM's reaction on
`communications.messages.updated` copies the status back.

## Tests

- `cargo test -p portal-crm`: the calculations (quality score, stages and funnel, dashboard, analytics, rules), and the
  API end to end against MongoDB (`TEST_MONGODB_URI`) with a local DNS mock.
- `npx vitest run --root portals/crm/web` from `core/platform`: the custom pages.
