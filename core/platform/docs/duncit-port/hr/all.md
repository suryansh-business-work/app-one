# HR port: the whole HR console

This is the parity checklist for porting Duncit's HR console into the dashapp `hr` portal. It covers the whole portal:

- the shell and dashboard
- the employee directory
- the hire wizard
- the employee profile and every action on it
- leave
- payroll runs and payroll settings
- bank-account change requests
- HR settings
- team structures and their public share links

The Duncit repo is read-only. Every `- [ ]` line names the Duncit file it comes from. Tick a line only when dashapp does the same thing in three places: the same rule on the Rust server, the same control in the React + MUI page, and an MCP tool where one is listed.

Finance's half of payroll is covered in `../finance/expenses-payroll-dashboards.md` (group 7, payroll-release): releasing a run, the bank snapshot, payouts, retry, pay-held and settle. The Employee console's half is the Employee portal's port: applying for leave, cancelling your own leave, asking for a bank change, your own payslips and the calendar. This document lists those only where HR depends on them.

## Path abbreviations

| Prefix | Means |
| --- | --- |
| `ph/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/hr/src/` |
| `P/` | `ph/pages/` |
| `srv/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/` |
| `H/` | `srv/modules/hr/` |
| `mcp/` | `srv/microservices/mcp/catalog/` |
| `hr/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/hr/` |
| `eng/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/engine/src/` |
| `ui/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/ui/src/` |

## How Duncit's MCP tools are named

Duncit makes one MCP tool for every GraphQL Query and Mutation field (`mcp/build.ts`). The name is `<category>_<field in snake_case>` (`mcp/naming.ts`). The category comes from the type defs that declare the field (`mcp/categories.ts`):

- `hr` covers `hrEmployeeTypeDefs`, `hrSettingsTypeDefs`, `hrLeaveTypeDefs`, `hrPayrollTypeDefs`, `hrBankRequestTypeDefs` and `teamStructureTypeDefs`. It also covers `jobApplicationTypeDefs`, which is not part of this console.
- `employee` covers the `my*` type defs: `myHrEmployeeTypeDefs`, `myHrLeaveTypeDefs`, `myPayrollTypeDefs`, `myBankRequestTypeDefs` and `myHrCalendarTypeDefs`. `decideLeaveRequest` sits in `myHrLeaveTypeDefs`, so its tool is `employee_decide_leave_request`.
- `finance` covers `financePayrollTypeDefs`: release, retry and pay-held.

Three of these fields are denied in `mcp/denylist.ts`, and an agent never sees them:

- `hrEmployeeBankDetails` returns the full account number and PAN.
- `hrBankChangeRequest` returns the full number and a signed link to the proof.
- `hrPayslipPdfBase64` is caught by the `base64` word rule.

