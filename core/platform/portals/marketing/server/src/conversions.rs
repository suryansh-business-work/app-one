//! What came of a campaign: an order, a payment or a converted lead of somebody who clicked its email (or read its
//! WhatsApp message) within the organization's days is counted for that campaign. Other portals tell of them in
//! their events; only the ones a campaign brought are kept.

use crate::campaign_engine::{EVENTS, RECIPIENTS, settings, touch};
use crate::common::live;
use crate::util::{DAY_MS, MINUTE_MS, email_key, instant, int, num, parse_instant, round2, text};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde_json::{Map, Value, json};

/// Orders, payments and leads a campaign brought, one document each.
pub const CONVERSIONS: &str = "_campaign_conversions";
/// What can count, with the records it is read from.
pub const SOURCES: [(&str, &str); 3] = [
    ("orders", "ecomm.orders."),
    ("payments", "finance.payments."),
    ("leads", "crm.leads."),
];

pub fn bindings() -> Vec<String> {
    SOURCES.iter().map(|(_, kind)| format!("{kind}*")).collect()
}

/// Something worth counting, as its record tells it.
#[derive(Debug, PartialEq)]
struct Found {
    label: String,
    email: String,
    phone: String,
    amount: f64,
    /// It happened with this change, so it may be somebody's answer to a campaign.
    fresh: bool,
}

/// What a record of another portal means; None when it does not count (any more).
fn found(source: &str, ev: &Envelope) -> Option<Found> {
    let v = ev.data["values"].as_object()?;
    let is = |k: &str, what: &str| text(v, k).as_deref() == Some(what);
    let created = ev.kind.ends_with(".created");
    let changed = |k: &str| {
        created
            || ev.data["changed"]
                .as_array()
                .is_some_and(|c| c.iter().any(|x| x == k))
    };
    let (counts, email, total, fresh) = match source {
        "orders" => (
            !is("status", "cancelled") && v.get("test") != Some(&json!(true)),
            "email",
            "total",
            created,
        ),
        "payments" => (
            is("status", "success"),
            "customerEmail",
            "total",
            changed("status"),
        ),
        _ => (is("stage", "converted"), "email", "value", changed("stage")),
    };
    let get = |k: &str| text(v, k).unwrap_or_default();
    counts.then(|| Found {
        label: ev.data["title"].as_str().unwrap_or_default().to_owned(),
        email: email_key(&get(email)),
        phone: get("phone"),
        amount: round2(num(v, total).unwrap_or(0.0)),
        fresh,
    })
}

/// The last campaign message somebody answered to in the window: a click of an email, or a WhatsApp message that was
/// read (its links cannot be counted).
async fn last_touch(
    records: &Records,
    org: &str,
    f: &Found,
    at: i64,
    days: i64,
) -> ApiResult<Option<Document>> {
    let mut who = Vec::new();
    if !f.email.is_empty() {
        who.push(doc! { "values.email": &f.email });
    }
    if !f.phone.is_empty() {
        who.push(doc! { "values.phone": &f.phone });
    }
    if who.is_empty() {
        return Ok(None);
    }
    // A minute of grace: two portals' clocks are never quite the same.
    let (since, until) = (at - days * DAY_MS, at + MINUTE_MS);
    let rows: Vec<Document> = records
        .coll(RECIPIENTS)
        .find(doc! {
            "orgId": org, "deletedAt": Bson::Null, "$or": who,
            "values.openedAt": { "$type": "string", "$lte": instant(until) },
        })
        .sort(doc! { "createdAt": -1 })
        .limit(200)
        .await?
        .try_collect()
        .await?;
    let (mut ids, mut best) = (Vec::new(), None::<(i64, String)>);
    for r in &rows {
        let id = r.get_str("_id").unwrap_or_default().to_owned();
        let Ok(v) = r.get_document("values") else {
            continue;
        };
        if v.get_str("channel") == Ok("email") {
            ids.push(id);
        } else if let Some(t) = v.get_str("openedAt").ok().and_then(parse_instant)
            && t >= since
            && best.as_ref().is_none_or(|(b, _)| t > *b)
        {
            best = Some((t, id));
        }
    }
    let click = records
        .db
        .collection::<Document>(EVENTS)
        .find_one(doc! { "orgId": org, "recipient": { "$in": ids }, "kind": "click", "at": { "$gte": since, "$lte": until } })
        .sort(doc! { "at": -1 })
        .await?;
    if let Some(c) = click {
        let t = c.get_i64("at").unwrap_or(0);
        if best.as_ref().is_none_or(|(b, _)| t > *b) {
            best = Some((t, c.get_str("recipient").unwrap_or_default().to_owned()));
        }
    }
    let row = best.and_then(|(_, id)| {
        rows.into_iter()
            .find(|r| r.get_str("_id") == Ok(id.as_str()))
    });
    Ok(row)
}

