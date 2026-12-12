# Legal portal

Documents and their versions, contracts, policies with acceptance logs, consent forms, grievances and the grievance officer, appeals, and compliance tasks.

## Modules (portal.json)

| Module | What it holds |
| --- | --- |
| documents | Legal documents: number (`DOC-000001`), type from a grouped list or any other, category, wording, active switch, signatories and signature images. Locked once signed. |
| document-versions | Each earlier wording of a document, with who replaced it. At most 50 per document. |
| contracts | Contracts: number (`CTR-000001`), counterparty, type, status, value, term, wording, signatures. Created as a draft when a CRM deal is won (reaction). |
| policies | Policies and consent forms (category `consent`): slug, status, whether people must accept them, wording and its fingerprint (sha-256), and the last change notice. |
| policy-versions | Each earlier wording of a policy, kept with its own author and fingerprint. |
| acceptances | Who accepted which policy in which wording: one record per person, policy and fingerprint. |
| notices | One change notice per person, queued for the Communications portal to send (its reaction on `legal.notices.created` makes an email; the reaction here on `communications.messages.updated` copies sent or failed, `sentAt` and `error` back). |
| grievances | Grievance tickets (`GRV-000001`): who raised them, how, the status and resolution. |
| grievance-officer | The one grievance officer the organization publishes. |
| appeals | Appeals (`APL-000001`) against an action taken on an account; accepted or denied once. |
| compliance | Compliance tasks by regulation and due date. |

Pages: Documents, Contracts, Policies, Consents, Acceptance log, Grievances, Grievance officer and Appeals are custom pages (`web/src/`). Document history, policy history, notices and compliance use the generic module pages.

## Extension API (`server/`, under `/api/o/{org}/legal`)

| Route | What it does |
| --- | --- |
| `POST documents` | Create a document with the next number |
| `PUT documents/{id}` | Edit an unsigned document; a change of wording keeps the old one as a version |
| `DELETE documents/{id}?version=` | Delete a document (soft): any member an unsigned one, only owners and admins a signed one |
| `POST documents/{id}/active` | Switch a document on or off |
| `POST documents/{id}/clone` | Copy a document ("Copy of …"), unsigned, without its history |
| `GET documents/{id}/versions` | Earlier wordings, newest first |
| `POST contracts`, `PUT contracts/{id}` | Create a contract with the next number; edit an unsigned one |
| `POST contracts/{id}/archive` | Archive a contract (signed ones too) |
| `POST sign/{documents or contracts}/{id}` | Sign as the signed-in person. Full name, designation, initials (at most 12) and an uploaded signature image are required; the date is the server's. Once nobody listed is left unsigned the record locks, and a draft contract becomes active. |
| `POST policies`, `PUT policies/{id}` | Create a policy (slug from the title when none is given, unique); edit one, keeping the old wording as a version. A consent form needs a title of at most 160 characters and at least 20 characters of text. `notify: true` (owners and admins) queues a notice for everyone who accepted it. |
| `GET policies/{id}/versions` | Every wording, newest first, numbered from 1 |
| `GET policies/{id}/reach` | How many people a change notice would reach |
| `POST policies/{id}/notify` | Owners and admins: queue a change notice, once per wording |
| `POST acceptances` | Record that someone accepted the current wording of published policies; the same wording again refreshes the record |
| `GET acceptances/{id}/detail` | The accepted wording, the policy's history, the person's other acceptances and what they still have to accept |
| `GET`, `PUT grievance-officer` | Read the officer; owners and admins publish it |
| `POST grievances` | Log a grievance (phone optional only when it came by email) |
| `POST grievances/{id}/status` | Owners and admins: change the status; closing stamps when and by whom |
| `POST appeals` | Log an appeal (a points deduction must be negative) |
| `POST appeals/{id}/decide` | Owners and admins: accept or deny, once; a denial needs a note |

Every module but `compliance` is `"writes": "extension"`: the generic records API and MCP refuse to create, change,
delete or restore its records (403), so the signing lock, numbering, versions, acceptances once per wording and
appeals decided once cannot be bypassed. Only the routes above (and the reactions) write them; the generic module
pages for document history, policy history and notices are read-only.

Numbers are never reused: the next one counts from the highest ever handed out, deleted records included.

## Known gaps

- No PDF rendering of documents: the detail page prints the wording.

## Tests

- `server/src/rules.rs`: unit tests for every rule (numbers, fingerprints, slugs, signatures, policy history, acceptances, grievances, appeals).
- `server/src/tests.rs`: the routes end to end against MongoDB (`TEST_MONGODB_URI`).
- `web/src/*.test.tsx`: every custom page (`npx vitest run --root portals/legal/web` from `core/platform`).
