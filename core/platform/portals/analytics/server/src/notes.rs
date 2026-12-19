//! Notes on the charts: a day and what happened on it ("New prices", "Website was down"), so that a jump still has its
//! reason a year later. They are records (`chart-notes`), shown under every chart whose period has the day in it.

use crate::boards::text;
use crate::period::{PeriodQuery, Window, day_key};
use crate::routes::{scope, window_json};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};

pub const MODULE: &str = "chart-notes";
/// Under a chart; the rest is in the list of notes.
const MOST: i64 = 50;

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/analytics/notes", get(view))
}

/// The notes of a period's days, the newest first.
pub async fn between(
    records: &Records,
    org: &str,
    w: &Window,
) -> Result<Vec<Value>, mongodb::error::Error> {
    let (first, last) = (day_key(w.from, w.offset), day_key(w.to - 1, w.offset));
    let f = doc! { "orgId": org, "deletedAt": Bson::Null, "values.date": { "$gte": first, "$lte": last } };
    let rows: Vec<Document> = records
        .coll(MODULE)
        .find(f)
        .sort(doc! { "values.date": -1, "_id": 1 })
        .limit(MOST)
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(RecordView::from_doc)
        .map(|r| {
            json!({
                "id": r.id, "text": text(&r.values, "text"), "date": text(&r.values, "date"),
                "details": text(&r.values, "details"),
            })
        })
        .collect())
}

pub async fn list_of(records: &Records, org: &str, q: &PeriodQuery) -> ApiResult<Value> {
    let (w, _) = scope(&records.db, org, q).await?;
    Ok(json!({ "window": window_json(&w), "notes": between(records, org, &w).await? }))
}

async fn view(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    Ok(Json(list_of(&state.records, &org, &q).await?))
}
