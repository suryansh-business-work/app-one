# Employee port: the whole self-service portal

This is the parity checklist for moving Duncit's Employee portal into the dashapp `employee` portal. The Employee portal is staff self-service. It covers the dashboard, expense claims, monthly targets, the HR record and contact details, leave (including a manager's team queue), the HR calendar, payslips and the salary bank account. It covers every file under `duncit-all/portals/employee/src` (109 files), plus the server modules and MCP catalogue behind them.

The Duncit repo is read-only. Every `- [ ]` line names the Duncit file it comes from. Tick a line only when dashapp does the same thing in all three places that apply: the same rule on the Rust server, the same control in the React + MUI page, and an MCP tool where one is listed.

The HR side of the same data is out of scope here. That means HR deciding leave, bank changes and targets, running payroll, and setting leave types and holidays; it belongs to the HR portal port. Finance deciding expense claims is in `../finance/expenses-payroll-dashboards.md`, group 6 `employee-expenses`. This doc lists the employee-facing half and names those groups as dependencies.

## Path abbreviations

| Prefix | Means |
| --- | --- |
| `pe/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/employee/src/` |
| `srv/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/` |
| `mcp/` | `srv/microservices/mcp/` |
| `pkg/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/packages/` |
| `emp/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/employee/` |
| `eng/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/engine/src/` |
| `ui/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/ui/src/` |

## Duncit-only parts dropped

There is no Duncit-only domain in this portal: no pods, clubs, venues, hosts, leads, OpenWA, app builds, coins, gift cards, pet store or food menus. Only two things are dropped:

- Test-fixture wording in the `*.cy.tsx` files that mentions venues or pods. The tests themselves are kept and ported with neutral wording.
- The Slack channel name in `srv/modules/finance/finance/finance.slack.ts` (`announceExpenseClaim`). The behaviour, "tell Finance a claim was filed", is kept and goes through dashapp's Communications portal.

## How Duncit's MCP tools are named

Duncit makes one MCP tool for every GraphQL Query and Mutation field (`mcp/catalog/build.ts`). The name is `<category>_<field in snake_case>` (`mcp/catalog/naming.ts`).

**Categories.** The `employee` category (`mcp/catalog/categories.ts`) holds these type defs: `employeeExpenseTypeDefs`, `myEmployeeTargetTypeDefs`, `myHrEmployeeTypeDefs`, `myHrLeaveTypeDefs`, `myPayrollTypeDefs`, `myBankRequestTypeDefs` and `myHrCalendarTypeDefs`. `mcp/catalog/connector-shared.ts` also lends these tools to other categories:

- `publicFinanceSettings` is shared into `employee`.
- `employeeExpensesTable`, `employeeExpenseSummary` and `reviewEmployeeExpense` are also offered to `finance`.
- `decideLeaveRequest` is also offered to `hr`.

**Risk** comes from `mcp/catalog/risk.ts`:

- Reads are READ.
- Writes are WRITE and need `mcp_reason`.
- A name containing `delete`, `cancel`, `reject` or `decline` is DESTRUCTIVE and needs `mcp_confirm: true`.
- `applyLeave`, `decideLeaveRequest` and `requestMyBankChange` are explicitly marked "confirm first".

**Files and denials.**

- `myPayslipPdfBase64` is also offered through `uploads_download_file` (`mcp/tools/uploads/download-file.operations.ts`).
- `hrBankChangeRequest` and `hrEmployeeBankDetails` are denied (`mcp/catalog/denylist.ts`), so the full account number never leaves over MCP.

**Every Duncit tool in this portal:**

| Duncit tool | Kind | Group |
| --- | --- | --- |
| `employee_my_employee_expenses_table` | read | expenses |
| `employee_my_employee_expense` | read | expenses |
| `employee_my_employee_expense_summary` | read | expenses |
| `employee_public_finance_settings` | read | expenses |
| `employee_create_employee_expense` | write | expenses |
| `employee_update_employee_expense` | write | expenses |
| `employee_delete_employee_expense` | destructive | expenses |
| `employee_employee_expenses_table`, `employee_employee_expense_summary`, `employee_review_employee_expense` | finance side | finance/employee-expenses |
| `employee_my_employee_targets_table` | read | targets |
| `employee_my_employee_target` | read | targets |
| `employee_my_due_employee_targets` | read | targets |
| `employee_submit_employee_target` | write | targets |
| `employee_my_hr_profile` | read | my-record |
| `employee_update_my_hr_contact` | write | my-record |
| `employee_my_leave_overview` | read | leave |
| `employee_my_leave_requests_table` | read | leave |
| `employee_my_team_leave_requests_table` | read | leave |
| `employee_my_leave_preview` | read | leave |
| `employee_apply_leave` | write, confirm | leave |
| `employee_cancel_my_leave` | destructive | leave |
| `employee_decide_leave_request` | write, confirm | leave |
| `employee_my_hr_calendar` | read | calendar |
| `employee_my_payslips` | read | payslips |
| `employee_my_payslip` | read | payslips |
| `employee_my_payslip_pdf_base64` (and `uploads_download_file`) | read | payslips |
| `employee_my_bank_account` | read | bank-account |
| `employee_request_my_bank_change` | write, confirm | bank-account |
| `employee_cancel_my_bank_change` | destructive | bank-account |

**dashapp today.** The employee extension (`emp/server/src/main.rs`) has `routes()` only and no `mcp_tools()`. An agent therefore has only the engine's generic tools (`eng/mcp.rs`): `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`.

Every employee module except `expense-claims` and `requests` is `"writes": "extension"`. So today an agent can read raw records but cannot do any of the following:

- ask for leave
- cancel leave
- report on a target
- change contact details
- ask for a bank change

On the other side, an agent can write `expense-claims` directly. That includes setting `status` to `approved` or `paid`, because nothing stops it.

`eng/extension.rs` has had the `mcp_tools()` hook and `McpTool::read/write` since this audit started. What is still missing is a confirm flag for destructive tools; see "Shared building blocks".

---

## 1. shell-app: portal shell, access, navigation and shared helpers

**Duncit routes:**
- `/login`: shell sign-in (excluded, see below)
- `/profile`: shell account profile (excluded)
- `*` redirects to `/`

**Duncit sources:**
- `pe/App.tsx`, `pe/main.tsx`, `pe/apollo.ts`, `pe/theme.ts`
- `pe/config/app-config.ts`, `pe/config/url-configs.ts`
- `pe/components/AppShell.tsx`, `pe/components/FormDialog.tsx`, `pe/components/NoHrRecord.tsx`
- `pe/lib/close-on-done.ts`, `pe/lib/hr-format.ts`, `pe/lib/run-action.ts`, `pe/lib/session.ts`
- `pe/pages/LoginPage.tsx`

**Size:** 14 Duncit files (6 components, 8 helpers and configs).

### Shell and access
- [ ] Only people with the EMPLOYEE role may open the portal. A deploy may override the list with `VITE_REQUIRED_ROLES`. `pe/config/app-config.ts`
- [ ] Navigation, in this order:
  1. Dashboard `/`
  2. My Expenses `/expenses`
  3. My Targets `/targets`
  4. My HR Record `/my-record`
  5. My Payslips `/payslips`
  6. My Leave `/leave`
  7. My Calendar `/calendar`
  8. Bank Account `/bank-account`

  `pe/config/app-config.ts`, `pe/App.tsx`
- [ ] Teal accent `#14b8a6` as the Employee brand colour. `pe/config/app-config.ts`, `pe/theme.ts`
- [ ] Every page is a deep link that survives a reload:
  - detail pages `/targets/:targetId`, `/payslips/:payslipId`, `/expenses/:expenseId/edit` and `/expenses/new`
  - tab paths `/leave` and `/leave/team`
  - the calendar `?month=YYYY-MM` parameter

  `pe/App.tsx`
- [ ] Breadcrumbs are set by each detail page (`useSetBreadcrumbs`). `pe/pages/expenses/ExpenseClaimPage.tsx`, `pe/pages/targets/detail/TargetDetailPage.tsx`, `pe/pages/payslips/detail/PayslipDetailPage.tsx`
- [ ] The GraphQL client names the app so the server's rate limiter can tell portals apart. `pe/apollo.ts`
- [ ] Copy comes from i18n bundles: `employee-self`, `employee-expense`, `employee-targets`, `hr-employee` and `hr-shared` (`pkg/i18n/src/bundles/`). `pe/main.tsx`

### Shared helpers
- [ ] `NoHrRecord`: an info alert, "HR has not added your record yet". It is shown on every HR page when `myHrProfile` or `myLeaveOverview` is null. `pe/components/NoHrRecord.tsx`
- [ ] `FormDialog`: an MUI Dialog, `sm`, full width, with title, body and actions. `pe/components/FormDialog.tsx`
- [ ] `runAction(promise, success, fallback)`:
  - On success it shows a toast.
  - On failure it shows the server's GraphQL message, or the fallback when there is none, and logs the error.
  - It returns `false` so the dialog stays open with the user's input.

  `pe/lib/run-action.ts`
