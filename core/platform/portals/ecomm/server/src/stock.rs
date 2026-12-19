//! Stock: what is left of every variant (kept in its product) and the log of why it changed. Every change reads and
//! writes the product in one transaction, so two orders cannot sell the same last piece.

use crate::in_tx;
use crate::money;
use crate::products::{self, Detail, Variant, figures};
use crate::settings::Settings;
use crate::tx::{Save, Stored, Tx};
use crate::util::{Values, bad_field, clean, conflict, day_in, int, plural, s, yes};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const MODULE: &str = "stock-movements";

/// Why stock changed, for the log.
#[derive(Debug, Clone, Copy, Default)]
pub struct Why<'a> {
    pub kind: &'a str,
    pub reason: Option<&'a str>,
    pub note: Option<&'a str>,
    pub order: Option<&'a str>,
}

/// Pieces that leave (minus) or come back to one variant; `sold` counts towards the product's sales.
#[derive(Debug, Clone)]
pub struct Change {
    pub product: String,
    pub variant: String,
    pub pieces: i64,
    pub sold: i64,
}

/// Writes one line of the log; `variant` holds what is left after it.
pub async fn log(
    tx: &mut Tx<'_>,
    product: &str,
    variant: &Variant,
    quantity: i64,
    why: &Why<'_>,
) -> ApiResult<()> {
    let mut v = Map::new();
    v.insert("sku".into(), json!(variant.sku));
    v.insert("product".into(), json!(product));
    v.insert("variant".into(), json!(variant.label()));
    v.insert("kind".into(), json!(why.kind));
    v.insert("quantity".into(), json!(quantity));
    v.insert("balance".into(), json!(variant.stock));
    v.insert("reason".into(), json!(why.reason));
    v.insert("note".into(), json!(why.note));
    v.insert("orderNumber".into(), json!(why.order));
    v.insert("by".into(), json!(tx.actor.email));
    tx.create::<Detail>(MODULE, &v, None, false).await?;
    Ok(())
}

/// What a product and variant are called together.
pub fn called(values: &Values, variant: &Variant) -> String {
    let name = s(values, "name");
    if variant.options.is_empty() {
        name.to_owned()
    } else {
        format!("{name} ({})", variant.label())
    }
}

/// Moves stock for orders and returns. Refuses when a product runs out, unless it may be sold without stock. A product
/// or variant that no longer exists is skipped: nothing is left to count.
pub async fn shift(
    tx: &mut Tx<'_>,
    changes: &[Change],
    why: &Why<'_>,
    settings: &Settings,
) -> ApiResult<()> {
    // Always in the same order, so that two orders for the same products do not wait for each other.
    let mut by_product: BTreeMap<&str, Vec<&Change>> = BTreeMap::new();
    for c in changes.iter().filter(|c| c.pieces != 0 || c.sold != 0) {
        by_product.entry(&c.product).or_default().push(c);
    }
    for (id, changes) in by_product {
        let Some(p) = tx.maybe(products::MODULE, id).await? else {
            continue;
        };
        let mut d: Detail = p.detail()?;
        let mut values = p.values().clone();
        let tracked = yes(&values, "trackStock");
        let mut logged: Vec<(Variant, i64)> = Vec::new();
        for c in &changes {
            let Some(v) = d.variants.iter_mut().find(|v| v.id == c.variant) else {
                continue;
            };
            if tracked && c.pieces != 0 {
                let left = v.stock + c.pieces;
                if left < 0 && c.pieces < 0 && !yes(&values, "allowBackorder") {
                    let what = called(&values, v);
                    return Err(conflict(if v.stock <= 0 {
                        format!("{what} is out of stock.")
                    } else {
                        format!("Only {} of {what} left.", v.stock)
                    }));
                }
                v.stock = left;
                logged.push((v.clone(), c.pieces));
            }
        }
        let sold = int(&values, "sold") + changes.iter().map(|c| c.sold).sum::<i64>();
        values.insert("sold".into(), json!(sold.max(0)));
        store(tx, &p, &mut values, &d, settings).await?;
        for (v, pieces) in logged {
            log(tx, id, &v, pieces, why).await?;
        }
    }
    Ok(())
}

