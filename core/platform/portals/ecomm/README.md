# Ecomm portal

`ecomm.dashapp.cloud`: the shop of an organization. Staff keep products with variants and stock, collections, orders from
payment to delivery, returns and refunds, customers, reviews and loyalty points. Shoppers browse and order without an
account on the shop page at `/p/:org`, once the organization opened it in the shop settings.

- `portal.json`: the records. Products, stock movements, orders, payments, returns, customers, reviews and loyalty
  entries, collections, back-in-stock requests, coupons and notices (emails) are `"writes": "extension"`; categories,
  brands, filters, shop pages, shipping rates and tax rates are plain lists. Product types,
  sales channels, payment methods, stock reasons, cancel reasons, return reasons and couriers are option lists, so every
  organization has its own.
- `server/`: the `portal-ecomm` crate. `routes.rs` the API, `mcp.rs` the MCP tools (both call the same functions),
  `products.rs` (`products/shape.rs` variants and page texts), `stock.rs`, `pricing.rs` the sums of an order, `orders.rs`
  (`orders/steps.rs` payments, status, refunds, cancelling), `returns.rs`, `customers.rs` (customers and points),
  `reviews.rs`, `collections.rs`, `coupons.rs`, `bulk.rs` changes to many products and the parcel file, `alerts.rs` back in
  stock, `notices.rs` the emails, `store.rs` the public API (`store/catalogue.rs` lists and product pages,
  `store/checkout.rs` cart and checkout, `store/mine.rs` a shopper's own order), `settings.rs`, `dashboard.rs`, `ai.rs` the product texts, `guard.rs` the rules of the plain lists,
  `money.rs` whole minor units, `tx.rs` transactions.
- `web/`: the pages in `web/src/` (`custom.tsx` lists them): dashboard, `orders/`, `returns/`, `products/`, stock,
  customers, loyalty, reviews, collections, back in stock and settings. Payments, coupons, categories, brands, filters,
  shop pages, emails and rates are the standard lists. `web/src/store/` is the shop page; `main.tsx` opens it for `/p/:org`.

## How it works

- **Money** is counted on the server in whole minor units (paise, cents), never with floats; the currency is the
  organization's. Callers may send a quote for the same sums without saving anything. An order costs its items, minus
  the discount, minus points, plus shipping, rounded to whole units when the shop wants that. Prices include tax or not,
  by a setting; tax is worked out per line and shipping can have its own.
- **Stock** changes in the same MongoDB transaction as the order, return or count that moves it, and every change is a
  stock movement with its reason and the balance after it. Two orders cannot sell the same last piece. A product can
  allow selling without stock, or not be counted at all.
- **Order status**: `pending`, `paid`, `packed`, `shipped`, `delivered`, only forward; `cancelled` until it is sent.
  Unpaid orders move on only when they are paid on delivery. Cancelling puts stock (by a setting) and points back. What
  was ordered can change while the order is pending, the address until it is sent. Every step is on the timeline.
- **Payments and refunds are records of money that moved elsewhere**: nothing is charged or sent back by this portal. A
  refund is never more than what was paid.
- **Returns** are for delivered orders, within the days the shop sets; later ones need an owner or admin. `requested`,
  `approved`, `received`, then `refunded` or `closed` (without a refund); or `rejected`. Receiving says how many pieces go back on the shelf; the refund is
  at most what the pieces cost the customer.
- **Products** go on sale when they have a price and what the settings ask for (photo, category, description, stock).
  Up to 60 variants over the product's options; SKUs are unique and made when left empty.
- **Collections** hold products chosen by hand in an order, or everything on sale that fits rules (category with all
  under it, brand, type, tags, price, percent off, featured, in stock). They can have a first and last day.
- **Filters** are the shop's own (Material, Fit); a product takes values from them and shoppers narrow lists by them.
- **Coupons** are made in Marketing and copied here by events. Whether a code counts (dates, smallest order, total uses,
  uses per person by email or phone) is decided in the order's transaction. A coupon takes the place of a typed discount
  and goes on counting for its order when that changes.
- **Pay on delivery** can have a charge, a smallest and largest order, and postal codes where it is not offered. **Pay
  afterwards** shows the shop's own note on how to pay; an order nobody paid can be cancelled by itself after some days.
- **A shopper's order** is found with its number and the email or phone number, with the address and contact covered. Cancelling,
  sending back and reviewing need the random key the browser made at the checkout (kept here only as a hash), or both the email and the phone.
  Wrong details and an unknown number get the same answer. Public writes are rate limited and have a trap for robots.
- **Cart, saved products and contact details** stay in the shopper's browser; prices, stock and totals always come from
  the server, and a checkout sent twice with the same key is one order.
- **Emails** about orders, returns and refunds are `notices`, written in the same transaction as what they tell about, only when
  the shop turned them on. Back-in-stock emails go out within 15 minutes after a product is back.
- **Loyalty points** (off until the shop turns them on) are earned once an order is delivered and paid, and taken back with a refund. Every change
  is an entry with its balance.

## API (`/api/o/:org/shop/...`)

Any member of the organization with this portal is shop staff. (M) is for owners and admins.

| Route | What it does |
| --- | --- |
| `GET dashboard?days=7\|30\|90\|365&offset=` | Sales against the period before, what waits to be done, top products, low stock, sales per day, status, channel and payment. |
| `GET settings`, `PUT settings` (M) | How the shop works; only what is sent changes. |
| `POST products`, `GET/PUT products/:id`, `DELETE` (M) | A product with options, variants, photos and page texts. |
| `POST products/status` | `{ ids, status }`, up to 100; answers what became of each. |
| `POST products/bulk` | `{ ids, category?, brand?, parcel? }`, up to 100: files products and sets the parcel of every variant. |
| `GET parcels`, `POST parcels` | Weight and size of every variant as CSV; read it back as `{ csv }`, with a reason for each row left out. |
| `POST collections`, `GET/PUT/DELETE collections/:id` | `{ values, products }`: a collection by rules or with chosen products. |
| `POST collections/preview` | What rules would find, before saving. |
| `POST alerts/send` | Writes now to those whose product is back (`{ product? }`). |
| `POST products/:id/duplicate`, `POST products/:id/describe` | A draft copy; texts suggested by the AI (saves nothing). |
| `GET stock?q=&only=low\|out`, `POST stock` | Levels per variant; pieces in or out, or a count, for several lines at once. |
| `POST orders`, `POST orders/quote` | Place an order; work out what it would cost. A `reference` cannot be used twice. |
| `GET/PUT orders/:id` | By id or number; `PUT` while it is pending. `POST orders/:id/quote` prices the change. |
| `POST orders/:id/contact`, `status`, `payments`, `notes` | Contact and address, the next step, money received, a note. |
| `POST orders/:id/refunds` (M), `POST orders/:id/cancel` | Money given back; cancel (a refund with it is (M)). |
| `POST returns`, `GET returns/:id`, `POST returns/:id/status` | Open a return (`late` is (M)), approve, reject, receive. |
| `POST returns/:id/refund` (M) | The money for a received return. |
| `POST customers`, `GET/PUT customers/:id`, `DELETE` (M) | Customers; only one who never ordered can be deleted. |
| `POST reviews`, `POST reviews/:id`, `DELETE reviews/:id` (M) | Add a review, show or hide it and reply. |
| `GET loyalty`, `POST loyalty` (M) | The points program; give or take points. |

Lists of records (search, filters, export) are the engine's `/api/o/:org/m/:module`. Shipping and tax rates change only
for owners and admins there, also in a workflow; a category, brand or tax rate in use cannot be deleted.

## Public API (`/api/public/shop/:org/...`)

No session; any origin, so an organization's own website or app can use it too. Everything is 404 while the shop page is off.

| Route | What it does |
| --- | --- |
| `GET ` (the shop itself), `logo`, `images/:id`, `pages/:slug` | Name, contact, menu and rules of the shop; only photos shoppers may see; its own texts. |
| `GET home`, `GET products`, `GET suggest?q=` | Rows of the first page; products by category, collection, brand, type, filters, price, sale, stock and search, with counts and an order, or by `slugs`; suggestions. |
| `GET products/:slug`, `GET products/:slug/reviews` | A product with its variants and related products; its reviews and stars. |
| `POST delivery`, `POST cart` | Does the shop deliver there and for how much; the sums of a cart with a coupon. |
| `POST orders` | Places an order with the browser's own random `key`, paid on delivery or afterwards. |
| `POST orders/find`, `cancel`, `return`, `review` | A shopper's own order. |
| `POST alerts` | Asks for one email when a variant is back. |

## Events

Out: the normal record events `ecomm.<module>.created`, `.updated` and `.deleted` of products, orders, payments,
returns, customers, reviews, loyalty entries, categories, brands, collections, filters, shop pages, notices, shipping rates
and tax rates. `ecomm.orders.*` is how
other portals hear of a sale. Stock movements send none; a product sends `updated` when it runs low, runs out or is back.

`ecomm.notices.created` asks the Communications portal to send an email (`email`, `subject`, `body`, `kind`). **Communications
needs a reaction for it**; until it has one, notices stay `queued` and nobody gets an email.

In: `marketing.coupons.created`, `.updated` and `.deleted` keep the copy of the coupons; `communications.messages.updated`
marks a notice as sent or failed and drops the text of a sent one.

On a schedule: back-in-stock emails every 15 minutes, orders of the shop page that nobody paid every hour.

## MCP tools

Staff: `get_shop_dashboard`, `get_product`, `save_product`, `set_product_status`, `duplicate_product`,
`suggest_product_texts`, `list_stock`, `adjust_stock`, `get_shop_settings`, `quote_order`, `place_order`, `get_order`,
`change_order`, `change_order_contact`, `record_payment`, `set_order_status`, `add_order_note`, `cancel_order` (confirm),
`open_return`, `get_return`, `set_return_status`, `get_customer`, `save_customer`, `get_loyalty_overview`, `add_review`,
`moderate_review`, `change_products`, `import_parcels`, `get_collection`, `preview_collection`, `save_collection`,
`delete_collection` (confirm), `send_stock_alerts`.

Owners and admins: `delete_product`, `save_shop_settings`, `refund_order`, `refund_return`, `delete_customer`,
`adjust_points`, `delete_review`, all with confirm; and a refund with `cancel_order` or a `late` return.

The engine's record tools read every list and write categories, brands, filters, shop pages and rates.

## Not here yet

A payment gateway, couriers with booking and live tracking, shopper accounts, a code by phone before paying on delivery,
WhatsApp messages, pages made by the server for search engines and an own domain, a builder for the first page, invoices
made on the server (they print from the browser), store credit, gift cards, subscriptions and other sellers. Marketing
does not hear how often a coupon was used here.

## Tests

- Rust (`server/src/tests/`, with `TEST_MONGODB_URI`): every route and rule, two orders for the last piece or the last use
  of a coupon, what strangers may see and do on the shop page, other organizations, members and owners, the MCP tools.
- Web: every page and dialog and the whole shop page, 100% covered.