- [ ] `closeOnDone`: closes a dialog only after a successful action. `pe/lib/close-on-done.ts`
- [ ] `dayRange(from, to)` gives "{from} to {to}", or a single day. `dayCount(n)` gives "Half a day", "1 day" or "N days". `pe/lib/hr-format.ts`

### dashapp today
- Paths:
  - `emp/portal.json`: sections `overview`, `my-record`, `leave`, `calendar`, `targets`, `payslips`, `bank`, `expenses`, `requests`, `leave-types`, `work-rules`
  - `emp/web/src/custom.tsx`, `emp/web/src/common.tsx`, `emp/web/src/main.tsx`
- Status: **shallow**
- Gaps:
  - [ ] Navigation order and grouping differ. dashapp groups pages as "Me" and "Money" and adds `requests`, `leave-types` and `work-rules`, which Duncit does not have. Keep `requests` as a dashapp extra. Show `leave-types` and `work-rules` only to owners and admins, because they are HR's configuration.
  - [ ] Nothing is URL-addressed below the section level:
    - the leave tab is React state, not `/leave/team`
    - a payslip opens in place (`useState`), not at `/payslips/:id`
    - targets have no detail URL
    - the calendar month is not in `?month=`
    - expenses open in a dialog, not at `/expenses/new` or `/expenses/:id/edit`
  - [ ] No breadcrumbs on detail views.
  - [ ] No `runAction`-style success toasts. `FormDialog` (`ui/kit/FormDialog.tsx`) shows errors but nothing confirms success.
  - [ ] Check that the accent is teal `#14b8a6`. `portal.json` sets no accent today.
  - [ ] `NoRecord` exists (`emp/web/src/common.tsx`), but Expenses, Targets and Payslips do not show it when HR has no record.

---

## 2. dashboard: the employee home page

**Duncit routes:** `/`

**Duncit sources:**
- `pe/pages/DashboardPage.tsx`
- `pe/pages/dashboard/DashCard.tsx`, `HrDashboardCards.tsx`, `TargetStatusCard.tsx`, `LatestPayslipCard.tsx`, `LeaveSummaryCard.tsx`, `NextDateCard.tsx`
- Reuses `pe/pages/targets/TargetReminderBanner.tsx` and `pkg/shell/` `WelcomeDashboard`

**Size:** 7 Duncit components.

### Screen
- [ ] The layout, top to bottom:
  1. `TargetReminderBanner`
  2. `HrDashboardCards`: a grid of 1, 2 or 4 columns (xs, sm, md)
  3. `WelcomeDashboard` with `dashboardId` `employee.overview`: a `me` account card plus an arrangeable widget grid with no extra modules

  `pe/pages/DashboardPage.tsx`, `pe/pages/dashboard/HrDashboardCards.tsx`
- [ ] `DashCard`, the frame every card uses:
  - a `SectionCard` with a title and an "Open" link to the full page
  - a `QueryGuard` spinner, and an empty-state line
  - One card failing never breaks the others.

  `pe/pages/dashboard/DashCard.tsx`
- [ ] **Target card:**
  - Query: `myEmployeeTargetsTable`, filtered `month eq <current YYYY-MM>`, `page_size 1`.
  - Shows a status chip (ASSIGNED info, SUBMITTED warning, REVIEWED success).
  - Then either "Reported {percent}% complete" (once submitted) or "Goals to report on: {count}".
  - Empty: "No target has been set for {month} yet."
  - Links to `/targets/:id`.

  `pe/pages/dashboard/TargetStatusCard.tsx`
- [ ] **Latest payslip card:**
  - Shows `myPayslips[0]`: "Net pay for {month}", the payslip status chip and the net amount.
  - Empty: "No payslips yet."
  - Links to `/payslips/:id`.

  `pe/pages/dashboard/LatestPayslipCard.tsx`
- [ ] **Leave card:**
  - From `myLeaveOverview`, one line per paid leave type: "{type}: {count} available".
  - A manager with `team_pending > 0` also sees "Team requests waiting: {count}", which links to `/leave/team`.
  - Empty: "No paid leave balance yet."

  `pe/pages/dashboard/LeaveSummaryCard.tsx`
- [ ] **Next date card:**
  - From `myHrCalendar` for the current month, the next HOLIDAY or PAYDAY event whose `end_date >= today`.
  - Shows its title and date.
  - Empty: "No holiday or payday left this month."

  `pe/pages/dashboard/NextDateCard.tsx`
- [ ] Dashboard KPIs and how each is computed:

  | KPI | Computed as |
  | --- | --- |
  | This month's target status | server status of the live target for `month = current` |
  | Completion | the target's `completion_percent`, from the latest submission |
  | Latest net pay | the newest published payroll line's `net` |
  | Leave available per paid type | `granted + carried + adjusted − taken − pending`, from the leave year's balance |
  | Team pending | count of PENDING requests where the viewer is the approver |
  | Next holiday or payday | the first event of those two kinds on or after today in the month view |

  `srv/modules/targets/employeeTarget/employeeTarget.service.ts`, `srv/modules/hr/payroll/payroll.payslip.ts`, `srv/modules/hr/leave/leave.balance.ts`, `srv/modules/hr/leave/leave.queries.ts`, `srv/modules/hr/calendar/calendar.service.ts`
- [ ] The arrangeable widget grid (drag, resize, saved per user) from `WelcomeDashboard` / `DuncitDashboard`. `pkg/shell/` WelcomeDashboard, `pkg/dashboard/src/DuncitDashboard.tsx`

### MCP
- Duncit has no dashboard tool. An agent reads each card's source tool (see the groups below).
- dashapp to add: [ ] `my_dashboard` (read). It returns the four cards' data in one call: this month's target, the latest payslip, paid balances plus team pending, and the next date.

### dashapp today
- Paths: `emp/portal.json` section `overview` (kind `overview`), with KPIs `leave-pending`, `claims-pending`, `targets-open`, `open-requests`, `requests-overdue` and widgets `requests-by-type`, `claims-by-category`, `leave-by-type`, `requests-per-day`
- Status: **shallow**
- Gaps:
  - [ ] The overview is made of module counts and charts, not the person's own four cards. No card shows this month's target status, the latest net pay, available leave per type, or the next holiday or payday.
  - [ ] There is no target reminder banner on the home page.
  - [ ] The team-pending count for managers is missing, because managers cannot decide leave at all (see group 5).
  - [ ] Each card needs an "Open" link to its page and an independent loading and error state.
  - [ ] The arrangeable, per-user saved widget layout is a shared need (ui).

---

## 3. expenses: my expense claims

**Duncit routes:**
- `/expenses`: list
- `/expenses/new`: file a claim (full page)
- `/expenses/:expenseId/edit`: edit a pending claim (full page)

**Duncit sources:**
- `pe/pages/expenses/index.tsx`, `ExpensesPage.tsx`, `ExpenseKpis.tsx`, `MyExpensesTable.tsx`, `ExpenseClaimPage.tsx`, `queries.ts`
- `pe/pages/expenses/expense-claim-form/index.tsx`, `expense-claim.form.tsx`, `expense-claim.schema.ts`, `expense-claim.types.tsx`, `ExpenseClaimFields.tsx`
- Server: `srv/modules/finance/employeeExpense/employeeExpense.model.ts`, `.schema.ts`, `.service.ts`, `.resolver.ts`; `srv/modules/finance/finance/finance.slack.ts`
- Copy: `pkg/i18n/src/bundles/employee-expense.ts`

**Size:** 11 Duncit files (9 components, 2 helpers).

### List page (`/expenses`)
- [ ] Page header "My Expenses". An error alert appears when the summary fails. `pe/pages/expenses/ExpensesPage.tsx`
- [ ] Four KPI stat cards from `myEmployeeExpenseSummary`:

  | Card | Value | Hint |
  | --- | --- | --- |
  | Total claimed | `claimed_total` | "{count} claim(s) filed" |
  | Awaiting review | `pending_total` | "{count} awaiting a decision"; warning colour when count > 0 |
  | Approved | `approved_total` | |
  | Rejected | `rejected_total` | |

  `pe/pages/expenses/ExpenseKpis.tsx`
- [ ] Tabs **All / Pending / Approved / Rejected**, held in the URL. Each tab pins a `status` filter on the table. `pe/pages/expenses/ExpensesPage.tsx`
- [ ] The table (`DuncitTable`):
  - `tableId` `employee-my-expenses`
  - server-paged
  - default sort `created_at` desc
  - search placeholder "Search claim id, merchant or reference"
  - empty text "You have not filed an expense claim yet."

  `pe/pages/expenses/MyExpensesTable.tsx`
- [ ] Columns:

  | Column | Type | Content |
  | --- | --- | --- |
  | `claim_id` | text | with the description, or the category when there is none, underneath |
  | `date` | date | the spend date |
  | `category` | enum filter | |
  | `merchant` | text | "Paid to" |
  | `amount` | number | in the Finance currency symbol, 2 decimals |
  | `bill_url` | link | shows `bill_number` or "View bill" with a receipt icon; "Not attached" in warning colour when missing |
  | `status` | enum chip | PENDING warning, APPROVED success, REJECTED error |

  `pe/pages/expenses/MyExpensesTable.tsx`
