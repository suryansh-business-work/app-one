# Ecomm portal: products, loyalty and the customer shop (Duncit parity checklist)

This file lists everything Duncit's Products console, Loyalty console, customer shop and commerce server do, so a
new dashapp `ecomm` portal can match them in depth. With it a client organization can launch and run its own
e-commerce brand: a catalogue, a storefront, a cart and checkout, payments, shipping, returns, coupons, gift cards,
referrals and store credit. It is built as a Rust extension and engine work, React + MUI pages and MCP tools. Each
`- [ ]` line is one thing to build or check, and each line names the Duncit file it comes from.

Duncit is read-only. These lists were made by reading its source only. No Duncit code was built or run, and no
Duncit MCP tool was called.

## Path abbreviations

| Short | Full path |
| --- | --- |
| `PRD/` | `duncit-all/portals/products/src/` |
| `INV/` | `duncit-all/portals/products/src/pages/inventory-page/` |
| `IPP/` | `duncit-all/portals/products/src/pages/inventory-page/inventory-product-page/` |
| `LOY/` | `duncit-all/portals/loyalty/src/` |
| `CPN/` | `duncit-all/packages/coupons/src/` |
| `SHELL/` | `duncit-all/packages/shell/src/` |
| `STF/` | `duncit-all/website/ecomm-store/src/` (the customer shop, server-rendered) |
| `STFS/` | `duncit-all/website/ecomm-store/server/` (its SSR, sitemap, manifest, structured data) |
| `MWEB/` | `duncit-all/app/mweb/src/` (mobile web: cart, checkout, address book, wishlist) |
| `STORE/` | `duncit-all/server/src/modules/commerce/store/` |
| `PO/` | `duncit-all/server/src/modules/commerce/productOrder/` |
| `SR/` | `duncit-all/server/src/modules/commerce/shiprocket/` |
| `CART/` | `duncit-all/server/src/modules/commerce/productCart/` |
| `DEL/` | `duncit-all/server/src/modules/commerce/catalogDeletion/` |
| `PSR/` | `duncit-all/server/src/modules/commerce/podShopReturn/` |
| `VINV/` | `duncit-all/server/src/modules/venues/inventory/` |
| `BRAND/` | `duncit-all/server/src/modules/venues/ecommBrand/` |
| `REV/` | `duncit-all/server/src/modules/venues/productReview/` |
| `FINM/` | `duncit-all/server/src/modules/finance/` (coupon, giftcard, giftcardOrder, physicalGiftCard, payment) |
| `ENG/` | `duncit-all/server/src/modules/engagement/` (referral, smartIncentive) |
| `MCP/` | `duncit-all/server/src/microservices/mcp/` |
| `DA/` | `dashapp.cloud/core/platform/` |

## Scope

Included:

- The whole Products console (`PRD/App.tsx`, `PRD/config/app-config.ts`, `PRD/config/product-nav.ts` and every page
  under `PRD/pages/`).
- The whole Loyalty console (`LOY/App.tsx`, `LOY/config/`, `LOY/lib/`, `LOY/hooks/`, every page under `LOY/pages/`)
  and the coupons package it mounts (`CPN/`).
- The customer shop flows: product listing, product page, search and filters, cart, checkout, payment, order
  tracking, returns, reviews, wishlist, addresses, coupons and gift cards at checkout. These live in
  `STF/` (the main shop), `STFS/` (its server rendering) and the matching `MWEB/` screens.
- The commerce server: `STORE/`, `PO/`, `SR/`, `CART/`, `DEL/`, and the modules these screens call: `VINV/`,
  `BRAND/`, `REV/`, `FINM/coupon`, `FINM/giftcard`, `FINM/giftcardOrder`, `FINM/physicalGiftCard`, `ENG/referral`.
- Duncit's MCP tools for these areas (`MCP/catalog/docs/store.docs.ts`, `MCP/catalog/docs/inventory.docs.ts`,
  and the generated one-tool-per-GraphQL-field catalogue described in `MCP/README.md`).

Another part of this port covers the admin screens of Duncit's separate `portals/ecomm-portal` console. That console
calls the same `STORE/store.admin.resolver.ts` and `STORE/store.shipping.resolver.ts`, so the server behaviour
listed here is the full contract those screens need. This file names those operations and does not repeat that
console's page layout.

## Renames and dropped Duncit-only parts

| Duncit | dashapp `ecomm` |
| --- | --- |
| Pet store (`ecomm.duncit.com`, channel `PET_STORE`) | The organization's own store (one store per organization, its own domain) |
| Pet type (`StorePetType`, `/pet/:slug`, "Shop by pet") | Product type / department (`/type/:slug`, "Shop by type"): a generic first-level grouping |
| `ingredients`, `feeding_guide`, `care_instructions` on a listing | Generic content tabs (label + rich text), at least the three Duncit has |
| Pet profile (`/account/pet`, `me.pet_profile`, `updateMyPetProfile`) | Dropped (pet-specific) |
| Duncit Coins (earn, spend, coin settings, coin ledger) | Dropped as a currency. Where checkout, refunds and gift cards use coins, use **store credit** (a per-customer money balance) |
| `refund_mode: COINS` | `refund_mode: STORE_CREDIT` |
| Gift card "redeem into coins" | Gift card redeem into store credit, or spend the card balance directly at checkout |
| Pod shop (`POD_SHOP`), pod shop slider, pod-linked products, `pod_available`, `host_request_allowed`, fulfilment at a venue | Dropped (pods). Generic order operations from the pod shop screens (refund retry, courier stop, shipment dialog, labels) are merged into Orders |
| Smart Incentive (a timed discount on a pod page that a host sets) | Dropped (pods, hosts) |
| Commission offers (pod commissions) | Dropped (pods) |
| E-commerce brand partners (`EcommBrand`, product listing requests, partner pickup addresses, deletion requests) | Optional **Vendors** mode (a marketplace of third-party sellers). Off by default; a single-brand store does not need it |
| `PRODUCTS_MANAGER`, `ECOMM_STORE_MANAGER`, `LOYALTY_MANAGER`, `FINANCE_MANAGER`, `SUPER_ADMIN`, `CITY_ADMIN` | Organization owner or admin (`canManage`), plus an optional `ecomm` role per seat |
| `FINANCE_USER` (Loyalty read-only seat) | Member (read-only, buttons hidden) |
| Razorpay (orders, payment sheet, refunds) | A payment gateway connected through Integrations. None exists yet (see Shared needs) |
| ShipRocket (serviceability, AWB, pickup, labels, tracking, NDR, return pickup) | A courier provider connected through Integrations. None exists yet (see Shared needs) |
| Duncit `AppSettings` time zone, currency symbol (`publicFinanceSettings.currency_symbol`, fallback `₹`) | Organization time zone and currency |
| India-only rules (6-digit pincode `/^[1-9]\d{5}$/`, 10-digit phone, GST, HSN, `country: India`) | Kept as the India locale pack. Postal code, phone and tax rules are per-country settings |

## How the Duncit consoles work on every page in scope

- [ ] Every list is a `DuncitTable` (`duncit-all/packages/table/src/`) with server paging, typed column filters, sort,
  search, a column menu, density, CSV/JSON export and a header count. The dashapp equivalent is
  `DA/ui/src/records/RecordTable.tsx`.
- [ ] Loyalty CSV export guards against formula injection: every cell is quoted, and a cell that starts with
  `= + - @`, tab or CR gets a leading apostrophe (`LOY/lib/csv.ts`).
- [ ] Loyalty dashboards take a `?months=` window, default 12, max 36 (`LOY/hooks/useMonthsParam`, and
  `months` on `giftCardAdminStats`, `referralAdminStats`, `physicalGiftCardAdminStats`).
- [ ] Money shows in the organization currency symbol (`LOY/hooks/useCurrencySymbol`, fallback `₹`).
- [ ] Header counts ignore a slow answer that comes back after a newer one (`LOY/hooks/useCountedFetch`,
  `useTableRows`: sequence counter).
- [ ] Loyalty writes need LOYALTY_MANAGER, FINANCE_MANAGER or a super role. FINANCE_USER can read and sees no
  buttons (`LOY/config/app-config.ts`, `LOY/hooks/useCanWrite`). In dashapp: `canManage` writes, members read.
- [ ] Products console routes sit behind `RequireProducts`. A feature flag `is_product_visible` (read through
  `useProductVisibility`, which waits while `pending`) hides the whole catalogue area (`PRD/App.tsx`,
  `PRD/config/product-nav.ts`). In dashapp: one switch on the portal ("Store enabled") plus per-module visibility.
- [ ] Products console nav groups: Dashboard; Catalog (Products, Brands); Brands & Products Review; Ecomm Requests;
  Pickup Address Approval; Fulfilment (Orders, Product Returns); Delete Requests (Products, Brands, Refunds,
  Settings); Cart (Cart Settings); Studio Options; Settings (Pickup Addresses, Pod Shop Slider). Accent `#ea580c`
  (`PRD/config/app-config.ts`).
- [ ] Loyalty nav groups: Dashboard; Duncit Coin (dropped); Refer & Earn (Dashboard, History, Settings); Smart
  Incentive (dropped); Commission Offers (dropped); Coupons; Virtual Gift Cards (Dashboard, Cards, Logs); Physical
  Gift Cards (Dashboard, Generate, Cards, Batches, History); Gift Card Designs; Gift Card Orders; Gift Card
  Settings (`LOY/App.tsx`, `LOY/config/app-config.ts`).
- [ ] Every editor form is React Hook Form + a schema with field-level messages, a sticky footer with Cancel,
  "Save & continue" (disabled until dirty) and Save, and a leave-page warning while dirty (`IPP/StickyFooter.tsx`,
  `IPP/useUnsavedWarning.ts`).
- [ ] Every write records an activity row (who, what, when). Product edits also log to `inventoryActivityLogs`
  (`VINV/inventoryActivityLog.model.ts`).
- [ ] Store admin writes check `STORE_ADMIN_ROLES = SUPER_ADMIN, ECOMM_STORE_MANAGER` first (`STORE/store.shared.ts`).
  Occasions are also open to MARKETING_MANAGER and CITY_ADMIN (`STORE/store.admin.resolver.ts`).
- [ ] A link field accepts a same-site path or an `https` address only (`STORE/store.shared.ts`, link rule).
  Slugs come from `slugify`; secrets are compared in constant time (`sameSecret`, `timingSafeEqual`).
- [ ] Order and payment events go out as email and WhatsApp (`STORE/store.emails.ts`, `STORE/store.whatsapp.ts`).
  In dashapp they are published on RabbitMQ and sent by Communications.

## 1. Store dashboard and work queue (`/`)

Duncit: `PRD/pages/WelcomePage/index.tsx`, `PRD/pages/WelcomePage/StatTile.tsx`,
`PRD/pages/WelcomePage/dashboard-metrics.ts`, `STORE/store.dashboard.service.ts` (`storeDashboard(days)`).
dashapp today: nothing (the `analytics` portal reads events, but has no store figures).

### Screen

- [ ] "At a glance" tiles: Products, Stock at risk, To fulfil, Revenue, Average order value, Brands
  (`PRD/pages/WelcomePage/index.tsx`, `t('products.welcome.*')`).
- [ ] Tile computation is a pure function, unit-tested without the network (`dashboard-metrics.ts`,
  `computeDashboard(products, orders, brands)`):
  - [ ] `available <= 0` counts as out of stock; `0 < available <= threshold` counts as low stock; the threshold is
    the product's `low_stock_alert`, or 5 when unset.
  - [ ] Stock value = sum of `selling_price × inventory_count`.
  - [ ] Revenue = sum of order totals; pending fulfilment = orders whose `fulfilment_status` is not one of the
    settled states `DELIVERED, PICKED_UP, CANCELLED, RTO, FAILED`.
  - [ ] Active brands and brand products come from `approved_product_count` (Vendors mode only).
- [ ] Period picker: 7, 30, 90 or 365 days (`STORE/store.dashboard.service.ts`).
- [ ] KPI row (`storeDashboard`):
  - [ ] orders, cancelled, delivered;
  - [ ] revenue = sum of net (`total − discount_total`) excluding cancelled orders;
  - [ ] AOV = revenue / (orders − cancelled);
  - [ ] units sold;
  - [ ] `cod_share_pct` (cash-on-delivery orders as a share of orders);
  - [ ] customers = distinct buyer emails; new customers = buyers whose first order falls inside the period.
- [ ] Daily series (orders and revenue per day) bucketed in the organization time zone.
- [ ] Top 10 products by units, with revenue.
- [ ] Order status breakdown (count per fulfilment status).
- [ ] Work queue cards, each linking to a pre-filtered list:
  - [ ] to ship: orders in `PENDING`, `AWAITING_SHIPMENT` or `FAILED`;
  - [ ] open returns;
  - [ ] out of stock; low stock;
  - [ ] abandoned carts: idle between 1 hour and 7 days;
  - [ ] listed products.

### Server

- [ ] `GET /o/{org}/ecomm/dashboard?days=` returns the KPI row, daily series, top products, status breakdown and work
  queue in one answer, computed in Mongo aggregations (`STORE/store.dashboard.service.ts`).
- [ ] Portal `kpis` in `portal.json` for the cheap counts (products, low stock, open orders, open returns).

### MCP

- [ ] Read: `ecomm_dashboard(days)` (Duncit has `ecomm_store_store_dashboard`, generated from `storeDashboard`).

## 2. Product list and bulk tools (`/inventory`, `/catalog/brands/:brandId/products`)

Duncit: `INV/InventoryPage.tsx`, `INV/InventoryTable.tsx`, `INV/InventoryDeleteDialog.tsx`, `INV/queries.ts`,
`PRD/pages/catalog-brands/CatalogBrandProductsPage.tsx`, `CatalogBrandProductsTable.tsx`,
`CatalogBrandProductActions.tsx`, `STORE/store.admin.products.service.ts`, `STORE/store.admin.packaging.service.ts`,
`VINV/inventory.service.ts`, `VINV/inventory.resolver.ts`.
dashapp today: nothing.

### Screen

- [ ] Columns: cover image, product name, SKU, selling price, stock (`inventory_count`), available
  (`available_count` = stock − reserved − damaged), status, active switch, brand, created at, row actions
  (`INV/InventoryTable.tsx`).
- [ ] Brand product table adds: listing review status, commission % (Vendors mode), active, status
  (`CatalogBrandProductsTable.tsx`).
