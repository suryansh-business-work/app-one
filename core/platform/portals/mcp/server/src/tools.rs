//! The tools of every portal, as each portal tells them when it starts (`<portal>.mcp-tools.snapshot`).

use crate::store::{TOOLS, coll, iso};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::catalog::catalog;
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde_json::{Value, json};

pub fn routes() -> Router<AppState> {
    Router::new().route("/o/{org}/mcp/tools", get(list))
}

/// Keeps a portal's list. It is stored as text: a JSON Schema has keys like `$ref`.
pub async fn keep(records: &Records, ev: &Envelope) -> Result<(), String> {
    if catalog().app(&ev.source).is_none() || !ev.data["tools"].is_array() {
        return Ok(());
    }
    coll(&records.db, TOOLS)
        .update_one(
            doc! { "_id": &ev.source },
            doc! { "$set": { "tools": ev.data["tools"].to_string(), "at": DateTime::now() } },
        )
        .upsert(true)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// `{ common, portals }` for someone who may open `portals`: the tools every portal has once, then each portal's own.
pub async fn catalogue(records: &Records, portals: &[String]) -> ApiResult<Value> {
    let rows: Vec<Document> = coll(&records.db, TOOLS)
        .find(doc! { "_id": { "$in": portals } })
        .await?
        .try_collect()
        .await?;
    let mut common = Vec::new();
    let mut out = Vec::new();
    for app in &catalog().apps {
        let Some(row) = rows
            .iter()
            .find(|r| r.get_str("_id") == Ok(app.id.as_str()))
        else {
            continue;
        };
        let tools: Vec<Value> =
            serde_json::from_str(row.get_str("tools").unwrap_or_default()).unwrap_or_default();
        let (generic, own): (Vec<Value>, Vec<Value>) =
            tools.into_iter().partition(|t| t["generic"] == true);
        if common.is_empty() {
            common = generic;
        }
        out.push(json!({ "id": app.id, "name": app.name, "tools": own,
            "at": row.get_datetime("at").ok().map(|t| iso(*t)) }));
    }
    Ok(json!({ "common": common, "portals": out }))
}

async fn list(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (_, access) = state.org(&headers, &org).await?;
    Ok(Json(catalogue(&state.records, &access.portals).await?))
}