- [ ] Row actions **Edit** and **Withdraw** (delete). Both are disabled when the status is not PENDING, with the tooltip "A claim can only be changed while it is still awaiting review." `pe/pages/expenses/MyExpensesTable.tsx`
- [ ] Toolbar button **New claim**, which goes to `/expenses/new`. `pe/pages/expenses/ExpensesPage.tsx`
- [ ] Withdraw `ConfirmDialog` (destructive): "Claim {claim} for {amount} will be removed. You can always file it again." `pe/pages/expenses/ExpensesPage.tsx`
- [ ] Shared table features: per-column filters, column chooser, saved column state per `tableId`, and CSV export. `pkg/table/`

### Claim page (`/expenses/new`, `/expenses/:expenseId/edit`)
- [ ] A full page, max width 720:
  - back button
  - header "New claim" or "Edit claim"
  - info alert: approval disclaimer (Finance reviews every claim before it is paid)
  - a card with the form

  `pe/pages/expenses/ExpenseClaimPage.tsx`
- [ ] Shows a skeleton while loading. When the claim is gone it warns "This claim could not be found. It may have been withdrawn already." `pe/pages/expenses/ExpenseClaimPage.tsx`
- [ ] The currency symbol comes from `publicFinanceSettings.currency_symbol`. `pe/pages/expenses/queries.ts`
- [ ] Form fields. Schema: `pe/pages/expenses/expense-claim-form/expense-claim.schema.ts`; layout: `ExpenseClaimFields.tsx`.

  | Field | Control | Rules | Default |
  | --- | --- | --- | --- |
  | `date` | DatePicker, `disableFuture` | required | today |
  | `category` | select: TRAVEL, FUEL, MEALS, ACCOMMODATION, OFFICE_SUPPLIES, SOFTWARE, INTERNET, PHONE, TRAINING, CLIENT_ENTERTAINMENT, MEDICAL, OTHER | required | TRAVEL |
  | `amount` | number with a currency adornment | > 0 | empty |
  | `merchant` | text | max 200 | empty |
  | `payment_method` | select: UPI, BANK_TRANSFER, CASH, CARD, CHEQUE, OTHER | | UPI |
  | `bill_number` | text | max 120 | empty |
  | `bill_url` | `SingleImageUploadField`, folder `/employee-expenses`, accepts `image/*` and `.pdf` | optional, max 2048 | empty |
  | `reference` | text | max 200 | empty |
  | `description` | multiline | max 1000 | empty |

- [ ] The submit label is "File claim" for a new claim and "Save" when editing. After saving, the page goes back to `/expenses`. `pe/pages/expenses/expense-claim-form/expense-claim.form.tsx`

### Server behaviour
- [ ] **Claim id** `DUN-EXP-XXXXXX`, generated and unique. Rename the prefix per organization in dashapp (for example `EXP-`). `srv/modules/finance/employeeExpense/employeeExpense.model.ts`
- [ ] **Statuses:** PENDING → APPROVED or PENDING → REJECTED. There is no draft. The review stores `reviewed_by`, `reviewed_at` and `review_note`. `srv/modules/finance/employeeExpense/employeeExpense.model.ts`
- [ ] **Owner rules:**
  - Only the owner may update or delete a claim, and only while it is PENDING. Otherwise the answer is BAD_USER_INPUT, "A claim can only be changed while it is still awaiting review."
  - Someone else's claim answers NOT_FOUND, never FORBIDDEN.

  `srv/modules/finance/employeeExpense/employeeExpense.service.ts`
- [ ] **Table config:**
  - Search over `claim_id`, `merchant`, `description`, `reference`, `bill_number`, `employee_name` and `employee_email`.
  - Sort and filter on date, category, amount, status, `created_at` and `has_bill`.

  `srv/modules/finance/employeeExpense/employeeExpense.service.ts`
- [ ] **Summary** over the viewer's claims: `claimed_total` and count, `pending_total` and count, `approved_total` and `rejected_total`. The Finance summary also has `employee_count`. `srv/modules/finance/employeeExpense/employeeExpense.service.ts`
- [ ] **On create**, Finance is told: `announceExpenseClaim`, alert type `FINANCE_EXPENSE_CLAIM`, with a link to `/employee-expenses?selectedtab=pending`. `srv/modules/finance/finance/finance.slack.ts`, `employeeExpense.service.ts`
- [ ] **Finance side**, for reference: `reviewEmployeeExpense(decision, note)`.
  - A rejection needs a note.
  - Nobody may decide their own claim; this answers FORBIDDEN and is logged.
  - The decision is atomic on `status = PENDING`.

  Finance's own rules are in `../finance/expenses-payroll-dashboards.md` group 6. `srv/modules/finance/employeeExpense/employeeExpense.service.ts`
- [ ] **Roles:** EMPLOYEE and SUPER_ADMIN may read and write their own claims. `srv/modules/finance/employeeExpense/employeeExpense.resolver.ts`

### MCP
- Duncit:
  - `employee_my_employee_expenses_table`, `employee_my_employee_expense`, `employee_my_employee_expense_summary`, `employee_public_finance_settings`
  - `employee_create_employee_expense`, `employee_update_employee_expense`
  - `employee_delete_employee_expense` (destructive, confirm)
- dashapp to add:
  - [ ] Reads: `list_my_expense_claims` (paged, search, status filter), `get_my_expense_claim`, `my_expense_summary`.
  - [ ] Writes: `file_expense_claim`, `update_expense_claim` (PENDING only), `withdraw_expense_claim` (destructive, confirm).

### dashapp today
- Paths:
  - `emp/web/src/Expenses.tsx`, `emp/web/src/schemas.ts` (`expenseSchema`, `EXPENSE_CATEGORIES`)
  - `emp/portal.json` module `expense-claims`, which takes generic writes (no `writes: "extension"`)
  - reaction `finance.expenses.updated`
- Status: **shallow**
- Gaps:
  - [ ] **Security:** `expense-claims` takes generic writes, so an employee, or an agent through `update_record`, can set `status` to `approved` or `paid`, or edit a decided claim. The page hides Edit, but the server does not refuse. Make the module `writes: "extension"` and add `POST/PUT/DELETE me/expense-claims` routes with the PENDING-only owner rule.
  - [ ] Missing fields: `claimId`, `merchant`, `paymentMethod`, `billNumber`, `reference`, and the reviewer's `reviewedBy`, `reviewedAt` and `reviewNote`. The receipt is a URL text box, not an uploaded file. Change it to a `file` field (image or PDF) using `uploadFile` and `ui/records/FileInput.tsx`.
  - [ ] The category list is 7 items. Add fuel, internet, phone, client-entertainment and medical.
  - [ ] The statuses are `submitted / approved / rejected / paid`. Duncit's employee claim ends at APPROVED or REJECTED, and paying happens in Finance. Map `submitted` to "Awaiting review" and keep `paid` only if Finance pays claims in dashapp.
  - [ ] Description is required in dashapp but optional in Duncit. There is no default payment method.
  - [ ] KPIs: dashapp has 3 (waiting, approved not paid, paid). Add Total claimed with a count, Awaiting review with a count and warning colour, and Rejected. Compute them on the server, not by summing the loaded list.
  - [ ] No status tabs, no search, no column filters, no paging, no sort control, no claim id column, no merchant column.
  - [ ] No Withdraw action or confirm dialog. No disabled-with-reason tooltip; the button is hidden instead.
  - [ ] No full-page `/expenses/new` and `/expenses/:id/edit`. There is no "claim not found" state.
  - [ ] No approval disclaimer alert. The currency is hard-coded "(₹)". Take it from the organization's finance settings.
  - [ ] Finance is not told when a claim is filed. Emit `employee.expense-claims.created` and have Finance or Communications react.

---

## 4. targets: my monthly targets

**Duncit routes:**
- `/targets`: list
- `/targets/:targetId`: one month's target, with its report form or its review

**Duncit sources:**
- `pe/pages/targets/index.tsx`, `MyTargetsPage.tsx`, `MyTargetsTable.tsx`, `TargetReminderBanner.tsx`, `queries.ts`
- `pe/pages/targets/detail/TargetDetailPage.tsx`, `TargetGoalsCard.tsx`, `TargetReportView.tsx`, `useSubmitTarget.ts`
- `pe/pages/targets/submit-target/index.tsx`, `submit-target.form.tsx`, `submit-target.schema.ts`, `submit-target.types.tsx`, `CompletionField.tsx`, `AchievementRows.tsx`, `submit-target.form.cy.tsx`
- Server: `srv/modules/targets/employeeTarget/employeeTarget.model.ts`, `.rules.ts`, `.service.ts`, `.mapper.ts`, `.resolver.ts`, `.schema.ts`, `.settings.ts`, `.reminder.ts`
- Copy: `pkg/i18n/src/bundles/employee-targets.ts`

**Size:** 16 Duncit files (13 components and hooks, 1 Cypress test, 2 helpers).

### List page (`/targets`)
- [ ] Page header, then `TargetReminderBanner`, then `MyTargetsTable`. `pe/pages/targets/MyTargetsPage.tsx`
- [ ] Table:
  - `tableId` `employee-my-targets`
  - default sort `month` desc
  - search "Search goals"
  - empty "No monthly targets have been set for you yet."
  - clicking a row opens `/targets/:id`

  `pe/pages/targets/MyTargetsTable.tsx`