- [ ] Search by name, SKU, barcode or tag; filters for status (`ACTIVE`, `DRAFT`, `OUT_OF_STOCK`, `ARCHIVED`),
  product type, category, brand, visibility, stock state (in stock, low, out); sort on every column.
- [ ] Stock chip colour by state: out (red), low (amber), healthy (green) (`IPP/StockColorChip.tsx`).
- [ ] Row actions: Edit, Duplicate, Archive or Restore, Activate or Deactivate, Delete, Delete forever
  (`inventoryProduct` mutations in `INV/queries.ts`).
- [ ] Delete dialog: soft delete (`deleteInventoryProduct`) or delete forever (`permanentlyDeleteInventoryProduct`,
  which writes a `DELETE` activity row "Hard-deleted <sku>" and removes the document) (`INV/InventoryDeleteDialog.tsx`,
  `VINV/inventory.service.ts`). dashapp should also refuse a hard delete while orders reference the product
  (Duncit does not check).
- [ ] Activate is refused for an archived product: "Restore this archived product instead of activating it"
  (`setInventoryProductActive`, `setProductActive` in `VINV/inventory.service.ts`); a paused product is hidden from
  the shop.
- [ ] "New product" goes to `/inventory/new`.
- [ ] Bulk actions on selected rows: publish, unpublish/draft, archive, file into a category or collection
  (`storeBulkFile`: adds with `$addToSet`, never removes), set packaging for all.
- [ ] Bulk publish skips any product that is not ready and lists why (publish gaps, see group 3).
- [ ] Packaging export: CSV with one row per product and one per variant (SKU, weight, length, breadth, height,
  package type, HSN, fragile, liquid, shelf life) (`storePackagingExport`).
- [ ] Packaging import: upload the CSV back, matched by SKU, with per-row errors and a summary of rows applied
  (`storeImportPackaging`).
- [ ] Packaging bulk set: one set of values applied to many products (`storeBulkSetPackaging`).
- [ ] Export of the list as CSV/JSON (table export).

### Server

- [ ] Product table query with paging, filters, search and sort (`storeAdminProductsTable`,
  `inventoryProductsTable`).
- [ ] `freeSlug` adds a numeric suffix until the slug is unique among published products; `freeSku` mints
  `PET-XXXXXX` when no SKU is given (rename prefix per organization) (`STORE/store.admin.products.service.ts`).
- [ ] `setStatus` on many ids: each product is checked with `publishGaps`; the ones that fail are skipped and
  reported, the rest change.
- [ ] Packaging import validates each row with the same limits as the editor (weight 0.05–50 kg, each side
  0.5–300 cm, shelf life up to 3650 days, HSN 4–8 digits) and returns `{ row, sku, error }` for each bad row
  (`STORE/store.admin.packaging.service.ts`, `VINV/inventory.packaging.ts`).
- [ ] Archive sets `ARCHIVED` and inactive; restore sets `ACTIVE` and active; each writes an activity row
  (`VINV/inventory.service.ts`).

### MCP

- [ ] Duncit has: `ecomm_store_store_admin_products_table`, `inventory_products_table`,
  `MUTATION:archiveInventoryProduct`, `restoreInventoryProduct`, `duplicateInventoryProduct`,
  `deleteInventoryProduct`, `permanentlyDeleteInventoryProduct` (`MCP/catalog/docs/inventory.docs.ts`).
- [ ] Needed: `ecomm_products_list` (read), `ecomm_products_set_status` (write, many ids),
  `ecomm_products_bulk_file` (write), `ecomm_packaging_export` (read), `ecomm_packaging_import` (write, CSV text),
  `ecomm_packaging_bulk_set` (write).

## 3. Product editor (`/inventory/new`, `/inventory/:id/edit`, brand product new/edit)

Duncit: `IPP/InventoryProductPage.tsx`, `IPP/ProductFormBody.tsx`, `IPP/ProductAccordion.tsx`,
`IPP/ProductPageHeader.tsx`, `IPP/StickyFooter.tsx`, `IPP/types.ts`, `IPP/schema.ts`, `IPP/constants.ts`,
`IPP/productQueries.ts`, `IPP/packagingRules.ts`, `IPP/BasicInfoSection.tsx`, `IPP/PricingTaxSection.tsx`,
`IPP/InventoryManagementSection.tsx`, `IPP/SupplierDetailsSection.tsx`, `IPP/DeliveryAvailabilitySection.tsx`,
`IPP/DeliveryTargetSelect.tsx`, `IPP/ShippingPackagingSection.tsx`, `IPP/MediaBrandingSection.tsx`,
`IPP/ImagesField.tsx`, `IPP/AdvancedSettingsSection.tsx`, `IPP/ActivityLogsSection.tsx`,
`IPP/StockMovementTimeline.tsx`, `IPP/InventoryAnalyticsChart.tsx`, `IPP/AiDescribeButton.tsx`, `IPP/QrPreview.tsx`,
`IPP/TagsInput.tsx`, `IPP/WarehouseSelect.tsx`, `IPP/RhfNumberField.tsx`, `IPP/productPaths.ts`;
server `STORE/storeProduct.model.ts`, `STORE/store.listing.model.ts`, `STORE/store.product.ts`,
`STORE/store.admin.products.service.ts`, `VINV/inventory.model.ts`, `VINV/inventory.packaging.ts`.
dashapp today: nothing.

### Header and layout

- [ ] Breadcrumb (Products › name), title, "Last edited by <name>, <time>" (`IPP/ProductPageHeader.tsx`).
- [ ] Header actions: Duplicate, Archive or Restore (`duplicateInventoryProduct`, `archiveInventoryProduct`,
  `restoreInventoryProduct`).
- [ ] Accordion sections, each with a title, a short hint and an error badge when a field inside is invalid:
  Basic, Pricing & tax, Inventory, Supplier, Delivery, Shipping & packaging, Media, Advanced, Activity
  (`IPP/ProductAccordion.tsx`, `IPP/ProductFormBody.tsx`). Supplier is hidden for a vendor-owned product
  (`BRAND` ownership).
- [ ] Sticky footer: Cancel, Save & continue (disabled until dirty), Save; unsaved-changes guard
  (`IPP/StickyFooter.tsx`, `IPP/useUnsavedWarning.ts`).

### Basic (`IPP/BasicInfoSection.tsx`)

- [ ] Owner label (store or vendor).
- [ ] `product_name`: required, 2–200 characters.
- [ ] `brand_name`: required.
- [ ] `product_type`: select `CONSUMABLE`, `MERCHANDISE`, `EQUIPMENT`, with a hint that consumables track expiry.
- [ ] `unit_type`: select `BOTTLE`, `PIECE`, `PACKET`, `BOX`, `KG`, `LITRE`, `METER`, `OTHER`, with hint.
- [ ] `category_id`: select from the category tree.
- [ ] `short_description`: up to 280 characters (counter).
- [ ] `description`: up to 4000 characters in the editor; the store listing allows 8000
  (`STORE/storeProduct.model.ts`).
- [ ] `tags`: up to 20, each up to 40 characters, typed as chips (`IPP/TagsInput.tsx`).
- [ ] "Describe with AI" fills short and full description from name, brand, category and tags
  (`IPP/AiDescribeButton.tsx`, `aiDescribeInventoryProduct`). In dashapp: the `ai` portal through events.

### Pricing and tax (`IPP/PricingTaxSection.tsx`)

- [ ] `unit_cost`, `mrp` (hint: printed price; must be 0 or at least the unit cost, `assertMrp`),
  `purchase_price`, `selling_price` (0–1,000,000).
- [ ] `tax_percent` (GST) 0–100; `discount_percent` 0–100.
- [ ] `weight_volume` free text up to 60 characters (for example "500 g").
- [ ] Shown price rules (`STORE/store.product.ts`): MRP shows only when above the price;
  `discount_pct = round((mrp − price) / mrp × 100)`.

### Inventory (`IPP/InventoryManagementSection.tsx`)

- [ ] `inventory_count` (total on hand), `reserved_count`, `damaged_count`; available = on hand − reserved − damaged.
- [ ] `low_stock_alert` default 5.
- [ ] `min_order_qty` integer up to 100,000, default 1; `max_order_qty` 1–1,000,000, default 100, must be at least
  the minimum (`IPP/schema.ts`).
- [ ] `batch_number` up to 60; `manufacturing_date`, `expiry_date` (hint: consumables), `storage_instructions` up
  to 500.
- [ ] SKU: `/^[A-Z0-9-]*$/`, up to 50, with a "Generate" button (`generateInventorySku`); `barcode` up to 80.
- [ ] QR preview of the SKU or product link (`IPP/QrPreview.tsx`).
- [ ] Record stock movement dialog: type `IN`, `OUT`, `RESERVE`, `RELEASE`, `DAMAGE`, `ADJUST`, quantity, reason
  up to 280 (`recordInventoryStockMovement`, `VINV/inventoryStockMovement.model.ts`).

### Supplier (`IPP/SupplierDetailsSection.tsx`)

- [ ] `vendor_name`, `supplier_contact` (hidden for vendor-owned products).

### Delivery (`IPP/DeliveryAvailabilitySection.tsx`, `IPP/DeliveryTargetSelect.tsx`, `IPP/WarehouseSelect.tsx`)

- [ ] `delivery_available` switch; `delivery_charge`.
- [ ] Delivery target: courier (Duncit `SHIPROCKET`). The `HOST` and `VENUE` targets are dropped (pods).
- [ ] `pickup_location_id` (warehouse): required when the store manages the warehouse.
- [ ] Dropped: `pod_available`, `host_request_allowed` (pods).

### Shipping and packaging (`IPP/ShippingPackagingSection.tsx`, `IPP/packagingRules.ts`, `VINV/inventory.packaging.ts`)

- [ ] `weight` 0.05–50 kg; `length`, `breadth`, `height` 0.5–300 cm each.
- [ ] `package_type`: `BOX`, `POLYBAG`, `ENVELOPE`, `OTHER`.
- [ ] `hsn_code`: 4–8 digits; required when the delivery target is the courier.
- [ ] `is_fragile`, `is_liquid`; `shelf_life_days`: whole number up to 3650, or empty.
- [ ] Packaging-missing warning lists the fields the courier needs (`packagingMissing`).
- [ ] A variant without its own dimensions uses the product's (`effectiveDims`).

### Media (`IPP/MediaBrandingSection.tsx`, `IPP/ImagesField.tsx`)

- [ ] Cover `image_url` and an ordered gallery `images` (upload or URL; reorder; remove).
- [ ] Listing `video_url`; hover image on the product card is the second image.

### Variants (`STORE/storeProduct.model.ts`, `STORE/store.admin.products.service.ts`)

- [ ] `variant_option` label (for example "Size"); up to 60 variants, each with option label, SKU, unit cost, MRP,
  stock, images and its own dimensions.
- [ ] Variant ids are kept across saves (orders and carts point at them).
- [ ] With variants: product price = cheapest variant; product stock = sum of variant stock.
- [ ] Variant available = min(variant stock, product stock); lead variant = cheapest in stock
  (`STORE/store.product.ts`).

### Store listing (`STORE/store.listing.model.ts`)

- [ ] `slug` (unique among published), `title`, product types (was `pet_type_ids`), `category_ids`,
  `facet_values[{facet_id, values}]` (typing a new value creates the facet option).
- [ ] `highlights[]`, `specifications[{label, value}]`, content tabs (Duncit `ingredients`, `feeding_guide`,
  `care_instructions`), `faqs[{q, a}]`.
- [ ] `badge` up to 40, `offer_text` up to 80, `featured`, `sort_rank`, `search_keywords`.
- [ ] SEO title and description; `cod_available`, `returnable`, `return_window_days` (empty = store default),
  `max_per_order`.
- [ ] Counters kept by the server: `sold_count`, `view_count`, `wishlist_count`, `listed_at`.

### Advanced and status (`IPP/AdvancedSettingsSection.tsx`)

- [ ] `status`: `ACTIVE`, `DRAFT`, `OUT_OF_STOCK`, `ARCHIVED` (inventory) and `DRAFT`, `PUBLISHED`, `ARCHIVED`
  (store listing).
- [ ] `visibility`: `PUBLIC`, `INTERNAL`.
- [ ] Publish checklist (`publishGaps`): price set; every variant named and priced; `variant_option` set when there
  are variants; at least one photo; a category; a warehouse; a brand; packaging complete. Publishing is refused
  until the list is empty.

### Activity (`IPP/ActivityLogsSection.tsx`, `IPP/StockMovementTimeline.tsx`, `IPP/InventoryAnalyticsChart.tsx`)

- [ ] Activity log (field changes with who and when) (`inventoryActivityLogs`).
- [ ] Stock movement timeline (type, quantity, reason, balance after, who) (`inventoryStockMovements`).
- [ ] 30-day analytics chart: views, clicks, units sold (`inventoryAnalytics(days: 30)`).

### Server

- [ ] Create and update with full validation (the limits above), unique SKU (uppercase), unique slug.
- [ ] Every save writes an activity row with the changed fields.
- [ ] Validation messages: "Product cost cannot be negative", "Inventory count cannot be negative", "Min order qty
  cannot exceed max order qty", "Stock for <variant> cannot be negative", "Low-stock threshold must be a whole number"
  (`VINV/inventory.service.ts`).
