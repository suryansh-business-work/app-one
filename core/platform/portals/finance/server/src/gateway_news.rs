//! What the payment gateway says by itself: payments made and taken in, refunds made in its own dashboard, and what it
//! sent to the bank (settlements). A payment is found by the gateway's id, its order or its reference, and made when
//! Finance does not have it; news never takes a payment back, and never changes what somebody wrote as its total. What
//! does not add up is listed under Reconcile for a person.
//!
//! One copy of the gateway's word is kept per payment (`_gateway_payments`) and per settlement (`_settlements`).

use crate::billing::{major, minor};
use crate::intake::{BY, known_method, numbered};
use crate::invoices::{self, MONEY_LOCK, matches_of};
use crate::locks::{hold, is_duplicate};
use crate::orders::{sum, word};
use crate::payments::{self, RefundStep, refunded_values};
use crate::reconcile::{Issue, Period, total};
use crate::routes::{obj, opt_text, save, status_of};
use crate::rules::{self, LedgerInput, number, text};
use crate::steps;
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use mongodb::{Collection, IndexModel};
use portal_engine::calendar::add_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const PAYMENTS: &str = "_gateway_payments";
const SETTLEMENTS: &str = "_settlements";
/// The source of a payment, a refund and the fees this module wrote.
const PAYMENT: &str = "integrations.payments:";
const REFUND: &str = "integrations.refunds:";
const FEES: &str = "integrations.settlements:";
/// A captured payment is at the bank after this many days.
const LATE_DAYS: i64 = 7;
/// Records asked for in one query.
const CHUNK: usize = 5000;

type Values = Map<String, Value>;

fn coll(records: &Records, name: &str) -> Collection<Document> {
    records.db.collection(name)
}

pub async fn ensure_indexes(records: &Records) -> ApiResult<()> {
    let by = |keys: Document| IndexModel::builder().keys(keys).build();
    coll(records, PAYMENTS)
        .create_indexes([
            by(doc! { "orgId": 1, "at": -1 }),
            by(doc! { "orgId": 1, "adopted": 1 }),
        ])
        .await?;
    coll(records, SETTLEMENTS)
        .create_index(by(doc! { "orgId": 1, "at": -1 }))
        .await?;
    for (module, keys) in [
        (
            "payments",
            &["gatewayPaymentId", "gatewayOrderId", "bankReference"][..],
        ),
        ("refunds", &["payment", "gatewayRefundId"][..]),
    ] {
        let all = keys
            .iter()
            .map(|k| by(doc! { "orgId": 1, format!("values.{k}"): 1 }));
        records.coll(module).create_indexes(all).await?;
    }
    Ok(())
}

/// How many decimals a currency has at a gateway.
fn decimals(currency: &str) -> i32 {
    match currency.to_ascii_uppercase().as_str() {
        "BIF" | "CLP" | "DJF" | "GNF" | "JPY" | "KMF" | "KRW" | "MGA" | "PYG" | "RWF" | "UGX"
        | "VND" | "VUV" | "XAF" | "XOF" | "XPF" => 0,
        "BHD" | "IQD" | "JOD" | "KWD" | "LYD" | "OMR" | "TND" => 3,
        _ => 2,
    }
}

/// An amount as a gateway writes it: whole, in the currency's smallest unit.
#[allow(clippy::cast_possible_truncation)]
pub fn to_units(amount: f64, currency: &str) -> i64 {
    (amount * 10_f64.powi(decimals(currency))).round() as i64
}

/// A gateway's amount in hundredths, as Finance adds money up.
#[allow(clippy::cast_precision_loss)]
fn from_units(units: i64, currency: &str) -> i64 {
    minor(units as f64 / 10_f64.powi(decimals(currency)))
}

fn whole(v: &Values, key: &str) -> i64 {
    v.get(key).and_then(Value::as_i64).unwrap_or(0)
}

