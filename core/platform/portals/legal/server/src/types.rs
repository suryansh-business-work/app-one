//! The archive by type: how many documents and policies there are of each kind, and which ones.

use crate::routes::viewer;
use crate::rules::text;
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

/// The records a type lists; its count is of all of them.
const LISTED: usize = 100;

/// One row for each type of document and each category of policy, the fullest first.
pub async fn count(records: &Records, org: &str) -> ApiResult<Value> {
    let mut rows: Vec<Value> = Vec::new();
    for (module, number) in [("documents", "documentNo"), ("policies", "policyNo")] {
        let categories = records.choices(org, module, "category");
        let mut types: BTreeMap<String, Vec<RecordView>> = BTreeMap::new();
        for r in records.all(org, module, &Map::new()).await? {
            let category = text(&r.values, "category").unwrap_or_default();
            let label = categories.iter().find(|(v, _)| *v == category);
            let label = label.map_or(category, |(_, l)| l.clone());
            let kind = text(&r.values, "documentType").unwrap_or(label);
            types.entry(kind).or_default().push(r);
        }
        for (kind, all) in types {
            // Signed, or published.
            let done = |r: &&RecordView| {
                let is = |k: &str, v: &str| text(&r.values, k).as_deref() == Some(v);
                is("signingStatus", "signed") || is("status", "published")
            };
            let item = |r: &RecordView| json!({ "id": r.id, "title": text(&r.values, "title"), "number": text(&r.values, number) });
            rows.push(json!({
                "module": module, "type": kind, "count": all.len(), "done": all.iter().filter(done).count(),
                "items": all.iter().take(LISTED).map(item).collect::<Vec<_>>(),
            }));
        }
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r["count"].as_u64()));
    Ok(json!({ "types": rows }))
}

pub async fn show(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    Ok(Json(count(&state.records, &org).await?))
}