- [ ] Stock movement: quantity required (absolute value); `IN` adds; `OUT` refuses more than on hand ("Insufficient
  stock"); reserve, release, damage and adjust move the matching counters; the available balance before and after is
  logged (`recordStockMovement`).
- [ ] Duplicate: new unique SKU, name + " (copy)", status `DRAFT`, on-hand, reserved, damaged and requested counts
  reset to 0, activity row "Duplicated from <sku>" (`duplicate` in `VINV/inventory.service.ts`).

### MCP

- [ ] Duncit has: `MUTATION:createInventoryProduct`, `updateInventoryProduct`, `recordInventoryStockMovement`,
  `generateInventorySku`, `ecomm_store_store_admin_products_table`, `storeSaveProduct`, `storeSetProductStatus`
  (`MCP/catalog/docs/inventory.docs.ts`, `store.docs.ts`).
- [ ] Needed: `ecomm_product_get`, `ecomm_product_save` (create or update, with variants and listing),
  `ecomm_product_set_status`, `ecomm_product_duplicate`, `ecomm_product_archive`, `ecomm_product_delete`,
  `ecomm_stock_move`, `ecomm_stock_movements` (read), `ecomm_product_activity` (read), `ecomm_product_publish_gaps`
  (read), `ecomm_sku_generate`.

## 4. Taxonomy: product types, categories, facets, brands

Duncit: `STORE/storeTaxonomy.model.ts`, `STORE/store.admin.resolver.ts`, `STORE/store.admin.merch.service.ts`
(admin screens in `portals/ecomm-portal`, covered by the sibling part); MCP docs in `MCP/catalog/docs/store.docs.ts`.
dashapp today: nothing.

- [ ] Product types (Duncit pet types): name, slug, icon, image, description, sort, active. Save, delete, reorder
  (`storeSavePetType`, `storeDeletePetType`, `storeReorderPetTypes`).
- [ ] Categories: tree with `parent_id` (three levels shown in the menu), name, slug, image, banner, description,
  product types it belongs to, sort, `is_active`, `show_in_menu`, SEO title and description. Save, delete, reorder
  (`storeSaveCategory`, `storeDeleteCategory`, `storeReorderCategories`).
- [ ] Delete refusals (`STORE/store.admin.merch.service.ts`): a category with sub-categories ("Move or delete its
  sub-categories first"); a category, product type or brand that products still use ("<n> product(s) are filed in
  this category — move them first, or switch it off", same wording for types and brands).
- [ ] Slug clash: "The URL key "<slug>" is already used — choose another".
- [ ] Facets (filters shoppers narrow by, for example "Life stage"): name, slug, options `[{label, slug}]`, sort,
  active. Save, delete, reorder (`storeSaveFacet`, `storeDeleteFacet`, `storeReorderFacets`).
- [ ] Store brands: name, slug, logo, tagline, description, sort, active. Save, delete, reorder (`storeSaveBrand`,
  `storeDeleteBrand`, `storeReorderBrands`).
- [ ] Save semantics: an update replaces every field; a text field left out is cleared, `is_active` turns back on,
  and a blank slug is regenerated from the name (`FULL_SAVE` note in `MCP/catalog/docs/store.docs.ts`). dashapp
  should use patch semantics instead and say so in the tool docs.
- [ ] Reorder takes every id in the new order; the first gets position 0; an id left out keeps its old position
  (`REORDER_IDS`).

### MCP

- [ ] Duncit has: `ecomm_store_store_admin_pet_types`, `..._categories`, `..._facets`, `..._brands` (reads) and the
  `storeSave*`, `storeDelete*`, `storeReorder*` mutations above.
- [ ] Needed: `ecomm_types_list/save/delete/reorder`, `ecomm_categories_list/save/delete/reorder`,
  `ecomm_facets_list/save/delete/reorder`, `ecomm_brands_list/save/delete/reorder`.

## 5. Merchandising: collections, page sections, occasions, store pages, navigation

Duncit: `STORE/storeMerch.model.ts`, `STORE/storePage.model.ts`, `STORE/storeSettings.model.ts` (occasions),
`STORE/store.admin.merch.service.ts`, `STORE/store.admin.links.service.ts`, `STORE/store.storefront.service.ts`,
`STORE/store.admin.resolver.ts`; shop side `STF/pages/home/sections/*`, `STF/pages/deals/*`, `STF/pages/info/*`.
dashapp today: the `website` portal has CMS pages (`DA/portals/website/`), but nothing store-aware.

### Collections

- [ ] Fields: title, slug, description, banner, SEO, active, sort, mode `MANUAL` or `SMART`.
- [ ] Manual: ordered `product_ids` picked from a product picker (`storeAdminPickerProducts`).
- [ ] Smart rules: product types, categories, brands, tags, `min_discount_pct`, `max_price`, `featured_only`,
  `in_stock_only`.
- [ ] Preview: the products a collection resolves to right now (`storeAdminCollectionPreview`).
- [ ] Save, delete, reorder (`storeSaveCollection`, `storeDeleteCollection`, `storeReorderCollections`).

### Page sections (home and deals pages)

- [ ] Section fields: page `HOME` or `DEALS`, kind, title, subtitle, items, `collection_id`, `category_ids`,
  `product_limit` 1–48 (default 12), `discount_tiers`, `product_source`, `product_ids`, `starts_at`/`ends_at`
  window, active, sort.
- [ ] Kinds (15): `HERO_SLIDER`, `PET_TYPES` (rename `TYPES`), `CATEGORY_GRID`, `COLLECTION_CAROUSEL`,
  `PROMO_BANNERS`, `BRANDS`, `USP_STRIP`, `NEWSLETTER`, `FLASH_SALE`, `PRODUCT_SLIDER`, `CATEGORY_ICONS`,
  `RANGE_SHOWCASE`, `EARN_PROMO` (rename: referral or store credit promo), `FREE_DELIVERY`, `PAGE_INTRO`.
- [ ] Item fields: eyebrow, title, subtitle, image, mobile image, CTA label, link (same-site path or https).
- [ ] Product source: `MANUAL`, `COLLECTION`, `CATEGORY`, `BESTSELLING`, `NEWEST`, `DISCOUNT`, `FEATURED`.
- [ ] Flash sale: `ends_at` drives a countdown; deals page discount tiers (for example 10%, 20%, 30%+).
- [ ] Only active sections inside their window are served; each kind is resolved server-side into its products
  (`pageSections` in `STORE/store.storefront.service.ts`).
- [ ] Save, delete, reorder (`storeSaveSection`, `storeDeleteSection`, `storeReorderSections`).
- [ ] Link targets picker: every product type, category, collection, brand and page with its path
  (`storeAdminLinkTargets`, `STORE/store.admin.links.service.ts`).

### Occasions (seasonal themes)

- [ ] `occasions[]` on the store settings: key (34 built-in themes), start, end, `sort_order`, enabled
  (`storeOccasions`, `storeSaveOccasions`).
- [ ] Active occasion at a time: the highest `sort_order` wins; a tie goes to the later start
  (`activeOccasionAt` in `STORE/storeSettings.model.ts`).
- [ ] Shop applies the theme and festive effects (`STF/` `OccasionTheme` provider, festive effects components).

### Store pages

- [ ] Fields: title up to 120, slug, `content_html` up to 100,000 characters, `show_in_footer`, active, sort, SEO
  (`STORE/storePage.model.ts`). Save, delete, reorder (`storeSavePage`, `storeDeletePage`, `storeReorderPages`).
- [ ] Four policy pages held on the settings (terms, privacy, shipping, returns) shown at `/pages/:slug`
  (`STF/pages/info/PolicyPage.tsx`, `StorePageView.tsx`).

### Navigation

- [ ] `storeNavigation`: product types, category tree (three levels, `show_in_menu` only), collections, pages.
- [ ] Header nav links and footer links: up to 12 each, label up to 40 characters, a link without a label or a
  valid link is dropped (`LINK_LIST` in `MCP/catalog/docs/store.docs.ts`).

### MCP

- [ ] Duncit has: `ecomm_store_store_admin_collections`, `..._sections`, `..._pages`, `..._link_targets`,
  `ecomm_store_store_save_occasions` and the save, delete and reorder mutations for each.
- [ ] Needed: `ecomm_collections_list/get/save/delete/reorder/preview`, `ecomm_sections_list/save/delete/reorder`,
  `ecomm_pages_list/save/delete/reorder`, `ecomm_occasions_get/save`, `ecomm_link_targets`.

## 6. Warehouses, serviceable postal codes and stock alerts (`/settings/warehouses`)

Duncit: `PRD/pages/settings/DuncitWarehousesPage.tsx`, `STORE/store.warehouse.service.ts`,
`STORE/store.admin.pincode.service.ts`, `STORE/storeServiceablePincode.model.ts`, `STORE/storeReturn.model.ts`
(StockAlert), `STORE/store.admin.catalog.service.ts` (`sendBackInStock`), `SR/shiprocket.address.ts`.
dashapp today: nothing.

- [ ] Warehouse (pickup address) list: nickname, contact name, phone, email, address lines, city, state, postal
  code, country, registered with courier (yes or no), products using it, default (`storePickupLocations`,
  `storeAdminWarehouses`).
- [ ] Add or edit a warehouse; register it with the courier (`storeSaveWarehouse`, `storeRegisterWarehouse`).
- [ ] Sync the courier's pickup list into the table; only rows the store owns are editable.
- [ ] Delete is refused while the courier holds the address or any product uses it (`storeDeleteWarehouse`).
- [ ] Address rules the courier enforces: street line cannot be only a city or country; phone 10 digits; postal code
  6 digits (`addressProblems` in `SR/shiprocket.address.ts`).
- [ ] Serviceable postal codes table: pincode `/^[1-9]\d{5}$/` (unique), area, city, state, active. Add, edit,
  remove, with a duplicate check (`storeServiceablePincodesTable`, `storeSaveServiceablePincode`,
  `storeDeleteServiceablePincode`).
- [ ] Once any row exists only active rows are served; with none the courier's serviceability decides
  (`serviceable_pincodes_enabled` on settings).
- [ ] Stock alerts table: product, variant, email, created, notified at (`storeStockAlertsTable`).
- [ ] Back-in-stock sweep: up to 200 alerts per run, sends `store-back-in-stock`, stamps `notified_at`; a manual
  "Send now" (`storeSendBackInStock`). Unique per (product, variant, email).

### MCP

- [ ] Duncit has: `ecomm_store_store_serviceable_pincodes_table`, `storeDeleteServiceablePincode`,
  `saveBrandPickupLocation`, `deleteBrandPickupLocation`, `setDefaultBrandPickupLocation`.
- [ ] Needed: `ecomm_warehouses_list/save/delete/register`, `ecomm_postcodes_list/save/delete`,
  `ecomm_stock_alerts_list`, `ecomm_stock_alerts_send`.

## 7a. Storefront: shell, home and deals (storefront)

Routes: `/`, `/deals`, `/pages/:slug`, 404, plus the shell every route shares (`STF/route-paths.ts`).
Duncit: `STF/App.tsx`, `STF/pages/home/**`, `STF/pages/deals/**`, `STF/pages/info/PolicyPage.tsx`, `StorePageView.tsx`,
`STF/pages/closed/StoreClosedPage.tsx`, `STF/pages/info/NotFoundPage.tsx`, header and footer components,
`STF/graphql/catalog.ts`, `STF/graphql/settings.ts`, `STFS/ssr.ts`, `STFS/pages.ts`, `STFS/structured.ts`,
`STFS/manifest.ts`, `STFS/crawl.ts`, `STFS/domains.ts`; server `STORE/store.catalog.service.ts`,
`STORE/store.storefront.service.ts`, `STORE/store.resolver.ts`.
dashapp today: the `website` portal serves CMS pages; no shop.

### Shell

- [ ] Provider order: session → locale → colour mode → confirm/notify → store settings → occasion theme → store gate
  (`STF/App.tsx`).
- [ ] Store gate: when `store_enabled` is false show the "store closed" page; otherwise mount cart and wishlist
  (`STF/pages/closed/StoreClosedPage.tsx`).
- [ ] Announcement bar (text up to 200, link, on/off).
- [ ] Header: logo, mega menu (types → categories three deep → collections), search box with suggestions,
  deliver-to pill (postal code), account, wishlist count, cart count; mobile menu drawer.
- [ ] Footer: footer pages, policy pages, social links, payment badges, support email/phone/WhatsApp, newsletter.
- [ ] Preferences drawer: language and colour mode.
- [ ] Server-rendered routes: home, shop, deals, type, category, collection, brands, brand, product, page, contact
  (`STFS/ssr.ts`, `STFS/pages.ts`).
- [ ] SEO: per-page title and description, Open Graph image (`og_image_url`), canonical, JSON-LD (Product,
  BreadcrumbList, Organization) (`STFS/structured.ts`), `sitemap.xml` from `storeSitemap`, web manifest
  (`STFS/manifest.ts`), `robots.txt` (`STFS/crawl.ts`), custom domain mapping (`STFS/domains.ts`).

### Home and deals

- [ ] Home renders the active `HOME` sections in order (`STF/pages/home/sections/index.tsx`):
  hero slider with dots, swipe and a trust row; type tiles; category grid and icons; collection carousels;
  promo banners; brand strip; USP strip; newsletter; flash sale with countdown boxes; product sliders; range
  showcase; promo (was `EARN_PROMO`); free-delivery banner; page intro; CTA pills.
- [ ] Home greeting text from settings (`home_greeting`).
- [ ] Deals page: deals hero, discount tier chips, results list filtered by tier (`STF/pages/deals/*`,
  `useDealTiers`, `useDealsSections`).

### MCP

- [ ] Needed (read): `ecomm_shop_home`, `ecomm_shop_navigation`.

## 7b. Storefront: shelf, search and filters (storefront)

Routes: `/shop`, `/search`, `/pet/:slug` (becomes `/type/:slug`), `/c/:slug`, `/collections/:slug`, `/brands`,
`/brand/:slug` (`STF/route-paths.ts`).
Duncit: `STF/pages/shelf/*` (ShelfView, ShelfPages, CategoryPage, CollectionPage, PetTypePage, ShelfHeading,
PetCategoryChips, ShelfToolbar, FilterScreen, filter-panel/*, activeChips, useShelfFilters),
`STF/pages/brands/index.tsx`, `STF/components/` product card and search form, `STF/graphql/catalog.ts`;
server `STORE/store.catalog.service.ts`, `STORE/store.storefront.service.ts`.
dashapp today: nothing.

### Shelf (listing, search, type, category, collection, brand)

- [ ] One shelf view for every listing (`STF/pages/shelf/ShelfView.tsx`, `ShelfPages.tsx`, `CategoryPage.tsx`,
  `CollectionPage.tsx`, `PetTypePage.tsx`).
- [ ] Heading with banner, description and breadcrumbs (`ShelfHeading.tsx`); type/category chips
  (`PetCategoryChips.tsx`).
- [ ] Toolbar: result count, sort, filter button on mobile (`ShelfToolbar.tsx`, `FilterScreen.tsx`).
- [ ] Sort: relevance, newest, price low–high, price high–low, best selling, discount, rating.
- [ ] Filter panel (`filter-panel/index.tsx`, `FacetGroup.tsx`, `PriceFilter.tsx`): brands with counts, facets
  with counts, price range (min and max from the result set), in stock only, on sale, minimum discount %.
- [ ] Active filter chips with clear one and clear all (`activeChips.ts`); filters live in the URL
  (`useShelfFilters.ts`).
- [ ] Paging: page size up to 48, default 24.
- [ ] Product card: image with hover image, title, brand, price, MRP struck through, discount %, badge, rating and
  count, offer text, low-stock note, out-of-stock state, "has options" add button, wishlist heart.
- [ ] Brands page: every brand with listed products (`storeBrands`, `shelfBrands`).
- [ ] Search suggestions after 2 characters: 6 products, 5 categories, 5 brands (`storeSuggest`).

### Server (`STORE/store.catalog.service.ts`)

- [ ] `storeSearch(input)` input: `q`, type, category, collection, `brand_ids`, `facets[{facet, values}]`,
  `min_price`, `max_price`, `in_stock_only`, `on_sale`, `min_discount_pct`, sort, page, page size.
- [ ] Answer: items, total, `price_min`, `price_max`, brand counts, facet panel with counts, type counts.
- [ ] One aggregation computes derived `_price`, `_mrp`, `_in_stock` and `_discount` per product (variant-aware),
  then filters, sorts and returns counts with `$facet`.
- [ ] A category search includes its descendants; a collection resolves its manual list or smart rules; facets
  match with `$elemMatch`; rating sort joins reviews.
- [ ] Related products: same tags first, then same category or type, by sales (`storeRelatedProducts`).
- [ ] `storeProductsByIds` (recently viewed, wishlist), `storeHome`, `storePageSections(page)`,
  `storeNavigation`, `storePetType` (type), `storeCategory` (banner, parent, children, SEO), `storeCollection`,
  `storePage(slug)`, `storeSitemap`.
- [ ] Every storefront read is public, cached, rate-limited and served for the store's own domain.

### MCP

- [ ] Duncit exposes storefront reads as generated tools (one per GraphQL field, `MCP/README.md`).
- [ ] Needed (read): `ecomm_shop_search`, `ecomm_shop_suggest`.

## 8. Storefront: product page, reviews and wishlist (storefront)

Route: `/p/:slug`, `/wishlist`.
Duncit: `STF/pages/product/index.tsx`, `ProductTitleBlock.tsx`, `ProductBadges.tsx`, `OfferPill.tsx`,
`product-gallery/*`, `VariantPicker.tsx`, `useVariantSelection.ts`, `buy-box/*`, `BigQuantity.tsx`,
`delivery-check/*`, `stock-alert/*`, `autoship-subscribe/*`, `ProductDetails.tsx`, `ProductFaqs.tsx`,
`MoreProducts.tsx`, `reviews/index.tsx`, `review-form/*`, `STF/pages/wishlist/index.tsx`, `STF/graphql/product.ts`,
`MWEB/` WishlistContext; server `STORE/store.catalog.service.ts` (`productDetail`), `STORE/store.cart.service.ts`
(wishlist, stock alert), `REV/productReview.model.ts`, `REV/productReview.service.ts`, `STORE/store.resolver.ts`.
dashapp today: nothing.

- [ ] Gallery: thumbnails, swipe, the selected variant's images first (`product-gallery/*`, `useSwipe.ts`).
- [ ] Title block: brand link, title, rating stars with count (jumps to reviews), badges, offer pill.
- [ ] Price: price, MRP struck through when higher, discount %, "inclusive of all taxes".
- [ ] Variant picker per option; a sold-out option is shown but disabled; URL keeps the chosen variant
  (`VariantPicker.tsx`, `useVariantSelection.ts`).
- [ ] Buy box: quantity stepper from `min_order_qty` to `max_per_order` (or store cap), Add to cart, Buy now,
  wishlist, low-stock note (`buy-box/*`, `PurchaseActions.tsx`, `BigQuantity.tsx`).
- [ ] Delivery check by postal code: serviceable, estimated date, courier name, cash on delivery available
  (`delivery-check/*`, `storeDeliveryCheck(product_id, variant_id, pincode)`); "locate me" fills the postal code
  from the browser location (maps provider).
- [ ] Out of stock: "Notify me" with email (`stock-alert/*`, `storeSubscribeStockAlert`).
- [ ] Subscribe and save (see group 15) (`autoship-subscribe/*`).
- [ ] Details: description, highlights, specifications table, content tabs, weight/volume, returnable and window,
  cash on delivery (`ProductDetails.tsx`).
- [ ] FAQs accordion (`ProductFaqs.tsx`).
- [ ] Related products and "more from this brand" (`MoreProducts.tsx`).
- [ ] Reviews: star histogram (`star_counts`), list with name, rating, comment, photos, store reply, date; paged
  (`reviews/index.tsx`, `storeProductReviews`).
- [ ] Write a review: rating 1–5 required, comment up to 2000; allowed only after a delivered purchase of that
  product (`review-form/*`, `storeSubmitReview`, `REV/productReview.service.ts`).
- [ ] Review helpful votes (up and down voters) (`REV/productReview.model.ts`).
- [ ] View count: `storeRecordView` once per visit.
- [ ] Wishlist page: saved products as cards, move to cart, remove; heart toggles from any card
  (`storeWishlist`, `storeWishlistIds`, `storeToggleWishlist`); up to 200 items; toggling updates the product's
  `wishlist_count`.
- [ ] Guest wishlist kept on the guest token and merged on sign-in (deduplicated).

### MCP

- [ ] Duncit has: `ecomm_store_store_reviews_table`, `storeDeleteReview`, `storeReplyReview`,
  `storeSubscribeStockAlert`.
- [ ] Needed: `ecomm_shop_product` (read), `ecomm_reviews_list` (read), `ecomm_review_reply`, `ecomm_review_delete`,
  `ecomm_delivery_check` (read).

## 9a. Storefront: cart (storefront)

Route: `/cart` and the cart drawer on every page. Sources are listed with 9b; the cart part is
`STF/pages/cart/index.tsx`, `STF/components/cart/*`, `STF/graphql/cart.ts`, `STORE/storeCart.model.ts`,
`STORE/store.cart.service.ts`.

### Cart

- [ ] Cart drawer opens on add; full cart page shows the same lines (`CartDrawer.tsx`, `CartContents.tsx`).
- [ ] Line: image, title, variant, price, MRP, quantity stepper (up to `max_qty`), remove, line total.
- [ ] Line issues shown in place, never dropped: `UNAVAILABLE`, `VARIANT_GONE`, `OUT_OF_STOCK`, `QTY_REDUCED` with
  `requested_qty` and `max_qty`; checkout is blocked while `has_issues`.
- [ ] Summary: items total, savings vs MRP, coupon discount, coupon error text, free-shipping progress
  ("Add ₹X for free delivery", `free_shipping_above`, `amount_to_free_shipping`), minimum order value notice.
- [ ] Coupon form: apply, remove, show the error reason (`coupon-form/*`, `storeApplyCoupon`).
- [ ] Clear cart (`storeClearCart`).
- [ ] Guest cart kept on a token matching `/^[\w-]{24,80}$/`; on sign-in the guest cart merges into the account
  cart: per line the larger quantity wins, the coupon carries over (`storeMergeGuest`).
- [ ] Limits: up to 50 lines; add refuses out-of-stock, requires a variant when the product has variants, and
  increments an existing line; quantity 0 or less removes the line (`STORE/store.cart.service.ts`).
- [ ] Max quantity per line = min(listing cap or store cap `max_qty_per_line` 1–999 default 10, available).
- [ ] Remember the contact typed at checkout on the cart, for the abandoned-cart email (`rememberContact`).

## 9b. Storefront: checkout and payment (storefront)

Routes: `/checkout`, `/order/success?payment=&key=`.
Duncit: `STF/pages/cart/index.tsx`, `STF/components/cart/CartDrawer.tsx`, `CartContents.tsx`, `CartLineRow.tsx`,
`CartSummary.tsx`, `FreeShippingBar.tsx`, `coupon-form/*`, `STF/pages/checkout/index.tsx`, `ContactStep.tsx`,
`contact-form/*`, `address-step/*`, `gift-card-form/*`, `payment-step/index.tsx`, `PaymentMethodPicker.tsx`,
`QuoteSummary.tsx`, `ReviewStep.tsx`, `useCheckoutQuote.ts`, `useCheckoutState.ts`, `usePlaceOrder.ts`,
`STF/components/cod-otp/*`, `STF/components/address-form/*`, `STF/components/auth/*`, `STF/lib/razorpay.ts`,
`STF/pages/order-success/index.tsx`, `STF/graphql/cart.ts`, `STF/graphql/checkout.ts`, `MWEB/` checkout page and
address book; server `STORE/storeCart.model.ts`, `STORE/store.cart.service.ts`, `STORE/store.checkout.service.ts`,
`STORE/store.pricing.ts`, `FINM/coupon/coupon.service.ts`, `PO/productOrder.service.ts` (`createFromPayment`).
dashapp today: `marketing` has coupon check/quote/redeem routes (`DA/portals/marketing/server/src/api_coupons.rs`);
`client` has Razorpay payment links for invoices (`DA/portals/client/server/src/razorpay.rs`). Nothing for a cart.

### Checkout steps

- [ ] Contact: name, email, 10-digit phone; signed-in users are prefilled; guest checkout only when
  `guest_checkout_enabled` (`ContactStep.tsx`, `contact-form/*`). Sign-in dialog offers password, Google and
  one-time code by email or phone (`STF/components/auth/*`).
- [ ] Address: pick a saved address or add one (label, name, phone, email, line 1, line 2, landmark, city, state,
  postal code, country default India); the postal code is checked for delivery; billing same as shipping
  (`address-step/*`). Validation: name required, phone 10 digits, line 1, city, state, postal code 6 digits, then
  the courier's address rules.
- [ ] Gift card: enter a code to apply its balance (Duncit: redeem into coins; dashapp: apply gift card or store
  credit) (`gift-card-form/*`).
- [ ] Payment method: online or cash on delivery; COD shows its fee and the reason when blocked
  (`PaymentMethodPicker.tsx`); test-mode banner when the store runs in dummy mode.
- [ ] Quote summary: items, MRP savings, coupon, prepaid discount, subscription discount, shipping (or "Free"),
  COD fee, store credit used, tax included, round off, total; "not serviceable", "below minimum" and "review cart"
  notices (`QuoteSummary.tsx`, `t('ecommStore.quote.*')`).
- [ ] Review step and Place order (`ReviewStep.tsx`, `usePlaceOrder.ts`).
- [ ] COD one-time code: request (challenge id, expiry, resend-after seconds; a test code in dummy mode), verify,
  then place (`STF/components/cod-otp/*`, `storeRequestCodOtp`, `storeVerifyCodOtp`).
- [ ] Online payment opens the gateway sheet; on success verify the signature; on dismiss keep the order pending
  and let the shopper retry (`STF/lib/razorpay.ts`, `storeVerifyPayment`).
- [ ] Order success page: order number(s), what happens next, link to the order (account path, or the keyed
  guest track link) (`storeOrderConfirmation`).

### Server: quote (`STORE/store.pricing.ts`, `storeCheckoutQuote`)

- [ ] Input: cart token, postal code, payment method `ONLINE` or `COD`, coupon code, redeem store credit, email,
  subscription id.
- [ ] Lines are resolved fresh every time (`resolveStoreLines`); bad lines are flagged, not removed.
- [ ] Deductions in this order:
  1. coupon (a coupon scoped to products applies only to those lines; evaluated by the coupon service with
     channel `STORE`);
  2. prepaid discount = floor(after-coupon amount × `prepaid_discount_pct`), max 50%, online only;
  3. subscription discount = floor(line gross × `autoship_discount_pct`), only for the buyer's own active subscription of
     that product;
  4. add shipping and the COD fee;
  5. store credit comes off last.
- [ ] Tax is inclusive and extracted per line: `gst = taxable × g / (100 + g)` (`computeQuote` in `FINM/payment`).
- [ ] The total is rounded up to a whole currency unit; the difference is `round_off` (`roundUpBill`).
- [ ] Shipping: one parcel per warehouse; the postal code list is checked first; then the courier's
  serviceability for prepaid and COD; the flat fee applies when the courier is not set up or fails; free when the
  goods total reaches `free_shipping_above`.
- [ ] Parcel: volumetric weight = L × B × H / 5000; chargeable = max(dead weight, volumetric); weights add up, the
  largest footprint is used, heights add up to a 120 cm cap (`SR/shiprocket.parcel.ts`).
- [ ] COD block reason, checked in this order: `DISABLED`, `PRODUCT` (a line not COD-able), `PINCODE` (blocked
  list), `MIN_ORDER`, `MAX_ORDER`, `NOT_SERVICEABLE` (`codBlockFor`).
- [ ] `below_minimum` = items total below `min_order_value`.
- [ ] Answer: prepaid discount, shipping total, `shipping_quoted`, serviceable, estimated date, COD fee, credit
  used, subscription discount, discount total, tax amount, round off, total, `cod_available`, `cod_block`,
  `below_minimum`.

### Server: place order (`STORE/store.checkout.service.ts`, `storePlaceOrder`)

- [ ] Refuse when: store closed; guest checkout off for a guest; no buyable lines; below minimum; not
  serviceable; a coupon error.
- [ ] COD: the block must be clear; when `cod_requires_otp`, the verified proof (purpose `STORE_COD`) is consumed
  once.
- [ ] Paths: COD → book a pending payment and settle the order at once; total ≤ 0 → free settlement; dummy mode
  with no gateway → instant capture; otherwise create a gateway order, a pending payment, and return the sheet.
- [ ] The payment carries `metadata.store`: channel, method, discounts, COD fee, MRP total, `access_key` (secret
  for guest viewing), cart owner key.
- [ ] After placing, the cart is marked `CONVERTED` with the payment id.
- [ ] Who may read a payment: the account, the access key, or the guest cart token.
- [ ] On capture, orders are created from the payment (`createFromPayment`): lines grouped per warehouse (one
  order per parcel), idempotent; store-level amounts (COD amount, discount, credit, round off) are split across
  the orders in proportion, the last order takes the remainder; stock is decremented and `sold_count`
  incremented; courier orders start at `AWAITING_SHIPMENT`.
- [ ] Order number `ord_<base36 time><8 hex>`; payment status `PAID`, `PENDING_PAYMENT`, `COD_CONFIRMED`,
  `FAILED`.
- [ ] Coupon use is counted only for captured payments and for booked COD orders (`CONSUMED_REDEMPTION` in
  `FINM/coupon/coupon.service.ts`).

### MCP

- [ ] Duncit has (shopper's own): `MUTATION:storeAddToCart`, `storeClearCart`, `storePlaceOrder` (with address and
  contact argument docs).
- [ ] Needed: `ecomm_quote` (read: price a cart for a postal code and method), `ecomm_cart_get`,
  `ecomm_cart_add`, `ecomm_cart_set_qty`, `ecomm_cart_clear`, `ecomm_place_order` (staff placing an order for a
  customer, for example phone orders).

## 10. Storefront: account, orders, tracking, returns, addresses, support (storefront)

Routes: `/account`, `/account/orders`, `/account/orders/:orderNo`, `/account/addresses`, `/account/returns`,
`/track`, `/contact`.
Duncit: `STF/pages/account/AccountLayout.tsx`, `AccountMenuList.tsx`, `ProfilePage.tsx`, `OrdersPage.tsx`,
`AccountOrderPage.tsx`, `ReturnsPage.tsx`, `addresses/*`, `STF/pages/order-detail/index.tsx`, `OrderActions.tsx`,
`OrderParts.tsx`, `orderLabels.ts`, `ReturnsList.tsx`, `cancel-order/*`, `return-request/*`,
`STF/pages/track/*`, `STF/pages/info/ContactPage.tsx`, `support-ticket-form/*`, `STF/graphql/orders.ts`,
`returns.ts`, `account.ts`, `support.ts`; server `STORE/store.order.service.ts`, `STORE/store.order.mapper.ts`,
`STORE/store.return.service.ts`, `STORE/store.resolver.ts`.
dashapp today: `support` portal has tickets; nothing for shoppers.

- [ ] Sign in: password, Google, one-time code by email or phone (`login`, `loginWithGoogle`, `requestLoginOtp`,
  `loginWithOtp`). Shopper accounts are separate from staff SSO.
- [ ] Profile: name, email, phone (`me`).
- [ ] Address book: list, add, edit, delete, set default; fields label, name, phone, email, line 1, line 2,
  landmark, city, state, postal code, country, default (`myAddresses`, `saveMyAddress`, `deleteMyAddress`,
  `setDefaultMyAddress`).
- [ ] My orders: number, date, items, total, payment state, fulfilment status (`storeMyOrders`).
- [ ] Fulfilment statuses (15) with buyer labels: `PENDING`, `AWAITING_SHIPMENT`, `AWB_ASSIGNED`,
  `PICKUP_SCHEDULED`, `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `READY_FOR_PICKUP`, `PICKED_UP`, `CANCELLED`,
  `RTO`, `RTO_DELIVERED`, `NDR`, `LOST`, `FAILED` (`orderLabels.ts`).
- [ ] Payment states: `PAID`, `PENDING`, `FAILED`, `REFUNDED`, `REFUND_INITIATED`, `COD_PENDING`, `COD_COLLECTED`,
  `CANCELLED` (`paymentStateOf` in `STORE/store.order.mapper.ts`).
- [ ] Order detail: items with returned quantity, amounts (paid, COD due), courier, AWB, tracking link, estimated
  date, tracking events, `can_cancel`, `can_return`, return deadline; download invoice PDF (`storeOrder`,
  `storeInvoicePdf`).
- [ ] Cancel order (reason from `cancel_reasons`): only in `PENDING`, `AWAITING_SHIPMENT`, `AWB_ASSIGNED`,
  `PICKUP_SCHEDULED` (`cancel-order/*`, `storeCancelOrder`).
- [ ] Request a return: pick items and quantities (up to what is left to return), reason from `return_reasons`,
  comments, up to 6 photos (`return-request/*`, `storeRequestReturn`).
- [ ] Returns list per order and on the account (`ReturnsList.tsx`, `storeOrderReturns`, `storeMyReturns`).
- [ ] Return deadline = delivered date + window; `can_return` also needs units left to return.
- [ ] Guest order view with the order number and access key (`/track?order=&key=`, `storeOrder(order_no,
  access_key)`).
- [ ] Track an order by number plus email or phone (`track-order-form/*`, `storeTrackOrder(order_no, contact)`);
  the buyer view hides internal notes and the label.
- [ ] Contact page and support ticket: name, email, phone, subject, category, message, optional order number →
  ticket number (`support-ticket-form/*`, `storeCreateSupportTicket`). In dashapp: publish to the `support`
  portal.
- [ ] Newsletter sign-up from footer and pages with captcha (`subscribeNewsletter`). In dashapp: `marketing`
  audiences.

### MCP

- [ ] Duncit has (shopper's own): `ecomm_store_store_my_orders`, `MUTATION:storeCancelOrder`, `storeRequestReturn`.
- [ ] Needed: `ecomm_customer_orders` (read, staff view of one customer), `ecomm_track_order` (read).

## 11. Orders (`/orders`, `/orders/:orderId`)

Duncit: `PRD/pages/orders/ProductOrdersPage.tsx`, `ProductOrdersTable.tsx`, `ProductOrderDetailPage.tsx`,
`OrderSummaryCard.tsx`, `OrderFulfilmentPanel.tsx`, `OrderCancelRefundCard.tsx`, `OrderTrackingTimeline.tsx`,
`constants.ts`, `queries.ts`; server `STORE/store.order.service.ts`, `STORE/store.order.mapper.ts`,
`PO/productOrder.model.ts`, `PO/productOrder.service.ts`, `PO/productOrder.cancel.ts`, `PO/productOrder.refund.ts`,
`PO/productOrder.notify.ts`, `PO/productOrder.resolver.ts`, `STORE/store.emails.ts`, `STORE/store.whatsapp.ts`.
dashapp today: `finance` records payments and refunds; no orders.

### List

- [ ] Columns: order number, buyer name, buyer email, fulfilment method, fulfilment status, AWB, total, created
  (`ProductOrdersTable.tsx`). The Duncit `pod` column and `PICKUP` method are dropped.
- [ ] Search by order number, buyer name or email, AWB (`storeOrdersTable`).
- [ ] Filters: fulfilment status, payment method (online, COD), payment state, date range, warehouse, courier
  alert (`LOW_WALLET`, `NDR`), guest or account.
- [ ] Export CSV/JSON.

### Detail

- [ ] Summary card: order number, date, buyer (name, email, phone, guest or account, how many orders this customer
  has placed), shipping address, items (image, title, variant, SKU, quantity, returned quantity, price, line
  total) (`OrderSummaryCard.tsx`, `storeAdminOrder`).
- [ ] Payment breakdown: items, MRP total, coupon, prepaid discount, subscription discount, shipping, COD fee,
  credit used, tax, round off, total, amount paid, COD amount and collected date; gateway payment id.
- [ ] Cash collected for this order = `total − discount_total + round_off` (`storeOrderCash`).
- [ ] Fulfilment panel: current status, move forward by hand to a later status with a note (never backwards; final
  states `DELIVERED`, `RTO_DELIVERED`, `LOST`, `CANCELLED`, `PICKED_UP` never change; `CANCELLED` only through
  Cancel) (`OrderFulfilmentPanel.tsx`, `storeUpdateOrderStatus`, `nextStatus`).
- [ ] Shipment section: see group 12.
- [ ] Tracking timeline: every status change and courier scan with time, location and note
  (`OrderTrackingTimeline.tsx`).
- [ ] Internal notes, signed with the staff name, up to 2000 characters; the buyer is not told
  (`storeAddOrderNote`).
- [ ] Returns on this order (`storeReturnsForOrder`).
- [ ] Mark COD collected (`storeMarkCodCollected`).
- [ ] Cancel and refund card: reason (up to 500, shown to the buyer), refund mode original or store credit; shows
  refund status `PENDING`, `PROCESSED`, `RECORDED`, `FAILED`, amount, gateway refund id, error; "Retry refund"
  (`OrderCancelRefundCard.tsx`, `storeAdminCancelOrder`, `retryOrderRefund`).

### Server

- [ ] Status machine with a rank per status, forward-only moves, final states, and a tracking event per change
  (`SR/shiprocket.statusMap.ts` RANK, `STORE/store.order.service.ts`).
- [ ] Cancel (buyer or staff):
  1. claim the order so two cancels cannot both run;
  2. stop the courier first; before pickup a courier failure stops the cancel, after it only warns;
  3. set `CANCELLED` and add a tracking event;
  4. restock when `restock_on_cancel`;
  5. money: COD returns credit used and marks the payment failed once every sibling order is cancelled; prepaid
     refunds this order's cash to the original payment (or as store credit);
  6. record refund facts once in Finance;
  7. email and WhatsApp the buyer.
- [ ] Refund share = this order's cash as a share of the payment's net; the gateway refund is idempotent
  (`attempted_at` plus a lookup by receipt); recorded in Finance exactly once; a refused refund is flagged for a
  manual payout (`PO/productOrder.refund.ts`).
- [ ] After a status change: `DELIVERED` with COD marks cash collected (the payment succeeds once every sibling is
  collected); `RTO_DELIVERED` restocks and refunds; `delivered_at` is stamped; buyer notified.
- [ ] Notifications (`STORE/store.whatsapp.ts`, `STORE/store.emails.ts`): `STORE_ORDER_PLACED`, `SHIPPED`,
  `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `DELIVERY_FAILED` (NDR); email template `store-order-update` with
  the status label map; the order link is the account page, or the keyed track link for a guest.
- [ ] Invoice PDF per payment (`paymentService.invoicePdfBase64`, `storeInvoicePdf`).
- [ ] Customer order history (`storeCustomerOrders`, `forCustomer`).
- [ ] Order model fields: lines (variant, dimensions, return window), courier block (order id, shipment id, AWB,
  courier, label/manifest/invoice URLs, pickup token, estimated date, alert, NDR action), parcel `AUTO` or
  `OVERRIDE`, refund block, payment method, COD amount, `cod_collected_at`, `discount_total`, credit share,
  `round_off`, `access_key` (never returned in lists), cancel fields, notes (`PO/productOrder.model.ts`).

### MCP

- [ ] Duncit has: `ecomm_store_store_orders_table`, `ecomm_store_store_update_order_status`,
  `MUTATION:storeAddOrderNote`, `storeAdminCancelOrder` (refund mode documented), `storeMarkCodCollected`.
- [ ] Needed: `ecomm_orders_list`, `ecomm_order_get`, `ecomm_order_set_status`, `ecomm_order_note`,
  `ecomm_order_cancel` (confirm), `ecomm_order_refund_retry`, `ecomm_order_mark_cod_collected`,
  `ecomm_order_invoice` (read, PDF).

## 12. Shipping and courier operations

Duncit: `PRD/pages/orders/OrderShipmentSection.tsx`, `OrderShipmentDialog.tsx`, `OrderShipmentDocuments.tsx`;
server `STORE/store.shipping.resolver.ts`, `STORE/store.shipping.schema.ts`, `STORE/store.shipping.service.ts`,
`SR/shiprocket.service.ts`, `SR/shiprocket.shipment.ts`, `SR/shiprocket.client.ts`, `SR/shiprocket.gateway.ts`,
`SR/shiprocket.ops.ts`, `SR/shiprocket.tracking.ts`, `SR/shiprocket.webhook.ts`, `SR/shiprocket.scheduler.ts`,
`SR/shiprocket.readiness.ts`, `SR/shiprocket.account.ts`, `SR/shiprocket.endpoint.ts`, `SR/shiprocket.parcel.ts`,
`SR/shiprocket.statusMap.ts`, `SR/shiprocketSession.model.ts`.
dashapp today: nothing; Integrations has no courier category.

- [ ] Book shipment: list couriers with rate, estimated days and COD support, choose one or take the recommended
  one (`storeShipmentCouriers`, `storeBookShipment`, `storeCreateShipment`). AWB, label, pickup are created.
- [ ] Parcel override: weight and dimensions for this order; `AUTO` uses the packaging rules
  (`storeSetParcel`).
- [ ] Change the shipping address, allowed only before the courier has the order (`storeUpdateShippingAddress`).
- [ ] Documents: label, invoice, manifest for one or many orders as one PDF (`storeShipmentFile(ids, kind)`).
- [ ] Refresh tracking now (`storeRefreshTracking`).
- [ ] Courier alerts list: low wallet, NDR, failed bookings (`storeShipmentAlerts`).
- [ ] Retry failed bookings in batches of 50 (`storeRetryFailedBookings`).
- [ ] NDR answer: re-attempt delivery (with a new date, phone or address note) or return to origin
  (`storeAnswerNdr`).
- [ ] Courier status page: connected account, sandbox flag, areas `ORDERS`, `COURIERS`, `PICKUP`, `WALLET` each
  `OK`, `FORBIDDEN`, `FAILED` or `NOT_CHECKED`, blockers marked `BLOCKING` or `WARNING`, reconnect
  (`storeShiprocketStatus`, `storeShiprocketReconnect`, `SR/shiprocket.readiness.ts`).
- [ ] COD ledger: COD orders delivered, cash due from the courier, remitted, outstanding, over a day window
  (`storeCodLedger(days)`).
- [ ] Courier webhook: `POST` with an `x-api-key` header compared in constant time against the accepted keys; body
  up to 256 KB; applies the scan by AWB; always answers 200 unless the key is wrong (401)
  (`SR/shiprocket.webhook.ts`).
- [ ] Tracking sweep job: pulls tracking for stale shipments on an interval as a cluster-wide job
  (`SR/shiprocket.scheduler.ts`, `startClusterJob`, `sweepStaleTracking`).
- [ ] Courier label mapping to statuses (label rules, `SR/shiprocket.statusMap.ts`).
- [ ] Session token cached and refreshed; credentials hashed to notice changes (`SR/shiprocket.account.ts`,
  `SR/shiprocketSession.model.ts`).

### MCP

- [ ] Duncit has: `MUTATION:storeCreateShipment`, `storeRefreshTracking`, `storeAnswerNdr`.
- [ ] Needed: `ecomm_shipment_couriers` (read), `ecomm_shipment_book`, `ecomm_shipment_set_parcel`,
  `ecomm_shipment_update_address`, `ecomm_shipment_documents` (read), `ecomm_shipment_alerts` (read),
  `ecomm_shipment_retry_failed`, `ecomm_ndr_answer`, `ecomm_courier_status` (read), `ecomm_cod_ledger` (read).

## 13. Returns and refunds (`/returns`)

Duncit: `PRD/pages/returns/ReturnsPage.tsx`, `ReturnDetailDialog.tsx`, `returnColumns.tsx`, `labels.ts`,
`useReturnActions.ts`, `queries.ts` (pod shop returns, generic parts kept); server `STORE/storeReturn.model.ts`,
`STORE/store.return.service.ts`, `SR/shiprocket.returns.ts`, `PSR/` (generic rules only), `STORE/store.emails.ts`.
dashapp today: `finance` has refund logs; no returns.

- [ ] Columns: return number (`RET-XXXXXX`), buyer, items, status, gross, pickup, created (`returnColumns.tsx`).
- [ ] Filters: status, date, refund mode; search by return or order number and buyer.
- [ ] Detail dialog: items with quantity and unit price, reason, comments, photos, estimated refund, events,
  pickup status, admin note (`ReturnDetailDialog.tsx`, `storeAdminReturn`).
- [ ] Actions by status (`useReturnActions.ts`, `storeUpdateReturn`):
  - `REQUESTED` → `APPROVED` or `REJECTED`;
  - `APPROVED` → `PICKUP_SCHEDULED`, `RECEIVED` or `REJECTED`;
  - `PICKUP_SCHEDULED` → `RECEIVED` or `REJECTED`;
  - `RECEIVED` → `REFUNDED` or `CLOSED`;
  - `REFUNDED` → `CLOSED`; `REJECTED` → `CLOSED`.
- [ ] Approve books a courier return pickup; "Book pickup" retries it (`storeBookReturnPickup`).
- [ ] Received with "restock" puts the units back (`storeRestockReturn`).
- [ ] Refund: amount (defaults to the estimate) and mode original or store credit.
- [ ] Rules (`STORE/store.return.service.ts`): returns enabled; inside the window; reason required; quantity up to
  what is claimable; product returnable. Estimate = goods − the line's share of order discounts.
- [ ] Refund cap: at most cash + credit − already refunded; cash refunds at most cash − already refunded
  (`assertWithinOrder`).
- [ ] Return pickup status mapping and tracking (`SR/shiprocket.returns.ts`, `applyReturnTracking`); "return
  arrived" mail (`mailStoreReturnArrived`).
- [ ] Email `store-return-update` on every change.

### MCP

- [ ] Duncit has: `ecomm_store_store_returns_table`, `MUTATION:storeUpdateReturn`, `storeBookReturnPickup`,
  `storeRestockReturn`.
- [ ] Needed: `ecomm_returns_list`, `ecomm_return_get`, `ecomm_return_update` (status, refund amount and mode,
  note), `ecomm_return_book_pickup`, `ecomm_return_restock`.

## 14. Customers, abandoned carts and cart reminders (`/cart/settings`)

Duncit: `PRD/pages/cart-settings/CartSettingsPage.tsx`, `cart-settings-form/*`, `queries.ts`;
server `STORE/store.admin.catalog.service.ts`, `CART/productCartSettings.model.ts`, `CART/productCart.scheduler.ts`,
`CART/productCart.service.ts`, `STORE/storeCart.model.ts`, `STORE/store.emails.ts`.
dashapp today: `crm` holds contacts; nothing joins them to orders.

- [ ] Customers table: aggregated from orders by email: name, email, phone, orders, total spent, first and last
  order, guest or account (`storeCustomersTable`). In dashapp, link each to a CRM contact through events.
- [ ] Customer detail: orders, returns, addresses, store credit balance, subscriptions.
- [ ] Abandoned carts table: owner (account or guest), email, phone, lines, value, last activity, reminded at
  (`storeCartsTable`). A cart is abandoned after 1 hour idle (up to 7 days in the dashboard queue).
- [ ] "Send reminder" on one cart; needs an email (`storeRemindCart`).
- [ ] Cart settings form (`CART/productCartSettings.model.ts`, `CART_SETTINGS_BOUNDS`):
  - [ ] in-app nudge on/off; delay 1–1440 minutes (default 10); auto-hide 3–60 seconds (default 8);
  - [ ] reminder email on/off; first after 1–720 hours (default 3); repeat every 1–720 hours (default 24); at
    most 1–20 emails (default 3).
- [ ] Reminder sweep every 15 minutes reads the settings on each run (`CART/productCart.scheduler.ts`); email
  `store-cart-reminder` is marketing (honours unsubscribe).

### MCP

- [ ] Duncit has: `ecomm_store_store_carts_table`, `MUTATION:storeRemindCart`, `updateProductCartSettings`.
- [ ] Needed: `ecomm_customers_list`, `ecomm_customer_get`, `ecomm_carts_list`, `ecomm_cart_remind`,
  `ecomm_cart_settings_get`, `ecomm_cart_settings_save`.

## 15. Subscriptions (Duncit "autoship") (storefront and admin)

Route: `/autoship` (shop); admin list in the sibling console.
Duncit: `STF/pages/autoship/index.tsx`, `SubscriptionCard.tsx`, `useSubscriptionActions.ts`, `autoship-edit-form/*`,
`STF/pages/product/autoship-subscribe/*`, `STF/components/autoship-plan/*`, `STF/graphql/autoship.ts`;
server `STORE/storeSubscription.model.ts`, `STORE/store.autoship.service.ts`, `STORE/store.autoship.discount.ts`,
`STORE/store.scheduler.ts`, `STORE/store.emails.ts`.
dashapp today: nothing.

- [ ] Subscribe from the product page: quantity 1–99, frequency from the allowed list (or 1–26 weeks when the list is
  empty), mode `COD_AUTO` (order placed automatically, cash on delivery) or `REMIND` (email when due).
- [ ] `COD_AUTO` needs COD available and the one-time code; its first order is placed now. `REMIND` starts at
  now + frequency.
- [ ] My subscriptions: status `ACTIVE`, `PAUSED`, `CANCELLED`, next run, last run, run count, events (up to 50);
  edit quantity, frequency or mode; pause or resume; skip one (next run + frequency); cancel; "order now" adds to
  the cart (`storeCreateSubscription`, `storeUpdateSubscription`, `storePauseSubscription`,
  `storeSkipSubscription`, `storeCancelSubscription`, `storeSubscriptionOrderNow`, `storeMySubscriptions`).
- [ ] Subscription discount at checkout only for the buyer's own active subscription and only on that product
  (`STORE/store.autoship.discount.ts`).
- [ ] Run job every 30 minutes (first run 2 minutes after start), after the back-in-stock sweep
  (`STORE/store.scheduler.ts`): `REMIND` sends `store-autoship-due` once per cycle (`reminded_for`); `COD_AUTO`
  books a COD order; a failure retries the next day; 3 failures in a row pause the subscription.
- [ ] Admin: subscriptions table and set status (`storeSubscriptionsTable`, `storeAdminSetSubscriptionStatus`).
- [ ] Settings: `autoship_enabled` (default off), `autoship_discount_pct` 0–50, `autoship_frequencies` in weeks (empty = any 1–26) (`STORE/storeSettings.model.ts`).

### MCP

- [ ] Duncit has: `ecomm_store_store_subscriptions_table`, `ecomm_store_store_my_subscriptions`,
  `MUTATION:storeAdminSetSubscriptionStatus`, `storeCreateSubscription`, `storeUpdateSubscription`,
  `storePauseSubscription`, `storeCancelSubscription`.
- [ ] Needed: `ecomm_subscriptions_list`, `ecomm_subscription_get`, `ecomm_subscription_set_status`,
  `ecomm_subscriptions_run_due` (write, runs the job now).

## 16. Store settings and payment accounts

Duncit: `STORE/storeSettings.model.ts`, `STORE/store.admin.resolver.ts` (`storeAdminSettings`, `storeSaveSettings`,
`storeAdminRazorpayAccounts`, `storePaymentsTable`), `STF/graphql/settings.ts` (`storeSettings`), settings argument
docs in `MCP/catalog/docs/store.docs.ts` (`SETTINGS_INPUT`).
dashapp today: nothing; the payment gateway account lives in the Tech portal for invoices only.

- [ ] Store identity: `store_enabled` (default false; off closes ordering and stops subscriptions), name up to 80,
  tagline up to 160, logo, favicon, Open Graph image, support email, phone, WhatsApp, social links, payment
  badges, home greeting.
- [ ] Announcement bar: enabled, text up to 200, link.
- [ ] Checkout: guest checkout (default on), minimum order value (0 = none), free shipping above, flat shipping fee,
  max quantity per line 1–999 (default 10).
- [ ] Cash on delivery: enabled, fee up to 10,000, minimum and maximum order value (0 = no limit), one-time code
  required (default on), blocked postal codes (anything not 6 digits is dropped).
- [ ] Prepaid discount % (up to 50).
- [ ] Returns: enabled, window days (default 7), return reasons, cancel reasons, restock on cancel.
- [ ] SEO defaults: title, description.
- [ ] Policies: four HTML pages.
- [ ] Navigation links and footer links (up to 12 each).
- [ ] Subscriptions block (see group 15).
- [ ] `serviceable_pincodes_enabled`; `dummy_mode` (test checkout without a gateway, shows a banner).
- [ ] Currency symbol.
- [ ] Payment account: pick which connected gateway account takes store payments (`razorpay_account`,
  `storeAdminRazorpayAccounts`).
- [ ] Store payments table: every store payment with status, method, amount, gateway id (`storePaymentsTable`).
- [ ] Settings save is a patch: a field left out keeps its value.
- [ ] Public settings answer (`storeSettings`) never includes secrets or internal fields (`publicSettingsOut`).

### MCP

- [ ] Duncit has: `MUTATION:storeSaveSettings` (every field documented with limits).
- [ ] Needed: `ecomm_settings_get`, `ecomm_settings_save`, `ecomm_payments_list`.

## 17. Coupons (`/coupons`, `/coupons/:couponId`)

Duncit: `CPN/CouponsPage.tsx`, `CPN/CouponsTable.tsx`, `CPN/CouponDateField.tsx`,
`CPN/CouponFormDialog/CouponFormDialog.tsx`, `CouponScopeFields.tsx`, `defaults.ts`, `CPN/coupon/coupon.form.ts`,
`coupon.types.ts`, `CPN/detail/CouponDetailPage.tsx`, `CouponFacts.tsx`, `redemptionColumns.tsx`, `CPN/queries.ts`,
`CPN/i18n.ts`; server `FINM/coupon/coupon.model.ts`, `coupon.service.ts`, `coupon.validator.ts`,
`coupon.resolver.ts`, `coupon.schema.ts`; store scope `STORE/store.admin.catalog.service.ts` (`storeCouponsTable`,
`storeSaveCoupon`, `storeDeleteCoupon`).
dashapp today: `DA/portals/marketing` has a `coupons` module (code, description, discountPct, minOrder, maxUses,
perUserLimit, usedCount, validFrom, validUntil, campaign, active) and check/quote/redeem/usage routes
(`DA/portals/marketing/server/src/api_coupons.rs`). It has no product scope, no store channel, no redemption
table tied to orders and no detail figures. Extend it there and let `ecomm` call it through events, or give `ecomm`
its own store-scoped coupons; decide once.

- [ ] Columns: code, description, discount %, scope, valid from, valid until, used count, status (active,
  scheduled, expired, used up, off), created (`CPN/CouponsTable.tsx`).
- [ ] Search by code or description; filter by scope and active.
- [ ] Create and edit dialog (`CPN/CouponFormDialog/*`, `CPN/coupon/coupon.form.ts`):
  - [ ] `code`: required, unique, stored uppercase, trimmed; "A coupon with this code already exists";
  - [ ] `description`;
  - [ ] `discount_pct`: 1–100, required;
  - [ ] scope: Duncit `GLOBAL`, `POD`, `STORE` → dashapp `ALL` or `PRODUCTS` (pick `product_ids`); `POD`
    dropped;
  - [ ] `valid_from`, `valid_until` date fields in the organization time zone (`CPN/CouponDateField.tsx`);
  - [ ] `max_uses` (1 or more, empty = unlimited), `per_user_limit` (1 or more, empty = unlimited),
    `min_order_amount` (0 or more);
  - [ ] `is_active`.
- [ ] Detail page (`CPN/detail/CouponDetailPage.tsx`, `CouponFacts.tsx`, `couponStats`): used count, unique users,
  total discount, order value of discounted orders, remaining uses (empty when uncapped), last redeemed at.
- [ ] Redemptions table: payment id, user name, order total, coupon discount, status, date
  (`redemptionColumns.tsx`, `couponRedemptionsTable`).
- [ ] Delete coupon (confirm).
- [ ] Preview: try a code against an amount and see the discount or the refusal reason (`previewCoupon`).

### Server (`FINM/coupon/coupon.service.ts`)

- [ ] Evaluate (pure read): refusals, in order: inactive or unknown ("Invalid or inactive coupon code"); scope does
  not match the channel; not active yet; expired; below minimum order; usage cap reached; the same person (account,
  or a guest's email) over the per-user limit ("You have already used this coupon").
- [ ] Discount comes off in whole currency units rounded down.
- [ ] A product-scoped code applies only to the matching lines.
- [ ] Redemptions counted: captured payments plus booked COD orders; `used_count` is incremented by the checkout
  finalizer only.

### MCP

- [ ] Duncit has: `ecomm_store_store_coupons_table`, `MUTATION:createCoupon`, `updateCoupon`, `deleteCoupon`,
  `storeDeleteCoupon`, `QUERY:previewCoupon`.
- [ ] Needed: `ecomm_coupons_list`, `ecomm_coupon_get` (with stats), `ecomm_coupon_save`, `ecomm_coupon_delete`,
  `ecomm_coupon_redemptions`, `ecomm_coupon_preview`.

## 18. Store credit (replaces Duncit Coins where the shop uses them)

Duncit: coin use at checkout (`redeem_coins` in `STF/graphql/cart.ts`, `applyCoins` in `FINM/payment`), refunds as
coins (`refund_mode: COINS` in `STORE/store.order.service.ts`, `STORE/store.return.service.ts`), gift cards redeemed
into coins (`FINM/giftcard/giftcard.service.ts`, `FINM/physicalGiftCard/physicalGiftCard.service.ts`), referral
rewards in coins (`ENG/referral/referral.service.ts`), `myCoinBalance` (`STF/graphql/account.ts`).
dashapp today: nothing.

- [ ] One balance per customer in the store currency, kept as a ledger: each row has type (`ISSUE`, `SPEND`,
  `REFUND`, `EXPIRE`, `ADJUST`), amount, balance after, source (gift card, refund, referral, staff), reference,
  who, when.
- [ ] Shop: show the balance in the account and a "Use store credit" switch at checkout; credit comes off last and
  never below zero.
- [ ] A cancelled COD order gives back the credit it used.
- [ ] Refund mode `STORE_CREDIT` on cancel and on returns credits at once.
- [ ] Staff: customer credit page with the ledger and a manual adjust (amount, reason).
- [ ] Liability = sum of balances; shown on the loyalty dashboard (group 22).
- [ ] Optional expiry (months) per source.
- [ ] Not ported: Duncit Coin earning rules, coin settings and the coin dashboard (Duncit business model).

### MCP

- [ ] Needed: `ecomm_credit_balance` (read), `ecomm_credit_ledger` (read), `ecomm_credit_adjust` (write, reason).

## 19. Virtual gift cards (`/gift-cards/virtual/*`, `/gift-cards/settings`)

Routes: `/gift-cards/virtual/dashboard`, `/gift-cards/virtual/cards`, `/gift-cards/virtual/cards/:id`,
`/gift-cards/virtual/logs`, `/gift-cards/settings`.
Duncit: `LOY/pages/gift-cards/virtual/*`, `LOY/pages/gift-cards/settings/*`; server `FINM/giftcard/giftcard.model.ts`,
`giftcard.service.ts`, `giftcard.admin.service.ts`, `giftcard.settings.service.ts`, `giftcard.facts.ts`,
`giftcard.resolver.ts`, `giftcard.schema.ts`; shop `STF/pages/checkout/gift-card-form/*`.
dashapp today: nothing.

- [ ] Dashboard (`giftCardAdminStats(months)`): cards sold, value sold (sum of issue rows), cards redeemed, value
  redeemed, outstanding value on live unexpired cards (liability), expired value (breakage), validity months;
  monthly sold vs redeemed series, oldest first, empty months as zero. Invariant: outstanding + expired + redeemed =
  sold.
- [ ] Cards table: code, buyer, recipient name and email, design, initial amount, balance, status (`ACTIVE`,
  `REDEEMED`), expires, redeemed by and when, created (`giftCardsTable`).
- [ ] Card detail: the card, its payment, its ledger, what it was redeemed into (`giftCardAdminDetail`).
- [ ] Logs: every issue and redeem row with amount and balance after (`giftCardTransactionsTable`).
- [ ] Settings form (`updateGiftCardSettings`): denomination chips, minimum and maximum custom amount (whole
  units), validity months, maximum quantity per order, physical cards enabled, physical shipping fee (flat, once per
  order), courier pickup location, parcel weight and dimensions.
- [ ] Shop: buy a gift card (amount chip or custom, quantity, design, recipient name and email, message up to 300)
  (`giftCardStorefront`); "my gift cards" held and gifted (`myGiftCards`); look up a card by code
  (`giftCardByCode`).
- [ ] Redeem: Duncit turns the full value into coins and the first redeemer of a shared code wins; a repeat call by
  the same person adds 0 (`redeemGiftCard`). dashapp: redeem into store credit, or apply the balance directly at
  checkout with partial use.
- [ ] Card fields: code (unique, uppercase), purchaser, recipient, message, scope, initial amount, balance, status,
  payment id, line index, design, order, expires at (`FINM/giftcard/giftcard.model.ts`).

### MCP

- [ ] Duncit has: generated tools for `giftCardAdminStats`, `giftCardsTable`, `giftCardTransactionsTable`,
  `giftCardAdminDetail`, `updateGiftCardSettings`.
- [ ] Needed: `ecomm_giftcards_stats`, `ecomm_giftcards_list`, `ecomm_giftcard_get`, `ecomm_giftcard_ledger`,
  `ecomm_giftcard_settings_get/save`, `ecomm_giftcard_issue` (staff-issued card, reason), `ecomm_giftcard_void`.

## 20. Physical gift cards (`/gift-cards/physical/*`)

Routes: `/gift-cards/physical/dashboard`, `/generate`, `/cards`, `/cards/:id`, `/batches`, `/batches/:id`, `/history`.
Duncit: `LOY/pages/gift-cards/physical/*`; server `FINM/physicalGiftCard/physicalGiftCard.model.ts`,
`physicalGiftCard.codes.ts`, `physicalGiftCard.service.ts`, `physicalGiftCard.admin.service.ts`,
`physicalGiftCard.resolver.ts`, `physicalGiftCard.schema.ts`.
dashapp today: nothing.

- [ ] Dashboard (`physicalGiftCardAdminStats(months)`): minted, redeemed, voided, outstanding value, monthly series.
- [ ] Generate form, checked against the live policy (`physicalGiftCardPolicy`: max value per card = gift card
  maximum amount, max cards per batch, validity months): label up to 120, value per card, quantity 1–500 (unassigned)
  or one card per chosen customer (up to 500), expiry date (default: validity from today)
  (`generatePhysicalGiftCards`).
- [ ] Batches table and batch page: label, value, quantity, assigned, expires, created by, linked order
  (`physicalGiftCardBatchesTable`, `physicalGiftCardBatch`).
- [ ] Cards table (all or one batch): card number, value, status `ACTIVE`, `REDEEMED`, `VOID`, assigned customer,
  redeemed by and when, expires (`physicalGiftCardsTable`).
- [ ] Card page: details, history, "Show passcode" (every reveal is written to history), Void with a reason up to
  300 (`physicalGiftCardAdminDetail`, `physicalGiftCardPasscode`, `voidPhysicalGiftCard`).
- [ ] Batch print file: every card with its passcode; the export is written to history
  (`physicalGiftCardBatchPasscodes`).
- [ ] History table: events `GENERATED`, `REDEEMED`, `VOIDED`, `REDEEM_FAILED`, `PASSCODE_VIEWED`,
  `PASSCODES_EXPORTED` with actor, value, note (`physicalGiftCardEventsTable`).
- [ ] Codes (`physicalGiftCard.codes.ts`): card number 9 digits with no leading zero (`/^[1-9]\d{8}$/`), passcode
  16 random digits shown in groups of 4; input strips spaces and dashes; uniqueness by the database with 3 retries.
- [ ] Redeem (shop): a wrong number and a wrong passcode give the same answer; too many wrong tries lock redeeming
  for that customer for an hour ("Too many wrong tries. Please wait an hour and try again.")
  (`redeemPhysicalGiftCard`). History keeps only the passcode's last 4 digits.

### MCP

- [ ] Duncit has: generated tools for the queries and mutations above.
- [ ] Needed: `ecomm_physical_cards_stats`, `ecomm_physical_batches_list`, `ecomm_physical_batch_generate`
  (confirm), `ecomm_physical_cards_list`, `ecomm_physical_card_void` (reason), `ecomm_physical_history`. Passcode
  reveal and export are not exposed to MCP.

## 21. Gift card designs and gift card orders (`/gift-cards/designs`, `/gift-cards/orders`)

Routes: `/gift-cards/designs`, `/gift-cards/designs/:id`, `/gift-cards/orders`, `/gift-cards/orders/:id`.
Duncit: `LOY/pages/gift-cards/designs/*`, `LOY/pages/gift-cards/orders/*`; server
`FINM/giftcardOrder/giftCardDesign.model.ts`, `giftCardDesign.service.ts`, `giftCardOrder.model.ts`,
`giftCardOrder.service.ts`, `giftCardOrder.admin.service.ts`, `giftCardOrder.shipment.ts`, `giftCardOrder.notify.ts`,
`giftCardActivity.model.ts`, `giftCardOrder.resolver.ts`, `giftCardOrder.schema.ts`.
dashapp today: nothing.

- [ ] Designs table and form: name up to 120, category up to 80 (pick from used categories,
  `giftCardDesignCategories`), front and back images (required), active, sort order, printed stock
  (`giftCardDesignsTable`, `createGiftCardDesign`, `updateGiftCardDesign`).
- [ ] The first design added becomes the default; "Make default" (`setDefaultGiftCardDesign`).
- [ ] Adjust printed stock by a delta with a reason (`adjustGiftCardDesignStock`).
- [ ] Orders table: order number, buyer, mode `DIGITAL` or `PHYSICAL`, design, amount, quantity, cards value,
  shipping fee, total, payment status (`PENDING`, `PAID`, `FAILED`, `REFUNDED`), fulfilment status, created
  (`giftCardOrdersTable`); stats card (`giftCardOrderStats`).
- [ ] Physical fulfilment statuses: `PENDING`, `PROCESSING`, `PRINTED`, then the courier statuses
  `AWAITING_SHIPMENT` … `DELIVERED`, `NDR`, `RTO`, `RTO_DELIVERED`, `LOST`, `CANCELLED`, `FAILED`.
- [ ] Order page: buyer, recipient, message, address, cards issued, batch, stock consumed or short, tracking events,
  last error (`giftCardOrderAdmin`).
- [ ] Actions: mark printed, correct the address before booking, book courier, refresh tracking, download the label
  (`markGiftCardOrderPrinted`, `updateGiftCardOrderAddress`, `bookGiftCardOrderShipment`,
  `refreshGiftCardOrderTracking`, `giftCardOrderLabelFile`).
- [ ] Digital orders email the cards to the recipient (`emailed_at`); shop shows "my gift card orders" with tracking
  (`myGiftCardOrders`, `myGiftCardOrder`).

### MCP

- [ ] Duncit has: `MUTATION:updateGiftCardDesign` (documented) plus generated tools for the rest.
- [ ] Needed: `ecomm_giftcard_designs_list/save/set_default/adjust_stock`, `ecomm_giftcard_orders_list`,
  `ecomm_giftcard_order_get`, `ecomm_giftcard_order_mark_printed`, `ecomm_giftcard_order_book_shipment`.

## 22. Referrals and loyalty dashboard (`/`, `/referrals/*`)

Routes: `/` (Loyalty dashboard), `/referrals/dashboard`, `/referrals/history`, `/referrals/settings`.
Duncit: `LOY/pages/dashboard/DashboardPage.tsx`, `LoyaltyKpis.tsx`, `LiabilityChart.tsx`, `LoyaltyInsights.tsx`,
`insights.ts`, `useLoyaltyOverview.ts`, `LOY/pages/referrals/*`; server `ENG/referral/referral.model.ts`,
`referral.service.ts`, `referral.admin.service.ts`, `referral.facts.ts`, `referral.notify.ts`,
`referral.resolver.ts`, `referral.schema.ts`, `referral.admin.resolver.ts`, `referral.admin.schema.ts`.
dashapp today: nothing.

- [ ] Loyalty KPIs: total liability (with hint), store credit outstanding (Duncit: coins outstanding and holders),
  virtual gift card outstanding, physical gift card outstanding, referrals joined, referrals awaiting first payment,
  referral conversion % (`LoyaltyKpis.tsx`).
- [ ] Liability chart over the months window (`LiabilityChart.tsx`).
- [ ] Insights list with tone success, warning or info (`insights.ts`): share of credit spent (≥ 50% good), credit
  issued vs spent in the window, referral conversion (≥ 50% good) and awaiting, idle codes, incomplete referral
  payouts (warning), share of sold and printed card value redeemed.
- [ ] Referral dashboard (`referralAdminStats(months)`): codes issued, referrals, conversion, payouts, monthly series.
- [ ] Referrals table: who referred whom, code, date, reward status; search by code or either person
  (`referralsTable`).
- [ ] Referrers table: every customer's code and what it brought in (`referrersTable`).
- [ ] Settings: gift line, share message up to 500 that the share sheet pre-fills, reward for referrer and for
  referred (Duncit: coins per referral; dashapp: store credit or a coupon) (`updateReferralSettings`).
- [ ] Shop: "my referral" (code made on first read, people brought in), apply a code once per account and not your
  own (`myReferral`, `applyReferralCode`). Reward is paid after the referred customer's first paid order.
- [ ] Not ported: `redeemPodReferral` (pods).

### MCP

- [ ] Duncit has: generated tools for `referralsTable`, `referrersTable`, `referralSettings`, `referralAdminStats`,
  `updateReferralSettings`.
- [ ] Needed: `ecomm_loyalty_overview`, `ecomm_referrals_stats`, `ecomm_referrals_list`, `ecomm_referrers_list`,
  `ecomm_referral_settings_get/save`.

## 23a. Vendors: onboarding and review (optional marketplace mode)

Routes: `/catalog/brands`, `/catalog/brands/:brandId`, `/ecomm/brands`, `/ecomm/brands/:brandId`, `/studio-options`.
Duncit: `PRD/pages/catalog-brands/CatalogBrandsPage.tsx`, `CatalogBrandsTable.tsx`, `CatalogBrandDetailPage.tsx`,
`BrandSummaryCard.tsx`, `BrandCommercePanel.tsx`, `ShopVisibilitySwitch.tsx`, `brand-form/*`;
`PRD/pages/ecomm/BrandsReviewPage.tsx`, `BrandsReviewTable.tsx`, `brandReviewCells.tsx`, `brandStatus.ts`,
`BrandReviewDetails.tsx`, `brand-review-detail/*` (BrandHeaderCard, BrandStatusPanel, BrandSubmissionSection,
BrandWizardSteps, BrandConsentPanel, BrandIntegrationsPanel, BrandIntegrationCard, ShiprocketSandboxControl,
useBrandStepLabels), `ReviewBrandDialog.tsx`, `reviewBrandRules.ts`, `SHELL/studio-flags/*`;
server `BRAND/ecommBrand.model.ts`, `ecommBrand.service.ts`, `ecommBrand.completion.ts`, `ecommBrand.integrations.ts`,
`ecommBrand.analytics.ts`, `ecommBrand.resolver.ts`, `ecommBrand.schema.ts`, `SR/shiprocket.account.ts` (vendor
courier accounts).
dashapp today: nothing. Off by default; a single-brand store skips groups 23a, 23b and 24.

- [ ] Vendors table: logo, name, city, approved products, commission %, status, active, created
  (`CatalogBrandsTable.tsx`).
- [ ] Review queue table: logo, name, city, completion, integrations, approved products, pickup, status, submitted
  (`BrandsReviewTable.tsx`).
- [ ] Vendor statuses `DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`; withdraw a submission.
- [ ] Onboarding steps (`BRAND/ecommBrand.completion.ts`): details, business, address, payout (optional), categories,
  media, documents, review, consent, integration. All required steps except integration gate review.
- [ ] Vendor fields: number, owner, name, logo, cover, tagline, description, categories, website, Instagram, contact
  person, email, phone, commission % 0–100, registered business name, GSTIN, PAN, established year, city, state,
  documents (type, URL, uploaded at), shipping mode (`BRAND/ecommBrand.model.ts`).
- [ ] Consent: the vendor signs the published vendor policy (policy id, slug, title, content hash, signed name and
  date). In dashapp: the `legal` portal publishes the policy.
- [ ] Integrations: vendor connects its own payment gateway and courier accounts (sandbox switch for the courier);
  staff recheck, review and disconnect (`connectBrandShiprocket`, `connectBrandRazorpay`, `recheckBrandIntegration`,
  `reviewBrandIntegration`, `setBrandShiprocketSandbox`). Secrets are sealed.
- [ ] Review dialog: approve or reject with a note; rules on what must be complete (`ReviewBrandDialog.tsx`,
  `reviewBrandRules.ts`, `approveEcommBrand`, `rejectEcommBrand`).
- [ ] Admin edit, set commission, set active, show or hide in the shop, delete (`adminUpdateEcommBrand`,
  `setBrandCommission`, `setEcommBrandActive`, `ShopVisibilitySwitch.tsx`, `adminDeleteEcommBrand`).
- [ ] Vendor analytics (views, clicks, sales) (`BRAND/ecommBrand.analytics.ts`, `brandAnalytics`).
- [ ] Vendor app menu switches (Duncit Studio Options: one switch per menu option of the vendor app)
  (`SHELL/studio-flags/StudioOptionFlagsPage.tsx`). Only if dashapp ships a vendor self-service app.

### MCP

- [ ] Needed: `ecomm_vendors_list`, `ecomm_vendor_get`, `ecomm_vendor_review` (approve or reject, confirm),
  `ecomm_vendor_set_commission`, `ecomm_vendor_set_active`, `ecomm_vendor_integrations_recheck`.

## 23b. Vendors: vendor catalogue, listings, pickups and requests (optional marketplace mode)

Routes: `/catalog/brands/:brandId/products` (+ `/new`, `/:id/edit`), `/ecomm/product-requests`,
`/ecomm/brand-request`, `/ecomm/product-request`, `/warehouse-approval`.
Duncit: `PRD/pages/catalog-brands/delivery-pincodes/*`, `PRD/pages/ecomm/ProductsReviewPage.tsx`,
`ProductsReviewTable.tsx`, `ListingReviewDetails.tsx`, `ReviewListingDialog.tsx`, `BrandProductsTable.tsx`,
`BrandPickupPanel.tsx`, `BrandPickupRow.tsx`, `PickupLocationsPanel.tsx`, `pickup-location-form/*`,
`deliveryTarget.ts`, `ecomm-requests/*` (BrandRequestPage, ProductRequestPage, EcommRequestPage, ChangeRequestList,
queries), `requestsQueries.ts`, `PRD/pages/warehouse-approval/*`, `MWEB/` brand-orders and brand-returns;
server `VINV/inventory.service.ts` (listings), `BRAND/ecommBrand.service.ts` (pickups, delivery postal codes),
`PO/productOrder.brand.ts`, `PO/productOrder.brandNotify.ts`.
dashapp today: nothing.

- [ ] Vendor delivery postal codes: add, remove, sync; table (`BrandDeliveryPincodesPanel.tsx`,
  `addBrandDeliveryPincodes`, `removeBrandDeliveryPincodes`, `syncBrandDeliveryPincodes`).
- [ ] Vendor pickup addresses: list, add, edit, set default, activate, register with courier
  (`PickupLocationsPanel.tsx`, `saveBrandPickupLocation`, `setDefaultBrandPickupLocation`,
  `SetBrandPickupLocationActive`, `RegisterBrandPickupWithShiprocket`); approval queue approve or deny
  (`WarehouseApprovalPage.tsx`, `ApproveWarehouseRequest`, `DenyWarehouseRequest`).
- [ ] Product listing requests: table with name, delivery target, stock, commission %, status, created, review
  (`ProductsReviewTable.tsx`); review dialog approve or reject with notes and commission
  (`ReviewListingDialog.tsx`, `reviewProductListing`).
- [ ] Change requests from vendors listed per brand and product (`ecomm-requests/*`, `ChangeRequestList.tsx`).
- [ ] Vendor-side order handling and emails (book, refresh, update address, files, cancel) (`PO/productOrder.brand.ts`,
  `PO/productOrder.brandNotify.ts`).

### MCP

- [ ] Duncit has: `MUTATION:submitProductListing`, `updateMyProductListing`, `updateMyProductListingQuantity`,
  `deleteMyProductListing`, `reviewProductListing`, `saveBrandPickupLocation`, `deleteBrandPickupLocation`,
  `setDefaultBrandPickupLocation`, `setDefaultMyBrandPickupLocation`, `saveBrandSocialLinks`.
- [ ] Needed: `ecomm_listings_list`, `ecomm_listing_review`, `ecomm_vendor_pickups_list`,
  `ecomm_vendor_pickup_decide`, `ecomm_vendor_postcodes_list/add/remove`.

## 24. Vendors: deletion requests and deletion refunds (optional marketplace mode)

Routes: `/deletion-requests/products`, `/deletion-requests/brands`, `/deletion-requests/refunds`,
`/deletion-requests/settings`.
Duncit: `PRD/pages/deletion-requests/DeletionRequestsPage.tsx`, `deletionColumns.tsx`, `DeletionReviewDialog.tsx`,
`DeletionImpactView.tsx`, `DeletionRefundsPage.tsx`, `refundColumns.tsx`, `refundQueries.ts`,
`DeletionSettingsPage.tsx`, `deletion-settings-form/*`, `labels.ts`, `queries.ts`; server `DEL/catalogDeletion.model.ts`,
`catalogDeletion.service.ts`, `catalogDeletion.impact.ts`, `catalogDeletion.window.ts`, `catalogDeletion.executor.ts`,
`catalogDeletion.orders.ts`, `catalogDeletion.scheduler.ts`, `catalogDeletion.notify.ts`, `catalogDeletion.pub.ts`,
`catalogDeletion.resolver.ts`, `catalogDeletion.schema.ts`.
dashapp today: nothing.

- [ ] A vendor asks to delete a live product or brand; the item leaves the shop at once (no new orders); staff
  approve or reject; on the chosen date the deletion runs only once every order and return on it is settled.
- [ ] Request fields: number, kind `PRODUCT` or `BRAND` (a brand request carries one child product request per
  product still sold), mode `WAIT_FOR_ORDERS` or `CANCEL_AND_REFUND`, reason up to 1000, scheduled date, status
  `PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN`, `COMPLETED`, open orders at request, requested by, reviewed by,
  review note up to 2000, cancelled orders, failed refunds, history.
- [ ] Table columns: brand, product, request number, status, mode, scheduled for, open orders, requested by, created
  (`deletionColumns.tsx`).
- [ ] Review dialog with an impact view (open orders, returns, money at stake) (`DeletionReviewDialog.tsx`,
  `DeletionImpactView.tsx`, `reviewCatalogDeletion`).
- [ ] Refunds table for orders cancelled by a deletion: order, request, buyer, brand, lines, total, refund status,
  amount, credit, cancelled, refunded, gateway refund id, error (`refundColumns.tsx`, `deletionRefundsTable`).
- [ ] Settings: notice window minimum and maximum days, counted in whole days in the organization time zone
  (`DEL/catalogDeletion.window.ts`, `updateCatalogDeletionWindow`).
- [ ] Executor job runs due deletions; cancel-and-refund mode cancels and refunds every open order in full
  (`DEL/catalogDeletion.executor.ts`, `catalogDeletion.scheduler.ts`); vendor and buyers notified.

### MCP

- [ ] Needed: `ecomm_deletions_list`, `ecomm_deletion_get` (with impact), `ecomm_deletion_review` (confirm),
  `ecomm_deletion_refunds_list`, `ecomm_deletion_window_get/save`.

## 25. MCP tools: how Duncit does it and what `ecomm` needs

- [ ] Duncit makes one MCP tool per GraphQL query or mutation (about 2,000), named `<console>_<operation>` (for
  example `ecomm_store_store_orders_table`), plus hand-written ones. Each runs the same resolver as the console, so
  permissions, history and notifications match (`MCP/README.md`, `MCP/catalog/endpoints.ts`).
- [ ] One connector per console (`https://mcp.duncit.com/<portal>/mcp`) and one gateway with search, describe and
  call (`MCP/README.md`).
- [ ] Argument docs for the store and inventory tools: every field's meaning and limit, the full-save warning, the
  reorder rule, the address and contact fields (`MCP/catalog/docs/store.docs.ts`,
  `MCP/catalog/docs/inventory.docs.ts`).
- [ ] Risky writes need a reason, and some need a confirm flag (`MCP/catalog/risk.ts`).
- [ ] In dashapp: declare `mcp_tools` on the `ecomm` extension with `McpTool::read` and `McpTool::write` (which add
  `org` and `reason`). Every entity gets a list, a get and its writes. The full list is in each group's MCP lines
  above. Write tools that move money or cannot be undone (cancel, refund, void, generate cards, vendor and deletion
  review) require a confirm flag.
- [ ] Never exposed to MCP: gateway and courier secrets, order `access_key`, physical card passcodes and their export.

## Skipped Duncit routes (Duncit business model)

| Duncit route | Why it is skipped |
| --- | --- |
| `LOY` `/duncit-coin/dashboard` | Duncit Coin is Duncit's own currency; store credit (group 18) replaces it where the shop needs a balance |
| `LOY` `/duncit-coin/transactions` | Duncit Coin ledger |
| `LOY` `/duncit-coin/transactions/:id` | Duncit Coin transaction detail |
| `LOY` `/duncit-coin/settings` | Duncit Coin earning and spending rules |
| `LOY` `/smart-incentive/dashboard` | Timed discount a host offers on a pod page (pods, hosts) |
| `LOY` `/smart-incentive/settings` | Settings for that pod-page discount |
| `LOY` `/commission-offers/dashboard` | Commission offers tied to pods |
| `LOY` `/commission-offers/all` | Commission offers tied to pods |
| `LOY` `/commission-offers/pods` | Pods on commission offer |
| `LOY` `/commission-offers/:id` | One pod commission offer |
| `PRD` `/settings/pod-shop-slider` | Slider for the in-pod shop (pod shop) |
| `STF` `/account/pet` | Pet profile (pet-specific) |
| `MWEB` cart pod groups (`CartPodGroup`) and the pod shop return form | Pod shop cart and returns (pod shop); the generic cart and returns are ported |
| `PRD` inventory "linked pods" panel (`inventoryProductLinkedPods`, `podsForProduct`, `availablePodProducts`) | Products offered inside pods (pods) |

Routes that are not skipped but renamed: `STF` `/pet/:slug` becomes `/type/:slug`; `PRD` `/orders` and `/returns`
(pod shop orders and returns) become the store's Orders and Returns with the pod parts removed; the products
console's brand, review, request, warehouse-approval, studio-options and deletion-request routes move to the
optional Vendors groups (23, 24).

## Shared building blocks missing from the platform

Engine (`DA/engine/src`):

- [ ] Payment gateway provider (Integrations category `payments`): create an order, return the checkout sheet,
  verify the signature, webhook, refund (idempotent by receipt), look up a payment, test mode. Today only the
  `client` portal has Razorpay payment links (`DA/portals/client/server/src/razorpay.rs`), and Integrations has no
  payments category (`DA/portals/integrations/server/src/providers.rs`).
- [ ] Courier provider (Integrations category `shipping`): serviceability and rates, create order and AWB, pickup,
  label, invoice and manifest PDFs, cancel, tracking webhook and sweep, NDR action, return pickup, pickup
  addresses, wallet and readiness probe.
- [ ] Money and tax helpers: integer minor units, inclusive tax extraction, round-up to a whole unit with a round-off
  line, proportional split with the remainder on the last part, ordered discount pipeline.
- [ ] Shopper identity for public routes: customer accounts (password, Google, one-time code) separate from staff
  SSO, guest tokens, keyed guest access to one order, captcha.
- [ ] One-time code challenges with a purpose, expiry, resend delay and a single-use proof (COD check, sign-in).
- [ ] Status machine helper: rank per status, forward-only moves, final states, an event per change (capped list).
- [ ] Balance ledger: issue, spend, refund, expire rows with balance after; liability totals; used by store credit
  and gift cards.
- [ ] Secret codes: random numeric codes with uniqueness retry, masked storage, audited reveal and export, lockout
  after wrong tries.
- [ ] Number sequences: order, return and request numbers, SKU minting, unique slug with suffix.
- [ ] Faceted search: one aggregation with derived fields, filters, sort and facet counts (brands, facets, price
  range).
- [ ] PDF output: invoices and merged shipping documents.
- [ ] CSV import keyed by a column (SKU) with per-row errors and a dry run.
- [ ] Public storefront serving: server-rendered pages, sitemap, JSON-LD, manifest, robots, custom domain per store.

UI (`DA/ui/src`):

- [ ] Shop kit: product card, price with MRP and discount, rating stars and histogram, image gallery with swipe,
  variant picker, quantity stepper, badges.
- [ ] Cart drawer, free-shipping progress bar, coupon box, quote summary.
- [ ] Checkout stepper for shoppers (contact, address, payment, review), address form with postal code check and
  locate-me, one-time code input.
- [ ] Filter panel: facet groups with counts, price range, active chips, sort toolbar, mobile filter screen.
- [ ] Section blocks for home and deals pages (hero carousel, tiles, sliders, countdown, banners) and a section
  editor with a schedule window.
- [ ] Drag-to-reorder list for types, categories, facets, collections, sections and pages (`TreeEditor.tsx` covers
  the category tree only).
- [ ] Rich text / HTML editor field for descriptions, content tabs and store pages.
- [ ] Ordered image list field (gallery, front and back images) with upload or URL.
- [ ] Tracking timeline (status and scan events with time and place).
- [ ] Base64 PDF download and print helper (labels, invoices, card print files).
- [ ] Shopper sign-in dialog (password, Google, one-time code).