/// "razorpay" as people read it.
fn named(provider: &str) -> String {
    let mut c = provider.chars();
    c.next().map_or_else(
        || "Gateway".to_owned(),
        |f| f.to_uppercase().collect::<String>() + c.as_str(),
    )
}

/// Does a gateway tell this organization about its payments?
pub async fn any(records: &Records, org: &str) -> ApiResult<bool> {
    let all = coll(records, PAYMENTS);
    Ok(all.find_one(doc! { "orgId": org }).await?.is_some())
}

/// The organizations a gateway tells about payments.
pub async fn orgs(records: &Records) -> ApiResult<Vec<String>> {
    let all = coll(records, PAYMENTS).distinct("orgId", doc! {}).await?;
    Ok(all
        .iter()
        .filter_map(|b| b.as_str().map(str::to_owned))
        .collect())
}

/// Saves what is different; nothing when all of it is there already.
async fn fill(
    records: &Records,
    org: &str,
    module: &str,
    r: &RecordView,
    mut set: Values,
) -> ApiResult<()> {
    set.retain(|k, v| r.values.get(k).unwrap_or(&Value::Null) != v);
    if !set.is_empty() {
        save(records, org, module, r, set, BY).await?;
    }
    Ok(())
}

async fn first(
    records: &Records,
    org: &str,
    module: &str,
    more: Document,
) -> ApiResult<Option<RecordView>> {
    let mut filter = doc! { "orgId": org, "deletedAt": Bson::Null };
    filter.extend(more);
    let all = records.coll(module);
    let found = all
        .find_one(filter)
        .sort(doc! { "createdAt": 1, "_id": 1 })
        .await?;
    Ok(found.as_ref().map(RecordView::from_doc))
}

async fn create(
    records: &Records,
    org: &str,
    module: &str,
    values: Values,
    source: String,
) -> ApiResult<RecordView> {
    let values = rules::stamped(module, values, None);
    let actor = Actor::person(BY);
    records
        .create(org, module, &values, Some(source), &actor)
        .await
}

// ---- Payments ----

/// Keeps the gateway's word about a payment; none when a later one is known.
async fn remember(records: &Records, org: &str, v: &Values) -> ApiResult<Option<Document>> {
    let t = |k: &str| text(v, k).unwrap_or_default();
    let (provider, id, status) = (t("provider"), t("providerPaymentId"), t("status"));
    let rank = match status.as_str() {
        "authorised" | "failed" => 1,
        "captured" => 2,
        _ => return Ok(None),
    };
    if id.is_empty() {
        return Ok(None);
    }
    let (key, at) = (format!("{org}|{provider}|{id}"), t("occurredAt"));
    let currency = t("currency").to_uppercase();
    let cash = |k: &str| from_units(whole(v, k), &currency);
    let set = doc! {
        "orgId": org, "provider": &provider, "payment": &id, "order": t("providerOrderId"), "reference": t("reference"),
        "status": &status, "rank": rank, "at": &at, "amount": cash("amount"), "fee": cash("fee"), "tax": cash("tax"),
        "method": t("method"), "bank": t("bankReference"), "error": t("error"), "currency": &currency,
        "foreign": currency != records.currency(org).to_uppercase(),
    };
    let older = doc! { "_id": &key, "$or": [
        { "rank": { "$exists": false } }, { "rank": { "$lt": rank } }, { "rank": rank, "at": { "$lte": &at } },
    ] };
    let all = coll(records, PAYMENTS);
    match all
        .update_one(older, doc! { "$set": set })
        .upsert(true)
        .await
    {
        Err(e) if is_duplicate(&e) => return Ok(None),
        Err(e) => return Err(e.into()),
        Ok(_) => {}
    }
    Ok(all.find_one(doc! { "_id": key }).await?)
}

/// What else a payment may be called.
fn names(f: &Document) -> Vec<&str> {
    [word(f, "reference"), word(f, "order")]
        .into_iter()
        .filter(|n| !n.is_empty())
        .collect()
}

