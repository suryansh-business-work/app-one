//! What a portal's own pages do with one record for the person who asked: read it, create one, save over it. Every
//! answer that is not a record is an error the person can read.

use crate::error::{ApiError, ApiResult};
use crate::records::{Actor, Outcome, RecordView, Records};
use axum::http::StatusCode;
use serde_json::{Map, Value};

/// A record that is not in the trash, or 404 with the module's own word ("Ticket not found").
pub async fn live(records: &Records, org: &str, module: &str, id: &str) -> ApiResult<RecordView> {
    let singular = &records.module(module)?.singular;
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(format!("{singular} not found")))
}

pub async fn create(
    records: &Records,
    org: &str,
    module: &str,
    values: Map<String, Value>,
    email: &str,
) -> ApiResult<RecordView> {
    let by = Actor::person(email);
    records.create(org, module, &values, None, &by).await
}

/// `current` with the values of `set` over its own. 409 when somebody changed it since it was read.
pub async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Map<String, Value>,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(set);
    let by = Actor::person(email);
    let saved = records
        .update(org, module, &current.id, &values, current.version, &by)
        .await?;
    match saved {
        Outcome::Done(view) => Ok(view),
        Outcome::Conflict(_) => Err(ApiError::new(
            StatusCode::CONFLICT,
            "This record was changed a moment ago. Reload it and try again.",
        )),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}
