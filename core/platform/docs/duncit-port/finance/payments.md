# Finance portal: payments, refunds and money out (Duncit parity checklist)

This file lists everything the payments part of Duncit's Finance console does, so the dashapp `finance` portal can
match it in depth: Rust extension and engine, React + MUI pages, and MCP. Each `- [ ]` line is one thing to build or
check. Each line names the Duncit file it comes from.

Duncit is read-only. These lists were made by reading its source only. No Duncit code was built or run, and no
Duncit MCP tool was called.

## Path abbreviations

| Short | Full path |
| --- | --- |
| `FIN/` | `duncit-all/portals/finance/src/` |
| `PG/` | `duncit-all/portals/finance/src/pages/finance/` |
| `SRV/` | `duncit-all/server/src/modules/finance/` |
| `POD/` | `duncit-all/server/src/modules/pods/podMember/` |
| `MCP/` | `duncit-all/server/src/microservices/mcp/` |
| `PKG/` | `duncit-all/packages/` |
| `DA/` | `dashapp.cloud/core/platform/` |

## Scope

Included: `PG/payment-logs-page`, `payment-detail-page`, `failed-payments-page`, `payment-trace-page`,
`payment-release-page`, `backout-refund-page`, `cancellations-page`, `order-refunds-page`, `user-refund-logs-page`,
`withdrawals-page`, `send-money-page`, `payout-cycles-page`, `invoice-management-page` and `invoice-template-page`.
Also included: the shared code these pages use (`FIN/components/TraceLink.tsx`, `FIN/lib/paymentTrace.ts`,
`FIN/config/razorpay-dashboard.ts`, `FIN/config/app-config.ts`, `FIN/config/url-configs.ts`, `PKG/table`,
`PKG/ui`, `PKG/dialogs`, `PKG/buttons`, `PKG/regex`, `PKG/tabs`, `PKG/forms`, `PKG/dashboard`, `PKG/utils`)
and the server modules behind them.

Other parts of this port cover the dashboard, deductions, the expense pages, payroll, pod finance, rented items,
round offs, Slack alerts, the startup dashboard, food menu defaults and the calculators.

## Renames and dropped Duncit-only parts

| Duncit | dashapp |
| --- | --- |
| Pod booking, pod checkout | Booking / order, from any selling portal through events |
| Pod shop (`POD_SHOP`) | Shop orders (one source-scoped log) |
| Pet store (`ECOMM`) | Dropped: Duncit-only shop |
| Host, venue, club admin, e-commerce brand (withdrawer roles) | Payee types `partner`, `supplier`, `affiliate`, `contractor` (already on `withdrawals.payeeType`) |
| Backout (a member gives up a pod seat) | Customer cancellation request: refund owed once the place is resold |
| Payment release kinds `VENUE_BILLING`, `HOST_PAYMENT`, `CLUB_ADMIN`, `ECOMM_PAYMENT`, `VENUE_RENTAL` | `payouts.kind` (`partner`, `supplier`, `affiliate`, `contractor`, `other`) |
| Smart Incentive | Discount |
| Duncit Coins, gift cards, food orders, venue bill, settlement split, club | Dropped (Duncit-only). Each group below says what was cut. |
| `FINANCE_MANAGER`, `SUPER_ADMIN`, `CITY_ADMIN` (write) | Organization owner or admin (`canManage`) |
| `FINANCE_USER`, `ZONAL_ADMIN` (read) | Member (read-only, with the read-only note) |
| Razorpay (payments, refunds), RazorpayX (payouts) | A payment gateway and payout provider connected through Integrations. None exists yet. |

## How the Duncit console works on every page in scope

- [ ] Every list uses `DuncitTable` (`PKG/table/src/DuncitTable/`). It has typed column filters: text contains,
  equals and not-equals; number `=`, `≠`, `≥`, `≤` and between; date from/to; boolean; enum multi-select `in`
  (`PKG/table/src/columnTypes.ts`, `header/`). It shows active-filter chips, per-column sort, server paging
  (10/25/50/100) and a search box.
- [ ] The column menu shows and hides columns and stores the layout per `tableId` in localStorage
  (`duncit-table-cols:<id>`, `PKG/table/src/persistence.ts`, `useTablePrefs.ts`). Density (compact or standard)
  is stored the same way (`duncit-table-density:<id>`).
- [ ] Download of the current page or all rows as CSV or JSON (`PKG/table/src/export/`). A "Table API" dialog
  shows the same query as a URL (`PKG/table/src/tableApi/`).
- [ ] A change-log drawer with a count badge on every table (`PKG/table/src/changeLog/`). `detailedChangeLogs`
  adds the actor's email, roles, surface, IP address and browser (`FIN/components/AppShell.tsx`).
- [ ] Row selection with bulk delete (`PKG/table/src/bulk/`, `useRowSelection.ts`), `getRowStyle` tints,
  `onRowClick`, `refetchRef`, `externalFilters` and a `toolbarActions` slot.
- [ ] `TraceLink`: every id is a monospace link to `/payment-trace?ref=<id>` (`FIN/components/TraceLink.tsx`).
  Traceable prefixes are `DPAY-`, `pay_`, `order_` and `rfnd_` (`FIN/lib/paymentTrace.ts`).
- [ ] Gateway dashboard deep links for a payment, an order and a refund (`FIN/config/razorpay-dashboard.ts`). A
  user-profile link goes to the admin console (`FIN/config/url-configs.ts`).
- [ ] Nav groups (`FIN/config/app-config.ts`): Payments; Cancel & Refunds; Pod Shop; Money Out; Pods & Settlements;
  Invoices. `requiredRoles` are `FINANCE_MANAGER` and `FINANCE_USER`.
- [ ] Toasts on success or failure (`notifySuccess`, `notifyError`, `parseApiError` in `PKG/ui`). A `QueryGuard`
  covers loading, error and not-found (`PKG/ui`). Every string goes through `t()` (`@duncit/app-settings`).
- [ ] Double-submit guard: an in-flight `useRef` on every money action. Idempotency ids (`client_request_id`,
  `request_id`) are minted by the form.

---

## 1. Payment logs (`payment-logs`)

**Routes:** `/payment-logs`, `/pod-shop/payment-logs` (the same page, scoped to one shop).
**Source:** `PG/payment-logs-page/` (14 files), plus `TraceLink`, `paymentTrace.ts` and `razorpay-dashboard.ts`.
**Size:** 14 Duncit components.

### Screen: payment log list

- [ ] Header with a title and subtitle per log. The main log and the shop log word them differently
  (`PG/payment-logs-page/logCopy.ts`, `PaymentLogsHeader.tsx`).
- [ ] **Export PDF** button in the header. It prints the current query (search, filters, sort) and downloads
  `payment-logs-YYYY-MM-DD.pdf` (`PG/payment-logs-page/usePaymentLogsPdf.ts`, query `paymentLogsPdfBase64(query, shop)`).
- [ ] KPI cards (`TotalsCards.tsx`, `TotalsStrip.tsx`): count, gross, fee, GST and discounts (Smart Incentive
  renamed). They cover SUCCESS payments only and come from a filter-wide server aggregate (`paymentTotals`), not a
  sum of one page. They follow the table's search and its single status filter.
- [ ] Polling: the table and the totals refresh every 30 seconds (`PaymentLogsPage.tsx`).
- [ ] Columns (`paymentColumns.tsx`, `cells.tsx`), each with its type and filter:
  - [ ] When: `created_at`, date filter.
  - [ ] Customer: name over email, text filter.
  - [ ] Description: text.
  - [ ] Source chip (`paymentSource.ts`): booking, shop cart, gift card or other. The shop log instead shows "cart"
    versus "add-on". The pet store's COD versus prepaid column is dropped.
  - [ ] Discount: hidden in the shop log.
  - [ ] Subtotal, Fee, GST, Round off: hidden by default.
  - [ ] Coins used and Coins earned: **dropped** (Duncit Coins).
  - [ ] Total. The shop log labels it "Cash paid".
  - [ ] Status: enum `PENDING`, `SUCCESS` (shown as Paid), `FAILED`, `REFUNDED`.
  - [ ] Refund state (`refundState.tsx`): REFUNDED, PART_REFUNDED, PROCESSING, PENDING or ATTENTION. It is worked
    out from `refund_status` (REQUESTED, PROCESSING, SUCCEEDED, FAILED, RECONCILIATION_REQUIRED, NOT_APPLICABLE)
    and `needs_refund`.
  - [ ] IDs: gateway payment, order and refund ids, the internal reference and the invoice number. Each one is a
    TraceLink.
  - [ ] Paid at, Gateway: hidden by default.
  - [ ] Actions.
- [ ] Table ids `finance-payments` and the shop variant. Default sort is `created_at desc`. The search also finds a
  row when a gateway id from the provider dashboard is pasted (`SRV/payment/payment.razorpaySearch.ts`).
- [ ] A row click opens `/payment-logs/:id`.
- [ ] Row action **Download invoice**: disabled when there is no `invoice_no`. Saves `invoice-<no>.pdf`
  (`paymentInvoicePdfBase64`).
- [ ] Row action **Refund**: only on `SUCCESS` rows. Opens `RefundDialog` (`RefundDialog.tsx`, `helpers.ts`) with
  "Refund ₹X to <name>?", the payment id, an optional reason and Confirm. Calls `refundPayment(id, reason)`.
- [ ] Empty, loading and error states.

### Server

- [ ] Refund rule (`SRV/payment/payment.service.ts` `refund`):
  - [ ] A single conditional write moves `SUCCESS` to `REFUNDED`.
  - [ ] Errors: `CONFLICT` "already refunded"; `BAD_REQUEST` "Only SUCCESS payments can be refunded".
  - [ ] Stamps `refund_reason`, `refunded_at` and `refunded_by`.
  - [ ] Amount owed = total − what was already returned.
  - [ ] Queues a gateway refund (outbox key `finance_refund:<id>`).
  - [ ] Emails the buyer (`mailRefund`).
- [ ] Gateway refund outbox (`SRV/payment/payment.gatewayRefund.ts`, `payment.gatewayRefund.model.ts`):
  - [ ] Status flow: QUEUED → SENDING (claim) → PROCESSING → SUCCEEDED or FAILED.
  - [ ] Retry with back-off of 2, 4, 8 … minutes, capped at one day, for up to 5 attempts. After that the refund
    becomes RECONCILIATION_REQUIRED.
  - [ ] A send claim is stale after 10 minutes.
  - [ ] The sweep polls a PROCESSING refund after 15 minutes. Batch size is 50.
  - [ ] Before sending, it adopts any refund already at the provider that carries the receipt `dr_<record>_n`.
  - [ ] A payment with no gateway money becomes NOT_APPLICABLE.
  - [ ] Every step is written to the payment's timeline.
  - [ ] Slack `announceRefundStuck` (`SRV/finance/finance.slack.ts`).
