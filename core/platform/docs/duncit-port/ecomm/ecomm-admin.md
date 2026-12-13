# Ecomm portal: the store admin console (Duncit parity checklist)

This file lists everything Duncit's E-commerce console (`portals/ecomm-portal`, the operator side of the pet store at
`ecomm.duncit.com`) does, so the new dashapp `ecomm` portal can match it in depth. With it a client organization runs
its own e-commerce brand day to day: the dashboard and work queue, orders, the shipping desk and courier, returns,
customers, the catalogue, taxonomy, collections, the storefront's home and deals pages, header, footer and policy
pages, reviews, coupons, abandoned carts, stock alerts, subscriptions (Autoship), payment logs and the store settings.
It is built as a Rust extension and engine work, React + MUI 9 pages on `@dashapp/platform-ui`, and MCP tools. Each
`- [ ]` line is one thing to build or check, and each line names the Duncit file it comes from.

Duncit is read-only. These lists were made by reading its source only. No Duncit code was built or run, and no
Duncit MCP tool was called.

Groups marked **(storefront)** change what shoppers see on the public store. Every other group is operator-only.

## Path abbreviations

| Short | Full path |
| --- | --- |
| `EP/` | `duncit-all/portals/ecomm-portal/src/` (App, config, lib, queries, components) |
| `PG/` | `duncit-all/portals/ecomm-portal/src/pages/` |
| `STORE/` | `duncit-all/server/src/modules/commerce/store/` |
| `SR/` | `duncit-all/server/src/modules/commerce/shiprocket/` |
| `PO/` | `duncit-all/server/src/modules/commerce/productOrder/` |
| `VINV/` | `duncit-all/server/src/modules/venues/inventory/` |
| `REV/` | `duncit-all/server/src/modules/venues/productReview/` |
| `FINM/` | `duncit-all/server/src/modules/finance/` (coupon, payment) |
| `MCP/` | `duncit-all/server/src/microservices/mcp/` |
| `PKG/` | `duncit-all/packages/` |
| `DA/` | `dashapp.cloud/core/platform/` |

## Scope

Included: every file under `EP/`. That is 257 files: `App.tsx`, `main.tsx`, `runtime.ts`, `config/app-config.ts`,
`lib/` (12), `queries/` (4), `components/` (39) and the 23 page folders under `PG/`. Also included is every server
module those screens call:

- the store's admin and shipping resolvers (`STORE/store.admin.resolver.ts`, `STORE/store.shipping.resolver.ts`);
- the services behind them (`STORE/store.*.service.ts`, `STORE/store.order.mapper.ts`, `STORE/store.emails.ts`,
  `STORE/store.whatsapp.ts`, `STORE/store.scheduler.ts`, `STORE/store.pricing.ts`, and the models);
- the courier layer (`SR/`);
- the order finalizer and status writer (`PO/productOrder.service.ts`, `PO/productOrder.model.ts`);
- `VINV/inventory.packaging.ts`, `FINM/coupon/coupon.service.ts` and `FINM/payment/payment.service.ts`
  (`computeQuote`, the store payments table);
- the MCP catalogue for this console (`MCP/catalog/docs/store.docs.ts`, `MCP/catalog/risk.ts`,
  `MCP/catalog/denylist.ts`, `MCP/catalog/categories.ts`, `MCP/catalog/endpoints.ts`).

Not in this part: the customer shop itself (`duncit-all/website/ecomm-store`) and the buyer-side server operations
(cart, checkout, payment, order page, tracking, return request, wishlist, reviews). The sibling file
`ecomm/products-loyalty-shop.md` covers them (groups 7 to 10). Where an admin setting changes what the shop does, this
file states the rule, so the setting can be built and tested here.

## Renames and dropped Duncit-only parts