/// Writes what a person brought on their record; the campaign's own figures follow from it.
async fn recount(records: &Records, org: &str, recipient: &str) -> ApiResult<()> {
    let all: Vec<Document> = records
        .db
        .collection::<Document>(CONVERSIONS)
        .find(doc! { "orgId": org, "recipient": recipient })
        .sort(doc! { "at": 1 })
        .await?
        .try_collect()
        .await?;
    let first = all.first().and_then(|d| d.get_i64("at").ok()).map(instant);
    let revenue = round2(all.iter().filter_map(|d| d.get_f64("amount").ok()).sum());
    touch(records, org, recipient, |v| {
        let was = v.clone();
        v.insert("conversions".into(), json!(all.len()));
        v.insert("revenue".into(), json!(revenue));
        v.insert("convertedAt".into(), json!(first));
        let same = |k: &str| was.get(k).and_then(Value::as_f64) == v[k].as_f64();
        !(same("conversions") && same("revenue"))
    })
    .await?;
    Ok(())
}

/// Counts, corrects or takes back what another portal tells of.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some((source, _)) = SOURCES.iter().find(|(_, kind)| ev.kind.starts_with(kind)) else {
        return Ok(());
    };
    let (org, Some(id)) = (ev.org_id.as_str(), ev.data["id"].as_str()) else {
        return Ok(());
    };
    let coll = records.db.collection::<Document>(CONVERSIONS);
    let key = format!("{org}:{source}:{id}");
    let known = coll.find_one(doc! { "_id": &key }).await?;
    let gone = ev.kind.ends_with(".deleted");
    let now = found(source, ev).filter(|_| !gone);
    let recipient = match (known, now) {
        (Some(k), now) => {
            match now {
                Some(f) => {
                    let set = doc! { "$set": { "amount": f.amount, "label": f.label } };
                    coll.update_one(doc! { "_id": &key }, set).await?;
                }
                None => {
                    coll.delete_one(doc! { "_id": &key }).await?;
                }
            }
            k.get_str("recipient").unwrap_or_default().to_owned()
        }
        (None, Some(f)) if f.fresh => {
            let s = settings(records, org).await?;
            if !s.conversion_sources.iter().any(|x| x == source) {
                return Ok(());
            }
            let at = parse_instant(&ev.occurred_at).unwrap_or_else(crate::util::now_ms);
            let Some(r) = last_touch(records, org, &f, at, s.attribution_days).await? else {
                return Ok(());
            };
            let recipient = r.get_str("_id").unwrap_or_default().to_owned();
            let v = r.get_document("values").cloned().unwrap_or_default();
            let get = |k: &str| v.get_str(k).unwrap_or_default().to_owned();
            let row = doc! {
                "orgId": org, "source": source, "record": id, "label": f.label, "amount": f.amount, "at": at,
                "campaign": get("campaign"), "recipient": &recipient, "name": get("title"),
            };
            coll.update_one(doc! { "_id": &key }, doc! { "$set": row })
                .upsert(true)
                .await?;
            recipient
        }
        _ => return Ok(()),
    };
    recount(records, org, &recipient).await
}

