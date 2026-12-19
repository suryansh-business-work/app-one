//! What happens after a click on a short link: the visit, a lead, a sign-up, an order. The destination's website reports
//! it with the click's own id (`dlc` in the address), through the script of the website campaigns or its own call. A
//! click from a browser that asked not to be followed has no journey.

use crate::api_public::client_ip;
use crate::common::{CLICKS, live, viewer};
use crate::util::{DAY_MS, instant, now_ms, percent, round2};
use crate::website::path_of;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::{Json, Router, routing::get, routing::post};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::mcp::{McpTool, ToolCall};
use portal_engine::ratelimit::Limit;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

pub const JOURNEYS: &str = "_link_journeys";
/// What may happen after a click, in the order of the funnel.
const STEPS: [&str; 4] = ["visit", "lead", "signup", "order"];
const LIMIT: Limit = Limit::per_minute(60, 12_000);
/// Days after a click in which something still belongs to it.
const DAYS: i64 = 30;
const MAX_PER_CLICK: u64 = 50;
/// Clicks shown one by one.
const SHOWN: usize = 100;

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/links/{id}/journeys", get(route))
}

pub fn public_router() -> Router<AppState> {
    Router::new().route("/p/{org}/journeys", post(happened))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Happened {
    /// The `dlc` of the address the visitor arrived on.
    click: String,
    /// visit, lead, signup or order.
    kind: String,
    page: String,
    /// The money of an order, in the organization's currency.
    value: Option<f64>,
}

async fn happened(
    State(st): State<AppState>,
    h: HeaderMap,
    Path(org): Path<String>,
    Json(i): Json<Happened>,
) -> ApiResult<Json<Value>> {
    let ip = client_ip(&h);
    st.limiter
        .check("marketing-journeys", ip.as_deref(), &org, LIMIT)?;
    let value = i.value.unwrap_or(0.0);
    if !STEPS.contains(&i.kind.as_str()) || !(0.0..=1e9).contains(&value) {
        return Err(ApiError::bad_request(
            "kind is visit, lead, signup or order; value is a number from 0",
        ));
    }
    let db = &st.records.db;
    let now = now_ms();
    let young = doc! { "_id": &i.click, "orgId": &org, "at": { "$gte": now - DAYS * DAY_MS } };
    let click = db.collection::<Document>(CLICKS).find_one(young).await?;
    let Some(click) = click.filter(|c| c.get_str("consent").is_err()) else {
        return Ok(Json(json!({ "kept": false })));
    };
    let coll = db.collection::<Document>(JOURNEYS);
    let earlier = doc! { "orgId": &org, "click": &i.click };
    if coll.count_documents(earlier).await? >= MAX_PER_CLICK {
        return Ok(Json(json!({ "kept": false })));
    }
    let money = if i.kind == "order" {
        Bson::Double(value)
    } else {
        Bson::Null
    };
    coll.insert_one(doc! {
        "orgId": &org, "link": click.get_str("link").unwrap_or_default(), "click": &i.click, "kind": &i.kind,
        "page": path_of(&i.page), "at": now, "value": money,
    })
    .await?;
    Ok(Json(json!({ "kept": true })))
}

/// The documents of a link since a moment, the newest first.
async fn read(
    records: &Records,
    coll: &str,
    org: &str,
    link: &str,
    since: i64,
) -> ApiResult<Vec<Document>> {
    Ok(records
        .db
        .collection::<Document>(coll)
        .find(doc! { "orgId": org, "link": link, "at": { "$gte": since } })
        .sort(doc! { "at": -1 })
        .limit(50_000)
        .await?
        .try_collect()
        .await?)
}

/// The funnel of a link over the last `days` (0: since ever) and its latest clicks with what came after each.
pub async fn of_link(records: &Records, org: &str, link: &str, days: i64) -> ApiResult<Value> {
    live(records, org, "links", link).await?;
    let since = if days > 0 {
        now_ms() - days * DAY_MS
    } else {
        0
    };
    let clicks = read(records, CLICKS, org, link, since).await?;
    let mut after: HashMap<&str, Vec<Value>> = HashMap::new();
    for c in &clicks {
        after.insert(c.get_str("_id").unwrap_or_default(), Vec::new());
    }
    let (mut reached, mut value) = ([0_i64; STEPS.len()], 0.0);
    for j in read(records, JOURNEYS, org, link, since)
        .await?
        .iter()
        .rev()
    {
        let t = |k: &str| j.get_str(k).unwrap_or_default();
        let Some(steps) = after.get_mut(t("click")) else {
            continue;
        };
        let first = !steps.iter().any(|s| s["kind"] == t("kind"));
        let at = STEPS.iter().position(|s| *s == t("kind"));
        if let Some(i) = at.filter(|_| first) {
            reached[i] += 1;
        }
        let money = j.get_f64("value").ok();
        value += money.unwrap_or(0.0);
        let when = instant(j.get_i64("at").unwrap_or(0));
        steps.push(json!({ "kind": t("kind"), "page": t("page"), "value": money, "at": when }));
    }
    let total = i64::try_from(clicks.len()).unwrap_or(0);
    let rows: Vec<Value> = clicks
        .iter()
        .take(SHOWN)
        .map(|c| {
            let t = |k: &str| c.get_str(k).ok();
            let id = t("_id").unwrap_or_default();
            json!({
                "id": id, "at": instant(c.get_i64("at").unwrap_or(0)), "platform": t("platform"), "device": t("device"),
                "browser": t("browser"), "country": t("country"), "city": t("city"), "private": t("consent").is_some(),
                "steps": after.get(id),
            })
        })
        .collect();
    let funnel: Vec<Value> = STEPS
        .iter()
        .zip(reached)
        .map(|(s, n)| json!({ "kind": s, "clicks": n, "share": percent(n, total) }))
        .collect();
    Ok(json!({ "clicks": total, "funnel": funnel, "value": round2(value), "rows": rows }))
}

#[derive(Deserialize)]
struct Days {
    days: Option<i64>,
}

async fn route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<Days>,
) -> ApiResult<Json<Value>> {
    viewer(&st, &h, &org).await?;
    let days = q.days.unwrap_or(0).clamp(0, 3650);
    Ok(Json(of_link(&st.records, &org, &id, days).await?))
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct Args {
    /// The id of a `links` record.
    link_id: String,
    /// Only the last days; since ever when left out.
    #[serde(default)]
    days: Option<i64>,
}

pub fn tools() -> Vec<McpTool> {
    vec![McpTool::read(
        "get_link_journeys",
        "What people did after they clicked a short link: how many visited, became a lead, signed up or ordered, the money, and the latest clicks one by one.",
        |c: ToolCall, a: Args| async move {
            let days = a.days.unwrap_or(0).clamp(0, 3650);
            of_link(&c.state.records, &c.org, &a.link_id, days).await
        },
    )]
}
