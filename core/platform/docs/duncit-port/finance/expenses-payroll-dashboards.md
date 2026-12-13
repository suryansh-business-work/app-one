# Finance port: expenses, payroll, dashboards and the portal shell

Parity checklist for moving Duncit's Finance console features into the dashapp `finance` portal. This part covers the portal shell and overview, the Startup dashboard, the company expense ledger and its dashboard and settings, employee expense claims, payroll release, default deductions and GST, rented items, round-offs, Slack alert routing and the profit calculator.

Other parts cover payments, refunds, payouts, withdrawals, send money, invoices and cancellations (payment-detail, payment-logs, payment-release, payment-trace, failed-payments, backout-refund, cancellations, order-refunds, user-refund-logs, withdrawals, send-money, payout-cycles, invoice-management, invoice-template).

The Duncit repo is read-only. Every `- [ ]` line names the Duncit file it comes from. Tick a line only when dashapp does the same thing: the same rule on the Rust server, the same control in the React + MUI page, and an MCP tool where one is listed.

## Path abbreviations

| Prefix | Means |
| --- | --- |
| `pf/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/finance/src/` |
| `F/` | `pf/pages/finance/` |
| `srv/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/` |
| `pkg/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/packages/` |
| `fin/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/finance/` |
| `eng/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/engine/src/` |
| `ui/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/ui/src/` |

## How Duncit's MCP tools are named

Duncit makes one MCP tool for every GraphQL Query and Mutation field (`srv/microservices/mcp/catalog/build.ts`). The name is `<category>_<field in snake_case>` (`srv/microservices/mcp/catalog/naming.ts`). The category comes from the module that declares the field (`srv/microservices/mcp/catalog/categories.ts`):

- `finance`: finance, payment, expense, expenseOption, founder, podCalculator and financePayroll type defs
- `employee`: employeeExpense
- `hr`: hrPayroll
- `venues`: venueRental
- `communications`: slackAlert

Tool help text lives in `srv/microservices/mcp/catalog/docs/finance-reads.docs.ts` and `srv/microservices/mcp/catalog/docs/access-finance-hr.docs.ts`. `markRentalRefunded` is denied (`srv/microservices/mcp/catalog/denylist.ts`).

Every tool runs the console's own resolver and role check, so MCP access matches console access.

dashapp today has only the engine's generic tools (`eng/mcp.rs`): `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`.

The write tools refuse every module marked `"writes": "extension"`. In this part those modules are `ledger`, `expenses`, `payroll`, `rentals`, `settings`, `alert-messages` and `profit-scenarios`. So today an agent can read them but cannot change any of them. Each group below lists the extension tools dashapp has to add. They need the shared engine hook described in "Shared building blocks".

---

## 1. shell-overview: portal shell, navigation and Finance overview

**Duncit routes:** `/`, `/login`, `/profile`, `*` (redirects to `/`)

**Duncit sources:**
- `pf/App.tsx`, `pf/main.tsx`
- `pf/config/app-config.ts`, `pf/config/url-configs.ts`, `pf/config/razorpay-dashboard.ts`
- `pf/lib/session.ts`, `pf/lib/paymentTrace.ts`
- `pf/components/AppShell.tsx`, `pf/components/TraceLink.tsx`, `pf/components/MovedToLoyalty.tsx`
- `pf/pages/LoginPage.tsx`, `pf/pages/DashboardPage.tsx`
- `F/dashboard/FinanceKpis.tsx`, `F/dashboard/index.tsx`, `F/dashboard/queries.ts`

**Size:** 9 Duncit components.

### Shell and access
- [ ] Navigation groups and order: Overview, Payments, Money Out, Rented Items, Invoices, Expenses, Settings, Calculators. Leave out Pods & Settlements, Pod Shop and Ecomm (Pet Store). `pf/config/app-config.ts`
- [ ] Teal accent `#0d9488` as the Finance brand colour. `pf/config/app-config.ts`
- [ ] Roles:
  - FINANCE_MANAGER reads and writes.
  - FINANCE_USER (FINANCE_READER) is a read-only analyst who sees every Finance page and changes nothing.
  - SUPER_ADMIN and CITY_ADMIN also write.
  - The required roles can be overridden per deployment (VITE_REQUIRED_ROLES).
  - Sources: `pf/config/app-config.ts`, `srv/modules/finance/expense/expense.resolver.ts` (FINANCE_RW / FINANCE_READ pattern)
- [ ] A city-scoped admin cannot change platform-wide money settings (fees, GST, payout rules). `srv/modules/finance/finance/finance.resolver.ts` (`assertPlatformFinanceWrite`)
- [ ] Login page. `pf/pages/LoginPage.tsx`
- [ ] Profile page at `/profile`. `pf/App.tsx`
- [ ] Unknown routes redirect to the dashboard. `pf/App.tsx`
- [ ] Session bootstrap. `pf/lib/session.ts`
- [ ] Shell change-log drawer: who changed what, with email, roles, surface, IP address and browser. `pf/components/AppShell.tsx` (`detailedChangeLogs`)
- [ ] Links to sibling consoles, built from the configured product domains. `pf/config/url-configs.ts`
- [ ] Trace links: any reference starting `DPAY-`, `pay_`, `order_` or `rfnd_` links to the payment trace page. `pf/lib/paymentTrace.ts`, `pf/components/TraceLink.tsx`. The trace page itself belongs to another part; the link component is shared UI.
- [ ] "Open in provider dashboard" deep links for gateway ids (payment, order, refund, payout). `pf/config/razorpay-dashboard.ts`
- [ ] "Moved" notice card for routes that now live in another console, with a link there. `pf/components/MovedToLoyalty.tsx`. Generic part only; the loyalty routes themselves are excluded.

