//! "Request an integration": any member asks for a provider Integrations does not have yet. The request is a record
//! of the `requests` module, so the engine publishes `integrations.requests.created`; the super admin's Integration
//! requests page collects them from every organization and answers with `superadmin.integration-request.updated`
//! (`data: { id, status, response }`), which lands back on the record here. The two services share nothing else.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};

pub const MODULE: &str = "requests";
/// The super admin's answer to a request.
pub const ANSWER: &str = "superadmin.integration-request.updated";
const STATUSES: [&str; 5] = ["requested", "planned", "in-progress", "added", "declined"];

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct RequestBody {
    title: String,
    group: String,
    website: String,
    details: String,
}

/// Any member may ask; the record is written by this portal (members cannot edit requests).
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<RequestBody>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (user, _) = state.org(&headers, &org).await?;
    let group = if crate::providers::registry()
        .groups
        .iter()
        .any(|g| g.id == b.group)
    {
        b.group.clone()
    } else {
        "other".to_owned()
    };
    let mut values = Map::new();
    values.insert("title".into(), json!(b.title.trim()));
    values.insert("group".into(), json!(group));
    values.insert("website".into(), json!(b.website.trim()));
    values.insert("details".into(), json!(b.details.trim()));
    values.insert("status".into(), json!("requested"));
    values.insert("requestedBy".into(), json!(user.email));
    let view = state
        .records
        .create(&org, MODULE, &values, None, &Actor::person(&user.email))
        .await?;
    Ok((StatusCode::CREATED, Json(view.json())))
}

/// Copies the super admin's answer onto the request. Unknown or deleted requests are ignored; a request changed
/// meanwhile is retried by the queue.
pub async fn answer(records: &Records, ev: &Envelope) -> Result<(), String> {
    let id = ev.data["id"].as_str().unwrap_or_default();
    let status = ev.data["status"].as_str().unwrap_or_default();
    if id.is_empty() || !STATUSES.contains(&status) {
        return Err(format!("not an answer to a request: {}", ev.data));
    }
    let org = ev.org_id.as_str();
    let Some(current) = records
        .get(org, MODULE, id)
        .await
        .map_err(|e| e.message)?
        .filter(|r| r.deleted_at.is_none())
    else {
        return Ok(());
    };
    let mut values = current.values.clone();
    values.insert("status".into(), json!(status));
    if let Some(r) = ev.data.get("response").and_then(Value::as_str) {
        values.insert("response".into(), json!(r.trim()));
    }
    if values == current.values {
        return Ok(());
    }
    let actor = Actor {
        email: "superadmin@events".into(),
        hops: ev.hops + 1,
    };
    match records
        .update(org, MODULE, id, &values, current.version, &actor)
        .await
        .map_err(|e| e.message)?
    {
        Outcome::Conflict(_) => Err("the request changed meanwhile".into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    #[test]
    fn every_group_of_providers_can_be_asked_for() {
        let definition: Value = serde_json::from_str(crate::DEFINITION).unwrap();
        let options = definition["modules"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == super::MODULE)
            .and_then(|m| m["fields"].as_array())
            .and_then(|f| f.iter().find(|f| f["key"] == "group"))
            .map(|f| f["options"].clone())
            .unwrap();
        for g in &crate::providers::registry().groups {
            let known = options.as_array().unwrap().iter();
            assert!(known.into_iter().any(|o| o["value"] == g.id), "{}", g.id);
        }
    }
}
