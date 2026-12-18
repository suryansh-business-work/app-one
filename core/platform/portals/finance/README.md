# Finance portal

`finance.dashapp.cloud`. Money in, money out and the numbers on top of it. The records are defined in
`portal.json`. A Rust extension (`server/src/`) does the money work on those records, and custom pages
(`web/src/`) show it.

## Sections

| Section | What it does | Where |
| --- | --- | --- |
| Overview | KPIs and charts from `portal.json` | engine |
| Startup dashboard | Revenue, MRR/ARR, growth, gross and net profit, burn, runway, customers and payment health for a period, each compared with the period before. Cash in the bank, fixed costs, ad spend and any other figures are entered by hand. | `Startup.tsx`, `GET /finance/startup`, `startup.rs` |
| Expense dashboard | Ledger totals by repayment status, what is still owed to the people who paid, this month against last, and breakdowns by category, related type and repayment method | `ExpenseDashboard.tsx`, `GET /finance/ledger/dashboard`, `dashboard.rs` |
| Payments | Log with detail; refunds against successful payments (each one creates a `refunds` record and updates the payment) | `Payments.tsx`, `POST /finance/payments/{id}/refund` |
| Failed payments | Review (approve or reject, with a note the customer reads), then refund | `FailedPayments.tsx` |
| Refunds | Order and customer refund log | engine module page |
| Round-offs | What rounding bills up to the next rupee added, per payment and in total | `RoundOffs.tsx`, `GET /finance/round-offs` |
| Invoices | Invoices (created from won CRM deals) | engine module page |
| Payouts | Payment-release requests: approve in full or in part, or reject. A shortfall over what was collected needs a funding note. Approved releases are then marked paid. The payout schedule is set here too. | `Payouts.tsx` |
| Withdrawals | Decide (approve, approve part, reject, with an acknowledgement for unverified accounts and the minimum per payee type), then settle. Every step is logged. | `Withdrawals.tsx` |
| Send money | Pay a verified account, or one typed in twice and acknowledged. A form sent twice makes one transfer (`requestId`). | `SendMoney.tsx` |
| Payroll | Runs HR approved: release them for a date (today to 60 days ahead), or send them back with a note | `Payroll.tsx` |
| Rented items | Close a booking (returned, damaged or released). Works out the refund, the owner's share and the commission. Also holds the rental settings. | `Rentals.tsx`, `money::settle_rental` |
| Ledger | Company spend, who paid it, repayment (the status is worked out from the amounts) and refunds received | `Ledger.tsx`, `/finance/ledger...` |
| Employee expenses | Claims from the Employee portal: review, then mark paid | `Expenses.tsx` |
| Budgets | Budgets | engine module page |
| Expense settings | Ledger option lists (categories, payment methods, repayment methods, related types): built-in defaults with the organization's own on top | `ExpenseSettings.tsx`, `GET /finance/expense-options` |
| Profit calculator | For one or more offerings: what customers pay, the tax inside it, the business fee, the channel's cut, the supplier's and the partner's shares, and expenses by who bears them, per batch and over all batches. Scenarios can be saved. | `ProfitCalculator.tsx`, `money::calculate_profit` |
| Default deductions | GST registration and rate, the platform fee and commissions | `Deductions.tsx` |
| Alert rules | Which finance events alert whom, on which channel | engine module page |
| Alert messages | Every alert the rules raised and whether it was sent | engine module page |

**Who writes what.** Expenses, ledger, failed payments, payment releases (payouts), withdrawals, transfers, payroll,
rentals, settings, profit scenarios and alert messages are `"writes": "extension"`: the generic records API and MCP
refuse to create, change, delete or restore them (403), so a status, an amount approved or a bank reference can only
come from the routes above. New failed payments, payment releases, withdrawals and rentals go through
`POST /api/o/:org/finance/new/:module` (`{ values }`, any member): the record starts undecided (`open`, `pending`,
`booked`) whatever status or decision fields it carries, and only an owner or admin may mark a withdrawal's account
as verified. The "All …" logs on those pages use this route for "New". Invoices, budgets, payments, refunds, expense
options and alert rules stay plain records.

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

## Payroll from HR

`hr.payroll-runs.updated`, when its status changes to `approved`, creates a `payroll` record that is `awaiting-release`.
HR sees Finance's decision through its reactions on `finance.payroll.updated`:

- When `status` changes to `released`: the run's status becomes `released` with Finance's `releasedAt`.
- When `status` changes to `returned`: the run goes back to `draft` with Finance's `returnNote`.

## Alerts

`server/src/alerts.rs`: Finance listens to its own record events. A withdrawal requested or failed, a transfer
failed or reversed, a payment release submitted, a payroll run approved by HR, a cancellation refund due, a refund
failed, a failed-payment claim or a submitted expense queues one `alert-messages` record (status `queued`) per enabled
alert rule for that event whose minimum it reaches, once per record and rule. Communications' reactions on
`finance.alert-messages.created` send them (email and WhatsApp as messages, Slack as Slack messages); the reactions
here on `communications.messages.updated` and `communications.slack-messages.updated` copy the result back.
`order-failed`, `refund-stuck` and `payroll-payout-failed` have no record event yet and raise nothing.

## Not here yet

- No payout provider is connected. Transfers, withdrawals and releases are recorded by hand with the bank reference.
