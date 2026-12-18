# HR portal

The HR desk: people, pay, leave and payroll. Only the organization's owners and admins use it. Members get their own record, payslips and leave on the Employee portal.

## Modules (portal.json)

| Module | What it holds |
| --- | --- |
| employees | One record per person. Holds job, manager (`ref`), exit fields, bank details (only the masked number, `bankAccountMasked`; see "Bank account numbers"), PAN and UAN, plus `leaveBalances` (JSON kept up to date by the extension). |
| employee-history | Every hire, job change, exit, cancelled exit, rehire, pay change and bank change, with what changed. |
| compensation | Pay revisions: `lines` (JSON `{label, kind: earning, deduction or employer, amount, targetLinked}`), totals, CTC and the date each revision takes effect. |
| team-structures, team-seats | Org-chart editor: seats form a tree. Each seat is filled, vacant or optional and has a monthly cost. |
| leave, leave-types, holidays, leave-adjustments | Leave requests come in from the Employee portal. HR also keeps the leave types, holidays and manual balance changes. |
| payroll-runs, payroll-lines | One run per month. Each run has one line per employee, with breakdown, adjustments, holds, issues and published status. |
| bank-requests | Bank-detail changes people ask for on the Employee portal, with a proof file. `accountNumber` holds the masked number; the full one is in the vault. |
| targets, candidates, reviews | Monthly targets, the hiring pipeline (every careers-page application from the Website portal arrives as an `applied` candidate) and reviews. |
| settings | Employee codes, notice and probation defaults, departments and locations, weekly offs, leave-year start, backdating, pay timing and pay day, and the salary template. |

Modules whose records follow the rules below are `"writes": "extension"`: employees, employee-history,
compensation, leave, leave-adjustments, payroll-runs, payroll-lines, bank-requests and settings. The generic records
API and MCP refuse to write them (403), so payslips, pay, decisions and bank details only change through the routes
below (and the reactions). Team structures and seats, candidates, reviews, targets, leave types and holidays stay
plain records.

## Reactions (events in)

- `employee.leave-requests.created` creates a `leave` record. `employee.leave-requests.updated` with status `cancelled` cancels it.
- `employee.bank-changes.created` creates a `bank-requests` record. `proofUrl` is `$file.proof`.
- `employee.profiles.updated` (when `contactUpdatedAt` changes) updates the contact fields on `employees`.
- `employee.targets.updated` (when `submittedAt` changes) marks the target `submitted`.

The extension also listens to the leave-request events and refreshes that person's `leaveBalances`.

## Extension API (`server/`, all under `/api/o/{org}/hr`)

| Area | Routes |
| --- | --- |
| Overview | `GET overview` |
| Settings | `GET` and `PUT settings` |
| People | `POST hire`<br>`GET employees/{id}/profile`<br>`POST employees/{id}/{job, personal, bank, exit, exit/cancel, rehire, compensation}`<br>`DELETE compensation/{id}` |
| Leave | `GET leave/balances?year`<br>`POST leave/adjustments`<br>`POST leave/{id}/decision` |
| Bank requests | `POST bank-requests/{id}/decision` |
| Bank numbers (owners and admins) | `POST employees/{id}/bank/reveal`<br>`POST bank-requests/{id}/reveal` |
| Payroll runs | `GET` and `POST payroll/runs`<br>`GET` and `DELETE payroll/runs/{id}`<br>`POST payroll/runs/{id}/{recompute, approve, return, release}` |
| Payroll lines | `POST payroll/lines/{id}/adjustments`<br>`DELETE payroll/lines/{id}/adjustments/{index}`<br>`POST payroll/lines/{id}/{hold, unhold}` |

Nobody in HR decides about themselves: their own bank change or account, pay, leave, leave balance and salary line (adjustments, hold) answer 403 and wait for another owner or admin. When the organization has no other owner or admin, they may.

Members get 403 on every route. Only the organization's owners and admins (and platform admins) can use the two reveal routes to see full account numbers.

### Bank account numbers

- Full account numbers are sealed at rest with AES-256-GCM (`portal_engine::seal`, shared with Integrations) in the `_bank_vault` collection, bound to the organization, module and record (`<org>|employees|<id>`), so a copied value does not open anywhere else.
- The key is `HR_SEAL_KEY`: 32 random bytes, base64 (`openssl rand -base64 32`). The portal does not start without it; `PORTAL_DEV=1` uses a fixed development key. Losing the key loses the stored numbers (HR re-enters them).
- Records keep only the masked tail (`•••• 9012`): `employees.bankAccountMasked`, and a bank change's `accountNumber`. The Employee portal sends that number sealed with `BANK_TRANSIT_KEY` (the same key in both portals, required here too); the extension opens it and puts it in the vault.
- Hiring, `POST employees/{id}/bank` and approving a bank change seal the new number. At start, numbers left in plain text by earlier versions are sealed and removed from the records.
- Every reveal is written to `_bank_reveals` (who, when, which record) and to the employee's history (`bank-revealed`), so it also reaches the Logs portal.
- The web shows the masked number with a Reveal button for owners and admins.

### Rules (in `server/src/rules`)

The calculation rules are pure functions, each with unit tests that use the reference numbers.

- **Money:** amounts are counted in paise and stored in rupees.
- **Compensation:** totals and CTC. A revision applies from its start date.
- **Leave:**
  - Leave years can start in any month.
  - Quotas are granted yearly or monthly, and mid-year joiners get a share.
  - Unused leave carries forward up to a cap.
  - Pending days are left out of the closing balance.
  - Weekly offs and holidays are skipped. Working-day helpers live in `portal_engine::calendar`.
- **Payroll:**
  - Pay is prorated by the days someone is employed in the month, at the revision in force each day.
  - Unpaid leave is taken out.
  - Target-linked pay is paid only after the target is reviewed.
  - Adjustments are added to a line.
  - Issues: `no-compensation`, `no-bank`, `negative-net` and `unsupported-currency` (pay set in another currency than the organization's) block payment. `pending-leave` and `target-not-reviewed` are warnings.
  - The pay date depends on the pay timing and pay day. The drafting window opens a set number of days before the pay day.
  - A run moves draft → approved → released. Only a draft can be edited or deleted. An approved run can be sent back with a note. Releasing a run publishes the payable lines, and the Employee portal turns them into payslips.
- **Exits:** a past last working day exits the person straight away; otherwise they serve notice. A scheduled exit can be cancelled. Only someone who has left can be rehired. An hourly sweep exits people whose last day has passed.

## Web (`web/src`)

The custom sections are:

- desk (overview)
- people (hire wizard, profile, job, exit and rehire dialogs, compensation)
- org-chart
- leave and leave balances
- payroll (runs, run page, line drawer)
- bank requests
- settings

Every page has a Vitest file next to it.

## Not ported, and why

- Some reference features are not part of dashapp: pods, clubs, venues, hosts, coins, accounts that were never recorded, and public share links.
- HR "release" publishes payslips. Finance's own release or return of the payroll it got from an approved run comes back
  through reactions on `finance.payroll.updated` (released: status and `releasedAt`; returned: back to draft with
  the note). A run Finance releases before HR does is marked released without publishing its payslips.
- "Today" is the UTC date.
