//! What happens to a product: how often its page is opened, what it sells, what comes in and goes out, and who changed
//! it. Openings are counted per day and by nobody's name.

use crate::dashboard::{DAY, day_of};
use crate::money;
use crate::own::{rows, whole};
use crate::products::{Detail, MISSING, MODULE, Variant};
use crate::tx::{self, Stored, Tx};
use crate::util::{day_in, from_now, iso, new_id, now_ms};
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::def::FieldType;
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::collections::HashMap;

pub const VIEWS: &str = "_shop_views";
pub const CHANGES: &str = "_shop_changes";
const DAYS: i64 = 30;

/// Counts one opening of the product's page.
pub async fn seen(records: &Records, org: &str, product: &str) -> ApiResult<()> {
    let one = doc! { "orgId": org, "product": product, "day": day_in(0) };
    let views = records.db.collection::<Document>(VIEWS);
    let more = doc! { "$inc": { "n": 1_i64 }, "$setOnInsert": { "at": DateTime::now() } };
    views.update_one(one, more).upsert(true).await?;
    Ok(())
}

/// A field's value as one line of the history, when it is short enough to read there.
fn short(v: &Value) -> Option<String> {
    let t = match v {
        Value::Null => "nothing".to_owned(),
        Value::Bool(b) => if *b { "yes" } else { "no" }.to_owned(),
        Value::Number(n) => n.to_string(),
        Value::String(t) => t.clone(),
        _ => return None,
    };
    (t.chars().count() <= 40).then_some(t)
}

/// What became different in the variants, one line each.
fn variants(before: &[Variant], after: &[Variant], currency: &str) -> Vec<String> {
    let mut out = Vec::new();
    let shown = |m| money::shown(m, currency);
    for v in after {
        match before.iter().find(|b| b.id == v.id) {
            None => out.push(format!("Added {}", v.sku)),
            Some(b) if b.price != v.price => out.push(format!(
                "{}: price {} to {}",
                v.sku,
                shown(b.price),
                shown(v.price)
            )),
            Some(b) if b.active != v.active => {
                let now = if v.active { "on sale" } else { "off sale" };
                out.push(format!("{}: {now}", v.sku));
            }
            Some(b) if b != v => out.push(format!("{}: details", v.sku)),
            Some(_) => {}
        }
    }
    let gone = before
        .iter()
        .filter(|b| !after.iter().any(|v| v.id == b.id));
    out.extend(gone.map(|b| format!("Removed {}", b.sku)));
    out
}

/// Writes down what a person changed on a product.
pub async fn note(tx: &mut Tx<'_>, before: &Stored, after: &Stored) -> ApiResult<()> {
    let (was, now): (Detail, Detail) = (before.detail()?, after.detail()?);
    let mut what = variants(&was.variants, &now.variants, &tx.records.currency(tx.org));
    for f in &tx.records.module(MODULE)?.fields {
        let of = |r: &Stored| r.values().get(&f.key).cloned().unwrap_or(Value::Null);
        let (a, b) = (of(before), of(after));
        if a == b || !crate::products::EDITABLE.contains(&f.key.as_str()) {
            continue;
        }
        let plain = !matches!(
            f.kind,
            FieldType::Ref | FieldType::File | FieldType::Longtext
        );
        what.push(match (short(&a), short(&b)) {
            (Some(a), Some(b)) if plain => format!("{}: {a} to {b}", f.label),
            _ => f.label.clone(),
        });
    }
    if was.content != now.content || was.facets != now.facets {
        what.push("Page texts".into());
    }
    if what.is_empty() {
        return Ok(());
    }
    what.truncate(30);
    let line = doc! { "_id": new_id(), "orgId": tx.org, "product": after.id(), "at": DateTime::now(), "by": &tx.actor.email, "what": what };
    tx.insert(CHANGES, line).await
}

/// Sums of `pipeline`'s rows by day (`_id`).
async fn by_day(
    records: &Records,
    coll: &str,
    pipeline: Vec<Document>,
) -> ApiResult<HashMap<String, Document>> {
    let found = rows(records, coll, pipeline).await?;
    let keyed = found.into_iter().filter_map(|d| {
        let day = d.get_str("_id").ok()?.to_owned();
        Some((day, d))
    });
    Ok(keyed.collect())
}

