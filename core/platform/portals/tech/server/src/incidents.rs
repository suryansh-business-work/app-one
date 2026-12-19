//! Incidents and planned work. An incident has a timeline (`tech_incident_updates`): each update says where it stands
//! and moves the incident's status with it; an incident marked "On the status page" shows them to visitors. Planned
//! work starts and completes by itself at its own times.

use crate::clock::{format, now_ms, parse, text};
use crate::monitors::{SYSTEM, check_services, whole};
use crate::routes::{every, field_error, live_record, set};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::records::{RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

pub const INCIDENTS: &str = "incidents";
pub const MAINTENANCE: &str = "maintenance";
const UPDATES: &str = "tech_incident_updates";
pub const STEPS: [&str; 4] = ["investigating", "identified", "monitoring", "resolved"];
const MESSAGE_MAX: usize = 2000;

fn updates(records: &Records) -> Collection<Document> {
    records.db.collection(UPDATES)
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    let keys = doc! { "orgId": 1, "incidentId": 1, "at": -1 };
    db.collection::<Document>(UPDATES)
        .create_index(IndexModel::builder().keys(keys).build())
        .await?;
    Ok(())
}

/// What people post on a timeline.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub status: String,
    pub message: String,
}

impl Step {
    pub fn checked(&self) -> ApiResult<(&str, &str)> {
        if !STEPS.contains(&self.status.as_str()) {
            return Err(field_error("status", "Choose one of the listed steps."));
        }
        let message = self.message.trim();
        if message.is_empty() || message.chars().count() > MESSAGE_MAX {
            return Err(field_error(
                "message",
                format!("Say what is known, in at most {MESSAGE_MAX} characters."),
            ));
        }
        Ok((self.status.as_str(), message))
    }
}

/// Adds a line to the timeline without changing the incident.
pub async fn note(
    records: &Records,
    org: &str,
    incident: &str,
    status: &str,
    message: &str,
    by: &str,
) -> ApiResult<()> {
    updates(records)
        .insert_one(doc! {
            "_id": portal_engine::seal::token(12), "orgId": org, "incidentId": incident, "status": status,
            "message": message, "by": by, "at": DateTime::now(),
        })
        .await?;
    Ok(())
}

/// Moves the incident to a step and says so on its timeline. Resolving notes the time, reopening clears it.
pub async fn update(
    records: &Records,
    org: &str,
    incident: &RecordView,
    status: &str,
    message: &str,
    by: &str,
) -> ApiResult<RecordView> {
    let mut changes = Map::new();
    changes.insert("status".into(), json!(status));
    if status != "resolved" {
        changes.insert("resolvedAt".into(), Value::Null);
    } else if text(&incident.values, "resolvedAt").is_none() {
        changes.insert("resolvedAt".into(), json!(format(now_ms())));
    }
    let saved = set(records, org, INCIDENTS, incident, changes, by).await?;
    note(records, org, &incident.id, status, message, by).await?;
    Ok(saved)
}

pub async fn post(
    records: &Records,
    org: &str,
    id: &str,
    step: &Step,
    by: &str,
) -> ApiResult<Value> {
    let (status, message) = step.checked()?;
    let incident = live_record(records, org, INCIDENTS, id, "Incident not found").await?;
    let saved = update(records, org, &incident, status, message, by).await?;
    Ok(json!({ "incident": saved, "updates": timeline(records, org, id).await? }))
}

/// Corrects the words of an update.
pub async fn reword(
    records: &Records,
    org: &str,
    id: &str,
    update: &str,
    message: &str,
) -> ApiResult<Value> {
    let step = Step {
        status: STEPS[0].into(),
        message: message.into(),
    };
    let (_, message) = step.checked()?;
    let which = doc! { "_id": update, "orgId": org, "incidentId": id };
    let change = doc! { "$set": { "message": message, "editedAt": DateTime::now() } };
    let hit = updates(records).update_one(which, change).await?;
    if hit.matched_count == 0 {
        return Err(ApiError::not_found("That update no longer exists."));
    }
    Ok(json!({ "updates": timeline(records, org, id).await? }))
}

pub async fn remove(records: &Records, org: &str, id: &str, update: &str) -> ApiResult<Value> {
    let which = doc! { "_id": update, "orgId": org, "incidentId": id };
    if updates(records).delete_one(which).await?.deleted_count == 0 {
        return Err(ApiError::not_found("That update no longer exists."));
    }
    Ok(json!({ "updates": timeline(records, org, id).await? }))
}