- [ ] Totals aggregate (`payment.service.ts` `totals`): forced to `SUCCESS` and AND-ed with the shop scope. Returns
  count, gross, fee, gst and the discount total.
- [ ] Logs PDF (`SRV/payment/payment.logsPdf.ts`, `payment.logsPdf.words.ts`):
  - [ ] Landscape, with the header repeated on every page and "Page x of y".
  - [ ] Totals cover the printed rows. A row cap is stated in words.
  - [ ] Shows the generated-at time and the filters used.
  - [ ] Business name, logo and contacts come from the Invoice Management settings.
- [ ] Invoice PDF (`SRV/payment/payment.invoice.ts`):
  - [ ] Bill-to comes from the billing snapshot, falling back to the buyer's identity. Both the contact email and a
    different billing email are printed.
  - [ ] Seats × discounted ticket price.
  - [ ] Each line gets a proportional share of the net subtotal; the last line absorbs the rounding.
  - [ ] A separate block for rented items.
  - [ ] Only the owner or an admin may download it.
- [ ] Reconciler job (`SRV/payment/payment.reconciler.ts`): runs every 2 minutes.
  - [ ] Adopts captures the client never verified, within a 24-hour window.
  - [ ] Re-runs failed side effects (receipt email, shipment) up to 6 passes, 5 minutes apart.
- [ ] Permissions (`payment.resolver.ts`, `payment.roles.ts`, `SRV/financeScope.ts`):
  - [ ] Read: `SUPER_ADMIN`, `CITY_ADMIN`, `FINANCE_MANAGER`, `ZONAL_ADMIN`, `FINANCE_USER`.
  - [ ] Write: `PAYMENT_WRITE_ROLES`, limited to the city scope.
  - [ ] dashapp: owner or admin writes, a member reads.

### MCP

- Duncit (generated one per GraphQL field, `MCP/catalog/naming.ts`, category `finance`): `finance_payments_table`,
  `finance_shop_payments_table`, `finance_payment_totals`, `finance_payments`, `finance_payment`,
  `finance_payment_invoice_pdf_base64`, `finance_payment_logs_pdf_base64`, `finance_refund_payment`. Refund-style
  tools need a confirm (`MCP/catalog/risk.ts`).
- [ ] dashapp has `list_records` and `get_record` for `payments`.
- [ ] dashapp needs a `finance_payment_totals` read (filter aggregate).
- [ ] dashapp needs a `finance_refund_payment` domain action (confirm + reason).
- [ ] dashapp needs `finance_payment_invoice_pdf` and `finance_payment_logs_pdf` (return a file link).
- [ ] dashapp needs `create_record` and `update_record` for `payments`. They are allowed today because the module
  is `writes: api`.

### dashapp today: shallow

`DA/portals/finance/portal.json` has the `payments` module (`writes: api`): reference, customer, method, gateway
ids, subtotal, fee, tax, roundOff, total, status (pending, success, failed, partially-refunded, refunded),
refundedAmount, attempts and error. It also has KPI `taken` and widgets `payments-by-status` and `payments-per-day`.

`DA/portals/finance/web/src/Payments.tsx` shows two `Queue` tables (success and partially-refunded, up to 100 rows)
with a Refund `FormDialog` (amount up to what is left, kind, mode, reason). That calls
`POST /o/{org}/finance/payments/{id}/refund` (`DA/portals/finance/server/src/routes.rs`), which writes a `refunds`
record with status `requested`.

Gaps:

- [ ] No full log over every status with typed filters, hidden columns and a column chooser.
- [ ] No filter-wide KPI strip, and no 30-second refresh.
- [ ] No refund-state column, no ids column with trace and gateway links, and no source or shop scoping.
- [ ] No invoice PDF and no logs PDF.
- [ ] No row click to a detail page.
- [ ] Refunds never move past `requested`: no gateway outbox and no refund email.

---

## 2. Payment detail: the payment audit page (`payment-detail`)

**Route:** `/payment-logs/:id`.
**Source:** `PG/payment-detail-page/` (22 of its 31 files; the refund area is group 3).
**Size:** 22 components.

### Screen

- [ ] Header (`PaymentDetailHeader.tsx`):
  - [ ] Back button, payment id and a status chip.
  - [ ] Line with invoice · gateway · paid at.
  - [ ] Labelled gateway ids as TraceLinks.
  - [ ] An error alert "Refund required" when `needs_refund`.
  - [ ] Warnings when `finalize_state` is FAILED or CORE_DONE, with `finalize_error`.
- [ ] **Retry all** (`RetryAllButton.tsx`):
  - [ ] Opens a confirm dialog. Its wording depends on whether the booking core is missing (re-run everything) or
    only side steps are owed.
  - [ ] Sends `retryable_step_keys`.
  - [ ] `useRetrySteps.ts` locks every Retry button while one runs and refetches on failure.
- [ ] Amount breakup card (`AmountBreakupCard.tsx`): original total → subtotal before GST → discounts and coupon →
  taxable value → GST → round off → total charged. The platform fee is a memo line. The "Duncit share" note is
  renamed to "platform share".
- [ ] Customer card (`CustomerCard.tsx`): name, email, phone, bill-to name, billing email and phone, GSTIN,
  address lines and the gateway reference.
- [ ] Coupon card (`CouponCard.tsx`): code, title, discount type and value, and the amount off. Warns when the
  coupon record has since been deleted (`still_exists` false).
- [ ] Rented items breakup (`RentalBreakupCard.tsx`): item, unit (slot or hour), rate, units, quantity, rent and
  deposit. Shown only when the payment carried rentals. dashapp already has a rentals area.
- [ ] Payment section (`PaymentSection.tsx`): artifacts table and steps timeline for the PAYMENT segment (money,
  invoice, receipt), plus `finalize_attempts`.
- [ ] Checkout tabs (`CheckoutTabs.tsx`, `checkout-segments.ts`):
  - [ ] One tab per thing bought: booking, products, gift card (dropped).
  - [ ] A tab shows an error icon when its segment has a missing artifact.
  - [ ] The default tab is the first one that applies.
  - [ ] The open tab is kept in the URL (`useTabParam`, `PKG/tabs`).
- [ ] Segment panel (`SegmentPanel.tsx`, `SectionBlock.tsx`): a domain block, an artifacts table and a steps
  timeline.
- [ ] Artifacts table (`ArtifactsTable.tsx`):
  - [ ] Label, state (Created, Not applicable or Missing), count and refs.
  - [ ] A Retry button on a row whose `retry_key` is set (`RetryButton.tsx`).
- [ ] Steps timeline (`StepsTimeline.tsx`): steps in run order. Each shows its status (PENDING, DONE, SKIPPED,
  FAILED) with an icon, plus detail, refs, time and a `can_retry` button.
- [ ] Products table (`ProductOrdersTable.tsx`): order number, fulfilment method and status, total, item count and
  AWB.
- [ ] Booking card (`PodBookingCard.tsx`): kept as a generic "booking" card (what was booked, when, seats or
  quantity, booking id, ticket code and status). The pod title and pod link are **dropped**.
- [ ] Coins card (`CoinsCard.tsx`) and gift card block (`GiftCardBlock.tsx`): **dropped** (Duncit-only).
- [ ] Loading, not-found and error states (`PaymentDetailPage.tsx`, `queries.ts` `PAYMENT_DETAIL` fragment).

### Server

- [ ] Detail read (`SRV/payment/payment.detail.service.ts`): payment, finalize state, attempts, finalized at,
  error, `needs_refund`, steps, artifacts (read back from the database), coupon, booking, product orders,
  `original_total`, `can_retry_finalize`, `retryable_step_keys` and the refunds (read lazily).
- [ ] Step catalogue (`SRV/payment/payment.steps.ts`):
  - [ ] Run order, labels and the segment of each step.
  - [ ] Core steps run in one transaction.
  - [ ] Only steps after the core can be re-run one by one.
  - [ ] The invoice PDF and the receipt email are one unit.
- [ ] `retryPaymentSteps(id, step_keys?)` (`payment.resolver.ts`, `SRV/payment/payment.finalize.ts`):
  - [ ] With no keys it re-runs everything still owed.
  - [ ] A booking core that never committed is re-run whole.
  - [ ] Every leg guards its own replay.
  - [ ] Awaited, and answers with the fresh detail.
  - [ ] Write roles and city scope apply.

### MCP

- Duncit: `finance_payment_detail`, `finance_retry_payment_steps`.
- [ ] dashapp needs a `finance_payment_detail` read (payment, steps, artifacts, refunds).
- [ ] dashapp needs a `finance_retry_payment_steps` action.

### dashapp today: missing

- [ ] No detail route: `PortalApp` only has `/o/:org/:section` (`DA/ui/src/PortalApp.tsx`).
- [ ] dashapp payments are recorded through the API intake, not a checkout pipeline. They need a "fulfilment steps"
  child list (step key, label, segment, status, detail, refs, at, can_retry). Steps are written by the portal that
  fulfils the purchase, through events.
- [ ] Payments have no billing snapshot, coupon or rental lines fields.

---

## 3. Payment refund area (`payment-refund-area`)

**Route:** the refund area on `/payment-logs/:id`.
**Source:** `PG/payment-detail-page/` `RefundSection.tsx`, `RefundAccordion.tsx`, `RefundEntryCard.tsx`,
`refundEntryLines.tsx`, `RefundEventList.tsx`, `refundLabels.ts`, `RefundToSourceDialog.tsx`,
`refundToSource.schema.ts`, `useRefundToSource.ts`.
**Size:** 9 components.

### Screen

- [ ] Summary chips: count and amount per state (owed, done, failed) (`RefundSection.tsx`).
- [ ] One accordion per refund kind (`RefundAccordion.tsx`):
  - [ ] Expanded unless the kind is completed.
  - [ ] Tinted yellow when owed and red when failed.
  - [ ] Kinds: payment refund, booking cancellation (was pod payment), shop order, failed payment, rental. The
    coin and pet-store kinds are **dropped**.