/// The last 30 days of a product, day by day, and its latest changes.
pub async fn of(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let p = tx::read(records, org, MODULE, id, MISSING).await?;
    let from = now_ms().div_euclid(DAY) * DAY - (DAYS - 1) * DAY;
    let since = doc! { "$gte": DateTime::from_millis(from) };
    let day = doc! { "$dateToString": { "date": "$createdAt", "format": "%Y-%m-%d" } };
    let views = doc! { "orgId": org, "product": p.id(), "day": { "$gte": day_in(1 - DAYS) } };
    let views = by_day(
        records,
        VIEWS,
        vec![
            doc! { "$match": views },
            doc! { "$project": { "_id": "$day", "n": "$n" } },
        ],
    )
    .await?;
    let live = doc! { "orgId": org, "deletedAt": Bson::Null, "createdAt": since };
    let mut sold = live.clone();
    sold.extend(doc! { "values.status": { "$ne": "cancelled" }, "detail.test": { "$ne": true }, "detail.lines.product": p.id() });
    let sold = by_day(records, "orders", vec![
        doc! { "$match": sold },
        doc! { "$unwind": "$detail.lines" },
        doc! { "$match": { "detail.lines.product": p.id() } },
        doc! { "$group": { "_id": &day, "units": { "$sum": "$detail.lines.quantity" }, "sales": { "$sum": "$detail.lines.total" } } },
    ])
    .await?;
    let mut moved = live;
    moved.insert("values.product", p.id());
    let quantity = doc! { "$toLong": "$values.quantity" };
    let moved = by_day(records, crate::stock::MODULE, vec![
        doc! { "$match": moved },
        doc! { "$group": {
            "_id": day, "in": { "$sum": { "$max": [&quantity, 0_i64] } }, "out": { "$sum": { "$min": [&quantity, 0_i64] } },
        } },
    ])
    .await?;
    let mut sums = [0_i64; 5];
    let days: Vec<Value> = (0..DAYS)
        .map(|i| {
            let day = day_of(from + i * DAY, 0);
            let of = |m: &HashMap<String, Document>, k| m.get(&day).map_or(0, |d| whole(d, k));
            let n = [
                of(&views, "n"),
                of(&sold, "units"),
                of(&sold, "sales"),
                of(&moved, "in"),
                -of(&moved, "out"),
            ];
            for (sum, n) in sums.iter_mut().zip(n) {
                *sum += n;
            }
            json!({ "day": day, "views": n[0], "units": n[1], "sales": money::major(n[2]), "in": n[3], "out": n[4] })
        })
        .collect();
    let theirs = doc! { "orgId": org, "product": p.id() };
    let changes: Vec<Document> = rows(
        records,
        CHANGES,
        vec![
            doc! { "$match": theirs },
            doc! { "$sort": { "at": -1, "_id": 1 } },
            doc! { "$limit": 20 },
        ],
    )
    .await?;
    let changes: Vec<Value> = changes
        .iter()
        .map(|c| {
            let what: Vec<&str> = c
                .get_array("what")
                .map(|a| a.iter().filter_map(Bson::as_str).collect())
                .unwrap_or_default();
            let at = c.get_datetime("at").map(|d| iso(*d)).unwrap_or_default();
            json!({ "at": at, "by": c.get_str("by").unwrap_or_default(), "what": what })
        })
        .collect();
    Ok(json!({
        "days": days, "changes": changes,
        "views": sums[0], "units": sums[1], "sales": money::major(sums[2]), "in": sums[3], "out": sums[4],
        // Pieces sold for every hundred openings, in hundredths.
        "rate": money::major(money::mul_div(sums[1], 10_000, sums[0].max(1))),
    }))
}

/// Sums over the last 12 months, the oldest first and every month there: `{ month, … }` with `fields` as whole numbers.
pub async fn months(
    records: &Records,
    coll: &str,
    matching: Document,
    at: &str,
    sums: Document,
) -> ApiResult<Vec<(String, Document)>> {
    let today = day_in(0);
    let (year, month) = (
        today[..4].parse::<i64>().unwrap_or(0),
        today[5..7].parse::<i64>().unwrap_or(1),
    );
    let names = (0..12).map(|back| {
        let n = year * 12 + month - 1 - back;
        format!("{:04}-{:02}", n.div_euclid(12), n.rem_euclid(12) + 1)
    });
    let mut filter = matching;
    filter.insert(at, doc! { "$gte": from_now(-366 * DAY) });
    let mut group =
        doc! { "_id": { "$dateToString": { "date": format!("${at}"), "format": "%Y-%m" } } };
    group.extend(sums);
    let pipeline = vec![doc! { "$match": filter }, doc! { "$group": group }];
    let mut found = by_day(records, coll, pipeline).await?;
    let mut out: Vec<(String, Document)> = names
        .map(|m| {
            let d = found.remove(&m).unwrap_or_default();
            (m, d)
        })
        .collect();
    out.reverse();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_what_changed_in_short() {
        let v = |id: &str, price, active| Variant {
            id: id.into(),
            sku: id.to_uppercase(),
            price,
            active,
            ..Variant::default()
        };
        let mut heavier = v("d", 1, true);
        heavier.weight = Some(5);
        let before = [
            v("a", 100, true),
            v("b", 1, true),
            v("c", 1, true),
            v("d", 1, true),
        ];
        let after = [
            v("a", 250, true),
            v("b", 1, false),
            heavier,
            v("e", 1, true),
        ];
        let said = variants(&before, &after, "EUR");
        assert!(
            said[0].starts_with("A: price ") && said[0].contains("2.5"),
            "{said:?}"
        );
        assert_eq!(
            said[1..],
            ["B: off sale", "D: details", "Added E", "Removed C"]
        );
        assert!(variants(&after, &after, "EUR").is_empty());
        assert_eq!(short(&json!(true)).as_deref(), Some("yes"));
        assert_eq!(short(&json!(1.5)).as_deref(), Some("1.5"));
        assert_eq!(short(&json!("x".repeat(41))), None);
        assert_eq!(short(&json!([1])), None);
    }
}