- [ ] Columns:
  - `month`: formatted "MMMM YYYY", not filterable
  - `goal_count`: number, not sortable or filterable
  - `status`: enum chip, ASSIGNED info, SUBMITTED warning, REVIEWED success
  - `completion_percent`: number
  - `submitted_at`: date-time

  `pe/pages/targets/MyTargetsTable.tsx`
- [ ] **Reminder banner:**
  - From `myDueEmployeeTargets`, a warning alert titled "Your monthly target needs a progress report".
  - Body: "Share your completion and achievements for {months}."
  - Action "Submit progress" opens the first due target.
  - Hidden when nothing is due.

  `pe/pages/targets/TargetReminderBanner.tsx`

### Detail page (`/targets/:targetId`)
- [ ] Header "Target for {month}", subtitle "Assigned by {name}", a status chip and a back button. `pe/pages/targets/detail/TargetDetailPage.tsx`
- [ ] When `reminder_active`: a warning, "The month is closing — please submit your progress." `pe/pages/targets/detail/TargetDetailPage.tsx`
- [ ] **Goals card:** numbered goals, each with title, description, "target {value} {unit}" and notes. `pe/pages/targets/detail/TargetGoalsCard.tsx`
- [ ] **When reviewed:** a success alert "Comment from {reviewer}:" with the reviewer's comment. `pe/pages/targets/detail/TargetDetailPage.tsx`
- [ ] **When the status is not REVIEWED:** a section card "Submit progress", or "Update your report" after a first submission, with the form. **When REVIEWED:** an info alert "This month has been reviewed and is now read-only." plus `TargetReportView`. `pe/pages/targets/detail/TargetDetailPage.tsx`
- [ ] **Report view:**
  - a `LinearProgress` bar with the completion percent
  - the achievements list (title and details)
  - the "updates" text

  `pe/pages/targets/detail/TargetReportView.tsx`
- [ ] **Submit form** (`submit-target.schema.ts`):
  - **Completion** (`CompletionField`): a slider and a number box bound together, whole number 0–100.
  - **Achievements** (`AchievementRows`), a field array. Each row has a title (required, max 120) and details (max 2000). At least 1 row, so the last row cannot be removed. At most 30 rows, and "Add" is disabled at 30.
  - **Updates:** multiline, max 5000.
  - The form is seeded from the previous submission when there is one.
  - The button reads "Submit" the first time and "Update report" after that.

  `pe/pages/targets/submit-target/submit-target.form.tsx`, `CompletionField.tsx`, `AchievementRows.tsx`
- [ ] **`useSubmitTarget`:**
  - Sends `expected_revision`.
  - On CONFLICT or BAD_REQUEST it shows a toast and reloads the target.
  - On success it refetches the due list, so the banner clears.

  `pe/pages/targets/detail/useSubmitTarget.ts`

### Server behaviour
- [ ] **Statuses:** ASSIGNED → SUBMITTED. Resubmitting is allowed, and each submission raises `submission_count`, until the target is reviewed. Then SUBMITTED → REVIEWED. HR may reopen: REVIEWED → SUBMITTED. `srv/modules/targets/employeeTarget/employeeTarget.rules.ts`
- [ ] **Limits:**

  | Item | Limit |
  | --- | --- |
  | goals | at most 20 |
  | goal title | 120 |
  | goal description | 1000 |
  | goal unit | 40 |
  | goal notes | 2000 |
  | achievements | at most 30 |
  | achievement title | 120 |
  | achievement details | 2000 |
  | updates | 5000 |
  | review comment | 2000 |

  `srv/modules/targets/employeeTarget/employeeTarget.schema.ts`, `employeeTarget.rules.ts`
- [ ] Every write carries the record's `revision` and is refused with CONFLICT when it is stale. `srv/modules/targets/employeeTarget/employeeTarget.service.ts`
- [ ] **One live target per employee per month.** A target is soft-deleted through a `live` flag. Assigning is idempotent by `client_request_id`. `srv/modules/targets/employeeTarget/employeeTarget.model.ts`
- [ ] **`reminder_active`** is computed as `status === ASSIGNED` and the month is one of the person's due months. A month is due from `days_before_month_end` days before it ends until `grace_days` after. `myDueEmployeeTargets` lists the due months. `srv/modules/targets/employeeTarget/employeeTarget.mapper.ts`, `employeeTarget.service.ts`
- [ ] **Reminder settings**, one per organization:
  - `enabled`
  - `days_before_month_end`: 1–15, default 3
  - `grace_days`: 0–15, default 3

  `srv/modules/targets/employeeTarget/employeeTarget.settings.ts`
- [ ] **Scheduled job** `runEmployeeTargetReminders`, hourly (a cluster job, leader only):
  - Sends an in-app notification plus the email template `employee-target-reminder`.
  - At most once per target per day (an EmailClaim lock).
  - Only to active users.

  `srv/modules/targets/employeeTarget/employeeTarget.reminder.ts`
- [ ] A person sees only their own targets. Someone else's target id answers NOT_FOUND. `srv/modules/targets/employeeTarget/employeeTarget.service.ts`

### MCP
- Duncit: `employee_my_employee_targets_table`, `employee_my_employee_target`, `employee_my_due_employee_targets`, `employee_submit_employee_target` (write).
- dashapp to add:
  - [ ] Reads: `list_my_targets`, `get_my_target` (goals, report, review), `my_due_targets`.
  - [ ] Write: `submit_target_report` (completion, achievements[], updates, expected version).

### dashapp today
- Paths:
  - `emp/web/src/Targets.tsx`, `emp/web/src/schemas.ts` (`targetSchema`)
  - `emp/server/src/routes.rs` `submit_target`
  - `emp/portal.json` module `targets`
  - reactions `hr.targets.created/updated`
- Status: **shallow**
- Gaps:
  - [ ] **Data model:** one `title`, `goal` and `targetValue` per record. There is no goals list (title, description, target value, unit, notes, up to 20). Achievements are a single `selfComment` instead of rows. There is no `updates`, `submissionCount`, `assignedBy` or `reviewedBy`.
  - [ ] **Statuses:** dashapp only allows `assigned → submitted`. A second submission is refused ("This target is no longer open for a report"). Duncit lets the person update a report until it is reviewed. dashapp's `missed` status has no Duncit counterpart; keep it only if HR sets it.
  - [ ] **Concurrency:** `submit_target` saves with the server's current version, not one the client sends, so two tabs overwrite each other silently. Take `expectedVersion` from the client and answer 409.
  - [ ] **Page:** a stack of cards instead of a table. There is no search, sort, status filter or goal count, and no `/targets/:id` detail page.
  - [ ] **Form:** a percent box only. There is no slider bound to the box, no achievements field array (min 1, max 30), and no seeding from the previous report.
  - [ ] **Missing displays:** no `TargetReportView` with a progress bar after review. No "Comment from {reviewer}" alert; dashapp shows `reviewNote` as a key-value line.
  - [ ] **No reminders:** no banner, no `reminder_active`, no due list, no reminder settings, and no hourly reminder job with email and in-app notice.

---

## 5. leave: my leave and my team's requests

**Duncit routes:**
- `/leave`: my leave
- `/leave/team`: team requests, shown only to managers

**Duncit sources:**
- `pe/pages/leave/index.tsx`, `LeavePage.tsx`, `useLeaveTabs.ts`, `MyLeaveView.tsx`, `TeamLeaveView.tsx`, `LeaveBalanceCards.tsx`, `UpcomingLeaveList.tsx`, `LeaveRequestsTable.tsx`, `leave-columns.tsx`, `LeaveNoteDialog.tsx`, `ApplyLeaveDialog.tsx`, `useLeaveActions.ts`, `queries.ts`
- `pe/pages/leave/apply-leave/index.tsx`, `apply-leave.form.tsx`, `apply-leave.types.tsx`, `LeaveDateField.tsx`, `LeavePreviewPanel.tsx`, `useLeavePreview.ts`, `apply-leave.form.cy.tsx`
- `pe/pages/leave/note-form/index.tsx`, `leave-note.form.tsx`, `leave-note.types.tsx`, `leave-note.form.cy.tsx`
- Shared schema: `pkg/forms/src/schemas/hr-leave.ts`
- Server: `srv/modules/hr/leave/leave.request.ts`, `leave.decision.ts`, `leave.balance.ts`, `leave.rules.ts`, `leave.queries.ts`, `leave.notify.ts`, `leave.settings.ts`, `leave.types.ts`, `leave.adjust.ts`, `leave.model.ts`, `leave.schema.ts`, `leave.resolver.ts`

**Size:** 24 Duncit files (20 components and hooks, 2 Cypress tests, 2 helpers).

### Page and tabs
- [ ] The page loads `myLeaveOverview`. When it is null, `NoHrRecord` is shown. `pe/pages/leave/LeavePage.tsx`
- [ ] The tabs "My leave" and "Team requests ({team_pending})" appear only when `is_manager`. The tab lives in the path (`/leave`, `/leave/team`). `pe/pages/leave/useLeaveTabs.ts`, `LeavePage.tsx`

