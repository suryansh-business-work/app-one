# Finance portal

`finance.dashapp.cloud`. Money in, money out and the numbers on top of it. The records are defined in
`portal.json`. A Rust extension (`server/src/`) does the money work on those records, and custom pages
(`web/src/`) show it.

## Sections

| Section | What it does | Where |
| --- | --- | --- |
| Overview | KPIs and charts from `portal.json` | engine |
| Startup dashboard | Revenue, MRR/ARR, growth, gross and net profit, burn, runway, customers and payment health for a period, each compared with the period before. Cash in the bank, fixed costs, ad spend and any other figures are entered by hand. | `Startup.tsx`, `GET /finance/startup`, `startup.rs` |
| Expense dashboard | Ledger totals by repayment status, what is still owed to the people who paid, this month against last, and breakdowns by category, related type, project or client, who paid and repayment method, for what the ledger's filters choose | `ExpenseDashboard.tsx`, `LedgerFilters.tsx`, `GET /finance/ledger/dashboard`, `dashboard.rs` |
| Payment logs | Totals for a period (received, refunded, kept, pending, failed) that follow the search and filters, the list as a PDF, and every payment with its ids, the invoices it pays, its refunds and all that happened to it. Receipt as a PDF or by email; refund in full or in part. | `Payments.tsx`, `PaymentDetail.tsx`, `GET /finance/payments/{summary,pdf,:id}`, `payments.rs` |
| Failed payments | A case opens with the customer, the payment, the customer's proof and what happened. Review (approve or reject, with a note the customer reads and is emailed), then refund. An approval asks for the refund, so it also stands on the Refunds page; finishing either finishes both. | `FailedPayments.tsx`, `POST /finance/failed-payments/{id}/{review,refund}` |
| Refunds | Full or partial, every step with who and when. A refund is marked sent, paid back or failed, sent again, or dropped (its amount goes back to the payment). A paid-back refund tells the customer. | `Refunds.tsx`, `POST /finance/refunds/{id}/step` |
| Round-offs | What rounding bills up to a whole amount added, per payment and in total, by words, status and method. Each opens its payment. | `RoundOffs.tsx`, `GET /finance/round-offs` |
| Invoices | Lines with quantity, price, discount and tax; draft, issue, send, remind, cancel, copy; payments recorded or matched; PDF and a link without sign-in. A won CRM deal makes a draft. | `Invoices.tsx`, `InvoiceEditor.tsx`, `/finance/invoices...`, `invoices.rs`, `billing.rs` |
| Find a payment | Any id, reference, email or bank number across payments, invoices, refunds and money paid out | `Trace.tsx`, `GET /finance/trace` |
| Payouts | Payment-release requests: approve in full or in part, or reject. A shortfall over what was collected needs a funding note. Approved releases get the day the payout schedule gives them (`dueOn`), and are then marked paid; a failed one can be paid again (`outcome: "retry"`). What is due today, late and later stands on top. The payout schedule is set here too. | `Payouts.tsx`, `DueCard.tsx`, `FailedList.tsx`, `GET /finance/due` |
| Withdrawals | Decide (approve, approve part, reject, with an acknowledgement for unverified accounts and the minimum per payee type), then settle. A failed one can be sent again (`processing`), and the number of tries is kept. Every step is logged. | `Withdrawals.tsx`, `DueCard.tsx`, `FailedList.tsx` |
| Send money | Pay a verified account, or one typed in twice and acknowledged. A form sent twice makes one transfer (`requestId`). A failed one can be sent again. | `SendMoney.tsx`, `FailedList.tsx` |
| Payroll | Runs HR approved: release them for a date (today to 60 days ahead), or send them back with a note. A run opens with every salary: mark many at once as sent, paid, failed or held, or pay a held one. The run is paid (`completed`) when only held ones are left. | `Payroll.tsx`, `PayrollRun.tsx`, `GET /finance/payroll/{id}`, `POST /finance/payroll/{id}/{release,return,salaries,paid}`, `salaries.rs` |
| Salary payments | Every salary of every run: who was paid, who waits, whose payment failed and why | `Salaries.tsx`, `SalaryDrawer.tsx` |
| Rented items | Close a booking (returned, damaged or released). Works out the refund, the owner's share and the commission. Also holds the rental settings. | `Rentals.tsx`, `money::settle_rental` |
| Ledger | Company spend with its bill, who paid it, repayment (the status is worked out from the amounts) and refunds received. Search, filters (also "only without a bill"), paging and totals of what is chosen are on the server. The form offers the project, vendor and people names already used. | `Ledger.tsx`, `LedgerDialogs.tsx`, `LedgerFilters.tsx`, `GET /finance/ledger`, `GET /finance/ledger/names`, `DELETE /finance/ledger/{id}?version=`, `ledger.rs` |
| Employee expenses | Claims from the Employee portal: what waits, what is to pay and what was paid this month; each opens in full; review, then mark paid | `Expenses.tsx`, `GET /finance/expenses/summary` |
| Budgets | Budgets | engine module page |
| Expense settings | Ledger option lists (categories, payment methods, repayment methods, related types): built-in defaults with the organization's own on top, and how many expenses use each. An added option in use is switched off, not deleted. | `ExpenseSettings.tsx`, `GET /finance/expense-options` |
| Profit calculator | For one or more offerings: what customers pay, the tax inside it, the business fee, the channel's cut, the supplier's and the partner's shares, and expenses by who bears them, per batch and over all batches. Scenarios can be saved, opened again and changed. | `ProfitCalculator.tsx`, `PUT /finance/profit-scenarios/{id}`, `money::calculate_profit` |
| Invoice settings | Business details, numbering, tax rates with parts, terms, rounding, reminders, and the heading, terms, footer and email text of each document, with a live sample | `DocSettings.tsx`, `/finance/doc-settings`, `documents.rs` |
| Default deductions | Tax registration (any tax: name, number, rate), the platform fee and commissions | `Deductions.tsx` |
| Alert rules | Which finance events alert whom, on which channel | engine module page |
| Messages sent | Every alert and every email to a customer or payee, and whether it was sent | engine module page |
| Change history | Who changed which money record or setting, when, and the old and new values | `History.tsx`, `GET /finance/history`, `history.rs` |