/// The payment Finance has for a gateway's one. Without the gateway's id on it, the order or the reference must match
/// and the amount as well.
async fn find(records: &Records, org: &str, f: &Document) -> ApiResult<Option<RecordView>> {
    let id = word(f, "payment");
    let same = doc! { "values.gatewayPaymentId": id };
    if let Some(p) = first(records, org, "payments", same).await? {
        return Ok(Some(p));
    }
    // A failed try belongs to nothing that came in.
    let open = match word(f, "status") {
        "failed" => doc! { "$in": ["pending"] },
        _ => doc! { "$exists": true },
    };
    let names = names(f);
    let total = major(sum(f, "amount"));
    for more in [
        doc! { "values.bankReference": id },
        doc! { "values.gatewayOrderId": { "$in": &names }, "values.total": total },
        doc! { "values.reference": { "$in": &names }, "values.total": total },
    ] {
        let mut free = doc! { "values.gatewayPaymentId": Bson::Null, "values.status": &open };
        free.extend(more);
        if let Some(p) = first(records, org, "payments", free).await? {
            return Ok(Some(p));
        }
    }
    Ok(None)
}

async fn make(
    records: &Records,
    org: &str,
    f: &Document,
    invoice: Option<&RecordView>,
) -> ApiResult<RecordView> {
    let w = |k: &str| opt_text(word(f, k));
    let of = |k: &str| invoice.and_then(|i| text(&i.values, k));
    let about = match word(f, "reference") {
        "" => "Online payment".to_owned(),
        some => format!("Payment for {some}"),
    };
    let status = match word(f, "status") {
        "captured" => "success",
        "failed" => "failed",
        _ => "pending",
    };
    let values = obj(json!({
        "reference": numbered("PAY", word(f, "payment")), "customer": of("customer").unwrap_or_else(|| "Customer".into()),
        "customerEmail": of("customerEmail"), "description": about, "method": known_method(word(f, "method")),
        "gateway": named(word(f, "provider")), "gatewayOrderId": w("order"), "gatewayPaymentId": w("payment"),
        "bankReference": w("bank"), "total": major(sum(f, "amount")), "status": status, "error": w("error"),
        "paidAt": if status == "success" { w("at") } else { Value::Null },
        "gatewayFee": major(sum(f, "fee")), "gatewayTax": major(sum(f, "tax")),
    }));
    let source = format!("{PAYMENT}{}|{}", word(f, "provider"), word(f, "payment"));
    create(records, org, "payments", values, source).await
}

/// What the gateway's word changes on a payment that is here already.
fn moved(p: &RecordView, f: &Document) -> Values {
    let mut set = Values::new();
    for (key, from) in [
        ("gatewayPaymentId", "payment"),
        ("gatewayOrderId", "order"),
        ("bankReference", "bank"),
    ] {
        if text(&p.values, key).is_none() && !word(f, from).is_empty() {
            set.insert(key.into(), json!(word(f, from)));
        }
    }
    if text(&p.values, "gateway").is_none() {
        set.insert("gateway".into(), json!(named(word(f, "provider"))));
    }
    for (key, from) in [("gatewayFee", "fee"), ("gatewayTax", "tax")] {
        if sum(f, from) != 0 {
            set.insert(key.into(), json!(major(sum(f, from))));
        }
    }
    set.extend(match (word(f, "status"), status_of(p).as_str()) {
        ("captured", "pending" | "failed") => {
            obj(json!({ "status": "success", "paidAt": word(f, "at"), "error": null }))
        }
        ("failed", "pending") => obj(json!({ "status": "failed", "error": word(f, "error") })),
        ("authorised", "failed") => obj(json!({ "status": "pending", "error": null })),
        _ => Values::new(),
    });
    set
}