### My leave tab
- [ ] Header line "Leave year {from} to {to}". `pe/pages/leave/MyLeaveView.tsx`
- [ ] Button "Apply for leave" when `can_apply`. Otherwise an info alert, "Your employment has ended…". `pe/pages/leave/MyLeaveView.tsx`
- [ ] **Balance cards**, one per leave type:
  - Paid types show **available** (large), granted, taken and pending ("Waiting").
  - Unpaid types show only taken.

  `pe/pages/leave/LeaveBalanceCards.tsx`
- [ ] **"Coming up"** list: approved and pending upcoming leave, at most 10, each with type, dates (with half day) and a status chip. `pe/pages/leave/UpcomingLeaveList.tsx`
- [ ] **Requests table:**
  - `tableId` `employee-my-leave`
  - default sort `start_date` desc
  - server-paged and searchable

  `pe/pages/leave/LeaveRequestsTable.tsx`, `MyLeaveView.tsx`
- [ ] Columns:
  - type: text filter
  - dates with the half day: not filterable
  - days: "Half a day", "1 day" or "N days"
  - status: enum chip, PENDING "Waiting", APPROVED, REJECTED "Declined", CANCELLED
  - reason: not sortable or filterable
  - decision note: not sortable or filterable
  - `created_at`: "Asked on"
  - row menu

  `pe/pages/leave/leave-columns.tsx`
- [ ] **Row menu "Cancel request"** when `can_cancel`. It opens `LeaveNoteDialog` with an optional note (max 500). `pe/pages/leave/MyLeaveView.tsx`, `LeaveNoteDialog.tsx`, `note-form/leave-note.form.tsx`

### Team requests tab (manager)
- [ ] The same table with `tableId` `employee-team-leave` and an extra **employee** column (name with the employee code underneath, text filter). `pe/pages/leave/TeamLeaveView.tsx`, `leave-columns.tsx`
- [ ] **Row menu Approve / Decline**, on PENDING rows only:
  - Each opens `LeaveNoteDialog`.
  - Decline needs a reason of at least 3 characters; Approve takes an optional note. The note limit is 500.

  `pe/pages/leave/TeamLeaveView.tsx`, `note-form/leave-note.form.tsx`
- [ ] After a decision, the overview and both tables refetch, so the team count badge updates. `pe/pages/leave/useLeaveActions.ts`

### Apply dialog
- [ ] **`leave_type`:**
  - A select from the overview's types.
  - Helper text shows the available balance.
  - For unpaid types: "Payroll deducts these days".

  `pe/pages/leave/apply-leave/apply-leave.form.tsx`
- [ ] **Start and end dates** (`LeaveDateField`, MUI DatePicker):
  - min = today − `backdate_days`
  - max = today + 366
  - the end date's min is the start date

  `pe/pages/leave/apply-leave/LeaveDateField.tsx`
- [ ] **Half day:**
  - Shown only for a one-day request of a type that allows half days.
  - Options: "Whole day", FIRST_HALF, SECOND_HALF.
  - Reset to "Whole day" when it is no longer allowed.

  `pe/pages/leave/apply-leave/apply-leave.form.tsx`
- [ ] **Reason:** max 500, optional. `pkg/forms/src/schemas/hr-leave.ts`
- [ ] **Validation:** end ≥ start; a half day only when start = end; the span is at most 92 days. `pkg/forms/src/schemas/hr-leave.ts`
- [ ] **Live preview panel** (`myLeavePreview`, debounced; the reason is left out of the key). It shows one of:
  - "Working days: N"
  - available now, and available after this request
  - an overdrawn warning
  - the unpaid note
  - the server's refusal message

  `pe/pages/leave/apply-leave/LeavePreviewPanel.tsx`, `useLeavePreview.ts`
- [ ] **Routing hint:** "Your reporting manager decides, or HR when you have none." `pe/pages/leave/apply-leave/apply-leave.form.tsx`
- [ ] One `client_request_id` (a UUID) per opening of the dialog, so a double click or a retry never makes two requests. `pe/pages/leave/ApplyLeaveDialog.tsx`

### Server behaviour
- [ ] **Day costing** (`requestDays`): weekly offs and holidays cost nothing, and a half day costs 0.5. `srv/modules/hr/leave/leave.rules.ts`
- [ ] **Accrual and balances:**
  - Accrual is per leave type, YEARLY or MONTHLY, with a carry-forward cap and a `tracking_start_year`.
  - Balances are always derived: available = granted + carried + adjusted − taken − pending.
  - HR adjustments are stored separately.

  `srv/modules/hr/leave/leave.balance.ts`, `leave.adjust.ts`, `leave.types.ts`
- [ ] **Overlap guard:** a unique day-claim index per person, day and half (AM/PM) refuses overlapping requests even under a race. `srv/modules/hr/leave/leave.model.ts`, `leave.request.ts`
- [ ] **`checkWindow`:**
  - no earlier than today − backdate days
  - no later than 366 days ahead
  - not before the joining date
  - not after the last working day

  `srv/modules/hr/leave/leave.rules.ts`
- [ ] **Unpaid leave and payroll:** unpaid leave cannot touch a month whose payroll is already locked. `srv/modules/hr/leave/leave.request.ts`
- [ ] **Approver:** the reporting manager if they have not exited, otherwise HR. It is stored on the request as the decision seat. `srv/modules/hr/leave/leave.request.ts`
- [ ] **`decideLeaveRequest`:**
  - Never on your own request.
  - The seat must be MANAGER (the approver) or HR.
  - Approving re-checks the balance.
  - Rejecting needs a note and frees the day claims.
  - The decision is atomic on PENDING.

  `srv/modules/hr/leave/leave.decision.ts`
- [ ] **Cancel own:** allowed while PENDING, or while APPROVED and not yet started. The note is optional. Cancelling frees the day claims. `srv/modules/hr/leave/leave.request.ts`
- [ ] **`myOverview`:**
  - leave-year range
  - types with balances
  - upcoming (limit 10)
  - `is_manager` and `team_pending`
  - `can_apply`, `backdate_days`

  `srv/modules/hr/leave/leave.queries.ts`
- [ ] **Notifications** (in-app plus email):
  - `hr-leave-requested` goes to the approver (the manager, or HR).
  - `hr-leave-decided` goes to the employee.
  - A cancellation notice goes to the approver.

  `srv/modules/hr/leave/leave.notify.ts`
- [ ] **Settings defaults:** weekly offs `[0, 6]` (Sunday, Saturday), the leave year starts in January, backdating up to 7 days. One holiday per date. `srv/modules/hr/leave/leave.settings.ts`

### MCP
- Duncit:
  - `employee_my_leave_overview`, `employee_my_leave_requests_table`, `employee_my_team_leave_requests_table`, `employee_my_leave_preview`
  - `employee_apply_leave` (confirm)
  - `employee_cancel_my_leave` (destructive)
  - `employee_decide_leave_request` (confirm; also offered to `hr`)
- dashapp to add:
  - [ ] Reads: `my_leave_overview`, `list_my_leave_requests`, `list_team_leave_requests`, `preview_leave`.
  - [ ] Writes: `apply_leave` (confirm), `cancel_my_leave` (confirm), `decide_team_leave` (approve or decline with a note; confirm).

### dashapp today
- Paths:
  - `emp/web/src/Leave.tsx`, `emp/web/src/common.tsx` (`BalanceTable`), `emp/web/src/schemas.ts` (`leaveSchema`)
  - `emp/server/src/routes.rs`: `me`, `preview`, `apply`, `cancel`, `team`
  - `emp/server/src/rules.rs`
  - `emp/portal.json` modules `leave-requests`, `leave-types`, `work-rules`, `holidays`
- Status: **shallow** (the strongest of the groups; the core rules exist)
- Gaps:
  - [ ] **No manager decisions.** `team` only lists the reports' leave, and there is no approve or decline route, UI or MCP tool. The approver is always HR, so the "manager, else HR" routing is missing. There is no `team_pending` count and no Team tab badge.
  - [ ] **Balances are not derived.** They are read from HR's JSON text (`profiles.leaveBalances`), so a new request does not move "pending" or "available" until HR re-sends. Derive them on the server from leave types, accrual and requests, or have HR's event carry live numbers.
  - [ ] **Preview** returns days and holidays only. Add available now, available after, overdrawn, the unpaid note, and refusing (window, overlap, exited) in the preview, as Duncit does.
  - [ ] **Overlap check** (`rules::taken_date`) is a read-then-write over all requests, so two quick requests can both pass. Add a unique day-claim guard.
  - [ ] **Unpaid leave and payroll:** there is no check that unpaid leave stays out of a payroll month that is already locked.
  - [ ] **Idempotency:** there is no `clientRequestId`, so a retried POST makes two requests.
  - [ ] **Cancel:** no optional note, and no notice to the approver.
  - [ ] **UI layout:** a balance table instead of balance cards. There is no "Leave year {from} to {to}" line and no "Coming up" list.
  - [ ] **UI table:** the requests are a plain table with no paging, search, filters, sort or "Asked on" column. Status labels differ: Duncit says "Waiting" for pending.
  - [ ] **UI apply form:**
    - Dates are plain text date inputs, not DatePickers with min and max (backdate, +366, end ≥ start).
    - The routing hint is missing.
    - Reason is required in dashapp but optional in Duncit, and dashapp has an extra handover field. Keep handover as a dashapp extra and make reason optional.
  - [ ] **Leave types:** a fixed `select` (casual, sick, earned, comp-off, unpaid, other) on the request and on `leave-types.code`. HR cannot add a type of their own. Make `leaveType` a code taken from HR's leave types.
  - [ ] **Notifications:** none (requested, decided, cancelled).