**Who writes what.** Expenses, ledger, refunds, failed payments, payment releases (payouts), withdrawals, transfers, payroll,
salaries, rentals, settings, profit scenarios and alert messages are `"writes": "extension"`: the generic records API and MCP
refuse to create, change, delete or restore them (403), so a status, an amount approved or a bank reference can only
come from the routes above. New failed payments, payment releases, withdrawals and rentals go through
`POST /api/o/:org/finance/new/:module` (`{ values }`, any member): the record starts undecided (`open`, `pending`,
`booked`) whatever status or decision fields it carries, and only an owner or admin may mark a withdrawal's account
as verified. The "All …" logs on those pages use this route for "New". Budgets, expense options and
alert rules stay plain records. Invoices and payments do too, with a check before each write: the generic form can only
make or change a draft invoice, and cannot change the money of a payment that has refunds or matches.

Reading is open to every member of the portal. Decisions that move money and every setting need an owner or admin of
the organization, or a platform admin. Adding a ledger expense and saving a profit scenario are open to all
members.

Nobody decides their own money: an expense claim they submitted, or a payment release or withdrawal paid to their own
email, needs another owner or admin (403). When the organization has no other owner or admin, they may.

**Account numbers.** Withdrawals and transfers keep only the last four digits (`•••• 9012`). The full number is sealed
with `FINANCE_SEAL_KEY` (32 random bytes, base64; `deploy.sh` creates it, the portal does not start without it, and
losing it loses the stored numbers) in `_bank_vault`. Owners and admins open one with
`POST finance/{withdrawals,transfers}/{id}/account`, the Reveal button in the payout dialogs; every look is written to
`_bank_reveals`. Numbers kept in full by earlier versions are sealed at start.

## Calculations

- **Round-off:** a bill is rounded up to the next whole rupee in paise. `118.00000000000001` stays 118.
- **Ledger repayment status:** rejected stays rejected. Otherwise nothing paid back is pending, the full amount is full,
  and anything in between is partial. Refunds received never exceed what is left of the expense, and the amount can
  never drop below the refunds already recorded.
- **Expense dashboard:** "still owed back" is the pending and partial totals minus what has already been paid back on
  them. This month and last month ignore the date filter.
- **Rentals:** commission is charged on rent only. A damage claim comes out of the deposit and never exceeds it. When
  deposits are non-refundable, the deposit goes to the owner. An item that never went out gets its deposit back, plus
  the rent when the settings say so.
- **Profit calculator:** tax is inside the price. The business fee, channel cut and commissions are taken in that
  order. Results are reconciled in paise.
- **Startup dashboard:** gross profit is the platform fee kept on each payment (`payments.fee`). Spend is the ledger
  net of refunds, plus approved and paid claims, plus released payroll (gross plus employer cost). Burn is spend per
  month in the period. Runway is cash in the bank divided by burn.

- **Invoices:** every amount is worked out on the server in whole minor units (half up): line, discount, tax per rate (and
  its parts), then the round-off when totals are rounded. The browser only shows the answer of `invoices/preview`.

## Invoices

- A draft has no number. Issuing takes the next number of its series under a lock (`_doc_series`), so numbers have no gaps
  and no duplicates, also when two people issue at once. An issued invoice is never edited: cancel it and copy it.
