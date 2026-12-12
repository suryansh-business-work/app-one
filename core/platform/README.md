# DashApp organization portals

Fifteen independent portals, one per subdomain (`crm.dashapp.cloud`, `hr.dashapp.cloud`, …), for the client organizations
that the super-admin (`app.dashapp.cloud`, code in `core/portal`) creates. Each portal is its own microservice: its own
container, its own MongoDB database and database user, its own RabbitMQ queue and user. Portals never call each other;
they talk only through RabbitMQ events.

**Stack:** every portal's web app is React 19 + MUI 9 (Vite), built on the shared `@dashapp/platform-ui` package
(header with the organization switcher and search, app launcher, compact navigation, tables, boards, charts; light mode
by default, the website's design). Each portal's API server is Rust (axum, MongoDB, RabbitMQ via lapin, MCP via rmcp).
The header shows the selected organization's logo; the footer shows the dashapp.cloud logo.

```
core/platform/
  catalog/apps.json          every portal: id, name, group, host port, use case (the super-admin's Apps tree reads it too)
  engine/                    Rust library crate `portal-engine`: HTTP API, records, KPIs, SSO, events, MCP
  ui/                        npm package `@dashapp/platform-ui`: theme, shell, records screens (React + MUI)
  portals/<id>/portal.json   the portal's definition (data only)
  portals/<id>/server/       bin crate `portal-<id>`: `portal_engine::run(include_str!("../../portal.json"))`
  portals/<id>/web/          Vite app: renders `<PortalApp definition={portal.json} />`
  scripts/check-portals.mjs  validates every definition and the reactions between them
  Dockerfile, docker-bake.hcl  one image per portal: suryanshbusiness/dashapp-portal-<id>
```

## Portal definition (`portals/<id>/portal.json`)

```jsonc
{
  "id": "crm",                       // = catalog id
  "name": "CRM",                     // = catalog name
  "description": "One sentence shown under the portal name on the overview.",
  "modules": [Module, …],            // 1–4 (2–4 for business portals)
  "kpis": [Kpi, …],                  // at least one "featured"
  "widgets": [Widget, …],
  "sections": [Section, …],          // first is { "id": "overview", "label": "Overview", "kind": "overview" }
  "subscribe": ["#"],                // optional extra routing keys to receive (logs and analytics only)
  "store": "audit" | "stats",        // optional: logs keeps every event (audit), analytics counts them (stats)
  "reactions": [Reaction, …]         // optional: records this portal creates or updates from other portals' events
}
```

**Module** `{ id, name, singular, description, titleField, boardField?, unique?: [[field, …]], defaultSort: { field, dir }, fields: [Field] }`
- `id` lowercase-kebab, unique within the portal. Collection name in the portal's own database = `id`.
- `titleField` a required `text` or `email` field. `boardField` a `select` field: its options become board columns.
- `defaultSort.field` a field key, `createdAt` or `updatedAt`.

**Field** `{ key, label, type, help?, required?, options?, pattern?, patternMessage?, defaultValue?, list?, search?, filter?, currency? }`
- `key` camelCase; not `id orgId createdAt updatedAt createdBy updatedBy version deletedAt values source`.
- `type`: `text longtext email phone url number currency date datetime select multiselect tags boolean`.
- `options` (select, multiselect only): `[{ "value": "in-progress", "label": "In progress" }]`, values lowercase-kebab.
- `list` table column and board card line; `search` matched by the search box (text-like types);
  `filter` offered as a filter and indexed (select, multiselect, boolean); `currency` ISO code, required for currency.
- Values: `date` is `YYYY-MM-DD`; `datetime` is an ISO 8601 instant; currency ≥ 0, 2 decimals; multiselect and tags are
  string lists (≤ 30 items, tags ≤ 40 chars each); text ≤ 500, url ≤ 2000, longtext ≤ 10 000 characters;
  phone matches `^\+?\d[\d ()-]{6,19}$`.

**Kpi** `{ id, label, module, kind: count|sum|ratio, field?, where?: [Filter], of?: [Filter], format: number|currency|percent, hint, featured? }`
- `sum` totals a number/currency `field`; `ratio` = count(where) ÷ count(of), format percent.
- **Filter** `{ field, op: eq|ne|in|nin|lte|gte, value }`; `"$today"` (date fields only) is the viewer's date.

**Widget** `{ id, title, module, kind: group|trend, field, sumField?, chart: bar|line|doughnut, description, featured? }`
- `group`: records per option of a select, multiselect, tags or boolean field (or the sum of `sumField`).
- `trend`: records per day for the last 30 days by `createdAt` or a date field.

**Section** `{ id, label, kind: overview|module|members|events|activity, module? }`
- `module` sections list one module. `members` (admin only) lists the organization's members and their portal
  access, read from the super-admin. `events` (logs, `store: "audit"`) is the event stream. `activity`
  (analytics, `store: "stats"`) charts events per portal and per day.

**Reaction** — how portals work together without calling each other:
```jsonc
{
  "on": "crm.deals.updated",                                      // <portal>.<module>.<created|updated|deleted>
  "when": [{ "field": "stage", "op": "changed" }, { "field": "stage", "op": "eq", "value": "won" }],
  "action": "create",                                             // create | update
  "module": "invoices",                                           // a module of this portal
  "set": { "client": "$values.company", "amount": "$values.value", "status": "draft", "reference": "$title" }
}
```
`when` ops: `eq ne in changed` against the event's values. `set` values are literals or `$title`, `$actor`
(email of the person who made the change), `$id` (source record id), `$values.<key>`. `create` makes one record per
source record (re-delivery and repeats update it instead); `update` changes, in `module`, either the record this
portal created earlier from the same source record (its `source` is `<portal>.<module>:<id>` of the event), or the
record the event's own record came from (the event's `data.source` names this portal and module), and does nothing
if there is neither. So HR approving a leave that Employee sent updates the employee's request.