/// Takes in what a gateway says about a payment.
pub async fn payment(records: &Records, org: &str, v: &Values) -> ApiResult<()> {
    let Some(f) = remember(records, org, v).await? else {
        return Ok(());
    };
    if f.get_bool("foreign") == Ok(true) {
        return Ok(()); // Not money of these books; Reconcile lists it.
    }
    let mine = doc! { "values.number": { "$in": names(&f) } };
    let invoice = first(records, org, "invoices", mine).await?;
    let id = hold(records, org, MONEY_LOCK, async {
        let p = match find(records, org, &f).await? {
            Some(p) => {
                fill(records, org, "payments", &p, moved(&p, &f)).await?;
                p
            }
            None => make(records, org, &f, invoice.as_ref()).await?,
        };
        let link = doc! { "$set": { "record": &p.id } };
        let mine = doc! { "_id": word(&f, "_id") };
        coll(records, PAYMENTS).update_one(mine, link).await?;
        Ok(p.id)
    })
    .await?;
    if word(&f, "status") == "authorised" {
        let key = format!("authorised-{}", word(&f, "_id"));
        let amount = major(sum(&f, "amount"));
        steps::authorised(records, org, &id, &key, word(&f, "at"), amount).await?;
    }
    let Some(invoice) = invoice.filter(|_| word(&f, "status") == "captured") else {
        return Ok(());
    };
    let used = matches_of(records, org, "payment", &id).await?;
    if used.is_empty()
        && let Err(e) = invoices::match_payment(records, org, BY, &invoice.id, &id, 0.0).await
    {
        // Paid already, or not issued: a person matches it.
        tracing::info!(org, payment = %id, why = %e.message, "payment not matched to its invoice");
    }
    Ok(())
}

/// The gateway's payment another portal means, when this module wrote it down and nobody told of it yet.
async fn meant(
    records: &Records,
    org: &str,
    values: &Values,
) -> ApiResult<Option<(String, RecordView)>> {
    let t = |k: &str| text(values, k).unwrap_or_default();
    let (order, total) = (t("gatewayOrderId"), minor(number(values, "total")));
    let ids = [t("gatewayPaymentId"), t("bankReference")];
    let mut ways = vec![doc! { "payment": { "$in": ids.to_vec() } }];
    if !order.is_empty() {
        ways.push(doc! {
            "$or": [{ "order": &order }, { "reference": &order }], "amount": total, "status": { "$ne": "failed" },
        });
    }
    for mut way in ways {
        way.extend(doc! { "orgId": org, "adopted": Bson::Null, "record": { "$ne": Bson::Null } });
        let Some(f) = coll(records, PAYMENTS).find_one(way).await? else {
            continue;
        };
        let record = records.get(org, "payments", word(&f, "record")).await?;
        let ours = |p: &RecordView| {
            let made = p.source.as_deref().is_some_and(|s| s.starts_with(PAYMENT));
            made && p.deleted_at.is_none()
        };
        if let Some(p) = record.filter(ours) {
            return Ok(Some((word(&f, "_id").to_owned(), p)));
        }
    }
    Ok(None)
}

/// Another portal tells of a payment the gateway told first: its words go on that payment, and no second one is made.
pub async fn adopt(records: &Records, org: &str, source: &str, values: &Values) -> ApiResult<bool> {
    let all = coll(records, PAYMENTS);
    let known = doc! { "orgId": org, "adopted": source };
    if all.find_one(known).await?.is_some() {
        return Ok(true);
    }
    let Some((key, p)) = meant(records, org, values).await? else {
        return Ok(false);
    };
    let set: Values = [
        "customer",
        "customerEmail",
        "description",
        "gateway",
        "gatewayOrderId",
        "bankReference",
        "notes",
    ]
    .iter()
    .filter_map(|k| {
        Some((
            (*k).to_owned(),
            values.get(*k).filter(|v| !v.is_null())?.clone(),
        ))
    })
    .collect();
    fill(records, org, "payments", &p, set).await?;
    let mark = doc! { "$set": { "adopted": source } };
    all.update_one(doc! { "_id": key }, mark).await?;
    Ok(true)
}

// ---- Refunds made at the gateway ----