---

## 6. calendar: my HR calendar

**Duncit routes:** `/calendar` (`?month=YYYY-MM`)

**Duncit sources:**
- `pe/pages/calendar/index.tsx`, `CalendarPage.tsx`, `MonthGrid.tsx`, `CalendarDay.tsx`, `AgendaList.tsx`, `calendar-days.ts`, `calendar-event-text.ts`, `useMonthParam.ts`, `queries.ts`
- Server: `srv/modules/hr/calendar/calendar.service.ts`, `calendar.schema.ts`, `calendar.resolver.ts`

**Size:** 9 Duncit files (5 components, 4 helpers).

### Screen
- [ ] The month lives in `?month=YYYY-MM`. Previous and next buttons, and "This month". `pe/pages/calendar/useMonthParam.ts`, `CalendarPage.tsx`
- [ ] **Month grid:**
  - A read-only MUI `DateCalendar`.
  - Each day with an event gets a dot. Weekly offs are shaded.
  - A legend sits underneath.

  `pe/pages/calendar/MonthGrid.tsx`, `CalendarDay.tsx`, `calendar-days.ts`
- [ ] **Agenda list:**
  - Each event shows its title, a kind chip, its dates and a detail line.
  - Empty: "Nothing on the calendar this month."

  `pe/pages/calendar/AgendaList.tsx`
- [ ] **Event text** (`calendar-event-text.ts`):

  | Kind | Title | Detail |
  | --- | --- | --- |
  | HOLIDAY | the holiday name | |
  | LEAVE | my leave type | its status and half day |
  | TEAM_LEAVE | "{name} — {leaveType}" | |
  | PAYDAY | "Salary for {month}" | SCHEDULED "Released by Finance", or EXPECTED "Expected, from the pay day setting" |
  | TARGET_DUE | "Report on your {month} target" | |

### Server behaviour
- [ ] `myHrCalendar(month)` returns:
  - the month's weekly offs
  - holidays
  - my leave (pending and approved)
  - team leave (the people I manage, and my peers under the same manager)
  - PAYDAY, only when I have a line in that month's run. It is SCHEDULED from the run's `pay_on`, or EXPECTED from the pay-day setting (`payDateFor`).
  - TARGET_DUE on the reminder window's end day (`windowEndDayKey`) while my target is due

  `srv/modules/hr/calendar/calendar.service.ts`

### MCP
- Duncit: `employee_my_hr_calendar`.
- dashapp to add: [ ] `my_calendar` (read, by month).

### dashapp today
- Paths:
  - `emp/web/src/TeamCalendar.tsx`
  - `emp/server/src/routes.rs` `calendar`
  - `ui/kit/MonthCalendar.tsx`
- Status: **shallow**
- Gaps:
  - [ ] **Kinds:** holidays and leave only. There are no PAYDAY events (scheduled or expected) and no TARGET_DUE events.
  - [ ] **Month in the URL:** the month is React state, not `?month=`. There is no "This month" button.
  - [ ] **Agenda:** only a "Holidays this month" list. There is no agenda of every event with kind chips and detail lines, and no legend.
  - [ ] **Copy:** event titles use "You: Casual (pending)". Align with Duncit's per-kind text.

---

## 7. my-record: my HR record and contact details

**Duncit routes:** `/my-record`

**Duncit sources:**
- `pe/pages/my-record/MyHrRecordPage.tsx`, `MyRecordCards.tsx` (`MyJobCard`, `MyPayCard`, `MyBankCard`), `queries.ts`
- `pe/pages/my-record/contact-form/index.tsx`, `my-contact.form.tsx`, `my-contact.types.tsx`, `my-contact.form.cy.tsx`
- Shared schema: `pkg/forms/src/schemas/hr-contact.ts`
- Server: `srv/modules/hr/employee/employee.self.ts`, `employee.compensation.ts`, `compensation.model.ts`, `employee.bank.ts`, `employeeEvent.model.ts`
- Copy: `pkg/i18n/src/bundles/hr-employee.ts`, `hr-shared.ts`

**Size:** 7 Duncit files (5 components, 1 Cypress test, 1 helper).

### Screen
- [ ] When exited: a notice, "Your employment ended on {date}. This record is read-only." `pe/pages/my-record/MyHrRecordPage.tsx`
- [ ] **Job card:**
  - employee code, job title, employment type, department, location
  - manager (name)
  - joining date, probation end, notice days

  `pe/pages/my-record/MyRecordCards.tsx`
- [ ] **Pay card:**
  - Effective date, monthly gross, deductions, net, variable pay and annual CTC.
  - A component table: label, a "Target-linked" chip, type (earning, deduction or employer) and monthly amount.
  - Empty: "HR has not recorded your pay yet."

  `pe/pages/my-record/MyRecordCards.tsx`, `srv/modules/hr/employee/employee.compensation.ts`
- [ ] **Contact form**, in a section card on the page, not a dialog. `pe/pages/my-record/contact-form/my-contact.form.tsx`, `pkg/forms/src/schemas/hr-contact.ts`

  | Field | Rules |
  | --- | --- |
  | `personal_email` | email |
  | `phone_extension` + `phone` | dial code max 5, default "+91"; phone max 15 |
  | `current_address` | max 500 |
  | `permanent_address` | max 500 |
  | emergency contact `name`, `relation`, `phone_extension`, `phone` | name 60, relation 40; **all or nothing** |

  - Save stays disabled until the form is dirty.
  - The whole form is read-only when the person has exited.

- [ ] **Bank card:**
  - masked account number, IFSC, masked PAN, UAN
  - the hint "To change it, use Bank account", linking to `/bank-account`

  `pe/pages/my-record/MyRecordCards.tsx`

### Server behaviour
- [ ] `updateMyHrContact(input, expectedRevision)`:
  - Refused for an exited employee.
  - Answers CONFLICT on a stale revision; the page shows a conflict toast and reloads.

  `srv/modules/hr/employee/employee.self.ts`
- [ ] Every contact change writes a `CONTACT_UPDATED` employee event with the field-by-field diff, which HR sees in the employee's history. `srv/modules/hr/employee/employee.self.ts`, `employeeEvent.model.ts`
- [ ] `myHrProfile` returns the job, pay (the current compensation) and masked bank fields. PAN and the account number are never sent in full. `srv/modules/hr/employee/employee.self.ts`, `employee.bank.ts`

### MCP
- Duncit: `employee_my_hr_profile`, `employee_update_my_hr_contact` (write).
- dashapp to add:
  - [ ] Read: `my_profile` (job, pay, masked bank, contact).
  - [ ] Write: `update_my_contact` (with an expected version).

### dashapp today
- Paths:
  - `emp/web/src/MyRecord.tsx`, `emp/web/src/schemas.ts` (`contactSchema`)
  - `emp/server/src/routes.rs`: `me`, `contact`
  - `emp/portal.json` module `profiles`
- Status: **shallow**
- Gaps:
  - [ ] **No pay card at all.** `profiles` has no compensation fields: effective date, gross, deductions, net, variable, CTC, or components with the target-linked flag.
  - [ ] **Contact fields are flattened.**
    - One `phone` (max 40) with no dial code.
    - One `address`; there is no current/permanent split.
    - `emergencyContact` is free text (max 120) instead of name, relation, extension and phone with the all-or-nothing rule.
    - There is no "+91" default.
  - [ ] **Bank card:** no PAN (masked) or UAN, and no link to the Bank page.
  - [ ] **Contact editing:**
    - It is a dialog, not an inline form that is disabled until dirty.
    - There is no expected-version CONFLICT handling, because the server saves against its own current version.
    - There is no field-diff event for HR. `contactUpdatedAt` is stored, but HR is not sent what changed. Emit `employee.profiles.contact-updated` with the diff for the HR portal.
  - [ ] **Manager** is shown as an email, not a name.

---

## 8. payslips: my payslips

**Duncit routes:**
- `/payslips`: list
- `/payslips/:payslipId`: one payslip

**Duncit sources:**
- `pe/pages/payslips/index.tsx`, `PayslipsPage.tsx`, `PayslipCard.tsx`, `PayslipStatusChip.tsx`, `queries.ts`
- `pe/pages/payslips/detail/PayslipDetailPage.tsx`, `PayslipSummaryCard.tsx`, `PayslipLineSection.tsx`, `PayslipDownloadButton.tsx`, `payslip-sections.ts`
- Server: `srv/modules/hr/payroll/payroll.payslip.ts`, `payroll.mapper.ts` (`payslipStatusOf`), `payroll.notify.ts`, `payroll.resolver.ts`, `payroll.schema.ts`; `srv/services/pdf/document.ts`

