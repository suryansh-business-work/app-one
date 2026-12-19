//! Money couriers collect at the door: which orders it is for, where it is, and what a courier passed on. A payout pays
//! every order in it in one change; what the courier kept as its fee is written beside it.

use crate::in_tx;
use crate::money::{self, Money};
use crate::orders::steps::{self, Pay};
use crate::orders::{MISSING, MODULE};
use crate::own::{self, Find, rows, whole};
use crate::parcels;
use crate::settings::Settings;
use crate::util::{bad_field, clean, conflict, day_in, from_now, int, iso, millis, new_id, s, yes};
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const COLL: &str = "_shop_remittances";
/// Where the money is.
const STAGES: [&str; 3] = ["on-the-way", "with-courier", "received"];
const DAYS: [i64; 4] = [7, 30, 90, 365];
const MOST: usize = 100;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Part {
    id: String,
    number: String,
    /// Minor units.
    amount: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Payout {
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    reference: String,
    /// The day the money came.
    date: String,
    /// What was collected for the orders, and what of it arrived; minor units.
    amount: i64,
    received: i64,
    orders: Vec<Part>,
    note: String,
    by: String,
    at: DateTime,
}

impl Payout {
    fn json(&self) -> Value {
        let orders = self
            .orders
            .iter()
            .map(|o| json!({ "id": o.id, "number": o.number, "amount": money::major(o.amount) }));
        json!({
            "id": self.id, "reference": self.reference, "date": self.date, "amount": money::major(self.amount),
            "received": money::major(self.received), "kept": money::major(self.amount - self.received),
            "orders": orders.collect::<Vec<_>>(), "note": self.note, "by": self.by, "at": iso(self.at),
        })
    }
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Input {
    /// 1 to 100 record ids of delivered orders.
    pub orders: Vec<String>,
    /// A value of the organization's "Payment methods" list.
    pub method: String,
    /// The payout's number at the courier or the bank.
    pub reference: String,
    /// The day the money came (YYYY-MM-DD); left out, today.
    pub date: Option<String>,
    /// What arrived, when the courier kept a fee. Left out: everything that was collected.
    pub received: Option<Money>,
    pub note: String,
}

/// Records what a courier passed on: every order of it is paid, or none.
pub async fn record(
    records: &Records,
    org: &str,
    input: &Input,
    actor: &Actor,
) -> ApiResult<Value> {
    steps::method(records, org, &input.method)?;
    let reference = clean(&input.reference, 100, "reference")?;
    let note = clean(&input.note, 1000, "note")?;
    let date = input.date.clone().filter(|d| !d.is_empty());
    let date = date.unwrap_or_else(|| day_in(0));
    if date.len() != 10 || millis(&format!("{date}T00:00:00Z")).is_none() {
        return Err(bad_field("date", "Choose a day."));
    }
    let mut ids = input.orders.clone();
    ids.sort();
    ids.dedup();
    if ids.is_empty() || ids.len() > MOST {
        return Err(ApiError::bad_request(format!("Choose 1 to {MOST} orders.")));
    }
    let settings = Settings::of(records, org).await?;
    let pay = Pay {
        amount: None,
        method: input.method.clone(),
        reference: reference.clone(),
        note: "Passed on by the courier".into(),
    };
    let made: ApiResult<Payout> = in_tx!(records, org, actor, |tx| {
        let mut orders = Vec::new();
        for id in &ids {
            let o = tx.live(MODULE, id, MISSING).await?;
            let v = o.values();
            let number = s(v, "number").to_owned();
            if !yes(v, "payOnDelivery") || s(v, "status") != "delivered" {
                let why = format!("{number} was not delivered and paid at the door.");
                return Err(conflict(why));
            }
            let due = o.detail::<crate::orders::Detail>()?.due(false);
            if due == 0 {
                return Err(conflict(format!("{number} is already paid.")));
            }
            steps::pay_in(tx, &o, &pay, &settings).await?;
            orders.push(Part {
                id: id.clone(),
                number,
                amount: due,
            });
        }
        let amount = orders.iter().map(|o| o.amount).sum();
        let received = input.received.map_or(amount, |m| m.0);
        if received > amount {
            let most = money::shown(amount, &records.currency(org));
            let why = format!("Only {most} was collected for these orders.");
            return Err(bad_field("received", why));
        }
        let made = Payout {
            id: new_id(),
            org_id: org.to_owned(),
            reference: reference.clone(),
            date: date.clone(),
            amount,
            received,
            orders,
            note: note.clone(),
            by: actor.email.clone(),
            at: DateTime::now(),
        };
        tx.insert(COLL, own::write(&made)?).await?;
        Ok(made)
    });
    Ok(made?.json())
}

/// The payouts, newest first.
pub async fn list(records: &Records, org: &str, q: &Find) -> ApiResult<Value> {
    let mut filter = doc! { "orgId": org };
    q.words(&mut filter, &["reference", "note", "orders.number"]);
    let newest = doc! { "at": -1, "_id": 1 };
    let (items, total) = q.of::<Payout>(records, COLL, filter, newest).await?;
    let items: Vec<Value> = items.iter().map(Payout::json).collect();
    Ok(json!({ "items": items, "total": total }))
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Query {
    /// 7, 30 (when left out), 90 or 365.
    pub days: Option<i64>,
    /// Part of an order's number, a customer's name, a courier or a tracking number.
    pub q: String,
    /// on-the-way, with-courier or received; empty for all.
    pub status: String,
    pub page: Option<i64>,
    /// 1 to 100, 25 when left out.
    pub page_size: Option<i64>,
}

/// The orders whose money is collected at the door, with what is on the way, with the couriers and received.
pub async fn ledger(records: &Records, org: &str, q: &Query) -> ApiResult<Value> {
    let days = q.days.unwrap_or(30);
    if !DAYS.contains(&days) {
        return Err(bad_field("days", "Use 7, 30, 90 or 365."));
    }
    let find = Find {
        q: q.q.clone(),
        status: q.status.clone(),
        ..Find::default()
    };
    let since = iso(from_now(-days * 86_400_000));
    let due = doc! { "$cond": [{ "$gte": ["$detail.paid", "$detail.total"] }, 0_i64,
    { "$add": [{ "$subtract": ["$detail.total", "$detail.paid"] }, "$detail.refunded"] }] };
    let delivered = doc! { "$eq": ["$values.status", "delivered"] };
    let mut found = vec![
        doc! { "$match": {
            "orgId": org, "deletedAt": Bson::Null, "values.payOnDelivery": true, "detail.test": { "$ne": true },
            "values.status": { "$in": ["shipped", "delivered"] }, "values.shippedAt": { "$gte": since },
        } },
        doc! { "$set": { "due": due } },
        doc! { "$set": {
            "stage": { "$cond": [{ "$gt": ["$due", 0] }, { "$cond": [delivered, "with-courier", "on-the-way"] }, "received"] },
            "amount": { "$cond": [{ "$gt": ["$due", 0] }, "$due", { "$subtract": ["$detail.total", { "$ifNull": ["$detail.creditUsed", 0_i64] }] }] },
        } },
    ];
    let sum =
        doc! { "_id": "$stage", "orders": { "$sum": 1_i64 }, "amount": { "$sum": "$amount" } };
    let sums = [found.clone(), vec![doc! { "$group": sum }]].concat();
    let sums = rows(records, MODULE, sums).await?;
    let of = |stage: &str| {
        let row = sums.iter().find(|r| r.get_str("_id") == Ok(stage));
        let n = |k| row.map_or(0, |r| whole(r, k));
        (
            stage.to_owned(),
            json!({ "orders": n("orders"), "amount": money::major(n("amount")) }),
        )
    };
    let totals: serde_json::Map<String, Value> = STAGES.iter().map(|s| of(s)).collect();
    let mut filter = Document::new();
    if let Some(stage) = find.status(&STAGES)? {
        filter.insert("stage", stage);
    }
    let joined = |from: &str, field: &str, as_: &str| {
        doc! { "$lookup": { "from": from, "localField": "_id", "foreignField": field, "as": as_ } }
    };
    let names = [
        "values.number",
        "values.customerName",
        "values.trackingNumber",
        "parcel.courier",
    ];
    find.words(&mut filter, &names);
    let size = q.page_size.unwrap_or(25).clamp(1, 100);
    let skip = (q.page.unwrap_or(1).clamp(1, 100_000) - 1) * size;
    found.extend([
        joined(parcels::COLL, "_id", "parcel"),
        joined(COLL, "orders.id", "payout"),
        doc! { "$match": filter },
        doc! { "$sort": { "values.shippedAt": -1, "_id": 1 } },
        doc! { "$facet": { "items": [{ "$skip": skip }, { "$limit": size }], "total": [{ "$count": "n" }] } },
    ]);
    let page = rows(records, MODULE, found).await?;
    let couriers = records.choices(org, MODULE, "courier");
    let list = own::list(page.first(), "items");
    let items = list.into_iter().map(|d| {
        let first = |k: &str| own::list(Some(&d), k).into_iter().next().unwrap_or_default();
        let (parcel, payout) = (first("parcel"), first("payout"));
        let text = |d: &Document, k: &str| d.get_str(k).unwrap_or_default().to_owned();
        let (stage, amount) = (text(&d, "stage"), whole(&d, "amount"));
        let o = crate::tx::Stored::new(d);
        let v = o.values();
        let own = couriers.iter().find(|(k, _)| k == s(v, "courier"));
        let courier = own.map_or_else(|| text(&parcel, "courier"), |(_, label)| label.clone());
        json!({
            "id": o.id(), "number": v["number"], "customerName": v["customerName"], "status": v["status"],
            "stage": stage, "amount": money::major(amount), "courier": courier, "trackingNumber": v["trackingNumber"],
            "shippedAt": v["shippedAt"], "deliveredAt": v["deliveredAt"], "units": int(v, "units"),
            "reference": text(&payout, "reference"), "receivedOn": text(&payout, "date"),
        })
    });
    let items: Vec<Value> = items.collect();
    let total = own::list(page.first(), "total");
    let total = total.first().map_or(0, |t| whole(t, "n"));
    Ok(json!({ "items": items, "total": total, "totals": totals, "days": days }))
}
