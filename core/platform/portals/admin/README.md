# Admin portal

`admin.dashapp.cloud`: the people of an organization and its settings. Who is a member, with which role and portals, is
owned by the super-admin: Admin asks for a change, keeps the request, the reason and the history, and marks it done when
the super-admin's event says it is applied. The person's details and custom roles live here.

## Sections

| Group | Section | Kind | What it does |
| --- | --- | --- | --- |
| People | Members | custom (`member-profiles`) | Everyone with role, portals, details, what is missing and what waits; `/members/<email>` is the person's page (details, access, history). Plain members see a short list and can ask for portals. |
| People | Access changes | custom (`member-changes`) | Invites, access changes, suspensions, removals; waiting ones can be taken back. |
| People | Member history | custom (`member-history`) | What changed, who did it and why. Private values only say that they changed. |
| People | Members dashboard | custom | Counts by role, portal and department, and who needs attention. |
| People | Roles and permissions | custom (`roles`) | Roles with a level per portal (none, view, edit, manage). |
| People | Approvals | custom (`approvals`) | Requests from every portal; approve or deny (a denial needs a reason). Approving a request for portals also asks for that access. |
| Organization | Departments, Locations, Policies, Partners | module | Plain records. Locations nest (`parent`). |
| Organization | Categories | custom (`categories`) | Three-level tree: super category, category, sub-category. |
| Membership | Plans, Benefits | custom | Plans and the benefits table that compares them (cells keyed by plan key). |
| Membership | Subscribers | module | Who subscribed to which plan. |
| Membership | Badges | custom (`badges`) | What members earn and the rule that gives each. |
| Email | Email validations | custom | Check an address; dashboard and log of checks. |
| Settings | Branding, App settings | custom | One settings record per organization. |
| Settings | Upload settings | custom | Points to the Uploads portal, which owns and applies the rules. Values saved here before are shown read-only; nothing uses them. |

## API (`server/src/routes.rs`, under `/api/o/{org}/admin`)

Reads need a member of the organization; writes need an owner or admin (or a platform admin), except raising an
approval, asking for portals and changing their own contact details. Roles, people, approvals, categories, the three settings modules and email validations are `"writes": "extension"`:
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
| `POST categories`, `PUT/DELETE categories/{id}` | Level rules for the parent, unique names among siblings, slug from the name; level and parent are fixed after creation; delete takes the branch. |
| `POST email-validations`, `POST email-validations/{id}/revalidate` | Runs the checks (syntax, MX, SMTP RCPT, catch-all probe, throwaway and role addresses) and logs a record. |
| `GET email-validations/stats?days=` | Totals by verdict, per day, per portal, and failing tests over 7 to 365 days. |
| `GET members`, `GET members/{email}`, `GET members/{email}/history` | The people, one person and their history. Plain members get short lines about others, and no reasons about themselves. |
| `PUT members/{email}/profile` | `{ values, version?, reason? }`: own contact details for everyone, work details for owners and admins. |
| `PUT members/{email}/roles` | `{ roles, reason }`: the custom roles someone holds. |
| `POST member-changes`, `POST member-changes/{id}/cancel` | `{ action: invite\|access\|suspend\|restore\|remove, email, name?, role?, portals?, reason }`: asks for a change, or takes one back. |
| `POST access-requests` | `{ portals, reason }`: a plain member asks; it lands in Approvals. |

## Access rules (`access.rs`)

The pages and the MCP tools go through the same checks: nobody changes their own access, only an owner changes an owner or
makes one, an organization always keeps an owner (changes that wait count), one change per person waits at a time, and
every change needs a reason of 3 to 500 characters.

## Events

| Event | Use |
| --- | --- |
| `admin.member-changes.created` / `.updated` (sent) | A change of access that waits, or was taken back. |
| `superadmin.member.upserted` / `.removed` (read) | The access someone really has: settles the waiting change and adds a history line. |
| `superadmin.member-change.updated` (read) | `{ id, status: "refused", response }`: the change was refused. |

## MCP tools (`tools.rs`)

Members, their history, details and custom roles; access changes (need a confirmation); roles and permissions; deciding
approvals; organization settings; categories; checking an address. Every tool checks the caller's role on the server.

The rules live in `access.rs`, `people.rs`, `rbac.rs`, `approvals.rs`, `categories.rs`, `settings.rs` and `email.rs`, each with unit tests;
`tests.rs` runs the routes end to end against MongoDB (`TEST_MONGODB_URI`) with a fake mail verifier.

## Web (`web/src`)

One file per custom page with a `*.test.tsx` next to it; `schemas.ts` holds the form rules (the same messages the
server uses) and `api.ts` the calls. Run the tests with `npx vitest run --root portals/admin/web` from `core/platform`.