**Size:** 10 Duncit files (8 components, 2 helpers).

### List page
- [ ] **Card grid**, one card per payslip:
  - month
  - status chip
  - net pay
  - "Pay date {date}"
  - clicking a card opens the detail page

  Empty state: "No payslips yet". `pe/pages/payslips/PayslipsPage.tsx`, `PayslipCard.tsx`
- [ ] **Status chip:**

  | Status | Label | Colour |
  | --- | --- | --- |
  | ON_HOLD | "On hold" | warning |
  | NOT_PAYABLE | "Nothing to pay" | |
  | SCHEDULED | | |
  | PROCESSING | | |
  | PAID | | success |
  | FAILED | "Payment delayed" | error |

  `pe/pages/payslips/PayslipStatusChip.tsx`

### Detail page
- [ ] Back button, title "Payslip for {month}", status chip and a **Download PDF** button. The button fetches `myPayslipPdfBase64` and saves `payslip-YYYY-MM.pdf`. `pe/pages/payslips/detail/PayslipDetailPage.tsx`, `PayslipDownloadButton.tsx`
- [ ] **Summary card:**
  - gross, total deductions and net
  - "Days paid {paid} of {total}"
  - unpaid days

  `pe/pages/payslips/detail/PayslipSummaryCard.tsx`
- [ ] **Payment card:** "Account ending {last4}", pay date, paid on and bank reference. Each shows "Not yet" when absent. `pe/pages/payslips/detail/PayslipDetailPage.tsx`
- [ ] **Line sections** (`payslip-sections.ts`, `PayslipLineSection.tsx`):
  - **Earnings**, with "Monthly amount X" under a prorated line.
  - **Target-linked pay:** "{month} target, {percent}% achieved".
  - **Deductions.**
  - **One-off adjustments**, with type and note.
  - **Employer contributions**, with a total and the hint "not part of net pay".

### Server behaviour
- [ ] `payslipService.mine` returns the last 36 **published** lines, newest first. Only the owner can read them. `srv/modules/hr/payroll/payroll.payslip.ts`
- [ ] `payslipStatusOf(line, payOn)` decides the status in this order:
  1. on hold → ON_HOLD
  2. otherwise the payout's status (PROCESSING, PAID or FAILED)
  3. otherwise, with no bank account → NOT_PAYABLE
  4. otherwise, with `pay_on` after today → SCHEDULED
  5. otherwise → PROCESSING

  `srv/modules/hr/payroll/payroll.mapper.ts`
- [ ] **PDF** (pdfkit):
  - a header band with the business name (from settings, else "Payslip") and "Payslip for {month}"
  - employee details, days paid and unpaid, the masked bank account and the pay date
  - Earnings and Deductions tables side by side
  - gross, deductions and **net** totals, with net in bold
  - the employer note "Paid by the employer on top of your salary: {label amount, …}."
  - a footer

  `srv/modules/hr/payroll/payroll.payslip.ts`, `srv/services/pdf/document.ts`
- [ ] **Notifications** (in-app plus email): "payslip ready" when the month is published (`PAYSLIP_READY_TEMPLATE`) and "salary paid" when the payout settles (`SALARY_PAID_TEMPLATE`). `srv/modules/hr/payroll/payroll.notify.ts`

