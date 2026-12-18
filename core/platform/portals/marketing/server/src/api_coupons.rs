//! Coupons: checking a coupon before it is saved, quoting and redeeming a code against an order, and a coupon's usage.

use crate::common::{REDEMPTIONS, fields, live, refuse, save, viewer};
use crate::coupons::{self, Order, Quote};
use crate::util::{day_key, instant, int, now_ms, round2};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::{Json, Router, routing::get, routing::post};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashSet;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/coupons/check", post(check))
        .route("/o/{org}/coupons/quote", post(quote))
        .route("/o/{org}/coupons/redeem", post(redeem))
        .route("/o/{org}/coupons/{id}/usage", get(usage))
}

async fn check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(values): Json<Map<String, Value>>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let problems = coupons::check(&values);
    if !problems.is_empty() {
        return Err(fields(&problems));
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OrderInput {
    code: String,
    amount: f64,
    #[serde(default)]
    email: String,
    #[serde(default)]
    reference: String,
    /// Minutes east of UTC for "today" (default India).
    utc_offset_minutes: Option<i64>,
}

async fn coupon_by_code(records: &Records, org: &str, code: &str) -> ApiResult<Option<RecordView>> {
    let mut m = Map::new();
    m.insert("code".into(), json!(coupons::normalize_code(code)));
    Ok(records.all(org, "coupons", &m).await?.into_iter().next())
}

async fn used_by(records: &Records, org: &str, coupon: &str, email: &str) -> ApiResult<i64> {
    if email.trim().is_empty() {
        return Ok(0);
    }
    let n = records
        .db
        .collection::<Document>(REDEMPTIONS)
        .count_documents(
            doc! { "orgId": org, "coupon": coupon, "email": email.trim().to_lowercase() },
        )
        .await?;
    Ok(i64::try_from(n).unwrap_or(i64::MAX))
}

async fn evaluate(
    records: &Records,
    org: &str,
    input: &OrderInput,
) -> ApiResult<(Option<RecordView>, Result<Quote, String>)> {
    if !input.amount.is_finite() || input.amount < 0.0 {
        return Err(refuse("Enter the order amount."));
    }
    let coupon = coupon_by_code(records, org, &input.code).await?;
    let used = match &coupon {
        Some(c) => used_by(records, org, &c.id, &input.email).await?,
        None => 0,
    };
    let today = day_key(now_ms(), input.utc_offset_minutes.unwrap_or(330));
    let currency = records.currency(org);
    let order = Order {
        amount: input.amount,
        today: &today,
        used_by_person: used,
        currency: &currency,
    };
    let result = coupons::evaluate(coupon.as_ref().map(|c| &c.values), &order);
    Ok((coupon, result))
}

/// What a code takes off an order, without using it.
async fn quote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<OrderInput>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let (_, result) = evaluate(&state.records, &org, &input).await?;
    Ok(Json(json!(result.map_err(refuse)?)))
}

/// Uses a code on an order: the redemption is stored and the coupon's use count goes up.
async fn redeem(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<OrderInput>,
) -> ApiResult<Json<Value>> {
    let who = viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let (coupon, result) = evaluate(records, &org, &input).await?;
    let q = result.map_err(refuse)?;
    let Some(c) = coupon else {
        return Err(refuse("Invalid or inactive coupon code"));
    };
    let mut set = Map::new();
    set.insert(
        "usedCount".into(),
        json!(int(&c.values, "usedCount").unwrap_or(0) + 1),
    );
    // The version check makes two redemptions at once take turns, so a usage cap is never passed.
    save(records, &org, "coupons", &c, set, &who.email).await?;
    let email = input.email.trim().to_lowercase();
    records
        .db
        .collection::<Document>(REDEMPTIONS)
        .insert_one(doc! {
            "orgId": &org, "coupon": &c.id, "code": &q.code, "email": &email, "reference": input.reference.trim(),
            "original": q.original, "discount": q.discount, "total": q.total, "at": now_ms(), "by": &who.email,
        })
        .await?;
    Ok(Json(json!({ "redeemed": true, "quote": q })))
}

/// How a coupon was used: redemptions, distinct people and the discount given.
async fn usage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let c = live(&state.records, &org, "coupons", &id).await?;
    let docs: Vec<Document> = state
        .records
        .db
        .collection::<Document>(REDEMPTIONS)
        .find(doc! { "orgId": &org, "coupon": &id })
        .sort(doc! { "at": -1 })
        .limit(5000)
        .await?
        .try_collect()
        .await?;
    let people: HashSet<&str> = docs
        .iter()
        .filter_map(|d| d.get_str("email").ok())
        .filter(|e| !e.is_empty())
        .collect();
    let given = round2(
        docs.iter()
            .map(|d| d.get_f64("discount").unwrap_or(0.0))
            .sum(),
    );
    let used = int(&c.values, "usedCount").unwrap_or(0);
    let max = int(&c.values, "maxUses");
    let rows: Vec<Value> = docs
        .iter()
        .take(200)
        .map(|d| {
            json!({
                "at": instant(d.get_i64("at").unwrap_or(0)), "email": d.get_str("email").unwrap_or_default(),
                "reference": d.get_str("reference").unwrap_or_default(), "original": d.get_f64("original").unwrap_or(0.0),
                "discount": d.get_f64("discount").unwrap_or(0.0), "total": d.get_f64("total").unwrap_or(0.0),
            })
        })
        .collect();
    Ok(Json(json!({
        "redeemed": used, "maxUses": max, "left": max.map(|m| (m - used).max(0)),
        "members": people.len(), "discountGiven": given, "redemptions": rows,
    })))
}
