//! CRM data catalogues: AI call prompts (static content), the services offered catalogue and managed option lists.
//! Duncit's CRM › AI Call Prompts and CRM › Data (Services Offered, the generic part of Venues › Amenities and Event
//! Suitability), ported.

pub mod call_prompts;
mod mcp;
pub mod options;
mod routes;
pub mod services;
pub mod table;
#[cfg(test)]
mod tests;

use axum::Router;
use axum::http::StatusCode;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::mcp::McpTool;
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

/// The signed-in routes under `/api/o/{org}/crm/call-prompts…`, `/services-offered…` and `/option-lists…`.
pub fn router() -> Router<AppState> {
    routes::router()
}

pub fn mcp_tools() -> Vec<McpTool> {
    mcp::tools()
}

/// Field problems, answered 422 with `fields` (the first one as the message).
pub fn invalid(fields: BTreeMap<String, String>) -> ApiError {
    let first = fields
        .values()
        .next()
        .cloned()
        .unwrap_or_else(|| "Check the highlighted fields.".into());
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message: first,
        extra: Some(("fields", json!(fields))),
    }
}

pub fn invalid_one(field: &str, message: impl Into<String>) -> ApiError {
    let mut f = BTreeMap::new();
    f.insert(field.to_owned(), message.into());
    invalid(f)
}

/// 409 with a sentence (Duncit's CONFLICT), not a stale version.
pub fn clash(message: &str) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

/// "Sound & Lighting!" becomes "sound-lighting": the key duplicates are checked by. Letters and digits of any
/// script are kept (Duncit kept only a-z and 0-9, which dropped titles written in Hindi).
pub fn slugify(title: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in title.trim().to_lowercase().chars() {
        if c.is_alphanumeric() {
            if dash && !out.is_empty() {
                out.push('-');
            }
            dash = false;
            out.push(c);
        } else {
            dash = true;
        }
    }
    out
}

/// The organization's lead types (`leads.leadType` options, hidden ones included), value and label, in their order.
pub fn lead_types(records: &Records, org: &str) -> Vec<(String, String)> {
    records.choices(org, "leads", "leadType")
}

/// The name of a lead type, or the value itself when the organization does not have it.
pub fn type_label(records: &Records, org: &str, value: &str) -> String {
    lead_types(records, org)
        .into_iter()
        .find(|(v, _)| v == value)
        .map_or_else(|| value.to_owned(), |(_, l)| l)
}

/// The lead type of a lead that names none: "business" while the organization offers it, else its first type.
pub fn default_lead_type(records: &Records, org: &str) -> String {
    let offered = records.offered(org, "leads", "leadType");
    offered
        .iter()
        .find(|(v, _)| v == "business")
        .or(offered.first())
        .map_or_else(|| "business".to_owned(), |(v, _)| v.clone())
}

pub fn s(values: &Map<String, Value>, key: &str) -> String {
    values
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

pub fn flag(values: &Map<String, Value>, key: &str, default: bool) -> bool {
    values.get(key).and_then(Value::as_bool).unwrap_or(default)
}

pub fn int(values: &Map<String, Value>, key: &str) -> i64 {
    values
        .get(key)
        .and_then(Value::as_f64)
        .map_or(0, |n| n as i64)
}

/// A live record of `module`, or 404 with `missing`.
pub async fn live(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    missing: &str,
) -> ApiResult<RecordView> {
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(missing))
}

/// Saves `values` over `current` (whose version is checked), answering the saved record.
pub async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    values: Map<String, Value>,
    by: &str,
    missing: &str,
) -> ApiResult<RecordView> {
    match records
        .update(
            org,
            module,
            &current.id,
            &values,
            current.version,
            &Actor::person(by),
        )
        .await?
    {
        Outcome::Done(r) => Ok(r),
        Outcome::NotFound => Err(ApiError::not_found(missing)),
        Outcome::Conflict(r) => Err(ApiError::conflict(r.json())),
    }
}

/// Soft-deletes a record (restorable from the engine's API).
pub async fn remove(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    by: &str,
    missing: &str,
) -> ApiResult<()> {
    match records
        .set_deleted(org, module, id, true, None, &Actor::person(by))
        .await?
    {
        Outcome::Done(_) => Ok(()),
        Outcome::NotFound => Err(ApiError::not_found(missing)),
        Outcome::Conflict(r) => Err(ApiError::conflict(r.json())),
    }
}
