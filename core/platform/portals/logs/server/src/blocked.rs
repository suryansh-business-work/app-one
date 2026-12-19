//! Blocked requests: what the rate limits of DashApp's portals refused, or would have refused (a watching rule). Every
//! portal tells it by `<portal>.blocked-requests.created` (`portal_engine::limits`); the rows are written here only, so
//! nobody can make one up. [`stats`] adds up the last 24 hours for the strip above the list.

use crate::find::{iso, now_ms, number};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::limits::{self, Blocked};
use portal_engine::records::{Actor, Records};
use serde_json::{Value, json};

pub const BLOCKED: &str = "blocked-requests";
const HOUR: i64 = 3_600_000;
const HOURS: i64 = 24;

/// A portal's limiter said somebody went over a limit. The same event twice is one row.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    // The row written here tells of itself under the same name when the portal is this one; the actor tells them apart.
    let theirs = ev.kind == format!("{}.{BLOCKED}.created", ev.source);
    if !theirs || ev.actor != limits::ACTOR {
        return Ok(());
    }
    let known = records.find_by_source(&ev.org_id, BLOCKED, &ev.id).await?;
    if known.is_some() {
        return Ok(());
    }
    let b: Blocked = serde_json::from_value(ev.data["values"].clone()).unwrap_or_default();
    let cut = |s: &str, max: usize| s.chars().take(max).collect::<String>();
    let values = json!({
        "summary": cut(&format!("{} went over {}", b.client, b.rule), 160),
        "mode": if b.mode == "monitor" { "monitor" } else { "enforce" },
        "rule": cut(&b.rule, 120), "limitKey": cut(&b.client, 160), "app": cut(&b.app, 80),
        "surface": if b.path.starts_with("/mcp") { "mcp" } else if b.surface == "portal" { "web" } else { "api" },
        "operation": cut(&format!("{} {}", b.method, b.path), 200),
        "count": b.hits, "limit": b.limit, "retryAfter": b.retry_after,
        "ip": (!b.ip.is_empty()).then_some(b.ip),
        "userEmail": b.user_email.contains('@').then_some(b.user_email),
        "occurredAt": iso(b.at),
    });
    let values = values.as_object().cloned().unwrap_or_default();
    let by = Actor::person("dashapp");
    records
        .create(&ev.org_id, BLOCKED, &values, Some(ev.id.clone()), &by)
        .await
        .map(|_| ())
}

/// The last 24 hours: how many were refused and only watched, in each hour, by which rules, and who it was most.
pub async fn stats(records: &Records, org: &str) -> ApiResult<Value> {
    let now = now_ms();
    let first = (now.div_euclid(HOUR) - HOURS + 1) * HOUR;
    let top = |field: &str| {
        vec![
            doc! { "$match": { format!("values.{field}"): { "$nin": [Bson::Null, ""] } } },
            doc! { "$group": { "_id": format!("$values.{field}"), "count": { "$sum": 1 } } },
            doc! { "$sort": { "count": -1, "_id": 1 } },
            doc! { "$limit": 5 },
        ]
    };
    let hours = doc! { "$group": { "_id": { "hour": { "$substrCP": ["$values.occurredAt", 0, 13] }, "mode": "$values.mode" }, "count": { "$sum": 1 } } };
    let recent =
        doc! { "orgId": org, "deletedAt": Bson::Null, "values.occurredAt": { "$gte": iso(first) } };
    let found: Option<Document> = records
        .coll(BLOCKED)
        .aggregate([
            doc! { "$match": recent },
            doc! { "$facet": { "hours": [hours], "rules": top("rule"), "callers": top("limitKey"), "portals": top("app") } },
        ])
        .await?
        .try_next()
        .await?;
    let found = found.unwrap_or_default();
    let rows = |k: &str| -> Vec<&Document> {
        let all = found.get_array(k).into_iter().flatten();
        all.filter_map(Bson::as_document).collect()
    };
    let named = |k: &str| -> Vec<Value> {
        let one = |d: &&Document| json!({ "name": d.get_str("_id").unwrap_or_default(), "count": number(d, "count") });
        rows(k).iter().map(one).collect()
    };
    let counted = |hour: Option<&str>, mode: &str| -> f64 {
        let of = |d: &&&Document| {
            d.get_document("_id").is_ok_and(|id| {
                id.get_str("mode") == Ok(mode) && hour.is_none_or(|h| id.get_str("hour") == Ok(h))
            })
        };
        let all = rows("hours");
        all.iter().filter(of).map(|d| number(d, "count")).sum()
    };
    let hours: Vec<Value> = (0..HOURS)
        .map(|i| {
            let at = iso(first + i * HOUR);
            let key = at.get(..13);
            json!({ "at": &at, "refused": counted(key, "enforce"), "watched": counted(key, "monitor") })
        })
        .collect();
    Ok(json!({
        "at": iso(now), "refused": counted(None, "enforce"), "watched": counted(None, "monitor"),
        "hours": hours, "rules": named("rules"), "callers": named("callers"), "portals": named("portals"),
    }))
}