fn shown(d: &Document) -> Value {
    json!({
        "id": d.get_str("_id").unwrap_or_default(),
        "status": d.get_str("status").unwrap_or_default(),
        "message": d.get_str("message").unwrap_or_default(),
        "by": d.get_str("by").unwrap_or_default(),
        "at": format(whole(d, "at")),
        "edited": d.contains_key("editedAt"),
    })
}

/// The updates of one incident, newest first.
pub async fn timeline(records: &Records, org: &str, id: &str) -> ApiResult<Vec<Value>> {
    Ok(timelines(records, org, &[id.to_owned()])
        .await?
        .remove(id)
        .unwrap_or_default())
}

/// The updates of several incidents by incident, each newest first.
pub async fn timelines(
    records: &Records,
    org: &str,
    ids: &[String],
) -> ApiResult<HashMap<String, Vec<Value>>> {
    let mut rows = updates(records)
        .find(doc! { "orgId": org, "incidentId": { "$in": ids } })
        .sort(doc! { "at": -1 })
        .await?;
    let mut by: HashMap<String, Vec<Value>> = HashMap::new();
    while let Some(d) = rows.try_next().await? {
        let of = d.get_str("incidentId").unwrap_or_default().to_owned();
        by.entry(of).or_default().push(shown(&d));
    }
    Ok(by)
}

/// Incidents and planned work written with the plain form: services that exist, times in order, and the moment an
/// incident was resolved when nobody typed it.
pub async fn before_write(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    if !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    check_services(records, draft).await?;
    if draft.module == MAINTENANCE {
        let (from, to) = (parse(draft.text("startsAt")), parse(draft.text("endsAt")));
        if from.zip(to).is_some_and(|(from, to)| to <= from) {
            return Err(field_error("endsAt", "It ends after it starts."));
        }
    } else if draft.text("status") == "resolved" && draft.text("resolvedAt").is_empty() {
        draft
            .values
            .insert("resolvedAt".into(), json!(format(now_ms())));
    }
    Ok(())
}

fn at(r: &RecordView, key: &str) -> i64 {
    text(&r.values, key)
        .as_deref()
        .and_then(parse)
        .unwrap_or_default()
}

/// Where planned work stands at `now`: its own times decide, a cancelled or completed one stays as it is.
fn stands(status: &str, starts: i64, ends: i64, now: i64) -> &str {
    match status {
        "scheduled" | "in-progress" if now >= ends => "completed",
        "scheduled" if now >= starts => "in-progress",
        other => other,
    }
}

pub fn maintenance_status(w: &RecordView, now: i64) -> String {
    let status = text(&w.values, "status").unwrap_or_default();
    stands(&status, at(w, "startsAt"), at(w, "endsAt"), now).to_owned()
}

/// The planned work going on now.
pub async fn under_way(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    let now = now_ms();
    let mut all = every(records, org, MAINTENANCE).await?;
    all.retain(|w| maintenance_status(w, now) == "in-progress");
    Ok(all)
}

/// Moves planned work along in every active organization.
pub async fn keep_time(records: &Records) -> Result<(), String> {
    for org in portal_engine::schedule::orgs(records).await? {
        let all = every(records, &org, MAINTENANCE)
            .await
            .map_err(|e| e.message)?;
        for w in &all {
            let next = maintenance_status(w, now_ms());
            if text(&w.values, "status").as_deref() == Some(next.as_str()) {
                continue;
            }
            let mut changes = Map::new();
            changes.insert("status".into(), json!(next));
            if let Err(e) = set(records, &org, MAINTENANCE, w, changes, SYSTEM).await {
                tracing::warn!(org, window = %w.id, error = %e.message, "planned work did not move along");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::stands;

    #[test]
    fn planned_work_follows_the_clock() {
        assert_eq!(stands("scheduled", 10, 20, 5), "scheduled");
        assert_eq!(stands("scheduled", 10, 20, 10), "in-progress");
        assert_eq!(stands("scheduled", 10, 20, 30), "completed");
        assert_eq!(stands("in-progress", 10, 20, 20), "completed");
        assert_eq!(stands("cancelled", 10, 20, 15), "cancelled");
    }
}