/// The refund Finance has for one the gateway tells of: by its number, or one asked for here (or told by the shop)
/// that has no number yet.
async fn refund_here(
    records: &Records,
    org: &str,
    id: &str,
    payment: Option<&RecordView>,
    amount: i64,
) -> ApiResult<Option<RecordView>> {
    let known = doc! { "values.gatewayRefundId": id };
    if let Some(r) = first(records, org, "refunds", known).await? {
        return Ok(Some(r));
    }
    let Some(p) = payment else {
        return Ok(None);
    };
    let same = doc! {
        "values.payment": &p.id, "values.amount": major(amount), "values.gatewayRefundId": Bson::Null,
        "$or": [
            { "values.status": { "$in": ["requested", "processing"] }, "values.mode": "to-source" },
            { "values.status": "refunded", "values.shopRefund": { "$ne": Bson::Null } },
        ],
    };
    first(records, org, "refunds", same).await
}

/// A refund nobody asked for here: somebody made it in the gateway's own dashboard.
pub async fn refund(records: &Records, org: &str, v: &Values) -> ApiResult<()> {
    let t = |k: &str| text(v, k).unwrap_or_default();
    let (id, pid, currency) = (t("providerRefundId"), t("providerPaymentId"), t("currency"));
    let ours = currency.eq_ignore_ascii_case(&records.currency(org));
    if t("status") != "refunded" || id.is_empty() || !ours {
        return Ok(());
    }
    let amount = from_units(whole(v, "amount"), &currency);
    let mine = doc! { "values.gatewayPaymentId": &pid };
    let payment = first(records, org, "payments", mine).await?;
    let here = refund_here(records, org, &id, payment.as_ref(), amount).await?;
    if let Some(r) = here {
        if matches!(status_of(&r).as_str(), "requested" | "processing") {
            let step = RefundStep {
                outcome: "refunded".into(),
                reference: id,
                note: String::new(),
            };
            payments::refund_step(records, org, BY, &r.id, &step).await?;
            return Ok(());
        }
        let set = obj(json!({ "gatewayRefundId": id }));
        return fill(records, org, "refunds", &r, set).await;
    }
    hold(records, org, MONEY_LOCK, async {
        let at = t("occurredAt");
        let of = |k: &str| payment.as_ref().and_then(|p| text(&p.values, k));
        let values = obj(json!({
            "reference": numbered("REFUND", &id), "payment": payment.as_ref().map(|p| p.id.clone()),
            "paymentReference": of("reference").unwrap_or_else(|| pid.clone()),
            "customer": of("customer").unwrap_or_else(|| "Customer".into()), "customerEmail": of("customerEmail"),
            "kind": "other", "orderTotal": payment.as_ref().map(|p| number(&p.values, "total")), "amount": major(amount),
            "mode": "to-source", "status": "refunded", "attempts": 1, "reason": "Made at the payment gateway",
            "gatewayRefundId": id, "initiatedBy": BY, "refundedAt": at,
            "log": json!([{ "at": at, "by": BY, "action": "refunded at the gateway", "note": null }]).to_string(),
        }));
        // The payment first: should this stop in between, the same news goes on here.
        if let Some(p) = &payment {
            take_off(records, org, (&t("provider"), &pid), &id, (&p.id, amount)).await?;
        }
        create(records, org, "refunds", values, format!("{REFUND}{id}")).await?;
        Ok(())
    })
    .await
}

/// Takes a refund off its payment, once.
async fn take_off(
    records: &Records,
    org: &str,
    (provider, pid): (&str, &str),
    refund: &str,
    (payment, amount): (&str, i64),
) -> ApiResult<()> {
    let all = coll(records, PAYMENTS);
    let key = doc! { "_id": format!("{org}|{provider}|{pid}") };
    let mut done = key.clone();
    done.insert("refunds", refund);
    if all.find_one(done).await?.is_some() {
        return Ok(());
    }
    let p = crate::routes::one(records, org, "payments", payment).await?;
    let (total, back) = (
        number(&p.values, "total"),
        number(&p.values, "refundedAmount"),
    );
    let set = refunded_values(total, major((minor(back) + amount).min(minor(total))));
    save(records, org, "payments", &p, set, BY).await?;
    let mark = doc! {
        "$push": { "refunds": refund }, "$setOnInsert": { "orgId": org, "provider": provider, "payment": pid },
    };
    all.update_one(key, mark).upsert(true).await?;
    Ok(())
}

