//! Collections: groups of products for the shop page, chosen by hand or found by rules.

use crate::guard::free_slug;
use crate::products;
use crate::tx::{self, Save, Stored, checked, same_version};
use crate::util::{Values, bad_field, int, opt, s, yes};
use crate::{in_tx, links, money};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

pub const MODULE: &str = "collections";
pub const MISSING: &str = "No such collection.";
const MAX_PRODUCTS: usize = 200;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Detail {
    /// The chosen products, in the order shoppers see them.
    pub products: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Input {
    /// The version read before changing it.
    pub version: Option<i64>,
    /// Fields to set: name, slug, kind (chosen or rules), description, image, position, active, showOnHome, from and
    /// until (dates), seoTitle, seoDescription. For kind rules: category, brand, productType, tags, priceFrom,
    /// priceTo, minOff (percent below the compare-at price), onlyFeatured, onlyInStock; all of them must fit.
    pub values: Map<String, Value>,
    /// For kind chosen: product record ids in the order shoppers see them; left out stays as it is.
    pub products: Option<Vec<String>>,
}

/// A category with everything inside it.
pub async fn with_below(records: &Records, org: &str, category: &str) -> ApiResult<Vec<String>> {
    let mut all = vec![category.to_owned()];
    let mut level = all.clone();
    while !level.is_empty() && all.len() < 5000 {
        let inside =
            doc! { "orgId": org, "deletedAt": Bson::Null, "values.parent": { "$in": &level } };
        level = records
            .coll("categories")
            .distinct("_id", inside)
            .await?
            .iter()
            .filter_map(|i| i.as_str().map(str::to_owned))
            .filter(|i| !all.contains(i))
            .collect();
        all.extend(level.clone());
    }
    Ok(all)
}

/// Products at least `off` percent below their compare-at price.
pub fn cheaper_by(off: i64) -> Document {
    let was = doc! { "$ifNull": ["$values.compareAtPrice", 0] };
    doc! { "$expr": { "$and": [
        { "$gt": [was.clone(), "$values.price"] },
        { "$gte": [{ "$multiply": [{ "$subtract": [was.clone(), "$values.price"] }, 100] }, { "$multiply": [was, off] }] },
    ] } }
}

/// What can be bought now.
pub fn in_stock() -> Document {
    doc! { "$or": [{ "values.stockStatus": { "$ne": "out-of-stock" } }, { "values.allowBackorder": true }] }
}

/// What finds the products of a collection, next to the organization and their status.
pub async fn matching(
    records: &Records,
    org: &str,
    v: &Values,
    chosen: &[String],
) -> ApiResult<Document> {
    if s(v, "kind") != "rules" {
        return Ok(doc! { "_id": { "$in": chosen } });
    }
    let mut all: Vec<Document> = Vec::new();
    if let Some(c) = opt(v, "category") {
        let inside = with_below(records, org, c).await?;
        all.push(doc! { "values.category": { "$in": inside } });
    }
    for k in ["brand", "productType"] {
        if let Some(x) = opt(v, k) {
            all.push(doc! { format!("values.{k}"): x });
        }
    }
    let tags: Vec<&str> = v
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    if !tags.is_empty() {
        all.push(doc! { "values.tags": { "$in": tags } });
    }
    for (k, op) in [("priceFrom", "$gte"), ("priceTo", "$lte")] {
        if let Some(n) = v.get(k).and_then(Value::as_f64) {
            all.push(doc! { "values.price": { op: n } });
        }
    }
    if int(v, "minOff") > 0 {
        all.push(cheaper_by(int(v, "minOff")));
    }
    if yes(v, "onlyFeatured") {
        all.push(doc! { "values.featured": true });
    }
    if yes(v, "onlyInStock") {
        all.push(in_stock());
    }
    Ok(if all.is_empty() {
        doc! {}
    } else {
        doc! { "$and": all }
    })
}

/// Do shoppers see it on this day?
pub fn is_on(v: &Values, today: &str) -> bool {
    yes(v, "active")
        && opt(v, "from").is_none_or(|d| d <= today)
        && opt(v, "until").is_none_or(|d| today <= d)
}

/// The values and products of `input` over `before`, checked.
async fn read(
    records: &Records,
    org: &str,
    input: &Input,
    before: Option<&Stored>,
) -> ApiResult<(Values, Detail)> {
    let mut values = before.map(|b| b.values().clone()).unwrap_or_default();
    values.extend(input.values.clone());
    let mut values = checked(records, org, MODULE, &values)?;
    let before_values = before.map(Stored::values);
    links::check(records, org, MODULE, &mut values, before_values).await?;
    let money = |k: &str| money::of(values.get(k));
    if let (Some(from), Some(to)) = (money("priceFrom"), money("priceTo"))
        && from > to
    {
        return Err(bad_field("priceTo", "Must be at least the lowest price."));
    }
    if !(0..=100).contains(&int(&values, "minOff")) {
        return Err(bad_field("minOff", "Enter a percentage from 0 to 100."));
    }
    if let (Some(from), Some(until)) = (opt(&values, "from"), opt(&values, "until"))
        && from > until
    {
        return Err(bad_field("until", "Must not be before the first day."));
    }
    let mut d: Detail = before.map(Stored::detail).transpose()?.unwrap_or_default();
    if let Some(wanted) = &input.products {
        let mut list: Vec<String> = Vec::new();
        for id in wanted {
            if !list.contains(id) {
                list.push(id.clone());
            }
        }
        if list.len() > MAX_PRODUCTS {
            return Err(bad_field(
                "products",
                format!("Choose at most {MAX_PRODUCTS} products."),
            ));
        }
        let known = doc! { "orgId": org, "deletedAt": Bson::Null, "_id": { "$in": &list } };
        let n = records
            .coll(products::MODULE)
            .count_documents(known)
            .await?;
        if usize::try_from(n).unwrap_or(0) < list.len() {
            return Err(bad_field("products", "Choose existing products."));
        }
        d.products = list;
    }
    Ok((values, d))
}

pub async fn save(
    records: &Records,
    org: &str,
    id: Option<&str>,
    input: &Input,
    actor: &Actor,
) -> ApiResult<Stored> {
    let before = match id {
        Some(id) => Some(tx::read(records, org, MODULE, id, MISSING).await?),
        None => None,
    };
    if let Some(b) = &before {
        same_version(b, input.version)?;
    }
    let (mut values, d) = read(records, org, input, before.as_ref()).await?;
    let own = id.unwrap_or_default();
    free_slug(records, org, MODULE, own, &mut values, "name").await?;
    in_tx!(records, org, actor, |tx| {
        match &before {
            Some(b) => tx.save(MODULE, b, &values, Some(&d), Save::Change).await,
            None => tx.create(MODULE, &values, Some(&d), true).await,
        }
    })
}

pub async fn delete(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<()> {
    in_tx!(records, org, actor, |tx| {
        let c = tx.live(MODULE, id, MISSING).await?;
        tx.delete(MODULE, &c).await
    })
}

/// Its products as staff see them: `{ id, name, image, price, status }`, at most `most`, and how many there are.
async fn list(
    records: &Records,
    org: &str,
    v: &Values,
    d: &Detail,
    most: i64,
) -> ApiResult<(Vec<Value>, u64)> {
    let mut filter = matching(records, org, v, &d.products).await?;
    filter.extend(doc! { "orgId": org, "deletedAt": Bson::Null });
    if s(v, "kind") == "rules" {
        // What is not on sale is not found, so staff are not shown drafts here either.
        filter.insert("values.status", "active");
    }
    let total = records
        .coll(products::MODULE)
        .count_documents(filter.clone())
        .await?;
    let mut found: Vec<Stored> = records
        .coll(products::MODULE)
        .find(filter)
        .sort(doc! { "values.sold": -1, "createdAt": -1 })
        .limit(most)
        .await?
        .try_collect::<Vec<_>>()
        .await?
        .into_iter()
        .map(Stored::new)
        .collect();
    found.sort_by_key(|p| d.products.iter().position(|x| x == p.id()));
    let shown = found
        .iter()
        .map(|p| {
            let v = p.values();
            json!({
                "id": p.id(), "name": v["name"], "price": v["price"], "status": v["status"],
                "image": v["images"][0]["id"],
            })
        })
        .collect();
    Ok((shown, total))
}

/// A collection as its page shows it.
pub async fn view(records: &Records, org: &str, c: &Stored) -> ApiResult<Value> {
    let d: Detail = c.detail()?;
    let most = i64::try_from(MAX_PRODUCTS).unwrap_or(200);
    let (products, total) = list(records, org, c.values(), &d, most).await?;
    let mut record = [c.view.clone()];
    records
        .with_refs(org, records.module(MODULE)?, &mut record)
        .await?;
    Ok(json!({ "record": record[0].json(), "products": products, "total": total }))
}

/// What rules would find, before they are saved: the first twelve products and how many there are.
pub async fn preview(records: &Records, org: &str, input: &Input) -> ApiResult<Value> {
    let mut input = input.clone();
    // A preview does not need a name yet.
    input.values.insert("name".into(), json!("-"));
    let (values, d) = read(records, org, &input, None).await?;
    let (products, total) = list(records, org, &values, &d, 12).await?;
    Ok(json!({ "products": products, "total": total }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_its_days() {
        let on = |v: Value| is_on(v.as_object().unwrap(), "2026-03-10");
        assert!(on(json!({ "active": true })));
        assert!(on(
            json!({ "active": true, "from": "2026-03-10", "until": "2026-03-10" })
        ));
        assert!(!on(json!({ "active": false })));
        assert!(!on(json!({ "active": true, "from": "2026-03-11" })));
        assert!(!on(json!({ "active": true, "until": "2026-03-09" })));
    }
}