| Duncit | dashapp `ecomm` |
| --- | --- |
| The pet store (one store for all of Duncit; `channel: 'PET_STORE'` on orders) | One store per organization. Every record is org-scoped; no channel field is needed inside the ecomm portal |
| Pet types (`StorePetType`, `pet_type_ids`, `/pet-types`, store path `/pet/:slug`) | **Product types** (`product_type_ids`, `/product-types`, store path `/type/:slug`). The feature stays: it is the top-level "shop by" axis (e.g. Men / Women / Kids, or Dogs / Cats) |
| Product fields `ingredients`, `feeding_guide`, `care_instructions` | Generic: `composition` (ingredients or materials), `usage_guide` (rich text), `care_instructions` (rich text) |
| Minted SKU prefix `PET-XXXXXX` | `<store prefix>-XXXXXX`, with the prefix set in Settings (default from the store name) |
| Roles `ECOMM_STORE_MANAGER`, `SUPER_ADMIN` (`STORE/store.shared.ts` `STORE_ADMIN_ROLES`); deliberately NOT `ECOMM_MANAGER` (Duncit's partner-brand role) | Organization owner or admin (`canManage`) plus a "Store manager" member role. Members without it get no ecomm data |
| Refund mode `COINS` (Duncit Coins), `coins_share`, `coins_redeemed`, `creditCoinsBack` | Dropped. Refunds go to the original payment (`ORIGINAL`). Store credit is a later option (the sibling file covers loyalty) |
| `EARN_PROMO` home section ("Earn with Duncit") | Dropped. Its card layout (1200×640, contain) is the same as `RANGE_SHOWCASE`, which stays |
| Razorpay accounts kept in the Tech portal's env entries (`category: 'RAZORPAY'`) | A payment-gateway connection in Integrations (a new `payments` slot). Settings picks one connection, or the slot's default |
| ShipRocket account in the Tech portal (email, password, webhook key, default pickup nickname) | A courier connection in Integrations (a new `shipping` slot, ShipRocket the first provider) |
| Store address from Tech › Product Domains `ecomm_url`; Support console from `support_url` (`EP/runtime.ts`) | The organization's storefront domain (Website portal / `domains` slot) and the dashapp Support portal |
| Warehouses = `BrandPickupLocation` rows with `owner_kind: 'DUNCIT'` (partner-brand warehouses hidden) | The store's own warehouses. Partner brands are dropped |
| Pod shop product counts on warehouses (`InventoryProductModel`) | Dropped; only store products count |
| Store occasions (festive windows) moved to Duncit's Marketing console (`storeOccasions`, `storeSaveOccasions`) | Kept on the ecomm settings record and editable from Ecomm › Storefront › Occasions. The Marketing portal can be lent the tools later |
| Payment ids `DPAY-…`; order numbers `ord_<base36 time><8 hex>` (`PO/productOrder.service.ts` `newOrderNo`) | A per-organization readable sequence (e.g. `#1042`), plus the gateway's own ids |
| WhatsApp through AiSensy (`whatsappService.send` events `STORE_ORDER_*`), OTP through `otpService`, email templates through `sendEmail` | Integrations dispatch (`DA/portals/integrations/server/src/dispatch.rs`) on the `whatsapp`, `otp` and `email` slots |
| GST: Duncit finance settings `effectiveGstPct`, inclusive extraction (`FINM/payment/payment.service.ts` `computeQuote`) | Organization tax settings (rate, inclusive or exclusive, registration). The same inclusive maths |
| India-only checks (6-digit pincode, 10-digit phone, `country: 'India'`) | Kept as the India defaults, checked by country (the store's country in Settings) |
| "Finance › Ecomm › Order Refunds" reads the order's `refund` record | `DA/portals/finance` refunds module receives an event per refund |

## How the Duncit console works on every page in scope

- [ ] Server-paged lists use `StoreTable` (`EP/components/StoreTable.tsx`), which wraps `DuncitTable`
  (`PKG/table/src/DuncitTable/`) with `useApolloTableFetch`.
  - It sends `TableQueryInput {search, page, page_size, sort, filters}` plus `extraVariables` (e.g.
    `abandoned_only`) and `externalFilters` (e.g. a status tab).
  - It takes `selection` with a `clearRef` and a `refetchRef`.
  - Every list has its own `tableId` (`ecomm-orders`, `ecomm-products`, `ecomm-returns`, `ecomm-customers`,
    `ecomm-carts`, `ecomm-coupons`, `ecomm-stock-alerts`, `ecomm-autoship`, `ecomm-payments`, `ecomm-reviews`,
    `ecomm-pincodes`, …).
- [ ] In-memory lists use `ClientTable` (`EP/components/ClientTable.tsx`): DuncitTable over given rows, page size
  10, a `searchOf` function and `getRowId`.
- [ ] DuncitTable gives every list these features:
  - typed column filters: text contains / equals / not-equals; number `=`, `≠`, `≥`, `≤` and between; date from/to;
    boolean; enum multi-select;
  - filter chips, per-column sort and server paging (10/25/50/100);
  - column show/hide kept in localStorage `duncit-table-cols:<tableId>`, and density in
    `duncit-table-density:<tableId>`;
  - CSV/JSON export of the page or all rows, and a "Table API" dialog.

  A column flagged `sortable: false` or `filterable: false` in the column hooks is not sortable or filterable on the
  server. Each list below names its server search, sort and filter fields.
- [ ] Server table configs (`TableEntityConfig` in each service) declare:
  - `searchFields`: case-insensitive regex, escaped;
  - `sortFields`: column → document path;
  - `filterFields`: path and type `string` / `enum` / `number` / `date` / `boolean`;
  - `defaultSort`.

  Computed lists (customers) use `applyTableQueryInMemory` with the same config.
- [ ] Every action goes through `runAction` (`EP/lib/actions.ts`). It shows a success toast, or the parsed API
  error (`parseApiError`), and returns a boolean so dialogs close only on success.
- [ ] Destructive actions ask first. `useConfirmDelete` (`EP/components/useConfirmDelete.ts`) and `useConfirm` from
  `PKG/dialogs` show a destructive confirm naming the thing.
- [ ] Forms use react-hook-form with zod via `useSchemaForm` (`EP/components/form/useSchemaForm.ts`). Mode is
  `onTouched`, and the schema is built with the translator so messages are localized. Every form opens in
  `FormDialog` (`EP/components/FormDialog.tsx`): it cannot be dismissed while busy, and has Cancel and Save buttons
  bound to a `formId`.
- [ ] `QueryGuard` (`PKG/ui`) covers loading, error and not-found on every detail page. `PageHeader` carries the
  title, subtitle, eyebrow and actions. Every string goes through `t()` with the `ecommPortal.*` keys
  (`PKG/i18n/src/bundles/ecomm-portal.ts`).
- [ ] Money is shown by `money(value, symbol)` (`EP/lib/format.ts`). The symbol comes from the order or payment
  (`currency_symbol`), else the store default. `formatCount` groups digits.

---

## 1. Console shell, navigation and shared rules (`console-shell`)

**Routes:** every route below, behind `createAuthed` (`EP/App.tsx`): `/`, `/orders`, `/orders/:id`, `/shipping`,
`/shipping/needs-action`, `/shipping/cod`, `/shipping/pincodes`, `/returns`, `/returns/:id`, `/customers`,
`/customers/:email`, `/products`, `/products/new`, `/products/:id`, `/pet-types`, `/categories`, `/brands`, `/filters`,
`/collections`, `/collections/new`, `/collections/:id`, `/sections` (redirects to `/sections/home`), `/sections/:tab`,
`/home-page` (legacy redirect), `/reviews`, `/coupons`, `/carts`, `/stock-alerts`, `/autoship`, `/pages`,
`/logs/payments`, `/support`, `/settings`, `/profile`, `/login`, and `*` (goes to `/`).
**Source:** `EP/App.tsx`, `EP/main.tsx`, `EP/runtime.ts`, `EP/config/app-config.ts`, `EP/lib/*` (12 files),
`EP/queries/*` (4 files).
**Size:** 20 Duncit components.

### Navigation and access

- [ ] Nav groups in this order (`EP/config/app-config.ts`):
  - Dashboard; Orders; Returns
  - Shipping: Needs action, ShipRocket, COD remittance, Serviceable pincodes
  - Customers
  - Catalogue: Products, Pet types → **Product types**, Categories, Brands, Filters, Collections
  - Storefront: Sections, Reviews, Policies & pages
  - Marketing: Coupons, Abandoned carts, Stock alerts, Autoship
  - Logs: Payment logs
  - Support: Store tickets
  - Settings

  The portal accent is `#ea580c`. The dashapp `ecomm` portal keeps the same groups, in its own colour.
- [ ] Required role `ECOMM_STORE_MANAGER`, overridable by `VITE_REQUIRED_ROLES` (`EP/config/app-config.ts`). A signed-in
  person without it sees the shell's "no access" page.
- [ ] Every admin resolver runs `requireStoreAdmin(ctx)` before the service (`STORE/store.admin.resolver.ts` `admin()`
  wrapper, `STORE/store.shipping.resolver.ts`). A hidden button is never the only guard. In dashapp every ecomm
  extension route checks `canManage` or the Store-manager role on the server.
- [ ] `storeUrl()` and `supportUrl()` (`EP/runtime.ts`) build "View on store", "Open contact page" and "Open support
  console" links from the domain settings. In dashapp they come from the store's domain and the Support portal URL.

### Shared rules (`EP/lib/`)

- [ ] `rules.ts`:
  - `AMOUNT` = `^\d+(\.\d{1,2})?$`, `MEASURE` = up to 3 decimals, `WHOLE` = whole numbers;
  - `identity()` = name required (max 80), slug (80), description (1000);
  - `seo()` = seo_title (120), seo_description (320);
  - `link` accepts blank, `/path` or a public `http(s)` URL;
  - `storeLink` accepts blank, a same-site `/path` (never `//host`) or `https://…`;
  - also `httpsUrl`, `webUrl`, `email`, `amount`, `measure`, `whole`, `percent(max)`, `optionalText(max)`.

  The server twin is `isStoreLink`, `checkedLink` and `isWebLink` in `STORE/store.shared.ts`. A `javascript:` or
  `data:` link is refused because the store would render it.
- [ ] `status.ts`:
  - return statuses `REQUESTED`, `APPROVED`, `REJECTED`, `PICKUP_SCHEDULED`, `RECEIVED`, `REFUNDED`, `CLOSED`;
  - refund modes; payment methods `PREPAID` / `COD`;
  - product statuses `DRAFT` / `PUBLISHED` / `ARCHIVED`;
  - `SETTABLE_ORDER_STATUSES` = every fulfilment status except `CANCELLED`;
  - `CANCELLABLE_ORDER_STATUSES` = `PENDING`, `AWAITING_SHIPMENT`, `AWB_ASSIGNED`, `PICKUP_SCHEDULED`;
  - order chip colours from the shared `FULFILMENT_TONE`;
  - `codeLabel` / `codeOptions` helpers for enum columns.
- [ ] `format.ts`: `money`, `toNumber`, `toOptionalInt` (blank → null), `numberText`, `splitLines` (splits on newline
  or comma, trims, drops blanks) and `formatCount`.
- [ ] `store-links.ts`: store paths for home `/`, deals `/deals`, a product `/p/:slug` and a collection
  `/collections/:slug`. The server's link-target paths are in group 12.
- [ ] `taxonomy.ts`:
  - `flattenCategories`: depth-first by `sort_order` then name; an orphan whose parent is gone goes to the top level;
  - `categoryOptions`: indented with "— " per depth;
  - `parentOptions`: excludes the category itself and all its descendants;
  - `siblingIds`.
- [ ] `image-fit.ts`: canvas resize to a preset, `cover` or `contain`, output WebP at quality 0.9. An SVG passes
  through untouched. `useFitCapture` (`EP/components/form/useFitCapture.ts`) runs it on pick.
- [ ] `packaging-rules.ts`: `packagingMeasure` bounds from `PACKAGING_LIMITS` (group 9).
- [ ] `reorder.ts` `moveId(ids, id, delta)`. `geo-cities.ts`: lazy `country-state-city` lookup for the country →
  state → city pickers. `layout.ts`: `TWO_COLUMNS` and `THREE_COLUMNS` grid presets. `translate.ts`: the `Translate`
  type.
- [ ] Shared queries (`EP/queries/`):
  - `pages.ts`: the store pages CRUD (group 12);
  - `products.ts`: `storeAdminPickerProducts(ids)`, `storeAdminCollectionPreview(slug)`, and picker search through
    `storeAdminProductsTable(query: {search, page, page_size})`;
  - `taxonomy.ts`: `storeAdmin{PetTypes,Categories,Facets,Brands}`, `storeSave*`, `storeDelete*`, `storeReorder*`;
  - `useTaxonomyOptions.ts`: one hook giving the select options for product types, categories (indented), brands and
    facets.

### dashapp gaps

- [ ] A new `DA/portals/ecomm/` with `portal.json`, `web/src` (React 19 + MUI 9) and `server/src` (Rust `Extension`),
  registered like the other 16 portals.
- [ ] Server-side link validation (`isStoreLink`) and slug minting shared by every ecomm entity.

---

## 2. Console kit: shared tables, pickers and form fields (`console-kit`)

**Routes:** used by every page.
**Source:** `EP/components/` (39 files).
**Size:** 39 Duncit components.

- [ ] `StoreTable` and `ClientTable`, described in "How the Duncit console works" above.
- [ ] `FormDialog`: a titled dialog with `maxWidth` (sm or md) and Cancel / Save. It cannot close while `busy`.
- [ ] `ListEditorPage` + `ReorderList` + `ReorderRow` + `MoveButtons`:
  - an ordered list of small records with up/down, edit and delete per row;
  - rows are indented by depth for trees, and only siblings move past each other (`siblingsOf`);
  - the new order is sent as the full id list (`storeReorderX(ids)`; the server sets `sort_order = index`, and an id
    left out keeps its old position);
  - `useListEditor` (`EP/components/useListEditor.ts`) wraps save, delete and reorder, then refetches the list.
- [ ] `useTableActions`: `useTableRefresh` (a `refetchRef` plus `run`, which runs and refetches) and `useRowDelete`
  (confirm, delete, refetch).
- [ ] `ProductPicker` (`EP/components/ProductPicker/index.tsx`, `ProductSearch.tsx`, `ProductStrip.tsx`):
  - search is debounced 350 ms, needs at least 2 characters and shows up to 8 results;
  - each result has an Add button that reads "Added" once chosen; there is a `max` limit;
  - the chosen list can be reordered and items removed;
  - an optional strip shows the chosen products as store cards (`storeAdminPickerProducts(ids)` keeps the order).
- [ ] `BuyerCell`: name over email, an `EmailValidateButton`, and a "Guest" chip when `is_guest`.
- [ ] `CodeWithDate` (a monospace code with its date) and `EventTimeline` (events newest first, the newest step
  marked).
- [ ] `InfoRows` (label/value rows) and `LineItems` (image, name, variant label, SKU, "qty × price", line total).
- [ ] `ProductCardRow`, `ProductThumb`, `RefreshButton`, `RowMeta` (`/slug` plus an "Inactive" chip) and
  `ViewOnStoreButton` (opens the store path in a new tab, announced to screen readers).
- [ ] `chips.tsx`:
  - `OrderStatusChip`, `ReturnStatusChip`, `ProductStatusChip`;
  - `PaymentMethodChip` (COD in warning colour);
  - `GuestChip`;
  - `FlagChip(on, onLabel, offLabel)`.
- [ ] Form fields (`EP/components/form/`):
  - `FieldList`: rows of text, multiline, image or link inputs, with move, remove, add and a max;
  - `IdentityFields`: name, slug, description, with `SEO_TITLE_MAX` 60 and `SEO_DESCRIPTION_MAX` 160 shown as counted
    fields;
  - `RhfCountedField`, and `RhfDateTimeField` (ISO value, clearable);
  - `RhfImageField`: upload to the `/pet-store` folder (→ the store's media folder), a fit hint, preset size;
  - `RhfImageList`: newline-separated URLs, picked from the device only;
  - `RhfLinkField`: grouped autocomplete of link targets, with free text;
  - `RhfMultiSelect`: freeSolo with an "Add" row;
  - `RhfNumberField`: inputMode, unit, `whole`;
  - `RhfRefundMode`: the COINS option is disabled for guests; in dashapp only ORIGINAL;
  - `RhfRichText`: the rich-text editor with an AI rewrite and a context string;
  - `RhfSwitch` with a hint.

### dashapp gaps

- [ ] None of the pickers and fields above exist in `DA/ui/src`. The "Shared building blocks" section at the end
  lists them.

---

## 3. Dashboard and work queue (`dashboard`)

**Routes:** `/`.
**Source:** `PG/dashboard/index.tsx`, `AttentionRow.tsx`, `KpiTiles.tsx`, `TrendChart.tsx`, `TopProducts.tsx`,
`queries.ts`; server `STORE/store.dashboard.service.ts`.
**Size:** 6 Duncit components.

### Screen

- [ ] Header "Dashboard" with a subtitle and a period switch, `ToggleButtonGroup` "Last 7 / 30 / 90 / 365 days".
  The default is 30. The server answers only those four and treats any other value as 30 (`PERIODS`).
- [ ] Query `storeDashboard(days)` with `cache-and-network`. While a new period loads, the previous data stays
  (`data ?? previousData`). `QueryGuard` shows loading only when nothing is held yet.
- [ ] **Attention row** (`AttentionRow.tsx`): six tiles, xs 6 / sm 4 / md 2, each a link. These counts ignore the
  period:
  - **To ship** → `/orders`: orders not cancelled with status `PENDING`, `AWAITING_SHIPMENT` or `FAILED`;
  - **Returns open** → `/returns`: returns in `REQUESTED`, `APPROVED`, `PICKUP_SCHEDULED` or `RECEIVED`;
  - **Out of stock** → `/products`: listed products with `inventory_count ≤ 0`;
  - **Low stock** → `/products`: listed products with `0 < inventory_count ≤ low_stock_alert`;
  - **Abandoned carts** → `/carts`: carts with at least one item, last active more than 1 hour and less than 7 days
    ago;
  - **Listed** → `/products`: products matching the storefront's listed filter (`listedFilter()`,
    `STORE/store.catalog.service.ts`).
- [ ] **KPI tiles** (`KpiTiles.tsx`): eight tiles, xs 6 / sm 4 / md 3, for orders created in the period:
  - **Revenue** = Σ (`total − discount_total`) over orders not cancelled (`NET`);
  - **Orders** = every order created, cancelled ones included;
  - **Average order value** = revenue ÷ (orders − cancelled), or 0;
  - **Units** = Σ line quantities over all orders in the period;
  - **Customers** = distinct `buyer_email`;
  - **New customers** = buyers whose first-ever order falls in the period;
  - **COD share** = round(COD orders ÷ orders × 100) %;
  - **Cancelled** = orders with `cancelled_at`.

  The server also returns `delivered` (orders now `DELIVERED`). Duncit does not show it; dashapp may add a ninth tile.
- [ ] Every figure comes from orders, never from payments, so a COD order counts the day it is placed
  (`store.dashboard.service.ts` header comment).
- [ ] **Revenue trend** and **Orders trend** (`TrendChart.tsx`): two charts, md 6 each, rather than one chart with
  two axes.
  - One filled line, tension 0.3, no points until hover, no legend (the title names the series).
  - The tooltip uses the series' formatter. The y axis starts at 0 with at most 5 ticks; the x axis has at most 8
    ticks.
  - An `aria-label` summary reads e.g. "Revenue ₹X over 30 days".
  - Data is a daily series grouped by order `created_at` in the app time zone (`$dateToString` with `getAppTimeZone()`).
    Revenue per day excludes cancelled orders.
  - Days without orders are absent from the series. dashapp should zero-fill them.
- [ ] **By status** (`DistributionCard`, md 4): orders in the period grouped by `fulfilment_status`, sorted by count
  descending, with labels from `statusLabel`. Empty text: "No orders".
- [ ] **Top products** (md 8): the top 10 by units, then revenue, over orders not cancelled in the period.
  - Only products in the store's own catalogue count (`$lookup` against the product collection drops old ids).
  - Columns: product card (image, name, revenue), units, revenue. Client-side search; a row click opens
    `/products/:id`.

### dashapp gaps

- [ ] `DA/ui/src/charts/KpiTiles.tsx` and `TrendChart.tsx` exist. A tile that links (`to`), a distribution card and a
  period switch do not.
- [ ] An ecomm extension endpoint `GET /dashboard?days=` with the same maths, plus zero-filled days.

---

## 4. Orders and the order page (`orders`)

**Routes:** `/orders`, `/orders/:id`.
**Source:**
- list: `PG/orders/OrdersPage.tsx`, `useOrderColumns.tsx`, `LabelActionsCell.tsx`, `DocumentButtons.tsx`,
  `useShipmentFile.ts`, `queries.ts`;
- order page: `PG/orders/order-detail/index.tsx`, `OrderItemsCard.tsx`, `OrderMoneyCard.tsx`, `OrderTimelineCard.tsx`,
  `OrderNotesCard.tsx`, `OrderCustomerCard.tsx`, `OrderReturnsCard.tsx`, `OrderActionsCard.tsx`, `useOrderActions.ts`;
- dialogs: `order-status/*`, `order-cancel/*`, `order-note/*`;
- server: `STORE/store.order.service.ts`, `STORE/store.order.mapper.ts`, `PO/productOrder.service.ts`
  (`advanceStatus`, `toPub`, stock), `PO/productOrder.model.ts`, `SR/shiprocket.statusMap.ts`.

**Size:** 24 Duncit components. The shipment card and its dialogs are group 5.

### Order model (what an order holds)

- [ ] `order_no`, `buyer_id` (null for a guest), `buyer_name`, `buyer_email` (lower-cased), `buyer_phone`.
- [ ] `line_items[]`: `{product_id, variant_id, variant_label, variant_sku, name, sku, image_url, qty, unit_cost,
  gross, weight_kg, length_cm, breadth_cm, height_cm}`. The product's facts are frozen at sale, so later catalogue
  edits do not change the order.
- [ ] Money:
  - `items_total`, `shipping_charge`, `discount_total`, `total`, `round_off`;
  - `cod_amount` (what the courier collects), `cod_collected_at`;
  - `currency_symbol`; `payment_method` (`PREPAID` / `COD`); `payment_id`.
- [ ] `shipping_address {name, phone, email, line1, line2, landmark, city, state, pincode, country}`.
- [ ] `fulfilment_method` (`SHIP`; `PICKUP` is the pod shop's and is dropped) and `fulfilment_status`.
- [ ] `tracking_events[] {status, code, location, note, at}`. Code 0 is an event the platform wrote; the buyer's view
  hides its note.
- [ ] `notes[] {text, by_id, by_name, at}`: operators only. `last_error`.
- [ ] Cancellation: `cancelled_at`, `cancel_reason`, `cancelled_by` (`CUSTOMER`, `ADMIN:<email>`, `COURIER_RTO`).
  `refund {status, amount, coins, razorpay_refund_id, attempted_at, refunded_at, error, initiated_by,
  finance_recorded}`.
- [ ] `shiprocket {order_id, shipment_id, awb, courier_name, courier_company_id, tracking_status, label_url,
  invoice_url, manifest_url, etd, pickup_token, pickup_scheduled_date, alert, alert_message, ndr_action,
  ndr_actioned_at, sandbox, last_synced_at}`, `parcel`, `pickup_location_id`. Group 5 covers these.
- [ ] `access_key`: hidden by default. It is the guest's secret for the order link and is compared in constant time
  (`sameSecret`).
- [ ] Fulfilment statuses (`PO/productOrder.model.ts`) with their rank (`SR/shiprocket.statusMap.ts` `RANK`):
  - rank 0: `PENDING`, `FAILED`, `AWAITING_SHIPMENT`, `READY_FOR_PICKUP`
  - rank 1: `AWB_ASSIGNED`
  - rank 2: `PICKUP_SCHEDULED`
  - rank 3: `SHIPPED`, `OUT_FOR_DELIVERY`, `NDR`
  - rank 5: `RTO`
  - rank 9, final: `DELIVERED`, `RTO_DELIVERED`, `LOST`, `CANCELLED`, `PICKED_UP`

  `nextStatus(current, incoming)` allows a move only when the order is not final and the new rank is ≥ the current
  one. A parcel can therefore go out for delivery, fail (NDR) and go out again, but a delivered order never moves back.
- [ ] Words for each status (`STORE/store.emails.ts` `ORDER_STATUS_LABEL`):
  - `PENDING` "Order placed", `AWAITING_SHIPMENT` "Being packed", `AWB_ASSIGNED` "Ready to ship",
    `PICKUP_SCHEDULED` "Pickup scheduled";
  - `SHIPPED` "Shipped", `OUT_FOR_DELIVERY` "Out for delivery", `DELIVERED` "Delivered", `CANCELLED` "Cancelled";
  - `RTO` "Returning to us", `RTO_DELIVERED` "Returned to us", `NDR` "Delivery attempt failed",
    `LOST` "Lost in transit", `FAILED` "Needs attention";
  - `READY_FOR_PICKUP` "Ready for pickup", `PICKED_UP` "Picked up".

### Screen: order list (`/orders`)

- [ ] `StoreTable` `ecomm-orders` over `storeOrdersTable(query)`. Default sort `created_at` desc; a row click opens
  `/orders/:id`.
- [ ] Server table (`STORE_ORDER_TABLE`):
  - search: `order_no`, `buyer_name`, `buyer_email`, `buyer_phone`, AWB;
  - sort: `order_no`, `buyer_name`, `buyer_email`, `fulfilment_status`, `payment_method`, `total`, `cod_amount`,
    `created_at`, `updated_at`, `awb`;
  - filters: `order_no`, `buyer_name`, `buyer_email` (string); `fulfilment_status`, `payment_method` (enum); `awb`
    (string); `total` (number); `created_at` (date).
- [ ] Columns (`useOrderColumns.tsx`):
  - order number with its date (width 180);
  - buyer (`BuyerCell`);
  - units (Σ qty; not sortable);
  - total (`money(total, currency_symbol)`);
  - payment method (enum chip);
  - fulfilment status (enum chip);
  - AWB;
  - label actions: Print and Download icons, disabled with the tooltip "needs an AWB" until one exists
    (`LabelActionsCell.tsx`);
  - buyer email (hidden);
  - placed (date).
- [ ] Row selection opens a bulk bar (`DocumentButtons.tsx`). It offers **Labels**, **Invoices** and **Manifest**,
  each with **Print** and **Download**:
  - It calls `storeShipmentFile(ids, kind)`, which returns `{filename, mime: 'application/pdf', content_base64}`.
  - `useShipmentFile.ts` decodes it and either prints through a hidden iframe or saves under the given name
    (`label-<order_no>.pdf`, or `label-<n>-orders.pdf` for several).
  - Server refusals:
    - "None of these orders has a ShipRocket shipment yet";
    - "Assign a courier (AWB) to every selected order first" (labels and manifests only; invoices need only the
      booking).

### Screen: order page (`/orders/:id`)

- [ ] `storeAdminOrder(id)` returns `{order, payment, return_ids, customer_order_count, is_guest, shipment}`:
  - `payment` is the payment row with `prepaid_discount`, `cod_fee` and `refunded_amount` read from its metadata;
  - `customer_order_count` counts this store's orders with the same `buyer_email`;
  - `is_guest` = no `buyer_id`;
  - `shipment` = `shipmentView` (group 5).

  An id that is not this store's order answers "Order not found".
- [ ] Header: the order number as title, the eyebrow "Placed on <date>", the status chip and the payment-method chip.
- [ ] Layout: a left column (md 8) with Items, Money, Tracking and Notes; a right column (md 4) with Shipment
  (group 5), Actions, Customer and Returns.
- [ ] **Items** (`OrderItemsCard.tsx`): `LineItems` per line, showing image, name, variant label, SKU,
  "qty × unit_cost" and gross.
- [ ] **Money** (`OrderMoneyCard.tsx`):
  - rows: items total; shipping; order total; discounts (−`discount_total`); **charged** = `total − discount_total`
    (bold);
  - for COD also the COD amount and "collected at <date>" or "not yet".
- [ ] **Payment panel**, inside the Money card:
  - gateway, payment id, invoice number, status;
  - coupon "CODE (−amount)"; prepaid discount; COD fee;
  - refunded (bold when above 0); paid at; payment total.

  With no payment row it shows "No payment recorded". The coins-redeemed row is dropped.
- [ ] **Tracking** (`OrderTimelineCard.tsx`):
  - AWB; courier, or "Pending"; courier status, or "Awaiting first scan";
  - "Track parcel" opens `https://shiprocket.co/tracking/<awb>` (`trackingUrlOf`); in dashapp the courier provider
    gives the URL;
  - a "Label" link when `label_url` is set;
  - `EventTimeline` of `tracking_events`, newest first, with status, location, note and time.
- [ ] **Notes** (`OrderNotesCard.tsx`, `order-note/*`):
  - private notes, newest first, each with author and time;
  - the add form has one text field, required, max 2000;
  - `storeAddOrderNote(id, text)`. The server trims and refuses blank ("Write the note first"), and the author name
    is the profile's first and last name, else the email.
- [ ] **Customer** (`OrderCustomerCard.tsx`):
  - `BuyerCell`, phone;
  - the link "View customer (N orders)" → `/customers/:email`;
  - ship-to address lines, or "No address".
- [ ] **Returns** (`OrderReturnsCard.tsx`): `storeReturnsForOrder(order_id)`. Each row shows the return number
  (link), status chip and "date · refund amount".

### Actions card (`OrderActionsCard.tsx`, `useOrderActions.ts`)

- [ ] **Change status** (`order-status/*`):
  - a select of `SETTABLE_ORDER_STATUSES` and an optional note (max 500), which goes into the buyer's update email;
  - Submit is disabled while the status is unchanged;
  - `storeUpdateOrderStatus(id, status, note)`.
- [ ] Server rules for a status change (`storeOrderService.updateStatus`):
  - `CANCELLED` is refused ("Use Cancel order — it also handles the stock and the refund");
  - the move must pass `nextStatus`, else "An order that is X cannot be moved to Y";
  - `advanceStatus` writes the status, pushes a tracking event `{status, code: 0, note}`, saves, then runs the
    reaction below.
- [ ] The reaction to every status change (`afterStoreStatusChange`). It runs from the operator, the courier webhook
  and the tracking pull alike, and only when the status really changed:
  - `DELIVERED` + COD + not collected → mark the COD collected;
  - `RTO_DELIVERED` and not cancelled → settle return-to-origin: `cancelled_by = COURIER_RTO`, reason "Returned to
    origin — the courier could not deliver it", restock every line, settle money like a cancellation with ORIGINAL;
  - then the status email and, for some statuses, a WhatsApp message.

  A failure is logged and never undoes the status.
- [ ] **Mark COD collected**:
  - shown when the order is COD, not collected and not cancelled;
  - a confirm states the amount;
  - `storeMarkCodCollected(id)`.

  Server: a prepaid order is refused ("This order was paid online"). It sets `cod_collected_at`. When every
  non-cancelled order on the same payment is collected, the payment moves from `PENDING` to `SUCCESS` with `paid_at`.
- [ ] **Cancel order** (`order-cancel/*`), shown while the status is cancellable and the order is not cancelled:
  - reason: a freeSolo autocomplete of `storeAdminSettings.cancel_reasons`, required, max 500;
  - refund mode: ORIGINAL (COINS is dropped);
  - a destructive confirm, then `storeAdminCancelOrder(id, reason, refund_mode)`;
  - once cancelled, the card shows only an alert with the reason and who cancelled.
- [ ] Server cancellation (`cancelOrder`):
  1. Refuse an order already cancelled, or one past `PICKUP_SCHEDULED` ("already with the courier").
  2. If the courier has the order, cancel it there first (`cancelOrders([sr order id])`). If that fails, refuse
     with "The courier could not cancel this shipment — please contact support".
  3. Set `CANCELLED`, `cancelled_at`, the reason (blank → "Cancelled") and `cancelled_by`, and add an event.
  4. Restock when `restock_on_cancel` is on.
  5. Settle money:
     - COD: nothing was paid; when every order on the payment is cancelled the payment becomes `FAILED` with
       `metadata.cod_cancelled_at`;
     - prepaid: refund `storeOrderCash` = max(0, `total − discount_total + round_off`) rounded to 2 decimals, to the
       original payment through the finance refund log (`recordPaymentRefund`, initiated by `STORE_ADMIN_CANCEL` or
       `STORE_CUSTOMER_CANCEL`).
  6. Write `order.refund = {status: 'RECORDED', amount, refunded_at, initiated_by, finance_recorded: amount > 0}`.
  7. Email and WhatsApp the buyer.
- [ ] Restock (`restock`): for each line, `inventory_count += qty`, the variant's own count `+= qty`, and
  `sold_count −= qty`. A negative `sold_count` is then set to 0.
- [ ] After an action the page refetches `StoreAdminOrder`. Cancel and Mark COD collected also refetch
  `StoreReturnsForOrder`.

### Notifications sent on order moves

- [ ] Email `store-order-update` on every status with a label (`mailOrderUpdate`):
  - subject "Your order <no> — <label>";
  - the link is the buyer's account order page, or for a guest `<store>/track?order=<no>&key=<access_key>`
    (`orderUrlFor`).

  It is best-effort: a mail outage never fails the action.
- [ ] WhatsApp (`STORE/store.whatsapp.ts`):
  - events: `STORE_ORDER_SHIPPED` (params name, order no, courier, AWB, link), `STORE_ORDER_OUT_FOR_DELIVERY`,
    `STORE_ORDER_DELIVERED`, `STORE_ORDER_CANCELLED` (with reason), `STORE_ORDER_DELIVERY_FAILED` (on NDR), and
    `STORE_ORDER_PLACED` once the payment is finalized;
  - a signed-in buyer is messaged through their account, so their WhatsApp opt-out applies;
  - a guest is messaged at the checkout number, with `91` prefixed to a 10-digit number.

### dashapp gaps

- [ ] Order records, the status lifecycle with ranks, cancellation with courier cancel, restock and refund, the COD
  settlement and notes: none exist.
- [ ] Refunds should land in `DA/portals/finance` (refunds module), and payment rows in its payments module, through
  events.

---

## 5. Shipping desk on the order page: booking, courier, parcel, address, NDR, documents (`shipment-desk`)

**Routes:** inside `/orders/:id`, plus the bulk document bar on `/orders`.
**Source:**
- web: `PG/orders/order-detail/OrderShipmentCard.tsx`, `ShipmentControls.tsx`, `ShipmentFacts.tsx`,
  `ShipmentDocuments.tsx`, `useShipmentActions.ts`, `PG/orders/shipping-queries.ts`;
- dialogs: `order-courier/*`, `order-parcel/*`, `order-address/*`, `order-ndr/*`;
- server: `STORE/store.shipping.service.ts`, `STORE/store.shipping.resolver.ts`, `SR/shiprocket.shipment.ts`,
  `SR/shiprocket.parcel.ts`, `SR/shiprocket.address.ts`, `SR/shiprocket.ops.ts` (`answerNdr`),
  `SR/shiprocket.tracking.ts`, `SR/shiprocket.webhook.ts`, `SR/shiprocket.scheduler.ts`, `SR/shiprocket.statusMap.ts`,
  `SR/shiprocket.gateway.ts`, `SR/shiprocket.client.ts`, `VINV/inventory.packaging.ts`.

**Size:** 18 Duncit components.

### Shipment card (`OrderShipmentCard.tsx`)

- [ ] The card works from `shipmentView(order)`:
  - `shiprocket_order_id`, `shipment_id`;
  - `alert` (`''` / `LOW_WALLET` / `NDR`), `alert_message`;
  - `ndr_action`, `ndr_actioned_at`, `pickup_token`;
  - `parcel {weight_kg, length_cm, breadth_cm, height_cm, volumetric_weight_kg, chargeable_weight_kg, source
    AUTO|OVERRIDE, sent_at}`, `parcel_sent`;
  - `packaging_missing[]`: the line labels whose packing is incomplete;
  - `address_problems[]`.

  Before booking, the parcel shown is the computed one; once sent, it is the one that was sent.
- [ ] Derived state:
  - `booked` = there is a courier order id;
  - `hasAwb`;
  - `ndr` = status `NDR` and alert `NDR`;
  - `overridden` = parcel source `OVERRIDE`;
  - `workable` = not cancelled and not `DELIVERED`.
- [ ] Alerts, in order:
  1. `last_error` (error, with "last attempt at <synced>");
  2. `LOW_WALLET` (warning, with `alert_message`);
  3. `NDR` (error, with the courier's reason);
  4. `address_problems` (warning, "The address needs …"), with an **Edit address** action while not booked.
- [ ] Facts (`ShipmentFacts.tsx`):
  - courier, AWB, ETD, pickup date, courier tracking status, last synced;
  - the heading "Parcel sent" or "Parcel to send", tagged "auto" or "override";
  - L×B×H in cm, packed weight, volumetric weight, **chargeable weight** (bold);
  - a warning listing `packaging_missing`.
- [ ] Buttons (`ShipmentControls.tsx`), only while `workable`:
  - **Book shipment** / **Retry booking** when there is no AWB → `storeBookShipment(id)`;
  - **Choose courier** when booked without an AWB;
  - before booking: **Edit parcel**, **Edit address**, and **Use computed parcel** when overridden
    (`storeSetParcel(id, null)`);
  - **Answer NDR** when `ndr`;
  - **Refresh tracking** when booked → `storeRefreshTracking(id)`.
- [ ] Documents (`ShipmentDocuments.tsx`), when booked:
  - Label and Manifest need an AWB; Invoice does not;
  - each document has Print and Download through `storeShipmentFile([id], kind)`.

### Dialogs

- [ ] **Courier** (`order-courier/*`):
  - `storeShipmentCouriers(id)` with `network-only`;
  - a radio list, each row showing the name ("· Recommended" when so), rate, ETA and "COD ok" when the courier
    takes COD;
  - the recommended courier is preselected; with none offered, a "No courier can carry this shipment" warning shows;
  - Submit → `storeBookShipment(id, courier_id)`.

  The server lists couriers sorted recommended-first, then by rate (`couriersForOrder`), and refuses before booking
  ("Create the shipment first").
- [ ] **Parcel** (`order-parcel/*`):
  - `PackagingFields` (`PKG/forms`) with weight in kg and length, breadth and height in cm, all required, within
    `PACKAGING_LIMITS`;
  - a live readout of volumetric and chargeable weight;
  - `storeSetParcel(id, input)`.
- [ ] **Address** (`order-address/*`), `storeUpdateShippingAddress(id, input)`:

  | Field | Rule |
  | --- | --- |
  | name | required, max 160 |
  | phone | its last 10 digits must be 10 digits |
  | line1 | street, ≥ 3 characters, not "india", max 200 |
  | line2 | optional, max 200 |
  | landmark | optional, max 160 |
  | city | ≥ 3 characters, not "india", max 120 |
  | state | required, max 120 |
  | pincode | `^\d{6}$` |
  | country | India by default |
- [ ] **NDR** (`order-ndr/*`): radio **Re-attempt** (default) or **Return to origin**, comments optional (max 300),
  then `storeAnswerNdr(id, action: REATTEMPT|RETURN, comments)`.

### Server: booking pipeline (`SR/shiprocket.shipment.ts` `createShipment`)

- [ ] It runs, or resumes, three steps. Each picks up where the last attempt stopped. It never throws: a paid
  checkout must not fail on a courier hiccup, so the reason lands on the order.
- [ ] Only `SHIP` orders that are not cancelled are booked. A cancelled order is refused with "This order was
  cancelled". With no courier connection configured, it does nothing.
- [ ] **Step 1, book** (`/orders/create/adhoc`):
  1. Check the ship-to address with `addressProblems`, and refuse with "The ship-to address needs … — correct it on
     this order, then retry".
  2. Take the parcel (the override, else `buildParcel` over the lines) and assert it: "Packaging is missing for
     <lines> — add it on the product, or set the parcel on this order, then retry", or "The parcel set on this order
     is incomplete".
  3. Pick the pickup point: the order's warehouse nickname, else the account's default pickup nickname, else refuse
     ("This order has no pickup address").
  4. Look up an existing courier order with our order number first (`findOrderByChannelId`), so a retry after a lost
     answer never books twice.
  5. Then create. The payload is:
     - billing first and last name (from the address name, else the buyer; last name "." when blank);
     - address, address_2 = line2 plus landmark, city, pincode, state, country (default India);
     - email, phone (last 10 digits), `shipping_is_billing: true`;
     - `order_items` = name (+ " - " variant), sku (variant SKU, else SKU, else name), units, selling_price, hsn, tax;
     - `payment_method` COD or Prepaid; `sub_total` = `cod_amount` for COD, else `items_total`;
     - parcel L/B/H/weight.
  6. Save the courier `order_id` and `shipment_id`, the `sandbox` flag, `parcel` with `sent_at`, and status
     `AWAITING_SHIPMENT`, with the event "ShipRocket order <id> created" (or "SANDBOX (test) order").
- [ ] **Step 2, courier and AWB**:
  1. Use the operator's pick, else the **cheapest** offer (a tie goes to the recommended one). The cheapest is what
     the checkout quoted the buyer.
  2. With no offers, refuse: "No courier can carry this shipment right now — check the pincode and parcel, then
     retry". A pick that is no longer offered gives "That courier is no longer offered for this shipment".
  3. Read the wallet. When the balance is below the rate, or the AWB call is refused with
     `/(insufficient|low)\s+(wallet\s+)?(balance|funds)|recharge/i`, set the alert `LOW_WALLET` with the message
     "The ShipRocket wallet has ₹X; <courier> costs about ₹Y. Recharge the wallet, then retry." The order stays
     `AWAITING_SHIPMENT`; this is not a failure.
  4. On success save the AWB, courier name and id, `label_url` and ETD, clear the alert, set `AWB_ASSIGNED`, and add
     the event "AWB <awb> with <courier>".
- [ ] **Step 3, pickup** (`/courier/generate/pickup`):
  - It runs only with an AWB and no pickup token yet. "Already" answers count as done.
  - It saves `pickup_token` (or "SCHEDULED") and `pickup_scheduled_date`, and moves to `PICKUP_SCHEDULED` with the
    event "Pickup on <date>".
- [ ] On failure: `last_error` holds the courier's words. The status is `FAILED` only while no AWB exists.
  `last_synced_at` is stamped.
- [ ] Parcel arithmetic (`SR/shiprocket.parcel.ts`):
  - volumetric kg = L × B × H ÷ **5000**, rounded to 3 decimals;
  - chargeable kg = max(dead weight, volumetric);
  - for a whole order (`buildParcel`): weight = Σ qty × unit weight; length and breadth = the largest line's;
    height = Σ qty × height, capped at **120 cm**.

  The web form shows the same formula (`PKG/utils` `parcel.ts`).
- [ ] `PACKAGING_LIMITS` (`VINV/inventory.packaging.ts`): weight 0.05–50 kg, each side 0.5–300 cm, shelf life 0–3650
  days. A line is complete when weight ≥ 0.05 and every side ≥ 0.5.
- [ ] Parcel override rules (`setParcelOverride`):
  - refused once booked ("its parcel was sent with it");
  - needs weight ≥ 0.05 kg and every side ≥ 0.5 cm, and weight ≤ 50 kg;
  - stored with source `OVERRIDE` and `sent_at` null. A null input clears it.
- [ ] Address correction is refused once booked ("cancel it with the courier first"). The input is cleaned by
  `cleanAddress`, and the note "Ship-to address corrected" by "ecomm portal" is added.
- [ ] `addressProblems` (`SR/shiprocket.address.ts`):
  - the street is < 3 characters, equals the city, state, country or pincode, or is only digits → "the house number
    and street";
  - the city is < 3 characters or equals the country → "the city";
  - the state is blank → "the state";
  - the pincode is not 6 digits → "a 6-digit pincode";
  - the phone does not give 10 digits → "a 10-digit phone number".
- [ ] Answering an NDR (`SR/shiprocket.ops.ts` `answerNdr`):
  - only while the status is `NDR` with an AWB, else "This order has no failed delivery to answer";
  - it calls `/ndr/<awb>/action {action: re-attempt|return, comments}`;
  - comments are capped at 300, with defaults "Please re-attempt delivery" / "Return to origin";
  - it saves `ndr_action` and `ndr_actioned_at`, clears the alert, and adds the event `NDR_REATTEMPT` or
    `NDR_RETURN`.
- [ ] Documents (`documentFor`, `documentFile`):
  - label = `/courier/generate/label` (shipment ids);
  - invoice = `/orders/print/invoice` (courier order ids; HSN and tax per item from the product);
  - manifest = `/manifests/generate`, then `/manifests/print`.

  The link is saved on each order (`label_url`, `invoice_url`, `manifest_url`). The PDF itself is fetched and
  returned as base64, so the console can print in place.

### Server: tracking

- [ ] Webhook `POST /webhooks/courier-updates` (`SR/shiprocket.webhook.ts`):
  - The path must not contain "shiprocket", "kartrocket", "sr" or "kr"; ShipRocket refuses such a URL.
  - Auth is the `x-api-key` header compared in constant time with the configured keys. With no key configured, the
    body is ignored and the answer is `200 {ok:false}`, because an unauthenticated "DELIVERED" must never mark COD
    paid. A wrong key gets 401.
  - Once authenticated it always answers 200, since ShipRocket disables a failing webhook. The JSON limit is 256 kB.
- [ ] Applying an event (`applyWebhookEvent`):
  - find the order by `awb`, else by `order_id` (our number), else a return by its pickup AWB;
  - add scans as events, de-duplicated;
  - set `tracking_status`, `status_code` and `etd`;
  - map the label to a status (below) and move only by `nextStatus`;
  - entering `NDR` sets alert `NDR` with the latest note and clears the old NDR answer; leaving NDR clears the alert;
  - a real move runs the order reaction (group 4).
- [ ] Label → status rules (`SR/shiprocket.statusMap.ts`). The first match wins; an unknown label means no change:
  - "RTO DELIVERED" → `RTO_DELIVERED`;
  - starts with "RTO" or "RETURN TO ORIGIN" → `RTO`;
  - UNDELIVERED / NDR / DELIVERY FAILED / DELIVERY ATTEMPTED → `NDR`;
  - LOST / UNTRACEABLE / DESTROYED / DISPOSED → `LOST`;
  - CANCELED / CANCELLED / CANCELLED BEFORE → `CANCELLED`;
  - OUT FOR DELIVERY → `OUT_FOR_DELIVERY`;
  - DELIVERED → `DELIVERED`;
  - PICKED UP / IN TRANSIT / SHIPPED / DISPATCHED / REACHED / DELAYED / MISROUTED / IN FLIGHT → `SHIPPED`;
  - PICKUP / MANIFEST → `PICKUP_SCHEDULED`;
  - AWB ASSIGNED → `AWB_ASSIGNED`.
- [ ] Scheduled sweep every **2 hours** (first run after 5 minutes; `SR/shiprocket.scheduler.ts`):
  - It pulls `/courier/track/awb/<awb>` for up to 150 open shipments: status not final, not `FAILED` or `PENDING`, an
    AWB set, and not synced in **6 hours**, oldest first.
  - It does the same for return pickups in `BOOKED`, `PICKUP_SCHEDULED` or `IN_TRANSIT`.
  - The job is cluster-safe: one runner (`startClusterJob`).
- [ ] Courier client (`SR/shiprocket.client.ts`):
  - It logs in with `POST /auth/login`, stores the token with its expiry, and renews it a day early.
  - A refused login (any 4xx) is remembered against the credential hash and not retried until the credentials
    change, so the account is not locked.
  - A 401 or 403 on a call is retried once with a fresh token, rationed to one re-login per 15 minutes.
  - Timeout 20 s. 5xx and 429 are retried with backoff 600 ms and 1.8 s, only for calls that are safe to repeat;
    creates are never repeated.
  - Logs never hold the password or token. A sandbox account goes only to the sandbox endpoint.

### dashapp gaps

- [ ] The whole courier layer: an engine `courier` adapter plus an Integrations `shipping` slot (ShipRocket first),
  an inbound webhook route with key auth, a cluster-safe scheduler, and PDF passthrough.

---

## 6. Shipping operations: courier account, warehouses, needs-action, COD remittance, serviceable pincodes (`shipping-ops`)

**Routes:** `/shipping`, `/shipping/needs-action`, `/shipping/cod`, `/shipping/pincodes`.
**Source:**
- web: `PG/shipping/ShiprocketPage.tsx`, `AccountStatusCard.tsx`, `NeedsActionPage.tsx`, `CodLedgerPage.tsx`,
  `queries.ts`, `PG/shipping/pickup-locations/index.tsx`, `usePickupActions.ts`, `usePickupColumns.tsx`,
  `warehouse-form/*`;
- pincodes: `PG/serviceable-pincodes/ServiceablePincodesPage.tsx`, `useServiceablePincodeColumns.tsx`, `queries.ts`,
  `serviceable-pincode-form/*` (`PincodePlaceFields.tsx`, `PincodeAiFill.tsx`, `usePincodeAiFill.ts`, form, types);
- server: `STORE/store.shipping.service.ts`, `STORE/store.warehouse.service.ts`, `STORE/store.admin.pincode.service.ts`,
  `STORE/storeServiceablePincode.model.ts`, `SR/shiprocket.ops.ts`, `SR/shiprocket.readiness.ts`,
  `SR/shiprocket.account.ts`.

**Size:** 20 Duncit components.

### Courier account card (`/shipping`, `AccountStatusCard.tsx`)

- [ ] `storeShiprocketStatus` returns `{configured, account_email, login_refused, login_message, wallet_balance,
  wallet_error, webhook_key_set, default_pickup, webhook_path}`:
  - the wallet is read only when an account exists and its login is not refused;
  - `webhook_path` = `/webhooks/courier-updates`.
- [ ] Connection chip: **Connected**, **Refused** (`login_refused`) or **Not set up** (`!configured`). Facts shown:
  account email, wallet balance (or "could not read" with `wallet_error`), default pickup nickname, and the webhook URL
  (API origin + `webhook_path`) with a copy button.
- [ ] Alerts:
  - not configured: points to where credentials are entered (dashapp: Integrations › Shipping);
  - login refused: ShipRocket's message, with a **Retry login** button (`storeShiprocketReconnect`, which logs in
    once, clears the refusal and returns the new status);
  - wallet unread;
  - webhook key missing: tracking then relies on the 2-hour sweep.
- [ ] Optional, from Duncit's Tech console (`SR/shiprocket.readiness.ts`): a readiness probe that reads ORDERS,
  COURIERS (a rate lookup from the pickup pincode to itself), PICKUP and WALLET once, read-only. Blockers, worst
  first:
  - `NOT_CONFIGURED`, `LOGIN_REFUSED`;
  - `API_USER_PERMISSIONS` (401/403 per area), `KYC_PENDING` (refusal mentions KYC);
  - `SHIPROCKET_UNREADABLE`, `NO_PICKUP_ADDRESS`;
  - `PICKUP_UNVERIFIED` (blocking when all are unverified);
  - `WALLET_EMPTY`, `WEBHOOK_KEY_MISSING`.

  dashapp should show this as the connection test of the shipping slot.

### Pickup warehouses (`/shipping`, `pickup-locations/`)

- [ ] `storePickupLocations` (network-only) returns `{warehouses: [{warehouse, shiprocket_state, product_count}],
  shiprocket_error, synced_at}`.
  - `shiprocket_state` is one of `READY`, `AWAITING_VERIFICATION`, `NOT_IN_SHIPROCKET`, `UNKNOWN`.
  - `warehouse` holds `{id, review_status, nickname, contact_name, phone, email, address_line1, address_line2, city,
    state, pincode, is_default, shiprocket_registered, shiprocket_error}`.
- [ ] Every read syncs with the courier account (`syncPickupLocations`):
  - every pickup address the account has and we do not is adopted;
  - each warehouse is matched by **nickname** (the name `pickup_location` must carry on every order), and the
    courier's copy of the address is written over ours (a part it left blank does not blank ours);
  - a warehouse the account lacks is `NOT_IN_SHIPROCKET`;
  - when the account cannot be read, rows are still listed as `UNKNOWN` with the reason.
- [ ] Table columns:
  - nickname (+ "Default" chip), city, pincode, products shipping from it;
  - status chip (Ready / Awaiting verification / Not in ShipRocket / Unknown), and ShipRocket's note
    (`shiprocket_error`).

  A count reads "Ready N of total". A hint shows when any address awaits ShipRocket's verification (it is verified
  in their dashboard).
- [ ] Row actions:
  - **Add to ShipRocket** when `NOT_IN_SHIPROCKET` and `review_status` is `APPROVED` → `storeRegisterWarehouse(id)`;
  - **Edit**, disabled once registered, with the tooltip "edit it in ShipRocket";
  - **Delete**, blocked when registered or when products ship from it.
- [ ] Add / edit warehouse (`warehouse-form/*`) → `storeSaveWarehouse(id, input)`:

  | Field | Rule |
  | --- | --- |
  | nickname | `^[\w .-]{2,60}$` |
  | contact_name | required, max 160 |
  | phone | 10 digits |
  | email | required, valid |
  | address_line1 | ≥ 10 characters |
  | address_line2 | optional |
  | city | ≥ 3 characters, not "india" |
  | state | required |
  | pincode | 6 digits |
  | is_default | switch |
- [ ] Server save (`saveDuncitPickup`):
  1. Clean and check the input (`cleanPickupInput`, `pickupProblems`: street ≥ 10 characters, contact name, email,
     plus the courier address rules).
  2. Refuse an edit of a registered address ("change it in ShipRocket, then sync") and a duplicate nickname
     ("A pickup address named X already exists").
  3. Create it on the courier account first (`/settings/company/addpickup`; a nickname it already has is not an
     error), read it back, and only then write our row from what the account holds. A refusal saves nothing.
- [ ] Delete (`storeDeleteWarehouse`):
  - refused when registered ("remove it in ShipRocket, then sync"; the API cannot delete a pickup);
  - refused when `N product(s) ship from this pickup address — move them to another one first`.
- [ ] `storeAdminWarehouses` (the product editor's picker) lists the store's warehouses, default first then by
  nickname: `{id, nickname, city, pincode, is_default, shiprocket_ready}`.

### Needs action (`/shipping/needs-action`, `NeedsActionPage.tsx`)

- [ ] `storeShipmentAlerts` lists up to 200 orders, newest update first, that are not cancelled and are `FAILED`,
  `NDR`, or carry an alert.
- [ ] `ClientTable` columns: order (link), buyer, status chip, reason (`last_error`, else the courier tracking
  status, else `alert_message`).
- [ ] **Retry all failed** is enabled when any row is `FAILED`. After a confirm it calls `storeRetryFailedBookings`:
  - up to 50 failed `SHIP` orders, oldest first, each resumed;
  - it returns `{attempted, booked (now has an AWB), failed (still FAILED)}`, shown in a toast.

### COD remittance (`/shipping/cod`, `CodLedgerPage.tsx`)

- [ ] A period select of 7 / 30 / 90 / 365 days, default 30. The server clamps it to 1–365.
- [ ] `storeCodLedger(days)` reads COD orders created in the window, newest first, up to 1000. Rows:
  `{order_id, order_no, buyer_name, cod_amount, status, awb, delivered_at, collected_at}`.
  - `delivered_at` = the time of the last DELIVERED tracking event, else `updated_at`.
- [ ] Totals card:
  - **COD delivered** = Σ `cod_amount` of `DELIVERED` rows;
  - **Collected** = the part with `collected_at`;
  - **Outstanding** = the difference.
- [ ] `ClientTable` of the rows; a row click opens the order. This is the store's side of the reconciliation, since
  ShipRocket's remittance ledger is not in its public API.

### Serviceable pincodes (`/shipping/pincodes`) (storefront)

- [ ] `storeServiceablePincodesTable(query)` returns rows `{id, pincode, area, city, state, is_active, created_at}`.
  - search: pincode, area, city, state;
  - sort: those plus `is_active` and `created_at`; default `pincode` asc;
  - filters: the same fields (string), `is_active` (boolean), `created_at` (date).
- [ ] Columns: pincode, area, city, state, active chip, created, and actions (edit, delete).
- [ ] Form (`serviceable-pincode-form/*`):
  - a Country → State → City chain (`PincodePlaceFields.tsx`; country default IN; the codes are used for lookup only,
    not stored);
  - pincode, 6 digits; area (max 120); is_active.
- [ ] **Fill with AI** (`PincodeAiFill.tsx`, `usePincodeAiFill.ts`): `aiFillLocationAreas(input {country, state,
  city})` returns JSON `{zones: [{zone_name, pincode}]}`.
  - The first suggestion fills the form; the rest appear in a picker.
  - Suggestions are dropped when the place changes.
  - dashapp: the `ai` slot.
- [ ] Server:
  - `storeSaveServiceablePincode`: non-digits are stripped; it must be 6 digits ("Enter a valid 6-digit pincode");
    texts are trimmed to 120; a unique index refuses a duplicate ("Pincode X is already in the list").
  - `storeDeleteServiceablePincode`: a hard delete.
- [ ] The storefront rule: once any **active** pincode exists, only listed pincodes pass. That covers the shop's
  pincode check, the product page's delivery check and checkout, where the courier is not even asked
  (`quoteStoreShipping` → `isPincodeServed`). An empty list leaves it to the courier.

  The old settings fields `serviceable_pincodes_enabled` and `serviceable_pincodes[]` on the settings document are
  legacy and replaced by this collection.

### dashapp gaps

- [ ] Courier account status, a warehouse register synced with the courier, the alerts queue, the COD ledger and the
  serviceable-pincode list: none exist.
- [ ] Country / state / city data and AI area fill (the `ai` slot exists in Integrations; an extension call to it does
  not).

---

## 7. Returns (`returns`)

**Routes:** `/returns`, `/returns/:id`.
**Source:**
- web: `PG/returns/ReturnsPage.tsx`, `queries.ts`, `return-detail/index.tsx`, `ReturnPanels.tsx`,
  `ReturnPickupPanel.tsx`, `return-detail/return-update/*`;
- server: `STORE/store.return.service.ts`, `STORE/storeReturn.model.ts`, `STORE/store.shipping.service.ts`
  (`bookReturnPickup`, `restockReturn`), `SR/shiprocket.returns.ts`, `STORE/store.emails.ts` (`mailReturnUpdate`).

**Size:** 8 Duncit components.

### Return model

- [ ] A return holds:
  - `return_no` (`RET-` + 6 hex, upper case, unique), `order_id`, `order_no`, `payment_id`;
  - `buyer_id` (null for a guest), `buyer_name`, `buyer_email`;
  - `items[] {product_id, variant_id, name, variant_label, image_url, qty ≥ 1, unit_cost}`;
  - `reason` (required, max 200), `comments` (max 2000), `images[]` (http(s) only, max 6);
  - `status`, `refund_amount`, `refund_mode`, `refunded_at`, `restocked`, `admin_note` (max 2000);
  - `events[] {status, note (max 1000), by, at}`;
  - `pickup {sr_order_id, shipment_id, awb, courier_name, status, tracking_status, last_error, last_synced_at,
    events[]}`;
  - `created_at`, `updated_at`.
- [ ] Moves an operator may make (`NEXT`):
  - `REQUESTED` → `APPROVED` | `REJECTED`
  - `APPROVED` → `PICKUP_SCHEDULED` | `RECEIVED` | `REJECTED`
  - `PICKUP_SCHEDULED` → `RECEIVED` | `REJECTED`
  - `RECEIVED` → `REFUNDED` | `CLOSED`
  - `REFUNDED` → `CLOSED`
  - `REJECTED` → `CLOSED`
  - `CLOSED` → nothing

  The API returns them as `next_statuses`.

### Screen: return list

- [ ] `StoreTable` over `storeReturnsTable(query)`:
  - search: `return_no`, `order_no`, `buyer_name`, `buyer_email`;
  - sort: `return_no`, `order_no`, `buyer_name`, `status`, `refund_amount`, `created_at`, `updated_at`; default
    `created_at` desc;
  - filters: `status` and `refund_mode` (enum), `buyer_email` and `order_no` (string), `created_at` (date).
- [ ] Columns:
  - return number with its date, order number, buyer (`BuyerCell`), email (hidden);
  - units (Σ qty), reason, status (enum chip);
  - refund (money), refund mode (hidden; dashapp drops the column);
  - requested (date).

  A row click opens the return.

### Screen: return page

- [ ] Left column:
  - **Request** panel: lines with image, name, variant and qty × price; the reason; comments; buyer photos as
    thumbnails that open full size;
  - **History**: `EventTimeline` of `events`, showing status, note, by and time.
- [ ] **Next step** form (`return-update/*`), on the right:
  - status: a select of `next_statuses`;
  - note (max 1000), emailed to the buyer and saved as `admin_note`;
  - refund amount (money; prefilled with the estimate);
  - restock checkbox, shown when moving to `RECEIVED` and not yet restocked;
  - moving to `REFUNDED` first shows a warning confirm with the amount and the mode.

  When `next_statuses` is empty the form shows "Closed — nothing left to do".
- [ ] **Pickup** panel (`ReturnPickupPanel.tsx`):
  - courier, AWB, pickup status, tracking status, last error, last synced, and pickup events;
  - **Book pickup** / **Retry pickup** when the status is `APPROVED` or `PICKUP_SCHEDULED` and there is no AWB →
    `storeBookReturnPickup(id)`;
  - **Restock** when the status is `RECEIVED`, `REFUNDED` or `CLOSED` and not yet restocked →
    `storeRestockReturn(id)`;
  - when `REQUESTED`, the note "The pickup is booked once you approve".
- [ ] **Summary** panel: buyer, the order (link to `/orders/:id`), refund (bold), mode, refunded at, restocked
  yes/no, admin note.

### Server

- [ ] `storeUpdateReturn(id, {status, note, refund_amount, refund_mode, restock})`:
  1. Refuse an unknown status, and a move not in `NEXT`: "A <status> return cannot move to <status>".
  2. Note trimmed to 1000. `refund_amount` rounded to 2 decimals, never negative.
  3. `RECEIVED` with `restock` and not yet restocked → restock the items and set `restocked`.
  4. `REFUNDED` → refund (below).
  5. Push an event `{status, note, by: operator email}`.
  6. `APPROVED` → book the reverse pickup (a courier error lands on `pickup.last_error` for a retry).
  7. Email the buyer: template `store-return-update`, subject "Your return <no> — <label>", with the amount text.
     Labels: Requested, Approved, Not approved, Pickup scheduled, Received, Refunded, Closed.
- [ ] Refund limits, checked before any ledger write (`assertWithinOrder`):
  - the order's other `REFUNDED` returns are everything already given back;
  - in all, at most `storeOrderCash(order)` (the coins part is dropped in dashapp): "This order has ₹X left to
    refund";
  - an amount ≤ 0 is refused ("Set the refund amount first").

  The refund is recorded to the original payment through finance (`recordPaymentRefund(payment, amount, "Return <no>
  on order <no>", 'STORE_RETURN')`), and `refunded_at` is set.
- [ ] Reverse pickup (`SR/shiprocket.returns.ts` `bookReturnPickup`):
  - it creates the courier return order (`/orders/create/return`) from the buyer's address to the warehouse the
    order shipped from, with the parcel built from the returned lines;
  - it assigns a return AWB, sets pickup status `PICKUP_SCHEDULED`, and moves an `APPROVED` return to
    `PICKUP_SCHEDULED` ("Courier: X, AWB Y");
  - it never throws; on an error before booking the pickup status is `FAILED`;
  - the server refuses unless the return is `APPROVED` or `PICKUP_SCHEDULED` ("Approve the return before booking its
    pickup").
- [ ] Pickup tracking (webhook and the 2-hour sweep):
  - label → pickup status: CANCEL → `CANCELLED`; DELIVERED (not UNDELIVERED) → `DELIVERED`; PICKED UP / TRANSIT /
    SHIPPED / REACHED → `IN_TRANSIT`; PICKUP → `PICKUP_SCHEDULED`;
  - arrival (`DELIVERED` while `APPROVED` or `PICKUP_SCHEDULED`) moves the return to `RECEIVED` ("Reached the pickup
    address") and emails the buyer.
- [ ] Restock (`storeRestockReturn`): allowed only when `RECEIVED`, `REFUNDED` or `CLOSED` ("Restock a return once it
  has been received"). It runs once and adds the event "Restocked" by "ecomm portal".
- [ ] A buyer's request (storefront; the sibling file has the screen). These rules decide what reaches this list:
  - returns are refused when switched off, before delivery, or after the window closes;
  - the window = delivery time + `return_window_days` (store setting; a product's own `return_window_days`
    overrides it);
  - per line, at most the bought qty minus units already on non-rejected returns;
  - a product marked not returnable is refused;
  - the refund estimate = goods − the order's discount share (`discount_total × goods ÷ items_total`), rounded.

  On creation the buyer is emailed their reference.

### dashapp gaps

- [ ] Return records, the transition table, the refund limit, reverse pickup and restock: none exist.

---

## 8. Customers (`customers`)

**Routes:** `/customers`, `/customers/:email`.
**Source:** `PG/customers/CustomersPage.tsx`, `CustomerDetailPage.tsx`, `queries.ts`; server
`STORE/store.admin.catalog.service.ts` (`customersTable`), `STORE/store.order.service.ts` (`forCustomer`).
**Size:** 3 Duncit components.

- [ ] `storeCustomersTable(query)` folds every order by `buyer_email`, newest first, into:
  - `name` and `phone` (from the newest order);
  - `user_id` (max), `is_guest` = no account;
  - `orders` (count), `cancelled`;
  - `spent` = Σ (`total − discount_total`) over orders not cancelled;
  - `last_order_at`, `first_order_at`.

  It then applies the table query in memory:
  - search: email, name, phone;
  - sort: email, name, orders, spent, `last_order_at`, `first_order_at`; default `last_order_at` desc;
  - filters: `is_guest` (boolean), `orders` and `spent` (number).
- [ ] Columns: buyer (`BuyerCell`), email (hidden), phone, guest chip, orders, cancelled, spent (money), last order,
  first order. A row click opens `/customers/:email` (URL-encoded).
- [ ] The customer page:
  - `storeCustomerOrders(email)`: up to 200 of this store's orders for that email, newest first;
  - stat tiles: orders, cancelled, spent (same rule), last order;
  - a `ClientTable` of the orders (the order columns without the buyer column); a row click opens the order.
- [ ] dashapp: customers should also link to the CRM contact when one exists with the same email (by event, not a
  direct import, per the micro-frontend rule).

---

## 9. Products: list, bulk tools, packaging CSV and the product editor (`products`)

**Routes:** `/products`, `/products/new`, `/products/:id`.
**Source:**
- list: `PG/products/ProductsPage.tsx`, `ProductBulkBar.tsx`, `useProductColumns.tsx`, `queries.ts`,
  `bulk-file/*` (form, types, index);
- packaging: `PG/products/packaging/PackagingCell.tsx`, `PackagingTools.tsx`, `packaging-csv.ts`,
  `packaging-queries.ts`, `bulk-packaging/*` (form, types, index);
- editor: `PG/products/product-editor/index.tsx`, `ProductActions.tsx`, `useSaveProduct.ts`, and
  `product-form/*`: `product.form.tsx`, `product.types.tsx`, `product.input.ts`, `layout.ts`, `index.tsx`,
  `BasicsSection.tsx`, `BrandField.tsx`, `PhotosSection.tsx`, `PricingSection.tsx`, `DiscountHelper.tsx`,
  `VariantsSection.tsx`, `VariantRow.tsx`, `ShippingSection.tsx`, `WarehouseField.tsx`, `ContentSection.tsx`,
  `SeoSection.tsx` (also `RulesSection`), `ShelfSection.tsx`;
- shared: `PKG/forms` `PackagingFields`, `PKG/utils` `parcel.ts`;
- server: `STORE/store.admin.products.service.ts`, `STORE/store.admin.packaging.service.ts`,
  `STORE/storeProduct.model.ts`, `VINV/inventory.packaging.ts`, `STORE/store.admin.resolver.ts`.

**Size:** 34 Duncit components.

The sibling file `products-loyalty-shop.md` covers Duncit's separate Products console and the storefront catalog
engine. This group is the store's own product admin inside the ecomm console.

### Screen: product list

- [ ] Header actions: **Export packaging CSV**, **Import packaging CSV** and **Add product** (→ `/products/new`).
- [ ] Status tabs, kept in the URL (`useTabParam`): **All**, **Draft**, **Published**, **Archived**. A tab other
  than All becomes an external filter `status eq <value>` on the table.
- [ ] `StoreTable` over `storeAdminProductsTable(query)`, table id `ecomm-products`, with row selection; a row click
  opens `/products/:id`. Server rules:
  - search: `product_name`, `sku`, `brand_name`, the store slug and the store title;
  - sort: `product_name`, `sku`, `brand_name`, `price` (unit cost), `inventory_count`, `status`, `featured`,
    `sort_rank`, `sold_count`, `view_count`, `wishlist_count`, `updated_at`;
  - filters: `status`, `featured`, `brand_name`, `pet_type_id` (→ product type), `category_id`, `price`,
    `updated_at`.
- [ ] Columns:
  - image (76 px thumbnail; not sortable or filterable);
  - product: the store title, else the product name, with the SKU under it;
  - SKU (hidden), brand, price (money), MRP (hidden);
  - available: the stock, or "N across M variants" when the product has variants;
  - packaging (`PackagingCell.tsx`): a warning chip "Missing packaging" whose tooltip lists what is missing, else
    the chargeable weight of one unit in kg;
  - status (enum chip DRAFT / PUBLISHED / ARCHIVED);
  - featured, sold, views and wishlists (all hidden), updated (date).
- [ ] **Bulk bar** (`ProductBulkBar.tsx`), shown while rows are ticked: "N selected", then **Publish**,
  **Move to draft**, **Archive**, **File under…** and **Set packaging**. All buttons are disabled while one runs.
- [ ] Bulk status → `storeSetProductStatus(ids, status)`. It returns how many changed, and the toast says
  "Published / Moved to draft / Archived X of N". Products that are not ready to publish are skipped, not failed.
  The selection is cleared after.
- [ ] **File under** (`bulk-file/*`): two multi-selects, product types and categories; at least one pick is required
  ("Choose at least one…"). `storeBulkFile(product_ids, pet_type_ids, category_ids)` **adds** to what each product
  already has (`$addToSet`), never replacing it. The toast gives the count.
- [ ] **Set packaging** (`bulk-packaging/*`) → `storeBulkSetPackaging(product_ids, input)`:
  - every field is optional; a blank one keeps what each product has;
  - fields: weight kg, length / breadth / height cm (each within `PACKAGING_LIMITS` when filled), package type
    (blank / BOX / POLYBAG / ENVELOPE / OTHER), HSN (`^\d{4,8}$` or blank), fragile, liquid, shelf-life days (whole);
  - a ticked flag is set on every product; an unticked flag is left alone;
  - the server refuses an input with nothing filled.
- [ ] **Export packaging CSV** (`PackagingTools.tsx`, `packaging-csv.ts`): `storePackagingExport(product_ids: null)`
  gives one row per product and per variant, archived products excluded, up to 5000. It downloads
  `store-packaging.csv` with these columns:
  - editable: `sku`, `weight_kg`, `length_cm`, `breadth_cm`, `height_cm`, `package_type`, `hsn_code`, `is_fragile`,
    `is_liquid`, `shelf_life_days`;
  - read-only context: `product_name`, `variant_label`, `chargeable_weight_kg`, `missing` (joined with "; ").

  Values never entered are written as blank cells.
- [ ] **Import packaging CSV**:
  - rows without a SKU are skipped; a blank cell keeps what is saved;
  - flags accept true/yes/1 and false/no/0; `package_type` is upper-cased and ignored if unknown;
  - no rows → "The file has no rows";
  - `storeImportPackaging(rows)` matches each row by SKU (product or variant) and returns `{updated, errors[{row,
    sku, message}]}`; row numbers count the header as row 1;
  - the toast says "Updated X, failed Y". When any row failed, a dialog lists "Row N (SKU)" with the reason and stays
    open until closed. The table is refetched.

### Screen: product editor

- [ ] Header (`product-editor/index.tsx`):
  - back link to Products;
  - title: the store title, else the name, else "New product"; eyebrow: the SKU;
  - for a saved product, its status chip, plus **View on store** while it is published and has a slug.

  A missing id shows "Not found". The form is keyed by product id, so it remounts on a switch.
- [ ] Layout: a left column (8/12) with Basics, Photos, Pricing, Variants, Shipping & packaging, Content and SEO; a
  right column (4/12) with Shelf and Buying rules.
- [ ] **Action bar** (`ProductActions.tsx`), sticky at the bottom. Every button validates the page and saves it as
  the status it names (`storeSaveProduct(id, input, status)`):

  | State | Buttons, left to right (the main one last) |
  | --- | --- |
  | new | Save draft, Publish |
  | DRAFT | Archive, Save draft, Publish |
  | PUBLISHED | Archive, Move to draft, Save |
  | ARCHIVED | Restore (to draft) |

  While one runs, the others are disabled. The toast is "Saved as draft / Saved and published / Archived". The
  server's refusal (the publish checklist, a taken SKU) is shown as the error. After a save the form resets to what
  the server kept (a minted SKU, a free slug), and a new product moves to `/products/:id`.
- [ ] Only the name is required by the form. A draft saves whatever is filled in, and the server checks the rest on
  publish.
- [ ] **Basics** (`BasicsSection.tsx`, `BrandField.tsx`):
  - name (required, max 200);
  - SKU (max 60; hint: left blank, one is minted);
  - brand: a select of the store's brands, or "No brand"; a switched-off brand is still listed, marked "(off)";
  - a **Manage brands** link that opens `/brands` in a new tab, so the edit is not lost;
  - short description (max 500; 2 rows) and description (max 10000; 5 rows).
- [ ] **Photos** (`PhotosSection.tsx`): an ordered image list of up to 20. The first photo is the cover on every card.
- [ ] **Pricing** (`PricingSection.tsx`, `DiscountHelper.tsx`):
  - with no variants: price (needed to publish), MRP (hint: what the price is compared against), stock (whole), and
    the discount helper;
  - with variants: an info alert "Priced by its variants" replaces those fields;
  - always: offer text (max 80) and the low-stock alert threshold (whole).
- [ ] The discount helper is a shortcut, not a saved value:
  - typing a percentage (0–100) sets the price to `round(MRP × (1 − pct / 100), 2)`;
  - it is disabled until an MRP is entered ("Enter an MRP first");
  - it shows "Currently N % off" when the price is below the MRP.
- [ ] **Variants** (`VariantsSection.tsx`, `VariantRow.tsx`): optional; up to 60.
  - "Varies by" (`variant_option`, max 40) is shown once any variant exists;
  - each row is a card "Variant N" with move up / move down / remove, and:
    - option label (max 60), SKU (max 60), price, MRP, stock (whole);
    - its own packed parcel (weight and L/B/H; blank values fall back to the product's);
    - its own photos, up to 12;
  - a row's id is kept on save, so carts holding the old variant stay valid; a new row has no id and the server
    mints one;
  - a row left empty (no label, SKU, price or stock) is dropped on save.
- [ ] **Shipping & packaging** (`ShippingSection.tsx`, `WarehouseField.tsx`, `PKG/forms` `PackagingFields`):
  - the ship-from warehouse (needed to publish): each option shows "nickname · city · pincode", with "ready" / "not
    ready with the courier" and "default" under it;
  - with no warehouses, an info alert points to Shipping; picking one the courier cannot collect from shows a
    warning;
  - packaging: weight kg, L / B / H cm, package type (default BOX), HSN (`^\d{4,8}$`, needed to publish), fragile,
    liquid, shelf-life days, with presets and the chargeable-weight readout.
- [ ] **Content** (`ContentSection.tsx`):
  - highlights: up to 12 rows of text (max 200);
  - specifications: up to 40 rows of label (60) and value (200); a row missing either half is dropped;
  - ingredients (max 4000, multiline; dashapp `composition`: ingredients or materials);
  - two rich-text fields with AI help. In Duncit these are the "feeding guide" and "care instructions"; in dashapp
    they become a generic "usage guide" and "care instructions";
  - FAQs: up to 20 rows of question (200) and answer (2000, multiline); a half-written FAQ is dropped.
- [ ] **SEO** (`SeoSection.tsx`):
  - SEO title (120) and description (320) (`SeoFields`, with a search-result preview);
  - search keywords (max 1000, comma or newline separated);
  - video URL (a link).
- [ ] **Shelf** (`ShelfSection.tsx`), right column:
  - store title (max 150; hint: shown instead of the name on the store);
  - slug (max 120; blank = from the name);
  - badge (max 40), sort rank (whole; higher shows first), featured switch;
  - filing: product types (multi), categories (multi);
  - one multi-select per active filter, offering its options. It is free-solo: a typed value becomes a new option of
    that filter. With no filters, "No filters yet".
- [ ] **Buying rules** (`RulesSection`):
  - cash on delivery available (default on for a new product), returnable (default on);
  - return window in days (blank = the store default), max per order (0 = no limit).

### Server rules (`STORE/store.admin.products.service.ts`)

- [ ] Save:
  1. The name is required.
  2. SKU: a typed SKU is upper-cased and must be unique, else "SKU X is already used". A blank one is minted as
     `PET-XXXXXX` (dashapp: a per-store prefix setting).
  3. The brand must exist. The warehouse must be one of the store's own and active.
  4. Packaging is checked against `PACKAGING_LIMITS`, and `assertMrp`: the MRP is ≥ the price; 0 means no MRP.
  5. Variants: at most 60, each keeping its id. The product's price = the lowest variant price; its stock = the sum
     of variant stock.
  6. Slug: `freeSlug`, unique among published products (adding -2, -3 …). A typed slug that clashes is an error.
  7. Filter values not yet offered are added to that filter's options.
  8. Caps: highlights 12, specs 40, FAQs 20 (200/2000), keywords 30, badge 40, offer text 80. The video URL must be
     a link. A null return window means the store default.
  9. `listed_at` is set the first time the product is published.
- [ ] `publishGaps`, refused as one message listing everything still missing:
  - a price;
  - a name and a price on every variant, plus the variant option name;
  - a photo, a category, a pickup address (warehouse), a brand;
  - packaging (HSN and every dimension gap, per variant, falling back to the product's).
- [ ] `storeAdminProduct(id)` returns the full record, including `packaging_missing[]` and the chargeable weight per
  unit, for the editor and the list.
- [ ] Counters shown in the list: `sold_count` (raised on order, lowered on restock, never below 0), `view_count`
  (`storeRecordView` from the storefront; not an MCP tool), `wishlist_count` (`storeToggleWishlist`).
- [ ] Packaging bulk set fills only the filled fields. Import matches by SKU and reports errors per row.

### dashapp gaps

- [ ] The engine has no repeatable rows (variants, highlights, specs, FAQs), no ordered image list, no rich text, no
  free-solo multi-select that adds options, and no product status workflow with a publish checklist. These are
  needed in `ui` and `engine` first (see the shared needs).
- [ ] CSV export/import with per-row errors, bulk set and bulk add-to-set: none exist as engine actions.

---

## 10. Catalog structure: product types, categories, brands, filters (`taxonomy`)

**Routes:** `/pet-types` (dashapp: `/product-types`), `/categories`, `/brands`, `/filters`.
**Source:**
- web: `PG/pet-types/PetTypesPage.tsx`, `pet-type-form/*`; `PG/categories/CategoriesPage.tsx`, `category-form/*`;
  `PG/brands/BrandsPage.tsx`, `brand-form/*`; `PG/filters/FiltersPage.tsx`, `facet-form/*`;
- shared: `EP/components/ListEditorPage.tsx`, `useListEditor.ts`, `RowMeta.tsx`, `ReorderList/`, `EP/lib/rules.ts`
  (`identity`, `seo`), `EP/lib/taxonomy.ts` (`flattenCategories`, `siblingIds`), `EP/queries/useTaxonomyOptions.ts`,
  `EP/queries/taxonomy.ts`;
- server: `STORE/store.admin.merch.service.ts`, `STORE/storeTaxonomy.model.ts` (product types,
  categories, facets and brands).

**Size:** 16 Duncit components.

Every page here is a `ListEditorPage` (group 2): an ordered list with move up / move down, edit and delete per row, an
**Add** button opening a form dialog, a delete confirm, and a reorder that saves the whole order
(`storeReorder*(ids)`, which sets `sort_order` = index).

### Product types (Duncit: pet types)

- [ ] Row: thumbnail (icon, else image), name, `RowMeta` (slug and an "Inactive" chip when off), and a chip
  "N categories".
- [ ] Form (`StorePetTypeInput`):
  - name (form max 80, server 60), slug (80; blank = from the name), description (form 1000, server 500);
  - icon URL, image URL (links), active (default on);
  - categories (multi): the categories this type shows.
- [ ] Server:
  - slug unique (`uniqueSlug`);
  - `category_ids` are synced both ways with each category's `pet_type_ids`;
  - delete is refused while any product is filed under the type ("N products are filed under X").

### Categories

- [ ] The page shows the tree flattened: each parent followed by its children, indented by depth. Moving a row
  reorders it only among its siblings.
- [ ] Row: thumbnail (image, else banner), name, `RowMeta`, and a "Not in menu" chip when `show_in_menu` is off.
- [ ] Form (`StoreCategoryInput`), strict:
  - name, slug, description;
  - SEO title (required, form 120, server 160) and SEO description (required, 320);
  - parent (required): "Top level" (sentinel `ROOT` → null) or a category;
  - product types (at least one);
  - image (required link) and banner (required link);
  - active and show in menu (both default on).
- [ ] Server:
  - a category cannot be its own parent; the parent must exist;
  - limits: name 80, slug 120, description 2000;
  - delete is refused while it has sub-categories or products.

### Brands

- [ ] Row: logo thumbnail, name, `RowMeta`.
- [ ] Form (`StoreBrandInput`): name (80), slug (server 100), description (server 2000), logo URL, tagline (form 120,
  server 160), active (default on).
- [ ] Server: slug unique; delete is refused while any product uses the brand. The storefront's `/brand/:slug` page
  and `storeBrands` list read these (sibling file).

### Filters (facets)

- [ ] Row: name, `RowMeta`, and the option labels joined with " · ".
- [ ] Form (`StoreFacetInput`):
  - name (required, 60), slug (80), active;
  - options: a repeatable list of label (required, 60) and slug (80), at least one ("Add at least one option").
- [ ] Server:
  - option slugs are made from the labels when blank;
  - deleting a filter pulls its values from every product (`$pull facet_values`);
  - the product editor's free-solo entries add new options here (group 9).

### dashapp gaps

- [ ] An ordered list editor with tree depth and sibling-only moves, delete guards that count dependants, and
  two-way link sync between two entities: the engine has refs but none of these rules.

---

## 11. Collections: hand-picked and rule-built shelves (`collections`)

**Routes:** `/collections`, `/collections/new`, `/collections/:id`.
**Source:** `PG/collections/CollectionsPage.tsx`, `modes.ts`, `queries.ts`, `collection-editor/index.tsx`,
`SmartRules.tsx`, `CollectionPreview.tsx`, `collection-form/*` (form, types, index); `EP/components/ProductPicker`;
server `STORE/store.admin.merch.service.ts`, `STORE/storeMerch.model.ts` (`StoreCollection`), `STORE/store.catalog.service.ts`
(`search`).
**Size:** 9 Duncit components.

- [ ] List (`ListEditorPage`):
  - row: image thumbnail, name, `RowMeta`, a mode chip ("Hand-picked" / "Rule-built"), and "N products" for a
    hand-picked one;
  - **Add** goes to `/collections/new` and **Edit** goes to `/collections/:id` (a full page, not a dialog);
  - reorder and delete work as in group 10.
- [ ] Editor page:
  - header: back link, the name (or "New collection"), **View on store** while active, and **Save** (submits the
    form by id);
  - saving refetches the list and the preview; a new collection moves to its own address.
- [ ] Left column (7/12):
  - **Details**: name, slug, description (`IdentityFields`), image, banner, active;
  - **Products**: the mode radio. **Hand-picked** ("Exactly the products you pick, in your order") shows the
    `ProductPicker` (search through `storeAdminPickerProducts`, up to 500, ordered). **Rule-built** ("Every listed
    product that matches all the rules below") shows `SmartRules`;
  - **SEO**: title (120) and description (320).
- [ ] Smart rules (`SmartRules.tsx`). A product must match every rule that is set; an empty rule does not narrow
  anything:
  - product types, categories (a parent includes its children), brands (multi-selects);
  - tags (comma separated, up to 30);
  - minimum discount % (≤ 100; blank = none), maximum price (blank = none);
  - featured only, in stock only.
- [ ] Right column (5/12, sticky): **Preview** (`CollectionPreview.tsx`):
  - `storeAdminCollectionPreview(slug)`, which is the storefront's own search with the collection and a limit of 48,
    so unlisted products are left out exactly as a shopper would see;
  - a count, then rows of image, title, brand and price, with an "Out of stock" chip;
  - a refresh button; before the first save, "Save to see a preview".
- [ ] Server:
  - name 100 and slug 120 (unique);
  - `product_ids` up to 500;
  - rules as above, `min_discount_pct` ≤ 100;
  - deleting a collection clears the section links that pointed to it (`collection_id` → null).

---

## 12. Storefront content: page sections, header and footer, pages, occasions (`storefront-content`) (storefront)

**Routes:** `/sections/home`, `/sections/deals`, `/sections/header-footer` (an unknown tab redirects to
`/sections/home`), `/pages`. Occasions are new in the ecomm console (Duncit edits them in its Marketing console).
**Source:**
- sections: `PG/sections/SectionsPage.tsx`, `sections-tabs.ts`, `HeaderFooterPanel.tsx`,
  `header-footer-form/*` (form, types, index);
- builder: `PG/home-page/HomePageBuilder.tsx`, `section-kinds.ts`, `image-presets.ts`, `queries.ts`, and
  `home-section-form/*`: `home-section.form.tsx`, `home-section.types.tsx`, `home-section.rules.ts`,
  `home-section.input.ts`, `SectionKindFields.tsx`, `ProductSliderFields.tsx`, `SectionItemsEditor.tsx`,
  `CollectionSelect.tsx`, `useLinkOptions.ts`, `index.tsx`;
- pages: `PG/pages/PagesPage.tsx`, `page-form/*` (form, types, index);
- server: `STORE/store.admin.merch.service.ts` (sections, pages, occasions), `STORE/storeMerch.model.ts` (`StoreHomeSection`),
  `STORE/storePage.model.ts`, `STORE/storeSettings.model.ts` (`occasions`, nav and footer links),
  `STORE/store.admin.links.service.ts` (link targets; `isStoreLink` is checked in the merch service).

**Size:** 24 Duncit components.

### Page sections builder (`HomePageBuilder.tsx`)

- [ ] The tab strip (Home, Deals, Header & footer) lives in the path, so a reload or a shared link lands on the same
  tab. Each page tab is a `ListEditorPage` over `storeAdminSections(page)`, keyed by page, so switching tabs closes
  any dialog.
- [ ] Extra action: **View on store** (the home page or `/deals`).
- [ ] Row: the section title (else the kind name), a kind chip, an "Inactive" chip, and the schedule
  "From <start | now> to <end | forever>" when either date is set. Rows reorder, edit and delete as in group 10.
- [ ] Section kinds (`section-kinds.ts`), each with a one-line hint in the picker:

  | Kind | What it shows |
  | --- | --- |
  | `HERO_SLIDER` | Full-width banner slides at the top, each with its own link |
  | `PET_TYPES` (dashapp: `PRODUCT_TYPES`) | A row of the store's product types; tiles optional |
  | `CATEGORY_GRID` | Category tiles: the ones picked, or the top level |
  | `CATEGORY_ICONS` | A row of round category icons: picked, or the top level |
  | `COLLECTION_CAROUSEL` | A sliding row of one collection's products |
  | `PRODUCT_SLIDER` | A sliding row of products from a chosen source |
  | `FLASH_SALE` | A countdown sale with discount tabs, storewide or for one collection |
  | `PROMO_BANNERS` | Side-by-side promotional tiles, each with its own link |
  | `RANGE_SHOWCASE` | Large picture-and-words cards that lead into a range |
  | `BRANDS` | A row of the store's brands |
  | `USP_STRIP` | Short reasons to shop here: delivery, returns, support |
  | `NEWSLETTER` | An email sign-up box |
  | `FREE_DELIVERY` | A strip saying when delivery is free, with an optional button |
  | `PAGE_INTRO` | A heading block: title, subtitle, an optional small line and button |

  `EARN_PROMO` ("Earn with Duncit") is dropped (see Skipped).
- [ ] Kind groups that drive the form:
  - item kinds (the operator writes slides or tiles): `HERO_SLIDER`, `PROMO_BANNERS`, `USP_STRIP`, `PET_TYPES`,
    `RANGE_SHOWCASE`, `FREE_DELIVERY`, `PAGE_INTRO`;
  - with a separate phone picture: `HERO_SLIDER`, `PROMO_BANNERS`;
  - items optional (the store fills the band itself): `PET_TYPES`, `FREE_DELIVERY`, `PAGE_INTRO`;
  - button-only, one item with only some fields: `FREE_DELIVERY` (`cta_label`, `link`) and `PAGE_INTRO` (`eyebrow`,
    `cta_label`, `link`);
  - category kinds: `CATEGORY_GRID`, `CATEGORY_ICONS`.
- [ ] Section form (`home-section.form.tsx`), a medium dialog:
  - kind: a select whose options show name and hint;
  - title (120). For `FREE_DELIVERY` the hint says "blank shows the built-in line; write {amount} where the
    threshold goes";
  - subtitle (240);
  - starts at (datetime; blank = now) and ends at (datetime; blank = forever; required for `FLASH_SALE`);
  - active;
  - then the kind's own fields.
- [ ] Kind fields (`SectionKindFields.tsx`):
  - item kinds → the items editor;
  - `FLASH_SALE` → a collection select (or "Whole store") and discount tiers (required; whole numbers 1–90, comma
    separated);
  - `PRODUCT_SLIDER` → the slider fields;
  - `COLLECTION_CAROUSEL` → a collection (required) and a product limit;
  - category kinds → a categories multi-select (none = the top level);
  - other kinds → "Nothing else to set".
- [ ] Product slider (`ProductSliderFields.tsx`). The source is one of:
  - `MANUAL`: a product picker with a strip, up to 48, at least one;
  - `COLLECTION`: a collection, required;
  - `CATEGORY`: one category, required;
  - `BESTSELLING`, `NEWEST`, `DISCOUNT`, `FEATURED`.

  Plus a product limit of 1–48 (default 12).
- [ ] Items editor (`SectionItemsEditor.tsx`):
  - a repeatable list of up to 24 items (1 for button-only kinds);
  - fields: image, phone image (only for the two kinds), eyebrow (40), title (120), subtitle (240), button label
    (40), link (a store path or https link);
  - kind hints over the list, e.g. product types: "Add tiles to choose each picture and link; leave empty to list
    them automatically";
  - the empty text says "none yet" or "the store fills this itself".
- [ ] Image presets (`image-presets.ts`). An upload is resized to the slot first; photos fill their box (cover),
  icons and artwork are fitted whole on a transparent canvas (contain):

  | Kind | Image | Phone image |
  | --- | --- | --- |
  | `HERO_SLIDER` | 1600×640 cover | 900×900 cover |
  | `PROMO_BANNERS` | 1200×500 cover | 900×900 cover |
  | `USP_STRIP` | 160×160 contain | – |
  | `PET_TYPES` | 640×640 contain | – |
  | `RANGE_SHOWCASE` | 1200×640 contain | – |

  A payment badge in the footer is 160×64 contain.
- [ ] Link picker (`useLinkOptions.ts`): grouped options with typed paths still allowed.
  - **Store pages**: `/`, `/shop`, `/deals`, `/brands`, `/wishlist`, `/cart`, `/track`, `/contact`, `/autoship`,
    `/pages/shipping`, `/pages/returns`, `/pages/terms`, `/pages/about`;
  - then, from `storeAdminLinkTargets`, every live product type (`/pet/:slug`, dashapp `/type/:slug`), category
    (`/c/:slug`), collection (`/collections/:slug`), brand (`/brand/:slug`) and page (`/pages/:slug`);
  - one row per path; fetched once and cached; on error only the fixed pages are offered.
- [ ] Cross-field rules (`home-section.rules.ts`):
  - a carousel needs a collection;
  - a slider needs what its source needs;
  - a flash sale needs an end and at least one tier;
  - an end must be after its start.
- [ ] Input shaping (`home-section.input.ts`): only the fields the chosen kind uses are sent.
  - The collection goes for a carousel, a flash sale, or a slider sourced from a collection.
  - Categories go for the category kinds, or a slider sourced from a category (its one id).
  - Items go only for item kinds. Button-only kinds send their first item, trimmed to their fields, and the phone
    picture is dropped for other kinds.
  - Tiers go only for a flash sale; manual product ids only for a manual slider.
- [ ] Server (`saveSection`):
  - kind and page are validated (`HOME` or `DEALS`); a flash sale needs `ends_at`;
  - tiers are whole numbers 1–90, up to 8;
  - `product_limit` 1–48 (default 12); `product_source` defaults to `COLLECTION`; `product_ids` up to 48;
  - items up to 24, each link checked by `storeLink`;
  - a new section's `sort_order` is the count, so it goes last.

### Header & footer tab (`HeaderFooterPanel.tsx`)

- [ ] It is saved on the store settings with patch semantics: only these fields are sent, and every other setting
  is left as it is.
- [ ] Fields:
  - announcement bar: on/off, text (200), link;
  - phone home greeting (80);
  - header links and footer links: up to 12 each, each a label (required, 40) and a store link (required).

  A row missing either half is refused, and the server drops one too.

### Pages (`/pages`)

- [ ] An info notice "Built-in pages": shipping, returns, terms and about are edited under Settings › Pages (with a
  link to `/settings?selectedtab=pages`). This list is for every other page.
- [ ] Row: title, `RowMeta`, and a "Not in footer" chip. Ordered; the order is the footer order.
- [ ] Form: title (required, 120), slug (120), content (rich text with AI help; server max 100000), show in footer
  (default on), active (default on), SEO title and description.
- [ ] The storefront serves `/pages/:slug` (`storePage`) and adds active pages to the footer and the sitemap (sibling
  file).

### Occasions (festive windows)

- [ ] dashapp screen: an ordered list editor inside Storefront, saved with `storeSaveOccasions` (replaces the whole
  list); read with `storeOccasions`. Duncit lets Marketing and City admins edit them too; dashapp lets Ecomm
  managers, and Marketing later through tools.
- [ ] Fields:
  - label (required, 60), slug (60; from the label, made unique with -2);
  - theme: one of `STORE_OCCASION_THEMES` (NONE, DIWALI, HOLI, DUSSEHRA, NAVRATRI, … CHRISTMAS, NEW_YEAR,
    VALENTINES_DAY …; 34 in all; dashapp keeps the list as data so a client can add their own);
  - effects on/off (default on), greeting (80);
  - starts at and ends at (both required; the end after the start);
  - logo, favicon and background image URLs;
  - background colour (hex `#RGB` or `#RRGGBB`), announcement text (200);
  - active, sort order.
- [ ] Up to 24. Errors name the occasion: "Give occasion N a name", "Set when X starts and ends", "X must end after
  it starts", "The background colour of X must be a hex colour", "Choose a theme for X". The storefront swaps logo,
  favicon, background and greeting while one is live.

### dashapp gaps

- [ ] The `website` portal has pages, navigation and sites, but no section builder with kinds, schedules, image
  presets or link targets, and its records are not tied to an ecomm catalog. Decide whether ecomm owns its storefront
  sections or lends them to `website` through events. The rule against direct cross-coupling says ecomm owns them.

---

## 13. Reviews moderation (`reviews`) (storefront)

**Route:** `/reviews`.
**Source:** `PG/reviews/ReviewsPage.tsx`, `queries.ts`, `review-reply/*` (form, types, index); server
`STORE/store.admin.catalog.service.ts` (`reviewsTable`, `deleteReview`, `replyReview`), the product review model.
**Size:** 5 Duncit components.

- [ ] `StoreTable` over `storeReviewsTable(query)`, only for reviews on the store's own products:
  - search: comment and reviewer name;
  - sort: rating, `created_at`, `user_name`; default `created_at` desc;
  - filters: rating (number), `created_at` (date).
- [ ] Columns:
  - product (the store title, else the name);
  - reviewer;
  - rating (read-only stars);
  - comment (wraps);
  - the seller's reply (or —);
  - created;
  - actions: **Reply** (a reply icon; "Reply to X") and **Delete** ("Delete review by X", with a confirm).
- [ ] Reply dialog: reply text, required, max 1000 → `storeReplyReview(id, reply)`. It sets `seller_reply` and
  `seller_reply_at`; an empty reply is refused ("Write the reply first"). The toast is "Reply posted"; the table
  refetches.
- [ ] Delete → `storeDeleteReview(id)`, a hard delete ("Review not found" when gone).
- [ ] Buyers write reviews on the storefront with `storeSubmitReview`; the rules are in the sibling file. Reviews are
  read there with `storeProductReviews`, with the seller's reply shown under each.
- [ ] dashapp gap: no reviews entity. It also needs a moderation event (`ecomm.review.created`) so Support or
  Marketing can watch.

---

## 14. Marketing: coupons, abandoned carts, back-in-stock alerts, autoship (`marketing`)

**Routes:** `/coupons`, `/carts`, `/stock-alerts`, `/autoship`.
**Source:**
- web: `PG/coupons/CouponsPage.tsx`, `useCouponColumns.tsx`, `queries.ts`, `coupon-form/*` (form, types, index);
  `PG/carts/CartsPage.tsx`, `queries.ts`; `PG/stock-alerts/StockAlertsPage.tsx`, `queries.ts`;
  `PG/autoship/AutoshipPage.tsx`, `SubscriptionActions.tsx`, `queries.ts`;
- server: `STORE/store.admin.catalog.service.ts` (coupons, carts, alerts), `FINM/coupon/coupon.service.ts`
  (`tableForScope`, `evaluate`), `STORE/store.scheduler.ts`, `STORE/store.autoship.service.ts`,
  `STORE/store.emails.ts`.

**Size:** 13 Duncit components.

### Coupons (`/coupons`)

- [ ] `StoreTable` over `storeCouponsTable(query)` (`couponService.tableForScope('STORE', query)`), default sort
  `created_at` desc, with **Add coupon** in the header.
- [ ] Columns:
  - code (monospace, bold), description;
  - discount (N %);
  - applies to: "Whole store" or "N products";
  - valid from, valid until (dates);
  - minimum order (money), used, max uses ("Unlimited" when null), per buyer (hidden; "Unlimited" when null);
  - active chip, created;
  - actions: edit, and delete (confirm, named by the code).
- [ ] Form (`coupon-form/*`), a medium dialog:
  - code: `^[A-Za-z\d_-]{3,30}$`, stored upper-case;
  - description (200);
  - discount % (required, more than 0, at most 100);
  - minimum order (blank = none);
  - valid from (datetime; blank = now) and valid until (datetime; blank = no end), with until ≥ from;
  - max uses and per-buyer limit (whole numbers; blank = unlimited);
  - active (default on);
  - products: a `ProductPicker` of up to 100; none = the whole store.

  The input always sends `scope: 'STORE'`.
- [ ] Server:
  - the scope is forced to STORE, and update and delete only touch STORE coupons ("Store coupon not found");
  - a duplicate code → "A coupon with this code already exists".
- [ ] Evaluation at checkout (`couponService.evaluate`; sibling file for the full checkout):
  - the coupon is active and within its window, and the order meets the minimum;
  - `max_uses` is not reached;
  - `per_user_limit` is counted over SUCCESS payments and booked COD orders; a guest is counted by email;
  - the discount is on goods, floored to whole currency;
  - a product-scoped code discounts only those lines.
- [ ] dashapp overlap: `portals/marketing` has a coupons module (`Coupons.tsx`). Either ecomm reads Marketing's
  coupons through an event or tool contract, or it keeps its own store-scoped coupons. Store-only scope, product
  scope, per-buyer limits and the evaluation rules are missing in both.

### Abandoned carts (`/carts`)

- [ ] Tabs in the URL: **Abandoned** (default) and **All**. `storeCartsTable(query, abandoned_only)`:
  - only carts with items;
  - abandoned = idle more than 1 hour;
  - search: email, phone;
  - sort: email, `last_activity_at`, `reminded_at`, `created_at`; default `last_activity_at` desc;
  - filters: email (string), `last_activity_at` (date).
- [ ] Columns:
  - shopper (`BuyerCell`: email with a guest marker), phone;
  - items (product names joined), units, value (money);
  - last active, reminded at, created;
  - action **Remind**, disabled without an email.
- [ ] Remind → `storeRemindCart(id)`:
  - it needs an email and items;
  - it sends the mail `store-cart-reminder` with the items and a link back to the cart, and sets `reminded_at`;
  - the toast is "Reminder sent to X".

  There is no automatic cart reminder in Duncit. dashapp should add an optional scheduled one (setting: hours idle,
  at most one reminder per cart).

### Back-in-stock alerts (`/stock-alerts`)

- [ ] `storeStockAlertsTable(query)`:
  - search: email;
  - sort: email, `created_at`, `notified_at`; default `created_at` desc;
  - filters: `notified_at` (date), email (string).
- [ ] Columns:
  - email, product;
  - variant (hidden; the variant id or —; dashapp shows the variant label);
  - status chip "Notified" / "Waiting";
  - subscribed (date), notified at.
- [ ] **Send now** in the header → `storeSendBackInStock()`, which runs the scheduler's pass at once. The toast is "N
  emails sent".
- [ ] The pass (also every 30 minutes):
  - up to 200 pending alerts;
  - only for a product that is PUBLISHED with stock above 0 (the variant's, when the alert names one);
  - mail `store-back-in-stock` with the product link, then stamp `notified_at`.

  Shoppers subscribe on the product page (`storeSubscribeStockAlert`, sibling file).

### Autoship (subscribe and save) (`/autoship`)

- [ ] Header chip from the settings:
  - "On, N % off" (success colour) when `autoship_enabled`;
  - "Off" otherwise.
- [ ] `StoreTable` over `storeSubscriptionsTable(query)`:
  - search: buyer name, buyer email, product name, last order number;
  - sort: buyer name, product name, `frequency_weeks`, `next_run_at`, `run_count`, status, `created_at`; default
    `next_run_at` ascending;
  - filters: status and mode (enum), buyer email (string), `next_run_at` and `created_at` (date).
- [ ] Columns:
  - buyer (name over email), product ("name · variant · ×qty");
  - frequency ("Every N weeks");
  - mode: `COD_AUTO` = places a COD order itself, `REMIND` = emails the buyer to order;
  - status chip: ACTIVE (success), PAUSED (warning), CANCELLED (default);
  - next run, last run, last order, runs, failures, email (hidden), created;
  - actions.
- [ ] Actions (`SubscriptionActions.tsx`):
  - none for a cancelled plan;
  - otherwise **Pause** (or **Resume** when paused) and **Cancel plan** (error colour);
  - cancel asks first: "Cancel X's plan?", "No more <product> deliveries…", with the buttons "Cancel plan" and "Keep
    plan";
  - each calls `storeAdminSetSubscriptionStatus(id, status)`, and the toast says "Resumed / Paused / Cancelled".
- [ ] Server (`STORE/store.autoship.service.ts`):
  - **set status**: CANCELLED clears `next_run_at`. ACTIVE resets the failure count and moves `next_run_at` to now if
    it is in the past.
  - **due runner**: every 30 minutes, after the back-in-stock pass, up to 100 due plans.
    - `REMIND` mails `store-autoship-due`.
    - `COD_AUTO` books a COD order (`bookCycle`). It needs the store open, COD on, the address serviceable and no COD
      block; the autoship discount applies.
    - A failure retries the next day. After 3 failures the plan is PAUSED.
    - Events are kept per plan, at most 50.
  - **plan limits**: qty 1–99, frequency 1–26 weeks and one of the store's frequencies.
  - Buyers create, change, pause, skip, cancel and "order now" on the storefront (sibling file).

### dashapp gaps

- [ ] A cluster-safe scheduler for the 30-minute pass. The engine has only internal intervals.
- [ ] Transactional email templates through Integrations from an extension: `store-cart-reminder`,
  `store-back-in-stock`, `store-autoship-due`.

---

## 15. Payment logs (`payment-logs`)

**Route:** `/logs/payments`.
**Source:** `PG/logs/PaymentLogsPage.tsx`, `usePaymentColumns.tsx`, `queries.ts`; server
`FINM/payment/payment.service.ts` (`tableForStore`), through `storePaymentsTable` in `STORE/store.admin.resolver.ts`.
**Size:** 3 Duncit components.

- [ ] `StoreTable` over `storePaymentsTable(query)`: every payment the store took (online, cash on delivery,
  refunds), fixed to the store's own slice. Default sort `created_at` desc.
- [ ] Columns:
  - when (created);
  - buyer: name over email;
  - gateway, total (money, in the payment's own currency symbol);
  - status chip: PENDING (warning), SUCCESS (success), FAILED (error), REFUNDED (info);
  - IDs, each under its own label: gateway payment id, gateway order id, gateway refund ids, our reference (marked
    as ours, since it never matches the gateway's dashboard), invoice number;
  - paid at;
  - coupon (hidden).

  The coins column is dropped (see Skipped).
- [ ] dashapp overlap: `portals/finance` has `payments`, `failed-payments` and `refunds` modules. The ecomm console
  should show a store-filtered view of Finance's records, filled by events from checkout and refunds. It should not
  keep a second ledger. Gap: Finance rows carry no source tag ("ecomm store") or gateway ids yet.

---

## 16. Support link-out (`support`)

**Route:** `/support`.
**Source:** `PG/support/SupportPage.tsx`; server `storeCreateSupportTicket` (storefront contact form) in
`STORE/store.resolver.ts`.
**Size:** 1 Duncit component.

- [ ] A page with two cards:
  1. **How store tickets are tagged**: shopper tickets raised on the store's Contact page land in the Support
     console tagged with the store as their source. The button **Open the support console** opens
     `<support>/tickets?source=STORE` in a new tab.
  2. **The contact page**: explains what the store's `/contact` form collects. The button **Open the contact page**
     opens it in a new tab.
- [ ] The ticket itself is created by `storeCreateSupportTicket` (name, email, phone, order number, subject,
  message) with source STORE.
- [ ] dashapp: `portals/support` owns tickets. Ecomm sends an event (`ecomm.support.requested`) or calls Support's
  MCP tool; it never writes Support's records directly. Gap: the support portal has no "source" filter in its URL
  yet.

---

## 17. Store settings (`settings`)

**Route:** `/settings` with the tab in `?selectedtab=` (general, checkout, shipping, returns, autoship, seo,
pages).
**Source:**
- web: `PG/settings/SettingsPage.tsx`, `queries.ts`, `settings-form/settings.form.tsx`, `settings.types.tsx`,
  `index.tsx`, and `settings-form/tabs/`: `general.tsx`, `checkout.tsx`, `shipping.tsx`, `returns.tsx`,
  `autoship.tsx`, `seo.tsx`, `pages.tsx`, `PaymentBadgesField.tsx`, `RazorpayAccountField.tsx`;
- server: `STORE/storeSettings.model.ts`, `STORE/store.admin.merch.service.ts` (`saveSettings`: `SETTINGS_STRINGS`,
  `SETTINGS_FLAGS`, `SETTINGS_NUMBERS`), `STORE/store.pricing.ts`, `FINM/payment/payment.service.ts`
  (`computeQuote`).

**Size:** 14 Duncit components.

### How the page works

- [ ] One tab strip; each tab is its own form (`SettingsTabForm`). It validates and saves **only its own fields**
  (`storeSaveSettings(input)` with patch semantics), so saving Checkout never touches a half-edited General tab.
- [ ] **Save** is disabled until the tab is changed. After a save the form resets to the saved values, and
  `StoreAdminSettings`, `StoreCancelReasons` and `StoreAutoshipTerms` are refetched.
- [ ] In Duncit's MCP, `storeSaveSettings` is a confirm-level tool. In dashapp it is a write tool that needs a reason
  and a destructive-confirm flag.

### Tabs and fields

- [ ] **General**:
  - store open (default **off**): when off, shoppers see a closed notice instead of the store;
  - store name (required; form 60, server 80; Duncit's default "Duncit Pet Store" becomes the client's brand name);
  - tagline (form 120, server 160);
  - logo and favicon (images);
  - support email, support phone (20), WhatsApp number (20);
  - social links: up to 12, each a label (40) and an http(s) URL;
  - payment badges: up to 12, each a label (40) and an https image fitted to 160×64.
- [ ] **Checkout**:
  - guest checkout (default on): buy without an account;
  - minimum order value (0 = none);
  - max quantity per line (required, at least 1; server 1–999, default 10);
  - prepaid discount %: taken off paying online, at most 50;
  - payment gateway account: in Duncit, one of the Tech portal's Razorpay entries. It shows the name and key hint
    (first 9 and last 4 characters) and a LIVE / TEST / UNKNOWN chip from the key prefix (`rzp_live_` / `rzp_test_`),
    plus "default" and "switched off" tags. A switched-off entry is listed but disabled, and the server refuses it.
    With none, an info alert shows. In dashapp this becomes a pick from the Integrations `payments` slot;
  - COD on (default off), COD fee (0–10000), COD minimum and maximum order (0 = none);
  - COD needs an OTP (default on): the buyer confirms a one-time code first;
  - COD blocked pincodes: one per line, each 6 digits, up to 5000.
- [ ] **Shipping**:
  - free shipping above (0 = never free);
  - flat fee, charged when the courier cannot quote the parcel.

  The pincodes the store delivers to are on Shipping › Serviceable pincodes (group 6).
- [ ] **Returns**:
  - returns on (default on);
  - return window in days (0–365, default 7);
  - return reasons and cancel reasons: up to 30 each, 120 characters each; blank rows are dropped;
  - restock on cancel (default on): stock goes back when an order is cancelled.
- [ ] **Autoship**:
  - autoship on (default off);
  - autoship discount % (at most 50);
  - frequencies: comma-separated whole weeks 1–26, up to 8.
- [ ] **SEO**: SEO title (server 160) and description (320) for the home page, and an OG image for shared links.
- [ ] **Pages**:
  - four rich-text fields with AI help: shipping policy, returns policy, terms of sale, about (server max 50000
    each);
  - a note linking to `/pages` for any other page.
- [ ] Also on the settings record, edited on other screens:
  - announcement, greeting, header and footer links (group 12, Header & footer);
  - occasions (group 12).

### Server rules (`saveSettings`)

- [ ] Only fields present in the input change.
- [ ] Strings are trimmed and capped. Flags are booleans. Numbers are clamped:
  - the prepaid and autoship discounts ≤ 50;
  - `max_qty_per_line` ≥ 1;
  - COD fee 0–10000.
- [ ] Lists are checked:
  - frequencies are whole weeks 1–26, up to 8;
  - blocked pincodes are 6 digits, up to 5000;
  - reasons up to 30;
  - social links http(s), up to 12;
  - payment badges https, up to 12;
  - nav and footer links pass `storeLink`, up to 12, label 40.
- [ ] The gateway account is '' (the default) or an active gateway entry, else refused.

### Pricing the settings drive (`store.pricing.ts`, `computeQuote`)

- [ ] The order of operations at checkout:
  1. **Coupon** on goods (floored to whole currency; product-scoped codes only on their lines).
  2. **Prepaid discount** = floor(after coupon × pct / 100), not for COD.
  3. **Autoship discount** on an autoship order.
  4. **Shipping**: a live courier rate per warehouse group, else the flat fee, free above the threshold. The
     serviceable-pincode list is the first gate. Then the **COD fee**.
  5. (Coins: dropped.)
  6. **Tax**: GST is extracted inclusively, and the bill is rounded up to whole currency (`round_off`).
- [ ] COD block reasons: `DISABLED`, `PRODUCT` (a line with COD off), `PINCODE` (blocked), `MIN_ORDER`, `MAX_ORDER`,
  `NOT_SERVICEABLE`. `below_minimum` compares the goods with `min_order_value`.

### dashapp gaps

- [ ] A per-portal settings record with tabbed patch saves: the engine has records but no "singleton settings with
  tab-scoped validation".
- [ ] An Integrations `payments` slot (Razorpay first; generalise `portals/client/server/src/razorpay.rs`) and a
  `shipping` slot (ShipRocket first). Neither exists.
- [ ] Inclusive-tax and rounding helpers in the engine money module.

---

## Skipped routes and parts

Each item below is left out on purpose. Everything else in `EP/` is in a group above.

| Duncit route or part | Why it is skipped |
| --- | --- |
| `/login` (`EP/App.tsx`, `createAuthed`) | The shell's own sign-in. dashapp portals sign in through the platform shell's single sign-on. |
| `/profile` (shell user menu) | Duncit's staff profile page. dashapp has one account page in the platform shell. |
| `/home-page` | A legacy redirect to `/sections/home`. No old links exist in dashapp. |
| `*` (catch-all → `/`) | The dashapp shell handles unknown paths. |
| `/orders/:id`: refund mode `COINS` (refund split, `creditCoinsBack`) | Duncit Coins are Duncit's business model. Refunds go to the original payment. |
| `/returns/:id`: refund mode `COINS` | Same reason: Duncit Coins. |
| `/sections/:tab`: the `EARN_PROMO` kind ("Earn with Duncit") | It advertises Duncit's own earning programme. `RANGE_SHOWCASE` covers the layout. |
| `/logs/payments`: the `coins_redeemed` column | Duncit Coins. |
| `/shipping`: pod-shop product counts on warehouses (`InventoryProductModel`) | The pod shop (Duncit pods) is Duncit-only. |
| `/shipping`: partner-brand warehouses (`owner_kind` other than `DUNCIT`) and the `ECOMM_MANAGER` partner-brand role | Partner brands selling through Duncit are Duncit's marketplace model. One organization runs its own store. |
| `/settings`: Razorpay accounts read from Duncit's Tech portal env entries (`storeAdminRazorpayAccounts`) | Replaced by a connection in the Integrations `payments` slot. The field stays; its source changes. |
| Pet-specific wording (pet types, feeding guide, `PET-` SKU prefix, festive defaults) | Made generic (product types, usage guide, a store prefix). The features stay (see Renames). |

---

## MCP tools

### Duncit's tools for this console

Duncit generates one tool per GraphQL field, named `ecomm_store_<snake_case field>`, in category `ecomm-store`,
connector `ecomm-portal` (`MCP/catalog/categories.ts`, `MCP/catalog/endpoints.ts`). Field help comes from
`MCP/catalog/docs/store.docs.ts` (`STORE_ADMIN_DOCS`). Risk comes from `MCP/catalog/risk.ts`:
- queries are READ;
- a mutation whose name holds a destructive word (delete, remove, cancel, archive, reset, clear, refund, restore, …)
  is DESTRUCTIVE and needs `mcp_confirm`;
- `storeSaveSettings` is in `CONFIRM_FIELDS` (it sets what every buyer is charged);
- a name holding an outward word (send, remind, sync, …) is marked as reaching outside.

`storeVerifyPayment` and `storeRecordView` are denylisted (`MCP/catalog/denylist.ts`).

| Group | Duncit tools (prefix `ecomm_store_` left out) | Risk notes |
| --- | --- | --- |
| dashboard | `store_dashboard` | read |
| orders | `store_orders_table`, `store_admin_order`, `store_update_order_status`, `store_add_order_note`, `store_admin_cancel_order`, `store_mark_cod_collected` | cancel is destructive (confirm); marking COD collected settles money but only needs a reason |
| shipment-desk | `store_create_shipment`, `store_book_shipment`, `store_shipment_couriers`, `store_set_parcel`, `store_update_shipping_address`, `store_answer_ndr`, `store_shipment_file`, `store_refresh_tracking` | booking spends courier wallet money with no confirm |
| shipping-ops | `store_shiprocket_status`, `store_shiprocket_reconnect`, `store_pickup_locations`, `store_admin_warehouses`, `store_save_warehouse`, `store_register_warehouse`, `store_delete_warehouse`, `store_shipment_alerts`, `store_retry_failed_bookings`, `store_cod_ledger`, `store_serviceable_pincodes_table`, `store_save_serviceable_pincode`, `store_delete_serviceable_pincode` | deletes are destructive |
| returns | `store_returns_table`, `store_admin_return`, `store_returns_for_order`, `store_update_return`, `store_book_return_pickup`, `store_restock_return` | `store_update_return` to REFUNDED moves money but is only WRITE: dashapp must ask first |
| customers | `store_customers_table`, `store_customer_orders` | read |
| products | `store_admin_products_table`, `store_admin_product`, `store_admin_picker_products`, `store_packaging_export`, `store_save_product`, `store_set_product_status`, `store_bulk_set_packaging`, `store_import_packaging`, `store_bulk_file` | archiving through `store_set_product_status` is only WRITE |
| taxonomy | `store_admin_pet_types`, `store_save_pet_type`, `store_delete_pet_type`, `store_reorder_pet_types`; the same four for category (`categories`), brand (`brands`) and facet (`facets`) | deletes are destructive |
| collections | `store_admin_collections`, `store_admin_collection`, `store_admin_collection_preview`, `store_save_collection`, `store_delete_collection`, `store_reorder_collections` | delete is destructive |
| storefront-content | `store_admin_sections`, `store_save_section`, `store_delete_section`, `store_reorder_sections`, `store_admin_pages`, `store_save_page`, `store_delete_page`, `store_reorder_pages`, `store_admin_link_targets`, `store_occasions`, `store_save_occasions` | header and footer save through `store_save_settings` (confirm) |
| reviews | `store_reviews_table`, `store_reply_review`, `store_delete_review` | delete is destructive |
| marketing | `store_coupons_table`, `store_save_coupon`, `store_delete_coupon`, `store_carts_table`, `store_remind_cart`, `store_stock_alerts_table`, `store_send_back_in_stock`, `store_subscriptions_table`, `store_admin_set_subscription_status` | remind and send reach shoppers; delete is destructive |
| payment-logs | `store_payments_table` | read |
| settings | `store_admin_settings`, `store_admin_razorpay_accounts`, `store_save_settings` | save needs confirm |

### Proposed dashapp tools

All are added by the ecomm extension (`Extension::mcp_tools`). Reads are built with `McpTool::read`; changes with
`McpTool::write`, which always needs a `reason`. A description that says "Ask the user first." marks a tool that
moves money, messages shoppers, or removes data. The engine also needs a real confirm flag for these (see shared
needs). Every tool is org-scoped and checks the Store manager role.

- [ ] **dashboard**: `ecomm_dashboard` (read; period 7/30/90/365).
- [ ] **orders**:
  - read: `ecomm_list_orders` (search, sort, filters, paging), `ecomm_get_order`;
  - write: `ecomm_update_order_status` (forward only), `ecomm_add_order_note`;
  - ask first: `ecomm_cancel_order` (refunds and restocks), `ecomm_mark_cod_collected`.
- [ ] **shipment-desk**:
  - read: `ecomm_list_couriers_for_order`;
  - ask first: `ecomm_book_shipment` (spends courier wallet money);
  - write: `ecomm_set_parcel`, `ecomm_update_shipping_address`, `ecomm_answer_ndr`, `ecomm_refresh_tracking`,
    `ecomm_get_shipping_document` (label, invoice or manifest; returns base64).
- [ ] **shipping-ops**:
  - read: `ecomm_courier_status`, `ecomm_list_warehouses`, `ecomm_list_shipping_alerts`, `ecomm_cod_ledger`,
    `ecomm_list_serviceable_pincodes`;
  - write: `ecomm_save_warehouse`, `ecomm_register_warehouse`, `ecomm_retry_failed_bookings`,
    `ecomm_reconnect_courier`, `ecomm_save_serviceable_pincode`;
  - ask first: `ecomm_delete_warehouse`, `ecomm_delete_serviceable_pincode`.
- [ ] **returns**:
  - read: `ecomm_list_returns`, `ecomm_get_return`;
  - write: `ecomm_update_return` (asks first when the move is REFUNDED), `ecomm_book_return_pickup`,
    `ecomm_restock_return`.
- [ ] **customers**: read `ecomm_list_customers`, `ecomm_get_customer_orders`.
- [ ] **products**:
  - read: `ecomm_list_products`, `ecomm_get_product`, `ecomm_export_packaging`;
  - write: `ecomm_save_product` (with a status; the publish checklist refuses gaps), `ecomm_set_product_status`
    (asks first for ARCHIVED), `ecomm_bulk_set_packaging`, `ecomm_import_packaging`, `ecomm_file_products`.
- [ ] **taxonomy**, for each of `product_type`, `category`, `brand` and `filter`:
  - read `ecomm_list_<entity>s`;
  - write `ecomm_save_<entity>` and `ecomm_reorder_<entity>s`;
  - ask first `ecomm_delete_<entity>`.
- [ ] **collections**:
  - read: `ecomm_list_collections`, `ecomm_get_collection`, `ecomm_preview_collection`;
  - write: `ecomm_save_collection`, `ecomm_reorder_collections`;
  - ask first: `ecomm_delete_collection`.
- [ ] **storefront-content**:
  - read: `ecomm_list_sections` (page HOME or DEALS), `ecomm_list_pages`, `ecomm_list_link_targets`,
    `ecomm_list_occasions`;
  - write: `ecomm_save_section`, `ecomm_reorder_sections`, `ecomm_save_page`, `ecomm_reorder_pages`,
    `ecomm_save_occasions`, `ecomm_save_header_footer`;
  - ask first: `ecomm_delete_section`, `ecomm_delete_page`.
- [ ] **reviews**: read `ecomm_list_reviews`; write `ecomm_reply_review`; ask first `ecomm_delete_review`.
- [ ] **marketing**:
  - read: `ecomm_list_coupons`, `ecomm_list_carts`, `ecomm_list_stock_alerts`, `ecomm_list_subscriptions`;
  - write: `ecomm_save_coupon`, `ecomm_set_subscription_status` (asks first for CANCELLED);
  - ask first: `ecomm_delete_coupon`, `ecomm_remind_cart` (emails a shopper), `ecomm_send_back_in_stock` (emails
    shoppers).
- [ ] **payment-logs**: read `ecomm_list_payments`.
- [ ] **settings**: read `ecomm_get_settings`; ask first `ecomm_save_settings` (it changes what every buyer pays).
- [ ] Never exposed as tools: payment verification and product-view counting. These are storefront-only calls,
  matching Duncit's denylist.
- [ ] Tests: each tool has an engine test for org scope, the role check, the `reason` requirement on writes, and one
  happy path and one refusal.

---

## Shared building blocks needed

### Engine (`DA/engine`)

- [ ] **Money helpers**: round to 2 decimals, floor to whole currency, a proportional split with the remainder on the
  last share, inclusive tax extraction and rounding up (`round_off`).
- [ ] **A cluster-safe scheduler / jobs registry** for extension jobs: the 30-minute store pass, the 2-hour courier
  sweep, an optional cart reminder. Today the engine has only internal `tokio` intervals.
- [ ] **A courier adapter plus an Integrations `shipping` slot** (ShipRocket first): login with token cache and
  refusal memory, rates, create, AWB, pickup, track, cancel, NDR, return orders, documents, pickup addresses, wallet.
- [ ] **A payment gateway adapter plus a `payments` slot**: generalize `DA/portals/client/server/src/razorpay.rs`
  (orders, verify, refunds, test/live mode from the key).
- [ ] **An inbound webhook route** for extensions, with shared-key auth (constant-time compare), a size limit and
  "always 200 once authenticated".
- [ ] **A table query compiler** for extension-owned collections: search / sort / typed filters / paging, including
  an in-memory mode for computed lists (customers).
- [ ] **Slug, SKU and order-number sequences**: a unique slug with a -2 suffix, a minted SKU with a store prefix, and
  readable per-org numbers for orders and returns.
- [ ] **Remote PDF fetch with base64 passthrough** (labels, invoices, manifests).
- [ ] **Transactional email and WhatsApp templates**, sent through Integrations dispatch from an extension: order
  update, return update, cart reminder, back in stock, autoship due.
- [ ] **An OTP challenge** (request, verify, consume) for COD confirmation on the storefront.
- [ ] **Geo data** (country, state, city) and address validation rules per country.
- [ ] **CSV import/export** with per-row errors.
- [ ] **An AI structured-fill call** to the `ai` slot from an extension (serviceable areas, rich-text rewrite).
- [ ] **An MCP destructive-confirm flag** (`McpTool` lacks one today) so "ask first" tools refuse until confirmed.
- [ ] **Events between portals**: refunds and payments to Finance, support requests to Support, customer link to CRM.

### UI (`DA/ui`)

- [ ] `RichTextField` with AI rewrite.
- [ ] `ImageField` with fit/resize presets (cover/contain, width × height), and an ordered `ImageListField`.
- [ ] Repeatable rows (`FieldList`) with typed columns (text, multiline, image, link), a max, and an item label.
- [ ] `ReorderList` with tree depth and sibling-only moves (list editor pages).
- [ ] `EntityPicker` in the ProductPicker style: search, pick, order and a max.
- [ ] `ServerTable`: typed filters, column prefs, density, export, a bulk bar with selection clearing, and external
  filters from tabs.
- [ ] `LinkAutocomplete` with grouped targets and free typing.
- [ ] `DateTimeField` and `CountedField` (character counter).
- [ ] A PDF print/download helper.
- [ ] `CsvImportDialog` with an error table.
- [ ] `StatusChip` colour maps and an `EventTimeline`.
- [ ] `DistributionCard`, `PeriodSwitch` and a linking `StatCard` (dashboard).
- [ ] A `GeoCascade` select (country → state → city).

---

## Groups at a glance

| # | Group id | Title | Duncit components | Depends on |
| --- | --- | --- | --- | --- |
| 1 | `console-shell` | Console shell, navigation and shared rules | 20 | – |
| 2 | `console-kit` | Shared console components | 39 | console-shell |
| 3 | `dashboard` | Dashboard and work queue | 6 | console-kit, orders, products, returns, marketing |
| 4 | `orders` | Orders and the order page | 24 | console-kit, products, settings |
| 5 | `shipment-desk` | Shipping desk on the order page | 18 | orders, shipping-ops |
| 6 | `shipping-ops` | Courier account, warehouses, alerts, COD, pincodes | 20 | console-kit, settings |
| 7 | `returns` | Returns | 8 | orders, shipment-desk |
| 8 | `customers` | Customers | 3 | orders |
| 9 | `products` | Products and the product editor | 34 | console-kit, taxonomy, shipping-ops |
| 10 | `taxonomy` | Product types, categories, brands, filters | 16 | console-kit |
| 11 | `collections` | Collections | 9 | products, taxonomy |
| 12 | `storefront-content` | Sections, header and footer, pages, occasions (storefront) | 24 | collections, taxonomy, products, settings |
| 13 | `reviews` | Reviews moderation (storefront) | 5 | products |
| 14 | `marketing` | Coupons, carts, stock alerts, autoship | 13 | products, orders, settings |
| 15 | `payment-logs` | Payment logs | 3 | orders |
| 16 | `support` | Support link-out | 1 | console-shell |
| 17 | `settings` | Store settings | 14 | console-kit |

Total: 257 Duncit components, matching every file under `EP/`. The storefront itself is in
`ecomm/products-loyalty-shop.md`.
