//! Opening the file of one's own document. HR stores it; a short-lived grant, sealed with the key that only the two
//! portals hold, lets the person open exactly that file (HR's `GET /api/papers/{grant}` checks it again).

use crate::Employee;
use crate::rules::text;
use crate::store::Me;
use mongodb::bson::DateTime;
use portal_engine::config::portal_url;
use portal_engine::error::{ApiError, ApiResult};
use serde_json::json;

/// What a grant is sealed for; HR uses the same words.
pub const PLACE: &str = "hr.document-grant";
const WORKS_FOR_SECONDS: i64 = 300;

/// Where the file opens for the next minutes.
pub async fn link(me: &Me<'_>, ext: &Employee, id: &str) -> ApiResult<String> {
    let missing = || ApiError::not_found("This record has no file.");
    let d = me.own_record("documents", id, "No such record.").await?;
    text(&d.values, "fileLink").ok_or_else(missing)?;
    let there = d
        .source
        .as_deref()
        .and_then(|s| s.strip_prefix("hr.documents:"))
        .ok_or_else(missing)?;
    let until = DateTime::now().timestamp_millis() / 1000 + WORKS_FOR_SECONDS;
    let email = text(&d.values, "employee").unwrap_or_default();
    let grant = json!({ "org": me.org, "id": there, "email": email, "until": until });
    let sealed = ext
        .transit
        .seal_text(&grant.to_string(), PLACE)
        .map_err(|e| ApiError::internal(&e))?;
    Ok(format!("{}/api/papers/{sealed}", portal_url("hr")))
}