// ---- Settlements ----

/// The sums of some payments of a settlement.
#[derive(Default)]
struct Sums {
    paid: i64,
    fee: i64,
    tax: i64,
}

/// One payment of a settlement, written at the payment.
async fn settled(
    records: &Records,
    org: &str,
    (provider, settlement, at, currency): (&str, &str, &str, &str),
    item: &Values,
) -> ApiResult<Sums> {
    let cash = |k: &str| from_units(whole(item, k), currency);
    let one = Sums {
        paid: cash("amount"),
        fee: cash("fee"),
        tax: cash("tax"),
    };
    let pid = text(item, "providerPaymentId").unwrap_or_default();
    let set = doc! {
        "$set": {
            "orgId": org, "provider": provider, "payment": &pid, "settlement": settlement, "settledAt": at,
            "settledAmount": one.paid, "currency": currency,
            "foreign": currency != records.currency(org).to_uppercase(),
        },
        "$setOnInsert": { "at": at },
    };
    coll(records, PAYMENTS)
        .update_one(doc! { "_id": format!("{org}|{provider}|{pid}") }, set)
        .upsert(true)
        .await?;
    let mine = doc! { "values.gatewayPaymentId": &pid };
    if let Some(p) = first(records, org, "payments", mine).await? {
        let set = obj(json!({
            "gatewayFee": major(one.fee), "gatewayTax": major(one.tax), "settlementId": settlement, "settledAt": at,
        }));
        fill(records, org, "payments", &p, set).await?;
    }
    Ok(one)
}

/// What the gateway sent to the bank: on every payment in it, and its fees in the ledger when `book` is on.
pub async fn settlement(records: &Records, org: &str, v: &Values, book: bool) -> ApiResult<()> {
    let t = |k: &str| text(v, k).unwrap_or_default();
    let (provider, id, at) = (t("provider"), t("settlementId"), t("settledAt"));
    let currency = t("currency").to_uppercase();
    if id.is_empty() {
        return Ok(());
    }
    let items = v.get("payments").and_then(Value::as_array);
    let (mut sums, mut count) = (Sums::default(), 0_i64);
    for i in items.into_iter().flatten().filter_map(Value::as_object) {
        let one = settled(records, org, (&provider, &id, &at, &currency), i).await?;
        sums.paid += one.paid;
        sums.fee += one.fee;
        sums.tax += one.tax;
        count += 1;
    }
    let (part, parts) = (whole(v, "part").max(1), whole(v, "parts").max(1));
    let foreign = currency != records.currency(org).to_uppercase();
    let set = doc! { "$set": {
        "orgId": org, "provider": &provider, "settlement": &id, "at": &at, "currency": &currency, "foreign": foreign,
        "total": from_units(whole(v, "total"), &currency), "refunds": from_units(whole(v, "refunds"), &currency),
        "bank": t("bankReference"), "parts": parts,
        format!("part.{part}"): { "paid": sums.paid, "fee": sums.fee, "tax": sums.tax, "count": count },
    } };
    let key = doc! { "_id": format!("{org}|{provider}|{id}") };
    let all = coll(records, SETTLEMENTS);
    all.update_one(key.clone(), set).upsert(true).await?;
    let d = all.find_one(key).await?.unwrap_or_default();
    if book && !foreign && whole_one(&d) {
        fees_into_books(records, org, &d).await?;
    }
    Ok(())
}

/// One figure of a settlement over all its parts.
fn all_parts(d: &Document, key: &str) -> i64 {
    let parts = d.get_document("part").ok();
    parts
        .into_iter()
        .flat_map(Document::values)
        .filter_map(Bson::as_document)
        .map(|p| sum(p, key))
        .sum()
}