### MCP
- Duncit: `employee_my_payslips`, `employee_my_payslip`, `employee_my_payslip_pdf_base64` (also through `uploads_download_file`).
- dashapp to add: [ ] Reads `list_my_payslips`, `get_my_payslip`, `my_payslip_pdf` (base64, or a file id for the engine's download).

### dashapp today
- Paths:
  - `emp/web/src/Payslips.tsx`
  - `emp/portal.json` module `payslips`
  - reaction `hr.payroll-lines.updated`
  - `emp/server/src/routes.rs` `mine`
- Status: **shallow**
- Gaps:
  - [ ] **No status.** `payslips` has no `status`, `paidOn`, `bankReference`, `bankLast4` or hold flag, so there is no ON_HOLD, NOT_PAYABLE, SCHEDULED, PROCESSING, PAID or FAILED chip. The HR or Finance payroll events must carry the payout status.
  - [ ] **No PDF.** Printing uses `window.print()`.
  - [ ] **Breakdown is JSON text.** `breakdown` and `adjustments` are JSON in `longtext` fields. There is no "Monthly amount" for prorated lines, and target-linked lines show only a percent with no month. There is no employer-contribution total or "not part of net pay" hint.
  - [ ] **Layout:** a table instead of a card grid. The detail view is not at `/payslips/:id`. There is no payment card.
  - [ ] **`net` field type:** `net` is `number` while `gross` and `deductions` are `currency`. Make it `currency`.
  - [ ] **Publishing and history:** no "published" gate and no 36-month cap. Rows appear as soon as HR sends a line.
  - [ ] **Notifications:** none (payslip ready, salary paid).

---

## 9. bank-account: my salary account and change requests

**Duncit routes:** `/bank-account`

**Duncit sources:**
- `pe/pages/bank-account/index.tsx`, `BankAccountPage.tsx`, `BankAccountCards.tsx` (`CurrentAccountCard`, `PendingChangeCard`), `BankHistoryList.tsx`, `BankChangeDialog.tsx`, `useBankActions.ts`, `queries.ts`
- `pe/pages/bank-account/bank-change/index.tsx`, `bank-change.form.tsx`, `bank-change.types.tsx`, `bank-change.form.cy.tsx`
- Shared schema: `pkg/forms/src/schemas/hr-bank-change.ts`; limits in `pkg/utils` (`HR_BANK_CHANGE_LIMITS`)
- Server: `srv/modules/hr/bankRequest/bankRequest.model.ts`, `.service.ts`, `.schema.ts`, `.resolver.ts`, `.notify.ts`; `srv/modules/hr/employee/employee.bank.ts`

**Size:** 11 Duncit files (9 components and hooks, 1 Cypress test, 1 helper).

### Screen
- [ ] **"Change salary account"** button, shown when `can_request`: there is no pending change and the person has not exited. `pe/pages/bank-account/BankAccountPage.tsx`
- [ ] **Current account card:** holder, masked number, IFSC and bank. Empty: "HR has no salary account on record for you yet." `pe/pages/bank-account/BankAccountCards.tsx`
- [ ] **Pending change card:**
  - The new account (masked), when it was asked, and the status "Waiting for HR".
  - A **Withdraw** button opens a ConfirmDialog: "Your salary stays with your current account.", with the buttons "Keep it" and "Withdraw".

  `pe/pages/bank-account/BankAccountCards.tsx`, `useBankActions.ts`
- [ ] **History list:** the last changes, each with:
  - a status chip: Waiting for HR, Approved, Declined or Withdrawn
  - "Asked on {date}"
  - "Note from HR: {note}"

  `pe/pages/bank-account/BankHistoryList.tsx`
- [ ] **Change form** (`pkg/forms/src/schemas/hr-bank-change.ts`):
  - An info alert at the top: "Nothing changes until HR approves it".
  - Fields:

    | Field | Rules |
    | --- | --- |
    | holder | 2–120 |
    | `account_number` | `^\d{6,18}$` |
    | confirm account number | must match |
    | IFSC | `^[A-Z]{4}0[A-Z0-9]{6}$`, upper-cased as typed |
    | `bank_name` | optional, max 80 |
    | **proof** | required; upload to a private folder `hr-bank-proof`; image or PDF |
    | note | max 500 |

  - One `client_request_id` per opening, kept across retries.

  `pe/pages/bank-account/bank-change/bank-change.form.tsx`, `BankChangeDialog.tsx`

### Server behaviour
- [ ] **Statuses:** PENDING → APPROVED, REJECTED or CANCELLED. Two partial unique indexes back the rules:
  - `{employee_id}` where `status = PENDING`, so only one request can wait per employee
  - `client_request_id`, for idempotent retries

  `srv/modules/hr/bankRequest/bankRequest.model.ts`
- [ ] **Account number at rest:** sealed (encrypted). Only the last 4 digits are kept in clear for display. `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **Proof:** must be a file in the requester's own private folder, of kind IMAGE or PDF. Anything else is refused. `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **Same account:** refused when the new account equals the current one. `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **Exited employees** cannot ask. `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **`cancelMyBankChange`:** the owner, PENDING only. It becomes CANCELLED ("Withdrawn"). `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **HR side**, for reference. Its UI is in the HR port.
  - The detail view shows the full number and a 10-minute signed proof link, and every view is logged.
  - Deciding is never allowed on your own request.
  - Approving writes the HR record through `bankService.update` and rolls the request back if that fails.

  `srv/modules/hr/bankRequest/bankRequest.service.ts`, `srv/modules/hr/employee/employee.bank.ts`
- [ ] **Notifications:** HR is told when a request is made. The employee gets the email `hr-bank-change-decided` with the outcome and the note. `srv/modules/hr/bankRequest/bankRequest.notify.ts`
- [ ] **History:** the last 10 requests. `srv/modules/hr/bankRequest/bankRequest.service.ts`

### MCP
- Duncit:
  - `employee_my_bank_account`
  - `employee_request_my_bank_change` (confirm)
  - `employee_cancel_my_bank_change` (destructive)
  - `hrBankChangeRequest` and `hrEmployeeBankDetails` are denylisted.
- dashapp to add:
  - [ ] Read: `my_bank_account` (masked current account, pending change, history).
  - [ ] Writes: `request_bank_change` (confirm; the proof as an uploaded file id), `withdraw_bank_change` (confirm).
  - [ ] Never return a full account number from any tool.

### dashapp today
- Paths:
  - `emp/web/src/Bank.tsx`, `emp/web/src/schemas.ts` (`bankSchema`)
  - `emp/server/src/routes.rs` `bank_change`
  - `emp/portal.json` module `bank-changes`
  - reaction `hr.bank-requests.updated`
- Status: **shallow**
- Gaps:
  - [ ] **Security:** `bank-changes.accountNumber` is stored in clear in a normal text field. The employee reads it back through `me/records/bank-changes`, generic `list_records` returns it to any reader, and the event to HR carries it. Seal it with `eng/seal.rs` (`Sealer`) and keep only `accountLast4` readable. `docs/duncit-port.md` lists this as open.
  - [ ] **No withdraw:** there is no `CANCELLED` status, route, button or confirm dialog.
  - [ ] **No confirm field:** there is no "confirm account number" field with a must-match rule.
  - [ ] **No idempotency:** there is no `clientRequestId`.
  - [ ] **Proof checks:** the accept list is checked only in the browser. The server must also check the proof is the requester's own upload, and an image or PDF.
  - [ ] **Status copy:** "Pending" and "Rejected" instead of "Waiting for HR" and "Declined". There is no "Note from HR:" label and no pending-change card. The history is not capped at 10.
  - [ ] **Reason length:** max 1000 in dashapp; Duncit's note is max 500.
  - [ ] **No current/pending link:** while a change waits, the page does not show which account it would switch to.
  - [ ] **Notifications:** none (to HR on request, to the employee on decision).

---

## Excluded routes

| Route | Reason |
| --- | --- |
| `/login` (`pe/pages/LoginPage.tsx`) | dashapp signs people in once through the shared `dashapp_sso` session and the shell. There is no per-portal login page. |
| `/profile` (`pkg/shell` `ProfilePage`) | The shared account profile has tabs Profile, Security, Login activity, Notifications and AI usage. It belongs to the dashapp shell / accounts portal, not to Employee. |
| `*` (redirect to `/`) | Router fallback; dashapp's `PortalApp` already sends unknown paths to the overview. |

No route in this portal is Duncit-only domain.

---

## Shared building blocks missing from dashapp

This list was checked against `ui/index.ts` and its `kit/`, `records/`, `sections/`, `charts/` and `shell/` folders, and against `eng/` (`extension.rs`, `mcp.rs`, `records.rs`, `files.rs`, `seal.rs`, `events.rs`, `calendar.rs`, `lib.rs`).

These already exist and should be reused, not rebuilt:

| Need | Existing building block |
| --- | --- |
| Month grid | `MonthCalendar` |
| Form dialog | `FormDialog` |
| Small display pieces | `Stat`, `KpiTiles`, `Card`, `KeyValues`, `StatusChip`, `Empty` |
| File upload | `FileInput` / `uploadFile` |
| Zod validation | `check` / `zodErrors` |
| Extension MCP tools | `McpTool::read/write` |
| Encryption | `Sealer` |
| Optimistic concurrency | record `version` / `Outcome::Conflict` |
| Working-day maths | `calendar::working_days` |

### ui
- [ ] **Server-paged data table for extension routes.** `RecordTable` and `ModuleToolbar` work only on module records through the generic API. The employee pages need the same table over a custom endpoint (`me/...`) with:
  - search
  - enum and text filters
  - sort
  - paging
  - URL-held status tabs that pin a filter
  - row menus
  - **disabled-with-reason row actions**
  - column state saved per table id

  Sources: `pkg/table/` (`DuncitTable`, `actionsColumn`), `pe/pages/expenses/MyExpensesTable.tsx`, `pe/pages/leave/LeaveRequestsTable.tsx`
- [ ] **URL-addressed tabs and sub-routes inside a custom section**: `/leave/team`, `/payslips/:id`, `/targets/:id`, `/expenses/new`, and query params like `?month=`. Today a custom section gets one path and keeps everything else in React state. Sources: `pe/pages/leave/useLeaveTabs.ts`, `pe/pages/calendar/useMonthParam.ts`, `pkg/tabs/`
- [ ] **Breadcrumbs** set by a detail page. `useSetBreadcrumbs` in `pkg/shell/`
- [ ] **Confirm dialog** with destructive styling and custom button labels ("Keep it" / "Withdraw"). `FormDialog` with `danger` and an empty body is used today. `pe/pages/expenses/ExpensesPage.tsx`, `pe/pages/bank-account/BankAccountCards.tsx`
- [ ] **Success toast / snackbar** and a `runAction` helper that keeps a dialog open on failure. `pe/lib/run-action.ts`
- [ ] **Field-array editor** (add and remove rows, minimum 1, maximum N). `pe/pages/targets/submit-target/AchievementRows.tsx`
- [ ] **Slider bound to a number field** (0–100 whole number). `pe/pages/targets/submit-target/CompletionField.tsx`
- [ ] **DatePicker field with min, max and disableFuture**, instead of a text `type="date"`. `pe/pages/leave/apply-leave/LeaveDateField.tsx`, `pe/pages/expenses/expense-claim-form/ExpenseClaimFields.tsx`
- [ ] **Single image-or-PDF upload field with a preview** for a form that is not a module record. It should use `uploadFile` but render as a form control with a thumbnail. `SingleImageUploadField` in `pkg/media-picker/`
- [ ] **Live preview panel pattern**: debounced server preview beside a form, showing info, warning or error. `pe/pages/leave/apply-leave/LeavePreviewPanel.tsx`, `useLeavePreview.ts`
- [ ] **Dashboard card frame** with an "Open" link and its own loading, empty and error states, so one failing card does not break the page. `pe/pages/dashboard/DashCard.tsx`
- [ ] **Arrangeable per-user widget grid** (drag, resize, saved). `pkg/dashboard/src/DuncitDashboard.tsx`
- [ ] **Month calendar extras**: dots per event day, a legend, and an agenda list next to the grid. `MonthCalendar` shows chips in cells only. `pe/pages/calendar/MonthGrid.tsx`, `AgendaList.tsx`
- [ ] **Progress bar display** (completion percent). `pe/pages/targets/detail/TargetReportView.tsx`
- [ ] **In-app notification bell** in the shell, with an unread count and a list. Duncit's reminders and decisions land there. `pkg/shell/` notifications, `srv/modules/targets/employeeTarget/employeeTarget.reminder.ts`
- [ ] **File download from base64 or a file id** with a chosen file name (`payslip-YYYY-MM.pdf`). `pe/pages/payslips/detail/PayslipDownloadButton.tsx`

### engine
- [ ] **Scheduled jobs for extensions.** A leader-only periodic hook on `Extension`; today only the hourly file sweep in `eng/lib.rs` runs. It is needed for the hourly target reminders (`srv/modules/targets/employeeTarget/employeeTarget.reminder.ts`).
- [ ] **Confirm flag on MCP tools.** `McpTool` has `reason` for writes but no "needs confirm" marker or `confirm: true` argument for destructive or sensitive actions such as applying for leave, deciding leave, asking for a bank change, or withdrawing. Source: `mcp/catalog/risk.ts`.
- [ ] **Idempotency key on create** (`client_request_id`). `Records::create` has no key, so a retried POST from a dialog or an agent makes a duplicate. Sources: `pe/pages/leave/ApplyLeaveDialog.tsx`, `pe/pages/bank-account/BankChangeDialog.tsx`, `srv/modules/targets/employeeTarget/employeeTarget.model.ts`
- [ ] **Sealed field type in portal definitions.** The value is stored with `Sealer`, readable only as masked (last 4), and revealed only to a named role with an audit entry. Each extension hand-rolls this today. Source: `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **Short-lived signed file links**, for example 10 minutes, for private proofs, with view logging. `eng/files.rs` serves files only to members by session. Source: `srv/modules/hr/bankRequest/bankRequest.service.ts`
- [ ] **Unique claim guard helper.** An atomic insert-or-refuse on a composite key, such as (person, day, half) for leave or (person, month) for targets, instead of read-then-write checks. Sources: `srv/modules/hr/leave/leave.model.ts`, `srv/modules/targets/employeeTarget/employeeTarget.model.ts`
- [ ] **Server-side query over an owner's records**, with search, filters, sort and paging, for extension `me/...` routes. `routes.rs::owned_by` loads every record of the module and filters in memory. Source: `srv/utils/table-query.ts`
- [ ] **PDF generation** from an extension (payslip). Source: `srv/services/pdf/document.ts`
- [ ] **Notify-a-person helper**, in-app plus email by template, routed through Communications with a once-per-day de-duplication lock. Today each portal must add its own outbox module and a Communications reaction. Sources: `srv/modules/hr/leave/leave.notify.ts`, `srv/modules/hr/bankRequest/bankRequest.notify.ts`, `srv/modules/hr/payroll/payroll.notify.ts`