/// Saves a product's new stock; others hear about it when it ran low, ran out or is back.
async fn store(
    tx: &mut Tx<'_>,
    p: &Stored,
    values: &mut Values,
    d: &Detail,
    settings: &Settings,
) -> ApiResult<()> {
    figures(values, &d.variants, settings);
    let how = if values.get("stockStatus") == p.values().get("stockStatus") {
        Save::Figure
    } else {
        Save::Told
    };
    tx.save(products::MODULE, p, values, Some(d), how).await?;
    Ok(())
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct AdjustLine {
    /// The variant's id or SKU.
    pub variant: String,
    /// Pieces that came in (plus) or left (minus).
    pub change: Option<i64>,
    /// Or: the pieces counted on the shelf.
    pub count: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Adjust {
    /// One line per variant, at most 100; all of them are saved or none.
    pub lines: Vec<AdjustLine>,
    /// A value of the organization's "Stock reasons" list.
    #[serde(rename = "why")]
    #[schemars(rename = "why")]
    pub reason: Option<String>,
    pub note: String,
}

/// Changes stock by hand: goods in, goods out or a count. Answers the new stock of every line.
pub async fn adjust(
    records: &Records,
    org: &str,
    input: &Adjust,
    actor: &Actor,
) -> ApiResult<Vec<Value>> {
    if input.lines.is_empty() || input.lines.len() > 100 {
        return Err(ApiError::bad_request("Change 1 to 100 variants at once."));
    }
    let note = clean(&input.note, 500, "note")?;
    let reason = input.reason.as_deref().filter(|r| !r.is_empty());
    if let Some(r) = reason
        && !records
            .choices(org, MODULE, "reason")
            .iter()
            .any(|(v, _)| v == r)
    {
        return Err(bad_field("why", "Choose one of the reasons."));
    }
    for (i, l) in input.lines.iter().enumerate() {
        let fine = match (l.change, l.count) {
            (Some(n), None) => n != 0 && n.abs() <= 10_000_000,
            (None, Some(n)) => (0..=10_000_000).contains(&n),
            _ => false,
        };
        if !fine {
            return Err(bad_field(
                &format!("lines.{i}"),
                "Enter the pieces that came or left, or the pieces counted.",
            ));
        }
    }
    let settings = Settings::of(records, org).await?;
    in_tx!(records, org, actor, |tx| {
        let mut out = Vec::new();
        for (i, l) in input.lines.iter().enumerate() {
            let problem = |m: String| bad_field(&format!("lines.{i}"), m);
            let Some((p, v)) = products::by_variant(tx, &l.variant).await? else {
                return Err(problem(format!("There is no variant \"{}\".", l.variant)));
            };
            let mut values = p.values().clone();
            let mut d: Detail = p.detail()?;
            let what = called(&values, &v);
            if !yes(&values, "trackStock") {
                return Err(problem(format!("The stock of {what} is not tracked.")));
            }
            let pieces = l
                .change
                .unwrap_or_else(|| l.count.unwrap_or_default() - v.stock);
            let left = v.stock + pieces;
            if left < 0 && pieces < 0 {
                return Err(problem(format!(
                    "{what} has only {}.",
                    plural(v.stock.max(0), "piece", "pieces")
                )));
            }
            let mut after = v.clone();
            after.stock = left;
            if pieces != 0 {
                for x in d.variants.iter_mut().filter(|x| x.id == v.id) {
                    x.stock = left;
                }
                store(tx, &p, &mut values, &d, &settings).await?;
                let kind = match (l.count, pieces > 0, reason) {
                    (Some(_), _, _) => "counted",
                    (None, true, _) => "received",
                    (None, false, Some("damaged")) => "damaged",
                    (None, false, _) => "removed",
                };
                let why = Why {
                    kind,
                    reason,
                    note: Some(&note),
                    order: None,
                };
                log(tx, p.id(), &after, pieces, &why).await?;
            }
            out.push(json!({ "product": p.id(), "variant": v.id, "sku": v.sku, "name": what, "change": pieces, "stock": left }));
        }
        Ok(out)
    })
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct LevelQuery {
    /// Part of a product name, SKU or barcode.
    pub q: String,
    /// `low` (at or under the low-stock level), `out` (none left), `expiring` (past its date or in the next 30 days), or
    /// empty for all.
    pub only: String,
    /// Only products on sale (active).
    pub active: bool,
    pub page: Option<i64>,
    /// 10 to 100, 25 when left out.
    pub page_size: Option<i64>,
}

/// Finds `q` anywhere in a text, letter by letter.
pub fn pattern(q: &str) -> Document {
    let mut escaped = String::new();
    for c in q.trim().chars().take(100) {
        if !c.is_alphanumeric() && !c.is_whitespace() {
            escaped.push('\\');
        }
        escaped.push(c);
    }
    doc! { "$regex": escaped, "$options": "i" }
}

/// What is left of every variant, the emptiest first: `{ items, total }`.
pub async fn levels(records: &Records, org: &str, q: &LevelQuery) -> ApiResult<Value> {
    let settings = Settings::of(records, org).await?;
    let size = q.page_size.unwrap_or(25).clamp(1, 100);
    let skip = (q.page.unwrap_or(1).clamp(1, 100_000) - 1) * size;
    let status = if q.active {
        doc! { "$eq": "active" }
    } else {
        doc! { "$ne": "archived" }
    };
    let mut pipeline = vec![
        doc! { "$match": { "orgId": org, "deletedAt": Bson::Null, "values.status": status } },
        doc! { "$unwind": "$detail.variants" },
    ];
    if q.active {
        pipeline.push(doc! { "$match": { "detail.variants.active": true } });
    }
    if !q.q.trim().is_empty() {
        let p = pattern(&q.q);
        pipeline.push(doc! { "$match": { "$or": [
            { "values.name": p.clone() }, { "detail.variants.sku": p.clone() }, { "detail.variants.barcode": p.clone() },
            { "detail.variants.options": p },
        ] } });
    }
    pipeline.push(doc! { "$addFields": { "low": { "$ifNull": ["$values.lowStockAt", settings.low_stock_at] } } });
    match q.only.as_str() {
        "" => {}
        "low" => pipeline.push(doc! { "$match": { "values.trackStock": true, "$expr": { "$lte": ["$detail.variants.stock", "$low"] } } }),
        "out" => pipeline.push(doc! { "$match": { "values.trackStock": true, "detail.variants.stock": { "$lte": 0 } } }),
        "expiring" => pipeline.push(doc! { "$match": { "detail.variants.stock": { "$gt": 0 }, "detail.variants.expiresOn": { "$type": "string", "$lte": day_in(30) } } }),
        _ => return Err(bad_field("only", "Use low, out, expiring or nothing.")),
    }
    if q.only == "expiring" {
        pipeline.push(doc! { "$sort": { "detail.variants.expiresOn": 1, "values.name": 1, "detail.variants.sku": 1 } });
    } else {
        pipeline.push(doc! { "$sort": { "values.trackStock": -1, "detail.variants.stock": 1, "values.name": 1, "detail.variants.sku": 1 } });
    }
    pipeline.push(doc! { "$facet": { "items": [{ "$skip": skip }, { "$limit": size }], "total": [{ "$count": "n" }] } });
    let rows: Vec<Document> = records
        .coll(products::MODULE)
        .aggregate(pipeline)
        .await?
        .try_collect()
        .await?;
    let empty = Document::new();
    let facet = rows.first().unwrap_or(&empty);
    let items: Vec<Value> = facet
        .get_array("items")
        .map(|a| a.iter().filter_map(Bson::as_document).map(level).collect())
        .unwrap_or_default();
    let total = facet
        .get_array("total")
        .ok()
        .and_then(|t| t.first()?.as_document()?.get_i32("n").ok())
        .unwrap_or(0);
    Ok(json!({ "items": items, "total": total }))
}

/// One variant of the list above.
fn level(d: &Document) -> Value {
    let p = Stored::new(d.clone());
    let values = p.values();
    let v: Variant = d
        .get_document("detail")
        .and_then(|x| x.get_document("variants"))
        .ok()
        .and_then(|v| mongodb::bson::from_document(v.clone()).ok())
        .unwrap_or_default();
    let tracked = yes(values, "trackStock");
    let low = match d.get("low") {
        Some(Bson::Int64(n)) => *n,
        Some(Bson::Int32(n)) => i64::from(*n),
        _ => 0,
    };
    let state = match v.stock {
        _ if !tracked => "not-tracked",
        n if n <= 0 => "out-of-stock",
        n if n <= low => "low-stock",
        _ => "in-stock",
    };
    json!({
        "product": p.id(), "name": s(values, "name"), "status": s(values, "status"), "variant": v.id,
        "label": v.label(), "sku": v.sku, "barcode": v.barcode, "price": money::major(v.price), "stock": v.stock,
        "lowStockAt": low, "state": state, "backorder": yes(values, "allowBackorder"),
        "image": products::photo(values, &v), "batch": v.batch, "expiresOn": v.expires_on, "expired": v.expired(),
    })
}