- [ ] Entry card (`RefundEntryCard.tsx`, `refundEntryLines.tsx`, `refundLabels.ts`) shows:
  - [ ] Reference, source (finance refund, cancellation, backout, rental, held, recorded, return, case) and the
    engine status label.
  - [ ] Amount, gateway refund ids and payment id.
  - [ ] Initiated by, reason, error and attempts.
  - [ ] Requested, processed and due ("held until") times.
- [ ] A **Refund** button only when `can_refund`.
- [ ] Activity list per kind, oldest first (`RefundEventList.tsx`).
- [ ] `RefundToSourceDialog`:
  - [ ] A warning that the money goes back only to the original payment.
  - [ ] A required note of 3 to 500 characters (`refundToSource.schema.ts`).
  - [ ] A `client_request_id` per press.
  - [ ] The page refreshes from the mutation's answer (`useRefundToSource.ts`).

### Server

- [ ] Sections (`SRV/payment/payment.refundSections.ts`, `payment.refundSections.service.ts`):
  - [ ] Builds sections from each engine's records: the gateway outbox, shop order and return refunds, the failed
    case, the coin ledger (dropped) and legacy stamps.
  - [ ] Section state is FAILED if any entry failed, else PENDING if any is owed, else COMPLETED.
  - [ ] `can_refund` is decided per kind and role. Held refunds have a `due_at`, are owed, and Finance does not
    hurry them.
- [ ] Refund-to-source action (`SRV/payment/payment.refundAction.ts`):
  - [ ] Reads eligibility from the database, never from the client, and checks the caller's role for the kind.
  - [ ] Writes one `REFUND_REQUESTED` event (who, which refund, the note) before sending. Repeat presses collapse.
  - [ ] Hands the refund to the engine that owns its kind.
  - [ ] Pet-store and coin refunds have no button.
- [ ] Refund record stamps (`SRV/payment/payment.refundRecord.ts`).

### MCP

- Duncit: `finance_refund_payment_to_source`.
- [ ] dashapp needs a `finance_refund_to_source` action (`payment`, `kind`, `entry`, `note`, `client_request_id`).
- [ ] dashapp can list refunds for one payment with `list_records` on `refunds` with `f.payment=` (exists).

### dashapp today: missing

- [ ] The `refunds` module (`writes: api`) has payment, kind, amount, mode, status (requested, processing,
  refunded, failed), gatewayRefundId, error and refundedAt.
- [ ] There is no per-payment grouped view, no events or timeline, no `can_refund` rule, no retry or send, no
  held or due refunds, and no reconciliation state.

---

## 4. Failed payments list (`failed-payments`)

**Route:** `/failed-payments`.
**Source:** `PG/failed-payments-page/` `FailedPaymentsPage.tsx`, `failedPaymentColumns.tsx`, `rowStyle.ts`,
`labels.ts`, `queries.ts`, `FailedPaymentRowActions.tsx`, `FailedPaymentDialogs.tsx`, `useFailedPaymentActions.ts`,
`RefundConfirmDialog.tsx`, `review-failed-payment/` (index, form, schema, types, `.cy` test), `index.ts`.
**Size:** 14 components.

### Screen

- [ ] A read-only alert for anyone without write access.
- [ ] Columns (`failedPaymentColumns.tsx`, `labels.ts`):
  - [ ] Created, User (name over phone or email) and Checkout source. The Pod column is **dropped**; use a generic
    "item" column instead.
  - [ ] Amount.
  - [ ] Gateway ids (payment, order, refund) and the internal reference, as TraceLinks.
  - [ ] Error: code over description. Attempts. Claims count.
  - [ ] Verification enum: PENDING, MATCHED, UNMATCHED, NOT_CAPTURED, ERROR.
  - [ ] Review enum: APPROVED, REJECTED.
  - [ ] Refund enum: NONE, PENDING, PROCESSED, FAILED, with the amount.
  - [ ] Resolution enum: OPEN, REFUNDED, NOT_REFUNDABLE, REJECTED, BOOKED.
  - [ ] Ticket. Updated (hidden). Actions.
- [ ] Row tint from `highlight`: GREEN means verified and refundable; YELLOW means it waits for review
  (`rowStyle.ts`).
- [ ] Row actions come from server flags (`FailedPaymentRowActions.tsx`): `can_refund` → Refund; `needs_review` →
  Review; `can_mark_not_refundable` → Not refundable.
- [ ] Refund confirm (`RefundConfirmDialog.tsx`):
  - [ ] Live preview `failedPaymentRefundPreview` shows whether it is refundable, the amount, the gateway payment
    id and the reason when it is not.
  - [ ] Confirm is disabled unless refundable.
  - [ ] Calls `initiateFailedPaymentRefund(caseId, clientRequestId)`.
- [ ] Review form (`review-failed-payment/review-failed-payment.form.tsx`, `.schema.ts`):
  - [ ] REVIEW mode: decision APPROVED or REJECTED, and a note up to 1000 characters (required to reject).
  - [ ] NOT_REFUNDABLE mode: a required note and an explainer that the bank reverses money the gateway never
    captured. Calls `markFailedPaymentNotRefundable`.
- [ ] Row click opens `/failed-payments/:id`. Server table with a stored layout and default sort by newest.

### Server

- [ ] Case model and table (`SRV/failedPayment/failedPaymentCase.model.ts`, `failedPaymentCase.service.ts`,
  `failedPayment.read.ts`, `failedPayment.types.ts`).
- [ ] Decisions (`failedPayment.decision.ts`):
  - [ ] Review approves (the case becomes refundable) or rejects (closes the case and its ticket with the note).
  - [ ] Not refundable applies only to NOT_CAPTURED cases.
  - [ ] Each is a single conditional write on an OPEN case with no refund under way. A repeated
    `client_request_id` answers with the case as it stands.
- [ ] Refund (`failedPayment.refund.ts`):
  - [ ] Eligible when the evidence is MATCHED or APPROVED, or when the buyer sent no evidence.
  - [ ] A conditional claim moves the refund status from empty or FAILED to PENDING.
  - [ ] Live gateway check: the payment belongs to this order, is captured, no booking used it, and something is
    left to refund.
  - [ ] Adopts an existing refund with receipt `fpc_<case>_n` before sending.
  - [ ] Amount = captured − already refunded, in paise.
  - [ ] A PENDING claim with no refund id is abandoned after a timeout.
- [ ] Refund preview (`failedPayment.refundPreview.ts`): read-only. Nothing is claimed or sent.
- [ ] Auto refund (`failedPayment.autoRefund.ts`):
  - [ ] Only when the finalizer set `needs_refund` (captured, nothing created).
  - [ ] Uses the same claim path.
  - [ ] Stops after `AUTO_REFUND_MAX_ATTEMPTS`.
- [ ] Refund poller job (`failedPayment.refundPoller.ts`): every few minutes it looks up PENDING refunds past the
  in-flight window by receipt.
- [ ] Refund outcome (`failedPayment.refundOutcome.ts`): runs exactly once whichever way the answer arrives
  (immediate reply, webhook or poller). It:
  - [ ] Stamps the refund logs entry.
  - [ ] Resolves the support ticket.
  - [ ] Notifies the buyer by email and WhatsApp.
  - [ ] Sends Slack `announceRefundRefused` on failure.
- [ ] Verification (`failedPayment.verify.ts`, `failedPayment.match.ts`, `failedPayment.ai.ts`):
  - [ ] An AI vision read of a screenshot (feature `finance.payment_evidence`).
  - [ ] The match rule: an id equals a payment on this order, the payment is captured, the amount matches (₹1 slack
    for a screenshot), and there is no booking → MATCHED.
  - [ ] Not captured → NOT_CAPTURED. Anything else → UNMATCHED.
  - [ ] PDFs always go to a person. A typed transaction id skips the AI.
  - [ ] Results are guarded by a run id so an older run cannot overwrite a newer one.
- [ ] Buyer intake:
  - [ ] `reportPaymentFailure` (`failedPayment.report.ts`): idempotent per `client_request_id`, with a cap on
    reports per payment.
  - [ ] `submitPaymentDeductionClaim` (`failedPayment.claim.ts`, `failedPayment.evidence.ts`): one support ticket
    per payment under a lock, 1 to 5 evidence files, a claim cap, and a closed case reopens.
- [ ] Support ticket sync (`failedPayment.ticket.ts`): best-effort SYSTEM message on refund, reject or bank
  reversal.
- [ ] Gateway webhook (`failedPayment.webhook.ts`, `failedPayment.webhookEvents.ts`, `razorpayWebhookEvent.model.ts`):
  - [ ] Events: `payment.failed`, `payment.captured`, `refund.processed`, `refund.failed`.
  - [ ] HMAC over the raw body. 503 without a secret, 400 on a bad signature.
  - [ ] Recorded and deduped by event id first, then always answers 200.
- [ ] Payment events timeline (`paymentEvent.model.ts`, `paymentEvent.service.ts`).
- [ ] Slack `announcePaymentClaim` and `announceBookingFailed` (`SRV/finance/finance.slack.ts`).
- [ ] Permissions (`failedPayment.resolver.ts`): writes for `FINANCE_MANAGER` and `SUPER_ADMIN`; reads for the
  finance roles; evidence links for Finance and Support.

### MCP

- Duncit: `finance_failed_payments_table`, `finance_failed_payment`, `finance_failed_payment_events`,
  `finance_failed_payment_refund_preview`, `finance_reverify_failed_payment`, `finance_review_failed_payment`
  (confirm), `finance_initiate_failed_payment_refund`, `finance_mark_failed_payment_not_refundable` (confirm) and
  `finance_summarize_failed_payment`. The buyer-side tools are `finance_report_payment_failure` and
  `finance_submit_payment_deduction_claim`. `failedPaymentEvidenceLink` is on the deny list (a private signed link,
  `MCP/catalog/denylist.ts`).
- [ ] dashapp has `list_records` and `get_record` for `failed-payments`. Writes answer 403 because the module is
  `writes: extension`.
- [ ] dashapp needs these tools:
  - [ ] `finance_review_failed_payment`
  - [ ] `finance_refund_failed_payment` (preview + send)
  - [ ] `finance_mark_failed_payment_not_refundable`
  - [ ] `finance_reverify_failed_payment`
  - [ ] `finance_failed_payment_events`

### dashapp today: shallow

`failed-payments` (`writes: extension`) has customer, payment ref, amount, error, attempts, verification
(pending, captured, not-captured, reversed-by-bank), mode, status (open, approved, rejected, refunded, closed),
decisionNote, decidedBy, decidedAt, refundReference, ticketNo and evidence (file).