These need `mcp_confirm: true` (the user's yes) (`mcp/risk.ts`):

- `hireHrEmployee`, `scheduleHrEmployeeExit`, `rehireHrEmployee`, `restoreHrEmployeeAccess` and `updateHrEmployeeBank`
- `addHrPayrollAdjustment`, `holdHrPayrollLine`, `unholdHrPayrollLine`, `returnHrPayrollRun` and `updateHrPayrollSettings`
- `decideLeaveRequest`, `adjustHrLeaveBalance` and `decideHrBankChangeRequest`

Tool help text for team structure, payroll and leave lives in `mcp/docs/access-finance-hr.docs.ts`. Every tool runs the console's own resolver and its role check (`requireRole(HR_ROLES)`: SUPER_ADMIN and HR_MANAGER, `H/hr.roles.ts`).

What dashapp has today:

- **Generic tools.** The engine's tools are `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary` (`eng/mcp.rs`).
- **Locked modules.** These modules are marked `"writes": "extension"`, so the generic write tools refuse them: employees, employee-history, compensation, leave, leave-adjustments, payroll-runs, payroll-lines, bank-requests and settings.
- **Plain modules.** Team structures, seats, leave types and holidays are plain records, so the generic tools write them with no HR rules at all.
- **The hook exists but HR does not use it.** The engine has the hook `Extension::mcp_tools` (`eng/extension.rs`, `eng/mcp.rs` `McpTool::read` / `McpTool::write`). `hr/server/src/main.rs` does not implement it. So today no HR action can be done over MCP: hire, job change, exit, pay revision, leave decision, payroll and bank decision.
- **Sensitive fields are exposed.** The generic reads return every field, including `employees.pan` (stored in plain text) and `bank-requests.proofUrl`. Duncit keeps both away from agents.

---

## 1. shell-dashboard: portal shell, shared components and the HR dashboard

**Duncit routes:** `/`, `/login`, `/profile`, `*` (redirects to `/`)

**Duncit sources:**
- `ph/App.tsx`, `ph/main.tsx`, `ph/apollo.ts`, `ph/theme.ts`
- `ph/config/app-config.ts`, `ph/config/url-configs.ts`
- `ph/lib/session.ts`, `ph/lib/useHrWrite.ts`, `ph/lib/employee-queries.ts`, `ph/lib/settings-queries.ts`
- `ph/components/AppShell.tsx`, `EmployeeCell.tsx`, `NoteDialog.tsx`, `SaveFormShell.tsx`, `TabbedPage.tsx`, `YearPicker.tsx`
- `ph/components/fields/MonthField.tsx`, `NumberField.tsx`
- `ph/components/note-form/index.tsx`, `note.form.tsx`, `note.types.tsx`, `note.form.cy.tsx`
- `P/LoginPage.tsx`, `P/DashboardPage.tsx`, `P/dashboard/HrOverview.tsx`

**Server sources:**
- `H/employee/employee.service.ts` (`stats`, `unrecorded`), `H/employee/employee.resolver.ts`
- `H/hr.roles.ts`, `H/hr.notify.ts`
- `srv/modules/platform/analytics/entity/hr.analytics.ts`, `hr.data.ts`

**Size:** 25 Duncit components.

### Shell and access
- [ ] Navigation order: Dashboard, Employees, Team Structure, Payroll, Leave, Bank Changes, Settings. `ph/config/app-config.ts`
- [ ] Purple accent `#9333ea` as the HR brand colour. `ph/config/app-config.ts`
- [ ] Only HR_MANAGER (and SUPER_ADMIN) open the console. `VITE_REQUIRED_ROLES` can override the role list. `ph/config/app-config.ts`, `H/hr.roles.ts`
- [ ] Every request is tagged with the app key, so the rate limiter can tell consoles apart. `ph/apollo.ts`
- [ ] Translation bundles: HR, HR_EMPLOYEE, EMPLOYEE_TARGETS, HR_SHARED, HR_OPS. `ph/main.tsx`
- [ ] Any unknown path goes back to `/`. `ph/App.tsx`
- [ ] `useHrWrite` puts every write through one handler (`ph/lib/useHrWrite.ts`):
  - It shows a success toast.
  - For BAD_USER_INPUT, BAD_REQUEST, FORBIDDEN and NOT_FOUND it shows the server's own message.
  - For CONFLICT it shows "changed by someone else, reload".
  - Anything else gets a generic message.

### Shared components
- [ ] `EmployeeCell`: the name in bold with the employee code under it. `ph/components/EmployeeCell.tsx`
- [ ] `NoteDialog` (`ph/components/NoteDialog.tsx`, `note-form/*`):
  - A required note needs at least 3 characters after trimming. An optional note may be empty. The maximum is 500.
  - The messages are "Write at least 3 characters" and "Must be at most 500 characters".
- [ ] `SaveFormShell`: a form with one Save button at the bottom right. `ph/components/SaveFormShell.tsx`
- [ ] `TabbedPage`: a page header with tabs kept in the URL (`?selectedtab=`). `ph/components/TabbedPage.tsx`
- [ ] `YearPicker`: previous-year and next-year buttons around the year. `ph/components/YearPicker.tsx`
- [ ] `MonthField`: a YYYY-MM picker with year and month views. `ph/components/fields/MonthField.tsx`
- [ ] `NumberField`: an empty box reads as "no value" (NaN), not 0. It has a whole-number mode and a decimal mode. `ph/components/fields/NumberField.tsx`

### Dashboard (`P/dashboard/HrOverview.tsx`, `H/employee/employee.service.ts` `stats`)
- [ ] Four stat cards:
  - **Active**: status ACTIVE.
  - **On notice**: status ON_NOTICE.
  - **Joined this month**: `date_of_joining` from the first of the month to today.
  - **Exited this month**: status EXITED with `last_working_day` in this month.
- [ ] A "By department" list covers everyone who has not left, grouped by department, sorted by count from high to low. People with no department show as "No department".
- [ ] An unrecorded-accounts warning shows when accounts hold the Employee role but have no HR record. A "Review" button goes to `/employees`. `P/dashboard/HrOverview.tsx`, `employee.service.ts` `unrecorded`
- [ ] Below these sits the shell's welcome dashboard, with `dashboardId` "hr.overview". `P/DashboardPage.tsx`

### HR analytics, served to the Analytics console (`srv/modules/platform/analytics/entity/hr.analytics.ts`, `hr.data.ts`)
- [ ] KPIs compare this window with the window before:
  - headcount and on notice
  - joiners and leavers (for leavers, a rise is bad)
  - leave requests and leave days
  - leave approval rate (approved ÷ decided)
  - average decision time in days
  - leave pending
  - bank requests and bank pending
- [ ] Trends:
  - movement (joiners and leavers)
  - days off
  - requests (leave and bank)
- [ ] Breakdowns:
  - by department
  - by employment type
  - by tenure, in bands from 0, 6, 12, 24 and 60 months
  - leave by status
  - leave days by type
  - bank requests by status
- [ ] Leaderboard: top departments by headcount, joiners and leavers.

### Server behaviour
- [ ] Notifications go through `notifyHr` (`H/hr.notify.ts`):
  - Each one is an in-app notice plus an optional email template per recipient, in the "internal" category. It never throws.
  - The recipients are the active holders of a role, up to 50. When there are none, Super Admins get it.
  - Links go to the right console via `hrLink(console, path)`.

### MCP
- **Duncit tools:** `hr_hr_employee_stats`, `hr_hr_unrecorded_employees`
- **dashapp needs:**
  - `hr_overview` (read): the desk figures, the stats above and the due payroll months
  - `hr_unrecorded_members` (read)

### dashapp today
- **Covered by:**
  - `hr/portal.json`:
    - KPIs: headcount, on-notice, leave-pending, bank-pending, payroll-draft, pipeline, reviews-overdue, offer-rate
    - widgets: employees-by-status, employees-by-type, candidates-by-stage, leave-by-type, leave-calendar
    - sections: overview and desk
  - `hr/web/src/desk/Desk.tsx`: stats, a "waiting decisions" alert, a payroll card, people joining soon, leaving soon and ending probation, and holidays
  - `GET /api/o/{org}/hr/overview` (`hr/server/src/routes/desk.rs`)
  - `hr/web/src/common.tsx`: `useHr`, `NoAccess`, `Loaded`, `useParam`, `Field`, `Choice` and `Row`
- **Status: shallow.**
- **Gaps:**
  - No "joined this month" or "exited this month" figures.
  - No by-department breakdown: no group widget on `department`.
  - No unrecorded-members warning.
  - No tenure breakdown, leave approval rate, decision time or movement trend.
  - The nav has 18 sections, not the 7 Duncit pages in Duncit's order.
  - No shared NoteDialog, YearPicker, MonthField or URL-tab page in `ui/`. Each HR page builds its own.
  - Analytics figures must reach the Analytics portal through events. No cross-portal reads.

---

## 2. employees-directory: the employee list

**Duncit routes:** `/employees`

**Duncit sources:** `P/employees/list/EmployeesPage.tsx`, `EmployeesTable.tsx`, `UnrecordedBanner.tsx`, `employee-columns.tsx`

**Server sources:** `H/employee/employee.service.ts` (the `hrEmployeesTable` config, `unrecorded`), `H/employee/employee.resolver.ts`

**Size:** 4 Duncit components.

### List
- [ ] Header with an "Add employee" button that goes to `/employees/new`. `P/employees/list/EmployeesPage.tsx`
- [ ] Server-side table: `tableId` hr-employees, default sort `date_of_joining` newest first. A row opens the profile. `EmployeesTable.tsx`
- [ ] Columns (`employee-columns.tsx`):
  - full name (EmployeeCell with the code)
  - job title
  - department
  - manager (neither sortable nor filterable)
  - employment type (enum filter)
  - date of joining (not filterable)
  - status (enum filter, StatusChip)
- [ ] The server table config (`employee.service.ts`):
  - search over employee code, first and last name, work email, job title and department
  - sort keys: employee code, full name, job title, department, date of joining, status, created
  - filters: employee code, full name, job title, department, work location, employment type (enum), status (enum), date of joining
  - bank fields are left out of the rows
- [ ] Unrecorded banner (`UnrecordedBanner.tsx`, `employee.service.ts` `unrecorded`):
  - lists active accounts holding the Employee role with no HR record, up to 100
  - each has an "Add record" button that opens the hire form with that account already picked (`location.state.account`)

### MCP
- **Duncit tools:** `hr_hr_employees_table`, `hr_hr_unrecorded_employees`
- **dashapp needs:**
  - `list_records` on `employees` (exists), but bank and ID fields must be hidden from it
  - `hr_unrecorded_members` (read)

### dashapp today
- **Covered by:** `hr/web/src/people/People.tsx` (`EmployeeList`), the generic records API through `employeesPath` (`hr/web/src/people/fields.tsx`), and the `employees` module in `hr/portal.json`.
- **Status: shallow.**
- **Gaps:**
  - It is a client table: one page of 100, sorted by name, with no paging, column sort or column filters. Only a search box and a status select.
  - No manager column. Email is shown instead.
  - No employment-type, department, location or joining-date filters.
  - Default sort is name, not joining date newest first.
  - No unrecorded-members banner, and no "Add record" that starts a hire from an org member.
  - The generic records API returns `pan`, `uan` and `bankAccountMasked` with each row.

---

## 3. hire-wizard: hiring and the shared employee field groups

**Duncit routes:** `/employees/new`

**Duncit sources:**
- `P/employees/hire/HireEmployeePage.tsx`
- `P/employees/hire/hire-employee/index.tsx`, `hire-employee.form.tsx`, `hire-employee.schema.ts`, `hire-employee.types.tsx`, `hire-employee.form.cy.tsx`, `AccountStep.tsx`, `AccountPickerField.tsx`, `ReviewStep.tsx`
- `P/employees/fields/PersonalFields.tsx`, `JobFields.tsx`, `ManagerPickerField.tsx`, `SuggestField.tsx`, `PayFields.tsx`, `PayTotals.tsx`, `BankFields.tsx`, `DayField.tsx`, `employee-fields.defaults.ts`, `employee-fields.schema.ts`, `employee-fields.types.ts`, `employee-fields.schema.cy.ts`

**Server sources:**
- `H/employee/employee.hire.ts`, `employee.account.ts`, `employee.rules.ts`, `employee.store.ts`, `employee.events.ts`, `employee.bank.ts`
- `H/hr.constants.ts`
- `H/settings/hrSettings.service.ts`

**Size:** 21 Duncit components.

### Wizard
- [ ] Steps: account, personal, job, pay, bank, review. Each step checks its own fields (`STEP_FIELDS`) before Next. On the first step, Back cancels. `P/employees/hire/hire-employee/hire-employee.form.tsx`
- [ ] Leaving the job step fills the pay start date (`pay.effective_from`) from the joining date. `hire-employee.form.tsx`
- [ ] `client_request_id` is a UUID that stays the same while the values are unchanged, so a retried submit does not hire twice. `P/employees/hire/HireEmployeePage.tsx`
- [ ] On success, the employee table and the unrecorded list are refetched and the new profile opens. `HireEmployeePage.tsx`
- [ ] The page loads HR settings for the defaults, the lists, the template and the next code. `HireEmployeePage.tsx`, `ph/lib/settings-queries.ts`

### Account step (`AccountStep.tsx`, `AccountPickerField.tsx`)
- [ ] A radio picks an existing account or a new one.
- [ ] EXISTING:
  - The account picker searches `hrAccountOptions`: at least 2 characters, active accounts by name, email or phone, up to 20.
  - Accounts already on record are disabled and marked "already on record".
  - Picking one fills an empty first or last name from the account name.
- [ ] NEW: email (required, valid), dial code, and phone (`PHONE_INTL`, optional).
- [ ] Employee code: optional, `[A-Za-z0-9-]`, at most 24, uppercased. The hint shows the next automatic code.

### Personal fields (`P/employees/fields/PersonalFields.tsx`, `employee-fields.schema.ts`)
- [ ] First name and last name: required, at most 60 each.
- [ ] Gender: not set, MALE, FEMALE or OTHER.
- [ ] Date of birth: in the past, at most today, and the person at least 14 (`minAge`).
- [ ] Personal email.
- [ ] Phone as a dial code (default +91, at most 5) plus a number (at most 15).
- [ ] Current address and permanent address: multiline, at most 500 each.
- [ ] Emergency contact: name, relation (at most 40), dial code and phone. The whole contact is optional, but once started it needs both a name and a phone (`refineHrEmergency`).

### Job fields (`JobFields.tsx`, `ManagerPickerField.tsx`, `SuggestField.tsx`)
- [ ] Job title: required, at most 120.
- [ ] Employment type: FULL_TIME, PART_TIME, CONTRACT, INTERN or CONSULTANT. Default FULL_TIME.
- [ ] Department and work location are free text (at most 80) that suggest from the settings lists. They are not limited to those lists.
- [ ] Manager picker: a server search (`hrManagerOptions`) over people who have not left, by code, name or title, up to 20, excluding the person themselves. Each option reads "name · code · title".
- [ ] Work email: a valid email, lowercased.
- [ ] Date of joining: required.
- [ ] Probation end date (on or after joining):
  - It must be on or after joining.
  - When `suggestProbation` is on and the field is empty, a change to the joining date fills it with joining + `default_probation_months`.
- [ ] Notice period: 0 to 365 days, defaulting from settings.

### Pay fields (`PayFields.tsx`, `PayTotals.tsx`)
- [ ] Currency: 3 letters, uppercased. Effective from: required.
- [ ] Reason: REVISION, PROMOTION or CORRECTION. On a hire the field is hidden and the reason is HIRE.
- [ ] The annual CTC helper has an "Apply template" button that runs `applySalaryTemplate(ctc, template)` with the template's calc types. With no template the button is disabled and an info alert shows.
- [ ] Up to 20 lines. Each has:
  - label (required, at most 60)
  - type: EARNING, DEDUCTION or EMPLOYER_CONTRIBUTION
  - monthly amount, 0 to 100,000,000
  - a target-linked switch, for earnings only
  - a remove button; at least one line stays
  - an "add line" button below the list
- [ ] Live totals (`compensationTotals`):
  - fixed gross
  - variable (target-linked) gross
  - deductions
  - net = gross − deductions
  - employer contributions
  - annual CTC = (gross + employer) × 12
- [ ] Note: at most 1000.
- [ ] Pay needs at least one earning above 0, and target links only on earnings. `H/employee/employee.rules.ts`

### Bank fields (`BankFields.tsx`)
- [ ] Account holder: at most 120.
- [ ] Account number: 6 to 18 digits.
- [ ] IFSC: `^[A-Z]{4}0[A-Z0-9]{6}$`, uppercased.
- [ ] Bank name: at most 80.
- [ ] PAN: `ABCDE1234F`, uppercased.
- [ ] UAN: 12 digits.
- [ ] When a value is already stored, the hint reads "leave empty to keep •••• 1234" and an empty box leaves the stored value alone.

### Pay and bank steps
- [ ] Pay step: an "include pay" switch, on by default. Pay is optional at hire. `hire-employee.form.tsx`
- [ ] Bank step: an info alert says the step is optional. `hire-employee.form.tsx`

### Review step (`ReviewStep.tsx`)
- [ ] Shows:
  - the account
  - the code, or "next automatic: X"
  - name, title, department, manager and type
  - joining and probation dates
  - pay totals, or "no pay"
  - "holder · bank · IFSC", or "no bank"

### Server behaviour (`H/employee/employee.hire.ts`, `employee.account.ts`, `employee.store.ts`)
- [ ] Exactly one account: an existing one or a new one (`hireSchema`). Output: `{account_user_id, new_account, employee_code, personal, job, compensation (reason HIRE) | null, bank}`. `hire-employee.schema.ts`, `employee.rules.ts`
- [ ] Idempotent on `client_request_id` (a unique partial index).
- [ ] An account already on record is refused with CONFLICT and a hint to rehire instead.
- [ ] Pay that starts before joining is refused.
- [ ] Employee code claim (`claimEmployeeCode`, `next_employee_code`):
  - A typed code that is taken is refused.
  - Otherwise the automatic code skips taken codes, with up to 5 attempts.
  - The sequence is an atomic `$inc` of `employee_code_seq`.
- [ ] Code format `PREFIX-0042` (`formatEmployeeCode`).
- [ ] Account handling (`employee.account.ts`):
  - An existing account must be ACTIVE.
  - A new account needs a unique email and phone. It gets a generated username, role USER and no password: they sign in by OTP or Google.
  - The new account gets the welcome email `welcomeNewAccount` with source 'hr-hire', and a user audit row.
- [ ] One transaction creates the employee, the first pay revision (HIRE) and the HIRED event. Then the EMPLOYEE role is granted through `replaceUserRoles` with an audit row.
- [ ] Bank secrets are sealed (AES-GCM, `sealField`). Only the last 4 digits are kept in the clear.
- [ ] Indexes: unique `user_id`, unique `employee_code`, unique partial `client_request_id`.

### MCP
- **Duncit tools:** `hr_hire_hr_employee` (confirm), `hr_hr_account_options`, `hr_hr_manager_options`, `hr_hr_settings`
- **dashapp needs:**
  - `hr_employee_hire` (write, needs a confirm flag): an org member or a new invite, code, personal, job, optional pay, optional bank, and an idempotency key
  - `hr_member_options` (read)
  - `hr_manager_options` (read)

### dashapp today
- **Covered by:**
  - `hr/web/src/people/HireWizard.tsx`, which uses the kit's `Wizard`. Its steps are Personal (with the code), Job, Pay (optional), Bank & IDs (optional) and Review.
  - `hr/web/src/people/fields.tsx`, `PayLines.tsx`, `schemas.ts`
  - `POST /api/o/{org}/hr/hire` (`hr/server/src/routes/people.rs` `hire`)
  - `hr/server/src/rules/input.rs`, `rules/employee.rs`, `bank.rs` (sealing with `portal_engine::seal`)
- **Status: shallow.**
- **Gaps:**
  - **No account step.** A hire is just a work email. It does not add or invite the person as an org member, and it does not check whether they already have a record.
  - **No idempotency key.** A double submit hires twice.
  - **Employee codes:**
    - No uniqueness check on a typed code.
    - The automatic code is read-then-write from `settings.nextCode`, so two hires at once can get the same code.
    - `nextCode` can be edited in settings.
  - **Personal fields:**
    - One `name` field instead of first and last name.
    - No gender, dial code or permanent address.
    - The emergency contact is one free-text field, with no relation and no rule that it be complete.
  - **Job fields:**
    - Department and location become a strict select once the settings lists exist; Duncit allows free text with suggestions.
    - The manager picker is a plain select of the first 100 employees, with no server search and no "code · title".
    - Probation is not suggested from joining + probation months.
    - The pay start date is not filled from the joining date.
  - **Pay:** no annual-CTC helper and no template calc types (see group 10).
  - **Review:** no probation, pay totals or account.
  - **Not atomic.** Employee, pay and history are separate writes with no transaction. No welcome email.

---

## 4. employee-profile-view: the profile page and its tabs

**Duncit routes:** `/employees/:id`

**Duncit sources:**
- `P/employees/profile/EmployeeProfilePage.tsx`, `ProfileHeader.tsx`, `ProfileTabPanel.tsx`, `useProfileActions.ts`
- `P/employees/profile/tabs/OverviewTab.tsx`, `JobTab.tsx`, `PayTab.tsx`, `PayLinesTable.tsx`, `BankTab.tsx`, `TargetsTab.tsx`, `LeaveTab.tsx`, `HistoryTab.tsx`, `history-labels.ts`
- `P/employees/profile/tabs/leave/LeaveAdjustmentsList.tsx`, `balance-columns.tsx`

**Server sources:** `H/employee/employee.service.ts` (`profile`, `history`, `targets`), `employee.mapper.ts`, `employee.bank.ts` (`reveal`), `employee.events.ts`, `H/leave/leave.queries.ts` (`hrBalances`)

**Size:** 15 Duncit components.

### Header and page
- [ ] A Back button, then a QueryGuard around the header, an access warning, the URL tabs and the dialogs. `P/employees/profile/EmployeeProfilePage.tsx`
- [ ] Header: name and status chip, with "code · title · department" under them. `ProfileHeader.tsx`
- [ ] A kebab menu (`ProfileHeader.tsx`):
  - Edit personal (always)
  - Change job, Revise pay, Edit bank (unless EXITED)
  - Record exit (ACTIVE or ON_NOTICE)
  - Cancel exit (ON_NOTICE, with a confirm that names the date)
  - Rehire (EXITED)
- [ ] An access warning shows when `!has_employee_access` and the person has not left, with a "Restore access" button. `EmployeeProfilePage.tsx`
- [ ] Tabs, kept in the URL: overview, job, pay, bank, targets, leave, history. `EmployeeProfilePage.tsx`, `ProfileTabPanel.tsx`
- [ ] Every write sends `expectedRevision`, then refetches the profile, the history and the table. `useProfileActions.ts`

### Tabs
- [ ] Overview (`tabs/OverviewTab.tsx`):
  - personal card: account email, personal email, phone, gender, date of birth, current and permanent address
  - emergency contact card
  - exit card when there is an exit: type, last working day, resignation date, eligible for rehire, reason
  - direct reports who have not left, each a link
  - org-chart seats: team-structure seats whose `user_id` is this person, linking to `/team-structure/:id`
- [ ] Job (`tabs/JobTab.tsx`):
  - code, title, type, department, location
  - manager (a link)
  - joining date, probation end, notice days
  - work email
- [ ] Pay (`tabs/PayTab.tsx`, `PayLinesTable.tsx`):
  - The current revision shows its totals and a lines table: label with a "Target" chip, type and amount.
  - A history accordion has one entry per revision: date, reason, annual CTC, "current" or "upcoming" chips, the lines and the note.
  - An upcoming revision has "Withdraw" behind a destructive confirm.
- [ ] Bank (`tabs/BankTab.tsx`):
  - Values are masked.
  - "Show full details" calls `hrEmployeeBankDetails` with no cache and holds the result in page state only. The server writes a BANK_VIEWED history row and the history is refetched.
  - "Hide" drops the values. An empty state shows when nothing is stored.
- [ ] Targets (`tabs/TargetsTab.tsx`):
  - read-only targets from the Targets console: month, status chip, goal count, completion %
  - an "Open Targets" link
- [ ] Leave (`tabs/LeaveTab.tsx`, `tabs/leave/*`):
  - YearPicker. The server opens on the current leave year.
  - Balances table: type, granted, carried, adjusted, taken, pending and available ("Unpaid" when null), with a client-side search.
  - Adjustments list: "+N days / −N days type", note, by, at.
  - An "Adjust" button, enabled only when there are paid types.
- [ ] History (`tabs/HistoryTab.tsx`, `history-labels.ts`):
  - newest first
  - each row: the event kind label, "by name at time", "effective date"
  - change lines "Label: from → to", with field paths mapped to labels; secret fields show only as "updated"
  - the note

### Server behaviour
- [ ] Profile read (`employee.service.ts` `profile`, `employee.mapper.ts`):
  - the bank masked as `•••• last4`
  - the manager as a reference
  - each revision with `is_current` and `is_upcoming` (`effectiveOn`: the newest revision whose start date is on or before the day)
- [ ] History: up to 200 rows, newest first. Kinds: HIRED, PERSONAL_UPDATED, CONTACT_UPDATED, JOB_CHANGED, COMPENSATION_ADDED, COMPENSATION_REMOVED, BANK_UPDATED, BANK_VIEWED, EXIT_SCHEDULED, EXIT_CANCELLED, EXITED, REHIRED. `H/hr.constants.ts`, `employee.events.ts`
- [ ] Events store a flattened diff (`flatten`, `diffFlat`). They are written inside the change's transaction, or logged when that fails. Manager ids are written as "Name (CODE)". `employee.events.ts`, `employee.lifecycle.ts`
- [ ] Bank reveal writes BANK_VIEWED. `employee.bank.ts` `reveal`
- [ ] Targets for this person come from the Targets module. `employee.service.ts` `targets`
- [ ] Leave balances for any year (`leave.queries.ts` `hrBalances`):
  - granted, carried, adjusted, taken, pending and available
  - inactive types listed only when they still hold days or history
  - adjustments for that year, newest first

### MCP
- **Duncit tools:** `hr_hr_employee`, `hr_hr_employee_history`, `hr_hr_employee_targets`, `hr_hr_leave_balances`. Bank details are denied.
- **dashapp needs:**
  - `hr_employee_profile` (read): record, manager, reports, seats, current and upcoming pay, balances
  - `hr_employee_history` (read)
  - `hr_leave_balances` (read; employee and year)
  - no tool that returns full bank or PAN numbers

### dashapp today
- **Covered by:**
  - `hr/web/src/people/Profile.tsx`: tabs Overview, Job, Pay, Bank & IDs, Leave, Targets, History; action buttons; the dialogs
  - `GET /api/o/{org}/hr/employees/{id}/profile` (`hr/server/src/routes/people.rs` `profile`)
  - `hr/web/src/bank/Reveal.tsx` with `POST employees/{id}/bank/reveal`, written to `_bank_reveals` and to history as `bank-revealed`
  - `hr/web/src/leave/BalanceTable.tsx`, `AdjustDialog.tsx`
- **Status: shallow.**
- **Gaps:**
  - **Tabs:** the tab is local state, not in the URL.
  - **Overview:** no gender, permanent address, structured emergency contact or org-chart seats card. Direct reports are not links.
  - **Pay tab:**
    - The history has no per-revision totals or annual CTC, and no "current" chip.
    - The note is not shown.
    - The current card has no lines table.
  - **Bank tab:** PAN and UAN show in plain text. PAN is stored unsealed (`employees.pan` is a text field).
  - **Leave tab:** no year picker. It shows only the current year.
  - **Targets tab:** no goal count and no link to the targets section.
  - **Access:** no access warning or "Restore access". dashapp has no Employee-access grant to restore.
  - **Concurrency:** the client sends no expected version. The server saves against the version it read (`hr/server/src/store.rs`), which only catches a race between the read and the write.
  - **Status:** has an extra `onboarding` status that Duncit does not have. Map it or document it.

---

## 5. employee-profile-actions: personal, job, pay, bank, exit, rehire and leave adjustments

**Duncit routes:** `/employees/:id` (dialogs)

**Duncit sources:**
- `P/employees/profile/ProfileDialogs.tsx`
- `P/employees/profile/dialogs/FormDialog.tsx`, `FormShell.tsx`
- `dialogs/personal-form/*`, `dialogs/job-change-form/*`, `dialogs/pay-form/*`, `dialogs/bank-form/*`, `dialogs/exit-form/*`, `dialogs/rehire-form/*`, `dialogs/leave-adjust-form/*` (4 to 5 files each: index, form, schema, types, `.cy`)

**Server sources:**
- `H/employee/employee.lifecycle.ts`, `employee.compensation.ts`, `employee.bank.ts`, `employee.store.ts`, `employee.rules.ts`, `employee.account.ts`, `employee.exitSweep.ts`
- `H/leave/leave.adjust.ts`

**Size:** 34 Duncit components.

### Dialog frame
- [ ] `FormDialog`: full screen on mobile, `maxWidth` md. `FormShell` has Cancel and Save. `dialogs/FormDialog.tsx`, `FormShell.tsx`

### Personal (`dialogs/personal-form/*`)
- [ ] The personal fields from group 3. Nothing is written when nothing changed. A PERSONAL_UPDATED event records the diff. `employee.lifecycle.ts` `updatePersonal`

### Job change (`dialogs/job-change-form/*`)
- [ ] Reason: PROMOTION, TRANSFER, ROLE_CHANGE, MANAGER_CHANGE or CORRECTION. Default PROMOTION.
- [ ] Effective date: today or earlier (maximum today, "futureNotAllowed").
- [ ] The job fields from group 3, and a note.
- [ ] Server (`employee.lifecycle.ts` `changeJob`, `employee.store.ts` `checkManager`):
  - The record must be editable (not EXITED).
  - "Nothing in the job changed" is refused.
  - The manager must exist, must not have left, must not be the person, and must not create a reporting loop (checked up to 50 steps).
  - A JOB_CHANGED event records the reason.

### Pay revision (`dialogs/pay-form/*`)
- [ ] Opens seeded from the current revision (reason REVISION, effective today), or empty.
- [ ] Server (`employee.compensation.ts`):
  - A revision is never edited.
  - One revision per employee per day: a unique (employee_id, effective_from) index, and CONFLICT on a duplicate.
  - It is refused when the person has left, and when the reason is HIRE.
  - A COMPENSATION_ADDED event reads "from CTC to CTC".
- [ ] Withdraw an upcoming revision: only when `effective_from` is after today. A COMPENSATION_REMOVED event is written. `employee.compensation.ts` `remove`

### Bank (`dialogs/bank-form/*`)
- [ ] The bank fields from group 3. An empty secret box keeps the stored value. `employee.bank.ts`
- [ ] Server (`employee.bank.ts`):
  - It is refused when the person has left.
  - Secrets are sealed.
  - Only the changed field names are recorded, as "updated".
  - A BANK_UPDATED event is written.

### Exit (`dialogs/exit-form/*`)
- [ ] Exit type: RESIGNATION, TERMINATION, END_OF_CONTRACT, RETIREMENT or OTHER. Default RESIGNATION.
- [ ] Resignation date: optional.
- [ ] Last working day: required, defaults to today + notice days, and cannot be before the resignation date or the joining date.
- [ ] Reason: at most 1000.
- [ ] Eligible for rehire: default yes.
- [ ] Server (`employee.lifecycle.ts` `scheduleExit`, `employee.rules.ts`):
  - Only ACTIVE or ON_NOTICE (`canScheduleExit`).
  - Refused while the person has direct reports who have not left.
  - A last working day before today means EXITED, otherwise ON_NOTICE (`exitStatusFor`).
  - The exit block is stored with who recorded it and when.
  - The event is EXITED or EXIT_SCHEDULED.
  - On EXITED, the EMPLOYEE role is revoked.
- [ ] Cancel exit: only ON_NOTICE. The status goes back to ACTIVE, the exit is cleared and an EXIT_CANCELLED event is written. `employee.lifecycle.ts` `cancelExit`
- [ ] Hourly sweep (`employee.exitSweep.ts`, `employee.lifecycle.ts` `closeEndedNotices`):
  - ON_NOTICE people whose last working day is before today become EXITED, by a conditional update.
  - The EXITED event reads "Notice period ended".
  - The role is revoked.

### Rehire (`dialogs/rehire-form/*`)
- [ ] The full job fields, prefilled from the old job, with joining and probation cleared.
- [ ] Joining must be after the last working day. Probation is suggested from joining. A note is included.
- [ ] Server (`employee.lifecycle.ts` `rehire`):
  - Only EXITED (`canRehire`).
  - The status becomes ACTIVE, a REHIRED event is written and the EMPLOYEE role is granted again.

### Restore access
- [ ] "Restore access" grants the EMPLOYEE role to someone who has not left but lost it. `employee.lifecycle.ts` `restoreAccess`, `employee.account.ts`

### Leave adjustment (`dialogs/leave-adjust-form/*`)
- [ ] Leave type: paid types only, picked automatically when there is only one.
- [ ] Days: in steps of 0.5, not 0, |days| ≤ 365, default 1.
- [ ] Note: required, at least 3 characters.
- [ ] Server (`H/leave/leave.adjust.ts`):
  - You cannot adjust your own balance (FORBIDDEN).
  - Unpaid types are refused.
  - Each adjustment is its own append-only row: leave year, days, note, actor.

### Every write
- [ ] Sends the record's revision. A stale revision gives CONFLICT "changed by someone else" (`employee.store.ts` `writeAt`).

### MCP
- **Duncit tools:**
  - `hr_update_hr_employee_personal`
  - `hr_change_hr_employee_job`
  - `hr_add_hr_compensation`
  - `hr_remove_hr_compensation`
  - `hr_update_hr_employee_bank` (confirm)
  - `hr_schedule_hr_employee_exit` (confirm)
  - `hr_cancel_hr_employee_exit`
  - `hr_rehire_hr_employee` (confirm)
  - `hr_restore_hr_employee_access` (confirm)
  - `hr_adjust_hr_leave_balance` (confirm)
- **dashapp needs** (all write tools, each with an expected version):
  - `hr_employee_update_personal`
  - `hr_employee_change_job`
  - `hr_compensation_add`
  - `hr_compensation_withdraw`
  - `hr_employee_update_bank` (confirm; takes new numbers but never returns them)
  - `hr_employee_schedule_exit` (confirm)
  - `hr_employee_cancel_exit`
  - `hr_employee_rehire` (confirm)
  - `hr_employee_restore_access` (confirm)
  - `hr_leave_adjust` (confirm)

### dashapp today
- **Covered by:**
  - `hr/web/src/people/dialogs.tsx`: PersonalDialog, JobDialog, PayDialog, BankDialog, ExitDialog, CancelExitDialog, RehireDialog
  - `hr/web/src/leave/AdjustDialog.tsx`
  - `POST /api/o/{org}/hr/employees/{id}/{personal, job, compensation, bank, exit, exit/cancel, rehire}`, `DELETE compensation/{id}`, `POST leave/adjustments` (`hr/server/src/routes/people.rs`, `routes/leave.rs`)
  - the hourly exit sweep in `hr/server/src/main.rs` (`sweep_all`, `store::sweep_exits`)
- **Status: shallow.**
- **Gaps:**
  - **Personal fields:** the same gaps as group 3.
  - **Job change:**
    - No "nothing changed" refusal.
    - The manager check (`manager_of`) does not refuse a manager who has left or a reporting loop.
  - **Pay revision:**
    - Opens from the salary template, not from the current revision.
    - No rule of one revision per day: the help text promises it but the server does not check it.
    - Withdraw has an extra rule (not after a released run that paid it), which is good. Keep it.
  - **Bank:** PAN is not sealed. There is no "leave empty to keep" behaviour, and a reason is required (dashapp's own addition).
  - **Exit:**
    - The last working day has no default.
    - Not refused while the person has direct reports.
    - Does not take Employee-portal access away.
  - **Rehire:**
    - Only joining, title, department and type. No location, manager, probation, notice or work email.
    - Does not restore access.
  - **Restore access:** no action exists.
  - **Leave adjust:**
    - No check that you are not adjusting your own balance.
    - The type list is a fixed select (casual, sick, earned and so on), not the organization's own leave types.
    - Not limited to paid types, and no auto-pick.
  - **Concurrency:** no expected version sent from the client.
  - **The sweep:**
    - It is a plain `tokio::spawn` interval, not a leader-only job, so with more than one replica it runs on every one.
    - It is not written "Notice period ended".

---

## 6. leave: requests, types, holidays and leave settings

**Duncit routes:** `/leave` (tabs `requests`, `types`, `holidays`, `settings`; `?year=` on holidays)

**Duncit sources:**
- `P/leave/LeavePage.tsx`, `P/leave/queries.ts`
- `P/leave/requests/LeaveRequestsPanel.tsx`, `request-columns.tsx`, `LeaveDecisionDialog.tsx`, `useLeaveDecisions.ts`
- `P/leave/types/LeaveTypesPanel.tsx`, `type-columns.tsx`, `leave-type-form/index.tsx`, `leave-type.form.tsx`, `leave-type.types.tsx`, `leave-type.form.cy.tsx`
- `P/leave/holidays/HolidaysPanel.tsx`, `holiday-form/index.tsx`, `holiday.form.tsx`, `holiday.types.tsx`, `holiday.form.cy.tsx`
- `P/leave/settings/LeaveSettingsPanel.tsx`, `leave-settings-form/index.tsx`, `leave-settings.form.tsx`, `leave-settings.types.tsx`, `leave-settings.form.cy.tsx`, `WeekdayChecks.tsx`, `YearStartField.tsx`, `calendar-names.ts`

**Server sources:** `H/leave/leave.rules.ts`, `leave.request.ts`, `leave.decision.ts`, `leave.balance.ts`, `leave.adjust.ts`, `leave.settings.ts`, `leave.types.ts`, `leave.queries.ts`, `leave.notify.ts`, `leave.model.ts`, `leave.resolver.ts`, `leave.schema.ts`, `H/payroll/payroll.model.ts` (`lockedPayrollMonths`)

**Size:** 25 Duncit components.

### Requests tab
- [ ] Server table, default sort created newest first. `updateRowRef` repaints one row after a decision. `P/leave/requests/LeaveRequestsPanel.tsx`
- [ ] Columns (`request-columns.tsx`):
  - employee (EmployeeCell)
  - type, with an "Unpaid" chip
  - dates: "from – to", one day, or a half day with which half
  - days
  - status: an enum chip, plus a "Routed to HR" chip when PENDING and `routed_to_hr`
  - reason (hidden by default)
  - requested at (date column)
  - a row menu
- [ ] Server table config (`H/leave/leave.queries.ts` `LEAVE_TABLE_CONFIG`):
  - search over employee name, employee code, leave type name and reason
  - sort keys: start, end, days, status, employee name, type, created
  - filters: status (enum), type name, employee name, start, end
- [ ] Row actions: PENDING allows Approve, Decline and Cancel. APPROVED allows Cancel. `request-columns.tsx`, `useLeaveDecisions.ts`
- [ ] Decision dialog (`LeaveDecisionDialog.tsx`, NoteDialog):
  - An approve note is optional.
  - A decline or cancel note is required, at least 3 characters.

### Types tab
- [ ] Client table of every type, inactive included, with search over name and code. `P/leave/types/LeaveTypesPanel.tsx`
- [ ] Columns: name, code, paid, quota, accrual (enum), carry max, half-day, active chip; an Edit action. `type-columns.tsx`
- [ ] Add/Edit form (`leave-type-form/*`, `leave.rules.ts` `leaveTypeSchema`):
  - name: required, at most 60
  - code: 1 to 12 capitals, digits or `_`, starting with a letter, uppercased, unique (CONFLICT names the code)
  - annual quota: 0 to 365 in half-day steps
  - accrual: YEARLY or MONTHLY
  - carry-forward max: 0 to 365 in half-day steps
  - paid, allow half day and active switches
- [ ] A type is never deleted. Retiring means switching it off: it leaves the apply form and its history stays. Sorted active, then paid, then name. `leave.types.ts`

### Holidays tab
- [ ] The year comes from the URL (`?year=`), with a YearPicker. A client table sorted by date shows date and name, with Edit and Delete (destructive confirm) actions and an Add button. `P/leave/holidays/HolidaysPanel.tsx`
- [ ] Form: date required; name required, at most 80. `holiday-form/*`
- [ ] Server (`leave.settings.ts` `saveHoliday` / `removeHoliday`):
  - One holiday per date: a unique index, and CONFLICT "There is already a holiday on X".
  - Leave already requested keeps the days it was approved for.

### Settings tab
- [ ] A save form (`leave-settings-form/*`, `WeekdayChecks.tsx`, `YearStartField.tsx`):
  - weekly off days as 7 checkboxes (0 = Sunday), keeping at least one working day
  - leave-year start month, 1 to 12
  - backdate days, 0 to 90, whole
  - a subtitle showing the current leave year, and a note on when the year starts
- [ ] Settings are a singleton created on first read (`leave.settings.ts`):
  - defaults: offs [0, 6], start month 1, backdate 7
  - `tracking_start_year` is set to the current leave year on first read
  - balances never carry in from before the tracking year

### Leave maths (`H/leave/leave.rules.ts`, `leave.balance.ts`)
- [ ] Day keys are YYYY-MM-DD in the admin's zone. Sums run on UTC calendar dates.
- [ ] Request days: each working day in the range costs 1, or 0.5 for a half day. Weekly offs and holidays cost nothing. A half day is only allowed on a one-day request.
- [ ] Leave year: `leaveYearOf(date, startMonth)`, plus its date range and its 12 months.
- [ ] Granted (`grantedIn`):
  - Only months the person is employed in count, the joining month in full.
  - YEARLY grants those months' share of the quota on the first day of the year or on joining.
  - MONTHLY grants a twelfth at the start of each month.
  - A year that has ended has granted everything it ever will.
- [ ] Balance figures:
  - available = granted + carried + adjusted − taken − pending
  - closing = the same without pending
  - carry = clamp(closing, 0, cap)
  - each earlier year is summed as closed
  - everything is rounded to 2 decimals
- [ ] Balances are always worked out from the records, never kept as a counter. `leave.balance.ts`
- [ ] Limits:
  - name 60, code 12
  - quota 365
  - reason 500, note 500, holiday name 80
  - span 92 days, ahead 366 days, backdate 90 days
  - adjust ±365 days
  - `HR_LEAVE_LIMITS`

### Server behaviour: decisions and cancels
- [ ] Who decides (`leave.decision.ts` `deciderSeat`):
  - The current reporting manager decides as MANAGER. A request with no manager, or whose manager has left, is routed to HR (`approver_employee_id` null, `routed_to_hr`).
  - HR may always step in.
  - Nobody decides their own request (FORBIDDEN, checked against the account).
- [ ] Decide (`leave.decision.ts`):
  - Only PENDING.
  - Approving a paid type re-checks the balance (`assertBalance` with an empty map), in case HR lowered it since.
  - Approving an unpaid type is refused when the month's payroll is already approved (`assertMonthsOpen`, `lockedPayrollMonths`).
  - A conditional write on PENDING gives CONFLICT when two people decide at once.
  - A decline removes the day claims.
  - The decision stores `{by, at, note, as_hr}`.
- [ ] HR cancel (`leave.request.ts` `cancelAsHr`):
  - The note is required (at least 3).
  - It works on any PENDING or APPROVED request.
  - Approved unpaid leave in a locked payroll month is refused.
  - A conditional write is used, the day claims are removed and the cancellation stores `{by, at, note, as_hr}`.
- [ ] Day-claim index: one row per (employee, date, AM/PM), unique. It is the overlap guard, so two requests for the same morning cannot both land. Requests are written in a transaction, and undone by hand without one. `leave.model.ts`, `leave.request.ts`
- [ ] The Employee console's apply checks, which HR relies on (`leave.request.ts` `apply`, `checkWindow`, `assertBalance`):
  - employed on the dates
  - the type is active
  - half day only if the type allows it
  - backdate and ahead limits
  - at least one working day
  - paid needs the balance in every leave year, checked as of that year's last requested date
  - unpaid needs an open payroll month
  - idempotent on `client_request_id`
- [ ] Notifications (`leave.notify.ts`):
  - `hr-leave-requested` goes to the manager (link Employee `/leave/team`) or to HR (link HR `/leave`).
  - `hr-leave-decided` goes to the employee.
  - An HR cancel tells the employee. An employee cancelling approved leave tells whoever approved it.
  - Dates use the admin's date format.
- [ ] Indexes: `leave_types.code` unique; requests by (employee, status, start), (user, start), (approver, status, start), (status, start, end); adjustments by (employee, year). `leave.model.ts`

### MCP
- **Duncit tools:**
  - `hr_hr_leave_requests_table`
  - `hr_hr_leave_types`
  - `hr_hr_leave_balances`
  - `hr_hr_leave_settings`
  - `hr_hr_holidays`
  - `hr_save_hr_leave_type`
  - `hr_adjust_hr_leave_balance` (confirm)
  - `hr_cancel_hr_leave_request`
  - `hr_update_hr_leave_settings`
  - `hr_save_hr_holiday`
  - `hr_remove_hr_holiday`
  - `employee_decide_leave_request` (confirm)
- **dashapp needs:**
  - `list_records` / `get_record` on `leave`, `leave-types` and `holidays` (exist)
  - `hr_leave_decide` (write, confirm): approve or decline with a note
  - `hr_leave_cancel` (write): note required
  - `hr_leave_type_save` (write): the rules above, no delete
  - `hr_holiday_save` and `hr_holiday_remove` (write): unique date
  - `hr_leave_settings_update` (write)
  - The generic `delete_record` on `leave-types` must be refused.

### dashapp today
- **Covered by:**
  - `hr/web/src/leave/LeaveRequests.tsx`: a status filter, a client table with pending first, and Approve/Decline with a note dialog
  - `hr/web/src/leave/Balances.tsx`: an extra page with everyone's balances by year, plus "Adjust"
  - the generic module sections `leave-types` and `holidays`
  - leave settings inside `hr/web/src/settings/Settings.tsx`
  - `POST leave/{id}/decision`, `GET leave/balances`, `POST leave/adjustments` (`hr/server/src/routes/leave.rs`)
  - `hr/server/src/rules/leave.rs` (grant, carry and balance maths) and `portal_engine::calendar` (`eng/calendar.rs`)
  - reactions from `employee.leave-requests.created/updated` (`hr/portal.json`)
- **Status: shallow.**
- **Gaps:**
  - **Leave types are not the organization's own.**
    - `leave.leaveType`, `leave-types.code` and `leave-adjustments.leaveType` are a fixed select: casual, sick, earned, comp-off, unpaid, other.
    - So HR cannot add a type with its own code. The leave record should refer to the `leave-types` record.
    - `leave-types` is a plain module: the generic API and MCP can delete it, the code has no uniqueness or pattern check, and the half-day steps are not enforced.
  - **Holidays:** a plain module with no unique date, no year picker or `?year=`, and a plain delete. The extra `optional` flag is fine.
  - **Requests table:**
    - client-side, 100 rows, no search, no column sort or filters beyond status
    - no requested-at column, no "Unpaid" or "Routed to HR" chips
    - decision and cancellation notes are not shown
  - **No HR cancel** of a pending or approved request.
  - **Decision rules:**
    - Approval does not re-check the paid balance.
    - No locked-payroll-month rule for unpaid leave, on decide or on cancel.
    - No conditional write: the record version is read, so a concurrent decision gets a version conflict, but the message is generic.
  - **Manager routing:** HR decides everything. There is no manager seat and no team-leave queue in the Employee portal.
  - **No notifications** (email or in-app) on request, decision or cancel.
  - **Leave settings:** `trackingStartYear` is editable (fine), but there is no current-leave-year subtitle.

**Depends on:** the Employee portal's apply flow keeping the overlap guard, the balance checks and the locked-month rule.

---

## 7. payroll-runs: preparing, checking and approving payroll

**Duncit routes:** `/payroll` (tab `runs`), `/payroll/:runId`

**Duncit sources:**
- `P/payroll/PayrollPage.tsx`, `P/payroll/labels.ts`, `P/payroll/queries.ts`, `P/payroll/types.ts`
- `P/payroll/runs/PayrollRunsPanel.tsx`, `run-columns.tsx`, `prepare-payroll-form/index.tsx`, `prepare-payroll.form.tsx`, `prepare-payroll.types.tsx`, `prepare-payroll.form.cy.tsx`
- `P/payroll/run/PayrollRunPage.tsx`, `RunActions.tsx`, `RunNotices.tsx`, `RunSummaryCard.tsx`, `RunSteps.tsx`, `RunHistory.tsx`, `PayrollLinesTable.tsx`, `line-columns.tsx`, `IssueChips.tsx`, `useRunActions.ts`
- `P/payroll/line/LineDrawer.tsx`, `LineActions.tsx`, `LineBreakdown.tsx`, `AmountList.tsx`, `AdjustmentList.tsx`, `useLineActions.ts`, `line-adjustment/index.tsx`, `line-adjustment.form.tsx`, `line-adjustment.types.tsx`, `line-adjustment.form.cy.tsx`

**Server sources:** `H/payroll/payroll.rules.ts`, `payroll.compute.ts`, `payroll.service.ts`, `payroll.history.ts`, `payroll.mapper.ts`, `payroll.model.ts`, `payroll.notify.ts`, `payroll.payslip.ts`, `payroll.scheduler.ts`, `payroll.resolver.ts`, `payroll.schema.ts`

**Size:** 30 Duncit components.

### Runs list
- [ ] Server table, default sort month newest first. A row opens the run. `P/payroll/runs/PayrollRunsPanel.tsx`
- [ ] Columns (`run-columns.tsx`):
  - month
  - status (enum chip): DRAFT, APPROVED, RELEASED, COMPLETED
  - employees, as "N (H held)"
  - net
  - pay date
  - source (enum): SCHEDULER or MANUAL
- [ ] "Prepare payroll" dialog: a MonthField defaulting to this month, one run per month. It opens the new run. `prepare-payroll-form/*`

### Run page (`P/payroll/run/*`)
- [ ] Back button, title "Payroll for Month" with a status chip, and the run actions. `PayrollRunPage.tsx`
- [ ] Notices (`RunNotices.tsx`):
  - DRAFT with `needs_recompute`: warns that pay, leave, targets or records changed since the last compute
  - APPROVED: "waiting for Finance"
  - RELEASED or COMPLETED: read-only
- [ ] Summary card (`RunSummaryCard.tsx`, `RunSteps.tsx`):
  - totals: employees, held, gross, deductions, net, employer
  - scheduled pay date and pay on
  - source; computed by and at
  - payable count, net and held (APPROVED only)
  - the returned, approved and released steps, each with who, when and note
  - payout chips when released or completed: paid, processing, failed, waiting, held
- [ ] Actions (`RunActions.tsx`, `useRunActions.ts`):
  - DRAFT: Recompute; Delete (destructive confirm, then back to `/payroll`); Approve (disabled while `needs_recompute`; optional note dialog)
  - APPROVED: Send back, with a required note
  - Recompute and approve send `expected_revision`
- [ ] Salary lines table (`PayrollLinesTable.tsx`, `line-columns.tsx`, `IssueChips.tsx`):
  - server table, default sort employee name A to Z
  - columns: employee, department, payable days, LOP days, gross, deductions, net
  - issues: an enum filter; chips are red when blocking and amber when a warning (`hrIssueColor`); plus an "On hold" chip
  - payout status (enum)
- [ ] Run history: each action label (`hrPayrollEventKey`, falling back to the raw action), by, at and note. `RunHistory.tsx`

### Salary line drawer (`P/payroll/line/*`)
- [ ] A right-side drawer, 560 px. Header: the name, then "code · title · department". `LineDrawer.tsx`
- [ ] Issue chips, and a hold alert naming who held it and the note. `LineDrawer.tsx`
- [ ] Actions (`LineActions.tsx`, `useLineActions.ts`):
  - draft only: Hold (reason required, 3 to 500), Unhold, Add adjustment
  - always: Payslip PDF, downloaded as `payslip-{code}-{month}.pdf`
- [ ] Adjustment form (`line-adjustment/*`):
  - label: required, at most 60
  - type: EARNING or DEDUCTION
  - amount: above 0, at most 2 decimals, at most 100,000,000
  - note: optional
  - It clears after a successful add, and keeps what was typed when the server refuses.
- [ ] Breakdown (`LineBreakdown.tsx`, `AmountList.tsx`):
  - days as "payable/total, LOP"
  - earnings, with "of monthly X" when prorated
  - variable pay: label, target month, completion %, base
  - deductions with their total; employer contributions with their total
- [ ] Adjustments list: label, type, amount, note, by and at, with Remove (draft only). Gross, deductions and net totals sit under it. `AdjustmentList.tsx`

### Payroll maths (`H/payroll/payroll.rules.ts`, `payroll.compute.ts`)
- [ ] Everything is in whole paise, rounded once per line at the end.
- [ ] The day rule:
  - Each employed day earns 1/(days in month) of every line of the revision in force that day, less the unpaid share of the day (a whole or half day).
  - So a mid-month joiner, a last working day, unpaid leave and a mid-month raise all come out of one sum.
  - A full month with no unpaid leave pays exactly the monthly figure.
- [ ] Employed window = max(joining, first of month) to min(last working day, end of month). There is no line when the window is empty. `employedWindow`
- [ ] Who is in a run (`employeesFor`):
  - joined by the month's end
  - ACTIVE, ON_NOTICE, or EXITED with a last working day in or after the month
  - has ever had a pay revision
- [ ] Variable pay:
  - Target-linked earnings are left out of the month's own pay.
  - They are paid for a target month once its target is REVIEWED: the day rule over that month × the reviewed completion % (clamped 0 to 100).
  - Never before the first payroll month this console paid (`variableFloor`).
  - A target is paid once: a unique `target_id` claim (`HrPayrollVariableClaimModel`) written at approval.
- [ ] Line totals:
  - gross = earnings + variable + earning adjustments
  - deductions = deductions + deduction adjustments
  - net = gross − deductions
  - employer = the sum of employer contributions
- [ ] Issues:
  - NO_COMPENSATION: no revision covered any day
  - NO_BANK
  - NEGATIVE_NET
  - UNSUPPORTED_CURRENCY: not INR
  - PENDING_LEAVE
  - TARGET_NOT_REVIEWED
  - The first four block payment (`BLOCKING_ISSUES`). After an adjustment, NEGATIVE_NET follows the new net (`withNetIssue`).
- [ ] Payable = not held, no blocking issue, net above 0. `isPayable`
- [ ] Pay date = pay day in the month (SAME_MONTH) or in the next month (NEXT_MONTH), capped at the month's last day. Draft date = pay date − lead days. The months due for drafting are those whose window holds today. `payDateFor`, `draftDateFor`, `monthsDueForDraft`
- [ ] The loading is batched: a fixed number of queries per run, never one per employee. `payroll.compute.ts`

### Server behaviour: run lifecycle (`H/payroll/payroll.service.ts`)
- [ ] Create:
  - at most one month ahead
  - one live run per month (a unique partial index on `month` where `live`)
  - the scheduled pay date comes from settings
  - the lines are computed, and a failed fill deletes the half-made run
  - a CREATED event records the month and source
- [ ] Recompute:
  - draft only, with the expected revision
  - keeps each person's adjustments, hold and `line_ref`
  - replaces the lines in a transaction
  - a RECOMPUTED event counts employees and dropped lines
- [ ] Line changes (adjust, remove adjustment, hold, unhold):
  - draft only
  - never your own salary line (FORBIDDEN "Ask another HR manager")
  - line totals, issues and run totals are updated in one transaction, with the run revision + 1
  - events: ADJUSTED (label, type, amount), HELD (reason), UNHELD
- [ ] Approve:
  - draft only, with the expected revision
  - refused when inputs changed since `computed_at` (`inputsChangedSince`): employees, compensation, leave in the month, or targets reviewed since
  - refused when nobody is in the run
  - refused while blocking lines are not held, naming the first 5 and "and N more"
  - every paid target must still be live and reviewed
  - target claims are inserted first; a duplicate gives CONFLICT and undoes them
  - writes status APPROVED with `{by, at, note}`, an APPROVED event, and Finance is told
- [ ] Send back:
  - only APPROVED, note required (3 to 500)
  - HR roles or the payroll-release roles may do it
  - the status goes back to DRAFT, `approved` is cleared and `returned` is stored
  - the target claims are released
  - a RETURNED event is written and HR is told, except the person who sent it back
- [ ] Delete: draft only. A soft delete (`live: false`) removes the lines and writes a DELETED event.
- [ ] `needs_recompute`, `payout_summary` and `payable` are worked out on read. `payroll.resolver.ts`
- [ ] Locked months: once a run is past DRAFT, unpaid leave in that month cannot change (`lockedPayrollMonths`). `payroll.model.ts`
- [ ] Scheduler, hourly on the leader only (`payroll.scheduler.ts`):
  - when `scheduler_enabled`, drafts the due months that have no run, with source SCHEDULER, and tells HR (`notifyRunDrafted`)
  - payouts are Finance's part
- [ ] Notifications (`payroll.notify.ts`):
  - run drafted: HR
  - approved: Finance, with `hr-payroll-awaiting-release`
  - returned: HR
  - payslip ready: the employee, with `hr-payslip-ready`
  - salary paid: the employee, with `hr-salary-paid`
  - payout failed: Finance and HR
- [ ] Payslip PDF (`payroll.payslip.ts` `payslipPdf`, `hrPdf`):
  - header: the business name and "Payslip for Month"
  - employee and code, job title, department, date of joining
  - days paid "x of y (z unpaid)"
  - bank "ending last4 (IFSC)", pay date, payment status or "Paid, reference UTR"
  - an earnings table: variable lines read "(month, %)", earning adjustments included
  - a deductions table: deduction adjustments included
  - gross, total deductions and net
  - an employer-contributions footnote, a currency note and "generated by the system"
  - support email and phone in the footer
- [ ] Payroll read roles: HR, plus the Finance read roles (`PAYROLL_READ_ROLES`). `payroll.history.ts`
- [ ] Indexes: lines unique on (run, employee) and on `line_ref`; by (user, published, month); by payout status. Events by (run, created). `payroll.model.ts`

### MCP
- **Duncit tools:**
  - `hr_hr_payroll_runs_table`, `hr_hr_payroll_run`, `hr_hr_payroll_lines_table`, `hr_hr_payroll_line`, `hr_hr_payroll_run_history`
  - `hr_create_hr_payroll_run`, `hr_recompute_hr_payroll_run`, `hr_approve_hr_payroll_run`, `hr_return_hr_payroll_run` (confirm), `hr_delete_hr_payroll_run`
  - `hr_add_hr_payroll_adjustment` (confirm), `hr_remove_hr_payroll_adjustment`
  - `hr_hold_hr_payroll_line` (confirm), `hr_unhold_hr_payroll_line` (confirm)
  - The payslip PDF is denied (base64).
- **dashapp needs:**
  - `list_records` / `get_record` on `payroll-runs` and `payroll-lines` (exist)
  - `hr_payroll_create` (write)
  - `hr_payroll_recompute` (write, expected version)
  - `hr_payroll_approve` (write, expected version, note)
  - `hr_payroll_return` (write, confirm, note)
  - `hr_payroll_delete` (write)
  - `hr_payroll_adjustment_add` (write, confirm)
  - `hr_payroll_adjustment_remove` (write, by adjustment id)
  - `hr_payroll_hold` (write, confirm, reason)
  - `hr_payroll_unhold` (write, confirm)
  - `hr_payslip_link` (read): a short-lived file link, never base64

### dashapp today
- **Covered by:**
  - `hr/web/src/payroll/Payroll.tsx`: runs list, due-months alert, Prepare dialog
  - `hr/web/src/payroll/RunPage.tsx`: summary, Recompute, Approve, Delete, Release, Send back, lines table, history
  - `hr/web/src/payroll/LineDrawer.tsx`: breakdown, adjustments, hold
  - `hr/web/src/payroll/Payslip.tsx`: an on-screen payslip
  - routes `payroll/runs`, `payroll/runs/{id}/{recompute, approve, return, release}`, `payroll/lines/{id}/{adjustments, hold, unhold}` (`hr/server/src/routes/payroll.rs`)
  - `hr/server/src/rules/payroll.rs`: the day rule, issues and pay dates
  - reactions from `finance.payroll.updated` (`hr/portal.json`)
- **Status: shallow.**
- **Gaps:**
  - **The two-person rule is broken.** HR has its own Release button, so the person who approves can also publish the payslips. Duncit leaves release to Finance, and the approver is never the releaser.
  - **Statuses:**
    - No COMPLETED status.
    - No source (SCHEDULER or MANUAL).
    - No computed by and at, and no released or returned steps with who, when and note. Only `approvedBy` and `returnNote` are kept.
    - No payout summary or payable figures.
  - **Recompute and concurrency:**
    - No `needs_recompute`: approve does not refuse when pay, leave, targets or records changed after the compute.
    - No expected revision on recompute or approve.
    - No approval note.
  - **Own salary line:** you are not refused from adjusting or holding your own line.
  - **Creating a run:**
    - No "at most one month ahead" rule.
    - One run per month is checked by a read before the write, not by a unique index, so a race can make two.
    - Delete is hard, with no DELETED event kept.
  - **Target claims:** the variable-pay claim is a read-time set (`claimed` in `routes/payroll.rs`), not a unique claim written at approval, so two runs can pay one target.
  - **No scheduler.** Due months are only shown; nothing drafts them on its own.
  - **Lines table:**
    - client-side, with no department, payout status or issue filter
    - the drawer header has no "code · title · department"
    - adjustments are removed by array index, not by id
  - **No payslip PDF.** The preview dialog is not a file, and nothing can email or attach a payslip.
  - **No notifications** for drafted, approved, returned, payslip ready, paid or failed.
  - **No locked-month rule** for unpaid leave.
  - **History** is a JSON text field on the run record, not its own events.

**Depends on:** Finance's payroll-release group (`../finance/expenses-payroll-dashboards.md` group 7), and HR payroll events carrying lines, the approver and the revision.

---

## 8. payroll-settings: the pay calendar and payouts

**Duncit routes:** `/payroll` (tab `settings`)

**Duncit sources:** `P/payroll/settings/PayrollSettingsPanel.tsx`, `payroll-settings-form/index.tsx`, `payroll-settings.form.tsx`, `payroll-settings.types.tsx`, `payroll-settings.form.cy.tsx`

**Server sources:** `H/payroll/payroll.settings.ts`, `payroll.rules.ts`, `payroll.resolver.ts`

**Size:** 5 Duncit components.

### Screen
- [ ] A warning shows when payouts are not configured: "set up the RazorpayX account in the Tech portal". `P/payroll/settings/PayrollSettingsPanel.tsx`
- [ ] Fields (`payroll-settings-form/*`, `payroll.settings.ts` `payrollSettingsSchema`):
  - scheduler enabled (switch, default off)
  - pay timing: SAME_MONTH or NEXT_MONTH, default SAME_MONTH
  - pay day: 1 to 31, whole, default 31 (31 means the month's last day)
  - draft lead days: 1 to 20, whole, default 5
  - payout mode: IMPS or NEFT, default IMPS
- [ ] An "upcoming" line shows the next month, its draft date and its pay date (`upcoming`). `PayrollSettingsPanel.tsx`, `payroll.resolver.ts`

### Server behaviour
- [ ] A singleton created on first read. Updates record `updated_by`. `payroll.settings.ts`

### MCP
- **Duncit tools:** `hr_hr_payroll_settings`, `hr_update_hr_payroll_settings` (confirm)
- **dashapp needs:** `hr_settings` (read) and `hr_settings_update` (write, confirm when the scheduler or payout mode changes)

### dashapp today
- **Covered by:** the "Pay calendar" card in `hr/web/src/settings/Settings.tsx` (payTiming, payDay, draftLeadDays), saved with `PUT /api/o/{org}/hr/settings` (`hr/server/src/routes/desk.rs`).
- **Status: shallow.**
- **Gaps:**
  - No scheduler switch, and no scheduler behind it.
  - No payout mode.
  - No upcoming draft and pay dates.
  - No "payouts not configured" warning.
  - The default pay day is 30 where Duncit uses 31 (the last day).

---

## 9. bank-change-requests: deciding salary-account changes

**Duncit routes:** `/bank-requests`

**Duncit sources:** `P/bank-requests/BankRequestsPage.tsx`, `bank-request-columns.tsx`, `BankRequestDialog.tsx`, `BankRequestDetails.tsx`, `ProofPreview.tsx`, `queries.ts`

**Server sources:** `H/bankRequest/bankRequest.service.ts`, `bankRequest.model.ts`, `bankRequest.notify.ts`, `bankRequest.resolver.ts`, `bankRequest.schema.ts`, `H/employee/employee.bank.ts`

**Size:** 6 Duncit components.

### List
- [ ] Server table `hrBankChangeRequestsTable`, default sort created newest first. `P/bank-requests/BankRequestsPage.tsx`
- [ ] Columns (`bank-request-columns.tsx`):
  - employee
  - masked account, IFSC and bank (none of these three sortable or filterable)
  - status (enum chip)
  - requested at
- [ ] Server config (`bankRequest.service.ts` `BANK_REQUEST_TABLE_CONFIG`):
  - search over employee name, code, bank name and IFSC
  - sort keys: created, name, status
  - filters: status (enum), name
  - the sealed number, the views and the proof URL are left out of the rows

### Detail dialog (`BankRequestDialog.tsx`, `BankRequestDetails.tsx`, `ProofPreview.tsx`)
- [ ] It reads `hrBankChangeRequest(id)` network-only. Every open is recorded (`views`: by and at).
- [ ] Title: "name (code)" with a status chip.
- [ ] The new account (holder, full number in bold, IFSC, bank, the employee's note) sits beside the current account (masked holder, number, IFSC, bank, PAN masked, UAN), or "none on record".
- [ ] A decision line "decided by X at T" with the note.
- [ ] Proof preview: an image shows inline; a PDF opens in a new tab. It uses a private signed URL that expires after 10 minutes, and "expires at" is shown.
- [ ] For PENDING: Decline (note required, at least 3) and Approve (note optional).

### Server behaviour (`H/bankRequest/bankRequest.service.ts`)
- [ ] Statuses: PENDING, APPROVED, REJECTED, CANCELLED. One PENDING request per employee (a unique partial index). `bankRequest.model.ts`
- [ ] Decide:
  - only PENDING
  - not your own request (FORBIDDEN "Ask another HR manager")
  - a conditional write; CONFLICT when someone else decided a moment ago
- [ ] Approve writes the HR record through the same `bankService.update` as HR's own edit, so the sealing and the BANK_UPDATED history are the same. UAN is passed back as stored and PAN is left out, so neither is cleared. If that write fails, the request goes back to PENDING.
- [ ] The employee's side, which HR relies on (`request`, `cancelMine`, `mine`):
  - the proof must be the account's own private upload, an image or PDF (`proofKindOf`)
  - "This is already your salary account" is refused
  - the number is sealed and the last 4 kept
  - idempotent on `client_request_id`
  - the employee can cancel while it is pending
  - refused once the person has left
- [ ] Notifications (`bankRequest.notify.ts`):
  - requested: HR reviewers, linking to `/bank-requests`
  - decided: the employee, with the email template for a decided bank change, linking to the Employee `/bank-account`

### MCP
- **Duncit tools:** `hr_hr_bank_change_requests_table`, `hr_decide_hr_bank_change_request` (confirm). `hrBankChangeRequest` is denied.
- **dashapp needs:**
  - `list_records` on `bank-requests`, with the proof link hidden
  - `hr_bank_request_decide` (write, confirm): approve or decline with a note; it never returns the full number or the proof

### dashapp today
- **Covered by:**
  - `hr/web/src/bank/BankRequests.tsx`: a list with pending first; a detail page with the new and current account, a proof link and Approve/Decline
  - `hr/web/src/bank/Reveal.tsx` with `POST bank-requests/{id}/reveal`
  - `POST bank-requests/{id}/decision` (`hr/server/src/routes/leave.rs` `bank_decision`)
  - sealing at reaction time (`hr/server/src/bank.rs`)
  - the reaction from `employee.bank-changes.created`
- **Status: shallow.**
- **Gaps:**
  - **Self-approval is allowed.** `bank_decision` does not refuse HR deciding their own change.
  - **No CANCELLED status.**
  - **List:** no search, sort or filters; a client list.
  - **Proof:**
    - It is a plain link to the file, with no inline image preview and no short-lived link or expiry.
    - Opening the detail is not recorded. Only the reveal is.
  - **No notifications** to HR on a new request or to the employee on a decision.
  - **Exposed fields:** the generic records API and MCP return `proofUrl`.
  - **No revert** to pending when the HR-record write fails.

---

## 10. hr-settings: codes, defaults, lists and the salary template

**Duncit routes:** `/settings`

**Duncit sources:** `P/settings/HrSettingsPage.tsx`, `hr-settings-form/index.tsx`, `hr-settings.form.tsx`, `hr-settings.schema.ts`, `hr-settings.types.tsx`, `hr-settings.form.cy.tsx`, `ListEditor.tsx`, `TemplateEditor.tsx`

**Server sources:** `H/settings/hrSettings.rules.ts`, `hrSettings.service.ts`, `hrSettings.resolver.ts`, `hrSettings.model.ts`, `hrSettings.schema.ts`

**Size:** 8 Duncit components.

### Screen
- [ ] Codes card: prefix (letters and digits, at most 10, uppercased), digits (2 to 8), and a live preview of the next code from the server sequence. `hr-settings.form.tsx`
- [ ] Defaults card:
  - currency: 3 letters, default INR
  - notice: 0 to 365 days, default 30
  - probation: 0 to 24 months, default 3
- [ ] List editors for departments and work locations (`ListEditor.tsx`, `hrSettings.rules.ts` `cleanList`):
  - up to 100 each, each item at most 80
  - blanks are dropped
  - duplicates are removed ignoring case
- [ ] Salary template editor, up to 20 lines (`TemplateEditor.tsx`, `hr-settings.schema.ts`, `hrSettings.rules.ts`). Each line has:
  - label: at most 60
  - type: EARNING, DEDUCTION or EMPLOYER_CONTRIBUTION
  - calc: FIXED, PERCENT_OF_CTC, PERCENT_OF_BASIC or BALANCE
  - value: a percent at most 100, a fixed amount at most 100M, and BALANCE stored as 0
  - target linked: earnings only
- [ ] Template rules:
  - The first line cannot be PERCENT_OF_BASIC or BALANCE.
  - At most one BALANCE line, and it must be an earning.
- [ ] `applySalaryTemplate(ctc, template)` turns an annual CTC into pay lines with these calc rules. It is used by the pay form (groups 3 and 5).

### Server behaviour
- [ ] A singleton created with defaults on first read. Every field is optional in an update. `updated_by` is recorded. `hrSettings.service.ts`
- [ ] `next_employee_code` comes from `employee_code_seq`, which only an atomic `$inc` moves. It cannot be edited. `hrSettings.service.ts`, `H/employee/employee.store.ts`

### MCP
- **Duncit tools:** `hr_hr_settings`, `hr_update_hr_settings`
- **dashapp needs:** `hr_settings` (read) and `hr_settings_update` (write). The generic tools cannot write `settings`.

### dashapp today
- **Covered by:**
  - `hr/web/src/settings/Settings.tsx`, with cards for employee codes, new hires, work week and leave, pay calendar and salary template, and a TagList for the lists
  - `GET` and `PUT /api/o/{org}/hr/settings` (`hr/server/src/routes/desk.rs`; lists are de-duplicated ignoring case)
  - the `settings` module (`hr/portal.json`)
- **Status: shallow.**
- **Gaps:**
  - No default currency.
  - The default probation is 6 months where Duncit uses 3. The default backdate is 30 days where Duncit uses 7.
  - "Next code number" can be edited, which can hand out codes already used. Duncit's sequence only moves forward, atomically.
  - **The template has no calc types.** Only a fixed amount per line, so no percent of CTC, percent of basic, balance, or first-line and one-balance rules.
  - **No `applySalaryTemplate`** from an annual CTC.
  - Payroll and leave settings sit on this one page. That is acceptable, but the payroll-settings gaps in group 8 apply.

---

## 11. team-structures: org charts, seats, pay ranges and KRAs

**Duncit routes:** `/team-structure`, `/team-structure/:id`

**Duncit sources:**
- `P/team-structure/index.tsx`, `TeamsTable.tsx`, `TeamFormDialog.tsx`
- `P/team-structure/TeamPage.tsx`, `SeatCanvas.tsx`, `SeatCard.tsx`, `SeatDrawer.tsx`, `PayEditor.tsx`, `KraEditor.tsx`, `KpiFields.tsx`, `CostSummary.tsx`
- `P/team-structure/useTeamStructure.ts`, `useSeatDrag.ts`, `history.ts`, `layout.ts`, `money.ts`, `queries.ts`, `seat.schema.ts`, `types.ts`

**Server sources:** `H/teamStructure/teamStructure.service.ts`, `teamStructure.kra.ts`, `teamStructure.pay.ts`, `teamStructure.model.ts`, `teamStructure.resolver.ts`, `teamStructure.schema.ts`

**Size:** 19 Duncit components.

### List (`P/team-structure/index.tsx`, `TeamsTable.tsx`, `TeamFormDialog.tsx`)
- [ ] Client table with search over name and description. Columns:
  - name, with the description under it
  - seats
  - monthly cost
  - updated (default sort newest first)
  - Rename and Delete actions
- [ ] Create/rename dialog:
  - name: required, at most 120
  - description: at most 500
  - currency: exactly 3 letters, default `VITE_DEFAULT_CURRENCY` or INR
  - a new structure opens its chart; a rename stays on the list
- [ ] Delete has a destructive confirm. The server also deletes the seats and the share links. `teamStructure.service.ts` `deleteStructure`

### Chart editor (`TeamPage.tsx`, `SeatCanvas.tsx`, `SeatCard.tsx`, `layout.ts`, `useSeatDrag.ts`)
- [ ] Toolbar:
  - Back
  - Undo and Redo, with Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z (ignored while typing)
  - Add seat (a root seat)
  - Share
  - the cost summary
- [ ] An info message when the chart is empty.
- [ ] React Flow canvas (`@xyflow/react`):
  - a tidy-tree layout: seats 240×104, gaps 28 and 72
  - background, controls, and a minimap coloured by kind
- [ ] Re-parenting:
  - drop one seat on another, with the drop target highlighted, or connect the handles
  - `canReparent` prevents loops
  - a 4 px click slop
- [ ] Seat card:
  - the kind label, coloured: HEAD primary, DEPARTMENT secondary, ROLE success, AI_AGENT warning
  - an add-child button
  - title; the person, or "Vacant"
  - an employment chip, an "N KRAs" chip and "₹X/month"
  - a dashed border when VACANT or OPTIONAL
- [ ] Undo and redo (`useTeamStructure.ts`, `history.ts`):
  - Every edit is written at once and recorded as an action. Undo and redo replay the inverse writes. The history is capped at 100.
  - New seats get a client id (24 hex characters).
  - Removing a seat remembers its children, because the server moves them up to the seat's parent.

### Seat drawer (`SeatDrawer.tsx`, `PayEditor.tsx`, `KraEditor.tsx`, `KpiFields.tsx`, `seat.schema.ts`)
- [ ] A 460 px drawer:
  - title: required, at most 120
  - person name: at most 120, free text, so a planned hire can be named
  - kind: HEAD, DEPARTMENT, ROLE or AI_AGENT; default ROLE
  - status: FILLED, VACANT or OPTIONAL
  - employment: FULL_TIME, PART_TIME, CONTRACT, ADVISOR or AI_AGENT
  - department: at most 80
  - notes: at most 500
  - Delete seat, with a confirm
- [ ] Pay editor, up to 12 lines. Each has:
  - label: required, at most 80
  - kind: FIXED or VARIABLE
  - frequency: MONTHLY, ANNUAL or PER_UNIT
  - amount: 0 or more
  - for VARIABLE, a min and a max with min ≤ amount ≤ max
  - note: at most 240
- [ ] KRA editor, up to 10 KRAs:
  - each KRA: title (required, at most 120), description (at most 500), weight 0 to 100
  - KRA weights must total 100 (±0.01), with a live total shown in red or green
  - up to 10 KPIs per KRA: name (required, at most 120), unit (at most 24), target (a number or empty), frequency (MONTHLY, QUARTERLY or ANNUAL), weight
  - KPI weights inside a KRA must total 100

### Cost (`CostSummary.tsx`, `money.ts`, `teamStructure.pay.ts`)
- [ ] Monthly cost per seat:
  - fixed pay plus the expected variable figure
  - ANNUAL counts as amount ÷ 12
  - PER_UNIT is not budgeted
  - rounded to paise
- [ ] The summary groups monthly cost by employment type. OPTIONAL seats are left out.

### Server behaviour (`H/teamStructure/teamStructure.service.ts`, `teamStructure.kra.ts`, `teamStructure.pay.ts`)
- [ ] At most 500 seats per structure.
- [ ] A parent that would make a loop is refused ("A seat cannot sit under itself or its own team"). An unknown parent gives NOT_FOUND.
- [ ] Pay lines are checked with `payProblem`, and the 12-line maximum applies. KRAs are checked with `kraProblem`. Leaving `kras` out keeps the seat's scorecard; `[]` clears it.
- [ ] Deleting a seat moves its children up to its parent.
- [ ] The list summary gives each structure its seat count and monthly budget in one read (`summaries`).
- [ ] Roles: SUPER_ADMIN and HR_MANAGER. `teamStructure.resolver.ts`

### MCP
- **Duncit tools:** `hr_team_structures`, `hr_team_structure`, `hr_save_team_structure`, `hr_delete_team_structure`, `hr_upsert_team_structure_node`, `hr_delete_team_structure_node`
- **dashapp needs:**
  - `hr_team_structures` (read, with seat count and monthly cost)
  - `hr_team_structure` (read: the seat tree)
  - `hr_team_structure_save` (write)
  - `hr_team_structure_delete` (write, cascading)
  - `hr_seat_upsert` (write: loop, pay and KRA checks)
  - `hr_seat_delete` (write: children move up)
  - The generic writes on `team-seats` must go through the same checks, or be refused.

### dashapp today
- **Covered by:**
  - `hr/web/src/org/OrgChart.tsx`: structure picker, "New team structure", the kit's `TreeEditor` with drag to move (`ui/kit/TreeEditor.tsx`, `canMove`), a seat panel, SeatDialog, and a cost summary of filled seats against cost when open seats fill
  - `hr/web/src/org/schemas.ts`
  - the plain `team-structures` and `team-seats` modules (`hr/portal.json`)
  - the generic `team-structures` section
- **Status: shallow.**
- **Gaps:**
  - **Pay is one number.** A seat has a single `monthlyCost`, with no pay lines (fixed or variable, frequency, min and max).
  - **No scorecard.** No KRAs or KPIs and no weight rules.
  - **No cost by employment type.** Employment options differ: dashapp has intern and consultant, Duncit has ADVISOR and AI_AGENT.
  - **No undo or redo**, and no keyboard shortcuts.
  - **Not a canvas.** A tree list with no minimap or zoom.
  - **Deleting a seat with children is disabled.** Duncit moves the children up.
  - **No server rules.** Seats are plain records, so the generic API and MCP can create loops, exceed 500 seats or point at another structure's seat.
  - **Deleting a structure** through the generic section leaves its seats behind.
  - **No currency** per structure.
  - **No seat count or monthly cost** in the structures list.
  - **No free-text person name** for a seat that is planned but not yet hired (`person` is a ref).

---

## 12. team-structure-sharing: share links and the public org chart

**Duncit routes:** `/shared/:token` (public, no sign-in); the Share dialog on `/team-structure/:id`

**Duncit sources:** `P/team-structure/ShareDialog.tsx`, `PublicTeamPage.tsx`, `SeatDetail.tsx`

**Server sources:** `H/teamStructure/teamStructure.service.ts` (`shares`, `createShare`, `revokeShare`, `liveShare`), `teamStructure.resolver.ts` (`publicTeamStructure`), `teamStructure.model.ts`

**Size:** 3 Duncit components.

### Share dialog (`ShareDialog.tsx`)
- [ ] Fields:
  - label
  - expiry date: past dates disabled, can be cleared
  - show salary: a switch, with a warning
  - show KPI/KRA: a switch
  - a Create button
- [ ] The list of shares:
  - label, or "unlabelled"
  - "expires on" or "no expiry"
  - chips: structure only, with salary, with KPI/KRA, inactive
  - Copy link (`${origin}/shared/${token}`) and Revoke
  - a share counts as dead when it is revoked or expired

### Public page (`PublicTeamPage.tsx`, `SeatDetail.tsx`)
- [ ] It reads `publicTeamStructure(token)` with no session and shows a read-only canvas.
- [ ] The cost summary shows only with `show_salary`.
- [ ] The seat-detail drawer shows pay ranges, KRAs and KPIs only when the server sent them.
- [ ] An invalid, revoked or expired token shows "unavailable".

### Server behaviour
- [ ] The token is 24 random bytes in base64url. An expiry must be in the future. `createShare`
- [ ] Revoke sets `revoked_at`. `liveShare` answers null for an unknown, revoked or expired token. `revokeShare`, `liveShare`
- [ ] The public read removes `user_id` and notes from every seat. Pay and KRAs are stripped unless the share allows them. `teamStructure.resolver.ts`

### MCP
- **Duncit tools:** `hr_team_structure_shares`, `hr_create_team_structure_share`, `hr_revoke_team_structure_share`. This check did not confirm whether `publicTeamStructure` is in the catalogue; it needs no role.
- **dashapp needs:** `hr_share_list` (read), `hr_share_create` (write: it answers the link), `hr_share_revoke` (write)

### dashapp today
- **Covered by:** nothing. `hr/README.md` lists "public share links" as not ported, but they are not Duncit-only, so they belong in the port.
- **Status: missing.**
- **Gaps:**
  - No `team-structure-shares` module.
  - No public route. The engine already has `Extension::public_routes` (`eng/extension.rs`), so a public read route needs no engine change.
  - No public page outside the signed-in shell (`ui/PortalApp.tsx` has no anonymous route).
  - No field stripping.

**Depends on:** `hr/team-structures` (group 11) for pay lines and KRAs.

---

## Excluded routes

| Route | Why it is left out |
| --- | --- |
| `/login` | Duncit's shell sign-in page (`P/LoginPage.tsx`). dashapp signs people in once with platform SSO. |
| `/profile` | The shell's own account profile page (`ph/App.tsx`), not an HR feature. dashapp has the shell user menu. |

There are no Duncit-only domains in this console: no pods, clubs, venues, hosts, leads, coins, gift cards, pet store or food menus.

**Handled elsewhere, not dropped:**
- **Finance's payroll half:** releasing a run, the bank snapshot, RazorpayX payouts, retry, pay-held and settle (`H/payroll/payroll.release.ts`, `payroll.settle.ts`). See `../finance/expenses-payroll-dashboards.md` group 7. The payout provider belongs in integrations.
- **The Employee console's operations:** `myHrProfile`, `updateMyHrContact`, `myLeaveOverview`, `myLeaveRequestsTable`, `myTeamLeaveRequestsTable`, `myLeavePreview`, `applyLeave`, `cancelMyLeave`, `myPayslips`, `myPayslip`, `myPayslipPdfBase64`, `myBankAccount`, `requestMyBankChange`, `cancelMyBankChange`, `myHrCalendar` (`H/calendar/calendar.service.ts`). These belong to the Employee portal's port.
- **Small wording:** the payout narration "Duncit salary Mon yyyy" becomes the organization's name.

---

## Shared building blocks missing from dashapp

Checked against `ui/index.ts` and its kit, records, sections and charts, and against `eng/` (`mcp.rs`, `extension.rs`, `lib.rs`, `seal.rs`, `calendar.rs`, `http.rs`). The finance port lists several of the same blocks (server table, confirm dialog, PDF, scheduled jobs, two-person rule). They are listed again here because HR needs them too.

### ui
- [ ] **Server-side data table for custom pages.** Every HR custom page builds a raw MUI table with 100 client rows. `ui/records/RecordTable.tsx` and `ModuleToolbar.tsx` serve only the generic module section and are not exported. The table needs:
  - column sort and per-column filters (enum, text, date range)
  - paging
  - a row menu
  - a single-row refresh
  - hidden-by-default columns
  - Duncit source: `DuncitTable`, used by `P/employees/list/EmployeesTable.tsx`, `P/leave/requests/LeaveRequestsPanel.tsx`, `P/payroll/run/PayrollLinesTable.tsx` and `P/bank-requests/BankRequestsPage.tsx`
- [ ] **URL-addressed tabs** (`?selectedtab=`) for pages with tabs: profile, leave, payroll. `ph/components/TabbedPage.tsx`
- [ ] **Note dialog**: a note that is required (at least 3) or optional, at most 500. `ph/components/NoteDialog.tsx`
- [ ] **Confirm dialog** for destructive actions, to replace `window.confirm`. `P/payroll/run/RunActions.tsx`, `P/leave/holidays/HolidaysPanel.tsx`
- [ ] **YearPicker and MonthField** inputs. `ph/components/YearPicker.tsx`, `ph/components/fields/MonthField.tsx`
- [ ] **Suggest field**: free text with suggestions from a list. `P/employees/fields/SuggestField.tsx`
- [ ] **Server-search entity picker** with a rich label ("name · code · title") and disabled options ("already on record"). `P/employees/fields/ManagerPickerField.tsx`, `P/employees/hire/hire-employee/AccountPickerField.tsx`
- [ ] **Phone input with a dial code.** `P/employees/fields/PersonalFields.tsx`
- [ ] **Org-chart canvas**: zoom, minimap, tidy layout, drag-to-reparent, kind colours, and a read-only mode for public pages. `ui/kit/TreeEditor.tsx` is a list tree. Source: `P/team-structure/SeatCanvas.tsx`, `layout.ts`
- [ ] **Undo and redo stack** with keyboard shortcuts. `P/team-structure/history.ts`, `useTeamStructure.ts`
- [ ] **Weighted-items editor**: weights that must total 100, with a live total. `P/team-structure/KraEditor.tsx`, `KpiFields.tsx`
- [ ] **Public (signed-out) page support** in `ui/PortalApp.tsx`, for `/shared/:token`. `P/team-structure/PublicTeamPage.tsx`
- [ ] **File preview**: an image inline, a PDF in a new tab, with an expiry note. `P/bank-requests/ProofPreview.tsx`

### engine
- [ ] **Extension MCP tools need a confirm flag and sensitive-field rules.** The hook exists (`Extension::mcp_tools`, `McpTool::read` / `write` in `eng/mcp.rs`). Missing:
  - a "needs the user's yes" flag for risky tools, like Duncit's `mcp_confirm` (`mcp/risk.ts`)
  - a way to deny a tool outright (`mcp/denylist.ts`)
- [ ] **Sensitive fields.** A field flag in `portal.json` that hides a value from members, from `list_records` / `get_record` and from exports (PAN, UAN, proof links), plus sealed storage for such fields. Today only the bank number is sealed, by hand in `hr/server/src/bank.rs`. `eng/seal.rs` has the cipher but no field-level use.
- [ ] **Scheduled jobs for extensions** that run on one replica only. HR uses a plain `tokio::spawn` interval (`hr/server/src/main.rs`), which runs on every replica. Needed for the exit sweep (`H/employee/employee.exitSweep.ts`) and the payroll auto-draft (`H/payroll/payroll.scheduler.ts`).
- [ ] **Unique constraints over record values**, per organization and module: employee code, work email, leave-type code, holiday date, one payroll run per month, one compensation per employee per day, one pending bank change per employee, and the leave day-claim (employee, date, half). Without them every "one per" rule is a read before the write and can race.
- [ ] **Atomic counters** for sequences such as `employee_code_seq`. `H/settings/hrSettings.service.ts`
- [ ] **Multi-record transactions** for extension writes: hire (employee, pay and history), run recompute (lines and run) and line change (line, run totals and event). `H/employee/employee.hire.ts`, `H/payroll/payroll.service.ts`
- [ ] **Optimistic concurrency from the client.** An expected version on extension actions, answered with 409 when stale. `H/employee/employee.store.ts` `writeAt`, `H/payroll/payroll.service.ts` `writeRun`
- [ ] **Two-person rule helper.** Not on your own record, salary line or request, and the approver is not the releaser. `H/leave/leave.decision.ts`, `H/bankRequest/bankRequest.service.ts`, `H/payroll/payroll.service.ts`, `payroll.release.ts`
- [ ] **Notifications from an extension.** An in-app notice plus a templated email to role holders or to one member, falling back to owners. Today HR emits nothing that `communications` reacts to. `H/hr.notify.ts`, `leave.notify.ts`, `payroll.notify.ts`, `bankRequest.notify.ts`
- [ ] **PDF generation from an extension**, and a short-lived file link for downloads and MCP. `H/payroll/payroll.payslip.ts`
- [ ] **Short-lived signed links for private files**, with an expiry, and a read log. `srv/modules/platform/upload/privateMedia.ts` (`signedPrivateUrl`), used by `H/bankRequest/bankRequest.service.ts`
- [ ] **Org-member grant and revoke from an extension**, the equivalent of Duncit's EMPLOYEE role: hire and rehire grant it, exit and the sweep revoke it, and restore grants it again. This also gives the "members without an employee record" list. `H/employee/employee.account.ts`
- [ ] **Org-level time zone for "today".** dashapp uses the UTC date (`hr/README.md`); Duncit uses the app's zone (`H/employee/employee.events.ts` `todayKey`).
