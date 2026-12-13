//! The one lead-quality scoring model of an organization: the published version every lead is scored with, at most
//! one draft, and the archived versions before it. dashapp has one Leads section, so where Duncit keeps a model per
//! lead type there is a single model here (stored under the lead type `leads`). The first time it is read it starts
//! from the newest model the organization published for any one lead type before, or from the default.

use crate::quality::events::{self, NewEvent, Via};
use crate::quality::recalc;
use crate::quality::{self, Config, Issue, Mode};
use crate::store;
use axum::http::StatusCode;
use mongodb::Database;
use mongodb::bson::{self, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde_json::{Value, json};

/// The lead type the single model is kept under.
pub const ONE: &str = "leads";
pub const LIMIT_NOTE: usize = 300;

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn conflict(message: &str) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

/// The rules' issues as a refusal the form can map onto its fields (`issues`).
pub fn refuse_issues(issues: &[Issue]) -> ApiResult<()> {
    match issues.first() {
        Some(first) => Err(ApiError {
            status: StatusCode::UNPROCESSABLE_ENTITY,
            message: first.message.clone(),
            extra: Some(("issues", json!(issues))),
        }),
        None => Ok(()),
    }
}

async fn latest(db: &Database, org: &str, status: &str) -> ApiResult<Option<Document>> {
    Ok(store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": ONE, "status": status })
        .sort(doc! { "version": -1 })
        .await?)
}

/// The published model; version 1 is made the first time it is asked for.
pub async fn published(db: &Database, org: &str) -> ApiResult<Document> {
    if let Some(d) = latest(db, org, "published").await? {
        return Ok(d);
    }
    let exists = store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": ONE })
        .await?
        .is_some();
    if !exists {
        // Carry on from a model the organization already published for one lead type, newest first.
        let before = store::coll(db, store::QUALITY)
            .find_one(doc! { "org": org, "leadType": { "$ne": ONE }, "status": "published" })
            .sort(doc! { "publishedAt": -1 })
            .await?;
        let (config, note) = match &before {
            Some(d) => (
                store::config_of(d),
                format!(
                    "Carried over from the {} model, version {}",
                    d.get_str("leadType").unwrap_or_default(),
                    d.get_i64("version").unwrap_or(1)
                ),
            ),
            None => (
                quality::default_config(),
                "Default scoring model".to_owned(),
            ),
        };
        let now = bson::DateTime::now();
        let config = serde_json::to_value(config).map_err(|e| ApiError::internal(&e))?;
        // A racing seed is harmless: the unique version index keeps one.
        let _ = store::coll(db, store::QUALITY)
            .insert_one(doc! {
                "_id": uuid::Uuid::new_v4().simple().to_string(), "org": org, "leadType": ONE, "version": 1_i64,
                "status": "published", "config": store::to_bson(&config)?, "changeNote": note, "revision": 0_i64,
                "createdBy": "system", "updatedBy": "system", "publishedBy": "system", "publishedAt": now,
                "createdAt": now, "updatedAt": now,
            })
            .await;
    }
    // Seeds the default when the carry-over above lost a race; otherwise reads what is there.
    store::published(db, org, ONE).await
}

/// The published config and its version.
pub async fn current(db: &Database, org: &str) -> ApiResult<(Config, i64)> {
    let d = published(db, org).await?;
    Ok((store::config_of(&d), d.get_i64("version").unwrap_or(1)))
}

pub async fn draft(db: &Database, org: &str) -> ApiResult<Option<Document>> {
    store::draft(db, org, ONE).await
}

/// Every version, newest first (the latest 100).
pub async fn versions(db: &Database, org: &str) -> ApiResult<Vec<Document>> {
    store::versions(db, org, ONE).await
}

async fn by_version(db: &Database, org: &str, version: i64) -> ApiResult<Option<Document>> {
    Ok(store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": ONE, "version": version })
        .await?)
}

/// A model as the API shows it, with its weightage total and archived time.
pub fn view(d: &Document) -> Value {
    let mut v = store::model_view(d);
    let cfg = store::config_of(d);
    v["weightageTotal"] = json!(quality::weightage_total(&cfg.criteria));
    v["archivedAt"] = match d.get_datetime("archivedAt") {
        Ok(t) => json!(t.try_to_rfc3339_string().ok()),
        Err(_) => Value::Null,
    };
    v["updatedBy"] = store::to_json(d.get("updatedBy"));
    v
}

/// What the settings page reads: the published model, the draft, every version and the checks to pick from.
pub async fn settings(db: &Database, org: &str, can_manage: bool) -> ApiResult<Value> {
    let published = published(db, org).await?;
    let draft = draft(db, org).await?;
    let versions: Vec<Value> = versions(db, org).await?.iter().map(view).collect();
    Ok(json!({
        "published": view(&published),
        "draft": draft.as_ref().map(view),
        "versions": versions,
        "autoChecks": quality::AUTO_CHECKS,
        "thresholdChecks": quality::THRESHOLD_CHECKS,
        "limits": {
            "criteria": quality::LIMIT_CRITERIA, "subCriteria": quality::LIMIT_SUB, "bands": quality::LIMIT_BANDS,
            "name": quality::LIMIT_NAME, "guidance": quality::LIMIT_GUIDANCE, "note": LIMIT_NOTE,
        },
        "canManage": can_manage,
    }))
}

fn clean_note(note: &str) -> ApiResult<String> {
    let note = note.trim();
    if note.chars().count() > LIMIT_NOTE {
        return Err(ApiError {
            status: StatusCode::UNPROCESSABLE_ENTITY,
            message: format!("Keep the change note to {LIMIT_NOTE} characters."),
            extra: Some((
                "issues",
                json!([{ "path": "changeNote", "code": "NAME_TOO_LONG", "message": format!("Keep the change note to {LIMIT_NOTE} characters."), "amount": LIMIT_NOTE }]),
            )),
        });
    }
    Ok(note.to_owned())
}

fn is_duplicate(e: &mongodb::error::Error) -> bool {
    e.to_string().contains("E11000")
}

/// Writes `cfg` into the draft (making one from the next version number when there is none).
async fn write_draft(
    db: &Database,
    org: &str,
    cfg: &Config,
    revision: Option<i64>,
    note: &str,
    by: &str,
) -> ApiResult<Document> {
    let config = store::to_bson(&serde_json::to_value(cfg).map_err(|e| ApiError::internal(&e))?)?;
    let now = bson::DateTime::now();
    let coll = store::coll(db, store::QUALITY);
    if let Some(d) = draft(db, org).await? {
        let rev = d.get_i64("revision").unwrap_or(0);
        if revision.is_some_and(|r| r != rev) {
            return Err(conflict(
                "Someone else saved this draft after you opened it. Reload to see their changes.",
            ));
        }
        let id = d.get_str("_id").unwrap_or_default().to_owned();
        let done = coll
            .update_one(
                doc! { "_id": &id, "revision": rev },
                doc! { "$set": { "config": config, "changeNote": note, "revision": rev + 1, "updatedBy": by, "updatedAt": now } },
            )
            .await?;
        if done.matched_count == 0 {
            return Err(conflict(
                "Someone else saved this draft after you opened it. Reload to see their changes.",
            ));
        }
        return coll
            .find_one(doc! { "_id": &id })
            .await?
            .ok_or_else(|| ApiError::not_found("The draft is gone."));
    }
    published(db, org).await?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    let version = store::next_version(db, org, ONE).await?;
    let insert = coll
        .insert_one(doc! {
            "_id": &id, "org": org, "leadType": ONE, "version": version, "status": "draft", "config": config,
            "changeNote": note, "revision": 1_i64, "createdBy": by, "updatedBy": by, "createdAt": now, "updatedAt": now,
        })
        .await;
    match insert {
        Ok(_) => {}
        Err(e) if is_duplicate(&e) => {
            return Err(conflict(
                "Another draft was started at the same time. Reload and edit that one.",
            ));
        }
        Err(e) => return Err(e.into()),
    }
    coll.find_one(doc! { "_id": &id })
        .await?
        .ok_or_else(|| ApiError::not_found("The draft is gone."))
}

/// Saves the draft: the draft rules (it may be short of 100%, never over), a change note of at most 300 characters,
/// and a stale revision refused. Records a config-draft event.
pub async fn save_draft(
    db: &Database,
    org: &str,
    input: &Value,
    revision: Option<i64>,
    note: &str,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let cfg = quality::with_keys(quality::from_input(input));
    refuse_issues(&quality::validate(&cfg, Mode::Draft))?;
    let note = clean_note(note)?;
    let saved = write_draft(db, org, &cfg, revision, &note, by).await?;
    let version = saved.get_i64("version").ok();
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_DRAFT,
            via: via.as_str(),
            by: by.to_owned(),
            version,
            note,
            ..NewEvent::default()
        },
    )
    .await?;
    Ok(json!({ "draft": view(&saved) }))
}