`FailedPayments.tsx` shows open cases with Review (approve or reject with a note) and approved cases with Refund
(reference and reason). The routes are `failed-payments/{id}/review` and `/refund` in `routes.rs`.

Gaps:

- [ ] No verification against a gateway or AI, and no match rule.
- [ ] No row tint. No action flags computed by the server.
- [ ] No live refund preview. No not-refundable action limited to not-captured cases.
- [ ] No idempotent claim and no automatic refund. No refund status separate from the resolution.
- [ ] No claims list and no buyer intake API.
- [ ] No support-ticket link through an event to the `support` portal.
- [ ] Nothing reaches the provider: Refund only records a reference.

---

## 5. Failed payment case page (`failed-payment-case`)

**Route:** `/failed-payments/:id`.
**Source:** `PG/failed-payments-page/detail/` (13 files).
**Size:** 13 components.

### Screen

- [ ] Header (`detail/DetailHeader.tsx`):
  - [ ] Payment id, verification and resolution chips, and a user · amount line.
  - [ ] The same action buttons as the list (flag-driven).
  - [ ] **Re-verify** (`useReverify.ts`, `reverifyFailedPayment`).
  - [ ] Hints: green (verified), yellow (needs review), live check, not captured.
- [ ] AI summary card (`detail/AiSummaryCard.tsx`, `useAiSummary.ts`):
  - [ ] Shows the recommendation (REFUND, DO_NOT_REFUND, NEEDS_REVIEW), summary, reasons, generated at and by.
  - [ ] Marks the note stale when the case changed after it was written. Shows the error with a retry.
  - [ ] Ask again with `force`.
  - [ ] An "advice only" disclaimer.
- [ ] Relevant links (`detail/RelevantLinks.tsx`): trace, payment log, gateway payment, order and refund, and the
  customer profile. The pod finance link is **dropped**.
- [ ] Overview cards (`detail/OverviewCards.tsx`, `DetailCard.tsx`):
  - [ ] Payment.
  - [ ] User.
  - [ ] Error: code, description, reason, source, step, reported by and when.
  - [ ] Retry: attempts, whether retry was shown, sources and created at.
- [ ] Evidence card (`detail/EvidenceCard.tsx`, `useEvidenceLink.ts`):
  - [ ] Each claim shows its evidence type (SCREENSHOT, BANK_STATEMENT, TRANSACTION_ID), the transaction id,
    submitted at and its files.
  - [ ] A file opens through a short-lived signed link. Images preview inline; other files open in a dialog.
- [ ] Verification card (`detail/VerificationCard.tsx`): status, confidence %, matched fields, matched payment id,
  gateway status and amount (paise), checked at, extracted values (payment id, UTR, amount, date, status, payee)
  and notes.
- [ ] Outcome cards (`detail/OutcomeCards.tsx`): refund (status, amount, id, when), review (decision, note, by,
  at), resolution (state, note, by, at) and the ticket (number, status).
- [ ] Event timeline (`detail/EventTimeline.tsx`, `failedPaymentEvents`):
  - [ ] Each event shows its type, source (CLIENT, SERVER, WEBHOOK, FINANCE, SYSTEM), actor and details.
  - [ ] Ids in the details are TraceLinks.
  - [ ] Remounts when the case revision changes.
- [ ] Not-found and loading states (`detail/FailedPaymentDetailPage.tsx`).

### Server

- [ ] `failedPayment(id)` detail, including the refundable amount now (`SRV/failedPayment/failedPayment.read.ts`).
- [ ] AI summary (`failedPayment.aiSummary.ts`, `failedPayment.aiSummary.parse.ts`, `failedPaymentAiSummary.model.ts`):
  - [ ] Feature `finance.failed_payment_summary`. No personal data goes to the model.
  - [ ] The code overrules a refund suggestion that the gateway just refused.
  - [ ] Cached per case revision. Does not bump the case revision.
- [ ] Evidence link (`failedPayment.evidence.ts`): a signed, short-lived link to a private file.

### MCP

- Duncit: `finance_failed_payment`, `finance_failed_payment_events`, `finance_summarize_failed_payment`,
  `finance_reverify_failed_payment`.
- [ ] dashapp needs `get_record` (exists).
- [ ] dashapp needs a `finance_failed_payment_events` read.
- [ ] dashapp needs a `finance_summarize_failed_payment` action, going through the `ai` portal.

### dashapp today: missing

- [ ] No detail route.
- [ ] No claims, verification or AI fields.
- [ ] No event timeline.
- [ ] Evidence is a single file field with a plain download: no signed preview.

---

## 6. Payment trace (`payment-trace`)

**Route:** `/payment-trace?ref=`.
**Source:** `PG/payment-trace-page/` `PaymentTracePage.tsx`, `payment-trace-search/` (index, form, schema, types,
`.cy` test), `TraceResults.tsx`, `TraceSection.tsx`, `TracePaymentCard.tsx`, `traceEntries.tsx`, `queries.ts`,
`index.ts`, plus `FIN/lib/paymentTrace.ts`.
**Size:** 11 components.

### Screen

- [ ] Search form (`payment-trace-search.form.tsx`, `.schema.ts`): ref required, 1 to 100 characters, kept in the
  URL as `?ref=`, so a TraceLink opens straight into results.
- [ ] A "not found" alert when nothing anywhere carries the id.
- [ ] Payments: cards (`TracePaymentCard.tsx`) with `matched_on` chips (internal ref, invoice, document id,
  gateway payment, gateway order, gateway refund), source, status, finalize state, amount, user, ids and an "Open
  payment" link.
- [ ] Sections (`TraceSection.tsx`, `traceEntries.tsx`). Each shows a count, and "not in this log" when empty:
  - [ ] Steps (key, status, detail, at).
  - [ ] Events (type, source, actor, details).
  - [ ] Webhooks (event, ids, status, amount, outcome, error, received at).
  - [ ] Failed cases, with a link to the case.
  - [ ] Gateway refunds (source, status, amount, ids, reason, last error, processed at).
  - [ ] Shop orders (order number, channel, fulfilment, total, refund status).
- [ ] Food orders: **dropped** (Duncit venue food).

### Server

- [ ] `paymentTrace(ref)` (`SRV/paymentTrace/paymentTrace.service.ts`, `paymentTrace.match.ts`,
  `paymentTrace.schema.ts`): exact match only, across payments, steps, events, webhook deliveries, failed cases,
  gateway refunds and shop orders. One id can match several fields.

### MCP

- Duncit: `finance_payment_trace`.
- [ ] dashapp needs a `finance_payment_trace` read.

### dashapp today: missing

- [ ] No cross-module exact-id search over `payments.reference`, `gatewayOrderId`, `gatewayPaymentId`,
  `refunds.gatewayRefundId`, `failed-payments.payment`, `invoices.number` and `transfers.utr`.

---

## 7. Payment releases (`payment-release`)

**Routes:** `/payment-release`, `/payment-release/:requestId`.
**Source:** `PG/payment-release-page/` `PaymentReleasePage.tsx`, `PaymentReleaseTable.tsx`,
`ReleaseStatusChip.tsx`, `queries.ts`, `detail/` (`PaymentReleaseDetailPage.tsx`, `FundingShortfallAlert.tsx`,
`ReleasePayoutList.tsx`, `ReleaseMediaGallery.tsx`, `AgreedTermsLine.tsx`, `release-terms.ts`,
`usePodPaymentRelease.ts`), `payment-release-review/` (form, types, `ReleaseBreakdownLines.tsx`, index, `.cy`),
`shortfall-funding/` (form, schema, types, `FundingNoteField.tsx`, index, `.cy`).
**Size:** 20 components (plus 2 `.cy` tests).

### Screen: request list

- [ ] One row per release request (a batch of payouts asked for together) (`PaymentReleaseTable.tsx`). Columns:
  - [ ] Request title, linked. The pod title becomes the source title.
  - [ ] Kinds chips (enum).
  - [ ] Total requested.
  - [ ] Proof ("Bill · Media: n").
  - [ ] Status PENDING, APPROVED or REJECTED (`ReleaseStatusChip.tsx`).
  - [ ] Requested at (hidden).
  - [ ] A Review action.
- [ ] Table id `finance-pod-payment-releases`, default sort `requested_at desc`. Search matches any payout on the
  request.

### Screen: request page

- [ ] Header:
  - [ ] Title, status, and a total requested · requested at line.
  - [ ] **Approve all** when pending payouts exist. It opens a confirm, or the shortfall funding form when the
    pending shortfall is above 0 (note of 10 to 2000 characters, `shortfall-funding.schema.ts`).
- [ ] Funding shortfall alert: payouts exceed what the source collected (`FundingShortfallAlert.tsx`).
- [ ] Payout list (`ReleasePayoutList.tsx`):
  - [ ] Kind chip, status, beneficiary name and email, release id.
  - [ ] The funding note on record.
  - [ ] Amount requested and approved amount.
  - [ ] Review on pending payouts.
- [ ] Agreed terms line (`AgreedTermsLine.tsx`, `release-terms.ts`): the payee's agreed pricing model and rate,
  and whether tax or commission sat inside the price. Kept generic as "agreed rate with the payee".
- [ ] Evidence media gallery: an image and video grid (`ReleaseMediaGallery.tsx`). Notes.
- [ ] **Dropped:** the venue bill section and attendance terms, the settlement split (`EarningsSplitView`), and
  the coins and Smart Incentive notes.

### Review form

`payment-release-review.form.tsx`:

- [ ] Status APPROVED or REJECTED.
- [ ] `approval_type` FULL or PARTIAL. FULL resets the amount; the choice is disabled when rejecting.
- [ ] `approved_amount` between 0 and the requested amount, enabled only for PARTIAL.
- [ ] Reason up to 1000 characters, required for partial or reject.
- [ ] A shortfall funding note when approving with a shortfall (`FundingNoteField.tsx`).
- [ ] Breakdown waterfall (`ReleaseBreakdownLines.tsx`): collected, −tax, −platform fee, pool, party share,
  commission, payout, revenue. The attendance line is dropped. An older v1 layout exists too.

### Server

- [ ] Grouping (`SRV/finance/paymentReleaseGroup.service.ts`):
  - [ ] Releases group by `batch_id`; older ones group by their source.
  - [ ] Status roll-up: PENDING if any payout is pending; APPROVED once one was paid; REJECTED only when all were
    rejected.
  - [ ] The roll-up runs before paging. Kinds are sorted.
