//! Reviews of products: added by staff or over the API, shown only after someone looked at them. A product's rating
//! counts the reviews that are shown.

use crate::in_tx;
use crate::links;
use crate::products;
use crate::tx::{Save, Stored, Tx, checked};
use crate::util::{bad_field, clean, now_iso, opt, s};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};

pub const MODULE: &str = "reviews";
const MISSING: &str = "No such review.";

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Input {
    /// The product's record id.
    pub product: String,
    pub reviewer: String,
    pub email: String,
    /// 1 to 5.
    pub rating: i64,
    pub comment: String,
    /// Show it at once. Left out: it waits to be checked.
    pub show: bool,
}

/// Works out a product's rating from the reviews that are shown.
async fn rate(tx: &mut Tx<'_>, product: &str) -> ApiResult<()> {
    let Some(p) = tx.maybe(products::MODULE, product).await? else {
        return Ok(());
    };
    let shown = tx
        .all(
            MODULE,
            doc! { "values.product": product, "values.status": "published" },
        )
        .await?;
    let count = i64::try_from(shown.len()).unwrap_or(0);
    let stars: i64 = shown
        .iter()
        .filter_map(|r| s(r.values(), "rating").parse::<i64>().ok())
        .sum();
    let mut values = p.values().clone();
    // One decimal, kept as tenths until the end.
    let tenths = crate::money::mul_div(stars, 10, count);
    values.insert(
        "rating".into(),
        if count == 0 {
            Value::Null
        } else {
            crate::money::major(tenths * 10)
        },
    );
    values.insert("reviewCount".into(), json!(count));
    tx.save::<Value>(products::MODULE, &p, &values, None, Save::Figure)
        .await?;
    Ok(())
}

pub async fn add(records: &Records, org: &str, input: &Input, actor: &Actor) -> ApiResult<Stored> {
    let email = input.email.trim().to_lowercase();
    let mut v = Map::new();
    v.insert("reviewer".into(), json!(input.reviewer));
    v.insert("product".into(), json!(input.product));
    v.insert("rating".into(), json!(input.rating.to_string()));
    v.insert("comment".into(), json!(input.comment));
    v.insert("email".into(), json!(email));
    let status = if input.show { "published" } else { "pending" };
    v.insert("status".into(), json!(status));
    let mut v = checked(records, org, MODULE, &v)?;
    if opt(&v, "product").is_none() {
        return Err(bad_field("product", "Choose an existing product."));
    }
    links::check(records, org, MODULE, &mut v, None).await?;
    in_tx!(records, org, actor, |tx| {
        let mut v = v.clone();
        let bought = !email.is_empty()
            && !tx
                .all(
                    "orders",
                    doc! { "values.email": &email, "values.status": "delivered", "detail.lines.product": &input.product },
                )
                .await?
                .is_empty();
        v.insert("verified".into(), json!(bought));
        let saved = tx.create::<Value>(MODULE, &v, None, true).await?;
        rate(tx, &input.product).await?;
        Ok(saved)
    })
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Moderate {
    /// published (shown), hidden or pending.
    pub status: Option<String>,
    /// The shop's answer under the review; empty takes it away.
    pub reply: Option<String>,
}

/// Shows or hides a review and answers it.
pub async fn moderate(
    records: &Records,
    org: &str,
    id: &str,
    input: &Moderate,
    actor: &Actor,
) -> ApiResult<Stored> {
    if input.status.is_none() && input.reply.is_none() {
        return Err(ApiError::bad_request("Choose a status or write a reply."));
    }
    let reply = clean(input.reply.as_deref().unwrap_or_default(), 2000, "reply")?;
    in_tx!(records, org, actor, |tx| {
        let before = tx.live(MODULE, id, MISSING).await?;
        let mut v = before.values().clone();
        if let Some(status) = &input.status {
            v.insert("status".into(), json!(status));
        }
        if input.reply.is_some() {
            v.insert("reply".into(), json!(reply));
            let at = (!reply.is_empty()).then(now_iso);
            v.insert("repliedAt".into(), json!(at));
        }
        let saved = tx
            .save::<Value>(MODULE, &before, &v, None, Save::Change)
            .await?;
        rate(tx, s(before.values(), "product")).await?;
        Ok(saved)
    })
}

pub async fn delete(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<()> {
    in_tx!(records, org, actor, |tx| {
        let before = tx.live(MODULE, id, MISSING).await?;
        tx.delete(MODULE, &before).await?;
        rate(tx, s(before.values(), "product")).await
    })
}