/// Starts (or replaces) the draft with a copy of any version, noted "Started from version N".
pub async fn draft_from_version(
    db: &Database,
    org: &str,
    version: i64,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    published(db, org).await?;
    let from = by_version(db, org, version)
        .await?
        .ok_or_else(|| ApiError::not_found(format!("Version {version} does not exist.")))?;
    let cfg = store::config_of(&from);
    let note = format!("Started from version {version}");
    let saved = write_draft(db, org, &cfg, None, &note, by).await?;
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_DRAFT,
            via: via.as_str(),
            by: by.to_owned(),
            version: saved.get_i64("version").ok(),
            note: note.clone(),
            detail: json!({ "from": version }),
            ..NewEvent::default()
        },
    )
    .await?;
    Ok(json!({ "draft": view(&saved), "from": version }))
}

/// Deletes the draft; the published version stays in use. Records a config-discard event.
pub async fn discard(db: &Database, org: &str, by: &str, via: Via) -> ApiResult<Value> {
    let d = draft(db, org)
        .await?
        .ok_or_else(|| refuse("There is no draft to discard."))?;
    store::coll(db, store::QUALITY)
        .delete_one(doc! { "_id": d.get_str("_id").unwrap_or_default() })
        .await?;
    let version = d.get_i64("version").ok();
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_DISCARD,
            via: via.as_str(),
            by: by.to_owned(),
            version,
            note: d.get_str("changeNote").unwrap_or_default().to_owned(),
            ..NewEvent::default()
        },
    )
    .await?;
    Ok(json!({ "discarded": version }))
}

