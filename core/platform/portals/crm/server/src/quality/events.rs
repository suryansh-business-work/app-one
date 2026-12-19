//! The lead-quality event log (`crm_quality_events`): every score, every evidence decision and every change to the
//! scoring model, with what set it off (`trigger`) and through what (`via`). Append-only: nothing here updates or
//! deletes an event.

use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{self, Document, doc};
use mongodb::options::IndexOptions;
use mongodb::{Database, IndexModel};
use portal_engine::error::ApiResult;
use serde_json::{Map, Value, json};

pub const EVENTS: &str = "crm_quality_events";

/// What happened.
pub const SCORE: &str = "score";
pub const EVIDENCE: &str = "evidence";
pub const CONFIG_DRAFT: &str = "config-draft";
pub const CONFIG_PUBLISH: &str = "config-publish";
pub const CONFIG_DISCARD: &str = "config-discard";
/// A lead type went back to the shared model.
pub const CONFIG_SHARE: &str = "config-share";
pub const CONFIG_KINDS: [&str; 4] = [CONFIG_DRAFT, CONFIG_PUBLISH, CONFIG_DISCARD, CONFIG_SHARE];

/// What set a score off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trigger {
    Create,
    Update,
    Evidence,
    Recalculate,
    ConfigPublish,
    Research,
    Backfill,
}

impl Trigger {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Evidence => "evidence",
            Self::Recalculate => "recalculate",
            Self::ConfigPublish => "config-publish",
            Self::Research => "research",
            Self::Backfill => "backfill",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "create" => Self::Create,
            "update" => Self::Update,
            "evidence" => Self::Evidence,
            "recalculate" => Self::Recalculate,
            "config-publish" => Self::ConfigPublish,
            "research" => Self::Research,
            "backfill" => Self::Backfill,
            _ => return None,
        })
    }

    /// Triggers that write a score event only when the score moved (a rescore of thousands of leads after a
    /// publish, or an edit that did not change anything the model looks at, would otherwise flood the history).
    pub fn quiet(self) -> bool {
        matches!(self, Self::Backfill | Self::ConfigPublish | Self::Update)
    }
}

/// Who or what made the change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Via {
    Manual,
    Mcp,
    System,
    Ai,
}

impl Via {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::Mcp => "mcp",
            Self::System => "system",
            Self::Ai => "ai",
        }
    }
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let events = store::coll(db, EVENTS);
    events
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "lead": 1, "at": -1 })
                .build(),
        )
        .await?;
    events
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "kind": 1, "at": -1 })
                .build(),
        )
        .await?;
    // At most one draft of each model.
    store::coll(db, store::QUALITY)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "leadType": 1, "status": 1 })
                .options(
                    IndexOptions::builder()
                        .unique(true)
                        .partial_filter_expression(doc! { "status": "draft" })
                        .name("one_draft".to_owned())
                        .build(),
                )
                .build(),
        )
        .await?;
    Ok(())
}

/// One event to append.
#[derive(Debug, Clone, Default)]
pub struct NewEvent {
    pub kind: &'static str,
    /// The lead type whose own scoring model this is about; None for the shared one.
    pub model: Option<String>,
    pub lead: Option<String>,
    pub trigger: Option<&'static str>,
    pub via: &'static str,
    pub by: String,
    pub version: Option<i64>,
    pub note: String,
    pub before: Option<f64>,
    pub after: Option<f64>,
    pub classification: String,
    pub qualification: String,
    pub items: Vec<String>,
    pub detail: Value,
}

pub async fn append(db: &Database, org: &str, e: NewEvent) -> ApiResult<()> {
    let mut d = doc! {
        "_id": uuid::Uuid::new_v4().simple().to_string(),
        "org": org,
        "kind": e.kind,
        "via": e.via,
        "by": &e.by,
        "at": bson::DateTime::now(),
        "note": &e.note,
        "items": &e.items,
        "classification": &e.classification,
        "qualification": &e.qualification,
    };
    if let Some(m) = &e.model {
        d.insert("model", m);
    }
    if let Some(l) = &e.lead {
        d.insert("lead", l);
    }
    if let Some(t) = e.trigger {
        d.insert("trigger", t);
    }
    if let Some(v) = e.version {
        d.insert("version", v);
    }
    if let Some(b) = e.before {
        d.insert("scoreBefore", b);
    }
    if let Some(a) = e.after {
        d.insert("scoreAfter", a);
    }
    if !e.detail.is_null() {
        d.insert("detail", store::to_bson(&e.detail)?);
    }
    store::coll(db, EVENTS).insert_one(d).await?;
    Ok(())
}

/// An event as the API shows it.
pub fn view(d: &Document) -> Value {
    let mut out = Map::new();
    out.insert("id".into(), store::to_json(d.get("_id")));
    for k in [
        "kind",
        "model",
        "lead",
        "trigger",
        "via",
        "by",
        "version",
        "note",
        "scoreBefore",
        "scoreAfter",
        "classification",
        "qualification",
        "items",
        "detail",
    ] {
        out.insert(k.into(), store::to_json(d.get(k)));
    }
    let at = d
        .get_datetime("at")
        .ok()
        .and_then(|t| t.try_to_rfc3339_string().ok());
    out.insert("at".into(), json!(at));
    let delta = match (d.get_f64("scoreBefore").ok(), d.get_f64("scoreAfter").ok()) {
        (Some(b), Some(a)) => json!(((a - b) * 100.0).round() / 100.0),
        _ => Value::Null,
    };
    out.insert("delta".into(), delta);
    Value::Object(out)
}

/// Clamps a history limit to 1-200 (default 50).
pub fn limit_of(limit: Option<i64>) -> i64 {
    limit.unwrap_or(50).clamp(1, 200)
}

/// One lead's events, newest first.
pub async fn of_lead(
    db: &Database,
    org: &str,
    lead: &str,
    limit: Option<i64>,
) -> ApiResult<Vec<Value>> {
    let docs: Vec<Document> = store::coll(db, EVENTS)
        .find(doc! { "org": org, "lead": lead })
        .sort(doc! { "at": -1, "_id": -1 })
        .limit(limit_of(limit))
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().map(view).collect())
}

/// One scoring model's change log (drafts saved, versions published, drafts discarded), newest first.
pub async fn change_log(
    db: &Database,
    org: &str,
    scope: Option<&str>,
    limit: Option<i64>,
) -> ApiResult<Vec<Value>> {
    let docs: Vec<Document> = store::coll(db, EVENTS)
        .find(doc! { "org": org, "kind": { "$in": CONFIG_KINDS.to_vec() }, "model": scope })
        .sort(doc! { "at": -1, "_id": -1 })
        .limit(limit_of(limit))
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().map(view).collect())
}