- [ ] Review (`SRV/finance/paymentRelease.service.ts`):
  - [ ] Validation rules as in the form.
  - [ ] `shortfallFundingNote`: required when the shortfall is above 0, with a minimum length, and fails with the
    `funding_shortfall` amount.
  - [ ] `approveGroup` approves every pending payout with one note. All payouts of a batch carry the same frozen
    shortfall.
- [ ] Release schema (`SRV/finance/paymentRelease.model.ts`): kind, status, amounts, bill URL, evidence media,
  notes, reviewer, approval type, approved amount, reason, funding note and breakdown.
- [ ] Payee's own view (`myHostPayouts`, `myVenuePayouts`): generic as "my payouts" for a payee portal.
- [ ] Slack `announcePaymentReleases` (`SRV/finance/finance.slack.ts`).
- [ ] Payout timing follows the payout cycle (group 17).

### MCP

- Duncit: `finance_pod_payment_releases_table`, `finance_pod_payment_release`, `finance_approve_pod_payment_release`,
  `finance_review_payment_release_request`, `finance_payment_release_requests_table`,
  `finance_payment_release_requests`, `finance_create_payment_release_request`.
- [ ] dashapp needs a `finance_release_requests` read (grouped).
- [ ] dashapp needs a `finance_review_release` action.
- [ ] dashapp needs a `finance_approve_release_request` action (with funding note).
- [ ] dashapp needs a `finance_create_release` action (intake already exists as `POST new/payouts`).

### dashapp today: shallow

`payouts` (`writes: extension`, "Payment releases") is a flat list of single payouts with collected,
amountRequested, approvalType, approvedAmount, status (pending, approved, rejected, paid, failed),
approvalReason, fundingShortfall, fundingNote, evidence (file) and paidAt. `Payouts.tsx` offers Review on pending
payouts (full, partial or reject, with reason, shortfall alert and funding note) and Paid or Failed on approved
ones. Routes are `payouts/{id}/review` and `/paid`.

Gaps:

- [ ] No request (batch) level: no batch id, no grouped list with kinds, total and proof count, no request page and
  no Approve all.
- [ ] No media gallery: a single file only.
- [ ] No breakdown lines and no agreed terms.
- [ ] Reason length and required rules are not checked against the Duncit limits.
- [ ] No notice to the payee.

---

## 8. Customer cancellation refunds (`cancellation-refunds`)

This is Duncit's Backout flow, made generic.

**Routes:** `/backout-refunds`, `/backout-refunds/:id`.
**Source:** `PG/backout-refund-page/` `BackoutRefundPage.tsx`, `BackoutRefundTable/` (`BackoutRefundTable.tsx`,
`cells.tsx`, index), `BackoutRefundDetailPage.tsx`, `BackoutRefundInfoCards.tsx`, `BackoutTimeline.tsx`,
`RefundBreakupDialog.tsx`, `RefundPartAccordion.tsx`, `refundParts.ts`, `queries.ts`, `index.tsx`.
**Size:** 12 components.

### Screen: list

- [ ] Columns:
  - [ ] Request number.
  - [ ] Member (customer).
  - [ ] Status enum: IN_PROCESS, CANCELLED, SPOT_FILLED (shown as "Resold").
  - [ ] Backed out (date).
  - [ ] Amount.
  - [ ] Refund status: NONE, PENDING, PROCESSED, NOT_ELIGIBLE.
  - [ ] Joined (hidden).
  - [ ] Actions (Refund).
  - [ ] **Dropped:** the Pod column (use a generic "booking" column instead) and "Coins back".
- [ ] Refund is offered when the status is SPOT_FILLED, a payment exists and no refund was processed yet.

### Screen: detail

- [ ] Info cards (`BackoutRefundInfoCards.tsx`): member, replacement customer, attempts used out of the maximum,
  seats released, payment and refund.
- [ ] Timeline of the request's events (`BackoutTimeline.tsx`).
- [ ] Refund breakup dialog (`RefundBreakupDialog.tsx`, `RefundPartAccordion.tsx`, `refundParts.ts`):
  - [ ] Deduction %.
  - [ ] Refund payable = amount − amount × pct.
  - [ ] Parts processed separately: CASH is kept; COINS and EARN_REVOKE are **dropped**.
  - [ ] `processBackoutRefund(id, part)`.

### Server

- [ ] `backoutRefundRequestsTable`, `backoutRefundRequest`, `processBackoutRefund(id, part?)`
  (`POD/podMember.schema.ts`, `podMember.service.ts`, `podMember.resolver.ts`). Without a part, every outstanding
  part is processed in order.
- [ ] Attempts per customer are limited (`backout_attempts_max`). A global deduction % applies. A partial
  cancellation is priced per seat.
- [ ] The cash refund goes through the gateway outbox with key `backout:<request>`
  (`SRV/payment/payment.gatewayRefund.ts`).
- [ ] Slack `announceBackoutRefundDue` (`SRV/finance/finance.slack.ts`).

### MCP

- Duncit: `pods_backout_refund_requests_table`, `pods_backout_refund_request`, `pods_process_backout_refund`.
- [ ] dashapp needs `list_records` and `get_record` on a new `cancellation-requests` module.
- [ ] dashapp needs a `finance_process_cancellation_refund` action.

### dashapp today: missing

- [ ] `refunds.kind` has `cancellation` and settings has `cancellationDeductionPct`. Alert `cancellation-refund-due`
  exists in `DA/portals/finance/server/src/alerts.rs`.
- [ ] There is no cancellation request entity with a lifecycle and resale state, no list or detail screens, no
  part-wise processing and no timeline.

---

## 9. Cancellations (`cancellations`)

**Route:** `/cancellations`. The `/cancellations/host` and `/cancellations/venue` routes are excluded; see the
excluded routes list.
**Source:** `PG/cancellations-page/` `CancellationsDashboardPage.tsx`, `CancellationsTable.tsx`,
`CancellationDetailDialog.tsx`, `HostCancelPage.tsx`, `VenueCancelPage.tsx`, `queries.ts`, `index.ts`.
**Size:** 7 components.

### Screen

- [ ] KPI grid (`DuncitDashboard`, `PKG/dashboard`): total cancelled, cancelled by organiser, by location, by admin
  and by system (the club-admin count is dropped), total refund amount and refunded payment count.
- [ ] Table (`CancellationsTable.tsx`):
  - [ ] Title and organisers.
  - [ ] Cancelled-by enum: HOST, VENUE, ADMIN, CLUB_ADMIN, SYSTEM → organiser, location, admin, system.
  - [ ] Actor, reason, cancelled at.
  - [ ] Attendees.
  - [ ] Attendee refunds: refunded and unrefunded totals and counts.
  - [ ] Location, and the location's booked money.
- [ ] Detail dialog (`CancellationDetailDialog.tsx`): the cancellation, attendee refunds with an "unrefunded money"
  warning, and the location.

### Server

- [ ] `podCancellations(kind)` and `podCancellationStats` (`SRV/finance/podCancellation.service.ts`,
  `SRV/finance/finance.schema.ts`). Refunded money uses the same rule as the refund logs (`REFUNDED_MONEY_EXPR`,
  `SRV/payment/payment.refund.service.ts`).

### MCP

- Duncit: `finance_pod_cancellations`, `finance_pod_cancellation_stats`.
- [ ] dashapp needs a `finance_cancellations` read (with a `cancelledBy` filter).
- [ ] dashapp needs a `finance_cancellation_stats` read.

### dashapp today: missing

- [ ] No cancelled-booking record. It would arrive by event from the portal that sells bookings.
- [ ] No stats or table.

---

## 10. Shop order refunds (`shop-order-refunds`)

**Route:** `/pod-shop/order-refunds`.
**Source:** `PG/order-refunds-page/` `OrderRefundsPage.tsx`, `orderRefundColumns.tsx`, `queries.ts`, `index.ts`.
**Size:** 4 components.

### Screen

- [ ] Summary strip: count, cash total and manual payout total. The coins total is dropped.
- [ ] Columns (`orderRefundColumns.tsx`):
  - [ ] Refunded at.
  - [ ] Ref: order or return number.
  - [ ] Kind: CANCELLATION or RETURN.
  - [ ] Customer.
  - [ ] Payment ref (TraceLink).
  - [ ] Order total.
  - [ ] Cash, with the gateway refund id.
  - [ ] Refund value.
  - [ ] Mode: gateway only. The coin modes are dropped.
  - [ ] Status: PENDING, PROCESSED, RECORDED or FAILED, plus a Manual payout chip with an error tooltip.
  - [ ] Manual payout (hidden boolean).
  - [ ] Initiated by.
  - [ ] Error (hidden).
  - [ ] **Dropped:** the Coins column.
- [ ] A row click opens the payment. Read-only. Polls every 30 seconds. An info alert says where the money goes.

### Server

- [ ] `shopOrderRefundsTable(shop, query)` with a filter-wide summary (`SRV/payment/payment.orderRefund.service.ts`).
  `manual_payout` is true when the gateway refused the refund.

### MCP

- Duncit: `finance_shop_order_refunds_table`.
- [ ] dashapp needs a `finance_order_refunds` read (with summary).

### dashapp today: missing

- [ ] `refunds.kind=order` exists, but there is no order-level ledger (order or return number, kind), no summary,
  and no manual-payout flag.

---

## 11. Refund logs (`refund-logs`)

**Route:** `/user-refund-logs`.
**Source:** `PG/user-refund-logs-page/` `UserRefundLogsPage.tsx`, `UserRefundsTable.tsx`, `refundStatusColumn.tsx`,
`queries.ts`, `index.ts`.
**Size:** 5 components.

### Screen

- [ ] Columns:
  - [ ] Refunded at.
  - [ ] When (payment created).
  - [ ] Customer.
  - [ ] Description.
  - [ ] Subtotal, Fee, GST, Total.
  - [ ] Refund amount.
  - [ ] Kind: a Full or Partial chip with a tooltip.
  - [ ] Reason.
  - [ ] Status enum: REFUNDED or SUCCESS. SUCCESS means a partial refund.
  - [ ] Gateway refund status (`refundStatusColumn.tsx`).
  - [ ] IDs (TraceLinks).
  - [ ] Initiated by (hidden; defaults to "console").
  - [ ] Gateway (hidden).
  - [ ] Paid at (hidden).
- [ ] Read-only. A row click opens the payment. Polls every 30 seconds. Default sort is `refunded_at desc`.

### Server