### Overview dashboard
- [ ] Welcome dashboard (`finance.overview`) with draggable, resizable KPI widgets. The layout is saved per user. `pf/pages/DashboardPage.tsx`, `pkg/dashboard/src/DuncitDashboard.tsx`, `pkg/dashboard/src/useDashboardLayout.ts`, `pkg/dashboard/src/persistence.ts`
- [ ] Six KPI cards from `financeDashboardStats`. Each shows total, this month, last month and the month-on-month change as "+x% vs last month". `F/dashboard/FinanceKpis.tsx`, `F/dashboard/queries.ts`
  - [ ] Total revenue (GMV): sum of `total` over SUCCESS payments. `srv/modules/finance/finance/breakdown.service.ts` (`dashboardStats`)
  - [ ] Platform revenue (Duncit's own revenue): sum of the platform's share on approved partner releases. `srv/modules/finance/finance/breakdown.service.ts`
  - [ ] GST collected: sum of `gst_amount` over SUCCESS payments. `srv/modules/finance/finance/breakdown.service.ts`
  - [ ] Pending payouts: sum of `amount_requested` over PENDING releases (by `requested_at`). `srv/modules/finance/finance/breakdown.service.ts`
  - [ ] Completed payouts: sum of `approved_amount`, or the requested amount when none was approved, over APPROVED releases (by `reviewed_at`). `srv/modules/finance/finance/breakdown.service.ts`
  - [ ] Expenses: Duncit counts pod expenses. dashapp should count ledger spend. `F/dashboard/FinanceKpis.tsx`
- [ ] Month windows are calendar months in the server's time zone. `srv/modules/finance/finance/breakdown.service.ts` (`monthWindows`)
- [ ] `riseIsBad`: a rise shows red on spend and pending payouts, green on revenue. `F/dashboard/FinanceKpis.tsx`
- [ ] Money is formatted with the currency symbol from finance settings. `srv/modules/finance/finance/finance.resolver.ts` (`publicFinanceSettings`)

### Server behaviour
- [ ] Overview reads need the read roles; the analyst seat is included. `srv/modules/finance/finance/finance.resolver.ts`

### MCP
- **Duncit tools:** `finance_finance_dashboard_stats`, `finance_public_finance_settings`, `finance_finance_settings`
- **dashapp needs:**
  - `summary` (exists)
  - `finance_overview_stats` (read; each KPI as all-time, this month, last month and change)

### dashapp today
- **Covered by:**
  - The engine shell: `ui/shell/Shell.tsx`, `ui/shell/AppLauncher.tsx`, `ui/shell/UserMenu.tsx`
  - The overview section: `ui/sections/OverviewSection.tsx`, `ui/charts/KpiTiles.tsx`, `ui/charts/SpecChart.tsx`
  - The `fin/portal.json` KPIs: receivables, overdue, taken, failed-open, to-approve, releases-pending, withdrawals-pending, payroll-waiting, compensation-owed, spend
  - The `fin/portal.json` widgets: payments-by-status, invoices-by-status, claims-by-category, ledger-compensation, payments-per-day, ledger-per-day
  - Manager checks: `fin/web/src/common.tsx` (`useManager`)
- **Status: shallow.**
- **Gaps:**
  - KPIs show one figure. There is no this-month, last-month or month-on-month split, and no rise-is-bad colouring.
  - No GST-collected or platform-revenue KPI.
  - No draggable dashboard layout saved per user.
  - No read-only analyst role that sees every page. Today only `canManage` decides.
  - The change log does not show roles, surface, IP or browser.
  - No trace links and no provider-dashboard links.
  - No "moved" notice page.

---

## 2. startup-dashboard: founder / startup KPIs

**Duncit route:** `/startup-dashboard`

**Duncit sources:**
- Pages: `F/startup-dashboard/StartupDashboardPage.tsx`, `MetricGrid.tsx`, `KpiCard.tsx`, `MetricDrawer.tsx`, `Sparkline.tsx`, `format.ts`, `types.ts`, `queries.ts`, `index.tsx`
- Server: `srv/modules/finance/founder/founder.metrics.ts`, `founder.compute.ts`, `founder.service.ts`, `founder.resolver.ts`, `founder.schema.ts`, `founder.model.ts`

**Size:** 6 Duncit components.

### Screens
- [ ] Date range picker (from, to). The default runs from the first day of the month 11 months back to today. `F/startup-dashboard/StartupDashboardPage.tsx`, `srv/modules/finance/founder/founder.service.ts`
- [ ] Top strip of the headline cards (`FOUNDER_TOP_KEYS`): total_revenue, net_profit, cash_in_bank, burn_rate, runway_months, active_users, new_customers, retention_rate, total_orders, conversion_rate, growth_rate. `srv/modules/finance/founder/founder.metrics.ts`. active_venues is dropped as Duncit-only.
- [ ] One section per category, each with its metric grid. The sections can be dragged and resized in a saved layout (`finance.startup`). `F/startup-dashboard/MetricGrid.tsx`, `pkg/dashboard/src/DuncitDashboard.tsx`
  - Keep: Revenue, Profit, Expenses, Customers, Sales, Marketing, Product, Payments, Operations, North Star.
  - Drop: Venue/Marketplace and Community.
- [ ] KPI card:
  - value formatted by unit: currency, percent, number, months, minutes, rating, yes/no (`F/startup-dashboard/format.ts`)
  - delta arrow and % against the previous period of equal length
  - a "manual" chip on founder-entered metrics
  - an SVG sparkline of the monthly series
  - an info button and a settings button
  - Sources: `F/startup-dashboard/KpiCard.tsx`, `F/startup-dashboard/Sparkline.tsx`
- [ ] Metric drawer, info mode: plain-English definition and formula. `F/startup-dashboard/MetricDrawer.tsx`
- [ ] Metric drawer, settings mode:
  - shows the formula
  - a number input for a manual metric's own value
  - one number input per setting the formula reads (cash_in_bank, fixed_expenses_monthly, ad_spend)
  - each value saves with `saveFounderSetting`, then the dashboard reloads
  - Source: `F/startup-dashboard/MetricDrawer.tsx`
- [ ] Loading and error states. `F/startup-dashboard/StartupDashboardPage.tsx`

### Metric catalogue and how each is computed (`srv/modules/finance/founder/founder.metrics.ts`, `founder.compute.ts`)
- [ ] Catalogue entry fields: key, category, label, unit, definition, formula, computed or manual, setting keys. `founder.metrics.ts`
- [ ] Revenue (`founder.compute.ts`):
  - total_revenue = sum of SUCCESS payment totals in range
  - mrr = sum in the current calendar month
  - arr = mrr x 12
  - todays_revenue = sum since midnight UTC
  - revenue_growth_pct = (revenue - previous) / previous x 100; 100 when previous is 0 and revenue is above 0
  - aov = revenue / successful payment count
- [ ] Profit (`founder.compute.ts`):
  - gross_profit = sum of platform fee on SUCCESS payments
  - net_profit = gross_profit - total_expenses
  - profit_margin_pct = net / revenue x 100
  - ebitda = gross_profit - operating expenses
  - break_even_status = net_profit >= 0
- [ ] Expenses (`founder.compute.ts`):
  - total_expenses = sum of expense amounts by expense date
  - fixed_expenses comes from the `fixed_expenses_monthly` setting
  - variable_expenses = total - fixed
  - burn_rate = total expenses / months in range
  - cash_flow = revenue - expenses
  - runway_months = cash_in_bank / burn_rate
  - cash_in_bank is a setting
- [ ] Customers (`founder.compute.ts`):
  - total_customers = all users
  - active_customers = users with ACTIVE status
  - new_customers = users created in range, with delta
  - returning_customers = distinct users with 2 or more SUCCESS payments
  - Manual: retention_rate, churn_rate, csat, nps
- [ ] Payments: successful, failed, pending and refunded payment counts. subscription_renewals is manual. `founder.compute.ts`
- [ ] Operations (`founder.compute.ts`):
  - total_orders, completed_orders, pending_orders, cancelled_orders, with delta on total_orders
  - Duncit counts these from pod bookings. dashapp should use the orders or payments it holds.
  - Manual: avg_fulfillment_time, sla_compliance
- [ ] Product: dau, wau and mau are distinct active users over 1, 7 and 30 days. `srv/modules/platform/analytics/activeUser.model.ts` via `founder.compute.ts`. Manual: feature_adoption, user_retention, session_duration, crash_rate, app_rating.
- [ ] Sales: total_leads is the count of CRM leads. Manual: qualified_leads, conversion_rate, sales_pipeline, win_rate, lost_deals, avg_deal_size. `founder.metrics.ts`
- [ ] Marketing, all manual: website_visitors, organic_traffic, paid_traffic, cac (setting ad_spend), ltv, roas (ad_spend), roi, ctr, cpc, cpm. `founder.metrics.ts`
- [ ] North Star:
  - north_star_metric (manual)
  - growth_rate = revenue growth
  - active_users = MAU
  - arpu = revenue / active users
  - ltv_cac_ratio (manual)
  - customer_health_score (manual)
  - Source: `founder.metrics.ts`
- [ ] Monthly series: one bucket per calendar month in range, at most 60. `founder.compute.ts` (`monthBuckets`)

### Server behaviour
- [ ] A manual metric's value is the founder setting with the same key. Computed metrics carry their delta and series. `srv/modules/finance/founder/founder.service.ts` (`snapshot`)
- [ ] `saveFounderSetting` upserts `{key, value}`, trims the key, and saves a non-finite value as 0. `founder.service.ts`, `founder.model.ts`
- [ ] Permissions: anyone with read access reads; only SUPER_ADMIN, CITY_ADMIN and FINANCE_MANAGER save. `founder.resolver.ts`
- [ ] Cross-portal figures must reach finance as events, not as reads from another portal's database: lead counts from crm, active users from analytics, orders from wherever orders live. See the micro-frontend rule in the repo memory.

### MCP
- **Duncit tools:** `finance_founder_dashboard`, `finance_save_founder_setting`
- **dashapp needs:**
  - `finance_startup_dashboard` (read: from, to)
  - `finance_startup_metrics` (read: the catalogue with definitions and formulas)
  - `finance_startup_setting_save` (write: key, value; needs a reason)

### dashapp today
- **Covered by:**
  - `fin/web/src/Startup.tsx`
  - `GET /api/o/{org}/finance/startup` (`fin/server/src/routes.rs` to `fin/server/src/startup.rs`: `compute`, `answer`, `manual_metrics`)
  - `settings` module fields cashInBank, fixedExpensesMonthly, adSpend, manualMetrics (JSON)
- **Status: shallow.**
- **Gaps:**
  - About 20 metrics in three cards, against about 60 generic Duncit metrics in 10 categories.
  - No catalogue with definitions or formulas.
  - No info or settings drawer.
  - Manual values are typed as raw JSON in a settings form instead of per metric.
  - No "manual" chip and no sparklines.
  - No headline strip.
  - The default range is this month, not the last 11 months.
  - No Sales, Marketing, Product, Operations or North Star sections.
  - No active-user (DAU/WAU/MAU) or lead source events.
  - No saved draggable layout.
  - No MCP tools.

---

## 3. expense-ledger: company expense ledger (Duncit "Duncit Expenses")

**Duncit route:** `/ledger`

**Duncit sources:**
- Ledger page: `F/expense-management-page/ExpenseManagementPage.tsx`, `ExpenseDrawer.tsx`, `RefundTimeline.tsx`, `queries.ts`, `index.tsx`
- Ledger table: `F/expense-management-page/ExpenseTable/ExpenseTable.tsx`, `ExpenseTable/columns.tsx`, `ExpenseTable/index.tsx`
- Ledger form: `F/expense-management-page/expense-form/expense.form.tsx`, `ExpenseSpendFields.tsx`, `ExpenseCompensationFields.tsx`, `expense.schema.ts`, `expense.types.tsx`, `index.tsx`
- Expense config: `F/expense-config/ExpenseOptionSelect.tsx`, `RelatedEntityPicker.tsx`, `useExpenseOptions.ts`, `queries.ts`, `index.ts`

**Server sources:**
- `srv/modules/finance/expense/expense.model.ts`, `expense.service.ts`, `expense.schema.ts`, `expense.resolver.ts`
- `srv/modules/finance/expenseOption/expenseOption.sources.ts`, `expenseOption.service.ts`

**Size:** 14 Duncit components.

### List
- [ ] Server-side table (`expensesTable`) with paging, sort and filters. Its column state is saved under the table id `finance-expenses`. `F/expense-management-page/ExpenseTable/ExpenseTable.tsx`, `pkg/table/src/DuncitTable/`
- [ ] Default sort: date descending, then created_at descending. `srv/modules/finance/expense/expense.service.ts` (`EXPENSE_TABLE_CONFIG`)
- [ ] Columns (`F/expense-management-page/ExpenseTable/columns.tsx`):
  - date
  - category: chip, with the description as a caption
  - related from: entity name over the type label
  - vendor: with a "Receipt" link when a bill is attached
  - paid by: hidden by default
  - payment method: hidden by default
  - amount (gross)
  - compensated amount
  - compensation status: coloured chip (PENDING warning, PARTIAL info, FULL success, REJECTED error)
  - net amount: not sortable or filterable
  - created at
- [ ] Search placeholder "Search vendor, entity, payer, description or reference". The server searches vendor_name, description, reference, related_from_name and paid_by. `expense.service.ts`
- [ ] Filters (`expense.service.ts`, `F/expense-management-page/ExpenseTable/columns.tsx`):
  - enum: category, payment_method, related_from_type, compensation_status, compensation_method. Options come from the configured lists.
  - text: related_from_id, paid_by, vendor_name
  - date: date, created_at
  - number: amount, compensated_amount
- [ ] Summary card above the table, recomputed from the same filters. `F/expense-management-page/ExpenseManagementPage.tsx`, `srv/modules/finance/expense/expense.service.ts` (`summary`)
  - shows net total, a gross chip, a refunds chip, the count, and one net chip per category
  - a filter value reaches the summary only when exactly one option is picked (`tableStateToExpenseFilter`)
- [ ] Toolbar "New expense" button opens an empty drawer. A row click opens the drawer for that row. `ExpenseManagementPage.tsx`
- [ ] Empty state, loading state and error alert. `ExpenseManagementPage.tsx`

### Drawer and form
- [ ] Right-hand drawer, 480 px wide. `F/expense-management-page/ExpenseDrawer.tsx`
  - holds the form, a delete icon and, once saved, the refund timeline below
  - delete asks first: "This expense and every refund recorded against it will be removed."
- [ ] Spend fields (`ExpenseSpendFields.tsx`, `expense.schema.ts`):
  - date: required, defaults to today
  - category: required, active options only. A retired value already on the row shows as a disabled "(no longer offered)" item (`F/expense-config/ExpenseOptionSelect.tsx`).
  - amount: required, above 0
  - related-from type: optional. Changing it clears the entity.
  - related entity: required when a type is set (`F/expense-config/RelatedEntityPicker.tsx`)
  - vendor name: at most 200
  - paid by: at most 200
  - payment method: required
  - reference: at most 200
  - attachment: image or PDF upload to the `/expenses` folder, URL at most 2048
  - description: at most 1000
- [ ] Related entity picker (`F/expense-config/RelatedEntityPicker.tsx`, `srv/modules/finance/expenseOption/expenseOption.resolver.ts`):
  - searches the server as you type (300 ms debounce, 20 results, at most 50)
  - seeds the current entity's name on open
  - shows the entity's reference as a caption
- [ ] Compensation fields (`ExpenseCompensationFields.tsx`, `expense.schema.ts`):
  - method: optional, empty reads "Not decided yet"
  - compensated amount: at most the amount
  - compensation date
  - reference: at most 200
  - "rejected" switch
- [ ] Compensation status preview: rejected gives REJECTED; compensated at or below 0 gives PENDING; compensated at or above the amount gives FULL; anything else PARTIAL. It shows as a chip with an alert that the status is derived. `ExpenseCompensationFields.tsx`
- [ ] Sticky Save / Cancel footer. Server errors show inline. `expense.form.tsx`

### Refund timeline
- [ ] Chips for gross, refunded and net. `F/expense-management-page/RefundTimeline.tsx`
- [ ] Rows: "expense recorded" (minus) and each refund (plus, with date and note). Each refund has a remove action. `RefundTimeline.tsx`
- [ ] Add-refund form (date, amount, note). The amount is capped at the net remaining; the button is disabled when nothing remains. `RefundTimeline.tsx`

### Server behaviour (`srv/modules/finance/expense/expense.service.ts`, `expense.model.ts`)
- [ ] Ids: expense ids look like `exp_<time36><hex>`, refund ids like `ref_...`. Amounts round to 2 decimals. Text is trimmed and capped.
- [ ] Option keys are stored as sent, upper-cased, and are not checked against the list, so a retired key keeps its meaning. Defaults: category MISCELLANEOUS, method BANK_TRANSFER.
- [ ] The related entity's name is read server-side from its source and stored beside the id. An id the source cannot find is refused (`normalizeRelation`).
- [ ] Compensation status is derived on every write (`deriveCompensationStatus`). The compensated amount is clamped to 0..amount. pending_compensation = max(0, amount - compensated).
- [ ] An update cannot set the amount below refunds already recorded.
- [ ] Adding a refund needs an amount above 0 and at most the remaining amount, plus a valid date. The note is capped at 300.
- [ ] Removing a refund and deleting an expense both exist. Delete removes the expense and its refunds for good.
- [ ] Computed: refund_total, net_amount = amount - refund_total, pending_compensation.
- [ ] The summary aggregates by category: net per category, gross, refunds and count.
- [ ] Permissions: reads need the read roles, writes need SUPER_ADMIN, CITY_ADMIN or FINANCE_MANAGER. `expense.resolver.ts`
- [ ] Entity sources are a fixed server registry, never a collection name typed by an admin. `srv/modules/finance/expenseOption/expenseOption.sources.ts`. For dashapp, register finance-side copies of other portals' entities that arrive as events (project, client, event, team), so finance never reads another portal's database.

### Generic idea kept from the excluded `/pod-expenses` page
- [ ] Bill number field, a "bills uploaded vs missing" KPI and a "missing bill" tab, all on the ledger. `F/pod-expense-page/` (excluded route), `srv/modules/finance/podExpense/podExpense.service.ts`
- [ ] Roll-up by related entity (spend per project or client). `srv/modules/finance/podExpense/podExpense.totals.ts`

### MCP
- **Duncit tools:**
  - `finance_expenses`, `finance_expenses_table`, `finance_expense_summary`
  - `finance_create_expense`, `finance_update_expense`, `finance_delete_expense`
  - `finance_add_expense_refund`, `finance_remove_expense_refund`
  - `finance_expense_related_entities`, `finance_expense_related_entity`, `finance_expense_entity_sources`
  - `finance_expense_options`
- **dashapp needs:**
  - `list_records` / `get_record` on `ledger` (exist)
  - `finance_ledger_summary` (read, same filters as the list)
  - `finance_ledger_create`, `finance_ledger_update`, `finance_ledger_delete` (writes)
  - `finance_ledger_add_refund`, `finance_ledger_remove_refund` (writes)
  - `finance_related_entities` (read: search by type)

### dashapp today
- **Covered by:**
  - `ledger` module (`"writes": "extension"`) in `fin/portal.json`
  - `fin/web/src/Ledger.tsx`
  - `POST /api/o/{org}/finance/ledger`, `PUT .../ledger/{id}`, `POST .../ledger/{id}/refunds`, `DELETE .../ledger/{id}/refunds/{refund}` (`fin/server/src/routes.rs`)
  - `money::compensation_status` (`fin/server/src/money.rs`)
  - `dashboard::summary` (`fin/server/src/dashboard.rs`)
- **Status: shallow.**
- **Gaps:**
  - The plain table shows at most 100 rows: no search, filters, sort, paging or column chooser.
  - The summary does not follow filters and has no per-category chips.
  - No delete route; the generic delete refuses extension modules.
  - No drawer and no confirm dialog.
  - `relatedTo` is free text: no entity picker and no server-resolved name.
  - The form has no attachment upload, though the module has a file field.
  - Retired options are not shown as "(no longer offered)".
  - No read-only refund timeline.
  - No bill-number or missing-bill tracking and no per-entity roll-up.
  - No MCP writes.

---

## 4. expense-dashboard: expense analytics

**Duncit route:** `/expenses/dashboard`

**Duncit sources:**
- Page: `F/expense-dashboard-page/ExpenseDashboardPage.tsx`, `ExpenseDashboardFilters.tsx`, `ExpenseDashboardKpis.tsx`, `ExpenseBreakdownCard.tsx`, `queries.ts`, `index.tsx`
- Server: `srv/modules/finance/expense/expense.dashboard.ts`, `srv/modules/finance/expense/expense.service.ts` (`buildExpenseFilter`)

**Size:** 5 Duncit components.

### Screens
- [ ] Filters (`ExpenseDashboardFilters.tsx`):
  - from and to dates
  - category
  - related-from type; changing it clears the entity
  - related entity picker
  - compensation status
  - compensation method
  - paid-by text
  - a "Clear filters" button
  - blank fields are left out of the request
- [ ] KPI tiles (`ExpenseDashboardKpis.tsx`):
  - Total expenses, with a count hint
  - Total compensation
  - Pending compensation ("not yet paid back, not rejected")
  - This month, with a last-month hint
- [ ] Four state tiles (PENDING, PARTIAL, FULL, REJECTED), each with total and count. `ExpenseDashboardKpis.tsx`
- [ ] Breakdown cards by category, by related type and by compensation method. Each slice is a bar sized against the largest slice and shows total and count; a blank key reads "Not attributed". Labels come from the configured option lists on the client. `ExpenseBreakdownCard.tsx`
- [ ] Loading and error states. `ExpenseDashboardPage.tsx`

### Server behaviour (`srv/modules/finance/expense/expense.dashboard.ts`)
- [ ] One query answers the whole screen, so every tile and bar uses the same matched set.
- [ ] Grouped by compensation_status: total and count for each state, total compensation and pending compensation.
- [ ] "This month" and "last month" are calendar months in the server zone, over the filtered set.
- [ ] Breakdowns return stored keys, not labels, sorted by total descending. A missing key groups as `''` so the bars add up to the total.

### MCP
- **Duncit tools:** `finance_expense_dashboard`
- **dashapp needs:** `finance_ledger_dashboard` (read, with every filter above)

### dashapp today
- **Covered by:**
  - `fin/web/src/ExpenseDashboard.tsx`
  - `GET /api/o/{org}/finance/ledger/dashboard` (`fin/server/src/dashboard.rs` `dashboard()`), which returns byCategory, byCompensationMethod, byRelatedType, byStatus, currentMonth, previousMonth, totalCompensation, pendingCompensation and count
- **Status: shallow.**
- **Gaps:**
  - Only a from/to filter: no category, related type, entity, status, method or paid-by filters, and no clear button.
  - Bars are not sized against the largest slice and there is no "Not attributed" label check.
  - The aggregation runs in Rust over the loaded ledger rows, not in MongoDB, so it will not scale.
  - No MCP tool.

---

## 5. expense-settings: ledger option lists

**Duncit route:** `/settings/expenses`

**Duncit sources:**
- Page: `F/expense-settings-page/ExpenseSettingsPage.tsx`, `ExpenseOptionTable.tsx`, `ExpenseOptionDialog.tsx`, `index.tsx`
- Form: `F/expense-settings-page/expense-option-form/expense-option.form.tsx`, `expense-option.schema.ts`, `expense-option.types.tsx`, `index.tsx`
- `F/expense-config/queries.ts`

**Server sources:** `srv/modules/finance/expenseOption/expenseOption.model.ts`, `expenseOption.defaults.ts`, `expenseOption.service.ts`, `expenseOption.resolver.ts`, `expenseOption.schema.ts`, `expenseOption.sources.ts`

**Size:** 7 Duncit components.

### Screens
- [ ] One tab per list: Related-from types (the default), Categories, Payment methods, Compensation methods. The tab is kept in the URL. `F/expense-settings-page/ExpenseSettingsPage.tsx`, `pkg/tabs/`
- [ ] Info alert: "switch an option off rather than delete it". `ExpenseSettingsPage.tsx`
- [ ] Option table (client-side) (`ExpenseOptionTable.tsx`):
  - option: label over key
  - entity source: related types only
  - status chip: Offered or Hidden
  - "Used by" count
  - "Built-in" chip
  - actions
- [ ] Delete is disabled with a tooltip when the option is built-in or in use. Otherwise it asks for confirmation. `ExpenseOptionTable.tsx`
- [ ] Add / edit dialog (`ExpenseOptionDialog.tsx`, `expense-option.form.tsx`, `expense-option.schema.ts`):
  - label: required, at most 120
  - key: required, at most 60, locked on edit, with a live preview of the stored key (`toOptionKey`: upper-case, non-alphanumerics become `_`, edges trimmed)
  - entity source select: related types only
  - offered switch: default on
- [ ] Server errors show in an alert inside the dialog. `ExpenseOptionDialog.tsx`

### Server behaviour (`srv/modules/finance/expenseOption/*`)
- [ ] Kinds: RELATED_FROM_TYPE, CATEGORY, PAYMENT_METHOD, COMPENSATION_METHOD. An unknown kind is refused. `expenseOption.service.ts`
- [ ] Create (`expenseOption.service.ts`):
  - the key is made from the label when left out
  - label is required
  - a key already used in the same list is refused
  - sort order = last + 1
  - is_system is false
- [ ] Update can change label, entity source, sort order and active. The key never changes. `expenseOption.service.ts`
- [ ] Delete refuses a built-in option ("switch it off instead") and an option used by N expenses. `expenseOption.service.ts`
- [ ] usage_count = expenses whose field for that kind equals the key. `expenseOption.service.ts`
- [ ] Seeds on boot only insert missing rows, so relabels and switch-offs survive redeploys. `expenseOption.defaults.ts`, `expenseOption.service.ts` (`seedDefaults`)
  - Legacy categories are seeded off, so old rows keep their names.
  - Compensation methods include NOT_COMPENSATED as an explicit decision.
- [ ] `expenseOptions(kind)` returns active rows in order. `expenseOptionsTable(kind)` returns all rows with usage. `expenseEntitySources` returns the registry. `expenseOption.resolver.ts`
- [ ] Permissions: read roles read; SUPER_ADMIN, CITY_ADMIN and FINANCE_MANAGER write. `expenseOption.resolver.ts`

### MCP
- **Duncit tools:**
  - `finance_expense_options`, `finance_expense_options_table`, `finance_expense_entity_sources`
  - `finance_create_expense_option`, `finance_update_expense_option`, `finance_delete_expense_option`
- **dashapp needs:**
  - generic `list_records` / `create_record` / `update_record` / `delete_record` on `expense-options` (exist, since writes are `api`), but they bypass the guards below
  - `finance_expense_options` (read: merged built-ins plus saved, with usage counts)
  - `finance_expense_option_delete` (write, guarded)

### dashapp today
- **Covered by:**
  - `expense-options` module (`"writes": "api"`, unique kind+key, key pattern `^[A-Z0-9_]{1,60}$`) in `fin/portal.json`
  - `GET /api/o/{org}/finance/expense-options` (`fin/server/src/dashboard.rs` `merged_options`, built-ins in `DEFAULT_OPTIONS`)
  - `fin/web/src/ExpenseSettings.tsx`
- **Status: shallow.**
- **Gaps:**
  - No delete in the UI.
  - The server does not stop deleting a built-in or in-use option, and the generic API and MCP can delete anything.
  - The key can be changed through the generic API.
  - No usage count.
  - No entity-source column or field for related types.
  - No tab in the URL, no confirm dialog and no key preview.

---

## 6. employee-expenses: deciding employee expense claims

**Duncit route:** `/employee-expenses`

**Duncit sources:**
- Page: `F/employee-expense-page/EmployeeExpensePage.tsx`, `EmployeeExpenseKpis.tsx`, `ClaimDetails.tsx`, `ReviewClaimDialog.tsx`, `queries.ts`, `index.tsx`
- Table: `F/employee-expense-page/EmployeeExpensesTable/EmployeeExpensesTable.tsx`, `EmployeeExpensesTable/cells.tsx`, `EmployeeExpensesTable/index.tsx`
- Shared: `pkg/utils/src/employee-expense.ts`, `pkg/i18n/src/bundles/employee-expense.ts`

**Server sources:**
- `srv/modules/finance/employeeExpense/employeeExpense.service.ts`, `employeeExpense.resolver.ts`, `employeeExpense.model.ts`, `employeeExpense.schema.ts`
- `srv/modules/finance/finance/finance.slack.ts` (`announceExpenseClaim`)

**Size:** 8 Duncit components.

### Screens
- [ ] Tabs kept in the URL: Pending (the default), Approved, Rejected, All. Each tab pins the status filter. `EmployeeExpensePage.tsx`
- [ ] KPI tiles (`EmployeeExpenseKpis.tsx`):
  - Awaiting your decision: amount and count
  - Approved: amount and count
  - Rejected: amount and count
  - Claimed all time "across N employees"
- [ ] Table columns (default sort created_at descending) (`EmployeeExpensesTable/EmployeeExpensesTable.tsx`, `EmployeeExpensesTable/cells.tsx`):
  - employee: name over claim id
  - status: chip, not filterable
  - spend: category over merchant and description
  - amount
  - payment method: hidden by default
  - bill: link, or "Not attributed" in warning colour when no bill is attached
  - date
  - reviewed at
- [ ] Category enum (`pkg/utils/src/employee-expense.ts`): TRAVEL, FUEL, MEALS, ACCOMMODATION, OFFICE_SUPPLIES, SOFTWARE, INTERNET, PHONE, TRAINING, CLIENT_ENTERTAINMENT, MEDICAL, OTHER.
- [ ] Payment methods (`pkg/utils/src/employee-expense.ts`): UPI, BANK_TRANSFER, CASH, CARD, CHEQUE, OTHER.
- [ ] Search across employee name, employee email, claim id, merchant and description. `employeeExpense.service.ts` (`TABLE_CONFIG`)
- [ ] Row click opens the review dialog. `EmployeeExpensePage.tsx`
- [ ] Review dialog (`ReviewClaimDialog.tsx`, `ClaimDetails.tsx`):
  - a no-bill warning at the top
  - a claim details grid: employee, claim id, date, amount, category, method, merchant, reference, status, bill link
  - the description
  - for a decided claim, who decided and the review note
- [ ] Decision note field. Reject stays disabled until a note is entered. Approve and Reject show only while the claim is pending; otherwise the dialog says it is already decided. `ReviewClaimDialog.tsx`

### Server behaviour (`srv/modules/finance/employeeExpense/employeeExpense.service.ts`)
- [ ] The decision must be APPROVED or REJECTED. A rejection needs a reason the employee will read.
- [ ] A claim is decided once. The update filters on status PENDING, so a second decision gets "not awaiting a decision".
- [ ] Nobody decides their own claim: the claimant is excluded in the update filter too, and the refused attempt is logged (`assertNotOwnClaim`).
- [ ] The decision stores review_note, reviewed_by and reviewed_at.
- [ ] The summary groups by status (totals and counts), plus claim_count, claimed_total and the distinct employee count (`summaryOf`).
- [ ] Employee name and email are joined from the user record at read time (`pageOf`).
- [ ] When a claim is submitted, a Slack alert FINANCE_EXPENSE_CLAIM goes out with amount, employee and category, linking to `/employee-expenses?selectedtab=pending`. `srv/modules/finance/finance/finance.slack.ts`
- [ ] Permissions: read roles read; SUPER_ADMIN, CITY_ADMIN and FINANCE_MANAGER decide. Employees only touch their own claims; that side belongs to the employee portal. `employeeExpense.resolver.ts`

### MCP
- **Duncit tools:** `employee_employee_expenses_table`, `employee_employee_expense_summary`, `employee_review_employee_expense`. The employee side (`employee_my_employee_expenses_table` and others) belongs to the employee portal.
- **dashapp needs:**
  - `list_records` / `get_record` on `expenses` (exist)
  - `finance_expense_claims_summary` (read)
  - `finance_expense_claim_review` (write: decision, note)
  - `finance_expense_claim_mark_paid` (write: paidOn, reference)

### dashapp today
- **Covered by:**
  - `expenses` module (`"writes": "extension"`), filled by the reaction on `employee.expense-claims` created/updated (submitted) in `fin/portal.json`
  - `fin/web/src/Expenses.tsx` (queues "To review" and "Approved, to pay", plus a log)
  - `POST /api/o/{org}/finance/expenses/{id}/review` and `POST .../expenses/{id}/paid` (`fin/server/src/routes.rs`)
  - the `expense-claim` alert in `fin/server/src/alerts.rs`
- **Status: shallow.**
- **Gaps:**
  - No KPI tiles and no tabs in the URL.
  - No claim details grid and no missing-bill warning.
  - No own-claim guard: `submittedBy` is free text, so the claim needs the submitter's email or user id.
  - Categories differ from Duncit's list.
  - No payment method, merchant, reference or claim id on the record.
  - No server-side table.
  - No MCP writes.
  - dashapp's extra "paid" step is fine to keep.

**Depends on:** the employee portal's claim events (the `employee.expense-claims` payload must carry submitter id, email, method, merchant and bill).

---

## 7. payroll-release: releasing and paying payroll runs

**Duncit routes:** `/payroll`, `/payroll/:runId`

**Duncit sources:**
- Run list: `F/payroll-page/PayrollRunsPage.tsx`, `run-columns.tsx`, `run-scopes.ts`, `payroll-chips.tsx`, `payroll-access.ts`, `useAdminToday.ts`, `queries.ts`, `index.ts`
- Run detail: `F/payroll-page/detail/PayrollRunDetailPage.tsx`, `PayrollRunView.tsx`, `RunHeader.tsx`, `RunNotices.tsx`, `RunActions.tsx`, `RunSummaryCard.tsx`, `StepRows.tsx`, `PayoutSummaryChips.tsx`, `RunHistory.tsx`
- Lines and dialogs: `F/payroll-page/detail/PayrollLinesTable.tsx`, `line-columns.tsx`, `line-action.ts`, `ReleaseDialog.tsx`, `SendBackDialog.tsx`, `PayHeldDialog.tsx`, `useDecision.ts`, `usePayrollRun.ts`, `useRetryPayout.ts`
- Forms: `F/payroll-page/release-payroll/index.tsx`, `release-payroll.form.tsx`, `release-payroll.types.tsx`, `PayDateField.tsx`, `pay-date.ts`, `ReleaseFiguresSummary.tsx`, `ReleaseConfirmStep.tsx`, `F/payroll-page/payroll-note/index.tsx`, `payroll-note.form.tsx`, `payroll-note.types.tsx`
- Shared: `pkg/utils/src/hr-ops.ts`, `pkg/forms/src/schemas/hr-payroll.ts`, `pkg/i18n/src/bundles/finance-payroll.ts`

**Server sources:**
- `srv/modules/hr/payroll/payroll.release.ts`, `payroll.rules.ts`, `payroll.history.ts`, `payroll.resolver.ts`, `payroll.schema.ts`, `payroll.scheduler.ts`, `payroll.notify.ts`, `payroll.settle.ts`, `payroll.mapper.ts`, `payroll.model.ts`
- `srv/modules/finance/payout/payout.run.ts`, `payout.dispatch.ts`, `payout.refresh.ts`, `payout.patch.ts`, `razorpayX.gateway.ts`

**Size:** 26 Duncit components.

### Run list
- [ ] Tabs kept in the URL: Waiting (APPROVED), Released (RELEASED), Paid (COMPLETED), All. `F/payroll-page/PayrollRunsPage.tsx`, `run-scopes.ts`
- [ ] Columns: month (shown "November 2026"), status chip, employees, net, scheduled pay date, pay on. Month, status, employees and net sort; nothing filters. `F/payroll-page/run-columns.tsx`, `payroll-chips.tsx`
- [ ] A row opens `/payroll/:id`. `PayrollRunsPage.tsx`

### Run detail
- [ ] Header: month, status chip, back link. `F/payroll-page/detail/RunHeader.tsx`
- [ ] Notices (`F/payroll-page/detail/RunNotices.tsx`, `payroll-access.ts`):
  - the payout provider is not configured, so release is blocked
  - "you approved this run, someone else must release it"
  - read-only viewer
- [ ] Summary card (`RunSummaryCard.tsx`, `StepRows.tsx`, `PayoutSummaryChips.tsx`):
  - employees, held, gross, deductions, net
  - scheduled pay date and pay on
  - the approved, released and returned steps, each with who, when and note
  - once released, payout chips: paid, processing, failed, waiting, held
  - payable count, payable net and held count
- [ ] Actions (`RunActions.tsx`, `payroll-access.ts`):
  - Release and Send back, only for an APPROVED run
  - Release is blocked for a read-only viewer, for the approver, and when payouts are not configured
- [ ] Release dialog, step 1 (`F/payroll-page/release-payroll/*`):
  - pay date from today to today + 60 days, defaulting to the scheduled day unless that is past (`pay-date.ts`, `PayDateField.tsx`)
  - optional note, at most 500
  - figures summary: salaries, net total, held salaries excluded (`ReleaseFiguresSummary.tsx`)
- [ ] Release dialog, step 2: a warning-coloured confirmation that repeats count, amount and date, and flags a pay date of today. `ReleaseConfirmStep.tsx`
- [ ] Release sends the run's revision. A CONFLICT answer shows "this payroll changed, reload" and refetches. `F/payroll-page/detail/useDecision.ts`
- [ ] Send-back dialog: note required, 3 to 500 characters. `F/payroll-page/detail/SendBackDialog.tsx`, `payroll-note/*`
- [ ] Salary lines table (server-side) (`PayrollLinesTable.tsx`, `line-columns.tsx`):
  - employee, with code and department
  - bank "Ending last4"
  - IFSC
  - net
  - held chip with the hold note
  - payout chip with the attempt count (filter: PROCESSING, PAID, FAILED)
  - UTR (the bank's transfer reference)
  - failure reason
  - actions
- [ ] Line actions (`line-action.ts`):
  - a held line in a RELEASED or COMPLETED run with no payout offers "Pay held"
  - a FAILED payout offers "Retry"
  - a PROCESSING payout with a provider id offers "Refresh"
  - a PROCESSING payout without one offers "Retry"
- [ ] Pay-held dialog with an optional note. `F/payroll-page/detail/PayHeldDialog.tsx`
- [ ] History list: action and actor, then time and note. `RunHistory.tsx`
- [ ] Today is taken from the admin's time zone. `F/payroll-page/useAdminToday.ts`

### Server behaviour
- [ ] Run statuses DRAFT, APPROVED, RELEASED, COMPLETED. Only APPROVED can be released (`canReleaseRun`). `srv/modules/hr/payroll/payroll.rules.ts`
- [ ] History events: CREATED, RECOMPUTED, ADJUSTED, HELD, UNHELD, APPROVED, RETURNED, RELEASED, DELETED, LINE_RELEASED, PAYOUT_RETRIED, COMPLETED. `srv/modules/hr/payroll/payroll.history.ts`, `pkg/utils/src/hr-ops.ts`
- [ ] Release rules (`srv/modules/hr/payroll/payroll.release.ts`):
  - an expected_revision that differs gives CONFLICT
  - the approver cannot release (FORBIDDEN)
  - the pay date cannot be past or more than 60 days ahead
  - payable lines missing bank details are refused, naming the employees
- [ ] Release writes status RELEASED, pay_on and the released step, with revision + 1, conditional on the revision still matching. It records a RELEASED event (pay_on, payable count) in one transaction, then announces payslips ready. `payroll.release.ts`
- [ ] Each payable line's bank account is copied and sealed at release, so a later HR change cannot redirect released money. `payroll.release.ts` (`bankSnapshot`)
- [ ] Payable = not held, no blocking issue, net above 0. `payroll.rules.ts` (`isPayable`)
- [ ] Nothing is sent before the pay day. On it, each line is claimed with a conditional update before the provider is called, so a person and the scheduler cannot pay twice. Three payouts at a time; one idempotency key per attempt. `payroll.release.ts` (`claimLine`, `dispatchRun`), `srv/modules/finance/payout/payout.dispatch.ts`
- [ ] PAID is only what the provider reports, applied by the shared settle step. The run becomes COMPLETED when every line is paid. `srv/modules/hr/payroll/payroll.settle.ts`, `srv/modules/finance/payout/payout.run.ts`
- [ ] Retry (`payroll.release.ts`, `srv/modules/finance/payout/payout.patch.ts`, `payout.refresh.ts`):
  - a FAILED payout gets a new attempt with a new idempotency key
  - a PROCESSING payout without a provider id is resent
  - a PROCESSING payout with an id gets a status refresh
  - an already PAID line is refused
  - a PAYOUT_RETRIED event is recorded
- [ ] Pay held (`payroll.release.ts`):
  - only in a RELEASED or COMPLETED run
  - never by the approver
  - reads the bank account fresh
  - refuses blocking issues or a net at or below 0
  - a COMPLETED run goes back to RELEASED
  - records a LINE_RELEASED event
- [ ] Send back needs a note of 3 to 500 characters. HR roles or payroll-release roles may do it. `srv/modules/hr/payroll/payroll.resolver.ts`, `payroll.rules.ts`
- [ ] Scheduler (`srv/modules/hr/payroll/payroll.scheduler.ts`):
  - runs hourly on the leader only
  - drafts due runs (when enabled)
  - dispatches runs whose pay day has come
  - refreshes stale payouts
- [ ] Notifications (`srv/modules/hr/payroll/payroll.notify.ts`, `srv/modules/finance/finance/finance.slack.ts`):
  - email templates `hr-payroll-awaiting-release`, `hr-payslip-ready`, `hr-salary-paid`
  - an in-app note when HR gets a run back
  - Slack FINANCE_PAYROLL_APPROVED and FINANCE_PAYROLL_PAYOUT_FAILED
- [ ] Release roles: SUPER_ADMIN and FINANCE_MANAGER. Readers also get PAYROLL_READ_ROLES. `srv/modules/hr/payroll/payroll.history.ts`
- [ ] Limits: note at most 500, release at most 60 days ahead. `payroll.rules.ts` (`PAYROLL_LIMITS`)

### MCP
- **Duncit tools:**
  - `hr_hr_payroll_runs_table`, `hr_hr_payroll_run`, `hr_hr_payroll_lines_table`, `hr_hr_payroll_line`, `hr_hr_payroll_run_history`, `hr_hr_payroll_settings`
  - `hr_return_hr_payroll_run`
  - `finance_release_hr_payroll_run`, `finance_retry_hr_payroll_payout`, `finance_pay_held_hr_payroll_line`
- **dashapp needs:**
  - `list_records` / `get_record` on `payroll` (exist)
  - `finance_payroll_lines` (read)
  - `finance_payroll_history` (read)
  - `finance_payroll_release` (write: payOn, note, expected version)
  - `finance_payroll_return` (write: note)
  - `finance_payroll_retry_payout` (write)
  - `finance_payroll_pay_held` (write)

### dashapp today
- **Covered by:**
  - `payroll` module (`"writes": "extension"`), a summary record only (month, status awaiting-release/released/returned, payOn, employees, held, gross, deductions, net typed as a plain number, employer, release and return notes)
  - created by the reaction on `hr.payroll-runs.updated` approved
  - `fin/web/src/Payroll.tsx`
  - `POST /api/o/{org}/finance/payroll/{id}/release` and `.../return` (`fin/server/src/routes.rs`, `rules::check_payroll_release`)
  - HR reacts to `finance.payroll.updated`
  - HR keeps its own `payroll-runs` and `payroll-lines` modules (`core/platform/portals/hr/portal.json`)
- **Status: shallow.**
- **Gaps:**
  - No run detail page and no salary lines in finance. Line copies should come from HR events, not cross-portal reads.
  - No approver on the record, so no two-person rule.
  - No revision check: the client sends no version.
  - No bank snapshot, no payout provider, no scheduled dispatch, no payout statuses, no retry or pay-held.
  - No history.
  - No two-step confirmation.
  - No tabs, and no "payouts not configured" notice.
  - Statuses do not match: there is no "paid" (COMPLETED) state.
  - Money fields are not currency-typed.
  - No MCP writes.
  - The open item in `docs/duncit-port.md` (payslips not published when Finance releases before HR approves) stays.

**Depends on:**
- HR payroll events carrying run lines, the approver and the revision
- a payout provider in integrations

---

## 8. deductions-gst: default deductions and GST registration

**Duncit route:** `/default-deductions`

**Duncit sources:**
- Page: `F/default-deductions-page/DefaultDeductionsPage.tsx`, `DeductionSlider.tsx`, `GstRegistrationCard.tsx`, `VenuePricingDefaultsCard.tsx`, `index.tsx`, `queries.ts`
- GST form: `F/default-deductions-page/gst-registration-form/gst-registration.form.tsx`, `gst-registration.types.tsx`, `index.tsx`
- Shared: `pkg/forms/src/schemas/gst-registration.ts`, `pkg/utils/src/venue-pricing-inclusion.ts`, `pkg/i18n/src/bundles/finance.ts` (defaultDeductions, gstRegistration)

**Server sources:** `srv/modules/finance/finance/gstRegistration.ts`, `finance.resolver.ts`, `finance.model.ts`, `pricingInclusion.ts`

**Size:** 8 Duncit components.

### Screens
- [ ] Deduction sliders, step 0.5, each with a tooltip hint and a value chip (`DefaultDeductionsPage.tsx`, `DeductionSlider.tsx`):
  - platform fee %: max 30
  - partner commission %: Duncit's host
  - supplier commission %: Duncit's venue
  - product commission %: max 50
  - cancellation deduction %: Duncit's backout deduction
- [ ] Money-flow explainer alert. Save sends `updateFinanceSettings`; a success or error message follows. `DefaultDeductionsPage.tsx`
- [ ] GST card, "charging now" alert with three states (`GstRegistrationCard.tsx`):
  - warning: collecting GST without a GSTIN
  - info: "charging N%"
  - info: "not charging GST"
- [ ] GST form (`gst-registration.form.tsx`, `pkg/forms/src/schemas/gst-registration.ts`):
  - registered switch with on and off hints
  - GSTIN: at most 15 characters, upper-cased as typed
  - rate: 0 to 50, step 0.01
  - a warning when the switch changes ("turning on" or "turning off" GST)
  - Save is disabled until something changes, and the form reopens clean after saving
- [ ] Validation: registered needs a GSTIN, and any GSTIN must match the GSTIN pattern. `pkg/forms/src/schemas/gst-registration.ts`
- [ ] Pricing-inclusion defaults, the generic part of `VenuePricingDefaultsCard.tsx`: does a price include GST or is it added on top, and does it include commission or is it added on top. `pkg/utils/src/venue-pricing-inclusion.ts`, `srv/modules/finance/finance/pricingInclusion.ts`. Drop the per-venue and per-host override levels.

### Server behaviour (`srv/modules/finance/finance/gstRegistration.ts`, `finance.resolver.ts`)
- [ ] GST registration rules (`gstRegistration.ts`):
  - registered must be true or false
  - turning on needs a valid GSTIN
  - any GSTIN must be valid
  - gst_pct must be a number from 0 to 50
  - turning off keeps the GSTIN and rate for later
- [ ] effective_gst_pct = gst_pct when registered, else 0. collecting_without_gstin = effective above 0 and no valid GSTIN. `gstRegistration.ts`
- [ ] Legacy settings with no switch read as registered when they charge GST or hold a valid GSTIN. `gstRegistration.ts` (`isGstRegistered`)
- [ ] Each change is logged with the actor and before/after values. `gstRegistration.ts`
- [ ] Each payment freezes the rate it was charged at, so a change only affects new bills. `gstRegistration.ts` (doc)
- [ ] `updateFinanceSettings` (`finance.resolver.ts`):
  - validates percentage and payout inputs
  - refuses blanking the GSTIN while registered (`assertBusinessGstin`)
  - sets nested settings field by field so a partial save never wipes siblings
  - only platform-wide admins may write
- [ ] Public settings expose only the effective GST, so every client previews what the server charges. `finance.resolver.ts` (`publicFinanceSettings`)

### MCP
- **Duncit tools:** `finance_finance_settings`, `finance_update_finance_settings`, `finance_gst_registration`, `finance_update_gst_registration`, `finance_public_finance_settings`
- **dashapp needs:**
  - `finance_settings_get` (read)
  - `finance_settings_update` (write, partial, validated)
  - `finance_gst_registration` (read: effective rate and warning)
  - `finance_gst_registration_update` (write)

### dashapp today
- **Covered by:**
  - the `settings` module (`"writes": "extension"`): gstRegistered, gstin, gstPct, platformFeePct, partnerCommissionPct, supplierCommissionPct, productCommissionPct, channelCutPct, cancellationDeductionPct
  - `fin/web/src/Deductions.tsx`, `fin/web/src/SettingsForm.tsx`
  - `PUT /api/o/{org}/finance/settings`, with GSTIN checked in `fin/server/src/rules.rs` and `fin/web/src/schemas.ts`
- **Status: shallow.**
- **Gaps:**
  - Number fields instead of sliders with chips and hints.
  - No "charging now" alert and no warning when the switch changes.
  - No effective-rate or collecting-without-GSTIN read model.
  - No before/after audit entry beyond the generic activity.
  - No pricing-inclusion defaults.
  - No MCP writes.

---

## 9. rentals: rented items and rental settings

**Duncit routes:** `/rented-items` (the drawer is addressed `?rental=<id>`), `/rented-items/settings`

**Duncit sources:**
- Pages: `F/rented-items-page/RentedItemsPage.tsx`, `F/rented-items-page/index.tsx`
- Bookings: `pkg/venue-rentals/src/bookings/FinanceRentalBookings.tsx`, `rental-booking-columns.tsx`, `rental-chips.tsx`, `RentalBookingsBoard.tsx`
- Detail: `pkg/venue-rentals/src/bookings/detail/RentalDetailDrawer.tsx`, `RentalDetailBody.tsx`, `DetailSection.tsx`, `RentalSummarySection.tsx`, `RentalPartiesSections.tsx`, `RentalMoneySections.tsx`, `RentalGatewaySections.tsx`, `RentalProofsSection.tsx`, `RentalProofDialog.tsx`, `ProofPhotoLightbox.tsx`, `RentalTimelineSection.tsx`, `SendRentalRefundDialog.tsx`
- Forms: `pkg/venue-rentals/src/bookings/send-refund/*`, `pkg/venue-rentals/src/bookings/add-proof/*`, `pkg/forms/src/schemas/rental-proof.ts`
- Settings: `F/rented-items-settings-page/RentedItemsSettingsPage.tsx`, `queries.ts`, `rental-settings-form/rental-settings.form.tsx`, `rental-settings-form/rental-settings.schema.ts`, `rental-settings-form/rental-settings.types.tsx`
- Copy: `pkg/i18n/src/bundles/finance.ts` (rentedItems)

**Server sources:** `srv/modules/venues/venueRental/rentalSettings.service.ts`, `rentalSettings.model.ts`, `rentalRefund.service.ts`, `rentalRefundState.ts`, `rentalLifecycle.service.ts`, `rentalBookingTable.service.ts`, `rentalDetail.service.ts`, `rentalNotify.ts`, `rentalOutcome.ts`, `rentalPayout.service.ts`, `venueRental.resolver.ts`, `venueRental.schema.ts`

**Dropped as Duncit-only:** pod and venue detail sections, the guest's Duncit profile link, pod titles, and venue-side marking and stats. Read "venue" as the item owner or partner.

**Size:** 28 Duncit components (2 page, 21 shared booking and detail, 5 settings).

### List
- [ ] Server-side table (`rentalBookingsTable`) (`pkg/venue-rentals/src/bookings/rental-booking-columns.tsx`, `rental-chips.tsx`):
  - created at
  - item: with quantity and units
  - booking context: Duncit's pod title, to be renamed
  - renter name
  - rent and deposit
  - status enum: BOOKED, UNAVAILABLE, CANCELLED, RELEASED, RETURNED, DAMAGED
  - damage
  - refund eligible, outstanding, refunded
  - refund state chip
  - owner amount and commission
  - hidden: payment reference, deposit at owner, refund status
- [ ] A row opens the detail drawer, addressed in the URL as `?rental=<id>`. `pkg/venue-rentals/src/bookings/FinanceRentalBookings.tsx`

### Detail drawer (640 px)
- [ ] Summary: quantity, rate, duration line, booking id, order reference, booked on, closed on. `RentalSummarySection.tsx`
- [ ] Renter: name, plus email for Finance. `RentalPartiesSections.tsx`
- [ ] Money: rent, deposit, commission, owner amount, damage with its note, deposit policy. `RentalMoneySections.tsx`
- [ ] Refund (`RentalMoneySections.tsx`, `SendRentalRefundDialog.tsx`, `send-refund/*`):
  - eligible, pending, refunded, outstanding, and the review reason
  - "Send refund via gateway" shows only in REQUIRES_REVIEW
  - sending needs a note of at least 10 characters
- [ ] Refund attempts: source, gateway status, amount, requested and processed times, gateway id, attempts, last error. `RentalGatewaySections.tsx`
- [ ] Payment (Finance only): the gateway payment for the booking. `RentalGatewaySections.tsx`
- [ ] Proofs: note and photos with a lightbox and "added by". Adding a proof takes up to 6 images and a note of at most 1000. `RentalProofsSection.tsx`, `RentalProofDialog.tsx`, `ProofPhotoLightbox.tsx`, `add-proof/*`, `pkg/forms/src/schemas/rental-proof.ts`
- [ ] Timeline: event, actor, amount, detail, time. `RentalTimelineSection.tsx`
  - events: BOOKED, UNAVAILABLE, CANCELLED, RELEASED, RETURNED, DAMAGED, AUTO_RELEASED, RESTORED, REFUND_QUEUED, REFUND_PROCESSING, REFUND_SUCCEEDED, REFUND_FAILED, REFUND_REVIEW, FINANCE_SENT_REFUND, MANUAL_REFUND_MARK, MANUAL_MARK_VOIDED, PROOF_ADDED, NOTIFIED
  - actors: SYSTEM, FINANCE, OWNER, RENTER, GATEWAY

### Settings page
- [ ] Settings form (`F/rented-items-settings-page/rental-settings-form/rental-settings.form.tsx`, `rental-settings.schema.ts`):
  - enabled switch
  - terms: rich text, at most 50,000 characters
  - commission %: 0 to 100
  - rent refundable on backout (cancellation)
  - deposit refundable
  - booking cutoff hours: whole number 0 to 168
  - deposit auto-release days: whole number 1 to 60
  - each field has a hint
  - Save is disabled until something changes
- [ ] The server enforces the same bounds ("must be a whole number from X to Y"). `srv/modules/venues/venueRental/rentalSettings.service.ts`

### Server behaviour
- [ ] Refund states: NOT_ELIGIBLE, AWAITING_RETURN, ELIGIBLE, PROCESSING, REFUNDED, FAILED, REQUIRES_REVIEW, IN_PAYMENT. `srv/modules/venues/venueRental/rentalRefundState.ts`
- [ ] Closing a booking (RETURNED, DAMAGED or RELEASED) settles the money and queues the refund at the gateway. Queueing never throws; a sweep retries anything that did not queue. `rentalLifecycle.service.ts`, `rentalRefund.service.ts` (`queueRentalRefund`, `runRentalRefundSweep`)
- [ ] Deposit auto-release job: a booking still open `deposit_auto_release_days` after it ends is closed as RETURNED with `auto: true`, recorded as AUTO_RELEASED. `rentalLifecycle.service.ts`
- [ ] The gateway refund outcome syncs back to the booking: a success notifies the renter, and a reconciliation hold notifies of the delay. `rentalRefund.service.ts` (`syncRentalRefund`), `rentalNotify.ts`
- [ ] Finance can send a refund only in REQUIRES_REVIEW (otherwise CONFLICT), with a note of at least 10 characters. This records FINANCE_SENT_REFUND. `rentalRefund.service.ts` (`sendRentalRefundByFinance`)
- [ ] Refunds can never be marked paid by hand; the old route is retired and denied on MCP. `rentalLifecycle.service.ts`, `srv/microservices/mcp/catalog/denylist.ts`
- [ ] Booking cutoff: renting closes N hours before the booked slot starts; 0 means at the start. `venueRental.schema.ts`
- [ ] Owner payout and commission split. `rentalPayout.service.ts`, `rentalOutcome.ts`
- [ ] Notifications: booked, returned, ended (renter left or booking cancelled), refund processed, refund delayed. `rentalNotify.ts`
- [ ] Permissions: Finance reads all bookings and settings; Finance managers write settings and send refunds. `venueRental.resolver.ts`

### MCP
- **Duncit tools:**
  - `venues_rental_bookings_table`, `venues_rental_booking_detail`
  - `venues_rental_settings`, `venues_update_rental_settings`
  - `venues_send_rental_refund`, `venues_add_rental_booking_proof`
  - `markRentalRefunded` is denied
- **dashapp needs:**
  - `list_records` / `get_record` on `rentals` (exist)
  - `finance_rental_detail` (read: timeline, attempts, proofs)
  - `finance_rental_close` (write: outcome, damage, note)
  - `finance_rental_send_refund` (write: note)
  - `finance_rental_add_proof` (write)
  - `finance_rental_settings_get` (read)
  - `finance_rental_settings_update` (write)

### dashapp today
- **Covered by:**
  - `rentals` module (`"writes": "extension"`: item, renter, renterEmail, owner, dates, rentAmount, depositAmount, status booked/returned/damaged/released/cancelled, damageClaim, refundDue, ownerAmount, commissionAmount, refundStatus not-eligible/awaiting-return/due/in-payment/refunded/requires-review, refundedAmount, refundReference, closedAt, proof file, notes)
  - rental fields in the `settings` module: rentalsEnabled, rentalCommissionPct, rentalCutoffHours, rentalAutoReleaseDays, rentRefundableOnCancel, depositRefundable, rentalTerms as long text
  - `fin/web/src/Rentals.tsx` (a queue of booked rentals, a close dialog, a settings form, a log)
  - `POST /api/o/{org}/finance/rentals/{id}/close`
  - `money::settle_rental` (`fin/server/src/money.rs`)
- **Status: shallow.**
- **Gaps:**
  - No server-side table with these columns.
  - No URL-addressed detail drawer and none of its sections.
  - No refund attempts.
  - No multi-photo proofs or lightbox: one file field only.
  - No timeline events.
  - No gateway refund, sweep or sync, and no REQUIRES_REVIEW "send refund" action.
  - The refund state set differs: no ELIGIBLE, PROCESSING or FAILED.
  - No deposit auto-release job.
  - Cutoff hours are stored but not enforced anywhere.
  - No quantity, units, rate or duration.
  - Terms are plain text, not rich text.
  - No notifications.
  - No MCP writes.

**Depends on:** a gateway refund adapter in integrations, and wherever rentals are booked (they arrive as events).

---

## 10. round-offs: rounding added to bills

**Duncit route:** `/round-offs`

**Duncit sources:**
- Page: `F/round-offs-page/RoundOffsPage.tsx`, `RoundOffsTable.tsx`, `queries.ts`, `index.ts`
- Server: `srv/modules/finance/payment/payment.roundoff.ts`, `payment.roundoff.service.ts`, `payment.source.ts`, `payment.gatewayIds.ts`

**Dropped:** the coins column and the coin identity (Duncit coin). The Duncit-specific source values POD_BOOKING, POD_SHOP and ECOMM become a generic source or channel.

**Size:** 2 Duncit components.

### Screens
- [ ] Totals strip over every matching payment, not just the page: count, round-off total, collected round-off total. `F/round-offs-page/RoundOffsPage.tsx`, `srv/modules/finance/payment/payment.roundoff.service.ts` (`summaryFor`)
- [ ] Server-side table (`RoundOffsTable.tsx`):
  - when
  - ids: payment id, invoice number and gateway ids, each a trace link
  - customer: name and email
  - source enum
  - bill amount before rounding
  - round-off
  - total charged
  - status enum
  - hidden: description, paid at
- [ ] Default sort created_at descending. Search across payment id, invoice number, customer name, customer email and gateway ids. `payment.roundoff.service.ts` (`ROUND_OFF_TABLE_CONFIG`)
- [ ] Filters: status, created/paid date, round-off and total ranges, customer name, payment id, source. `payment.roundoff.service.ts`
- [ ] Refreshes every 30 seconds. A row opens that payment's detail page (another part). `RoundOffsPage.tsx`

### Server behaviour
- [ ] Rule: a bill is rounded up to the next whole unit before other credits are applied, computed in minor units so float error never adds a unit. round_off is at least 0 and below 1. It is its own line: never part of taxable value, tax, fees or commissions. `srv/modules/finance/payment/payment.roundoff.ts` (`roundUpBill`)
- [ ] Base filter: round_off above 0. A client filter can only narrow it. The source filter is derived, not stored. `payment.roundoff.service.ts`
- [ ] Collected round-off counts only where status is SUCCESS and total is above 0. `payment.roundoff.service.ts` (`COLLECTED`)
- [ ] bill_amount = total + credits - round_off (derived). `payment.roundoff.service.ts` (`toRoundOffRow`)

### MCP
- **Duncit tools:** `finance_payment_round_offs_table`
- **dashapp needs:** `finance_round_offs` (read: paged rows and totals, same filters)

### dashapp today
- **Covered by:**
  - `fin/web/src/RoundOffs.tsx` (range picker; stats for total and count; table of day, payment, customer, total, round-off)
  - `GET /api/o/{org}/finance/round-offs`
  - `money::round_up_bill`, `money::round_off_of`
- **Status: shallow.**
- **Gaps:**
  - No collected total.
  - No source, status or gateway-id columns.
  - No search, filters, sort or paging.
  - No 30-second refresh.
  - No row link to the payment.
  - No bill-before-rounding column.
  - No MCP tool.

---

## 11. slack-alerts: Finance Slack alert routing

**Duncit route:** `/settings/slack-alerts`

**Duncit sources:**
- Page: `F/slack-alerts-page/index.tsx`
- UI: `pkg/slack/src/mui/SlackAlertRouteCard.tsx`, `SlackAlertEventRow.tsx`, `useSlackAlertRoutes.ts`, `queries.ts`, `pkg/slack/src/alerts.ts`

**Server sources:**
- `srv/modules/platform/slack/alerts/slackAlert.schema.ts`, `slackAlert.resolver.ts`, `slackAlert.service.ts`, `slackAlert.events.ts`, `slackAlert.message.ts`, `slackAlert.notify.ts`, `slackAlert.model.ts`
- `srv/modules/finance/finance/finance.slack.ts`

**Size:** 3 Duncit components (page, card, event row).

### Screens
- [ ] One row per Finance event (`pkg/slack/src/mui/SlackAlertEventRow.tsx`):
  - picks a channel from the channels the bot can see, or Off (empty)
  - keeps showing the saved channel's name even when the bot can no longer see it
  - a "Send test" button per event
- [ ] Card states (`pkg/slack/src/mui/SlackAlertRouteCard.tsx`):
  - loading bar
  - error alert
  - "Slack not configured" warning
  - "channel list unreachable: <error>" warning
  - read-only info for non-managers
  - Save disabled until something changes
  - success snackbar
- [ ] Subtitle: Slack is only a notification and every record is still saved in the console, so "Off" never reads as "stop taking these". `SlackAlertRouteCard.tsx`

### Server behaviour
- [ ] Finance events, each with an icon and the console path its button opens: FINANCE_WITHDRAWAL_REQUESTED, FINANCE_WITHDRAWAL_FAILED, FINANCE_SEND_MONEY_FAILED, FINANCE_PAYOUT_REVERSED, FINANCE_PAYMENT_RELEASE_SUBMITTED, FINANCE_PAYROLL_APPROVED, FINANCE_PAYROLL_PAYOUT_FAILED, FINANCE_REFUND_STUCK, FINANCE_REFUND_REFUSED, FINANCE_PAYMENT_CLAIM, FINANCE_BOOKING_FAILED, FINANCE_BACKOUT_REFUND_DUE, FINANCE_EXPENSE_CLAIM. `srv/modules/platform/slack/alerts/slackAlert.events.ts`, `slackAlert.schema.ts`
- [ ] The message carries an amount, a reference, labelled fields, a summary and a button to the record. `slackAlert.message.ts`, `srv/modules/finance/finance/finance.slack.ts`
- [ ] Saving routes: events left out keep their channel; an empty channel turns the event off; a channel must be one the bot can see. `slackAlert.service.ts`
- [ ] The test send posts a sample alert for one event to its saved channel. `slackAlert.service.ts`
- [ ] Every post is logged as SENT or FAILED, with channel, permalink, error, entity id, reference, title, summary, link and time. `slackAlert.model.ts`
- [ ] Permissions: read for communications staff, FINANCE_MANAGER and the Finance reader; write for communications staff and FINANCE_MANAGER. `slackAlert.resolver.ts`

### MCP
- **Duncit tools:** `communications_slack_alert_settings`, `communications_update_slack_alert_routes`, `communications_send_slack_alert_test`, `communications_slack_alert_logs`, `communications_slack_alert_log_summary`
- **dashapp needs:**
  - generic CRUD on `alert-rules` (exists)
  - `finance_alert_test` (write: send a sample for one rule)
  - `list_records` on `alert-messages` (exists)

### dashapp today
- **Covered by:**
  - `alert-rules` module (`"writes": "api"`: event select of the 13 events, channel email/slack/whatsapp, destination, minAmount, enabled)
  - `alert-messages` module
  - `fin/server/src/alerts.rs` (`alert_of`, `rule_takes`, `raise`): queues messages that communications sends
  - sections `alerts` and `alert-messages`
  - communications has `slack-channels` (`core/platform/portals/communications/portal.json`)
- **Status: shallow.** dashapp's rule model already goes further, with several channels and a minimum amount.
- **Gaps:**
  - The destination is free text: no picker from Slack channels known to communications. Finance needs a local copy built from events.
  - No test send.
  - No "Slack not configured" or "unreachable" state.
  - No one-screen editor with a row per event.
  - The message has no deep-link button to the finance record.

**Depends on:** communications' Slack channels.

---

## 12. profit-calculator: generic profit calculator (from Duncit's pod-profit)

**Duncit route:** `/calculators/pod-profit`, ported as a generic offering-profit calculator.

**Duncit sources:**
- Shell and hooks: `pf/pages/calculators/pod-profit/index.tsx`, `calculate.ts`, `types.ts`, `useCalculator.ts`, `useCalculatorDefaults.ts`
- Inputs: `PodInputsCard.tsx`, `VenueHostCard.tsx`, `PercentSlider.tsx`, `ExpensesCard/index.tsx`, `ExpensesCard/ExpenseRow.tsx`
- Results: `ResultsCard/index.tsx`, `ResultsCard/CostsSection.tsx`, `ResultsCard/ProjectedSection.tsx`, `ResultsCard/Row.tsx`
- Charts: `charts/ChartCard.tsx`, `charts/MoneySplitDonut.tsx`, `charts/PartyNetBar.tsx`, `charts/PodComparisonBar.tsx`, `charts/PodChartsPanel.tsx`, `charts/ComparisonChartsPanel.tsx`, `charts/chartSetup.ts`
- Single and multi modes: `single/index.tsx`, `single/SingleCalculatorPanel.tsx`, `single/useSingleCalculator.ts`, `multi/index.tsx`, `multi/MultiPodEditor.tsx`, `multi/MultiPodAccordion.tsx`, `multi/useMultiPodEditor.ts`
- Saved calculations: `saved/SavedCalculatorsTable.tsx`, `saved/TotalsCard.tsx`, `saved/PodStat.tsx`, `saved/ReportActions.tsx`, `saved/EmailReportDialog.tsx`, `saved/queries.ts`, `saved/types.ts`, `saved/useOpenParam.ts`

**Server sources:**
- `srv/modules/finance/podCalculator/podCalculator.service.ts`, `podCalculator.totals.ts`, `podCalculator.model.ts`, `podCalculator.schema.ts`, `podCalculator.resolver.ts`
- `srv/services/calculator/pod-calculator.pdf.ts`

**Dropped as Duncit-only:** the pod, venue, host and club-admin money waterfall and its five Duncit rows. Read "parties" as business, partner and supplier.

**Size:** 26 Duncit components.

### Screens
- [ ] Two modes: single and multi (several offerings compared). `pf/pages/calculators/pod-profit/index.tsx`, `single/*`, `multi/*`
- [ ] Inputs (`PodInputsCard.tsx`, `VenueHostCard.tsx`, `PercentSlider.tsx`, `useCalculatorDefaults.ts`):
  - price and quantity
  - percentage sliders for fee, commission and tax
  - defaults read from finance settings
- [ ] Expense rows, each with a label, an amount and who bears it. The count multiplier applies per row. `ExpensesCard/*`
- [ ] Results card: costs section, projected section, a row per party with net. `ResultsCard/*`
- [ ] Charts (`charts/*`):
  - money-split donut
  - net-by-party bar
  - comparison bar across offerings in multi mode
- [ ] Saved calculations (`saved/SavedCalculatorsTable.tsx`, `saved/useOpenParam.ts`, `saved/TotalsCard.tsx`, `saved/PodStat.tsx`):
  - table filtered by kind
  - open a saved one into the editor, addressed in the URL with `?open=`
  - edit, then save as update
  - delete
  - totals card
- [ ] Unsaved-changes guard: leaving with edits asks "Discard changes?". `multi/MultiPodEditor.tsx`, `single/useSingleCalculator.ts`
- [ ] Report actions: download PDF and email PDF. The email dialog validates the address. The downloaded file and the email attachment are the same bytes, with the same file name. `saved/ReportActions.tsx`, `saved/EmailReportDialog.tsx`

### Server behaviour (`srv/modules/finance/podCalculator/podCalculator.service.ts`)
- [ ] Name is required. Text is capped. Money is clamped to 0 or more, percentages to 0..100, counts to whole numbers.
- [ ] The count per offering is clamped to 1..MAX_POD_COUNT.
- [ ] list(kind) returns up to 500 calculations, and each can be fetched, updated or deleted by id. An unknown id gives "Calculation not found".
- [ ] Totals across offerings. `podCalculator.totals.ts`
- [ ] PDF report generation. `srv/services/calculator/pod-calculator.pdf.ts`
- [ ] Email: needs a valid address, sends the PDF as an attachment, and raises an error when the provider reports failure.

### MCP
- **Duncit tools:** `finance_pod_calculators`, `finance_pod_calculator`, `finance_create_pod_calculator`, `finance_update_pod_calculator`, `finance_delete_pod_calculator`, `finance_pod_calculator_pdf_base64`, `finance_email_pod_calculator`
- **dashapp needs:**
  - `list_records` / `get_record` on `profit-scenarios` (exist)
  - `finance_profit_calculate` (read)
  - `finance_profit_scenario_save`, `finance_profit_scenario_update`, `finance_profit_scenario_delete` (writes)
  - `finance_profit_scenario_pdf` (read)
  - `finance_profit_scenario_email` (write)

### dashapp today
- **Covered by:**
  - `profit-scenarios` module (`"writes": "extension"`: name, kind single/multi, entries JSON, batches, collection, businessNet, partnerNet, supplierNet, notes)
  - `fin/web/src/ProfitCalculator.tsx`
  - `POST /api/o/{org}/finance/profit/calculate`, `POST .../profit-scenarios`
  - `money::calculate_profit`, `money::sum_profits`
- **Status: shallow.**
- **Gaps:**
  - No reopen, edit or delete of a saved scenario: there is no route, and the generic API refuses extension modules.
  - No charts.
  - No PDF or email report.
  - No unsaved-changes guard.
  - No sliders.
  - No per-row bearer view or totals card.
  - No MCP writes.

---

## Excluded routes

| Route | Why it is left out |
| --- | --- |
| `/pod-finance` | Pods: per-pod settlement breakdown (`F/pod-finance-page/`). |
| `/pod-finance/:podId` | Pods: one pod's settlement waterfall (`F/pod-finance-page/`). |
| `/pod-expenses` | Pods: per-pod cost ledger (`F/pod-expense-page/`). Its generic bill-number and missing-bill tracking moves into the expense-ledger group. |
| `/food-menu-defaults` | Food menus: venue food tax and menu defaults (`F/food-menu-defaults-page/`, `srv/modules/finance/finance/foodTaxDefaults.ts`). |
| `/duncit-coin/dashboard` | Duncit coin: only a redirect to the Loyalty console (`pf/App.tsx`, `pf/components/MovedToLoyalty.tsx`). |
| `/duncit-coin/transactions` | Duncit coin: only a redirect to the Loyalty console. |
| `/duncit-coin/settings` | Duncit coin: only a redirect to the Loyalty console. |
| `/gift-cards/dashboard` | Gift cards: only a redirect to the Loyalty console. |
| `/gift-cards/cards` | Gift cards: only a redirect to the Loyalty console. |
| `/gift-cards/logs` | Gift cards: only a redirect to the Loyalty console. |
| `/referrals` | Only a redirect to Duncit's Loyalty console; no Finance screen behind it. |

**Parts dropped inside kept screens:**
- **Default deductions:** the club admin cut slider, and the per-venue and per-host pricing-inclusion levels.
- **Overview:** the pod-expenses KPI becomes ledger spend; GMV wording becomes total revenue.
- **Startup dashboard:** the Venue/Marketplace and Community categories, and active_venues in the headline strip.
- **Rentals:** pod and venue sections, the Duncit profile link, and venue-side marking and stats.
- **Round-offs:** the coins column and the POD_BOOKING, POD_SHOP and ECOMM sources.
- **Profit calculator:** the pod, venue, host and club-admin waterfall.
- **Expense ledger:** the seeded related types POD, CLUB, VENUE, CLUB_ADMIN and HOST, and the DUNCIT_COIN compensation method.
- **Nav groups that belong to other parts or are excluded:** Pods & Settlements, Pod Shop (`/pod-shop/*`), Ecomm (Pet Store) (`/ecomm/*`).

---

## Shared building blocks missing from dashapp

Checked against `ui/index.ts` and its kit, records, sections and charts, and against `eng/` (mcp.rs, extension.rs, lib.rs, records.rs, events.rs).

### ui
- [ ] **Server-side data table.** `ui/records/RecordTable.tsx` and `ui/records/ModuleToolbar.tsx` today offer search, select/boolean filters, sort, paging and show-deleted. Missing:
  - per-column filters for number ranges, date ranges and text
  - an active-filter chip row
  - a column chooser and hidden-by-default columns
  - column state saved per table id
  - row selection with bulk actions
  - CSV export
  - a "table API URL" dialog
  - a row change-log drawer
  - Sources: `pkg/table/src/DuncitTable/`, `toolbar/`, `export/tableExport.ts`, `bulk/`, `changeLog/`, `tableApi/TableApiDialog.tsx`
- [ ] **Detail drawer** addressed in the URL (`?rental=<id>`), with titled sections, a timeline section and a sticky form footer. `pkg/venue-rentals/src/bookings/detail/RentalDetailDrawer.tsx`, `DetailSection.tsx`, `F/expense-management-page/ExpenseDrawer.tsx`
- [ ] **URL-addressed tabs** (`useTabParam`) for queue pages. `pkg/tabs/`
- [ ] **Two-step confirm dialog and confirm-on-delete.** `F/payroll-page/release-payroll/ReleaseConfirmStep.tsx`, `F/expense-management-page/ExpenseDrawer.tsx`
- [ ] **Unsaved-changes guard** on route leave and drawer close. `pf/pages/calculators/pod-profit/multi/MultiPodEditor.tsx`
- [ ] **Rich text editor field.** Rental terms; `pkg/rich-text/`
- [ ] **Slider field with a value chip.** `F/default-deductions-page/DeductionSlider.tsx`, `pf/pages/calculators/pod-profit/PercentSlider.tsx`
- [ ] **Server-search entity picker for any registered source**, beyond same-portal refs. `F/expense-config/RelatedEntityPicker.tsx` (compare `ui/records/RefPicker.tsx`)
- [ ] **Option select that shows a retired value as disabled.** `F/expense-config/ExpenseOptionSelect.tsx`
- [ ] **Multi-image upload with a lightbox.** `pkg/venue-rentals/src/bookings/detail/ProofPhotoLightbox.tsx`, `pkg/media-picker/`
- [ ] **Sparkline and KPI card with delta, "manual" chip, and info/settings buttons**, plus a metric info drawer. `F/startup-dashboard/KpiCard.tsx`, `Sparkline.tsx`, `MetricDrawer.tsx`
- [ ] **Relative progress-bar breakdown card.** `F/expense-dashboard-page/ExpenseBreakdownCard.tsx`
- [ ] **Draggable, resizable dashboard layout saved per user**, with arrange and download. `pkg/dashboard/src/DuncitDashboard.tsx`, `useGridStack.ts`, `ArrangeMenu.tsx`, `useDashboardDownload.ts`
- [ ] **KPI tile with this-month / last-month / change** and rise-is-bad colouring. `F/dashboard/FinanceKpis.tsx` (compare `ui/charts/KpiTiles.tsx`)
- [ ] **Trace link** that turns gateway ids into links, and provider-dashboard links. `pf/components/TraceLink.tsx`, `pf/config/razorpay-dashboard.ts`
- [ ] **Read-only role notice and a role-aware disabled-with-tooltip action button.** `F/payroll-page/detail/RunNotices.tsx`, `F/expense-settings-page/ExpenseOptionTable.tsx`
- [ ] **Polling hook** (refresh every N seconds). `F/round-offs-page/RoundOffsPage.tsx`

### engine
- [ ] **Extension MCP tools.** An `Extension` hook (next to `routes()` in `eng/extension.rs`) that registers portal-specific MCP tools. The tools must reuse the same rules, permission check, reason and audit as `eng/mcp.rs`. Without it, no module marked `"writes": "extension"` can be written over MCP.
- [ ] **Scheduled jobs for extensions.** A leader-only periodic job hook. Today there is only the hourly file sweep in `eng/lib.rs`. Needed for payroll dispatch and payout refresh (`srv/modules/hr/payroll/payroll.scheduler.ts`), deposit auto-release and the refund sweep (`srv/modules/venues/venueRental/rentalLifecycle.service.ts`, `rentalRefund.service.ts`).
- [ ] **Server-side table query** over record values: typed operators (number and date ranges, enum in, text contains), totals over the whole filtered set, and derived filters, done in MongoDB. `srv/utils/table-query.ts` usage in `expense.service.ts` and `payment.roundoff.service.ts`
- [ ] **Optimistic concurrency from the client** on extension actions (an expected version or revision that returns 409). `srv/modules/hr/payroll/payroll.release.ts`
- [ ] **Two-person rule helper:** the record's approver or submitter cannot act on it. `srv/modules/hr/payroll/payroll.release.ts`, `srv/modules/finance/employeeExpense/employeeExpense.service.ts`
- [ ] **Read roles separate from manage roles** (a read-only analyst seat) in portal access. `srv/middleware/rbac` (`FINANCE_READER`)
- [ ] **PDF generation and email with an attachment** from an extension. `srv/services/calculator/pod-calculator.pdf.ts`, `srv/modules/finance/podCalculator/podCalculator.service.ts`
- [ ] **Payout and refund provider adapter** with idempotency keys, claim-before-send, status refresh and a webhook settle step. This belongs in integrations, not finance. `srv/modules/finance/payout/razorpayX.gateway.ts`, `payout.run.ts`, `payout.dispatch.ts`, `payout.refresh.ts`, `srv/modules/finance/payment/payment.gatewayRefund.ts`
- [ ] **Sealed copy of sensitive fields** (bank account) taken at a decision point. `eng/seal.rs` exists and should be checked for this use. `srv/modules/hr/payroll/payroll.release.ts`
- [ ] **Key-value settings store per organization**, usable from extensions (founder settings). `srv/modules/finance/founder/founder.model.ts`