/// Have all parts of a settlement come in?
fn whole_one(d: &Document) -> bool {
    let have = d.get_document("part").map_or(0, Document::len);
    i64::try_from(have).is_ok_and(|n| n >= sum(d, "parts"))
}

async fn fees_into_books(records: &Records, org: &str, d: &Document) -> ApiResult<()> {
    let (provider, id) = (word(d, "provider"), word(d, "settlement"));
    let (fee, tax) = (all_parts(d, "fee"), all_parts(d, "tax"));
    let source = format!("{FEES}{provider}|{id}");
    hold(records, org, MONEY_LOCK, async {
        let there = records.find_by_source(org, "ledger", &source).await?;
        if fee <= 0 || there.is_some() {
            return Ok(());
        }
        let of_it = if tax > 0 {
            let cash = portal_engine::money::money(major(tax), &records.currency(org));
            format!(", {cash} of it tax")
        } else {
            String::new()
        };
        let input = LedgerInput {
            description: format!("{} fees of settlement {id}{of_it}", named(provider)),
            date: word(d, "at").get(..10).unwrap_or_default().to_owned(),
            category: "payment-fees".into(),
            amount: major(fee),
            vendor: named(provider),
            payment_method: "gateway".into(),
            reference: id.to_owned(),
            ..LedgerInput::default()
        };
        let values = rules::check_ledger(&input, &[]).map_err(ApiError::invalid)?;
        create(records, org, "ledger", values, source.clone()).await?;
        Ok(())
    })
    .await
}

async fn rows(
    records: &Records,
    name: &str,
    org: &str,
    period: &Period,
    limit: i64,
) -> ApiResult<Vec<Document>> {
    let mine = doc! { "orgId": org, "at": period.times() };
    let all = coll(records, name);
    let found = all.find(mine).sort(doc! { "at": -1 }).limit(limit);
    Ok(found.await?.try_collect().await?)
}

/// `GET …/settlements`: what gateways sent to the bank, the latest first.
pub async fn settlements(records: &Records, org: &str) -> ApiResult<Value> {
    let all = rows(records, SETTLEMENTS, org, &Period::default(), 200).await?;
    let rows: Vec<Value> = all
        .iter()
        .map(|d| {
            let cash = |k: &str| major(all_parts(d, k));
            json!({
                "id": word(d, "settlement"), "provider": named(word(d, "provider")), "at": word(d, "at"),
                "currency": word(d, "currency"), "bankReference": opt_text(word(d, "bank")),
                "payments": all_parts(d, "count"), "paid": cash("paid"), "fee": cash("fee"), "tax": cash("tax"),
                "refunds": major(sum(d, "refunds")), "total": major(sum(d, "total")),
            })
        })
        .collect();
    Ok(json!({ "rows": rows }))
}

/// What the books hold for some of the gateway's payments, by the gateway's id.
async fn held(records: &Records, org: &str, said: &[Document]) -> ApiResult<HashMap<String, i64>> {
    let mut out = HashMap::new();
    for some in said.chunks(CHUNK) {
        let ids: Vec<&str> = some.iter().map(|d| word(d, "payment")).collect();
        let mine = doc! {
            "orgId": org, "deletedAt": Bson::Null, "values.gatewayPaymentId": { "$in": ids },
        };
        let few =
            doc! { "orgId": 1, "createdAt": 1, "values.total": 1, "values.gatewayPaymentId": 1 };
        let all = records.coll("payments");
        let found = all.find(mine).projection(few);
        let found: Vec<Document> = found.await?.try_collect().await?;
        for p in found.iter().map(RecordView::from_doc) {
            out.extend(text(&p.values, "gatewayPaymentId").map(|id| (id, total(&p))));
        }
    }
    Ok(out)
}

