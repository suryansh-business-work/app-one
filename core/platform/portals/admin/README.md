# Admin portal

`admin.dashapp.cloud`: the organization's own settings. Members and their portal access come from the super-admin;
this portal shows them (Members, Members dashboard) and manages everything else.

## Sections

| Group | Section | Kind | What it does |
| --- | --- | --- | --- |
| People | Members | members | The engine's read-only member list. |
| People | Members dashboard | custom | Counts by role and portal, searchable list (`/members`). |
| People | Roles and permissions | custom (`roles`) | Roles with a level per portal (none, view, edit, manage). |
| People | Approvals | custom (`approvals`) | Requests from every portal; approve or deny (a denial needs a reason). |
| Organization | Departments, Locations, Policies, Partners | module | Plain records. Locations nest (`parent`). |
| Organization | Categories | custom (`categories`) | Three-level tree: super category, category, sub-category. |
| Membership | Plans, Benefits | custom | Plans and the benefits table that compares them (cells keyed by plan key). |
| Membership | Subscribers | module | Who subscribed to which plan. |
| Membership | Badges | custom (`badges`) | What members earn and the rule that gives each. |
| Email | Email validations | custom | Check an address; dashboard and log of checks. |
| Settings | Branding, App settings, Upload settings | custom | One settings record per organization (uploads: one per surface). |

## API (`server/src/routes.rs`, under `/api/o/{org}/admin`)

Reads need a member of the organization; writes need an owner or admin (or a platform admin), except raising an
approval. Roles, approvals, categories, the three settings modules and email validations are `"writes": "extension"`:
the generic module API refuses to write them, so their rules cannot be skipped.

| Route | Does |
| --- | --- |
| `POST roles`, `PUT roles/{id}` | `{ values, version? }`: name, key, description, status. A new role has no permissions; the key never changes and a system role keeps its name. |
| `PUT roles/{id}/permissions` | `{ permissions, version }`: levels per catalog portal; `none` is dropped; stores the JSON and the count. |
| `DELETE roles/{id}?version=` | Deletes a role; system roles stay (403). |
| `GET access?keys=a,b` | The strongest level per portal that these (non-archived) roles give. |
| `POST approvals` (any member) | `{ values }`: raises a request; it starts `pending`, asked by the caller, undecided. |
| `POST approvals/{id}/decide` | `{ decision: approve\|deny, notes, version }`. 409 once decided, 403 for your own request. |
| `GET/PUT settings/branding`, `GET/PUT settings/app` | The settings record, created on the first save; colours, links, formats, time zone and age are checked. |
| `GET settings/uploads`, `GET/PUT settings/uploads/{surface}` | Upload limits for `portals`, `mobile`, `web`: numbers are clamped, formats and presets cleaned, the default crop must be a preset. |
| `POST categories`, `PUT/DELETE categories/{id}` | Level rules for the parent, unique names among siblings, slug from the name; level and parent are fixed after creation; delete takes the branch. |
| `POST email-validations`, `POST email-validations/{id}/revalidate` | Runs the checks (syntax, MX, SMTP RCPT, catch-all probe, throwaway and role addresses) and logs a record. |
| `GET email-validations/stats?days=` | Totals by verdict, per day, per portal, and failing tests over 7 to 365 days. |

The rules live in `rbac.rs`, `approvals.rs`, `categories.rs`, `settings.rs` and `email.rs`, each with unit tests;
`tests.rs` runs the routes end to end against MongoDB (`TEST_MONGODB_URI`) with a fake mail verifier.

## Web (`web/src`)

One file per custom page with a `*.test.tsx` next to it; `schemas.ts` holds the form rules (the same messages the
server uses) and `api.ts` the calls. Run the tests with `npx vitest run --root portals/admin/web` from `core/platform`.