## HTTP API (every portal)

All JSON. Errors are `{ "error": "message", "fields"?: { "key": "message" } }` with 400, 401, 403, 404, 409 or 422.
Writes (POST, PUT, DELETE) need the header `x-portal-request: 1` and, when sent, an `Origin` equal to the portal's own.

| Method | Path | Answer |
| --- | --- | --- |
| GET | `/health` | `{ status: "ok", database: "ok", events: "ok"/"off"/"down" }` |
| GET | `/api/session` | `Session` (401 `{ error, login }` when not signed in) |
| GET | `/api/orgs/:org/logo` | the organization's logo image (cached; `?v=` busts) |
| GET | `/api/o/:org/summary?tz=&today=YYYY-MM-DD` | `{ kpis: KpiValue[], charts: ChartSpec[] }` |
| GET | `/api/o/:org/m/:module?q=&page=1&pageSize=25&sort=&dir=&f.<field>=&deleted=1` | `{ items: Record[], total, page, pageSize }` |
| GET | `/api/o/:org/m/:module/board?q=&f.<field>=` | `{ columns: [{ value, label, total, items: Record[] }] }` (≤ 50 per column, last column `value: ""` "Other") |
| POST | `/api/o/:org/m/:module` `{ values }` | 201 `Record` |
| GET | `/api/o/:org/m/:module/:id` | `Record` |
| PUT | `/api/o/:org/m/:module/:id` `{ values, version }` | `Record`; 409 `{ error, current: Record }` on a stale version |
| DELETE | `/api/o/:org/m/:module/:id?version=` | 204 (soft delete) |
| POST | `/api/o/:org/m/:module/:id/restore` | `Record` |
| GET | `/api/o/:org/members` (admin) | `{ items: [{ email, role, portals }] }` |
| GET | `/api/o/:org/events?q=&type=&source=&page=&pageSize=` (logs) | `{ items: EventRow[], total, page, pageSize }` |
| GET | `/api/o/:org/activity?days=30` (analytics) | `{ charts: ChartSpec[], totals: [{ source, name, count }] }` |
| POST | `/mcp` | MCP (streamable HTTP), `Authorization: Bearer <MCP_TOKEN>` |

`:org` is the organization's slug. `page` starts at 1; `pageSize` is 10, 25, 50 or 100.

```ts
type Session = {
  user: { email: string; name: string; admin: boolean };
  portal: { id: string; name: string };
  orgs: Array<{ slug: string; name: string; logo: string | null; role: 'owner' | 'admin' | 'member'; portals: string[] }>;
  apps: Array<{ id: string; name: string; group: string; summary: string; url: string }>;
  superadmin: { name: string; url: string };
  website: string;                       // https://dashapp.cloud/
  logout: string;                        // super-admin sign-out URL
};
// orgs: the organizations the user may open THIS portal in; portals: ids of portals the user may open there.
// logo: a URL on this portal ("/api/orgs/acme/logo?v=3") or null.
type Record = { id: string; values: { [key: string]: unknown }; createdAt: string; updatedAt: string;
  createdBy: string; updatedBy: string; version: number; deletedAt: string | null;
  source: string | null };              // "crm.deals:<id>" when a reaction made it
// percent values (KPIs and chart series) are fractions 0..1.
type KpiValue = { id: string; label: string; value: number | null; format: 'number' | 'currency' | 'percent'; currency?: string; hint: string };
type ChartSpec = { id: string; title: string; description: string; type: 'bar' | 'line' | 'doughnut';
  axis: 'category' | 'date'; labels: string[]; series: Array<{ key: string; label: string; data: number[] }>;
  format: 'number' | 'currency' | 'percent'; currency?: string };
type EventRow = { id: string; type: string; source: string; actor: string; occurredAt: string; title: string; data: unknown };
```