- [ ] `userRefundsTable` (`SRV/payment/payment.refund.service.ts`):
  - [ ] A refund is any payment stamped `refunded_at` by one of the four flows (admin refund, cancellation, held
    release, resale backout). A held refund is not one yet.
  - [ ] `refund_amount` is the running refunded total, falling back to the payment total.
  - [ ] `partial` means the status is still SUCCESS.
  - [ ] Gateway ids pasted into the search find the row.

### MCP

- Duncit: `finance_user_refunds_table`.
- [ ] dashapp has `list_records` on `refunds`.
- [ ] dashapp needs a filter for `refundedAt` ranges.

### dashapp today: shallow

`refunds` is shown as a generic `ModuleSection` (`portal.json` section `refunds`).

Gaps:

- [ ] No full or partial kind.
- [ ] No gateway refund status lifecycle: nothing advances `requested`.
- [ ] No ids column with trace links. No initiated-by default.
- [ ] No date range filter, no polling, and no link to the payment.

---

## 12. Withdrawals queue and payee drill-down (`withdrawals`)

**Routes:** `/withdrawals`, `/withdrawals/:podId`. The level-2 page is grouped by **payee** instead of pod.
**Source:** `PG/withdrawals-page/` `WithdrawalsPage.tsx`, `PodWithdrawalsTable.tsx`, `RoleFilter.tsx`,
`PodWithdrawalDetailPage.tsx`, `WithdrawalsTable.tsx`, `withdrawal-columns.tsx`, `withdrawal-cells.tsx`,
`WithdrawalReviewDialogs.tsx`, `WithdrawalDecisionDialog.tsx`, `WithdrawalDecisionFields.tsx`,
`WithdrawalReviewDetails.tsx`, `withdrawal-decision.schema.ts`, `queries.ts`, `roles.ts`, `status-options.ts`,
`row-action.ts`, `account-details.ts`, `index.tsx`.
**Size:** 18 components.

### Screen: level 1, grouped list

- [ ] Columns (`PodWithdrawalsTable.tsx`):
  - [ ] Group title. Duncit groups by pod; dashapp groups by payee or by source.
  - [ ] Requested from: payee-type chips, not sortable or filterable.
  - [ ] Status: PENDING or APPROVED. A group is settled only once every payee in it is paid.
- [ ] A page-level payee-type filter (`RoleFilter.tsx`) drives `externalFilters`. The server applies it before
  grouping.
- [ ] An empty text that names the role (`emptyTextFor`). Default sort `last_requested_at desc`. A row click opens
  level 2.

### Screen: level 2

`PodWithdrawalDetailPage.tsx`:

- [ ] Back button, title, status chip, and a subtitle listing the requesting payee types.
- [ ] Table id `finance-withdrawals-pod`. Re-reads the list and the header after any change.
- [ ] Columns (`withdrawal-columns.tsx`, `withdrawal-cells.tsx`):
  - [ ] Withdrawer: name over email.
  - [ ] Method chip: UPI, IMPS or NEFT.
  - [ ] Role chip (payee type).
  - [ ] Scheduled (date, from the payout cycle).
  - [ ] Amount: the approved amount once decided. A caption gives the originally requested amount after a partial
    approval, or "this source's share" when a request spans several.
  - [ ] Account details: the UPI handle, or the masked account `••••1234` · IFSC with the holder underneath
    (`account-details.ts`). Not sortable or filterable.
  - [ ] Decision: PENDING, APPROVED, PARTIALLY_APPROVED, REJECTED, with the reason underneath.
  - [ ] Payment: PROCESSING, PAID, FAILED, with the failure reason underneath. Decision and payment stay separate
    columns (`status-options.ts`).
  - [ ] Payout id and UTR.
  - [ ] Requested (hidden).
  - [ ] Actions.
- [ ] Row action rule (`row-action.ts`):
  - [ ] PENDING decision → Accept.
  - [ ] Payout FAILED → Retry payout, plus Reject.
  - [ ] PROCESSING with a payout id → Refresh status.
  - [ ] PROCESSING without one → Retry.
- [ ] Decision dialog (`WithdrawalDecisionDialog.tsx`, `WithdrawalReviewDetails.tsx`):
  - [ ] Reads `withdrawalReview` fresh (network-only): withdrawer and email, role, requested amount, wallet
    balance, method, requested at.
  - [ ] A "pay to" box with the **unmasked** destination and a verified or unverified chip plus the verified
    account's label.
  - [ ] A "payouts not configured" warning.
- [ ] Decision fields (`WithdrawalDecisionFields.tsx`, `withdrawal-decision.schema.ts`):
  - [ ] Radio Accept, Partially approve or Reject. Approving is disabled when payouts cannot run.
  - [ ] PARTIAL needs an amount of at least 1, below the request, with at most 2 decimals.
  - [ ] Reason of 3 to 500 characters for partial and reject.
  - [ ] An "acknowledge unverified account" checkbox, required when paying an unverified account.
  - [ ] Forced to Reject when the request can no longer be paid.
  - [ ] The confirm button is red for Reject.
  - [ ] Toasts per outcome.
- [ ] Manual **Mark paid** was removed on purpose: PAID comes only from the provider (`WithdrawalReviewDialogs.tsx`).

### Server

- [ ] Request (payee side, `SRV/wallet/wallet.service.ts`):
  - [ ] The balance must reach the role's minimum.
  - [ ] In one transaction: debit the wallet, write the withdrawal with frozen source allocations, and write a
    DEBIT ledger row.
  - [ ] `scheduled_for` = `nextPayoutDate(mode, day, time)`.
  - [ ] Slack `announceWithdrawalRequested`.
- [ ] Grouping (`SRV/wallet/withdrawalPods.service.ts`, `SRV/wallet/withdrawal-allocation.ts`): the
  `requested_from` filter is applied before grouping.
- [ ] Decision (`SRV/payout/withdrawal.decision.ts`):
  - [ ] REJECT returns everything to the wallet. PARTIAL returns the difference and pays the rest. APPROVE pays all.
  - [ ] In one transaction: decision, refund, ledger row, audit row, and the payout claim (PROCESSING under a fresh
    idempotency key). The provider call comes after commit.
  - [ ] `canDecide`: only while PENDING, or a REJECT after a FAILED payout.
  - [ ] Notice to the payee.
- [ ] Retry (`SRV/payout/withdrawal.retry.ts`):
  - [ ] FAILED → a new attempt under a new key.
  - [ ] PROCESSING with no id → resend under the same key.
  - [ ] PROCESSING with an id → refresh from the provider.
  - [ ] PAID is refused.
  - [ ] A compare-and-set on the attempt number.
- [ ] Payout engine:
  - [ ] Dispatch (`payout.dispatch.ts`): "definitely not sent" vs "unknown". 4xx → FAILED; timeout or 5xx → stays
    PROCESSING.
  - [ ] Run (`payout.run.ts`): shared by withdrawals, send money and payroll.
  - [ ] Settle (`payout.settle.ts`): the only place a payout becomes PAID or FAILED, as a conditional write; the
    winner writes the audit row and sends the notice.
  - [ ] Webhook (`payout.webhook.ts`): `payout.processed`, `failed`, `rejected`, `reversed`, with HMAC. A reversal
    after PAID raises Slack `announcePayoutReversed`.
  - [ ] Refresh (`payout.refresh.ts`).
  - [ ] Provider (`razorpayX.gateway.ts`): contact, fund account, payout. "Configured" needs the keys and the
    source account number.
- [ ] Verified accounts (`SRV/payout/payout.accounts.ts`): from approved partner records or a ₹1 bank-check
  verification. Typing an account into a request never verifies it.
- [ ] Legacy rows (`withdrawal.state.ts`, `withdrawal.legacy.ts`): rows written before approvals existed keep reading
  correctly (`display_status`).
- [ ] Notices (`SRV/payout/payout.notify.ts`): WhatsApp and email pairs from Communications templates for
  `WITHDRAWAL_APPROVED`, `WITHDRAWAL_PARTIALLY_APPROVED`, `WITHDRAWAL_REJECTED` and `WITHDRAWAL_PAID`. Sending never
  throws.
- [ ] Slack `announceWithdrawalFailed` (`SRV/finance/finance.slack.ts`).

### MCP

- Duncit: `finance_withdrawal_requests`, `finance_withdrawal_requests_table`, `finance_pod_withdrawal_groups_table`,
  `finance_pod_withdrawal_summary`, `finance_pod_withdrawals_table`, `finance_withdrawal_review`,
  `finance_decide_withdrawal` (confirm), `finance_retry_withdrawal_payout`, `finance_review_withdrawal` (deprecated,
  confirm), `finance_request_withdrawal` (payee side).
- [ ] dashapp needs a `finance_withdrawal_review` read.
- [ ] dashapp needs a `finance_decide_withdrawal` action (confirm + reason).
- [ ] dashapp needs a `finance_retry_withdrawal_payout` action.
- [ ] dashapp needs a `finance_withdrawal_groups` read.
- [ ] dashapp's generic `list_records` and `get_record` on `withdrawals` exist.

### dashapp today: shallow

`withdrawals` (`writes: extension`) has payee, payeeType, amountRequested, approvedAmount, method, account
details, accountVerified, status (one combined status: pending, approved, partially-approved, rejected,
processing, paid, failed), decision fields, acknowledgedUnverified, utr, failureReason and log (JSON text).

`Withdrawals.tsx` offers Decide (approve, partial or reject, reason, acknowledge unverified), Settle (processing,
paid with UTR, failed with reason), a log dialog, and minimum settings. Routes `withdrawals/{id}/decide` (checks
the minimum per payee type) and `/settle`. `GET accounts` lists verified accounts, masked, taken from earlier
withdrawals.

Gaps:

- [ ] No grouped level 1.
- [ ] Decision and payment are not separate fields.
- [ ] No review panel data (wallet balance, payouts configured, verified account label).
- [ ] No retry or refresh.
- [ ] "Paid" is set by hand. Keep this only while no provider is connected, and label it.
- [ ] No payee wallet or ledger: no debit at request time and no return of money on reject or partial.
- [ ] No `scheduled_for`.
- [ ] No notices to the payee.
- [ ] Verified accounts come only from past withdrawals.

---

## 13. Withdrawal logs: money-out audit trail (`withdrawal-logs`)

**Route:** `/withdrawals/logs`.
**Source:** `PG/withdrawals-page/WithdrawalLogsPage.tsx` (with `auditActionOptions` in `status-options.ts`).
**Size:** 1 component.

### Screen

