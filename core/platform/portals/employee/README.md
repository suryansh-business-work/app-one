# Employee portal

Self-service for every member: their record, leave, payslips, bank details, targets and expenses. Most modules have an `owner` email field. Members see and change only their own records, and the engine stamps their email on what they create.

## Modules (portal.json)

| Module | Owner | Filled by |
| --- | --- | --- |
| profiles | email | HR (`hr.employees.created` and `.updated`). The person edits their contact details. |
| leave-requests | employee | The person. HR's decision comes back from `hr.leave.updated`. |
| payslips | owner | HR (`hr.payroll-lines.updated` with `published` = true) |
| bank-changes | owner | The person, with a proof file (PDF or image, up to 5 MB). HR's decision comes back from `hr.bank-requests.updated`. |
| targets | owner | HR (`hr.targets.*`). The person reports progress. |
| expense-claims | employee | The person. Finance's status comes back from `finance.expenses.updated`. |
| holidays, leave-types, work-rules | — | HR (`hr.holidays.*`, `hr.leave-types.*`, `hr.settings.*`). A deleted holiday is marked cancelled. |
| requests | — | Generic requests |

Every module except `expense-claims` and `requests` is `"writes": "extension"`: the generic records API and MCP
refuse to write them (403). People change them only through the routes below, and HR's records arrive through
reactions, so a member cannot forge a payslip, a leave decision or a bank change.

An expense claim is its owner's only until Finance decides: nobody sets its status here, and a claim that Finance
approved, rejected or paid cannot be edited or deleted (409).

A new bank account number is not kept here. The record holds its last four digits (`•••• 7777`) and `accountSealed`, the
number encrypted with `BANK_TRANSIT_KEY` (32 random bytes, base64), which only this portal and HR hold; `deploy.sh`
creates it. The portal does not start without it; `PORTAL_DEV=1` uses a development key.

## Extension API (`server/`, under `/api/o/{org}`)

| Route | What it does |
| --- | --- |
| `GET me` | My record, balances, work rules, leave types and number of reports |
| `PUT me/contact` | Update my contact details |
| `POST me/leave/preview` | Count the working days a leave request would take |
| `POST me/leave` | Apply for leave |
| `POST me/leave/{id}/cancel` | Cancel my leave |
| `GET me/records/{module}` | My own records of an owned module |
| `GET me/team` | Managers only: their team's pending leave |
| `GET me/calendar` | Team calendar |
| `POST me/targets/{id}/submit` | Report on a target |
| `POST me/bank-changes` | Ask HR to change my bank details |

Leave checks:

- The leave type must be active.
- Half days are allowed only where the type allows them.
- Backdating is limited.
- The request must not overlap other leave.
- The person must have enough balance.

Weekly offs and holidays are skipped.

## Web (`web/src`)

Custom pages:

- my record
- leave (mine and my team's)
- team calendar
- targets
- payslips
- bank change
- expenses (editable while a draft)

Each page has a Vitest file.

## Notes

- `expense-claims` now has a required `employee` email field (the owner), so older records without it need that field filled in.
- Finance has a new reaction, `employee.expense-claims.updated` with `submitted`, so a draft that is submitted later still reaches Finance.
- Expense editing is gated only in the UI: a member can still change a submitted claim through the generic module API
  (expense claims stay generic until the extension has routes for them).