/// What a campaign brought, the newest first.
pub async fn list(records: &Records, org: &str, campaign: &str) -> ApiResult<Value> {
    let c = live(records, org, "campaigns", campaign).await?;
    let docs: Vec<Document> = records
        .db
        .collection::<Document>(CONVERSIONS)
        .find(doc! { "orgId": org, "campaign": campaign })
        .sort(doc! { "at": -1 })
        .limit(200)
        .await?
        .try_collect()
        .await?;
    let items: Vec<Value> = docs
        .iter()
        .map(|d| {
            let get = |k: &str| d.get_str(k).unwrap_or_default();
            json!({
                "id": format!("{}:{}", get("source"), get("record")), "source": get("source"), "label": get("label"), "name": get("name"),
                "amount": d.get_f64("amount").unwrap_or(0.0), "at": instant(d.get_i64("at").unwrap_or(0)),
            })
        })
        .collect();
    let n = |k: &str| num(&c.values, k).unwrap_or(0.0);
    let s = settings(records, org).await?;
    Ok(json!({
        "items": items, "total": int(&c.values, "conversions").unwrap_or(0), "revenue": n("revenue"),
        "days": s.attribution_days, "sources": s.conversion_sources,
        "perPerson": per(n("revenue"), n("recipients")), "perBudget": per(n("revenue"), n("spend")),
    }))
}

/// One figure per another; nothing to divide by gives none.
fn per(a: f64, b: f64) -> Option<f64> {
    (b > 0.0).then(|| round2(a / b))
}