/// What is wrong with one payment of the gateway: its kind and what was reported.
fn problem(
    d: &Document,
    here: Option<i64>,
    settles: bool,
    late: &str,
) -> Option<(&'static str, Option<i64>)> {
    let in_bank = !word(d, "settlement").is_empty();
    if word(d, "status") != "captured" && !in_bank {
        return None;
    }
    if d.get_bool("foreign") == Ok(true) {
        return Some(("currency", None));
    }
    let key = if word(d, "status") == "captured" {
        "amount"
    } else {
        "settledAmount"
    };
    let reported = sum(d, key);
    if here != Some(reported) {
        return Some(("payment", Some(reported)));
    }
    let waits = settles && !in_bank && word(d, "at") < late;
    waits.then_some(("unsettled", None))
}

/// What does not add up between the gateway and the books in a period.
pub async fn issues(records: &Records, org: &str, period: &Period) -> ApiResult<Vec<Issue>> {
    let said = rows(records, PAYMENTS, org, period, 0).await?;
    let held = held(records, org, &said).await?;
    let settles = said.iter().any(|d| !word(d, "settlement").is_empty());
    let late = add_days(&rules::today(), -LATE_DAYS);
    let issue = |kind, d: &Document, number: &str, reported, recorded| Issue {
        kind,
        from: "gateway",
        number: number.to_owned(),
        reported,
        recorded,
        payment: None,
        since: word(d, "at").to_owned(),
    };
    let mut out: Vec<Issue> = said
        .iter()
        .filter_map(|d| {
            let id = word(d, "payment");
            let here = held.get(id).copied();
            let (kind, reported) = problem(d, here, settles, &late)?;
            Some(issue(kind, d, id, reported, here.unwrap_or(0)))
        })
        .collect();
    for d in rows(records, SETTLEMENTS, org, period, 0).await? {
        let should = all_parts(&d, "paid") - all_parts(&d, "fee") - sum(&d, "refunds");
        let total = sum(&d, "total");
        if whole_one(&d) && d.get_bool("foreign") != Ok(true) && should != total {
            let id = word(&d, "settlement");
            out.push(issue("settlement", &d, id, Some(total), should));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn amounts_travel_in_the_smallest_unit() {
        assert_eq!(to_units(199.99, "INR"), 19999);
        assert_eq!(to_units(500.0, "jpy"), 500);
        assert_eq!(to_units(1.25, "KWD"), 1250);
        assert_eq!(from_units(500, "JPY"), 50000);
        assert_eq!(from_units(1250, "KWD"), 125);
        assert_eq!(from_units(19999, "INR"), 19999);
    }

    #[test]
    fn a_gateway_has_a_name() {
        assert_eq!(named("razorpay"), "Razorpay");
        assert_eq!(named(""), "Gateway");
    }

    #[test]
    fn a_settlement_is_whole_with_all_its_parts() {
        let one = doc! { "parts": 2_i64, "part": { "1": { "fee": 5_i64 } } };
        assert!(!whole_one(&one));
        let two = doc! { "parts": 2_i64, "part": { "1": { "fee": 5_i64 }, "2": { "fee": 7_i64 } } };
        assert!(whole_one(&two));
        assert_eq!(all_parts(&two, "fee"), 12);
    }

    #[test]
    fn what_does_not_add_up_is_named() {
        let paid = doc! { "status": "captured", "amount": 500_i64, "at": "2026-01-01T00:00:00Z" };
        let late = "2026-01-08";
        assert_eq!(
            problem(&paid, None, true, late),
            Some(("payment", Some(500)))
        );
        assert_eq!(
            problem(&paid, Some(500), true, late),
            Some(("unsettled", None))
        );
        assert_eq!(problem(&paid, Some(500), false, late), None);
        assert_eq!(problem(&paid, Some(500), true, "2025-12-30"), None);
        let failed = doc! { "status": "failed", "amount": 500_i64 };
        assert_eq!(problem(&failed, None, true, late), None);
        let other = doc! { "status": "captured", "foreign": true };
        assert_eq!(problem(&other, None, true, late), Some(("currency", None)));
        let bank = doc! { "settlement": "s1", "settledAmount": 500_i64 };
        assert_eq!(problem(&bank, Some(500), true, late), None);
    }
}