- [ ] Columns:
  - [ ] When.
  - [ ] Withdrawer.
  - [ ] Requested amount.
  - [ ] Approved amount: sortable, not filterable.
  - [ ] Action enum: APPROVED, PARTIALLY_APPROVED, REJECTED, PAYOUT_SENT, PAYOUT_RETRIED, PAYOUT_PAID,
    PAYOUT_FAILED, MARKED_PAID_MANUALLY, TRANSFER_CREATED.
  - [ ] Reason.
  - [ ] By: name (role).
  - [ ] Payment status: PROCESSING, PAID, FAILED, REJECTED.
  - [ ] Payout id.
  - [ ] UTR.
  - [ ] Withdrawal id (hidden).
- [ ] Read-only by construction. Table id `finance-withdrawal-logs`, default sort `created_at desc`, with search.

### Server

- [ ] `payoutAuditTable(kind: WITHDRAWAL | SEND_MONEY | PAYROLL)` (`SRV/payout/payout.audit.ts`, `payout.queries.ts`):
  - [ ] Append-only: the model refuses updates and deletes.
  - [ ] A `dedupe_key` per logical event.
  - [ ] The actor's name and most specific finance role are stored with each row.

### MCP

- Duncit: `finance_payout_audit_table`.
- [ ] dashapp needs a `finance_payout_audit` read (`kind`, paged).

### dashapp today: missing

- [ ] Only a JSON `log` text on each withdrawal, shown in a dialog.
- [ ] No append-only audit collection, no cross-record log page, and no send-money audit.

---

## 14. Withdrawal settings: minimums per payee type (`withdrawal-settings`)

**Route:** `/withdrawals/settings`.
**Source:** `PG/withdrawals-page/WithdrawalSettingsPage.tsx`, `MinimumAmountField.tsx`,
`withdrawal-minimums.schema.ts`.
**Size:** 3 components.

### Screen

- [ ] One card per payee type: label, a hint saying what the floor gates, the amount field with the currency symbol
  from settings, and its own Save button. Save is enabled only when that field changed.
- [ ] Validation:
  - [ ] Whole rupees only (digits).
  - [ ] Required.
  - [ ] At most 1,000,000.
  - [ ] Default 1000.
- [ ] An info alert: the floor is read when a withdrawal is raised and never re-gates a pending one.

### Server

- [ ] `withdrawalMinimums` and `updateWithdrawalMinimums` (`SRV/wallet/wallet.schema.ts`, `wallet.service.ts`).
  Every input field is optional, so one save writes one role.

### MCP

- Duncit: `finance_withdrawal_minimums`, `finance_update_withdrawal_minimums` (confirm, `MCP/catalog/risk.ts`).
- [ ] dashapp needs a `finance_settings` read and update action.

### dashapp today: shallow

`Withdrawals.tsx` has a "Minimum withdrawal" `SettingsForm` with `minWithdrawalPartner`, `minWithdrawalSupplier`,
`minWithdrawalAffiliate` and `minWithdrawalContractor`.

Gaps:

- [ ] Fields are not saved separately per payee type.
- [ ] No hints and no whole-rupee or ceiling checks.
- [ ] The minimum is checked at **decision** time in `routes.rs`, which re-gates pending requests. Duncit checks it
  at **request** time.

---

## 15. Send money (`send-money`)

**Route:** `/send-money`.
**Source:** `PG/send-money-page/` `SendMoneyPage.tsx`, `useSendMoneyForm.ts`, `RecipientPicker.tsx`,
`RecipientCard.tsx`, `CustomAccountFields.tsx`, `SendMoneyFields.tsx`, `SendMoneyConfirmDialog.tsx`,
`send-money.schema.ts`, `categories.ts`, `queries.ts`, `index.ts`.
**Size:** 11 components.

### Screen

- [ ] A "payouts not configured" warning (`sendMoneyOptions.payouts_configured`).
- [ ] Recipient picker (`RecipientPicker.tsx`): a server-side Autocomplete over people by name, email or phone.
  - [ ] A search is sent only from 2 characters, after a 300 ms debounce, with up to 20 results.
  - [ ] The chosen person stays selectable while a newer search loads.
- [ ] Recipient card (`RecipientCard.tsx`):
  - [ ] Name, email and phone.
  - [ ] Verified accounts as radios: masked line plus holder and label.
  - [ ] An "info: no verified account" note.
  - [ ] "Type another account" is always the last option.
  - [ ] A single verified account is selected automatically.
- [ ] Custom account (`CustomAccountFields.tsx`):
  - [ ] A warning.
  - [ ] Method UPI, IMPS or NEFT.
  - [ ] UPI ID checked against `UPI_ID` (`PKG/regex`).
  - [ ] Or: holder (up to 120 characters), account number typed twice and matched (`BANK_ACCOUNT_NUMBER`), and IFSC
    (`IFSC`, upper-cased).
  - [ ] A required "I checked these details" acknowledgement.
- [ ] Payment fields (`SendMoneyFields.tsx`, `send-money.schema.ts`):
  - [ ] Amount: at least 1, at most 2 decimals, with the currency adornment.
  - [ ] Category: SALARY, REFUND, REIMBURSEMENT, ADJUSTMENT or OTHER. The list comes from the server.
  - [ ] IMPS or NEFT, only for a verified bank account.
  - [ ] Reason: 3 to 300 characters.
  - [ ] Notes: up to 1000.
  - [ ] Supporting reference: up to 120.
  - [ ] Supporting URL: a valid URL or empty.
- [ ] Changing the recipient clears the account and the typed fields (`useSendMoneyForm.ts`).
- [ ] Confirm dialog (`SendMoneyConfirmDialog.tsx`) repeats back the recipient (name and email), the full
  destination (method · holder · account · IFSC, or UPI), a warning for a custom account, the amount, category and
  reason. Send.
- [ ] `request_id` is minted once per intended transfer. It is kept after a failure and renewed only after success.
  An in-flight ref blocks double clicks. The form resets after success.

### Server

- [ ] `sendMoney` (`SRV/payout/sendMoney.service.ts`):
  - [ ] Field validation (`validateSendMoney`): request id format `[A-Za-z0-9_-]{8,64}`; either an account id or a
    custom account, not both; an acknowledgement for a custom account; amount of at least 1; known category;
    reason length.
  - [ ] Re-reads the verified account on the server.
  - [ ] A repeated request id returns the existing transfer.
  - [ ] Maps the category to the provider payout `purpose`.
  - [ ] Writes a `TRANSFER_CREATED` audit row.
  - [ ] Runs the payout through `payout.run.ts`.
  - [ ] Account source is HOST, VENUE, ECOMM_BRAND, USER or CUSTOM → in dashapp, the partner record kind or CUSTOM.
- [ ] Recipient search and profile (`sendMoneyRecipients`, `sendMoneyRecipient`), and options (`sendMoneyOptions`)
  (`SRV/payout/payout.queries.ts`, `payout.resolver.ts`).
- [ ] Notice `SEND_MONEY_PAID` (`payout.notify.ts`). Slack `announceTransferFailed`.
- [ ] Permissions: reads for `FINANCE_READ`; writes for `FINANCE_RW` (`SRV/payout/payout.resolver.ts`).

### MCP

- Duncit: `finance_send_money_recipients`, `finance_send_money_recipient`, `finance_send_money_options`,
  `finance_send_money` (confirm).
- [ ] dashapp needs a `finance_send_money` action (confirm + reason, `request_id`).
- [ ] dashapp needs a `finance_send_money_recipients` read.

### dashapp today: shallow

`transfers` (`writes: extension`) has recipient, category, amount, method, account details, customAccount, reason,
notes, supporting ref and url, status (queued, processing, paid, failed, reversed), utr, failureReason, initiatedBy
and requestId.

`SendMoney.tsx` has a SendDialog that picks a verified account (from `GET finance/accounts`) or a typed account
with confirm and acknowledgement. `POST transfers` dedupes by requestId.

Gaps:

- [ ] The recipient is free text, not a searched person.
- [ ] No full repeat-back confirmation step.
- [ ] No "payouts configured" gate.
- [ ] No automatic pick of a single verified account.
- [ ] Typed fields are not cleared when the recipient changes.
- [ ] Categories are not supplied by the server.
- [ ] No provider dispatch: settle is done by hand.

---

## 16. Send money logs (`send-money-logs`)

**Route:** `/send-money/logs`.
**Source:** `PG/send-money-page/SendMoneyLogsPage.tsx`.
**Size:** 1 component.

### Screen

- [ ] Columns:
  - [ ] When.
  - [ ] Recipient: name over email, with a "Custom account" chip when `account_source` is CUSTOM.
  - [ ] Amount.
  - [ ] Category (enum).
  - [ ] Reason.
  - [ ] Notes (hidden).
  - [ ] Supporting reference (hidden).
  - [ ] Initiated by.
  - [ ] Approved by.
  - [ ] Status: PROCESSING, PAID, FAILED, with the failure reason under FAILED.
  - [ ] Payout id.
  - [ ] UTR.
  - [ ] Action.
- [ ] Row action: **Retry payout** when the status is FAILED, or **Refresh status** when it is PROCESSING with a
  payout id (`retrySendMoneyTransfer`). Nothing for PAID.
- [ ] Table id `finance-send-money-logs`, default sort `created_at desc`, with search.

### Server

- [ ] `sendMoneyTransfersTable`, `retrySendMoneyTransfer` (`SRV/payout/payout.queries.ts`, `sendMoney.service.ts`).
  Retry follows the same rules as the withdrawal retry.

### MCP

- Duncit: `finance_send_money_transfers_table`, `finance_retry_send_money_transfer`.
- [ ] dashapp has `list_records` on `transfers`.
- [ ] dashapp needs a `finance_retry_transfer` action.

### dashapp today: shallow

`SendMoney.tsx` shows Queued and At-the-bank `Queue` tables plus `Log` (a `ModuleSection` over `transfers`), and a
manual SettleDialog (`transfers/{id}/settle`: queued → processing; → paid with UTR; → failed; paid → reversed).

Gaps:

- [ ] No custom-account chip, no approved-by, and no failure reason under the status.
- [ ] No retry or refresh against a provider.

---

## 17. Payout cycles (`payout-cycles`)

**Route:** `/payouts`.
**Source:** `PG/payout-cycles-page/PayoutCyclesPage.tsx`, `queries.ts`, `index.tsx`.
**Size:** 3 components.

### Screen

- [ ] A "Disbursement schedule" card with two payout modes, one per payee group. Duncit's venue and host map to
  partner and supplier. Modes are IMMEDIATE (on approval), WEEKLY and MONTH_END.
