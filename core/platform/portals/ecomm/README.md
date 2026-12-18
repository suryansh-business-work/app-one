# Ecomm portal

`ecomm.dashapp.cloud`: the shop of an organization, run by its staff. Products with variants and stock, orders from
payment to delivery, returns and refunds, customers, reviews and loyalty points. There is no storefront yet: orders are
entered by staff or placed through the API or MCP.

- `portal.json`: the records. Products, stock movements, orders, payments, returns, customers, reviews and loyalty
  entries are `"writes": "extension"`; categories, brands, shipping rates and tax rates are plain lists. Product types,
  sales channels, payment methods, stock reasons, cancel reasons, return reasons and couriers are option lists, so every
  organization has its own.
- `server/`: the `portal-ecomm` crate. `routes.rs` the API, `mcp.rs` the MCP tools (both call the same functions),
  `products.rs` (`products/shape.rs` variants and page texts), `stock.rs`, `pricing.rs` the sums of an order, `orders.rs`
  (`orders/steps.rs` payments, status, refunds, cancelling), `returns.rs`, `customers.rs` (customers and points),
  `reviews.rs`, `settings.rs`, `dashboard.rs`, `ai.rs` the product texts, `guard.rs` the rules of the plain lists,
  `money.rs` whole minor units, `tx.rs` transactions.
- `web/`: the pages in `web/src/` (`custom.tsx` lists them): dashboard, `orders/`, `returns/`, `products/`, stock,
  customers, loyalty, reviews and settings. Payments, categories, brands and rates are the standard lists.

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

## Events

Out: the normal record events `ecomm.<module>.created`, `.updated` and `.deleted` of products, orders, payments,
returns, customers, reviews, loyalty entries, categories, brands, shipping rates and tax rates. `ecomm.orders.*` is how
other portals hear of a sale. Stock movements send none; a product sends `updated` when it runs low, runs out or is back.

In: none of its own.

## MCP tools

Staff: `get_shop_dashboard`, `get_product`, `save_product`, `set_product_status`, `duplicate_product`,
`suggest_product_texts`, `list_stock`, `adjust_stock`, `get_shop_settings`, `quote_order`, `place_order`, `get_order`,
`change_order`, `change_order_contact`, `record_payment`, `set_order_status`, `add_order_note`, `cancel_order` (confirm),
`open_return`, `get_return`, `set_return_status`, `get_customer`, `save_customer`, `get_loyalty_overview`, `add_review`,
`moderate_review`.

Owners and admins: `delete_product`, `save_shop_settings`, `refund_order`, `refund_return`, `delete_customer`,
`adjust_points`, `delete_review`, all with confirm; and a refund with `cancel_order` or a `late` return.

The engine's record tools read every list and write categories, brands and rates.

## Not here yet

A storefront with cart and checkout, a payment gateway, couriers and tracking, messages to customers, coupons with rules
(a discount and its code are typed in), invoices made on the server (they print from the browser), store credit, gift
cards, subscriptions and other sellers.

## Tests

- Rust (`server/src/tests/`, with `TEST_MONGODB_URI`): every route and rule, two orders for the last piece, other
  organizations, members and owners, the MCP tools.
- Web: every page and dialog, 100% covered.