- `sent`, `partially-paid`, `paid` and `overdue` follow from the matched money and the due date. Money is matched in
  `_invoice_payments`; one payment can pay several invoices, and never more than it has or they need. Recording a payment or
  a refund carries a `requestId`: sent twice, it is saved once.
- The hourly job `finance.invoices` marks late invoices and sends the reminders that are due, each once.
- `/s/<token>` shows an invoice, receipt or payment statement without sign-in, until the link is closed or expires.
- The PDF writes Western letters only. A document with others is refused with a message; its link page prints it.

## Payees

With "Tell payees" on, a payee with an email address is told when a payment release, withdrawal or transfer is approved,
refused, paid (with a link to the statement) or failed. A failure does not show the internal reason.

## AI assistants

Owners and admins (and people given access) have tools for what the pages do: read an invoice, payment, totals, history
or the invoice settings, find a payment, draft, edit, copy, issue, send, remind and cancel invoices, record, match and
refund payments, move refunds, send receipts, and review, pay and settle claims, payouts, withdrawals, transfers, payroll
and rentals (`tools.rs`). For payroll and spend there are also `payroll_run_detail`, `update_salaries`, `mark_payroll_paid`,
`payments_due`, `expense_claim_totals`, `ledger_expenses`, `expense_dashboard`, `add_expense`, `delete_expense` and
`save_profit_scenario`. They run the same code as the routes; those that move or end money ask for a confirmation.

## Payroll from HR

`hr.payroll-runs.updated`, when its status changes to `approved`, creates a `payroll` record that is `awaiting-release`.
HR sees Finance's decision through its reactions on `finance.payroll.updated`:

- When `status` changes to `released`: the run's status becomes `released` with Finance's `releasedAt`.
- When `status` changes to `returned`: the run goes back to `draft` with Finance's `returnNote`.

The person who approved the run in HR (`approvedBy`) cannot also release it, unless nobody else may.

**Salaries.** `hr.payroll-lines.*` is kept in `_payroll_lines`; when the run waits for release each line becomes a
`salaries` record. A line HR holds, or one with nothing to pay or no bank account, starts as `held`. The records and
their events never carry an amount: amounts are only in the answer of `GET /finance/payroll/{id}`, for owners and admins.
Up to 200 salaries move in one request, each checked on its own; nobody marks their own salary.

## Money other portals took

`server/src/intake.rs` writes payments that other portals took into the payment logs, once per payment (by `source`):
`client.payments.*` (an invoice paid in the client portal) and `ecomm.payments.created` (a shop order). A refunded shop
order becomes a refund here too. Money Finance already gave back is never overwritten by a later event.

## Events for other portals

Every payment record carries `status` and `statusAt` (when it got that status). What follows a record uses the event's
`source`, which names the record it came from:

| Event | Whose | Fields |
| --- | --- | --- |
| `finance.payroll.updated` | `hr.payroll-runs:<id>` | `status` (released, completed, returned), `payOn`, `paymentReference`, `completedAt` |
| `finance.salaries.*` | `hr.payroll-lines:<id>` | `status` (waiting, held, processing, paid, failed), `reference`, `paidAt`, `error`, `holdReason` |
| `finance.payments.*` | `client.payments:<id>`, `ecomm.payments:<id>` | `status`, `reference`, `gatewayPaymentId`, `refundedAmount` |
| `finance.refunds.*` | `finance.failed-payments:<id>` for a claim | `status`, `reference`, `payment`, `paymentReference`, `error` |
| `finance.payouts.*`, `finance.withdrawals.*`, `finance.transfers.*` | the request | `status`, the bank reference, `attempts`, `dueOn` or `paidAt`, why it failed |

## Alerts

`server/src/alerts.rs`: Finance listens to its own record events. A withdrawal requested or failed, a transfer
failed or reversed, a payment release submitted, a payroll run approved by HR, a cancellation refund due, a refund
failed, a failed-payment claim or a submitted expense queues one `alert-messages` record (status `queued`) per enabled
alert rule for that event whose minimum it reaches, once per record and rule. A failed salary raises
`payroll-payout-failed`, without the amount, and the hourly job raises `refund-stuck` for a refund that has waited for
3 days. Communications' reactions on
`finance.alert-messages.created` send them (email and WhatsApp as messages, Slack as Slack messages); the reactions
here on `communications.messages.updated` and `communications.slack-messages.updated` copy the result back.
`order-failed` has no record event yet and raises nothing.

## Not here yet

- Credit notes, quotes, recurring invoices, vendor bills and a signature image on invoices. The logo is on the link page,
  not in the PDF.
- Refunds are not sent to a payment gateway: the steps are written down by hand.
- No payout provider is connected. Transfers, withdrawals, releases and salaries are recorded by hand with the bank reference.