## Sign-in (SSO)

The super-admin signs people in. On sign-in it sets the cookie `dashapp_sso` (`Domain=.dashapp.cloud`, HttpOnly,
Secure, SameSite=Lax, 12 hours): an Ed25519 JWT with `iss: "app.dashapp.cloud"`, `aud: "dashapp-portals"`, `sub`,
`email`, `name`, `adm` (platform admin), `iat`, `exp`. Portals check it with the public key only. When it is missing or
expired, a portal answers 401 with `login: https://app.dashapp.cloud/sso?return=<url>`; the super-admin sends the person
back once signed in (`return` must be `https://*.dashapp.cloud/…` or `http://localhost:*`).

Who may open what:
- **Platform admins** (emails in the super-admin's `PORTAL_ALLOWED_EMAILS`) open every organization and portal.
- **Members** are invited by email to an organization with a role. Owners and admins open every portal of that
  organization; members open only the portals they were given.

## Events (RabbitMQ)

Topic exchange `dashapp.events` (durable), dead letters to `dashapp.dlx`. Each portal has the durable queue `<id>`
(dead letters to `<id>.dead`), prefetch 20, and remembers handled event ids in `_inbox` so a re-delivered event is
applied once. Every event:

```json
{ "id": "uuid", "type": "crm.deals.updated", "source": "crm", "orgId": "acme", "occurredAt": "2026-12-12T10:00:00Z",
  "actor": "asha@acme.com", "hops": 0, "data": { … } }
```

| Routing key | Sent by | `data` |
| --- | --- | --- |
| `superadmin.org.upserted` | super-admin | `{ slug, name, status, version, logo: { mime, data } or null }` |
| `superadmin.org.deleted` | super-admin | `{ slug }` |
| `superadmin.member.upserted` | super-admin | `{ org, email, role, portals, version }` |
| `superadmin.member.removed` | super-admin | `{ org, email }` |
| `platform.snapshot.requested` | a portal at start | `{ portal }`: the super-admin republishes every organization and member |
| `<portal>.<module>.created/updated/deleted/restored` | every portal | `{ id, title, values, changed: [keys], source }` |

Every portal binds `superadmin.#` and each `on` of its reactions; `subscribe` adds more (`#` for logs and analytics).
A portal writes events to `_outbox` in the same step as the record and a publisher sends them with confirms, so
nothing is lost while RabbitMQ is down. Events made by a reaction carry `hops + 1`; reactions stop at 3 hops.

## Run one portal locally

```bash
node scripts/check-portals.mjs                    # definitions are valid
npm install && npm run build -w portals/crm/web   # the web app
PORTAL_DEV=1 MONGODB_URI=mongodb://127.0.0.1:27017 cargo run -p portal-crm
```

`PORTAL_DEV=1` signs every request in as a platform-admin development user and adds an organization "demo"; it is
refused when `PUBLIC_ORIGIN` is https. Without `AMQP_URL` events are off and the portal still works on its own.

## Build and deploy

`Dockerfile` builds the Rust workspace and all web apps once, then one distroless image per portal
(`ARG PORTAL`): `/app/portal` serves the API and `/app/web`. The binary's `healthcheck` argument is the container
health check. `docker-bake.hcl` builds all of them; CI pushes `suryanshbusiness/dashapp-portal-<id>:<commit>`.

Production ([core/dashapp/deploy](../dashapp/deploy/)) runs one `portal-<id>` container per portal on
`127.0.0.1:<catalog port>`, plus `rabbitmq` and `platform-mongo`. `deploy.sh`, on the server:

- creates the SSO key pair (`sso/private.pem` only for the super-admin, `sso/public.pem` for the portals);
- writes `platform/<id>.env` per portal (its MongoDB and RabbitMQ passwords, `MCP_TOKEN`) once, mode 600;
- (re)creates each portal's MongoDB user (readWrite on `portal_<id>` only) and RabbitMQ user (only its own queues;
  it may publish only `<id>.*` and `platform.snapshot.requested`; the super-admin only `superadmin.*`);
- requests one certificate, `platform.dashapp.cloud`, for all portal hosts once every one of them resolves to the
  server, and only then enables `nginx/platform.conf`.

So a new portal host goes live in two steps: add its DNS A record, then run the deploy workflow on `main`.
Adding a portal: add it to `catalog/apps.json`, `portals/<id>/` (`npm run gen:web`, `node scripts/gen-servers.mjs`),
the bake matrix, and `deploy/regression.sh` tells you every deploy file still to update.
