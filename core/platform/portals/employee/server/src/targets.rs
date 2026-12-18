//! Reporting on targets.

use crate::rules::{self, TargetInput};
use crate::store::{Me, changed_under_you, clash, status_is};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::RecordView;
use serde_json::{Value, json};

/// Sends or corrects the report; until HR reviews it, the person may send it again.
pub async fn submit(me: &Me<'_>, id: &str, input: &TargetInput) -> ApiResult<RecordView> {
    let t = me.own_record("targets", id, "Target not found").await?;
    if !status_is(&t, "assigned") && !status_is(&t, "submitted") {
        return Err(clash("This target is no longer open for a report"));
    }
    let mut set = rules::check_target(input).map_err(ApiError::invalid)?;
    if input.version.is_some_and(|v| v != t.version) {
        return Err(changed_under_you());
    }
    let before = t
        .values
        .get("submissions")
        .and_then(Value::as_i64)
        .unwrap_or(i64::from(status_is(&t, "submitted")));
    set.insert("status".into(), json!("submitted"));
    set.insert("submittedAt".into(), json!(rules::now_rfc3339()));
    set.insert("submissions".into(), json!(before + 1));
    me.save("targets", &t, set).await
}
