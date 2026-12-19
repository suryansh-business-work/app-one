# Ecomm portal

`ecomm.dashapp.cloud`: the shop of an organization. Staff keep products with variants and stock, collections, orders from
payment to delivery, returns and refunds, customers, reviews, loyalty points, store credit, gift cards, friends who were
sent, carts left behind, the postal codes the shop delivers to and occasions that dress the shop up. Shoppers browse and
order on the shop page at `/p/:org`, as a guest or with an account, once the organization opened it in the shop settings.

- `portal.json`: the records. Products, stock movements, orders, payments, returns, customers, reviews and loyalty
  entries, collections, back-in-stock requests, coupons and notices (emails) are `"writes": "extension"`; categories,
  brands, filters, shop pages, shipping rates and tax rates are plain lists. Product types,
  sales channels, payment methods, stock reasons, cancel reasons, return reasons and couriers are option lists, so every
  organization has its own.
- `server/`: the `portal-ecomm` crate. `routes.rs` the API, `mcp.rs` the MCP tools (both call the same functions),
  `products.rs` (`products/shape.rs` variants and page texts), `stock.rs`, `pricing.rs` the sums of an order, `orders.rs`
  (`orders/steps.rs` payments, status, refunds, cancelling), `parcels.rs` couriers (`parcels/shape.rs` size, prices and news, `parcels/desk.rs` parcels that need somebody and many orders at once), `remittances.rs` money collected at the door, `activity.rs` what happened with a product, `returns.rs`, `customers.rs` (customers and points),
  `reviews.rs`, `collections.rs`, `coupons.rs`, `bulk.rs` changes to many products and the parcel file, `alerts.rs` back in
  stock, `accounts.rs` shoppers who sign in, `credit.rs` store credit, `giftcards.rs`, `referrals.rs`, `carts.rs` carts left
  behind, `postcodes.rs`, `own.rs` the collections these keep beside the records, `notices.rs` the emails, `store.rs` the public API (`store/catalogue.rs` lists and product pages,
  `store/checkout.rs` cart and checkout, `store/mine.rs` a shopper's own order, `store/account.rs` the account), `settings.rs`, `dashboard.rs`, `ai.rs` the product texts, `guard.rs` the rules of the plain lists,
  `money.rs` whole minor units, `tx.rs` transactions.
- `web/`: the pages in `web/src/` (`custom.tsx` lists them): dashboard, `orders/`, `shipping/` (parcels that need somebody, money at the door), `returns/`, `products/`, stock,
  customers, loyalty, reviews, collections, coupons, back in stock and settings; `print/` has labels with barcodes and the print window; `programs/` has store credit, gift cards, friends,
  carts and postal codes. Payments, categories, brands, filters,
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
- **Parcels** (off until the shop turns them on): the order page asks the couriers for their prices, books one, gets the label, says
  where the parcel is and calls it back before it is fetched. The courier's account is in Integrations; this portal only asks
  with events and waits for the answer. Weight and size come from the products, pieces stacked on each other, with the shop's usual
  weight and box for what a product does not say; staff can correct both before asking. An order has one parcel, so nobody can book it twice; after it is
  cancelled, or when the courier said no, it can be booked again. Prices count for a day and only for the order as it was. While a parcel is with a
  courier the order cannot be cancelled and its address cannot change. Booked makes an order `packed`, fetched `shipped`, delivered `delivered`, never
  back; late or repeated news changes nothing. Cancelling an order whose parcel is booked asks the courier first: the order is
  cancelled as soon as the parcel is, and stays when the courier says no. When a delivery fails or a parcel comes back, the team's address gets an email. Shoppers
  see the status, the courier, the expected day and the places on their order.
- **Parcels that need somebody** (not booked, booked and not fetched for too long, not delivered, coming back) stand in one list, the oldest first. A failed delivery is answered
  with another try (a day and a word for the courier) or the way back. The couriers are asked through Integrations, which has to know the kinds `retry` and `return`.
- **Many orders at once**: book the recommended courier, open their labels, and print invoices, packing slips, address labels and the list for the courier.
- **Money at the door**: an order paid on delivery is on its way, with the courier or received. Writing a payout of the courier down
  pays all of its orders or none, also when two people do it at once; what the courier kept as a fee is kept with the payout.
- **Payments and refunds are records of money that moved elsewhere**: nothing is charged or sent back by this portal. A
  refund is never more than what was paid.
- **Returns** are for delivered orders, within the days the shop sets; later ones need an owner or admin. `requested`,
  `approved`, `received`, then `refunded` or `closed` (without a refund); or `rejected`. Receiving says how many pieces go back on the shelf; the refund is
  at most what the pieces cost the customer.
- **Products** go on sale when they have a price and what the settings ask for (photo, category, description, stock, tax code, weight and size of every variant).
  Up to 60 variants over the product's options; SKUs are unique and made when left empty. A variant can have a batch with the day
  it was made and the day it keeps until, and a smallest and largest number for one order. Past that day it is not sold on the shop page; the stock page
  lists what is past or near it. Labels with a barcode (Code 128) are printed from a product or the stock page.
- **Collections** hold products chosen by hand in an order, or everything on sale that fits rules (category with all
  under it, brand, type, tags, price, percent off, featured, in stock). They can have a first and last day.
- **Filters** are the shop's own (Material, Fit); a product takes values from them and shoppers narrow lists by them.
- **Coupons** are made in Marketing and copied here by events. Whether a code counts (dates, smallest order, total uses,
  uses per person by email or phone) is decided in the order's transaction. Here the shop says what a code
  counts for: products, categories with all under them, brands, collections, at most an amount off, only a first order. A coupon takes the place of a typed discount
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

- **Accounts** (off until the shop turns them on): a shopper signs in with a code of six digits from an email, no password.
  The code counts 10 minutes and five tries, at most five are sent to an address in an hour, and the answer is the same
  whether the shop knows the address or not. Codes and sessions are kept as hashes; a session is an HttpOnly cookie of this
  shop's address, lasts 30 days and has nothing to do with the sign-in of staff. Because of the cookie the account works on
  the shop page of DashApp, not on another website that uses the public API. A shop can ask everybody to sign in to order.
- **Store credit** is a log that is only added to; what is left stands on the customer and changes in the same
  transaction, so two checkouts at once cannot spend the same credit. Credit can end after some days; what ends first is
  used first. What an order paid with credit goes back as credit when it is cancelled or refunded; money can also be
  given back as credit, when the shopper asks for it or staff choose so.
- **Gift cards**: shoppers choose an amount and a design, pay as the shop's note says, and the codes go out by email once
  staff write the payment down (or on the day that was chosen). Staff can also give or sell cards. Only a hash and the
  last four characters of a code are kept, so sending it again makes a new code. A card is used once, as a whole, into the
  store credit of who signed in with it; after five wrong codes an account has to wait.
- **Friends**: every account has a code and a link. Who signs up with it counts as the friend of one customer; that customer
  gets store credit or a coupon once, when the friend's first order that is large enough was delivered and paid. A friend with the
  same phone number as the customer does not count. A later return does not take the reward back.
- **Carts left behind** are kept only of shoppers who signed in or typed their email at the checkout, for 90 days. As many
  reminders as the shop sets go out by themselves, after the hours the shop sets; staff can send another one, at most once a day. A small note on the shop page can also tell shoppers that their cart waits. Every reminder has a
  link to say no more.
- **Postal codes** (if the shop delivers only to a list): days until it arrives and pay on delivery per code; typed, read from CSV, or
  suggested by the AI for a place and picked by a person.
- **Test mode**: orders of the shop page are marked as tests and are paid with a pretended payment. They move no stock, points or credit, use
  no coupon, are left out of the dashboard and can be deleted together.
- **Occasions** are a plain list with a first and last day: a greeting, announcement, colour, picture, logo and an effect over the page.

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
| `GET stock?q=&only=low\|out\|expiring`, `POST stock` | Levels per variant; pieces in or out, or a count, for several lines at once. |
| `POST orders`, `POST orders/quote` | Place an order; work out what it would cost. A `reference` cannot be used twice. |
| `GET/PUT orders/:id` | By id or number; `PUT` while it is pending. `POST orders/:id/quote` prices the change. |
| `POST orders/:id/contact`, `status`, `payments`, `notes` | Contact and address, the next step, money received, a note. |
| `POST orders/:id/parcel/rates` | Asks the couriers for prices; `{ weight, length, width, height }` (grams, cm) only where it differs. |
| `POST orders/:id/parcel/retry`, `return`, `done` | Answers a delivery that failed: `{ date?, note? }`; `done` takes it off the list. |
| `GET shipping?status=booking\|pickup\|delivery\|back` | Parcels that need somebody, with how many of each. |
| `POST shipping/book`, `labels`, `papers` | `{ orders }`, many at once: books the recommended courier, gives or asks for labels (each order answers for itself), everything printed papers say. |
| `GET cod?status=&days=`, `GET cod/payouts`, `POST cod/payouts` | Orders paid at the door by where their money is; payouts of couriers; `{ orders, received?, method, reference, date?, note }` writes one down. |
| `GET coupons/:id`, `PUT coupons/:id` (M) | A coupon with what it brought; what it counts for. |
| `GET products/:id/activity` | 30 days of a product: opened, sold, moved, and who changed what. |
| `POST orders/:id/parcel/book`, `label`, `track`, `cancel` | Books `{ courier }` from the prices (else the recommended one); a new label, where it is, call it back. The answer shows in `parcel` of the order once `waiting` is null. |
| `POST orders/:id/refunds` (M), `POST orders/:id/cancel` | Money given back; cancel (a refund with it is (M)). |
| `POST returns`, `GET returns/:id`, `POST returns/:id/status` | Open a return (`late` is (M)), approve, reject, receive. |
| `POST returns/:id/refund` (M) | The money for a received return. |
| `POST customers`, `GET/PUT customers/:id`, `DELETE` (M) | Customers; only one who never ordered can be deleted. |
| `POST reviews`, `POST reviews/:id`, `DELETE reviews/:id` (M) | Add a review, show or hide it and reply. |
| `GET loyalty`, `POST loyalty` (M) | The points program; give or take points. |
| `GET credit`, `POST credit` (M) | The store credit log with its figures; `{ customer, amount, take, note, until? }` gives or takes. |
| `GET gift-cards`, `GET gift-cards/:id`, `POST gift-cards` (M) | Cards and their story; `{ card, method, reference }` gives or sells new ones. |
| `POST gift-cards/:id/payment` | Writes the payment down for the whole purchase and sends its codes. |
| `POST gift-cards/:id/send` (M), `cancel` (M) | A new code to an address (the old one stops working); cancel, with the money given back. |
| `GET referrals` | Friends, what they bought, what was given for them and who sends the most. |
| `GET carts`, `POST carts/:id/remind` | Carts left behind; one more reminder. |
| `GET postcodes`, `POST postcodes` (M), `POST postcodes/delete` (M) | The list; `{ list }` adds and changes, `{ codes }` deletes. |
| `POST postcodes/import` (M), `POST postcodes/suggest` (M) | `{ csv }`, with a reason for each row left out; `{ place }` asks the AI (saves nothing). |
| `POST test-orders/delete` (M) | Every test order with its returns and payments. |

The lists take `q`, `status`, `customer`, `page` and `pageSize`.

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
| `GET account` | Who is signed in: details, addresses, points, store credit and the code for friends; `{ account: null }` for a guest. |
| `POST account/code`, `verify`, `sign-out` | Sends a code to an email; opens the session with it; ends this session or all of them. |
| `POST account/profile`, `addresses`, `addresses/delete` | Changes what the account keeps. |
| `GET account/orders`, `returns`, `credit` | Only the shopper's own, by page. |
| `POST account/redeem` | A gift card becomes store credit. |
| `GET gift-cards`, `POST gift-cards` | Amounts and designs; orders a card. |
| `POST cart/keep`, `cart/restore`, `cart/stop` | Keeps a cart for a reminder; the two links of the reminder. |

## Events

Out: the normal record events `ecomm.<module>.created`, `.updated` and `.deleted` of products, orders, payments,
returns, customers, reviews, loyalty entries, categories, brands, collections, filters, shop pages, notices, shipping rates
and tax rates. `ecomm.orders.*` is how
other portals hear of a sale. Stock movements send none; a product sends `updated` when it runs low, runs out or is back.

`ecomm.notices.created` asks the Communications portal to send an email (`email`, `subject`, `body`, `kind`). Until
Communications can send email, notices stay `queued` and nobody gets one, also no sign-in code and no gift card. The text of a code or a
gift card is never kept here, only in the event.

`ecomm.shipping-requests.created` asks Integrations for a courier (`kind`: rates, book, label, track, cancel), see "Parcels" in its README.

In: `integrations.shipping-answers.created` answers that, and `integrations.shipments.created` and `.updated` are news of a parcel;
they may come twice, late or in another order.

`marketing.coupons.created`, `.updated` and `.deleted` keep the copy of the coupons; `communications.messages.updated`
marks a notice as sent or failed and drops the text of a sent one.

On a schedule: back-in-stock emails, gift cards whose day has come and reminders of carts every 15 minutes; orders of the shop
page that nobody paid and store credit that ended every hour.

Sign-in codes, gift cards and reminders are notices too. They are sent even when the shop does not email about orders.

## MCP tools

Staff: `get_shop_dashboard`, `get_product`, `save_product`, `set_product_status`, `duplicate_product`,
`suggest_product_texts`, `list_stock`, `adjust_stock`, `get_shop_settings`, `quote_order`, `place_order`, `get_order`,
`change_order`, `change_order_contact`, `record_payment`, `set_order_status`, `add_order_note`, `cancel_order` (confirm),
`ask_parcel_prices`, `book_parcel` (confirm), `get_parcel_label`, `track_parcel`, `cancel_parcel` (confirm),
`open_return`, `get_return`, `set_return_status`, `get_customer`, `save_customer`, `get_loyalty_overview`, `add_review`,
`moderate_review`, `change_products`, `import_parcels`, `get_collection`, `preview_collection`, `save_collection`,
`delete_collection` (confirm), `send_stock_alerts`, `list_store_credit`, `list_gift_cards`, `get_gift_card`,
`record_gift_card_payment` (confirm), `get_referral_report`, `list_carts`, `send_cart_reminder` (confirm),
`list_delivery_postcodes`.

Owners and admins: `delete_product`, `save_shop_settings`, `refund_order`, `refund_return`, `delete_customer`,
`adjust_points`, `delete_review`, `adjust_store_credit`, `issue_gift_cards`, `resend_gift_card`, `cancel_gift_card`,
`delete_test_orders`, `delete_delivery_postcodes`, all with confirm; `save_delivery_postcodes`, `import_delivery_postcodes`,
`suggest_postcodes`; and a refund with `cancel_order` or a `late` return.

The engine's record tools read every list and write categories, brands, filters, shop pages, gift card designs, occasions and rates.

## Not here yet

A payment gateway, several parcels for one order, labels of many orders at once, a courier that fetches returns, the money couriers collected at
the door, signing in with a password, phone or Google, a code by phone before paying on delivery,
WhatsApp messages, pages made by the server for search engines and an own domain, a builder for the first page, invoices
made on the server (they print from the browser), paying for a gift card online, printed
gift cards, subscriptions and other sellers. Marketing
does not hear how often a coupon was used here.

## Tests

- Rust (`server/src/tests/`, with `TEST_MONGODB_URI`): every route and rule, two orders for the last piece or the last use
  of a coupon, two checkouts with the same store credit, wrong codes, what strangers may see and do on the shop page, other organizations, members and owners, the MCP tools.
- Web: every page and dialog and the whole shop page, 100% covered.