/// Publishes the draft: the publish rules (exactly 100%), the version before it archived, a config-publish event, and
/// a background job that rescores every lead (`recalculationJobId`, null when there is no lead).
pub async fn publish(
    records: &Records,
    org: &str,
    revision: Option<i64>,
    note: Option<&str>,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let db = &records.db;
    let d = draft(db, org)
        .await?
        .ok_or_else(|| refuse("There is no draft to publish. Save a draft first."))?;
    let rev = d.get_i64("revision").unwrap_or(0);
    if revision.is_some_and(|r| r != rev) {
        return Err(conflict(
            "The draft changed after you opened it. Reload to see the latest before publishing.",
        ));
    }
    let cfg = store::config_of(&d);
    refuse_issues(&quality::validate(&cfg, Mode::Publish))?;
    let note = match note.map(str::trim).filter(|n| !n.is_empty()) {
        Some(n) => clean_note(n)?,
        None => d.get_str("changeNote").unwrap_or_default().to_owned(),
    };
    let coll = store::coll(db, store::QUALITY);
    let now = bson::DateTime::now();
    let id = d.get_str("_id").unwrap_or_default().to_owned();
    let done = coll
        .update_one(
            doc! { "_id": &id, "revision": rev, "status": "draft" },
            doc! { "$set": { "status": "published", "changeNote": &note, "publishedBy": by, "publishedAt": now, "updatedBy": by, "updatedAt": now } },
        )
        .await?;
    if done.matched_count == 0 {
        return Err(conflict(
            "The draft changed after you opened it. Reload to see the latest before publishing.",
        ));
    }
    coll.update_many(
        doc! { "org": org, "leadType": ONE, "status": "published", "_id": { "$ne": &id } },
        doc! { "$set": { "status": "archived", "archivedAt": now } },
    )
    .await?;
    let version = d.get_i64("version").unwrap_or(1);
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_PUBLISH,
            via: via.as_str(),
            by: by.to_owned(),
            version: Some(version),
            note,
            ..NewEvent::default()
        },
    )
    .await?;
    let started = recalc::start(
        records,
        org,
        by,
        recalc::Params {
            trigger: "config-publish".into(),
            ..recalc::Params::default()
        },
        &format!("Rescore leads with scoring model version {version}"),
    )
    .await?;
    let published = coll.find_one(doc! { "_id": &id }).await?;
    Ok(json!({
        "published": published.as_ref().map(view),
        "recalculationJobId": started.job_id,
        "total": started.total,
        // Kept for older clients: how many leads are being scored again.
        "rescored": started.total,
    }))
}
