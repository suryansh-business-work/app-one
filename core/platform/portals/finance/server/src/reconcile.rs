//! Does Finance hold what the other portals reported? The shop says what each order was paid and refunded, the Client
//! portal which invoices and payments its team confirmed. Differences, payments that wait too long and money that came
//! in twice are listed for a person, who settles them or writes down why they are right.

use crate::billing::{major, minor};
use crate::orders::{self, every, keep_newer, sum, word};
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
struct Issue {
    kind: &'static str,
    from: &'static str,
    number: String,
    reported: Option<i64>,
    recorded: i64,
    payment: Option<String>,
    since: String,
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

fn total(p: &RecordView) -> i64 {
    minor(number(&p.values, "total"))
}

/// What Finance holds for one shop order: what came in, and what really went back.
async fn held(records: &Records, org: &str, order: &str) -> ApiResult<(i64, i64)> {
    let paid = orders::payments_of(records, org, order).await?;
    let came: i64 = paid.iter().filter(|p| received(p)).map(total).sum();
    let back: i64 = paid
        .iter()
        .map(|p| minor(number(&p.values, "refundedAmount")))
        .sum();
    let asked: i64 = orders::open_refunds(records, org, order)
        .await?
        .iter()
        .map(|r| minor(number(&r.values, "amount")))
        .sum();
    Ok((came, back - asked))
}

async fn shop(records: &Records, org: &str) -> ApiResult<Vec<Issue>> {
    let mut out = Vec::new();
    for d in orders::orders(records, org).await? {
        let number = word(&d, "number");
        let (came, back) = held(records, org, number).await?;
        for (kind, reported, recorded) in [
            ("payment", sum(&d, "paid"), came),
            ("refund", sum(&d, "refunded"), back),
        ] {
            if reported != recorded {
                out.push(Issue {
                    kind,
                    from: "shop",
                    number: number.to_owned(),
                    reported: Some(reported),
                    recorded,
                    payment: None,
                    since: word(&d, "at").to_owned(),
                });
            }
        }
    }
    Ok(out)
}

async fn client(records: &Records, org: &str) -> ApiResult<Vec<Issue>> {
    let mut held: HashMap<String, i64> = HashMap::new();
    for d in every(records, PAID, org).await? {
        let id = word(&d, "_id").split_once('|').map_or("", |(_, id)| id);
        let source = format!("client.payments:{id}");
        let here = records.find_by_source(org, "payments", &source).await?;
        let came = here.as_ref().filter(|p| received(p)).map_or(0, total);
        *held.entry(word(&d, "invoice").to_owned()).or_default() += came;
    }
    let mut out = Vec::new();
    for d in every(records, INVOICES, org).await? {
        let id = word(&d, "_id").split_once('|').map_or("", |(_, id)| id);
        let recorded = held.get(id).copied().unwrap_or(0);
        if word(&d, "status") == "paid" && sum(&d, "amount") != recorded {
            out.push(Issue {
                kind: "payment",
                from: "client",
                number: word(&d, "number").to_owned(),
                reported: Some(sum(&d, "amount")),
                recorded,
                payment: None,
                since: word(&d, "at").to_owned(),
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

/// `GET …/reconcile`: everything that does not add up, what was explained apart from what is open.
pub async fn list(records: &Records, org: &str) -> ApiResult<Value> {
    let payments = crate::routes::every(records, org, "payments").await?;
    let mut all = own(&payments);
    all.extend(shop(records, org).await?);
    all.extend(client(records, org).await?);
    let notes: HashMap<String, Document> = every(records, EXPLAINED, org)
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
    Ok(
        json!({ "open": open, "explained": explained, "gap": major(gap), "checked": payments.len() }),
    )
}

/// Why a difference is right.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Explain {
    /// The difference's key, from the list.
    pub key: String,
    /// Why it is right.
    pub note: String,
}

pub async fn explain(records: &Records, org: &str, by: &str, e: &Explain) -> ApiResult<Value> {
    check(rules::required_note(&e.note, 500, "Say why this is right."))?;
    let now = list(records, org).await?;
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
    list(records, org).await
}
