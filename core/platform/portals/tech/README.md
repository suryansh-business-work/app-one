# Tech portal

Engineering issues, releases and incidents, plus the technical records an organization runs on. The definition
(`portal.json`) holds the records; the Rust extension (`server/src/`) adds the calculations and workflows; the web app
(`web/src/`) adds the custom sections.

## Modules

| Module | What it holds |
| --- | --- |
| `issues`, `releases`, `incidents` | Engineering work, versions shipped, outages (Support bug tickets become issues by reaction). |
| `status-reports` | Reports of something not working, with screenshots. |
| `runtime-errors` | Errors, crashes and warnings the apps report. |
| `feature-flags` | Flags with a group (one level deep), rollout share, environments and email/domain targeting. |
| `package-updates` | Declared dependency ranges against the newest published version. |
| `env-keys` | Configuration keys per service and environment, by name only. Values are never stored. |
| `domains`, `dns-records`, `ssl-certificates` | Registrations, records (staging twins are named `staging.<host>`; a proxy target maps a host to a port), certificates. |
| `rate-limit-rules`, `blocked-clients` | Limits per surface, app, operation or path; callers a rule blocked. |
| `login-verifications` | Sign-in checks and the exceptions people ask for when one fails. |
| `deletion-requests` | Account deletions, each waiting the organization's retention days. |
| `backups` | Database backups: when each ran, its size and where it is kept. |

**The server itself is for dashapp's platform admins only.** Runtime health, package updates, environments, staging
hosts, port mapping, certificates, rate limits (with systems and blocked clients), backups and server keys describe the
one server every organization shares, so an organization's owners and admins do not see those sections and get 403 from
their routes and records. Of the settings they see and change only their own (deletions).

## Extension API (`/api/o/{org}/tech/...`)

| Route | Does |
| --- | --- |
| `GET/POST flags`, `PUT/DELETE flags/{id}`, `POST flags/{id}/toggle` | Flags with their effective state; key rules, one-level groups, a group with children cannot be deleted. |
| `GET flags/export`, `POST flags/import`, `POST flags/evaluate` | JSON file matched on keys; what one person gets and why (exclusions, targeting, stable rollout bucket). |
| `GET expiry` | Days left and level for domains (30/90 days) and certificates (14/30 days); warns when auto-renew is off. |
| `GET dns/staging?domain=`, `POST dns/staging/sync` | Production/staging host pairs; makes one host's staging records equal production's. |
| `GET dns/routes` | Hosts with a proxy target, as host, location, address and port. |
| `POST rate-limits/rules`, `PUT rate-limits/rules/{id}` | The rule editor's checks. |
| `POST rate-limits/test`, `POST rate-limits/simulate`, `GET rate-limits/systems`, `POST blocked/{id}/lift` | Which rules count a request; a rule played against request times (fixed window, sliding window, token bucket, cool-off); systems; lifting a block. |
| `GET settings`, `PUT settings/{rate-limits,authentication,deletions,backups}` | Organization settings (owners and admins change them). |
| `GET/POST deletions`, `POST deletions/{id}/complete`, `POST deletions/{id}/reject` | Requests scheduled by the retention days, with days remaining; closing them. |
| `GET backups/summary`, `POST backups/prune` | Last and next scheduled run at the organization's UTC offset, whether one is owed; expiring old scheduled backups. |
| `GET runtime?hours=` | Totals, per app, failing routes and operations, hourly or daily trend and releases in the window (1 to 720 hours). |
| `GET packages`, `POST packages/refresh`, `POST packages/check` | npm range grading (major, minor, patch, up to date, internal, unknown). |
| `GET verifications`, `POST verifications/{id}/decide` | Exception requests; decided once, never by the person who asked. |
| `GET environments` | Keys by service and environment: set, missing or not used. |
| `GET/POST/DELETE table-token`, `GET /api/tech/table/{org}/{module}?token=` | A personal token (stored hashed, shown once) that reads a module's records as its owner. |

| `GET secrets`, `POST secrets/{id}/reveal` | The server's keys (Server keys page): name, service, file, fingerprint; the value only on reveal. Platform admins only. |

Settings live in `tech_settings` (one document per organization) and tokens in `tech_table_tokens`.

## Server keys

Every password, key and token `deploy.sh` generated (database and RabbitMQ passwords, MCP tokens, `INTEGRATIONS_KEY`, `PAYMENTS_KEY`,
`HR_SEAL_KEY`, `FINANCE_SEAL_KEY`, `BANK_TRANSIT_KEY`, the sign-in signing key) for dashapp's platform admins. The keys belong to the whole server, so
organization owners and admins get 403. `deploy.sh` rewrites them on every deploy into `platform/tech-secrets.list`
(mode 400, owned by the container's user), mounted read-only at `TECH_SECRETS_FILE`. Values are read from that file
only when revealed and are never stored in the database; each reveal is logged in `_secret_reveals` and shown on the
page. Fingerprints (the first 12 hex characters of the value's SHA-256) let you match a key against a backup.

## Payments

The Razorpay account clients pay their invoices with in the Client portal, set by dashapp's platform admins only
(`GET/PUT /api/o/{org}/tech/payments`, module `payment-gateways`). The key secret and webhook secret are sealed with
`PAYMENTS_KEY` (AES-256-GCM) before they are saved, so the record, its events and the audit log hold only ciphertext,
and the page only says whether each is set. `deploy.sh` creates the key in `platform/tech.env` and copies the same line
into `platform/client.env`; the Client portal opens the secrets from the `tech.payment-gateways.*` events. In Razorpay,
add the webhook `https://client.dashapp.cloud/api/client/razorpay/webhook` with the event `payment_link.paid`.

## Tests

- `server/src/*.rs`: unit tests for every calculation; `server/src/tests.rs`: the API end to end (needs `TEST_MONGODB_URI`).
- `web/src/*.test.tsx`: the custom pages (`npx vitest run --root portals/tech/web` from `core/platform`).