- [ ] The weekday field (Sunday to Saturday) shows only when a mode is WEEKLY.
- [ ] A time picker (HH:MM, default 18:00) shows only when a mode is not IMMEDIATE.
- [ ] An explainer caption.
- [ ] Save with an error alert and a success toast.

### Server

- [ ] Settings `venue_payout_mode`, `host_payout_mode`, `payout_day_of_week` and `payout_time`
  (`SRV/finance/finance.model.ts`, `updateFinanceSettings`).
- [ ] `nextPayoutDate(mode, day, time)` (`SRV/wallet/wallet.service.ts`) stamps `scheduled_for` on every withdrawal
  and `next_payout_at` on the payee's wallet.

### MCP

- Duncit: `finance_finance_settings`, `finance_update_finance_settings`.
- [ ] dashapp needs a `finance_settings` read and update action.

### dashapp today: shallow

Settings has `partnerPayoutMode`, `supplierPayoutMode`, `payoutDay` and `payoutTime`. `Payouts.tsx` has a
"Payout schedule" `SettingsForm`.

Gaps:

- [ ] Fields are always shown; there is no conditional visibility.
- [ ] Time is a text field, not a time picker.
- [ ] The schedule drives nothing: no `scheduled_for` or next payout date, and no job that releases approved
  payouts at the cycle time.

---

## 18. Invoice branding: business identity (`invoice-branding`)

**Route:** `/invoices`.
**Source:** `PG/invoice-management-page/InvoiceManagementPage.tsx`, `InvoiceBrandingForm.tsx`,
`InvoicePreview.tsx`, `queries.ts`, `types.ts`, `index.ts`.
**Size:** 6 components.

### Screen

- [ ] "Business identity" card:
  - [ ] Legal business name.
  - [ ] Address (multiline).
  - [ ] GSTIN.
  - [ ] Logo image URL.
- [ ] "Invoice document" card:
  - [ ] Document heading (default "TAX INVOICE").
  - [ ] Currency symbol (default ₹).
  - [ ] Invoice prefix (Duncit default "DUN"; dashapp uses an org default).
  - [ ] Support email, checked as an email; save is blocked while it is invalid.
  - [ ] Support phone.
  - [ ] Terms and conditions.
  - [ ] Footer note.
- [ ] "Payment processing" card: a switch between test mode (no live charges) and live mode.
- [ ] Live preview (`InvoicePreview.tsx`):
  - [ ] White paper with a logo or name banner and the heading.
  - [ ] Issuer block and invoice number `<prefix>/2526/000123`, with the date.
  - [ ] Bill-to sample, one line, taxable value, GST 18% and total, using GST-inclusive sample figures.
  - [ ] Contacts, terms and footer, with a default footer when none is set.
  - [ ] Sticky beside the form on wide screens.
- [ ] A Save button in the header, with an error alert and a toast.

### Server

- [ ] FinanceSettings fields `business_name`, `business_address`, `business_gstin`, `currency_symbol`,
  `invoice_prefix`, `invoice_label`, `invoice_support_email`, `invoice_support_phone`, `invoice_footer_note`,
  `invoice_terms`, `invoice_logo_url` and `dummy_mode` (`SRV/finance/finance.model.ts`, `finance.schema.ts`).
- [ ] Every PDF reads these: the invoice (`SRV/payment/payment.invoice.ts`), the logs PDF (`payment.logsPdf.ts`)
  and tickets.
- [ ] `publicFinanceSettings` exposes `currency_symbol` to other screens.

### MCP

- Duncit: `finance_finance_settings`, `finance_public_finance_settings`, `finance_update_finance_settings`.
- [ ] dashapp needs a `finance_settings` read and update action.

### dashapp today: missing

- [ ] Settings has `gstRegistered`, `gstin` and `gstPct`, but no business name, address, logo, prefix, heading,
  support contacts, terms, footer, currency symbol or test/live switch.
- [ ] No preview and no PDF.
- [ ] The `invoices` module (customer invoices: draft, sent, paid, overdue, cancelled) has no PDF or numbering.

---

## 19. Document templates per payee kind (`invoice-templates`)

**Route:** `/invoices/product`. The `/invoices/venue` and `/invoices/host` routes are excluded; see the excluded
routes list.
**Source:** `PG/invoice-template-page/InvoiceTemplatePage.tsx`, `queries.ts`, `index.tsx`.
**Size:** 3 components.

### Screen

- [ ] A title and subtitle per kind (`KIND_META`).
- [ ] Fields:
  - [ ] Document heading, with the kind title as a placeholder.
  - [ ] Terms and conditions (multiline).
  - [ ] Footer note.
  - [ ] Email covering note (multiline).
- [ ] A caption pointing to Business Identity for the shared fields.
- [ ] Save with an error alert and a toast.

### Server

- [ ] `financeSettings.invoice_templates.{venue,host,product}.{label,terms,footer,note}`. An update sends one kind
  only.
- [ ] Product invoices are sent to each product seller (`SRV/finance/productInvoice.service.ts`). Settlement
  invoices are sent on payout approval.

### MCP

- Duncit: `finance_update_finance_settings` (`invoice_templates`).
- [ ] dashapp needs a `finance_settings` update action (templates).

### dashapp today: missing

- [ ] No templates. They should be keyed by payee kind: partner, supplier, affiliate, contractor.
- [ ] No payout or settlement invoice is sent to payees.

---

## Excluded routes

| Route | Reason |
| --- | --- |
| `/ecomm/payment-logs` | Pet store (`ECOMM`) payment log: a Duncit-only shop. |
| `/ecomm/order-refunds` | Pet store order refunds (paid out by hand): a Duncit-only shop. |
| `/cancellations/venue` | The cancellations table pre-filtered to Duncit's venue role. Covered by the "cancelled by" filter on `/cancellations`. |
| `/cancellations/host` | The cancellations table pre-filtered to Duncit's host role. Covered by the same filter. |
| `/invoices/venue` | Venue invoice template, a Duncit-only kind. The same editor is ported once per dashapp payee kind (group 19). |
| `/invoices/host` | Host invoice template, a Duncit-only kind. Ported the same way (group 19). |
| `/duncit-coin/dashboard` | Redirect to Loyalty: Duncit Coins. |
| `/duncit-coin/transactions` | Redirect to Loyalty: Duncit Coins. |
| `/duncit-coin/settings` | Redirect to Loyalty: Duncit Coins. |
| `/gift-cards/dashboard` | Redirect to Loyalty: gift cards. |
| `/gift-cards/cards` | Redirect to Loyalty: gift cards. |
| `/gift-cards/logs` | Redirect to Loyalty: gift cards. |
| `/referrals` | Redirect to Loyalty referrals. Not part of the finance payment area. |

Parts dropped inside kept screens: coin columns, cards and refund parts; gift card blocks and tabs; food orders in
the trace; the venue bill, attendance and settlement split on releases; the Smart Incentive wording; pod titles and
links (renamed to booking or source); club admin counts.

## Shared building blocks missing in dashapp

These were checked against `DA/engine/src` and `DA/ui/src`. Only missing items are listed.

### Engine

- [ ] **Per-record history.** An append-only change log per record (actor name and role, action, before and after,
  dedupe key), with an API (`GET /o/:org/m/:module/:id/history`) and an MCP read. Used by the change-log drawer,
  the payout audit trail and the payment and case timelines. Today `/o/{org}/activity` only gives org usage
  counts.
- [ ] **Typed list filters and aggregates.** Date and number ranges, `in`, contains and not-equals on the list API.
  Filter-wide sums and counts returned with a page. Today filters are equality-only, on select, boolean and ref
  fields.
- [ ] **Extension MCP tools.** A hook on the `Extension` trait to register domain-action tools with confirm and
  reason. Without it, refund, decide, send money and review cannot run through MCP, because `writes: extension`
  modules answer 403 on generic writes.
- [ ] **Extension scheduled jobs.** Interval or cron jobs per extension, with no overlap. Needed for the refund
  outbox retry, the reconciler, the refund poller, payout refresh and the payout-cycle run. Today only an hourly
  file sweep exists in `lib.rs`.
- [ ] **Idempotency and outbox helpers.** `client_request_id` dedupe for extension routes, and a provider-call
  outbox with claim, adopt, back-off and reconciliation states.
- [ ] **PDF rendering.** Server-side PDFs for documents and table exports, with org branding.
- [ ] **Payment gateway and payout provider connector** in the Integrations portal: refunds, payouts, and signed
  webhooks with HMAC and dedupe. Today Integrations covers messaging, email, social and maps only.
- [ ] **Cross-module exact id search** for Payment Trace.
- [ ] **Signed, short-lived file links** for private evidence, for preview without exposing a permanent URL.
- [ ] **People search across portals** (customers, payees, employees) by name, email or phone. Send Money needs
  it.
- [ ] **AI call from an extension through the `ai` portal**, for advice notes and evidence extraction (the
  failed-payment AI summary and screenshot reading).

### UI

- [ ] **Record detail route and page layout.** `/o/:org/:section/:id` with back, title, chips, actions, tabs kept
  in the URL, and a card grid. Needed for the payment, failed-payment case, release request, cancellation request
  and payee withdrawals pages.
- [ ] **Full data table.** Typed column filters with chips, a column chooser with a stored layout, density, row
  selection with bulk actions, CSV and JSON export, a Table API link, row tint, row click, auto-refresh, a toolbar
  slot, external filters and a totals strip. Every Duncit list in scope uses `DuncitTable`; `RecordTable` has none
  of these.
- [ ] **Timeline.** A steps timeline with status icons and an event timeline with source, actor and details, for
  finalization steps, refund activity, case events and the cancellation timeline.
- [ ] **History drawer** on list and detail pages, with a count badge. Depends on the engine's per-record history.
- [ ] **Confirm dialog** with a repeat-back summary, an optional required note and an acknowledgement checkbox, for
  Retry all, Approve all, the refund confirm and the Send Money confirm. The kit only has `FormDialog`.
- [ ] **File preview and media gallery.** An image and PDF preview dialog and a media grid, for evidence and
  release media.
- [ ] **State accordion sections** with tinted summaries and state chips, for the refund area.
- [ ] **Id links.** A monospace id with copy, a trace link and an external provider-dashboard link, for every ids
  column.
- [ ] **Money breakdown.** Waterfall lines (label, amount, sign, emphasis), for the amount breakup, the release
  breakdown and the refund breakup.
