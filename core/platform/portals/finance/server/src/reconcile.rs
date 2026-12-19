//! Does Finance hold what the other portals reported? The shop says what each order was paid and refunded, the Client
//! portal which invoices and payments its team confirmed, the payment gateway what it took in and sent to the bank.
//! Differences, payments that wait too long and money that came in twice are listed for a person, who settles them or
//! writes down why they are right.
//!
//! It looks at a period (the last 12 months when nobody says), and reads what belongs to it in a few queries, so that
//! a shop with many orders does not wait.

use crate::billing::{major, minor};
use crate::gateway_news;
pub use crate::orders::Days as Period;
use crate::orders::{CHUNK, ORDERS, found, keep_newer, some, sum, word};
use crate::routes::{check, status_of};
use crate::rules::{self, number, text};
use crate::steps;
use mongodb::Collection;
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{RecordView, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

const INVOICES: &str = "_client_invoices";
const PAID: &str = "_client_payments";
/// Why a difference is right, by its key.
const EXPLAINED: &str = "_reconcile_notes";

pub async fn remember_invoice(
    records: &Records,
    ev: &Envelope,
    id: &str,
    v: &Map<String, Value>,
) -> ApiResult<()> {
    let t = |k: &str| text(v, k).unwrap_or_default();
    let name = if t("number").is_empty() {
        t("title")
    } else {
        t("number")
    };
    let facts = doc! {
        "orgId": &ev.org_id, "number": name, "status": t("status"), "amount": minor(number(v, "amount")),
        "at": &ev.occurred_at,
    };
    keep_newer(records, INVOICES, &ev.org_id, id, facts).await
}

pub async fn remember_payment(
    records: &Records,
    ev: &Envelope,
    id: &str,
    v: &Map<String, Value>,
) -> ApiResult<()> {
    let t = |k: &str| text(v, k).unwrap_or_default();
    let facts = doc! {
        "orgId": &ev.org_id, "invoice": t("invoice"), "status": t("status"), "reference": t("reference"),
        "amount": minor(number(v, "amount")), "at": &ev.occurred_at,
    };
    keep_newer(records, PAID, &ev.org_id, id, facts).await
}

/// One thing to look at. The key holds the amounts, so a difference that changes asks again.
pub struct Issue {
    pub kind: &'static str,
    pub from: &'static str,
    pub number: String,
    pub reported: Option<i64>,
    pub recorded: i64,
    pub payment: Option<String>,
    pub since: String,
}

impl Issue {
    fn key(&self) -> String {
        let reported = self.reported.unwrap_or(0);
        let about = self.payment.as_deref().unwrap_or(&self.number);
        format!("{}:{about}:{reported}:{}", self.kind, self.recorded)
    }
}

fn received(p: &RecordView) -> bool {
    matches!(
        status_of(p).as_str(),
        "success" | "partially-refunded" | "refunded"
    )
}

pub fn total(p: &RecordView) -> i64 {
    minor(number(&p.values, "total"))
}

/// What came in and what really went back, by order number.
type Held = HashMap<String, (i64, i64)>;

/// Adds up the shop's payments that match, without the refunds that were only asked for (`asked`, by payment).
async fn held(
    records: &Records,
    org: &str,
    more: Document,
    asked: &HashMap<String, i64>,
) -> ApiResult<Held> {
    let mut mine = doc! { "values.gateway": crate::intake::SHOP };
    mine.extend(more);
    let few = ["gatewayOrderId", "status", "total", "refundedAmount"];
    let mut out = Held::new();
    for p in found(records, org, "payments", mine, &few).await? {
        let order = text(&p.values, "gatewayOrderId").unwrap_or_default();
        let sums = out.entry(order).or_default();
        if received(&p) {
            sums.0 += total(&p);
        }
        sums.1 += minor(number(&p.values, "refundedAmount"));
        sums.1 -= asked.get(&p.id).copied().unwrap_or(0);
    }
    Ok(out)
}

/// What is asked for and not given back yet, by payment.
async fn asked(records: &Records, org: &str) -> ApiResult<HashMap<String, i64>> {
    let open = doc! { "values.status": { "$in": crate::orders::OPEN.to_vec() } };
    let mut out: HashMap<String, i64> = HashMap::new();
    for r in found(records, org, "refunds", open, &["payment", "amount"]).await? {
        let payment = text(&r.values, "payment").unwrap_or_default();
        *out.entry(payment).or_default() += minor(number(&r.values, "amount"));
    }
    Ok(out)
}

/// The parts of an order that are not what the shop reported: what they are, reported and recorded.
fn differs(d: &Document, (came, back): (i64, i64)) -> Vec<(&'static str, i64, i64)> {
    let all = [
        ("payment", sum(d, "paid"), came),
        ("refund", sum(d, "refunded"), back),
    ];
    all.into_iter().filter(|(_, r, h)| r != h).collect()
}

async fn shop(records: &Records, org: &str, period: &Period) -> ApiResult<Vec<Issue>> {
    let orders = some(records, ORDERS, org, doc! { "at": period.times() }).await?;
    if orders.is_empty() {
        return Ok(Vec::new());
    }
    let asked = asked(records, org).await?;
    let recent = doc! { "createdAt": period.made() };
    let recent = held(records, org, recent, &asked).await?;
    let of = |held: &Held, d: &Document| held.get(word(d, "number")).copied().unwrap_or_default();
    let odd: Vec<&Document> = orders
        .iter()
        .filter(|d| !differs(d, of(&recent, d)).is_empty())
        .collect();
    let mut out = Vec::new();
    // An order that changed in the period may have been paid before it: those few are looked at whole.
    for few in odd.chunks(CHUNK) {
        let numbers: Vec<&str> = few.iter().map(|d| word(d, "number")).collect();
        let mine = doc! { "values.gatewayOrderId": { "$in": numbers } };
        let whole = held(records, org, mine, &asked).await?;
        for d in few {
            for (kind, reported, recorded) in differs(d, of(&whole, d)) {
                out.push(Issue {
                    kind,
                    from: "shop",
                    number: word(d, "number").to_owned(),
                    reported: Some(reported),
                    recorded,
                    payment: None,
                    since: word(d, "at").to_owned(),
                });
            }
        }
    }
    Ok(out)
}

/// The id of another portal's record: its copy's, without the organization.
fn id_of(d: &Document) -> &str {
    word(d, "_id").split_once('|').map_or("", |(_, id)| id)
}

/// What came in for some of the client portal's invoices, by invoice.
async fn came(
    records: &Records,
    org: &str,
    invoices: &[Document],
) -> ApiResult<HashMap<String, i64>> {
    let ids: Vec<&str> = invoices.iter().map(id_of).collect();
    let mine = doc! { "invoice": { "$in": ids } };
    let paid = some(records, PAID, org, mine).await?;
    let source = |d: &Document| format!("client.payments:{}", id_of(d));
    let sources: Vec<String> = paid.iter().map(source).collect();
    let mine = doc! { "source": { "$in": sources } };
    let here = found(records, org, "payments", mine, &["status", "total"]).await?;
    let here: HashMap<&str, i64> = here
        .iter()
        .filter(|p| received(p))
        .filter_map(|p| Some((p.source.as_deref()?, total(p))))
        .collect();
    let mut out: HashMap<String, i64> = HashMap::new();
    for d in &paid {
        let amount = here.get(source(d).as_str()).copied().unwrap_or(0);
        *out.entry(word(d, "invoice").to_owned()).or_default() += amount;
    }
    Ok(out)
}

async fn client(records: &Records, org: &str, period: &Period) -> ApiResult<Vec<Issue>> {
    let paid = doc! { "status": "paid", "at": period.times() };
    let mut out = Vec::new();
    for few in some(records, INVOICES, org, paid).await?.chunks(CHUNK) {
        let came = came(records, org, few).await?;
        for d in few {
            let recorded = came.get(id_of(d)).copied().unwrap_or(0);
            if sum(d, "amount") == recorded {
                continue;
            }
            out.push(Issue {
                kind: "payment",
                from: "client",
                number: word(d, "number").to_owned(),
                reported: Some(sum(d, "amount")),
                recorded,
                payment: None,
                since: word(d, "at").to_owned(),
            });
        }
    }
    Ok(out)
}

/// Payments that wait too long, and money with the same bank or gateway number twice.
fn own(payments: &[RecordView]) -> Vec<Issue> {
    let name = |p: &RecordView| text(&p.values, "reference").unwrap_or_default();
    let mut out: Vec<Issue> = payments
        .iter()
        .filter_map(|p| {
            steps::stuck_since(p).map(|since| Issue {
                kind: "waiting",
                from: "finance",
                number: name(p),
                reported: None,
                recorded: total(p),
                payment: Some(p.id.clone()),
                since,
            })
        })
        .collect();
    let mut by: BTreeMap<(String, i64), Vec<&RecordView>> = BTreeMap::new();
    for p in payments.iter().filter(|p| received(p)) {
        // A shop writes one number on all parts of an order's money, so only its own payment id tells two apart.
        let id = text(&p.values, "gatewayPaymentId").or_else(|| {
            text(&p.values, "bankReference")
                .filter(|_| text(&p.values, "gateway").as_deref() != Some(crate::intake::SHOP))
        });
        if let Some(id) = id {
            by.entry((id, total(p))).or_default().push(p);
        }
    }
    for same in by.values().filter(|s| s.len() > 1) {
        let p = same[0];
        out.push(Issue {
            kind: "twice",
            from: "finance",
            number: name(p),
            reported: None,
            recorded: total(p),
            payment: Some(p.id.clone()),
            since: p.created_at.clone(),
        });
    }
    out
}

/// `GET …/reconcile`: everything of a period that does not add up, what was explained apart from what is open.
pub async fn list(records: &Records, org: &str, period: &Period) -> ApiResult<Value> {
    let few = [
        "reference",
        "status",
        "statusAt",
        "total",
        "gateway",
        "gatewayPaymentId",
        "bankReference",
    ];
    let mine = doc! { "createdAt": period.made() };
    let payments = found(records, org, "payments", mine, &few).await?;
    let mut all = own(&payments);
    all.extend(shop(records, org, period).await?);
    all.extend(client(records, org, period).await?);
    all.extend(gateway_news::issues(records, org, period).await?);
    let notes: HashMap<String, Document> = some(records, EXPLAINED, org, doc! {})
        .await?
        .into_iter()
        .map(|d| (word(&d, "key").to_owned(), d))
        .collect();
    let (mut open, mut explained, mut gap) = (Vec::new(), Vec::new(), 0);
    for i in &all {
        let key = i.key();
        let note = notes.get(&key);
        let row = json!({
            "key": key, "kind": i.kind, "from": i.from, "number": i.number, "reported": i.reported.map(major),
            "recorded": major(i.recorded), "difference": i.reported.map(|r| major(r - i.recorded)),
            "payment": i.payment, "since": i.since,
            "note": note.map(|d| json!({ "text": word(d, "note"), "by": word(d, "by"), "at": word(d, "at") })),
        });
        if note.is_some() {
            explained.push(row);
        } else {
            gap += i.reported.map_or(0, |r| (r - i.recorded).abs());
            open.push(row);
        }
    }
    Ok(json!({
        "from": period.first(), "open": open, "explained": explained, "gap": major(gap), "checked": payments.len(),
    }))
}

/// Why a difference is right.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Explain {
    /// The difference's key, from the list.
    pub key: String,
    /// Why it is right.
    pub note: String,
    /// The period of the list it was in: its first day; empty for the last 12 months.
    pub from: String,
    /// Its last day; empty for today.
    pub to: String,
}

pub async fn explain(records: &Records, org: &str, by: &str, e: &Explain) -> ApiResult<Value> {
    check(rules::required_note(&e.note, 500, "Say why this is right."))?;
    let period = Period {
        from: e.from.clone(),
        to: e.to.clone(),
    };
    let now = list(records, org, &period).await?;
    let known = ["open", "explained"]
        .iter()
        .flat_map(|k| now[*k].as_array().into_iter().flatten())
        .any(|r| r["key"] == e.key.as_str());
    if !known {
        return Err(crate::routes::refuse(
            "This difference is gone. Reload the list.",
        ));
    }
    let coll: Collection<Document> = records.db.collection(EXPLAINED);
    coll.update_one(
        doc! { "_id": format!("{org}|{}", e.key) },
        doc! { "$set": {
            "orgId": org, "key": &e.key, "note": e.note.trim(), "by": by, "at": rules::now_rfc3339(),
        } },
    )
    .upsert(true)
    .await?;
    list(records, org, &period).await
}
