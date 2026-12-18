//! The cart and the checkout. The browser keeps only what is in the cart; what it costs, whether it is there and how
//! it can be paid is worked out here every time, by the same rules as the orders staff enter.

use super::{Answer, FORMS, READS, opened, read, robot, shopper};
use crate::money::{self, Money};
use crate::orders::{self, Address, Detail, Input, LineInput};
use crate::products;
use crate::settings::Settings;
use crate::stock::called;
use crate::tx::{Stored, Tx};
use crate::util::{bad_field, conflict, s, yes};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use mongodb::bson::{Bson, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::links::token_hash;
use portal_engine::records::{Actor, Records};
use portal_engine::values::{FieldErrors, is_email};
use serde::Deserialize;
use serde_json::{Value, json};

/// How a shopper pays.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pays {
    /// Nothing chosen yet.
    #[default]
    Open,
    Delivery,
    Later,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Want {
    variant: String,
    quantity: i64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Cart {
    lines: Vec<Want>,
    coupon: String,
    delivery: Address,
    shipping_rate: String,
    pay: Pays,
    email: String,
    phone: String,
}

impl Cart {
    fn input(&self, lines: &[Want]) -> Input {
        Input {
            lines: lines
                .iter()
                .map(|l| LineInput {
                    variant: l.variant.clone(),
                    quantity: l.quantity,
                    price: None,
                })
                .collect(),
            delivery: self.delivery.clone(),
            coupon: self.coupon.clone(),
            shipping_rate: Some(self.shipping_rate.clone()).filter(|r| !r.is_empty()),
            pay_on_delivery: self.pay == Pays::Delivery,
            email: self.email.clone(),
            phone: self.phone.clone(),
            ..Input::default()
        }
    }
}

/// Why an order cannot be paid on delivery, or None.
fn no_cod(settings: &Settings, items: i64, postal: &str, currency: &str) -> Option<String> {
    let p = &settings.page;
    let plain = |t: &str| t.replace([' ', '-'], "").to_lowercase();
    if !p.cod {
        return Some("The shop does not offer it.".into());
    }
    if items < p.cod_min {
        let from = money::shown(p.cod_min, currency);
        return Some(format!("Only for orders from {from}."));
    }
    if p.cod_max > 0 && items > p.cod_max {
        let to = money::shown(p.cod_max, currency);
        return Some(format!("Only for orders up to {to}."));
    }
    let postal = plain(postal);
    let blocked = |c: &String| !postal.is_empty() && postal.starts_with(&plain(c));
    if p.cod_blocked.iter().any(blocked) {
        return Some("Not possible at this postal code.".into());
    }
    None
}

async fn has_rates(records: &Records, org: &str) -> ApiResult<bool> {
    let on = doc! { "orgId": org, "deletedAt": Bson::Null, "values.active": true };
    let n = records.coll("shipping-rates").count_documents(on).await?;
    Ok(n > 0)
}

/// What the first problem of a quote is about, and its words.
fn problem_of(e: &ApiError) -> Option<(String, String)> {
    let fields = e.extra.as_ref()?.1.as_object()?;
    let (k, v) = fields.iter().next()?;
    Some((k.clone(), v.as_str()?.to_owned()))
}

/// A cart line as the shop has it now: the JSON for the page, whether it can be ordered, and its price.
async fn line(tx: &mut Tx<'_>, want: &Want, settings: &Settings) -> ApiResult<(Value, bool, i64)> {
    let found = products::by_variant(tx, &want.variant).await?;
    let on = found.filter(|(p, v)| s(p.values(), "status") == "active" && v.active);
    let Some((p, v)) = on else {
        let gone = json!({ "variant": want.variant, "quantity": want.quantity, "gone": true, "problem": "No longer in the shop." });
        return Ok((gone, false, 0));
    };
    let free = !yes(p.values(), "trackStock") || yes(p.values(), "allowBackorder");
    let left = if free { i64::MAX } else { v.stock.max(0) };
    let most = left.min(settings.max_per_line);
    let problem = if left == 0 {
        Some("Sold out.".to_owned())
    } else if want.quantity > most {
        Some(format!("Only {most} can be ordered."))
    } else if want.quantity < 1 {
        Some("Choose how many.".to_owned())
    } else {
        None
    };
    let total = v.price.saturating_mul(want.quantity.max(0));
    let out = json!({
        "variant": v.id, "slug": s(p.values(), "slug"), "name": s(p.values(), "name"), "options": v.label(),
        "title": called(p.values(), &v), "image": products::photo(p.values(), &v), "quantity": want.quantity,
        "price": money::major(v.price), "compareAtPrice": money::major_opt(v.compare_at_price),
        "total": money::major(total), "most": most, "gone": false, "problem": problem,
    });
    Ok((out, problem.is_none(), total))
}

/// What the cart holds and costs now, with everything that keeps it from being ordered said where it belongs.
pub async fn cart(
    State(st): State<AppState>,
    Path(org): Path<String>,
    h: HeaderMap,
    Json(body): Json<Value>,
) -> Answer {
    let settings = opened(&st, &h, &org, READS).await?;
    let mut cart: Cart = read(body)?;
    let out = work_out(&st.records, &org, &settings, &mut cart).await?;
    Ok(Json(out))
}

async fn work_out(
    records: &Records,
    org: &str,
    settings: &Settings,
    cart: &mut Cart,
) -> ApiResult<Value> {
    if cart.lines.len() > 100 {
        return Err(ApiError::bad_request("A cart holds at most 100 products."));
    }
    let nobody = Actor::person("");
    let currency = records.currency(org);
    let mut lines = Vec::new();
    let mut good: Vec<Want> = Vec::new();
    let mut items = 0_i64;
    // Read in one transaction that is never committed.
    let mut tx = Tx::begin(records, org, &nobody).await?;
    for want in &cart.lines {
        let (out, fine, amount) = line(&mut tx, want, settings).await?;
        lines.push(out);
        if fine {
            good.push(want.clone());
            items = items.saturating_add(amount);
        }
    }
    drop(tx);
    let mut out = json!({ "lines": lines, "subtotal": money::major(items), "total": money::major(items), "shippingRates": [] });
    if !settings.open {
        out["problem"] = json!("The shop takes no orders at the moment.");
    } else if good.len() < cart.lines.len() {
        out["problem"] = json!("Some products cannot be ordered as they are.");
    } else if items < settings.min_order {
        let least = money::shown(settings.min_order, &currency);
        out["problem"] = json!(format!("Orders start at {least}."));
    }
    if good.is_empty() || items < settings.min_order {
        return Ok(out);
    }
    // What the shopper chose may no longer fit: it is let go and said, and the rest is still worked out.
    let mut quote = loop {
        let e = match orders::quote(records, org, &cart.input(&good), None).await {
            Ok(q) => break q,
            Err(e) => e,
        };
        match problem_of(&e) {
            Some((k, m)) if k == "coupon" && !cart.coupon.is_empty() => {
                cart.coupon.clear();
                out["couponProblem"] = json!(m);
            }
            Some((k, _)) if k == "shippingRate" && !cart.shipping_rate.is_empty() => {
                cart.shipping_rate.clear();
            }
            _ => return Err(e),
        }
    };
    let asked = !cart.delivery.country.trim().is_empty();
    let rates = quote["shippingRates"].clone();
    if let (Some(first), true) = (
        rates[0]["id"].as_str(),
        asked && cart.shipping_rate.is_empty(),
    ) {
        // The first rate that fits, until the shopper chooses another.
        first.clone_into(&mut cart.shipping_rate);
        quote = orders::quote(records, org, &cart.input(&good), None).await?;
    }
    for k in [
        "subtotal",
        "discount",
        "coupon",
        "shipping",
        "fee",
        "tax",
        "total",
        "shippingRate",
        "shippingName",
        "pricesIncludeTax",
        "roundOff",
    ] {
        out[k] = quote[k].clone();
    }
    if asked {
        let delivers = rates[0].is_object() || !has_rates(records, org).await?;
        out["shippingRates"] = rates;
        out["delivers"] = json!(delivers);
        if !delivers && out["problem"].is_null() {
            out["problem"] = json!("The shop does not deliver to this address.");
        }
    }
    let part = |k: &str| money::of(quote.get(k)).unwrap_or(0);
    let net = part("subtotal") - part("discount");
    let cod = no_cod(settings, net, &cart.delivery.postal_code, &currency);
    out["cod"] =
        json!({ "ok": cod.is_none(), "why": cod, "fee": money::major(settings.page.cod_fee) });
    Ok(out)
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
struct Place {
    country: String,
    region: String,
    postal_code: String,
    /// The variant on the page, if it is about one.
    variant: String,
}

/// Does the shop deliver there, for how much, and can it be paid at the door?
pub async fn delivery(
    State(st): State<AppState>,
    Path(org): Path<String>,
    h: HeaderMap,
    Json(body): Json<Value>,
) -> Answer {
    let settings = opened(&st, &h, &org, READS).await?;
    let place: Place = read(body)?;
    if place.postal_code.trim().is_empty() {
        return Err(bad_field("postalCode", "Enter a postal code."));
    }
    let records = &st.records;
    let to = Address {
        country: place.country,
        region: place.region,
        postal_code: place.postal_code,
        ..Address::default()
    };
    let nobody = Actor::person("");
    let mut tx = Tx::begin(records, &org, &nobody).await?;
    let one = Want {
        variant: place.variant,
        quantity: 1,
    };
    let (_, _, price) = line(&mut tx, &one, &settings).await?;
    let rates = orders::rates_for(&mut tx, &to, price, 0).await?;
    let cod = no_cod(&settings, price, &to.postal_code, &records.currency(&org));
    let delivers = !rates.is_empty() || !has_rates(records, &org).await?;
    Ok(Json(json!({
        "delivers": delivers,
        "rates": orders::rates_json(&rates),
        "cod": delivers && cod.is_none(),
    })))
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
struct Checkout {
    /// Random, made by the browser and kept there: whoever has it placed the order. The same key twice is the same
    /// order, so a second click or a lost answer never orders twice.
    key: String,
    lines: Vec<Want>,
    name: String,
    email: String,
    phone: String,
    delivery: Address,
    billing: Option<Address>,
    coupon: String,
    shipping_rate: String,
    pay: Pays,
    note: String,
    /// The total the shopper saw.
    total: Option<Money>,
}

fn complete(c: &Checkout) -> ApiResult<()> {
    let mut errors = FieldErrors::new();
    for (k, t) in [
        ("name", &c.name),
        ("phone", &c.phone),
        ("delivery.line1", &c.delivery.line1),
        ("delivery.city", &c.delivery.city),
        ("delivery.country", &c.delivery.country),
    ] {
        if t.trim().is_empty() {
            errors.insert(k.to_owned(), "Fill this in.".to_owned());
        }
    }
    if !is_email(c.email.trim()) {
        errors.insert("email".into(), "Enter a full email address.".into());
    }
    if c.pay == Pays::Open {
        errors.insert("pay".into(), "Choose how you pay.".into());
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(errors))
    }
}

/// Takes a shopper's order.
pub async fn place(
    State(st): State<AppState>,
    Path(org): Path<String>,
    h: HeaderMap,
    Json(mut body): Json<Value>,
) -> Answer {
    let settings = opened(&st, &h, &org, FORMS).await?;
    if robot(&mut body) {
        return Ok(Json(json!({ "number": "" })));
    }
    let records = &st.records;
    let c: Checkout = read(body)?;
    if !(32..=200).contains(&c.key.len()) {
        return Err(ApiError::bad_request("Reload the page and try again."));
    }
    let key = token_hash(&c.key);
    if let Some(o) = known(records, &org, &key).await? {
        return Ok(Json(json!({ "number": o.values()["number"] })));
    }
    complete(&c)?;
    if c.pay == Pays::Later && !settings.page.pay_later {
        return Err(bad_field("pay", "The shop does not offer this."));
    }
    let mut cart = Cart {
        lines: c.lines,
        coupon: c.coupon,
        delivery: c.delivery,
        shipping_rate: c.shipping_rate.clone(),
        pay: c.pay,
        email: c.email,
        phone: c.phone,
    };
    let quote = work_out(records, &org, &settings, &mut cart).await?;
    if let Some(p) = quote["problem"].as_str() {
        return Err(conflict(p));
    }
    if let Some(p) = quote["couponProblem"].as_str() {
        return Err(bad_field("coupon", p));
    }
    if cart.shipping_rate != c.shipping_rate {
        return Err(bad_field("shippingRate", "Choose how it is sent."));
    }
    if let (Pays::Delivery, Some(why)) = (c.pay, quote["cod"]["why"].as_str()) {
        return Err(bad_field("pay", why));
    }
    if c.total
        .is_some_and(|t| money::of(quote.get("total")) != Some(t.0))
    {
        return Err(conflict(
            "The price has changed. Look at the new total and order again.",
        ));
    }
    let offered = records.offered(&org, orders::MODULE, "channel");
    let website = offered.iter().any(|(v, _)| v == "website");
    let input = Input {
        name: c.name,
        billing: c.billing,
        note: c.note,
        channel: website.then(|| "website".to_owned()),
        ..cart.input(&cart.lines)
    };
    let o = orders::place_from(records, &org, &input, Some(key), &shopper()).await?;
    let d: Detail = o.detail()?;
    Ok(Json(
        json!({ "number": o.values()["number"], "total": money::major(d.total) }),
    ))
}

/// The order this key already placed.
async fn known(records: &Records, org: &str, key: &str) -> ApiResult<Option<Stored>> {
    let filter = doc! { "orgId": org, "deletedAt": Bson::Null, "detail.key": key };
    let found = records.coll(orders::MODULE).find_one(filter).await?;
    Ok(found.map(Stored::new))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_who_can_pay_at_the_door() {
        let mut settings = Settings::default();
        let check = |settings: &Settings, items, postal| {
            no_cod(settings, items, postal, "EUR").unwrap_or_default()
        };
        assert_eq!(check(&settings, 1, ""), "");
        settings.page.cod_min = 1000;
        settings.page.cod_max = 5000;
        settings.page.cod_blocked = vec!["22-6".into()];
        assert!(check(&settings, 999, "").contains("from"));
        assert!(check(&settings, 5001, "").contains("up to"));
        assert!(check(&settings, 5000, "22 60 01").contains("postal code"));
        assert_eq!(check(&settings, 5000, "110001"), "");
        settings.page.cod = false;
        assert!(check(&settings, 5000, "").contains("not offer"));
    }
}
