//! The lead-quality scoring models of an organization: the shared one every lead type is scored with (stored under
//! `leads`), and the own model of each lead type that needs one (stored under `own:<type>`). A model is a published
//! version, at most one draft, and the archived versions before it. A type gets its own model with its first publish
//! and can go back to the shared one. The first time the shared model is read it starts from the newest model the
//! organization published for any one lead type before own models existed, or from the default.
//!
//! `scope` is which model is meant: None for the shared one, Some(lead type) for a type's own.

use crate::quality::events::{self, NewEvent, Via};
use crate::quality::recalc;
use crate::quality::{self, Config, Issue, Mode};
use crate::store;
use axum::http::StatusCode;
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{self, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// The key the shared model is kept under.
pub const ONE: &str = "leads";
const OWN: &str = "own:";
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

/// The key a model is kept under.
pub fn key(scope: Option<&str>) -> String {
    scope.map_or_else(|| ONE.to_owned(), |t| format!("{OWN}{t}"))
}

async fn latest(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    status: &str,
) -> ApiResult<Option<Document>> {
    Ok(store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": key(scope), "status": status })
        .sort(doc! { "version": -1 })
        .await?)
}

/// A model leads are scored with: its rules, its version and the key it is kept under.
#[derive(Debug, Clone)]
pub struct Model {
    pub config: Config,
    pub version: i64,
    pub key: String,
}

impl Model {
    fn of(d: &Document) -> Self {
        Self {
            config: store::config_of(d),
            version: d.get_i64("version").unwrap_or(1),
            key: d.get_str("leadType").unwrap_or(ONE).to_owned(),
        }
    }
}

/// Every published model of the organization.
#[derive(Debug, Clone)]
pub struct Models {
    pub shared: Model,
    pub own: BTreeMap<String, Model>,
}

impl Models {
    pub async fn load(db: &Database, org: &str) -> ApiResult<Self> {
        let docs: Vec<Document> = store::coll(db, store::QUALITY)
            .find(doc! { "org": org, "leadType": { "$regex": format!("^{OWN}") }, "status": "published" })
            .sort(doc! { "version": 1 })
            .await?
            .try_collect()
            .await?;
        Ok(Self {
            shared: Model::of(&published(db, org).await?),
            own: docs
                .iter()
                .map(Model::of)
                .filter_map(|m| Some((m.key.strip_prefix(OWN)?.to_owned(), m)))
                .collect(),
        })
    }

    /// The model a lead of this type is scored with.
    pub fn of(&self, lead_type: &str) -> &Model {
        self.own.get(lead_type).unwrap_or(&self.shared)
    }

    /// Whether leads of `lead_type` are scored with the model `scope` names.
    pub fn covers(&self, scope: Option<&str>, lead_type: &str) -> bool {
        match scope {
            Some(t) => t == lead_type,
            None => !self.own.contains_key(lead_type),
        }
    }
}

/// The published model a lead of this type is scored with.
pub async fn current(db: &Database, org: &str, lead_type: &str) -> ApiResult<Model> {
    if let Some(d) = latest(db, org, Some(lead_type), "published").await? {
        return Ok(Model::of(&d));
    }
    Ok(Model::of(&published(db, org).await?))
}

/// The published shared model; version 1 is made the first time it is asked for.
pub async fn published(db: &Database, org: &str) -> ApiResult<Document> {
    if let Some(d) = latest(db, org, None, "published").await? {
        return Ok(d);
    }
    let exists = store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": ONE })
        .await?
        .is_some();
    if !exists {
        // Carry on from a model the organization already published for one lead type, newest first.
        let before = store::coll(db, store::QUALITY)
            .find_one(doc! { "org": org, "leadType": { "$ne": ONE, "$not": { "$regex": format!("^{OWN}") } }, "status": "published" })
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

pub async fn draft(db: &Database, org: &str, scope: Option<&str>) -> ApiResult<Option<Document>> {
    latest(db, org, scope, "draft").await
}

/// Every version of one model, newest first (the latest 100).
pub async fn versions(db: &Database, org: &str, scope: Option<&str>) -> ApiResult<Vec<Document>> {
    store::versions(db, org, &key(scope)).await
}

/// The model a request names: empty, `model` or `leads` for the shared one, else a lead type's own (404 when the
/// organization has no such type).
pub async fn scope_of(
    records: &Records,
    org: &str,
    kind: Option<&str>,
) -> ApiResult<Option<String>> {
    let kind = kind.map(str::trim).unwrap_or_default();
    if matches!(kind, "" | "model" | ONE) {
        return Ok(None);
    }
    let known = crate::data::lead_types(records, org)
        .iter()
        .any(|(v, _)| v == kind)
        // A type the organization removed since still scores the leads that have it.
        || latest(&records.db, org, Some(kind), "published")
            .await?
            .is_some();
    if known {
        Ok(Some(kind.to_owned()))
    } else {
        Err(ApiError::not_found("No such lead type."))
    }
}

async fn by_version(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    version: i64,
) -> ApiResult<Option<Document>> {
    Ok(store::coll(db, store::QUALITY)
        .find_one(doc! { "org": org, "leadType": key(scope), "version": version })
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

/// What the settings page reads: the published model (the shared one for a lead type without its own, `own: false`),
/// the draft, every version, the checks to pick from, and which lead types have their own model.
pub async fn settings(
    records: &Records,
    org: &str,
    scope: Option<&str>,
    can_manage: bool,
) -> ApiResult<Value> {
    let db = &records.db;
    let models = Models::load(db, org).await?;
    let own = match scope {
        Some(_) => latest(db, org, scope, "published").await?,
        None => None,
    };
    let is_own = scope.is_none() || own.is_some();
    let published = match own {
        Some(d) => d,
        None => published(db, org).await?,
    };
    let draft = draft(db, org, scope).await?;
    let versions: Vec<Value> = versions(db, org, scope).await?.iter().map(view).collect();
    let mut types = crate::data::lead_types(records, org);
    for t in models.own.keys() {
        if !types.iter().any(|(v, _)| v == t) {
            types.push((t.clone(), t.clone()));
        }
    }
    Ok(json!({
        "leadType": scope,
        "own": is_own,
        "leadTypes": types.iter().map(|(v, l)| json!({ "value": v, "label": l, "own": models.own.contains_key(v) })).collect::<Vec<_>>(),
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
    scope: Option<&str>,
    cfg: &Config,
    revision: Option<i64>,
    note: &str,
    by: &str,
) -> ApiResult<Document> {
    let config = store::to_bson(&serde_json::to_value(cfg).map_err(|e| ApiError::internal(&e))?)?;
    let now = bson::DateTime::now();
    let coll = store::coll(db, store::QUALITY);
    if let Some(d) = draft(db, org, scope).await? {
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
    let version = store::next_version(db, org, &key(scope)).await?;
    let insert = coll
        .insert_one(doc! {
            "_id": &id, "org": org, "leadType": key(scope), "version": version, "status": "draft", "config": config,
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
#[allow(clippy::too_many_arguments)]
pub async fn save_draft(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    input: &Value,
    revision: Option<i64>,
    note: &str,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let cfg = quality::with_keys(quality::from_input(input));
    refuse_issues(&quality::validate(&cfg, Mode::Draft))?;
    let note = clean_note(note)?;
    let saved = write_draft(db, org, scope, &cfg, revision, &note, by).await?;
    let version = saved.get_i64("version").ok();
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_DRAFT,
            model: scope.map(str::to_owned),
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

/// Starts (or replaces) the draft with a copy of any version, noted "Started from version N". `shared` copies that
/// version of the shared model into the draft of a lead type's own one.
pub async fn draft_from_version(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    version: i64,
    shared: bool,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    published(db, org).await?;
    let from = by_version(db, org, if shared { None } else { scope }, version)
        .await?
        .ok_or_else(|| ApiError::not_found(format!("Version {version} does not exist.")))?;
    let cfg = store::config_of(&from);
    let note = if shared && scope.is_some() {
        format!("Started from version {version} of the shared model")
    } else {
        format!("Started from version {version}")
    };
    let saved = write_draft(db, org, scope, &cfg, None, &note, by).await?;
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_DRAFT,
            model: scope.map(str::to_owned),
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
pub async fn discard(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let d = draft(db, org, scope)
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
            model: scope.map(str::to_owned),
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

/// Starts the job that scores again every lead `scope`'s model covers (a lead type's leads, or those of every type
/// without its own model).
async fn rescore(
    records: &Records,
    org: &str,
    scope: Option<&str>,
    by: &str,
    label: &str,
) -> ApiResult<recalc::Started> {
    let others = match scope {
        Some(_) => Vec::new(),
        None => Models::load(&records.db, org)
            .await?
            .own
            .into_keys()
            .collect(),
    };
    let params = recalc::Params {
        trigger: "config-publish".into(),
        types: scope.map(str::to_owned).into_iter().collect(),
        except_types: others,
        ..recalc::Params::default()
    };
    recalc::start(records, org, by, params, label).await
}

/// Sends a lead type back to the shared model: its draft is deleted, its published version archived (the versions stay
/// to restore from), a config-share event, and its leads scored again.
pub async fn share(
    records: &Records,
    org: &str,
    scope: Option<&str>,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let db = &records.db;
    let Some(t) = scope else {
        return Err(refuse(
            "Pick the lead type that goes back to the shared model.",
        ));
    };
    let Some(own) = latest(db, org, scope, "published").await? else {
        return Err(refuse("This lead type already uses the shared model."));
    };
    let now = bson::DateTime::now();
    let coll = store::coll(db, store::QUALITY);
    coll.delete_many(doc! { "org": org, "leadType": key(scope), "status": "draft" })
        .await?;
    coll.update_many(
        doc! { "org": org, "leadType": key(scope), "status": "published" },
        doc! { "$set": { "status": "archived", "archivedAt": now, "updatedBy": by, "updatedAt": now } },
    )
    .await?;
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_SHARE,
            model: Some(t.to_owned()),
            via: via.as_str(),
            by: by.to_owned(),
            version: own.get_i64("version").ok(),
            ..NewEvent::default()
        },
    )
    .await?;
    let label = format!(
        "Rescore {} leads with the shared scoring model",
        crate::data::type_label(records, org, t)
    );
    let started = rescore(records, org, scope, by, &label).await?;
    Ok(json!({ "recalculationJobId": started.job_id, "total": started.total }))
}

/// Publishes the draft: the publish rules (exactly 100%), the version before it archived, a config-publish event, and
/// a background job that rescores every lead the model covers (`recalculationJobId`, null when there is none).
pub async fn publish(
    records: &Records,
    org: &str,
    scope: Option<&str>,
    revision: Option<i64>,
    note: Option<&str>,
    by: &str,
    via: Via,
) -> ApiResult<Value> {
    let db = &records.db;
    let d = draft(db, org, scope)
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
        doc! { "org": org, "leadType": key(scope), "status": "published", "_id": { "$ne": &id } },
        doc! { "$set": { "status": "archived", "archivedAt": now } },
    )
    .await?;
    let version = d.get_i64("version").unwrap_or(1);
    events::append(
        db,
        org,
        NewEvent {
            kind: events::CONFIG_PUBLISH,
            model: scope.map(str::to_owned),
            via: via.as_str(),
            by: by.to_owned(),
            version: Some(version),
            note,
            ..NewEvent::default()
        },
    )
    .await?;
    let label = match scope {
        Some(t) => format!(
            "Rescore {} leads with their scoring model version {version}",
            crate::data::type_label(records, org, t)
        ),
        None => format!("Rescore leads with scoring model version {version}"),
    };
    let started = rescore(records, org, scope, by, &label).await?;
    let published = coll.find_one(doc! { "_id": &id }).await?;
    Ok(json!({
        "published": published.as_ref().map(view),
        "recalculationJobId": started.job_id,
        "total": started.total,
        // Kept for older clients: how many leads are being scored again.
        "rescored": started.total,
    }))
}