/// The people and money among recipient values.
pub fn sums<'a>(rows: impl Iterator<Item = &'a Map<String, Value>>) -> (i64, f64) {
    let (n, money) = rows.fold((0, 0.0), |(n, money), v| {
        (
            n + int(v, "conversions").unwrap_or(0),
            money + num(v, "revenue").unwrap_or(0.0),
        )
    });
    (n, round2(money))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::campaign_engine::{Visit, record};
    use crate::tests::{ORG, World, world};
    use crate::util::now_ms;
    use axum::http::{Method, StatusCode};

    async fn say(w: &World, kind: &str, id: &str, changed: &[&str], values: Value) {
        let data =
            json!({ "id": id, "title": format!("#{id}"), "values": values, "changed": changed });
        let portal = kind.split('.').next().unwrap();
        w.h.send(Envelope::new(kind, portal, ORG, "", 0, data))
            .await;
    }

    async fn click(w: &World, campaign: &str, contact: &str, at: i64) {
        let (id, _) = w.got(campaign, contact).await;
        let r = w.h.records.get(ORG, RECIPIENTS, &id).await.unwrap();
        record(
            &w.h.records,
            ORG,
            &r.unwrap(),
            Some(0),
            &Visit::default(),
            at,
        )
        .await
        .unwrap();
    }

    fn near(v: &Value, n: f64) -> bool {
        (v.as_f64().unwrap_or(-1.0) - n).abs() < 1e-9
    }

    #[test]
    fn reads_what_counts() {
        let ev = |kind: &str, changed: Value, values: Value| {
            let data = json!({ "id": "1", "title": "T", "values": values, "changed": changed });
            Envelope::new(kind, "x", ORG, "", 0, data)
        };
        let order = |v: Value| found("orders", &ev("ecomm.orders.created", json!([]), v));
        assert!(order(json!({ "status": "cancelled" })).is_none());
        assert!(order(json!({ "status": "paid", "test": true })).is_none());
        let f = order(json!({ "status": "paid", "email": "A@x.com ", "total": 10.0 })).unwrap();
        assert!(f.fresh && f.email == "a@x.com" && (f.amount - 10.0).abs() < 1e-9);
        let pay = |changed: Value, status: &str| {
            let v = json!({ "status": status, "customerEmail": "a@x.com" });
            found("payments", &ev("finance.payments.updated", changed, v))
        };
        assert!(pay(json!(["status"]), "failed").is_none());
        assert!(pay(json!(["status"]), "success").unwrap().fresh);
        assert!(!pay(json!(["notes"]), "success").unwrap().fresh);
        assert!(found("leads", &ev("crm.leads.updated", json!([]), Value::Null)).is_none());
    }

    #[tokio::test]
    async fn orders_and_leads_after_a_click_count_for_the_campaign() {
        let w = world().await;
        let (list, people) = w.audience().await;
        let s = w
            .no_quiet(json!({ "attributionDays": 3, "conversionSources": ["orders", "leads"] }))
            .await;
        assert_eq!(s["attributionDays"], 3);
        let c = w.email(&list).await;
        let launch = format!("/campaigns/{c}/do/launch");
        w.ok(&w.owner, Method::POST, &launch, None).await;
        let now = now_ms();
        w.pass(now).await;
        let order = |total: f64, status: &str| json!({ "status": status, "email": "Asha@example.com", "phone": "+91 1", "total": total });
        let made = "ecomm.orders.created";
        // Before any click, and by nobody we know.
        say(&w, made, "o0", &[], order(5.0, "paid")).await;
        say(&w, made, "o9", &[], json!({ "status": "paid", "total": 5 })).await;
        // Ben clicked too long ago; Asha clicked just now.
        click(&w, &c, &people[1], now - 4 * DAY_MS).await;
        let ben = json!({ "status": "paid", "email": "ben@example.com", "total": 50 });
        say(&w, made, "o1", &[], ben).await;
        click(&w, &c, &people[0], now).await;
        for _ in 0..2 {
            say(&w, made, "o2", &[], order(100.0, "pending")).await;
        }
        let lead = json!({ "stage": "converted", "email": "asha@example.com", "value": 40.5 });
        say(&w, "crm.leads.updated", "l1", &["stage"], lead.clone()).await;
        let paid = json!({ "status": "success", "customerEmail": "asha@example.com", "total": 9 });
        say(&w, "finance.payments.created", "p1", &[], paid).await;
        let (_, asha) = w.got(&c, &people[0]).await;
        assert!(near(&asha["conversions"], 2.0) && near(&asha["revenue"], 140.5));
        assert!(asha["convertedAt"].is_string());
        // Changed, cancelled, and changed for something else.
        let moved = "ecomm.orders.updated";
        say(&w, moved, "o2", &["total"], order(80.0, "paid")).await;
        say(&w, moved, "o0", &["status"], order(5.0, "shipped")).await;
        w.pass(now).await;
        let v = w.values("campaigns", &c).await;
        assert!(near(&v["conversions"], 2.0) && near(&v["revenue"], 120.5));
        let base = format!("/campaigns/{c}");
        let path = format!("{base}/conversions");
        let got = w.ok(&w.member, Method::GET, &path, None).await;
        assert_eq!((&got["total"], &got["days"]), (&json!(2), &json!(3)));
        assert!(near(&got["perPerson"], 60.25) || got["perPerson"].is_null());
        assert_eq!(got["perBudget"], Value::Null);
        let labels: Vec<&str> = got["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["label"].as_str().unwrap())
            .collect();
        assert!(labels.contains(&"#o2") && labels.contains(&"#l1"));
        let d = w
            .ok(&w.member, Method::GET, &format!("{base}/detail"), None)
            .await;
        assert_eq!(d["counts"]["converted"], 1);
        let mut mcp = w.h.mcp().await;
        let args = json!({ "org": ORG, "campaign_id": c });
        let v = mcp.call("list_campaign_conversions", args).await.unwrap();
        assert!(near(&v["revenue"], 120.5));

        say(&w, moved, "o2", &["status"], order(80.0, "cancelled")).await;
        say(&w, "crm.leads.deleted", "l1", &[], lead).await;
        let (_, asha) = w.got(&c, &people[0]).await;
        assert!(near(&asha["conversions"], 0.0) && asha["convertedAt"].is_null());
        let nobody = "/campaigns/nope/conversions";
        w.refused(&w.member, Method::GET, nobody, None, StatusCode::NOT_FOUND)
            .await;
        w.h.drop().await;
    }

    #[tokio::test]
    async fn a_read_whatsapp_message_counts_too() {
        let w = world().await;
        let (list, people) = w.audience().await;
        w.no_quiet(json!({ "conversionSources": ["payments", "orders"] }))
            .await;
        let c = w
            .seed("campaigns", json!({ "name": "Offer", "channel": "whatsapp", "audience": list, "template": "x" }))
            .await;
        let launch = format!("/campaigns/{c}/do/launch");
        w.ok(&w.owner, Method::POST, &launch, None).await;
        w.pass(now_ms()).await;
        let (_, asha) = w.got(&c, &people[0]).await;
        let task = asha["task"].as_str().unwrap().to_owned();
        let read = json!({ "status": "read", "readAt": instant(now_ms()) });
        w.say(&task, "updated", read).await;
        let phone = asha["phone"].as_str().unwrap();
        let order = json!({ "status": "paid", "phone": phone, "total": 300 });
        say(&w, "ecomm.orders.created", "o1", &[], order).await;
        let (_, asha) = w.got(&c, &people[0]).await;
        assert!(near(&asha["revenue"], 300.0));
        w.h.drop().await;
    }
}
